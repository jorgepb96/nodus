import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  ArchiveItem,
  DocumentLinkSuggestion,
  HistoricalEvent,
  EventTypeValue,
  HistoricalEventType,
  Kin,
  KinSuggestion,
  MatchCandidatePair,
  Person,
  PersonSex,
  PortraitFocus,
  RecordEvidence,
} from '@shared/types';
import { dragPortraitFocus } from '@shared/portraitFraming';
import { detectPersonConflicts } from '@shared/conflictDetection';
import { Icon } from './ui';
import { PersonPortrait } from './PersonPortrait';
import { ArchiveItemDetail } from './ArchiveItemDetail';
import { PersonDocumentsTable } from './PersonDocumentsSection';
import { EVENT_TYPE_LABEL, FACT_LABEL } from './personLabels';
import { MarkdownNotesEditor } from './MarkdownNotesEditor';
import { RelationsSection } from './RelationsSection';
import { PersonPlacesSection } from './PersonPlacesSection';
import { KinshipEditor } from './KinshipEditor';
import {
  PERSON_DOSSIER_ACTION_BUTTON_CLASS,
  PERSON_DOSSIER_ADD_BUTTON_CLASS,
  PERSON_DOSSIER_SECTION_CLASS,
  RECORD_BUTTON_CLASS,
  RECORD_DIVIDER_CLASS,
  RECORD_HEADING_CLASS,
  RECORD_ICON_BUTTON_CLASS,
  RECORD_SMALL_ICON_BUTTON_CLASS,
} from './personDossierLayout';
import { confirm } from './feedback';
import { useDismissableLayer } from '../hooks';
import { t, tx } from '../i18n';
import { eventTypeLabel } from '@shared/eventTypes';
import { EventTypePicker } from './EventTypePicker';
import { ConfiguredPlacePicker, type PlaceSelection } from './ConfiguredPlacePicker';

const STRENGTH_STYLE: Record<string, string> = {
  alta: 'bg-emerald-900/40 text-emerald-300',
  media: 'bg-amber-900/40 text-amber-300',
  baja: 'bg-neutral-800 text-neutral-400',
};

function lifeSpan(p: Person): string {
  const b = p.birthDate?.trim();
  const d = p.deathDate?.trim();
  if (b && d) return `${b} – ${d}`;
  if (b) return `n. ${b}`;
  if (d) return `†︎ ${d}`;
  return '';
}

const SEX_LABEL: Record<string, string> = { male: 'Hombre', female: 'Mujer', unknown: 'Sin determinar' };

const EVENT_TYPE_OPTIONS: HistoricalEventType[] = [
  'birth',
  'baptism',
  'marriage',
  'death',
  'burial',
  'census',
  'residence',
  'migration',
  'occupation',
  'other',
];

type DossierTab = 'summary' | 'family' | 'life' | 'documents';

/**
 * The full, ordered picture of a person: an on-demand AI biography, AI identity
 * suggestions, kinship, life events, linked documents, cited evidence and any
 * conflicting facts. Used both in the Personas view and from a tree node.
 */
export function PersonDossier({
  person,
  onChanged,
  onClose,
  onNavigate,
  extraActions,
}: {
  person: Person;
  onChanged: () => Promise<void>;
  onClose?: () => void;
  onNavigate?: (personId: string) => void;
  extraActions?: React.ReactNode;
}) {
  const [events, setEvents] = useState<HistoricalEvent[]>([]);
  const [evidence, setEvidence] = useState<RecordEvidence[]>([]);
  const [kin, setKin] = useState<Kin | null>(null);
  const [persons, setPersons] = useState<Person[]>([]);
  const [documents, setDocuments] = useState<ArchiveItem[]>([]);
  const [suggestions, setSuggestions] = useState<MatchCandidatePair[]>([]);
  const [kinSuggestions, setKinSuggestions] = useState<KinSuggestion[]>([]);
  const [docSuggestions, setDocSuggestions] = useState<DocumentLinkSuggestion[]>([]);
  const [hiddenDocs, setHiddenDocs] = useState<Set<string>>(new Set());
  const [bioBusy, setBioBusy] = useState(false);
  const [bioMsg, setBioMsg] = useState<string | null>(null);
  const [editingBasics, setEditingBasics] = useState(false);
  const [tab, setTab] = useState<DossierTab>('summary');
  const [openDocument, setOpenDocument] = useState<ArchiveItem | null>(null);

  const load = useCallback(async () => {
    void window.nodus.listEvents({ personId: person.personId }).then(setEvents);
    void window.nodus.listRecordEvidence('person', person.personId).then(setEvidence);
    void window.nodus.kinOf(person.personId).then(setKin);
    void window.nodus.listPersons().then(setPersons);
    void window.nodus.listArchiveItemsForPerson(person.personId).then(setDocuments);
    void window.nodus.findMatches().then((all) =>
      setSuggestions(all.filter((m) => m.aId === person.personId || m.bId === person.personId))
    );
    void window.nodus.kinSuggestionsForPerson(person.personId).then(setKinSuggestions);
    void window.nodus.suggestDocumentsForPerson(person.personId).then(setDocSuggestions);
  }, [person.personId]);

  useEffect(() => {
    void load();
  }, [load]);

  const conflicts = useMemo(
    () =>
      detectPersonConflicts({
        birthDate: person.birthDate,
        deathDate: person.deathDate,
        events: events.map((e) => ({ type: e.type, date: e.date })),
      }),
    [person.birthDate, person.deathDate, events]
  );

  const generateBio = async () => {
    setBioBusy(true);
    setBioMsg(null);
    try {
      const r = await window.nodus.generatePersonBiography(person.personId);
      if (r.noEvidence) setBioMsg(t('Aún no hay evidencia suficiente para redactar una biografía.'));
      await onChanged();
    } catch (err) {
      setBioMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBioBusy(false);
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: t('Eliminar persona'),
      message: t('¿Eliminar esta persona y su evidencia? Los eventos en que participa se conservan.'),
      confirmLabel: t('Eliminar'),
      danger: true,
    });
    if (!ok) return;
    await window.nodus.deletePerson(person.personId);
    onClose?.();
    await onChanged();
  };

  const tabs: Array<{ id: DossierTab; label: string; count?: number }> = [
    { id: 'summary', label: t('Resumen') },
    { id: 'documents', label: t('Documentos'), count: documents.length },
    { id: 'family', label: t('Relaciones') },
    { id: 'life', label: t('Eventos y lugares'), count: events.length },
  ];

  const other = (m: MatchCandidatePair) => (m.aId === person.personId ? m.b : m.a);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <header className="shrink-0 border-b border-neutral-200 px-6 pt-5 dark:border-neutral-800">
        <div className="flex items-start gap-4">
          <PortraitEditor person={person} onChanged={onChanged} />
          <div className="min-w-0 flex-1 self-center">
            <h2 className="text-xl font-semibold leading-7">{person.displayName}</h2>
            <p className="mt-0.5 text-sm text-neutral-500">
              {t(SEX_LABEL[person.sex] ?? 'Sin determinar')}
              {lifeSpan(person) ? ` · ${lifeSpan(person)}` : ''}
            </p>
            {person.nationalId && (
              <p className="mt-0.5 text-xs text-neutral-500">{t('Identificador nacional')}: {person.nationalId}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {extraActions}
            <button className={RECORD_BUTTON_CLASS} aria-pressed={editingBasics} onClick={() => setEditingBasics((v) => !v)}>
              <Icon name="edit" size={14} /> {t('Editar datos')}
            </button>
            <button
              className={`${RECORD_ICON_BUTTON_CLASS} text-red-600 dark:text-red-300`}
              title={t('Eliminar persona')}
              aria-label={t('Eliminar persona')}
              onClick={() => void remove()}
            >
              <Icon name="trash" size={15} />
            </button>
            {onClose && (
              <>
                <span className={RECORD_DIVIDER_CLASS} />
                <button className={RECORD_ICON_BUTTON_CLASS} onClick={onClose} aria-label={t('Cerrar')} title={t('Cerrar')}>
                  <Icon name="x" size={16} />
                </button>
              </>
            )}
          </div>
        </div>
        <div className="-mb-px mt-4 flex gap-6 overflow-x-auto" role="tablist" aria-label={t('Secciones de la ficha')}>
          {tabs.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={tab === entry.id}
              data-testid={`person-dossier-tab-${entry.id}`}
              className={`flex h-10 shrink-0 items-center gap-1.5 border-b-2 text-sm font-medium transition-colors ${
                tab === entry.id
                  ? 'border-indigo-500 text-neutral-900 dark:text-neutral-100'
                  : 'border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
              }`}
              onClick={() => setTab(entry.id)}
            >
              {entry.label}
              {entry.count != null && entry.count > 0 && (
                <span className="rounded-full bg-neutral-100 px-1.5 text-[11px] tabular-nums leading-5 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">{entry.count}</span>
              )}
            </button>
          ))}
        </div>
      </header>

      {editingBasics && (
        <div className="shrink-0 px-6 pt-5">
          <PersonBasicsEditor
            person={person}
            onClose={() => setEditingBasics(false)}
            onSaved={async () => {
              setEditingBasics(false);
              await onChanged();
            }}
          />
        </div>
      )}

      <div key={tab} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6" role="tabpanel">
        {tab === 'summary' && (
          <>
            {/* AI identity suggestions. */}
            {suggestions.length > 0 && (
              <section className="rounded-md border border-amber-900/50 bg-amber-950/10 p-3">
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-300">
                  <Icon name="bulb" size={13} /> {t('Sugerencias de la IA')}
                </h3>
                <ul className="space-y-2">
                  {suggestions.map((m) => {
                    const o = other(m);
                    return (
                      <li key={`${m.aId}-${m.bId}`} className="rounded-md border border-neutral-800 p-2">
                        <p className="text-sm text-neutral-200">
                          {tx('¿Es la misma persona que {name}?', { name: o.displayName })}
                          <span className="text-neutral-500"> · {m.reasons.map((r) => t(r)).join(', ')}</span>
                        </p>
                        <div className="mt-2.5 flex flex-row-reverse gap-2">
                          <button
                            className="btn btn-primary h-8 px-3 text-xs"
                            onClick={async () => {
                              await window.nodus.mergePersons(person.personId, o.personId);
                              await onChanged();
                              await load();
                            }}
                          >
                            {t('Fusionar aquí')}
                          </button>
                          <button
                            className="btn btn-ghost h-8 border border-neutral-700 px-3 text-xs"
                            onClick={async () => {
                              await window.nodus.dismissMatch(person.personId, o.personId);
                              await load();
                            }}
                          >
                            {t('No es la misma')}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {/* Evidence-driven kinship suggestions: the AI proposes, the user confirms. */}
            {kinSuggestions.length > 0 && (
              <section className="rounded-md border border-indigo-900/50 bg-indigo-950/10 p-3">
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-300">
                  <Icon name="tree" size={13} /> {t('Parentescos sugeridos')}
                </h3>
                <p className="mb-2 text-[11px] text-neutral-500">
                  {t('Propuestas a partir de la evidencia. Nada se añade al árbol sin tu confirmación.')}
                </p>
                <ul className="space-y-2">
                  {kinSuggestions.map((s) => (
                    <li key={s.suggestionId} className="rounded-md border border-neutral-800 p-2">
                      <div className="flex items-start gap-2">
                        <p className="flex-1 text-sm text-neutral-200">
                          {s.type === 'spouse'
                            ? tx('¿{a} y {b} eran cónyuges?', { a: s.fromName, b: s.toName })
                            : tx('¿{parent} era progenitor(a) de {child}?', { parent: s.fromName, child: s.toName })}
                        </p>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] uppercase ${STRENGTH_STYLE[s.strength] ?? STRENGTH_STYLE.baja}`}>
                          {t(s.strength)}
                        </span>
                      </div>
                      {s.evidence.some((ev) => ev.quote) && (
                        <ul className="mt-1.5 space-y-1 border-l-2 border-neutral-800 pl-2">
                          {s.evidence
                            .filter((ev) => ev.quote)
                            .slice(0, 3)
                            .map((ev) => (
                              <li key={ev.id} className="text-xs italic text-neutral-400">
                                “{ev.quote}”
                                <span className="not-italic text-neutral-600">
                                  {' '}
                                  · {ev.signal === 'explicit_claim' ? t('mención explícita') : t('registro')}
                                  {ev.location ? ` · ${ev.location}` : ''}
                                </span>
                              </li>
                            ))}
                        </ul>
                      )}
                      <div className="mt-2.5 flex flex-row-reverse gap-2">
                        <button
                          className="btn btn-primary h-8 px-3 text-xs"
                          onClick={async () => {
                            await window.nodus.confirmKinSuggestion(s.suggestionId);
                            await onChanged();
                            await load();
                          }}
                        >
                          {t('Confirmar parentesco')}
                        </button>
                        <button
                          className="btn btn-ghost h-8 border border-neutral-700 px-3 text-xs text-neutral-400"
                          onClick={async () => {
                            await window.nodus.dismissKinSuggestion(s.suggestionId);
                            await load();
                          }}
                        >
                          {t('Descartar')}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {conflicts.length > 0 && (
              <section className="rounded-md border border-amber-900/60 bg-amber-950/20 p-3">
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-300">
                  <Icon name="alert" size={14} /> {t('Hechos en conflicto')}
                </h3>
                <ul className="space-y-2">
                  {conflicts.map((c) => (
                    <li key={c.fact} className="text-sm">
                      <span className="text-neutral-300">
                        {tx('Fechas de {fact} discrepantes ({span} años):', { fact: t(FACT_LABEL[c.fact] ?? c.fact), span: String(c.spanYears) })}
                      </span>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {c.values.map((v, i) => (
                          <span key={i} className="rounded-full bg-neutral-800 px-2 py-0.5 text-xs text-neutral-300">
                            {v.date} <span className="text-neutral-500">· {t(v.label)}</span>
                          </span>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className={PERSON_DOSSIER_SECTION_CLASS} data-testid="person-dossier-kinship">
              <h3 className={`mb-2 ${RECORD_HEADING_CLASS}`}>{t('Parentesco')}</h3>
              {kin && (kin.parents.length || kin.spouses.length || kin.children.length || kin.siblings.length) > 0 ? (
                <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  <KinRow label={t('Padres')} people={kin.parents} onNavigate={onNavigate} />
                  <KinRow label={t('Cónyuges')} people={kin.spouses} onNavigate={onNavigate} />
                  <KinRow label={t('Hijos')} people={kin.children} onNavigate={onNavigate} />
                  <KinRow label={t('Hermanos')} people={kin.siblings} onNavigate={onNavigate} />
                </div>
              ) : (
                <p className="text-sm text-neutral-500">{t('Sin parentesco por ahora')}</p>
              )}
            </section>

            {/* Biography — generated only on demand. */}
            <section className={PERSON_DOSSIER_SECTION_CLASS} data-testid="person-dossier-biography">
              <div className="mb-2 flex items-center gap-2">
                <h3 className={RECORD_HEADING_CLASS}>{t('Biografía')}</h3>
                <button
                  className={`${PERSON_DOSSIER_ACTION_BUTTON_CLASS} ml-auto`}
                  disabled={bioBusy}
                  onClick={() => void generateBio()}
                >
                  <Icon name="wand" size={13} /> {bioBusy ? t('Generando…') : person.biography ? t('Regenerar') : t('Generar biografía')}
                </button>
              </div>
              {person.biography ? (
                <p className="whitespace-pre-wrap text-sm leading-6 text-neutral-200">{person.biography}</p>
              ) : (
                <p className="text-sm text-neutral-500">{t('Genera un resumen biográfico a partir de la evidencia disponible.')}</p>
              )}
              {bioMsg && <p className="mt-2 text-xs text-amber-300">{bioMsg}</p>}
            </section>

            <section className={PERSON_DOSSIER_SECTION_CLASS} data-testid="person-dossier-notes">
              <h3 className={`mb-2 ${RECORD_HEADING_CLASS}`}>{t('Notas')}</h3>
              <MarkdownNotesEditor
                value={person.notes}
                placeholder={t('Notas libres sobre esta persona, en Markdown…')}
                onSave={async (next) => {
                  await window.nodus.updatePerson(person.personId, { notes: next || null });
                  await onChanged();
                }}
              />
            </section>

            <NameVariantsEditor person={person} onChanged={onChanged} />
          </>
        )}

        {tab === 'family' && (
          <>
            <KinshipEditor
              person={person}
              persons={persons}
              onChanged={async () => {
                await load();
                await onChanged();
              }}
            />

            <RelationsSection personId={person.personId} onNavigate={onNavigate} />
          </>
        )}

        {tab === 'life' && (
          <>
            <EventsEditor personId={person.personId} events={events} onChanged={load} />

            <PersonPlacesSection personId={person.personId} />
          </>
        )}

        {tab === 'documents' && (
          <>
            <section data-testid="person-dossier-documents">
              <PersonDocumentsTable documents={documents} onOpen={setOpenDocument} />
              {docSuggestions.filter((d) => !hiddenDocs.has(d.itemId)).length > 0 && (
                <div className="mt-3">
                  <h4 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-indigo-300">
                    <Icon name="bulb" size={12} /> {t('Documentos que podrían tratar sobre esta persona')}
                  </h4>
                  <ul className="space-y-1.5">
                    {docSuggestions
                      .filter((d) => !hiddenDocs.has(d.itemId))
                      .map((d) => (
                        <li key={d.itemId} className="flex items-center gap-2 rounded-md border border-indigo-900/40 bg-indigo-950/10 px-3 py-2 text-sm">
                          <span className="min-w-0 flex-1 truncate text-neutral-200" title={d.title}>{d.title}</span>
                          <span className="shrink-0 text-[11px] text-neutral-500">
                            {d.reason === 'semantic' ? tx('similitud {n}', { n: d.score.toFixed(2) }) : t('nombre citado')}
                          </span>
                          <button
                            className={RECORD_SMALL_ICON_BUTTON_CLASS}
                            aria-label={t('Ver documento')}
                            title={t('Ver documento')}
                            onClick={() => void window.nodus.getArchiveItem(d.itemId).then(setOpenDocument)}
                          >
                            <Icon name="eye" size={15} />
                          </button>
                          <button
                            className="btn btn-primary h-8 shrink-0 px-3 text-xs"
                            onClick={async () => {
                              await window.nodus.linkArchivePerson(d.itemId, person.personId);
                              await load();
                            }}
                          >
                            {t('Vincular')}
                          </button>
                          <button
                            className="btn btn-ghost h-8 shrink-0 border border-neutral-700 px-3 text-xs text-neutral-400"
                            onClick={() => setHiddenDocs((prev) => new Set(prev).add(d.itemId))}
                          >
                            {t('Ocultar')}
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              )}
            </section>

            <section className={PERSON_DOSSIER_SECTION_CLASS} data-testid="person-dossier-evidence">
              <h3 className={`mb-2 ${RECORD_HEADING_CLASS}`}>
                {t('Evidencia')} <span className="text-neutral-600">({evidence.length})</span>
              </h3>
              {evidence.length === 0 ? (
                <p className="text-sm text-neutral-500">{t('Sin evidencia adjunta.')}</p>
              ) : (
                <ul className="space-y-2">
                  {evidence.map((ev) => (
                    <li key={ev.id} className="rounded-md border border-neutral-800 bg-neutral-900/40 px-3 py-2">
                      {ev.quote ? <p className="text-sm italic text-neutral-300">“{ev.quote}”</p> : null}
                      <div className="mt-1 flex min-h-8 items-center gap-2">
                        <p className="min-w-0 flex-1 text-xs text-neutral-500">
                          {ev.sourceKind === 'archive' ? t('Archivo') : t('Fuente')}
                          {ev.location ? ` · ${ev.location}` : ''}
                        </p>
                        {ev.sourceKind === 'archive' && ev.nodusId && (
                          <button
                            className={RECORD_SMALL_ICON_BUTTON_CLASS}
                            aria-label={t('Ver documento')}
                            title={t('Ver documento')}
                            onClick={() => void window.nodus.getArchiveItem(ev.nodusId!).then(setOpenDocument)}
                          >
                            <Icon name="eye" size={15} />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>

      {openDocument && (
        <ArchiveItemDetail
          key={openDocument.itemId}
          item={[...documents, openDocument].find((d) => d.itemId === openDocument.itemId)!}
          isGenealogy
          siblings={documents}
          onNavigate={setOpenDocument}
          onClose={() => setOpenDocument(null)}
          onChanged={load}
        />
      )}
    </div>
  );
}

/** Inline editor for a person's core fields (name, sex, dates), written directly. */
function PersonBasicsEditor({
  person,
  onSaved,
  onClose,
}: {
  person: Person;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const [displayName, setDisplayName] = useState(person.displayName);
  const [nationalId, setNationalId] = useState(person.nationalId ?? '');
  const [sex, setSex] = useState<PersonSex>(person.sex);
  const [birthDate, setBirthDate] = useState(person.birthDate ?? '');
  const [deathDate, setDeathDate] = useState(person.deathDate ?? '');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!displayName.trim()) return;
    setSaving(true);
    try {
      await window.nodus.updatePerson(person.personId, {
        displayName: displayName.trim(),
        nationalId: nationalId.trim() || null,
        sex,
        birthDate: birthDate.trim() || null,
        deathDate: deathDate.trim() || null,
      });
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2 rounded-md border border-neutral-800 bg-neutral-900/40 p-3">
      <input
        className="input h-8 w-full text-sm"
        value={displayName}
        onChange={(e) => setDisplayName(e.target.value)}
        placeholder={t('Nombre completo')}
      />
      <input
        className="input h-8 w-full text-sm"
        value={nationalId}
        onChange={(e) => setNationalId(e.target.value)}
        placeholder={t('Identificador nacional (opcional)')}
        aria-label={t('Identificador nacional (opcional)')}
      />
      <div className="grid grid-cols-3 gap-2">
        <select className="input h-8 text-sm" value={sex} onChange={(e) => setSex(e.target.value as PersonSex)}>
          <option value="unknown">{t('Sin determinar')}</option>
          <option value="male">{t('Hombre')}</option>
          <option value="female">{t('Mujer')}</option>
        </select>
        <input
          className="input h-8 text-sm"
          value={birthDate}
          onChange={(e) => setBirthDate(e.target.value)}
          placeholder={t('Nacimiento')}
        />
        <input
          className="input h-8 text-sm"
          value={deathDate}
          onChange={(e) => setDeathDate(e.target.value)}
          placeholder={t('Defunción')}
        />
      </div>
      <p className="text-[11px] text-neutral-500">{t('Las fechas pueden ser inciertas: "c. 1850", "antes de 1880".')}</p>
      <div className="flex justify-end gap-2 pt-1">
        <button className={RECORD_BUTTON_CLASS} onClick={onClose} disabled={saving}>
          {t('Cancelar')}
        </button>
        <button className="btn btn-primary h-9 px-3 text-xs" disabled={saving || !displayName.trim()} onClick={() => void save()}>
          {saving ? t('Guardando…') : t('Guardar')}
        </button>
      </div>
    </div>
  );
}

/** Add or remove name variants/spellings for a person. */
function NameVariantsEditor({ person, onChanged }: { person: Person; onChanged: () => Promise<void> }) {
  const [modalOpen, setModalOpen] = useState(false);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);

  const add = async () => {
    const name = value.trim();
    if (!name) return;
    setSaving(true);
    try {
      await window.nodus.addPersonName(person.personId, name, 'variante');
      setValue('');
      setModalOpen(false);
      await onChanged();
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={PERSON_DOSSIER_SECTION_CLASS} data-testid="person-dossier-name-variants">
      <div className="mb-2 flex items-center gap-2">
        <h3 className={RECORD_HEADING_CLASS}>{t('Variantes del nombre')}</h3>
        <button className={`${PERSON_DOSSIER_ADD_BUTTON_CLASS} ml-auto`} title={t('Añadir')} aria-label={t('Añadir variante')} onClick={() => { setValue(''); setModalOpen(true); }}>
          <Icon name="plus" size={14} />
        </button>
      </div>
      {person.names.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {person.names.map((n) => (
            <span key={n.name} className="rounded-full bg-neutral-800 px-2.5 py-1 text-xs text-neutral-300">
              {n.name}
              {n.kind ? <span className="text-neutral-500"> · {n.kind}</span> : null}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-sm text-neutral-500">{t('Sin variantes del nombre registradas.')}</p>
      )}
      {modalOpen && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setModalOpen(false); }}>
          <section className="card-modal w-full max-w-lg p-5" role="dialog" aria-modal="true" aria-labelledby="name-variant-modal-title">
            <div className="mb-4 flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h3 id="name-variant-modal-title" className="text-base font-semibold text-neutral-100">{t('Nueva variante del nombre')}</h3>
                <p className="mt-1 text-xs text-neutral-500">{t('Añade otra grafía o forma documentada del nombre.')}</p>
              </div>
              <button className="btn btn-ghost h-8 w-8 shrink-0 p-0 text-neutral-400" aria-label={t('Cerrar')} disabled={saving} onClick={() => setModalOpen(false)}><Icon name="x" size={15} /></button>
            </div>
            <input
              className="input h-9 w-full text-sm"
              value={value}
              autoFocus
              placeholder={t('Nueva variante del nombre…')}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && void add()}
            />
            <div className="mt-4 flex justify-end gap-2 border-t border-neutral-800 pt-3">
              <button className="btn btn-ghost border border-neutral-700 px-3 text-xs" disabled={saving} onClick={() => setModalOpen(false)}>{t('Cancelar')}</button>
              <button className="btn btn-primary min-w-32" disabled={saving || !value.trim()} onClick={() => void add()}>{saving ? t('Guardando…') : t('Guardar')}</button>
            </div>
          </section>
        </div>,
        document.body
      )}
    </section>
  );
}

/** Add, edit and delete a person's life events (type, date, place, notes). The
 *  person is added as the event's principal participant on creation. */
function EventsEditor({
  personId,
  events,
  onChanged,
}: {
  personId: string;
  events: HistoricalEvent[];
  onChanged: () => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const removeEvent = async (eventId: string) => {
    const ok = await confirm({ title: t('Eliminar evento'), message: t('¿Eliminar este evento?'), confirmLabel: t('Eliminar'), danger: true });
    if (!ok) return;
    await window.nodus.deleteEvent(eventId);
    await onChanged();
  };

  return (
    <section className={PERSON_DOSSIER_SECTION_CLASS} data-testid="person-dossier-life-events">
      <div className="mb-2 flex items-center gap-2">
        <h3 className={RECORD_HEADING_CLASS}>
          {t('Eventos de su vida')} <span className="text-neutral-600">({events.length})</span>
        </h3>
        <button className={`${PERSON_DOSSIER_ADD_BUTTON_CLASS} ml-auto`} title={t('Añadir')} aria-label={t('Añadir evento')} onClick={() => setAdding(true)}>
          <Icon name="plus" size={14} />
        </button>
      </div>

      {adding && (
        <EventForm
          personId={personId}
          onSaved={async () => {
            setAdding(false);
            await onChanged();
          }}
          onCancel={() => setAdding(false)}
        />
      )}

      {events.length === 0 ? (
        <p className="text-sm text-neutral-500">{t('Sin eventos registrados.')}</p>
      ) : (
        <ul className="space-y-1.5">
          {events.map((e) => (
              <li key={e.eventId} className="flex items-center gap-2 rounded-md border border-neutral-800 px-3 py-2 text-sm">
                <span className="font-medium text-neutral-200">{t(eventTypeLabel(e.type, EVENT_TYPE_LABEL))}</span>
                {e.date ? <span className="text-neutral-400">· {e.date}</span> : null}
                {e.placeName ? <span className="text-neutral-500">· {e.placeName}</span> : null}
                <div className="ml-auto flex shrink-0 gap-1">
                  <button className="btn btn-ghost h-7 w-7 p-0 text-neutral-400 hover:text-neutral-200" title={t('Editar')} onClick={() => setEditingId(e.eventId)}>
                    <Icon name="edit" size={14} />
                  </button>
                  <button className="btn btn-ghost h-7 w-7 p-0 text-red-300 hover:text-red-200" title={t('Eliminar')} onClick={() => void removeEvent(e.eventId)}>
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              </li>
          ))}
        </ul>
      )}
      {editingId && (() => {
        const event = events.find((candidate) => candidate.eventId === editingId);
        return event ? (
          <EventForm
            personId={personId}
            event={event}
            onSaved={async () => {
              setEditingId(null);
              await onChanged();
            }}
            onCancel={() => setEditingId(null)}
          />
        ) : null;
      })()}
    </section>
  );
}

/** Create or edit a single event. Places are resolved/created by name. */
function EventForm({
  personId,
  event,
  onSaved,
  onCancel,
}: {
  personId: string;
  event?: HistoricalEvent;
  onSaved: () => Promise<void>;
  onCancel: () => void;
}) {
  const [type, setType] = useState<EventTypeValue>(event?.type ?? 'birth');
  const [date, setDate] = useState(event?.date ?? '');
  const [place, setPlace] = useState<PlaceSelection | null>(
    event?.placeId && event.placeName ? { placeId: event.placeId, name: event.placeName } : null
  );
  const [notes, setNotes] = useState(event?.notes ?? '');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const placeId = place?.placeId ?? null;
      if (event) {
        await window.nodus.updateEvent(event.eventId, { type, date: date.trim() || null, placeId, notes: notes.trim() || null });
      } else {
        await window.nodus.createEvent({
          type,
          date: date.trim() || null,
          placeId,
          notes: notes.trim() || null,
          participants: [{ personId, role: 'principal' }],
        });
      }
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 p-4" onMouseDown={(mouseEvent) => { if (mouseEvent.target === mouseEvent.currentTarget && !saving) onCancel(); }}>
      <section className="card-modal max-h-[90vh] w-full max-w-lg overflow-y-auto p-5" role="dialog" aria-modal="true" aria-labelledby="person-event-modal-title">
        <div className="mb-4 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h3 id="person-event-modal-title" className="text-base font-semibold text-neutral-100">{event ? t('Editar evento') : t('Nuevo evento')}</h3>
            <p className="mt-1 text-xs text-neutral-500">{t('Registra el tipo, la fecha, el lugar y las notas del evento.')}</p>
          </div>
          <button className="btn btn-ghost h-8 w-8 shrink-0 p-0 text-neutral-400" aria-label={t('Cerrar')} disabled={saving} onClick={onCancel}><Icon name="x" size={15} /></button>
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <EventTypePicker
              value={type}
              onChange={setType}
              scope="records"
              builtInTypes={EVENT_TYPE_OPTIONS}
              builtInLabels={EVENT_TYPE_LABEL}
              disabled={saving}
            />
            <input className="input h-9 text-sm" value={date} onChange={(changeEvent) => setDate(changeEvent.target.value)} placeholder={t('Fecha (puede ser incierta: «c. 1850»)')} />
          </div>
          <ConfiguredPlacePicker value={place} onChange={setPlace} disabled={saving} />
          <textarea className="input min-h-20 w-full resize-y text-sm" value={notes} onChange={(changeEvent) => setNotes(changeEvent.target.value)} placeholder={t('Notas')} />
          <div className="flex justify-end gap-2 border-t border-neutral-800 pt-3">
            <button className="btn btn-ghost border border-neutral-700 px-3 text-xs" onClick={onCancel} disabled={saving}>{t('Cancelar')}</button>
            <button className="btn btn-primary min-w-32" disabled={saving} onClick={() => void save()}>{saving ? t('Guardando…') : event ? t('Guardar cambios') : t('Guardar evento')}</button>
          </div>
        </div>
      </section>
    </div>,
    document.body
  );
}

function KinRow({ label, people, onNavigate }: { label: string; people: Person[]; onNavigate?: (id: string) => void }) {
  if (people.length === 0) return null;
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-baseline gap-3 py-2 first:pt-0 last:pb-0">
      <span className="text-xs text-neutral-500">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {people.map((p) => (
          <button
            key={p.personId}
            onClick={() => onNavigate?.(p.personId)}
            className={`rounded-full bg-neutral-200/70 px-2.5 py-1 text-left text-xs text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200 ${onNavigate ? 'hover:bg-neutral-300 dark:hover:bg-neutral-700' : 'cursor-default'}`}
          >
            {p.displayName}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Portrait control with explicit, always-visible actions: upload a real photo (and
 * frame it non-destructively by dragging + zoom), or — exceptionally — generate an
 * illustrative AI reference portrait from a text description. Framing never alters
 * the stored bytes.
 */
function PortraitEditor({ person, onChanged }: { person: Person; onChanged: () => Promise<void> }) {
  const [focus, setFocus] = useState<PortraitFocus>(person.portrait ?? { focusX: 0.5, focusY: 0.5, scale: 1 });
  const focusRef = useRef(focus);
  const dragging = useRef<{
    pointerId: number;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showGenerate, setShowGenerate] = useState(false);
  const [description, setDescription] = useState('');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const SIZE = 80;

  useEffect(() => {
    const next = person.portrait ?? { focusX: 0.5, focusY: 0.5, scale: 1 };
    focusRef.current = next;
    setFocus(next);
  }, [person.personId, person.portrait?.focusX, person.portrait?.focusY, person.portrait?.scale]);

  const upload = async () => {
    const updated = await window.nodus.setPersonPortraitFromFile(person.personId);
    if (updated) {
      setShowGenerate(false);
      setAdjusting(true);
      await onChanged();
    }
  };
  const remove = async () => {
    await window.nodus.clearPersonPortrait(person.personId);
    setAdjusting(false);
    await onChanged();
  };
  const generateReference = async () => {
    setGenerating(true);
    setGenError(null);
    try {
      await window.nodus.generatePersonPortraitReference(person.personId, description);
      setShowGenerate(false);
      setDescription('');
      setAdjusting(true);
      await onChanged();
    } catch (e) {
      setGenError(e instanceof Error ? e.message : String(e));
    } finally {
      setGenerating(false);
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!person.portrait || !adjusting) return;
    e.preventDefault();
    const frame =
      e.currentTarget.firstElementChild instanceof HTMLElement
        ? e.currentTarget.firstElementChild.getBoundingClientRect()
        : e.currentTarget.getBoundingClientRect();
    dragging.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      width: frame.width,
      height: frame.height,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragging.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const next = dragPortraitFocus(
      focusRef.current,
      e.clientX - drag.x,
      e.clientY - drag.y,
      drag.width,
      drag.height
    );
    drag.x = e.clientX;
    drag.y = e.clientY;
    focusRef.current = next;
    setFocus(next);
  };
  const persistFocus = async (next: PortraitFocus = focusRef.current) => {
    await window.nodus.updatePortraitFocus(person.personId, next);
    // Lists and modal hosts retain their person object between selections. Pull the
    // stored framing back into that object now, rather than showing the old crop when
    // this dossier is reopened in the same session.
    await onChanged();
  };
  const finishDrag = (e: React.PointerEvent) => {
    if (!dragging.current || dragging.current.pointerId !== e.pointerId) return;
    dragging.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    void persistFocus();
  };

  const hasPortrait = !!person.portrait;

  // Dismiss the zoom / AI-generate popovers on an outside click or Escape, and
  // when another dismissable layer opens — otherwise the little panel lingered.
  const editorRef = useDismissableLayer<HTMLDivElement>({
    open: menuOpen || adjusting || showGenerate,
    onDismiss: () => {
      setMenuOpen(false);
      setAdjusting(false);
      setShowGenerate(false);
    },
    group: 'portrait-editor',
  });

  return (
    <div className="relative shrink-0" ref={editorRef}>
      <div
        className="flex justify-center"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onLostPointerCapture={finishDrag}
        title={hasPortrait && adjusting ? t('Arrastra para encuadrar la cara') : undefined}
        style={{ cursor: hasPortrait && adjusting ? 'grab' : 'default', touchAction: 'none' }}
      >
        <PersonPortrait
          person={{ ...person, portrait: hasPortrait ? focus : null }}
          size={SIZE}
          rounded="md"
          fullResolution
        />
      </div>

      <button
        type="button"
        className="absolute -bottom-1.5 -right-1.5 grid h-7 w-7 place-items-center rounded-full border border-neutral-300 bg-white text-neutral-600 shadow-sm hover:text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:text-neutral-100"
        aria-label={t('Editar retrato')}
        title={t('Editar retrato')}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        data-testid="person-portrait-menu"
        onClick={() => {
          setAdjusting(false);
          setShowGenerate(false);
          setMenuOpen((open) => !open);
        }}
      >
        <Icon name="edit" size={13} />
      </button>

      {menuOpen && (
        <div role="menu" data-escape-layer className="absolute left-0 top-full z-20 mt-2 w-52 rounded-lg border border-neutral-200 bg-white p-1 shadow-xl dark:border-neutral-800 dark:bg-neutral-950">
          {([
            hasPortrait
              ? { icon: 'upload', label: t('Cambiar foto'), run: () => void upload() }
              : { icon: 'upload', label: t('Subir foto'), run: () => void upload() },
            ...(hasPortrait ? [{ icon: 'fit', label: t('Ajustar encuadre'), run: () => setAdjusting(true) }] : []),
            { icon: 'wand', label: hasPortrait ? t('Regenerar con IA') : t('Generar con IA'), run: () => setShowGenerate(true) },
            ...(hasPortrait ? [{ icon: 'trash', label: t('Quitar foto'), run: () => void remove(), danger: true }] : []),
          ] as Array<{ icon: string; label: string; run: () => void; danger?: boolean }>).map((action) => (
            <button
              key={action.label}
              type="button"
              role="menuitem"
              className={`flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-neutral-100 dark:hover:bg-neutral-800 ${action.danger ? 'text-red-600 dark:text-red-300' : 'text-neutral-700 dark:text-neutral-200'}`}
              onClick={() => {
                setMenuOpen(false);
                action.run();
              }}
            >
              <Icon name={action.icon} size={14} className="shrink-0" /> {action.label}
            </button>
          ))}
        </div>
      )}

      {hasPortrait && adjusting && (
        <div data-escape-layer className="absolute left-0 top-full z-20 mt-2 w-60 rounded-md border border-neutral-800 bg-neutral-950 p-2 text-xs shadow-xl">
          <label className="mb-1 block text-neutral-500">{t('Zoom')}</label>
          <input
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={focus.scale}
            onChange={(e) => {
              const next = { ...focusRef.current, scale: Number(e.target.value) };
              focusRef.current = next;
              setFocus(next);
            }}
            onPointerUp={() => void persistFocus()}
            onPointerCancel={() => void persistFocus()}
            onKeyUp={() => void persistFocus()}
            onBlur={() => void persistFocus()}
            className="w-full"
          />
          <p className="mt-1 text-[10px] leading-3 text-neutral-600">{t('Arrastra el retrato para encuadrar la cara y usa el zoom.')}</p>
        </div>
      )}

      {showGenerate && (
        <div data-escape-layer className="absolute left-0 top-full z-20 mt-2 w-72 space-y-1.5 rounded-md border border-amber-900/50 bg-neutral-950 p-2 text-xs shadow-xl">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-300">{t('Retrato de referencia con IA')}</p>
          <p className="text-[10px] leading-4 text-amber-300/90">
            {t('No recomendado: un retrato generado por IA es una impresión artística, no una fotografía real. Úsalo solo como marcador visual excepcional cuando no conserves ninguna imagen.')}
          </p>
          <textarea
            className="input min-h-16 w-full resize-y text-xs"
            placeholder={t('Describe sus rasgos (p. ej. «hombre mayor, bigote canoso, mirada seria»)')}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={generating}
          />
          {genError && <p className="text-[10px] text-red-300">{genError}</p>}
          <div className="flex gap-2">
            <button
              className="btn h-7 flex-1 justify-center gap-1 border border-amber-800 px-1 text-amber-200 disabled:opacity-50"
              onClick={() => void generateReference()}
              disabled={generating || !description.trim()}
            >
              <Icon name="wand" size={11} /> {generating ? t('Generando…') : t('Generar')}
            </button>
            <button className="btn btn-ghost h-7 justify-center border border-neutral-700 px-2" onClick={() => setShowGenerate(false)} disabled={generating}>
              {t('Cancelar')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
