import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ArchiveItem, Person, PersonLinkSuggestion } from '@shared/types';
import { getArchiveDocType } from '@shared/archiveDocTypes';
import { ARCHIVE_KIND_ICON, ArchiveFilePreview, archiveFileSummary, archivePreviewMode, openArchiveFile, saveArchiveFile } from './ArchiveFilePreview';
import { DocTypeForm, DocTypeSelect, docTypeLabel } from './DocTypeForm';
import { PersonLinkPicker } from './PersonLinkPicker';
import { RECORD_BUTTON_CLASS, RECORD_DIVIDER_CLASS, RECORD_HEADING_CLASS, RECORD_ICON_BUTTON_CLASS, RECORD_SMALL_ICON_BUTTON_CLASS } from './personDossierLayout';
import { confirm, toast } from './feedback';
import { Icon } from './ui';
import { useTopmostEscape } from '../hooks';
import { t } from '../i18n';

function Field({ label, action, children }: { label: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2 px-5 py-4">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h3 className={RECORD_HEADING_CLASS}>{label}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/**
 * A document of the archive: the file itself on one side, what is known about it on the other.
 * Opened from the Archive and from a person's record; `siblings` is the list it was opened from,
 * so the reader can go through it without closing.
 */
export function ArchiveItemDetail({
  item,
  isGenealogy,
  siblings = [],
  onNavigate,
  onClose,
  onChanged,
}: {
  item: ArchiveItem;
  isGenealogy: boolean;
  siblings?: ArchiveItem[];
  onNavigate?: (item: ArchiveItem) => void;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const [tag, setTag] = useState('');
  const [title, setTitle] = useState(item.title);
  const [tags, setTags] = useState<string[]>(item.tags);
  const [busy, setBusy] = useState<'scan' | 'analyze' | 'replace' | 'content' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [description, setDescription] = useState<string | null>(item.description);
  const [source, setSource] = useState(item.source ?? '');
  const [editingContent, setEditingContent] = useState(false);
  const [descDraft, setDescDraft] = useState(item.description ?? '');
  const [textDraft, setTextDraft] = useState(item.extractedText ?? '');
  const [docType, setDocType] = useState<string | null>(item.docType);
  const [metadata, setMetadata] = useState<Record<string, string>>(item.metadata ?? {});
  const [classDirty, setClassDirty] = useState(false);
  const [persons, setPersons] = useState<Person[]>([]);
  const [personSuggestions, setPersonSuggestions] = useState<PersonLinkSuggestion[]>([]);
  const [hiddenPersons, setHiddenPersons] = useState<Set<string>>(new Set());

  const loadPersonSuggestions = useCallback(() => {
    void window.nodus.suggestPersonsForItem(item.itemId).then(setPersonSuggestions);
  }, [item.itemId]);
  useEffect(() => loadPersonSuggestions(), [loadPersonSuggestions]);
  useEffect(() => {
    void window.nodus.listPersons().then(setPersons);
  }, []);

  useTopmostEscape(dialogRef, onClose);

  const saveClassification = async () => {
    await window.nodus.updateArchiveItem(item.itemId, { docType, metadata });
    setClassDirty(false);
    await onChanged();
  };

  const position = siblings.findIndex((candidate) => candidate.itemId === item.itemId);
  const go = async (step: number) => {
    const next = siblings[position + step];
    if (!next || !onNavigate) return;
    if (classDirty) await saveClassification();
    onNavigate(next);
  };

  const saveTitle = async () => {
    if (title.trim() && title.trim() !== item.title) {
      await window.nodus.updateArchiveItem(item.itemId, { title: title.trim() });
      await onChanged();
    }
  };

  const saveSource = async () => {
    const next = source.trim();
    if (next !== (item.source ?? '')) {
      await window.nodus.updateArchiveItem(item.itemId, { source: next || null });
      await onChanged();
    }
  };

  const saveContent = async () => {
    setBusy('content');
    try {
      await window.nodus.updateArchiveItem(item.itemId, {
        description: descDraft.trim() || null,
        extractedText: textDraft.trim() || null,
      });
      setDescription(descDraft.trim() || null);
      setEditingContent(false);
      await onChanged();
    } finally {
      setBusy(null);
    }
  };

  const addTag = async () => {
    const value = tag.trim();
    if (!value || tags.includes(value)) return;
    await window.nodus.addArchiveTag(item.itemId, value);
    setTags([...tags, value]);
    setTag('');
    await onChanged();
  };

  const removeTag = async (value: string) => {
    await window.nodus.removeArchiveTag(item.itemId, value);
    setTags(tags.filter((candidate) => candidate !== value));
    await onChanged();
  };

  const remove = async () => {
    const ok = await confirm({
      title: t('Eliminar del archivo'),
      message: t('¿Eliminar «{title}» y su archivo adjunto? Esta acción no se puede deshacer.').replace('{title}', item.title),
      confirmLabel: t('Eliminar'),
      danger: true,
    });
    if (!ok) return;
    await window.nodus.deleteArchiveItem(item.itemId);
    onClose();
    await onChanged();
  };

  const replace = async () => {
    const ok = await confirm({
      title: t('Reemplazar el archivo adjunto'),
      message: t('Se sustituirá el archivo de «{title}» por otro y se volverá a extraer su texto. Se conservan el título, la clasificación, las etiquetas y las personas vinculadas. ¿Continuar?').replace('{title}', item.title),
      confirmLabel: t('Elegir archivo…'),
    });
    if (!ok) return;
    setBusy('replace');
    try {
      const result = await window.nodus.replaceArchiveFile(item.itemId);
      if (result.replaced) {
        toast(t('Archivo reemplazado.'), { tone: 'success' });
        await onChanged();
        onClose();
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const analyze = async () => {
    setBusy('analyze');
    setMessage(null);
    try {
      const result = await window.nodus.analyzeArchiveItem(item.itemId);
      if (result.unsupported) {
        setMessage(t('Este elemento no es una imagen analizable.'));
      } else {
        setDescription(result.description);
        setMessage(t('Imagen analizada.'));
        await onChanged();
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const scan = async () => {
    setBusy('scan');
    setMessage(null);
    try {
      const result = await window.nodus.scanArchiveItem(item.itemId);
      if (result.noText) {
        setMessage(t('Este elemento no tiene texto extraído para analizar.'));
      } else {
        const parts = [
          t('Extraídos: {p} personas, {e} eventos.')
            .replace('{p}', String(result.persons))
            .replace('{e}', String(result.events)),
        ];
        if (result.linked) parts.push(t('{n} enlazadas a personas existentes.').replace('{n}', String(result.linked)));
        if (result.suggestions) parts.push(t('{n} parentescos sugeridos por revisar.').replace('{n}', String(result.suggestions)));
        setMessage(parts.join(' '));
        loadPersonSuggestions();
        await onChanged();
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const visibleSuggestions = personSuggestions.filter((person) => !hiddenPersons.has(person.personId));
  // The extracted text is the preview when there is nothing better to show: not repeated beside it.
  const showText = Boolean(item.extractedText) && archivePreviewMode(item) !== 'text';

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      data-testid="archive-item-detail"
    >
      <section
        ref={dialogRef}
        className="card-modal flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label={item.title}
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-neutral-200 px-5 py-3.5 dark:border-neutral-800">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
            <Icon name={ARCHIVE_KIND_ICON[item.kind]} size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <input
              className="-ml-1.5 h-7 w-full truncate rounded-md border border-transparent bg-transparent px-1.5 text-sm font-semibold text-neutral-900 outline-none hover:border-neutral-300 focus:border-indigo-500 dark:text-neutral-100 dark:hover:border-neutral-700"
              aria-label={t('Título')}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={() => void saveTitle()}
            />
            <p className="mt-0.5 truncate text-xs text-neutral-500" title={archiveFileSummary(item)}>
              {[item.docType ? docTypeLabel(item.docType) : null, archiveFileSummary(item)].filter(Boolean).join(' · ')}
            </p>
          </div>
          {onNavigate && siblings.length > 1 && position >= 0 && (
            <div className="flex shrink-0 items-center">
              <button className={RECORD_ICON_BUTTON_CLASS} aria-label={t('Documento anterior')} title={t('Documento anterior')} disabled={position === 0 || editingContent} onClick={() => void go(-1)}>
                <Icon name="chevronLeft" size={16} />
              </button>
              <span className="min-w-12 text-center text-xs tabular-nums text-neutral-500">{position + 1} / {siblings.length}</span>
              <button className={RECORD_ICON_BUTTON_CLASS} aria-label={t('Documento siguiente')} title={t('Documento siguiente')} disabled={position === siblings.length - 1 || editingContent} onClick={() => void go(1)}>
                <Icon name="chevronRight" size={16} />
              </button>
              <span className={RECORD_DIVIDER_CLASS} />
            </div>
          )}
          {item.hasBlob && (
            <div className="flex shrink-0 items-center gap-2">
              <button className={RECORD_BUTTON_CLASS} title={t('Abrir con su aplicación')} data-testid="archive-open-file" onClick={() => void openArchiveFile(item.itemId)}>
                <Icon name="external" size={14} /> {t('Abrir')}
              </button>
              <button className={RECORD_BUTTON_CLASS} title={t('Descargar una copia')} data-testid="archive-save-file" onClick={() => void saveArchiveFile(item.itemId)}>
                <Icon name="download" size={14} /> {t('Descargar')}
              </button>
              <span className={RECORD_DIVIDER_CLASS} />
            </div>
          )}
          <button className={RECORD_ICON_BUTTON_CLASS} aria-label={t('Cerrar')} title={t('Cerrar')} onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_22rem] md:grid-rows-1">
          <div className="min-h-0 bg-neutral-100 dark:bg-neutral-950" data-testid="archive-item-preview">
            <ArchiveFilePreview item={item} />
          </div>

          <div className="min-h-0 divide-y divide-neutral-200 overflow-y-auto border-t border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800 md:border-l md:border-t-0">
            <Field
              label={t('Descripción')}
              action={!editingContent && (
                <button
                  className={RECORD_SMALL_ICON_BUTTON_CLASS}
                  title={t('Editar descripción y texto')}
                  aria-label={t('Editar descripción y texto')}
                  onClick={() => {
                    setDescDraft(description ?? '');
                    setTextDraft(item.extractedText ?? '');
                    setEditingContent(true);
                  }}
                >
                  <Icon name="edit" size={14} />
                </button>
              )}
            >
              {editingContent ? (
                <div className="space-y-3">
                  <textarea
                    className="input min-h-20 w-full resize-y text-sm"
                    aria-label={t('Descripción')}
                    value={descDraft}
                    placeholder={t('Descripción o resumen del documento…')}
                    onChange={(event) => setDescDraft(event.target.value)}
                  />
                  <label className="block space-y-1.5">
                    <span className="text-xs text-neutral-500">{t('Texto extraído')}</span>
                    <textarea
                      className="input min-h-40 w-full resize-y font-mono text-xs"
                      value={textDraft}
                      placeholder={t('Transcripción o texto del documento…')}
                      onChange={(event) => setTextDraft(event.target.value)}
                    />
                  </label>
                  <div className="flex justify-end gap-2">
                    <button className={RECORD_BUTTON_CLASS} disabled={busy === 'content'} onClick={() => setEditingContent(false)}>{t('Cancelar')}</button>
                    <button className="btn btn-primary h-9 px-3 text-xs" disabled={busy === 'content'} onClick={() => void saveContent()}>
                      {busy === 'content' ? t('Guardando…') : t('Guardar cambios')}
                    </button>
                  </div>
                </div>
              ) : (
                <p className={`whitespace-pre-wrap text-sm leading-6 ${description ? 'text-neutral-700 dark:text-neutral-300' : 'text-neutral-500'}`}>
                  {description || t('Sin descripción.')}
                </p>
              )}
            </Field>

            <Field label={t('Personas')}>
              <PersonLinkPicker item={item} persons={persons} onChanged={onChanged} />
              {visibleSuggestions.length > 0 && (
                <div className="space-y-2 pt-2">
                  <p className="text-xs text-neutral-500">{t('Personas mencionadas en este documento')}</p>
                  <ul className="space-y-1.5">
                    {visibleSuggestions.map((person) => (
                      <li key={person.personId} className="flex items-center gap-2 rounded-md border border-neutral-200 py-1 pl-3 pr-1 text-sm dark:border-neutral-800">
                        <span className="min-w-0 flex-1 truncate text-neutral-800 dark:text-neutral-200" title={person.displayName}>{person.displayName}</span>
                        <button
                          className="btn btn-ghost h-8 shrink-0 px-2 text-xs text-indigo-600 dark:text-indigo-300"
                          onClick={async () => {
                            await window.nodus.linkArchivePerson(item.itemId, person.personId);
                            setHiddenPersons((previous) => new Set(previous).add(person.personId));
                            await onChanged();
                          }}
                        >
                          {t('Vincular')}
                        </button>
                        <button
                          className={RECORD_SMALL_ICON_BUTTON_CLASS}
                          aria-label={t('Ocultar')}
                          title={t('Ocultar')}
                          onClick={() => setHiddenPersons((previous) => new Set(previous).add(person.personId))}
                        >
                          <Icon name="x" size={13} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Field>

            <Field label={t('Clasificación')}>
              <DocTypeSelect
                value={docType}
                onChange={(id) => {
                  setDocType(id);
                  setClassDirty(true);
                }}
                genealogyFilter={isGenealogy}
              />
              {getArchiveDocType(docType) && (
                <div className="pt-1">
                  <DocTypeForm
                    docType={docType}
                    values={metadata}
                    onChange={(key, value) => {
                      setMetadata((current) => ({ ...current, [key]: value }));
                      setClassDirty(true);
                    }}
                  />
                </div>
              )}
              {classDirty && (
                <div className="flex justify-end pt-1">
                  <button className="btn btn-primary h-9 px-3 text-xs" onClick={() => void saveClassification()}>{t('Guardar clasificación')}</button>
                </div>
              )}
            </Field>

            <Field label={t('Fuente')}>
              <textarea
                className="input min-h-16 w-full resize-y text-sm"
                aria-label={t('Fuente')}
                placeholder={t('¿De dónde procede? Archivo, repositorio, cita, URL…')}
                value={source}
                onChange={(event) => setSource(event.target.value)}
                onBlur={() => void saveSource()}
              />
            </Field>

            <Field label={t('Etiquetas')}>
              {tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {tags.map((value) => (
                    <span key={value} className="inline-flex h-7 items-center gap-1 rounded-full bg-neutral-100 pl-2.5 pr-1 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                      {value}
                      <button className="grid h-5 w-5 place-items-center rounded-full text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-700" aria-label={`${t('Quitar')} ${value}`} onClick={() => void removeTag(value)}>
                        <Icon name="x" size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  className="input h-9 min-w-0 flex-1 text-sm"
                  placeholder={t('Añadir etiqueta…')}
                  value={tag}
                  onChange={(event) => setTag(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void addTag();
                  }}
                />
                <button className={`${RECORD_ICON_BUTTON_CLASS} border border-neutral-300 dark:border-neutral-700`} aria-label={t('Añadir etiqueta')} title={t('Añadir etiqueta')} disabled={!tag.trim()} onClick={() => void addTag()}>
                  <Icon name="plus" size={14} />
                </button>
              </div>
            </Field>

            {showText && !editingContent && (
              <Field label={t('Texto extraído')}>
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-neutral-100 p-3 font-sans text-xs leading-5 text-neutral-700 dark:bg-neutral-800/50 dark:text-neutral-300">{item.extractedText}</pre>
              </Field>
            )}
          </div>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-neutral-200 px-5 py-3 dark:border-neutral-800">
          <button className="btn btn-ghost h-9 gap-1.5 px-3 text-xs text-red-600 dark:text-red-300" onClick={() => void remove()}>
            <Icon name="trash" size={14} /> {t('Eliminar')}
          </button>
          <p className="min-w-0 flex-1 truncate px-2 text-xs text-neutral-500" role="status" title={message ?? undefined}>{message}</p>
          {item.hasBlob && (
            <button className={RECORD_BUTTON_CLASS} disabled={busy != null} title={t('Sustituir el archivo adjunto por otro (se vuelve a extraer su texto)')} onClick={() => void replace()}>
              <Icon name="upload" size={14} /> {busy === 'replace' ? t('Reemplazando…') : t('Reemplazar archivo')}
            </button>
          )}
          {item.kind === 'image' && (
            <button className={RECORD_BUTTON_CLASS} disabled={busy != null} title={t('Describir la imagen y transcribir su texto con el modelo de visión')} onClick={() => void analyze()}>
              <Icon name="eye" size={14} /> {busy === 'analyze' ? t('Analizando…') : t('Analizar imagen')}
            </button>
          )}
          {item.extractedText && (
            <button className={RECORD_BUTTON_CLASS} disabled={busy != null} title={t('Extraer personas, lugares y eventos de este documento')} onClick={() => void scan()}>
              <Icon name="users" size={14} /> {busy === 'scan' ? t('Analizando…') : t('Extraer personas y eventos')}
            </button>
          )}
        </footer>
      </section>
    </div>,
    document.body
  );
}
