import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppSettings, Person, Relationship } from '@shared/types';
import { computeTreeLayout, type TreeLayoutResult } from '@shared/treeLayout';
import { buildTreeFamilies, treeDescendantLineIds, treeFamilyConnectorRole, treeFamilyLaneY } from '@shared/treeFamilies';
import { branchColorForTheme, deriveTreeKinship, mixBranchColors, treeKinshipLabel } from '@shared/treeKinship';
import {
  computeTreeVisibility,
  EMPTY_TREE_FOCUS_VIEW,
  hideTreeBranch,
  showTreeBranch,
  treeBranchSize,
  type TreeFocusView,
  type TreeScope,
} from '@shared/treeVisibility';
import { matchesTreeSearch } from '@shared/treeSearch';
import { clipNameLine, splitPersonName } from '@shared/personNameLines';
import { assignTreeFamilyColors, treeFamilyColor, treeFamilyPalette, type TreeColorMode } from '@shared/treeFamilyColors';
import { parseHistoricalDate } from '@shared/genealogyDates';
import { parentAgeWarning } from '@shared/kinshipRelations';
import { mirrorDefaultPortrait } from '@shared/treePortraits';
import { effectiveFrame, TREE_FRAMES } from '@shared/treeFrames';
import { Icon } from '../components/ui';
import { PersonPortrait } from '../components/PersonPortrait';
import { TreeBranchToggle, TreeFrame, TreeFrameDefs } from '../components/TreeFrame';
import { PersonDossierModal } from '../components/PersonDossierModal';
import { KinshipEditor } from '../components/KinshipEditor';
import { useIsLightTheme } from '../hooks';
import { useScrollZoom, ZOOM_KEY } from '../hooks/useScrollZoom';
import { getActiveLang, t, tx } from '../i18n';

const NODE_W = 128;
// Portrait, given names, surnames, kinship tag and dates.
const NODE_H = 192;
const FRAME_W = 100;
const FRAME_H = 116;
const PAD = 40;
const GENEALOGY_GOLD = '#ca8a04';

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function dates(p: Person): string {
  const b = p.birthDate?.trim();
  const d = p.deathDate?.trim();
  if (b && d) return `${b} – ${d}`;
  if (b) return `n. ${b}`;
  if (d) return `† ${d}`;
  return '';
}

export function TreeView({
  settings,
  onSettingsChange,
}: {
  settings?: AppSettings;
  onSettingsChange?: () => Promise<unknown>;
} = {}) {
  const [persons, setPersons] = useState<Person[]>([]);
  const [rels, setRels] = useState<Relationship[]>([]);
  const [focusId, setFocusId] = useState<string>('');
  const [selected, setSelected] = useState<string | null>(null);
  const [dossierId, setDossierId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const treeViewportRef = useRef<HTMLDivElement>(null);
  const { zoom, zoomTo } = useScrollZoom(treeViewportRef, { min: 0.2, max: 3, mounted: persons.length > 0 });
  const treeNodeRefs = useRef(new Map<string, SVGGElement>());
  const pendingCenterIdRef = useRef<string | null>(null);
  const panRef = useRef<{ pointerId: number; x: number; y: number; scrollLeft: number; scrollTop: number; moved: boolean } | null>(null);
  const suppressTreeClickRef = useRef(false);
  const light = useIsLightTheme();
  // SVG <text> fills can't inherit the .light utility remaps (they're not utility
  // classes), so pick readable ink colours for the active theme explicitly.
  const nameFill = light ? '#27272a' : '#e4e4e7';
  const dateFill = light ? '#52525b' : '#a1a1aa';
  const vaultFrame = settings?.treeFrame ?? 'oak';
  const orientation = settings?.treeOrientation ?? 'ancestors_top';
  const paternalColor = settings?.treePaternalColor ?? '#2563eb';
  const maternalColor = settings?.treeMaternalColor ?? '#dc2626';
  const paternalBranchVisible = settings?.treePaternalBranchVisible ?? true;
  const maternalBranchVisible = settings?.treeMaternalBranchVisible ?? true;
  const scope = settings?.treeScope ?? 'all';
  // Mirrored locally so two quick clicks build on each other instead of on the
  // settings of two round trips ago.
  const [focusViews, setFocusViews] = useState<Record<string, TreeFocusView>>(settings?.treeFocusViews ?? {});
  // Every settings reload brings a new object even when nothing changed; adopting it would
  // lay the whole tree out again, so only a real change gets through.
  useEffect(() => {
    const next = settings?.treeFocusViews ?? {};
    setFocusViews((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
  }, [settings?.treeFocusViews]);
  const colorMode: TreeColorMode = settings?.treeColorMode ?? 'branches';

  const reload = useCallback(async () => {
    const [ps, rs] = await Promise.all([window.nodus.listPersons(), window.nodus.allRelationships()]);
    // An MCP write elsewhere in the vault reloads here too; identical data keeps the old
    // arrays so the tree is not laid out and drawn again for nothing.
    setPersons((current) => (JSON.stringify(current) === JSON.stringify(ps) ? current : ps));
    setRels((current) => (JSON.stringify(current) === JSON.stringify(rs) ? current : rs));
    setFocusId((cur) => {
      if (cur && ps.some((p) => p.personId === cur)) return cur;
      const saved = settings?.treeFocusPersonId;
      return saved && ps.some((p) => p.personId === saved) ? saved : ps[0]?.personId ?? '';
    });
  }, [settings?.treeFocusPersonId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // An MCP client (an agent keeping the tree up to date) can change persons and kinship
  // while this view is open; reload when the main process says so.
  useEffect(() => {
    const off = window.nodus.onRecordsChanged?.(() => void reload());
    return () => {
      if (typeof off === 'function') off();
    };
  }, [reload]);

  const personById = useMemo(() => new Map(persons.map((p) => [p.personId, p])), [persons]);
  const adoptiveSet = useMemo(
    () => new Set(rels.filter((r) => r.type === 'parent' && r.subtype === 'adoptive').map((r) => `${r.fromPerson}->${r.toPerson}`)),
    [rels]
  );
  const inconsistentParentSet = useMemo(() => new Set(
    rels.filter((relationship) => relationship.type === 'parent' && parentAgeWarning(
      personById.get(relationship.fromPerson)?.birthDate,
      personById.get(relationship.toPerson)?.birthDate
    ) != null).map((relationship) => `${relationship.fromPerson}->${relationship.toPerson}`)
  ), [personById, rels]);

  const parentEdges = useMemo(() => rels.filter((r) => r.type === 'parent').map((r) => ({ parent: r.fromPerson, child: r.toPerson })), [rels]);
  const spouseEdges = useMemo(() => rels.filter((r) => r.type === 'spouse').map((r) => ({ a: r.fromPerson, b: r.toPerson })), [rels]);
  const siblingEdges = useMemo(() => rels.filter((r) => r.type === 'sibling').map((r) => ({ a: r.fromPerson, b: r.toPerson })), [rels]);
  const treePersons = useMemo(() => persons.map((p) => ({ id: p.personId, sex: p.sex, birthYear: parseHistoricalDate(p.birthDate).year })), [persons]);
  const kinship = useMemo(() => deriveTreeKinship({ focusId, parentEdges, spouseEdges, siblingEdges, persons: treePersons }), [focusId, parentEdges, siblingEdges, spouseEdges, treePersons]);
  const branchByPerson = useMemo(() => Object.fromEntries(
    [...kinship].map(([personId, context]) => [personId, context.branch])
  ), [kinship]);
  const branchPersonIds = useMemo(() => new Set(treePersons.flatMap((person) => {
    const branch = kinship.get(person.id)?.branch ?? 'neutral';
    if (branch === 'paternal' && !paternalBranchVisible) return [];
    if (branch === 'maternal' && !maternalBranchVisible) return [];
    return [person.id];
  })), [kinship, maternalBranchVisible, paternalBranchVisible, treePersons]);
  const focusView = focusViews[focusId] ?? EMPTY_TREE_FOCUS_VIEW;
  const visibilityInput = useMemo(
    () => ({ focusId, parentEdges, spouseEdges, siblingEdges, scope, view: focusView, permitted: branchPersonIds }),
    [branchPersonIds, focusId, focusView, parentEdges, scope, siblingEdges, spouseEdges]
  );
  const visibility = useMemo(() => computeTreeVisibility(visibilityInput), [visibilityInput]);
  const visiblePersonIds = visibility.visible;
  const selectedBranchSize = useMemo(
    () => (selected ? treeBranchSize(visibilityInput, selected) : 0),
    [selected, visibilityInput]
  );
  const visibleTreePersons = useMemo(
    () => treePersons.filter((person) => visiblePersonIds.has(person.id)),
    [treePersons, visiblePersonIds]
  );
  const visibleParentEdges = useMemo(
    () => parentEdges.filter((edge) => visiblePersonIds.has(edge.parent) && visiblePersonIds.has(edge.child)),
    [parentEdges, visiblePersonIds]
  );
  const visibleSpouseEdges = useMemo(
    () => spouseEdges.filter((edge) => visiblePersonIds.has(edge.a) && visiblePersonIds.has(edge.b)),
    [spouseEdges, visiblePersonIds]
  );
  const visibleSiblingEdges = useMemo(
    () => siblingEdges.filter((edge) => visiblePersonIds.has(edge.a) && visiblePersonIds.has(edge.b)),
    [siblingEdges, visiblePersonIds]
  );

  const layout: TreeLayoutResult = useMemo(
    () =>
      computeTreeLayout({
        focusId,
        persons: visibleTreePersons,
        parentEdges: visibleParentEdges,
        spouseEdges: visibleSpouseEdges,
        siblingEdges: visibleSiblingEdges,
        nodeWidth: NODE_W,
        nodeHeight: NODE_H,
        vGap: 52,
        orientation,
        branchByPerson,
      }),
    [branchByPerson, focusId, orientation, visibleParentEdges, visibleSiblingEdges, visibleSpouseEdges, visibleTreePersons]
  );

  const pos = useMemo(() => new Map(layout.nodes.map((n) => [n.personId, n])), [layout]);
  const families = useMemo(() => buildTreeFamilies(visibleParentEdges, layout.nodes), [layout.nodes, visibleParentEdges]);
  const focusDescendantLineIds = useMemo(() => treeDescendantLineIds(focusId, visibleParentEdges), [focusId, visibleParentEdges]);
  const searchActive = searchQuery.trim().length > 0;
  const searchMatches = useMemo(() => new Set(layout.nodes.flatMap((node) => {
    const person = personById.get(node.personId);
    const relation = kinship.get(node.personId);
    const relationLabel = relation ? treeKinshipLabel(relation, getActiveLang()) : t('Sin parentesco registrado');
    return person && matchesTreeSearch(searchQuery, [person.displayName, person.nationalId ?? '', dates(person), relationLabel]) ? [node.personId] : [];
  })), [kinship, layout.nodes, personById, searchQuery]);
  const familyPairSet = useMemo(() => {
    const pairs = new Set<string>();
    for (const family of families) for (let i = 0; i < family.parentIds.length; i++) {
      for (let j = i + 1; j < family.parentIds.length; j++) pairs.add(pairKey(family.parentIds[i], family.parentIds[j]));
    }
    return pairs;
  }, [families]);
  const spousePairSet = useMemo(() => new Set(visibleSpouseEdges.map((edge) => pairKey(edge.a, edge.b))), [visibleSpouseEdges]);
  const branchColorFor = (personId: string): string => {
    const context = kinship.get(personId);
    if (!context || context.branch === 'neutral') return light ? '#64748b' : '#94a3b8';
    return branchColorForTheme(context.branch === 'paternal' ? paternalColor : maternalColor, context.tone, light);
  };
  const mergedParentColor = mixBranchColors(
    branchColorForTheme(paternalColor, 0, light),
    branchColorForTheme(maternalColor, 0, light)
  );
  // "Colours by family": worked out from every recorded parent, not from what is drawn.
  const familyColors = useMemo(() => (colorMode === 'families'
    ? assignTreeFamilyColors({ focusId, parentEdges, sexById: new Map(persons.map((p) => [p.personId, p.sex])) })
    : null), [colorMode, focusId, parentEdges, persons]);
  const familyPalette = useMemo(() => {
    let slots = 0;
    for (const color of familyColors?.byChild.values() ?? []) slots = Math.max(slots, color.slot + 1);
    return treeFamilyPalette(slots, [paternalColor, maternalColor]);
  }, [familyColors, maternalColor, paternalColor]);
  /** The colour of the family a person was born into, or null to keep the branch colours. */
  const birthFamilyColor = (personId: string): string | null => {
    const color = familyColors?.byChild.get(personId);
    return color ? treeFamilyColor(color, familyPalette, light) : null;
  };
  /** Kinship tag colour: the focus's parents keep theirs, everyone else their family's. */
  const personTagColor = (personId: string): string | null => {
    if (!familyColors) return null;
    const role = kinship.get(personId)?.role;
    if (role === 'father' || role === 'mother' || role === 'parent' || personId === focusId) return null;
    return birthFamilyColor(personId);
  };
  const frameTop = (id: string) => ({ x: (pos.get(id)?.x ?? 0) + PAD + NODE_W / 2, y: (pos.get(id)?.y ?? 0) + PAD });
  const frameBottom = (id: string) => ({ x: (pos.get(id)?.x ?? 0) + PAD + NODE_W / 2, y: (pos.get(id)?.y ?? 0) + PAD + FRAME_H });
  const frameSide = (id: string, side: 'left' | 'right') => ({
    x: (pos.get(id)?.x ?? 0) + PAD + (NODE_W - FRAME_W) / 2 + (side === 'right' ? FRAME_W : 0),
    y: (pos.get(id)?.y ?? 0) + PAD + FRAME_H / 2,
  });
  const changeFocus = (nextFocusId: string) => {
    pendingCenterIdRef.current = nextFocusId;
    setFocusId(nextFocusId);
    setSelected(null);
    void window.nodus.updateSettings({ treeFocusPersonId: nextFocusId }).then(() => onSettingsChange?.());
  };

  const changeScope = (nextScope: TreeScope) => {
    pendingCenterIdRef.current = focusId;
    void window.nodus.updateSettings({ treeScope: nextScope }).then(() => onSettingsChange?.());
  };
  /** Opens or closes a branch for the current focus, keeping that person in sight. */
  const changeBranch = (personId: string, change: typeof hideTreeBranch) => {
    const next = { ...focusViews, [focusId]: change(focusView, personId) };
    pendingCenterIdRef.current = personId;
    setFocusViews(next);
    void window.nodus.updateSettings({ treeFocusViews: next }).then(() => onSettingsChange?.());
  };
  const showEveryone = () => {
    const { [focusId]: _cleared, ...otherViews } = focusViews;
    pendingCenterIdRef.current = focusId;
    setFocusViews(otherViews);
    void window.nodus.updateSettings({
      treeScope: 'all',
      treeFocusViews: otherViews,
      treePaternalBranchVisible: true,
      treeMaternalBranchVisible: true,
    }).then(() => onSettingsChange?.());
  };

  useEffect(() => {
    const personId = pendingCenterIdRef.current;
    if (!personId || !pos.has(personId)) return;
    const frame = window.requestAnimationFrame(() => {
      const viewport = treeViewportRef.current;
      const node = treeNodeRefs.current.get(personId);
      if (!viewport || !node) return;
      const viewportRect = viewport.getBoundingClientRect();
      const nodeRect = node.getBoundingClientRect();
      viewport.scrollBy({
        left: nodeRect.left + nodeRect.width / 2 - (viewportRect.left + viewportRect.width / 2),
        top: nodeRect.top + nodeRect.height / 2 - (viewportRect.top + viewportRect.height / 2),
        behavior: 'smooth',
      });
      pendingCenterIdRef.current = null;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusId, layout, pos, zoom]);

  // Panning never touches React state: a re-render of a tree with hundreds of people froze
  // the window for a tenth of a second when the button went down and again when it came up.
  const startPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !treeViewportRef.current) return;
    // The user has taken the wheel: a recentre still waiting for its layout must not
    // yank the view back later.
    pendingCenterIdRef.current = null;
    // A drag that starts on selected text would turn into a native drag of that text.
    window.getSelection()?.removeAllRanges();
    panRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      scrollLeft: treeViewportRef.current.scrollLeft,
      scrollTop: treeViewportRef.current.scrollTop,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.classList.replace('cursor-grab', 'cursor-grabbing');
  };

  const movePan = (event: React.PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    const viewport = treeViewportRef.current;
    if (!pan || !viewport || pan.pointerId !== event.pointerId) return;
    const dx = event.clientX - pan.x;
    const dy = event.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < 4) return;
    pan.moved = true;
    suppressTreeClickRef.current = true;
    viewport.scrollLeft = pan.scrollLeft - dx;
    viewport.scrollTop = pan.scrollTop - dy;
    event.preventDefault();
  };

  const endPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (panRef.current?.pointerId !== event.pointerId) return;
    const moved = panRef.current.moved;
    panRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    event.currentTarget.classList.replace('cursor-grabbing', 'cursor-grab');
    if (!moved || event.type === 'pointercancel') suppressTreeClickRef.current = false;
    else window.setTimeout(() => { suppressTreeClickRef.current = false; }, 0);
  };

  if (persons.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <Icon name="tree" size={32} className="text-neutral-600" />
        <p className="max-w-md text-sm text-neutral-500">
          {t('Aún no hay personas. Importa un GEDCOM o añade personas y sus parentescos desde la vista Personas.')}
        </p>
      </div>
    );
  }

  const svgW = layout.width + PAD * 2;
  const svgH = layout.height + PAD * 2;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-neutral-800 p-4">
        <Icon name="tree" size={20} className="text-indigo-300" />
        <h1 className="text-lg font-semibold">{t('Árbol genealógico')}</h1>
        <select
          data-testid="tree-focus-person"
          className="input h-9 max-w-[16rem] text-sm"
          value={focusId}
          onChange={(e) => changeFocus(e.target.value)}
          title={t('Centrar el árbol en…')}
        >
          {persons.map((p) => (
            <option key={p.personId} value={p.personId}>
              {p.displayName}
            </option>
          ))}
        </select>
        <select
          data-testid="tree-scope"
          className="input h-9 w-auto text-sm"
          value={scope}
          onChange={(event) => changeScope(event.target.value as TreeScope)}
          aria-label={t('Personas que muestra el árbol')}
          title={t('«Solo su familia» deja a sus antepasados, a todos los descendientes de estos y a sus parejas. «Solo línea directa» deja antepasados, descendientes y parejas.')}
        >
          <option value="all">{t('Todo el árbol')}</option>
          <option value="family">{t('Solo su familia')}</option>
          <option value="direct">{t('Solo línea directa')}</option>
        </select>
        <div className="relative min-w-[12rem] max-w-[18rem] flex-1" title={t('Buscar personas en el árbol')}>
          <Icon name="search" size={14} className="pointer-events-none absolute left-2.5 top-1/2 z-10 -translate-y-1/2 text-neutral-500" />
          <input
            type="text"
            role="searchbox"
            className="input input-with-leading-icon h-9 w-full pr-8 text-sm"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={t('Buscar en el árbol…')}
            aria-label={t('Buscar personas en el árbol')}
            data-testid="tree-search-input"
          />
          {searchActive && (
            <button
              type="button"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-neutral-500 hover:bg-neutral-800 hover:text-neutral-200"
              onClick={() => setSearchQuery('')}
              aria-label={t('Limpiar búsqueda')}
              title={t('Limpiar búsqueda')}
            >
              <Icon name="x" size={12} />
            </button>
          )}
        </div>
        <button
          className="btn btn-ghost h-9 gap-1.5 border border-neutral-700 px-2 text-xs"
          title={t('Invertir la orientación vertical del árbol')}
          onClick={() => void window.nodus.updateSettings({ treeOrientation: orientation === 'ancestors_top' ? 'ancestors_bottom' : 'ancestors_top' }).then(() => onSettingsChange?.())}
        >
          <Icon name={orientation === 'ancestors_top' ? 'arrowUp' : 'arrowDown'} size={13} />
          {orientation === 'ancestors_top' ? t('Ascendientes arriba') : t('Ascendientes abajo')}
        </button>
        <select
          data-testid="tree-color-mode"
          className="input h-9 w-auto text-sm"
          value={colorMode}
          onChange={(event) => void window.nodus.updateSettings({ treeColorMode: event.target.value as TreeColorMode }).then(() => onSettingsChange?.())}
          aria-label={t('Colores de las líneas')}
          title={t('«Por rama» usa los dos colores que elijas, paterno y materno. «Por familia» mantiene esos dos para tus padres y da a cada familia de antepasados un color propio, automático.')}
        >
          <option value="branches">{t('Colores por rama')}</option>
          <option value="families">{t('Colores por familia')}</option>
        </select>
        <div className="tree-branch-colors flex items-center gap-2" data-testid="tree-branch-color-controls">
          <div className={`tree-branch-color-control ${paternalBranchVisible ? '' : 'is-hidden'}`}>
            <input
              type="color"
              value={paternalColor}
              aria-label={t('Color de la rama paterna')}
              title={t('Color de la rama paterna')}
              data-testid="tree-paternal-color"
              onChange={(event) => void window.nodus.updateSettings({ treePaternalColor: event.target.value }).then(() => onSettingsChange?.())}
            />
            <span className="tree-branch-color-label">{t('Paterna')}</span>
            <button
              type="button"
              className="tree-branch-visibility-toggle"
              aria-pressed={paternalBranchVisible}
              aria-label={t(paternalBranchVisible ? 'Ocultar rama paterna' : 'Mostrar rama paterna')}
              title={t(paternalBranchVisible ? 'Ocultar rama paterna' : 'Mostrar rama paterna')}
              data-testid="tree-paternal-visibility"
              onClick={() => void window.nodus.updateSettings({ treePaternalBranchVisible: !paternalBranchVisible }).then(() => onSettingsChange?.())}
            >
              <Icon name={paternalBranchVisible ? 'eye' : 'eyeOff'} size={14} />
            </button>
          </div>
          <div className={`tree-branch-color-control ${maternalBranchVisible ? '' : 'is-hidden'}`}>
            <input
              type="color"
              value={maternalColor}
              aria-label={t('Color de la rama materna')}
              title={t('Color de la rama materna')}
              data-testid="tree-maternal-color"
              onChange={(event) => void window.nodus.updateSettings({ treeMaternalColor: event.target.value }).then(() => onSettingsChange?.())}
            />
            <span className="tree-branch-color-label">{t('Materna')}</span>
            <button
              type="button"
              className="tree-branch-visibility-toggle"
              aria-pressed={maternalBranchVisible}
              aria-label={t(maternalBranchVisible ? 'Ocultar rama materna' : 'Mostrar rama materna')}
              title={t(maternalBranchVisible ? 'Ocultar rama materna' : 'Mostrar rama materna')}
              data-testid="tree-maternal-visibility"
              onClick={() => void window.nodus.updateSettings({ treeMaternalBranchVisible: !maternalBranchVisible }).then(() => onSettingsChange?.())}
            >
              <Icon name={maternalBranchVisible ? 'eye' : 'eyeOff'} size={14} />
            </button>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <button className="btn btn-ghost px-2 py-1" aria-label={t('Alejar')} title={t('Alejar')} onClick={() => zoomTo(zoom - 0.15)}>
            <Icon name="minus" />
          </button>
          <span
            className="w-10 text-center text-xs text-neutral-500"
            data-testid="tree-zoom"
            title={tx('Pellizca en el trackpad o usa {key} + rueda para ampliar o alejar', { key: ZOOM_KEY })}
          >
            {Math.round(zoom * 100)}%
          </span>
          <button className="btn btn-ghost px-2 py-1" aria-label={t('Acercar')} title={t('Acercar')} onClick={() => zoomTo(zoom + 0.15)}>
            <Icon name="plus" />
          </button>
        </div>
        <div className="tree-line-legend basis-full" data-testid="tree-line-legend">
          <span><i className="tree-line-sample tree-line-sample-parent" />{t('Progenitores e hijos')}</span>
          <span><i className="tree-line-sample tree-line-sample-spouse" />{t('Cónyuges/pareja')}</span>
          <span><i className="tree-line-sample tree-line-sample-sibling" />{t('Hermanos sin progenitores conocidos')}</span>
          {visibility.hiddenCount > 0 && (
            <span className="ml-auto" data-testid="tree-hidden-count">
              {t('Personas ocultas: {n}').replace('{n}', String(visibility.hiddenCount))}
              <button type="button" className="text-indigo-400 hover:underline" data-testid="tree-show-everyone" onClick={showEveryone}>
                {t('Mostrar a todos')}
              </button>
            </span>
          )}
        </div>
      </div>

      <div
        ref={treeViewportRef}
        className="min-h-0 flex-1 select-none overflow-auto bg-neutral-950/40 p-4 cursor-grab"
        data-testid="tree-pan-viewport"
        title={t('Arrastra para moverte por el árbol')}
        onPointerDown={startPan}
        onPointerMove={movePan}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onClickCapture={(event) => {
          if (!suppressTreeClickRef.current) return;
          event.preventDefault();
          event.stopPropagation();
          suppressTreeClickRef.current = false;
        }}
      >
        <svg
          width={svgW * zoom}
          height={svgH * zoom}
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="select-none"
          style={{ minWidth: '100%' }}
        >
          <TreeFrameDefs />
          {families.map((family, familyIndex) => {
            const orderedParents = family.parentIds.slice().sort((a, b) => (pos.get(a)?.x ?? 0) - (pos.get(b)?.x ?? 0));
            const parentCenters = orderedParents.map((id) => ({ id, ...(orientation === 'ancestors_top' ? frameBottom(id) : frameTop(id)) }));
            const childPoints = family.childIds.map((id) => ({ id, ...(orientation === 'ancestors_top' ? frameTop(id) : frameBottom(id)) }));
            if (parentCenters.length === 0 || childPoints.length === 0) return null;
            const parentMidY = orderedParents.length > 1 ? frameSide(orderedParents[0], 'right').y : parentCenters[0].y;
            const anchorX = orderedParents.length > 1
              ? (frameSide(orderedParents[0], 'right').x + frameSide(orderedParents[orderedParents.length - 1], 'left').x) / 2
              : parentCenters[0].x;
            // Every family gets a distinct lane inside the empty inter-row band,
            // never in the area occupied by names, tags or dates.
            const laneY = treeFamilyLaneY(family, layout.nodes, NODE_H, PAD);
            const childXs = childPoints.map((point) => point.x);
            const minChildX = Math.min(...childXs);
            const maxChildX = Math.max(...childXs);
            const connectorPath = [
              `M ${anchorX} ${parentMidY} V ${laneY}`,
              `M ${Math.min(anchorX, minChildX)} ${laneY} H ${Math.max(anchorX, maxChildX)}`,
              ...childPoints.map((point) => `M ${point.x} ${laneY} V ${point.y}`),
            ].join(' ');
            const gradientId = `tree-family-${familyIndex}`;
            // Colours by family: the whole unit (parents' joins and the descent) takes the
            // colour of the family its children were born into.
            const ownFamilyColor = birthFamilyColor(family.childIds[0]);
            const parentStrokeFor = (parentId: string) => ownFamilyColor ?? branchColorFor(parentId);
            const parentColors = orderedParents.map(parentStrokeFor);
            const fallbackColor = ownFamilyColor ?? branchColorFor(family.childIds[0]);
            const connectorRole = treeFamilyConnectorRole(family, focusDescendantLineIds, branchByPerson);
            const connectorColor = connectorRole === 'focus_descendants'
              ? GENEALOGY_GOLD
              : ownFamilyColor
                ?? (connectorRole === 'parental_merge' ? mergedParentColor : null);
            const connectorStroke = connectorColor ?? (parentColors.length > 1 ? `url(#${gradientId})` : parentColors[0] ?? fallbackColor);
            const junctionColor = connectorColor ?? parentColors[0] ?? fallbackColor;
            const hasAdoptive = family.parentIds.some((parentId) => family.childIds.some((childId) => adoptiveSet.has(`${parentId}->${childId}`)));
            const hasInconsistent = family.parentIds.some((parentId) => family.childIds.some((childId) => inconsistentParentSet.has(`${parentId}->${childId}`)));
            const unionIsSpouse = orderedParents.length > 1 && orderedParents.some((parentId, index) => orderedParents.slice(index + 1).some((otherId) => spousePairSet.has(pairKey(parentId, otherId))));
            const parentNames = orderedParents.map((id) => personById.get(id)?.displayName ?? id).join(' + ');
            const childNames = family.childIds.map((id) => personById.get(id)?.displayName ?? id).join(', ');
            return (
              <g
                key={family.id}
                data-tree-family={family.id}
                opacity={searchActive && ![...family.parentIds, ...family.childIds].some((id) => searchMatches.has(id)) ? 0.18 : 1}
              >
                <title>{t('Familia: {parents} → {children}').replace('{parents}', parentNames).replace('{children}', childNames)}</title>
                <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1={Math.min(...parentCenters.map((point) => point.x), minChildX)} x2={Math.max(...parentCenters.map((point) => point.x), maxChildX)}>
                  {(parentColors.length > 0 ? parentColors : [fallbackColor]).map((color, index, colors) => (
                    <stop key={`${color}-${index}`} offset={`${colors.length === 1 ? 50 : (index / (colors.length - 1)) * 100}%`} stopColor={color} />
                  ))}
                </linearGradient>
                {orderedParents.length > 1 && orderedParents.map((parentId) => {
                  const centerX = (pos.get(parentId)?.x ?? 0) + PAD + NODE_W / 2;
                  const side = centerX < anchorX ? 'right' : 'left';
                  const point = frameSide(parentId, side);
                  const d = `M ${point.x} ${point.y} H ${anchorX}`;
                  return (
                    <g key={parentId}>
                      <path d={d} fill="none" stroke={light ? '#ffffffcc' : '#09090bdd'} strokeWidth={5} strokeLinecap="round" />
                      <path d={d} fill="none" stroke={parentStrokeFor(parentId)} strokeWidth={2.2} strokeDasharray={unionIsSpouse ? '3 4' : undefined} strokeLinecap="round" />
                    </g>
                  );
                })}
                <path d={connectorPath} fill="none" stroke={light ? '#ffffffcc' : '#09090bdd'} strokeWidth={5} strokeLinejoin="round" />
                <path
                  data-tree-line-role={connectorRole}
                  d={connectorPath}
                  fill="none"
                  stroke={connectorStroke}
                  strokeWidth={2.2}
                  strokeDasharray={hasInconsistent ? '3 3' : hasAdoptive ? '6 4' : undefined}
                  strokeLinejoin="round"
                />
                <circle cx={anchorX} cy={parentMidY} r={hasInconsistent ? 4 : 3} fill={hasInconsistent ? '#f59e0b' : junctionColor} stroke={light ? '#fff' : '#09090b'} strokeWidth={1.5} />
              </g>
            );
          })}

          {layout.edges.filter((edge) => edge.kind !== 'parent').map((edge, index) => {
            if (edge.kind === 'spouse' && familyPairSet.has(pairKey(edge.from, edge.to))) return null;
            const fromLeft = (pos.get(edge.from)?.x ?? 0) < (pos.get(edge.to)?.x ?? 0);
            const a = frameSide(edge.from, fromLeft ? 'right' : 'left');
            const b = frameSide(edge.to, fromLeft ? 'left' : 'right');
            const color = edge.kind === 'spouse' ? '#8a5a2b' : light ? '#64748b' : '#94a3b8';
            const label = edge.kind === 'spouse' ? t('Cónyuges/pareja') : t('Hermanos sin progenitores conocidos');
            return (
              <g key={`${edge.kind}${index}`} opacity={searchActive && !searchMatches.has(edge.from) && !searchMatches.has(edge.to) ? 0.18 : 1}>
                <title>{label}: {personById.get(edge.from)?.displayName} — {personById.get(edge.to)?.displayName}</title>
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={light ? '#ffffffcc' : '#09090bdd'} strokeWidth={5} strokeLinecap="round" />
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={2} strokeDasharray={edge.kind === 'spouse' ? '3 4' : '7 4'} strokeLinecap="round" />
              </g>
            );
          })}

          {layout.nodes.map((n) => {
            const p = personById.get(n.personId);
            if (!p) return null;
            const x = n.x + PAD;
            const y = n.y + PAD;
            const isFocus = n.personId === focusId;
            const isSel = n.personId === selected;
            const frame = effectiveFrame(p.frameStyle, vaultFrame);
            const mirror = mirrorDefaultPortrait(p.sex, n.coupleSide);
            const frameX = x + (NODE_W - FRAME_W) / 2;
            const { given, surnames } = splitPersonName(p.displayName);
            const relation = kinship.get(n.personId);
            const relationLabel = relation ? treeKinshipLabel(relation, getActiveLang()) : t('Sin parentesco registrado');
            const relationDisplayLabel = relationLabel.length > 21 ? `${relationLabel.slice(0, 20)}…` : relationLabel;
            const relationColor = personTagColor(n.personId) ?? (relation && relation.branch !== 'neutral' ? branchColorFor(n.personId) : dateFill);
            const relationTagWidth = Math.min(NODE_W - 8, Math.max(44, relationDisplayLabel.length * 5.8 + 14));
            const isSearchMatch = searchActive && searchMatches.has(n.personId);
            return (
              <g
                key={n.personId}
                ref={(node) => {
                  if (node) treeNodeRefs.current.set(n.personId, node);
                  else treeNodeRefs.current.delete(n.personId);
                }}
                data-tree-person-id={n.personId}
                opacity={searchActive && !isSearchMatch ? 0.22 : 1}
                style={{ cursor: 'pointer', transition: 'opacity 180ms ease, filter 180ms ease' }}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => setSelected(n.personId)}
                onDoubleClick={() => changeFocus(n.personId)}
              >
                {isSearchMatch && (
                  <rect
                    data-testid={`tree-search-match-${n.personId}`}
                    x={x + 2}
                    y={y - 8}
                    width={NODE_W - 4}
                    height={NODE_H + 12}
                    rx={18}
                    fill="#fbbf24"
                    fillOpacity={light ? 0.12 : 0.08}
                    stroke="#fbbf24"
                    strokeWidth={2.5}
                    style={{ filter: 'drop-shadow(0 0 7px rgba(251, 191, 36, .8))' }}
                  />
                )}
                {(isFocus || isSel) && (
                  <rect
                    x={frameX - 4}
                    y={y - 4}
                    width={FRAME_W + 8}
                    height={FRAME_H + 8}
                    rx={16}
                    fill="none"
                    stroke={isFocus ? '#818cf8' : '#a5b4fc'}
                    strokeWidth={2.5}
                  />
                )}
                <TreeFrame
                  x={frameX}
                  y={y}
                  w={FRAME_W}
                  h={FRAME_H}
                  frame={frame}
                  sex={p.sex}
                  portrait={<PersonPortrait person={p} fill mirror={mirror} rounded="none" />}
                  title={p.displayName}
                />
                <text
                  data-testid={`tree-person-name-${n.personId}`}
                  x={x + NODE_W / 2}
                  y={y + FRAME_H + 18}
                  textAnchor="middle"
                  fill={nameFill}
                  stroke={light ? '#fafafa' : '#09090b'}
                  strokeWidth={3.5}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  fontSize={13}
                  fontWeight={600}
                >
                  <tspan x={x + NODE_W / 2}>{clipNameLine(given, 17)}</tspan>
                  {surnames && (
                    <tspan x={x + NODE_W / 2} dy={15} fontSize={12} fontWeight={500}>
                      {clipNameLine(surnames, 19)}
                    </tspan>
                  )}
                </text>
                <g data-testid={`tree-kinship-tag-${n.personId}`}>
                  <rect
                    x={x + (NODE_W - relationTagWidth) / 2 - 2}
                    y={y + FRAME_H + 35}
                    width={relationTagWidth + 4}
                    height={20}
                    rx={10}
                    fill={light ? '#fafafa' : '#09090b'}
                  />
                  <rect
                    x={x + (NODE_W - relationTagWidth) / 2}
                    y={y + FRAME_H + 37}
                    width={relationTagWidth}
                    height={16}
                    rx={8}
                    fill={relationColor}
                    fillOpacity={light ? 0.12 : 0.18}
                    stroke={relationColor}
                    strokeOpacity={0.38}
                  />
                  <text x={x + NODE_W / 2} y={y + FRAME_H + 49} textAnchor="middle" fill={relationColor} fontSize={10} fontWeight={700}>
                    {relationDisplayLabel}
                  </text>
                </g>
                <text
                  x={x + NODE_W / 2}
                  y={y + FRAME_H + 65}
                  textAnchor="middle"
                  fill={dateFill}
                  stroke={light ? '#fafafa' : '#09090b'}
                  strokeWidth={3}
                  paintOrder="stroke"
                  fontSize={11}
                >
                  {dates(p)}
                </text>
                {(visibility.hiddenBehind.has(n.personId) || visibility.closable.has(n.personId)) && (
                  <TreeBranchToggle
                    personId={n.personId}
                    right={frameX + FRAME_W}
                    y={y}
                    hiddenCount={visibility.hiddenBehind.get(n.personId) ?? null}
                    label={visibility.hiddenBehind.has(n.personId)
                      ? t('Mostrar familiares ocultos: {n}').replace('{n}', String(visibility.hiddenBehind.get(n.personId)))
                      : t('Ocultar su rama')}
                    onToggle={() => changeBranch(n.personId, visibility.hiddenBehind.has(n.personId) ? showTreeBranch : hideTreeBranch)}
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {selected && personById.get(selected) && (
        <NodePanel
          person={personById.get(selected)!}
          persons={persons}
          vaultFrame={vaultFrame}
          onClose={() => setSelected(null)}
          onFocus={() => changeFocus(selected)}
          hiddenRelatives={visibility.hiddenBehind.get(selected) ?? 0}
          branchSize={selectedBranchSize}
          onShowBranch={() => changeBranch(selected, showTreeBranch)}
          onHideBranch={() => changeBranch(selected, hideTreeBranch)}
          onApplyFrameToAll={async (frame) => {
            await window.nodus.updateSettings({ treeFrame: frame });
            await onSettingsChange?.();
            await reload();
          }}
          onOpenDossier={() => setDossierId(selected)}
          onChanged={reload}
        />
      )}

      {dossierId && personById.get(dossierId) && (
        <PersonDossierModal personId={dossierId} onChanged={reload} onClose={() => setDossierId(null)} />
      )}
    </div>
  );
}

function NodePanel({
  person,
  persons,
  vaultFrame,
  onClose,
  onFocus,
  hiddenRelatives,
  branchSize,
  onShowBranch,
  onHideBranch,
  onApplyFrameToAll,
  onOpenDossier,
  onChanged,
}: {
  person: Person;
  persons: Person[];
  vaultFrame: string;
  onClose: () => void;
  onFocus: () => void;
  hiddenRelatives: number;
  branchSize: number;
  onShowBranch: () => void;
  onHideBranch: () => void;
  onApplyFrameToAll: (frame: string) => Promise<void>;
  onOpenDossier: () => void;
  onChanged: () => Promise<void>;
}) {
  const currentFrame = effectiveFrame(person.frameStyle, vaultFrame);

  const setFrameForPerson = async (frame: string) => {
    await window.nodus.setPersonFrame(person.personId, frame);
    await onChanged();
  };

  return (
    <div
      className="fixed inset-y-0 right-0 z-40 w-80 overflow-y-auto border-l border-neutral-800 bg-neutral-950 p-5 shadow-2xl"
      data-testid="tree-person-sidebar"
      data-person-id={person.personId}
    >
      <div className="mb-4 flex items-start justify-between">
        <div>
          <h2 className="font-semibold">{person.displayName}</h2>
          <p className="text-xs text-neutral-500">{dates(person)}</p>
        </div>
        <button className="btn btn-ghost px-2 py-1" onClick={onClose} aria-label={t('Cerrar')}>
          <Icon name="x" />
        </button>
      </div>

      <div className="mb-4 space-y-2">
        <button className="btn btn-primary w-full gap-1.5 text-sm" onClick={onOpenDossier}>
          <Icon name="user" size={14} /> {t('Ver ficha completa')}
        </button>
        <button className="btn btn-ghost w-full gap-1.5 border border-neutral-700 text-sm" onClick={onFocus}>
          <Icon name="target" size={14} /> {t('Centrar el árbol aquí')}
        </button>
        {hiddenRelatives > 0 && (
          <button className="btn btn-ghost w-full gap-1.5 border border-neutral-700 text-sm" data-testid="tree-show-branch" onClick={onShowBranch}>
            <Icon name="eye" size={14} /> {t('Mostrar familiares ocultos: {n}').replace('{n}', String(hiddenRelatives))}
          </button>
        )}
        {branchSize > 0 && (
          <button
            className="btn btn-ghost w-full gap-1.5 border border-neutral-700 text-sm"
            data-testid="tree-hide-branch"
            title={t('Oculta a quienes solo se unen al árbol a través de esta persona. No borra nada.')}
            onClick={onHideBranch}
          >
            <Icon name="eyeOff" size={14} /> {t('Ocultar su rama')} ({branchSize})
          </button>
        )}
      </div>

      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">{t('Marco')}</h3>
      <div className="mb-2 grid grid-cols-2 gap-2">
        {TREE_FRAMES.map((f) => (
          <button
            key={f.id}
            onClick={() => void setFrameForPerson(f.id)}
            className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs ${
              currentFrame === f.id ? 'border-indigo-500 bg-indigo-600/15' : 'border-neutral-800 hover:bg-neutral-800/60'
            }`}
          >
            <FrameSwatch frame={f.id} />
            <span className="truncate">{t(f.label)}</span>
          </button>
        ))}
      </div>
      <div className="mb-4 flex items-center gap-2">
        {person.frameStyle && (
          <button
            className="text-xs text-neutral-400 hover:underline"
            onClick={() => void window.nodus.setPersonFrame(person.personId, null).then(onChanged)}
          >
            {t('Usar el del árbol')}
          </button>
        )}
        <button className="ml-auto text-xs text-indigo-400 hover:underline" onClick={() => void onApplyFrameToAll(currentFrame)}>
          {t('Aplicar «{f}» a todo el árbol').replace('{f}', t(TREE_FRAMES.find((x) => x.id === currentFrame)?.label ?? ''))}
        </button>
      </div>

      <KinshipEditor person={person} persons={persons} onChanged={onChanged} compact />
    </div>
  );
}

/** A tiny swatch of a wooden frame design for the picker. */
function FrameSwatch({ frame }: { frame: string }) {
  return (
    <svg width={20} height={20} className="shrink-0">
      <TreeFrameDefs />
      <rect x={0} y={0} width={20} height={20} rx={4} fill={`url(#frame-${frame})`} stroke="#00000055" />
      <rect x={5} y={5} width={10} height={10} rx={1} fill="#0a0a0a" />
    </svg>
  );
}
