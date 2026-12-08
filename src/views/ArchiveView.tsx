import { useCallback, useEffect, useState } from 'react';
import type {
  ArchiveFolder,
  ArchiveItem,
  ArchiveItemKind,
  ArchiveMatchMode,
  ArchiveSortKey,
  ArchiveTagCount,
  Person,
} from '@shared/types';
import { getArchiveDocType } from '@shared/archiveDocTypes';
import { countActiveFacets } from '@shared/archiveFilters';
import { Icon } from '../components/ui';
import { DocTypeForm, DocTypePicker, DocTypeSelect } from '../components/DocTypeForm';
import { PersonLinkPicker } from '../components/PersonLinkPicker';
import { ArchiveFilterBar } from '../components/ArchiveFilterBar';
import { ArchiveItemDetail } from '../components/ArchiveItemDetail';
import { ARCHIVE_KIND_ICON, openArchiveFile, saveArchiveFile } from '../components/ArchiveFilePreview';
import { GenealogyArchiveEntryModal } from '../components/GenealogyArchiveEntryModal';
import {
  ChipSelectCell,
  GUTTER_WIDTH,
  LongTextCell,
  TextCell,
  type ChipOption,
} from '../components/dbGrid';
import { t } from '../i18n';

// Fixed, preconfigured column schema for the genealogy Archive. The user does not
// add/remove properties — these mirror the archive_items model (see archiveRepo). The
// grid mimics Databases mode; per-cell editing writes straight back to the archive.
interface ArchiveColumn {
  id: string;
  label: string;
  width: number;
}
const ARCHIVE_COLUMNS: ArchiveColumn[] = [
  { id: 'title', label: 'Título', width: 240 },
  { id: 'description', label: 'Descripción', width: 260 },
  { id: 'file', label: 'Archivo', width: 148 },
  { id: 'docType', label: 'Tipo de documento', width: 190 },
  { id: 'year', label: 'Año', width: 84 },
  { id: 'persons', label: 'Personas', width: 230 },
  { id: 'source', label: 'Fuente', width: 200 },
  { id: 'tags', label: 'Etiquetas', width: 200 },
  { id: 'folders', label: 'Carpeta', width: 180 },
  { id: 'text', label: 'Texto detectado', width: 220 },
];

export function ArchiveView({ onOpenLibrary, isGenealogy = false }: { onOpenLibrary?: () => void; isGenealogy?: boolean } = {}) {
  const [folders, setFolders] = useState<ArchiveFolder[]>([]);
  const [items, setItems] = useState<ArchiveItem[]>([]);
  const [treePersons, setTreePersons] = useState<Person[]>([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ArchiveItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [textEntry, setTextEntry] = useState(false);
  const [genealogyEntry, setGenealogyEntry] = useState(false);

  // ── Filters (Notion-style) + sorting ────────────────────────────────────────
  const [availableTags, setAvailableTags] = useState<ArchiveTagCount[]>([]);
  const [fDocTypes, setFDocTypes] = useState<string[]>([]);
  const [fKinds, setFKinds] = useState<ArchiveItemKind[]>([]);
  const [fTags, setFTags] = useState<string[]>([]);
  const [fTagsMode, setFTagsMode] = useState<ArchiveMatchMode>('all');
  const [fPersonIds, setFPersonIds] = useState<string[]>([]);
  const [fPersonsMode, setFPersonsMode] = useState<ArchiveMatchMode>('any');
  const [fFolderIds, setFFolderIds] = useState<string[]>([]);
  // Heritage-dimension facets. In a genealogy vault the Genealogy facet is ON by
  // default (the user can clear it); the guard makes it a one-time initial value.
  const [fFacets, setFFacets] = useState<Record<string, string[]>>(() => {
    const init: Record<string, string[]> = {};
    if (isGenealogy) init.genealogia = ['si'];
    return init;
  });
  const [fYearFrom, setFYearFrom] = useState('');
  const [fYearTo, setFYearTo] = useState('');
  const [sort, setSort] = useState<ArchiveSortKey>('updatedDesc');

  const activeFilterCount =
    fDocTypes.length + fKinds.length + fTags.length + fPersonIds.length + fFolderIds.length + countActiveFacets(fFacets) +
    (fYearFrom.trim() || fYearTo.trim() ? 1 : 0);

  const clearFilters = () => {
    setFDocTypes([]);
    setFKinds([]);
    setFTags([]);
    setFPersonIds([]);
    setFFolderIds([]);
    setFFacets({});
    setFYearFrom('');
    setFYearTo('');
  };

  const reload = useCallback(async () => {
    setFolders(await window.nodus.listArchiveFolders());
    void window.nodus.listPersons().then(setTreePersons);
    void window.nodus.listArchiveTags().then(setAvailableTags);
    const parseYear = (v: string) => {
      const n = Number.parseInt(v.trim(), 10);
      return Number.isFinite(n) ? n : null;
    };
    setItems(
      await window.nodus.listArchiveItems({
        folderIds: fFolderIds.length ? fFolderIds : undefined,
        search: search.trim() || undefined,
        docTypes: fDocTypes.length ? fDocTypes : undefined,
        kinds: fKinds.length ? fKinds : undefined,
        tags: fTags.length ? fTags : undefined,
        tagsMode: fTagsMode,
        personIds: fPersonIds.length ? fPersonIds : undefined,
        personsMode: fPersonsMode,
        facets: fFacets,
        yearFrom: parseYear(fYearFrom),
        yearTo: parseYear(fYearTo),
        sort,
      })
    );
  }, [search, fDocTypes, fKinds, fTags, fTagsMode, fPersonIds, fPersonsMode, fFolderIds, fFacets, fYearFrom, fYearTo, sort]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const addFiles = async () => {
    setBusy(true);
    setMessage(null);
    try {
      // A single active folder facet is used as the ingest target so new files land
      // where the user is looking; otherwise they are unfiled.
      const target = fFolderIds.length === 1 ? fFolderIds[0] : null;
      const result = await window.nodus.pickAndIngestArchive(target, fDocTypes.length === 1 ? fDocTypes[0] : null);
      if (result.added || result.duplicates) {
        setMessage(
          t('Añadidos: {a} · duplicados omitidos: {d}')
            .replace('{a}', String(result.added))
            .replace('{d}', String(result.duplicates))
        );
      }
      await reload();
    } finally {
      setBusy(false);
    }
  };

  // ── Option lists for the fixed chip columns ─────────────────────────────────
  const tagOptions: ChipOption[] = availableTags.map((t) => ({ id: t.tag, label: t.tag }));
  const folderOptions: ChipOption[] = folders.map((f) => ({ id: f.folderId, label: f.name }));

  // ── Per-cell mutations (write straight back to the archive, then refresh) ────
  const setItemTags = async (item: ArchiveItem, nextTags: string[]) => {
    const current = new Set(item.tags);
    const next = new Set(nextTags);
    for (const tag of nextTags) if (!current.has(tag)) await window.nodus.addArchiveTag(item.itemId, tag);
    for (const tag of item.tags) if (!next.has(tag)) await window.nodus.removeArchiveTag(item.itemId, tag);
    await reload();
  };
  const setItemFolders = async (item: ArchiveItem, nextIds: string[]) => {
    await window.nodus.setArchiveItemFolders(item.itemId, nextIds);
    await reload();
  };
  const patchItem = async (item: ArchiveItem, patch: Parameters<typeof window.nodus.updateArchiveItem>[1]) => {
    await window.nodus.updateArchiveItem(item.itemId, patch);
    await reload();
  };

  const gridMinWidth = GUTTER_WIDTH + ARCHIVE_COLUMNS.reduce((s, c) => s + c.width, 0);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-3 border-b border-neutral-800 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Icon name="archive" size={18} className="shrink-0 text-indigo-300" />
          <h1 className="mr-1 shrink-0 text-sm font-semibold">{t('Archivo')}</h1>
          <input
            className="input h-9 min-w-[12rem] flex-1 text-sm"
            placeholder={t('Buscar en títulos, texto y metadatos…')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {isGenealogy ? (
            <ArchiveActionButton label={t('Añadir entrada')} icon="plus" primary disabled={busy} onClick={() => setGenealogyEntry(true)} />
          ) : <>
            <ArchiveActionButton label={t('Añadir archivos')} icon="upload" primary disabled={busy} onClick={() => void addFiles()} />
            <ArchiveActionButton
              label={t('Nueva entrada')}
              icon="edit"
              onClick={() => setTextEntry(true)}
              title={t('Crear una entrada de texto (diario, nota, memorias) sin subir un archivo')}
            />
          </>}
          <ArchiveActionButton
            label={t('Indexar')}
            icon="wand"
            disabled={busy}
            title={t('Indexar el texto de los documentos para descubrir relaciones semánticas con las personas')}
            onClick={async () => {
              setBusy(true);
              setMessage(t('Indexando el archivo…'));
              try {
                const r = await window.nodus.indexArchive();
                setMessage(
                  r.indexed > 0
                    ? t('Indexados {n} documentos para la búsqueda semántica.').replace('{n}', String(r.indexed))
                    : t('El archivo ya está indexado (o no hay proveedor de embeddings configurado).')
                );
              } catch (err) {
                setMessage(err instanceof Error ? err.message : String(err));
              } finally {
                setBusy(false);
              }
            }}
          />
        </div>
        <p className="text-xs text-neutral-500">
          {t('El Archivo guarda fuentes primarias (documentos, registros, fotografías). La bibliografía académica (libros, artículos, tesis) se gestiona en la Biblioteca importándola desde Zotero.')}
          {onOpenLibrary && (
            <button className="ml-1 text-indigo-400 hover:underline" onClick={onOpenLibrary}>
              {t('Ir a la Biblioteca')}
            </button>
          )}
        </p>
        {message && <p className="text-xs text-neutral-400">{message}</p>}

        <div className="flex flex-wrap items-center gap-2">
          <ArchiveFilterBar
            compact={isGenealogy}
            genealogyOnly={isGenealogy}
            docTypes={fDocTypes}
            onDocTypesChange={setFDocTypes}
            facets={fFacets}
            onFacetsChange={setFFacets}
            kinds={fKinds}
            onKindsChange={setFKinds}
            tags={fTags}
            tagsMode={fTagsMode}
            onTagsChange={setFTags}
            onTagsModeChange={setFTagsMode}
            availableTags={availableTags}
            personIds={fPersonIds}
            personsMode={fPersonsMode}
            onPersonIdsChange={setFPersonIds}
            onPersonsModeChange={setFPersonsMode}
            persons={treePersons}
            yearFrom={fYearFrom}
            yearTo={fYearTo}
            onYearFromChange={setFYearFrom}
            onYearToChange={setFYearTo}
            sort={sort}
            onSortChange={setSort}
            activeCount={activeFilterCount}
            onClear={clearFilters}
            folderIds={fFolderIds}
            onFolderIdsChange={setFFolderIds}
            folders={folderOptions.map((folder) => ({ value: folder.id, label: folder.label }))}
          />
          {!isGenealogy && folderOptions.length > 0 && (
            <div className="flex h-8 items-center overflow-hidden rounded-md border border-neutral-700 bg-neutral-900" style={{ width: 200 }}>
              <ChipSelectCell
                values={fFolderIds}
                options={folderOptions}
                multi
                onChange={setFFolderIds}
                placeholder={t('Carpeta…')}
              />
            </div>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <div style={{ minWidth: gridMinWidth }} className="text-sm">
          {/* Header row */}
          <div className="sticky top-0 z-10 flex border-b border-neutral-800 bg-neutral-950/95 backdrop-blur">
            <div className="shrink-0 border-r border-neutral-900" style={{ width: GUTTER_WIDTH }} />
            {ARCHIVE_COLUMNS.map((col) => (
              <div
                key={col.id}
                className="shrink-0 truncate border-r border-neutral-900 px-2 py-2 text-xs font-medium text-neutral-500"
                style={{ width: col.width }}
              >
                {t(col.label)}
              </div>
            ))}
          </div>

          {items.length === 0 ? (
            <p className="py-10 text-center text-sm text-neutral-500">
              {activeFilterCount > 0 || search.trim()
                ? t('Ningún documento coincide con los filtros.')
                : t('Este archivo está vacío. Añade fotos de registros, CSV/XLSX o escaneos; Nodus extraerá su texto (y una descripción visual de las imágenes) para poder buscarlos y citarlos.')}
            </p>
          ) : (
            items.map((it) => (
              <ArchiveRow
                key={it.itemId}
                item={it}
                persons={treePersons}
                tagOptions={tagOptions}
                folderOptions={folderOptions}
                isGenealogy={isGenealogy}
                onOpen={() => setSelected(it)}
                onReload={reload}
                onSetTags={(next) => setItemTags(it, next)}
                onSetFolders={(next) => setItemFolders(it, next)}
                onPatch={(patch) => patchItem(it, patch)}
              />
            ))
          )}
        </div>
      </div>

      <div className="shrink-0 border-t border-neutral-800 px-4 py-1.5 text-xs text-neutral-600">
        {t('{n} documentos').replace('{n}', String(items.length))}
      </div>

      {selected && (
        <ArchiveItemDetail
          key={selected.itemId}
          item={items.find((candidate) => candidate.itemId === selected.itemId) ?? selected}
          isGenealogy={isGenealogy}
          siblings={items}
          onNavigate={setSelected}
          onClose={() => setSelected(null)}
          onChanged={async () => {
            await reload();
          }}
        />
      )}
      {textEntry && (
        <TextEntryModal
          folderId={fFolderIds.length === 1 ? fFolderIds[0] : null}
          isGenealogy={isGenealogy}
          onClose={() => setTextEntry(false)}
          onSaved={async () => {
            setTextEntry(false);
            await reload();
          }}
        />
      )}
      {genealogyEntry && (
        <GenealogyArchiveEntryModal
          folders={folders}
          persons={treePersons}
          initialFolderIds={fFolderIds.length === 1 ? fFolderIds : []}
          onClose={() => setGenealogyEntry(false)}
          onSaved={async (result) => {
            setMessage(
              t('Añadidos: {a} · duplicados omitidos: {d}')
                .replace('{a}', String(result.added))
                .replace('{d}', String(result.duplicates))
            );
            await reload();
          }}
        />
      )}
    </div>
  );
}

function ArchiveActionButton({
  label,
  icon,
  primary = false,
  disabled,
  title,
  onClick,
}: {
  label: string;
  icon: string;
  primary?: boolean;
  disabled?: boolean;
  title?: string;
  onClick: () => void | Promise<void>;
}) {
  return (
    <span className="group/archive-action inline-flex" title={title ?? label}>
      <button
        className={`btn h-9 min-h-9 justify-center gap-0 px-2.5 py-0 ${primary ? 'btn-primary' : 'btn-ghost border border-neutral-700'}`}
        aria-label={label}
        disabled={disabled}
        onClick={() => void onClick()}
      >
        <Icon name={icon} size={15} />
        <span className="ml-0 max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-200 group-hover/archive-action:ml-1.5 group-hover/archive-action:max-w-40 group-hover/archive-action:opacity-100 group-focus-within/archive-action:ml-1.5 group-focus-within/archive-action:max-w-40 group-focus-within/archive-action:opacity-100">
          {label}
        </span>
      </button>
    </span>
  );
}

const ROW_ACTION_CLASS = 'grid h-7 w-7 shrink-0 place-items-center rounded text-neutral-500 hover:bg-neutral-800 hover:text-neutral-200';

/** One database-style row in the Archive grid: fixed cells with inline editing. */
function ArchiveRow({
  item,
  persons,
  tagOptions,
  folderOptions,
  isGenealogy,
  onOpen,
  onReload,
  onSetTags,
  onSetFolders,
  onPatch,
}: {
  item: ArchiveItem;
  persons: Person[];
  tagOptions: ChipOption[];
  folderOptions: ChipOption[];
  isGenealogy: boolean;
  onOpen: () => void;
  onReload: () => Promise<void>;
  onSetTags: (next: string[]) => void;
  onSetFolders: (next: string[]) => void;
  onPatch: (patch: Parameters<typeof window.nodus.updateArchiveItem>[1]) => void;
}) {
  const col = (id: string) => ARCHIVE_COLUMNS.find((c) => c.id === id)!.width;
  return (
    <div className="flex min-h-[40px] items-stretch border-b border-neutral-900 hover:bg-neutral-900/30">
      {/* Gutter: expand into the full-record modal. */}
      <div className="flex shrink-0 items-center justify-center border-r border-neutral-900" style={{ width: GUTTER_WIDTH }}>
        <button
          className="rounded p-1 text-neutral-500 hover:bg-neutral-800 hover:text-neutral-200"
          title={t('Abrir ficha')}
          onClick={onOpen}
        >
          <Icon name="maximize" size={14} />
        </button>
      </div>
      {/* Nombre */}
      <div className="shrink-0 overflow-hidden border-r border-neutral-900" style={{ width: col('title') }}>
        <LongTextCell value={item.title} markdown={false} onChange={(v) => onPatch({ title: v ?? t('Sin título') })} />
      </div>
      {/* Descripción */}
      <div className="shrink-0 overflow-hidden border-r border-neutral-900" style={{ width: col('description') }}>
        <LongTextCell value={item.description} markdown={false} onChange={(v) => onPatch({ description: v })} />
      </div>
      {/* Archivo (kind) */}
      <div className="flex shrink-0 items-center overflow-hidden border-r border-neutral-900 pl-2 pr-1" style={{ width: col('file') }}>
        <button className="flex h-full min-w-0 flex-1 items-center gap-1.5 text-left" title={t('Ver documento')} onClick={onOpen}>
          <Icon name={ARCHIVE_KIND_ICON[item.kind]} size={15} className="shrink-0 text-neutral-400" />
          <span className="truncate text-[11px] uppercase text-neutral-500">{item.kind}</span>
        </button>
        {item.hasBlob && (
          <>
            <button className={ROW_ACTION_CLASS} aria-label={t('Abrir con su aplicación')} title={t('Abrir con su aplicación')} onClick={() => void openArchiveFile(item.itemId)}>
              <Icon name="external" size={14} />
            </button>
            <button className={ROW_ACTION_CLASS} aria-label={t('Descargar una copia')} title={t('Descargar una copia')} onClick={() => void saveArchiveFile(item.itemId)}>
              <Icon name="download" size={14} />
            </button>
          </>
        )}
      </div>
      {/* Tipo de documento */}
      <div className="shrink-0 overflow-hidden border-r border-neutral-900" style={{ width: col('docType') }}>
        <DocTypePicker value={item.docType} onChange={(id) => onPatch({ docType: id })} placeholder={t('Sin tipo')} fill genealogyFilter={isGenealogy} />
      </div>
      {/* Año (derived, read-only) */}
      <div className="flex shrink-0 items-center overflow-hidden border-r border-neutral-900 px-2 text-neutral-400" style={{ width: col('year') }}>
        {item.year ?? <span className="text-neutral-700">—</span>}
      </div>
      {/* Personas */}
      <div className="flex shrink-0 items-center overflow-x-auto border-r border-neutral-900 px-2 py-1" style={{ width: col('persons') }}>
        <PersonLinkPicker item={item} persons={persons} onChanged={onReload} />
      </div>
      {/* Fuente */}
      <div className="shrink-0 overflow-hidden border-r border-neutral-900" style={{ width: col('source') }}>
        <TextCell value={item.source} inputType="text" onChange={(v) => onPatch({ source: v })} />
      </div>
      {/* Etiquetas */}
      <div className="shrink-0 overflow-hidden border-r border-neutral-900" style={{ width: col('tags') }}>
        <ChipSelectCell values={item.tags} options={tagOptions} multi onChange={onSetTags} allowCreate onCreate={(label) => onSetTags([...item.tags, label])} placeholder={t('Etiquetas…')} />
      </div>
      {/* Carpeta */}
      <div className="shrink-0 overflow-hidden border-r border-neutral-900" style={{ width: col('folders') }}>
        <ChipSelectCell values={item.folderIds} options={folderOptions} multi onChange={onSetFolders} placeholder={t('Carpeta…')} />
      </div>
      {/* Texto detectado (read-only preview → opens the record) */}
      <div className="shrink-0 overflow-hidden border-r border-neutral-900" style={{ width: col('text') }}>
        <button
          className="h-full w-full px-2 py-1 text-left text-xs text-neutral-500 hover:bg-neutral-800/40"
          onClick={onOpen}
          title={item.extractedText ?? ''}
        >
          {item.extractedText ? (
            <span className="line-clamp-2">{item.extractedText.slice(0, 160)}</span>
          ) : (
            <span className="text-neutral-700">—</span>
          )}
        </button>
      </div>
    </div>
  );
}

/** Create a typed text entry (diary page, note, memoir) with no file. */
function TextEntryModal({
  folderId,
  isGenealogy,
  onClose,
  onSaved,
}: {
  folderId: string | null;
  isGenealogy: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  // Start unclassified so the picker reads as a clear "choose a type" prompt rather
  // than silently defaulting to "Notas".
  const [docType, setDocType] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [metadata, setMetadata] = useState<Record<string, string>>({});
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!title.trim() && !content.trim()) return;
    setBusy(true);
    try {
      await window.nodus.createArchiveTextEntry({
        title: title.trim() || t('Entrada sin título'),
        content,
        folderId,
        docType,
        metadata,
        source: source.trim() || null,
      });
      await onSaved();
    } finally {
      setBusy(false);
    }
  };

  const fieldLabel = 'mb-1 block text-xs font-semibold uppercase tracking-wide text-neutral-500';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <div className="card-modal flex max-h-[85vh] w-full max-w-lg flex-col p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex shrink-0 items-center gap-2">
          <Icon name="edit" size={16} className="text-indigo-300" />
          <h2 className="font-semibold">{t('Nueva entrada de texto')}</h2>
          <button className="btn btn-ghost ml-auto px-2 py-1" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          <div>
            <label className={fieldLabel}>{t('Título')}</label>
            <input
              className="input h-9 w-full text-sm"
              placeholder={t('Título de la entrada')}
              value={title}
              autoFocus
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div>
            <label className={fieldLabel}>{t('Tipo de documento')}</label>
            <DocTypeSelect
              value={docType}
              onChange={setDocType}
              emptyLabel="Elegir tipo de documento…"
              genealogyFilter={isGenealogy}
            />
            {getArchiveDocType(docType) && (
              <div className="mt-2 rounded-md border border-neutral-800 p-3">
                <DocTypeForm docType={docType} values={metadata} onChange={(k, v) => setMetadata((m) => ({ ...m, [k]: v }))} />
              </div>
            )}
          </div>

          <div>
            <label className={fieldLabel}>{t('Fuente')}</label>
            <input
              className="input h-9 w-full text-sm"
              placeholder={t('Opcional: archivo, repositorio, cita, URL…')}
              value={source}
              onChange={(e) => setSource(e.target.value)}
            />
          </div>

          <div>
            <label className={fieldLabel}>{t('Contenido')}</label>
            <textarea
              className="input min-h-[9rem] w-full resize-y text-sm"
              placeholder={t('Escribe el contenido (se indexa para búsqueda)…')}
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          </div>
        </div>
        <div className="mt-4 flex shrink-0 justify-end gap-2 border-t border-neutral-800 pt-3">
          <button className="btn btn-ghost" onClick={onClose}>
            {t('Cancelar')}
          </button>
          <button className="btn btn-primary" disabled={busy} onClick={() => void save()}>
            {t('Guardar')}
          </button>
        </div>
      </div>
    </div>
  );
}
