import { useMemo, useState } from 'react';
import type { ArchiveItem } from '@shared/types';
import { ARCHIVE_KIND_ICON, archiveFileSummary, archivePreviewMode, openArchiveFile, saveArchiveFile } from './ArchiveFilePreview';
import { docTypeLabel } from './DocTypeForm';
import { RECORD_ROW_BUTTON_CLASS } from './personDossierLayout';
import { Icon } from './ui';
import { archiveItemUrl } from '../lib/archiveFileUrl';
import { t } from '../i18n';

const fold = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** A person's documents as a table: the row opens the document, its actions stay in one column. */
export function PersonDocumentsTable({ documents, onOpen }: { documents: ArchiveItem[]; onOpen: (item: ArchiveItem) => void }) {
  const [query, setQuery] = useState('');
  const visible = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    if (words.length === 0) return documents;
    return documents.filter((item) => {
      const haystack = fold([item.title, item.fileName, item.docType ? docTypeLabel(item.docType) : '', item.year, item.tags.join(' ')].join(' '));
      return words.every((word) => haystack.includes(word));
    });
  }, [documents, query]);

  if (documents.length === 0) {
    return <p className="text-sm text-neutral-500">{t('Ningún documento vinculado. Vincúlalos desde el Archivo o acepta una sugerencia.')}</p>;
  }

  return (
    <div className="space-y-3">
      {documents.length > 5 && (
        <div className="relative">
          <Icon name="search" size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
          <input
            className="input input-with-leading-icon h-9 w-full text-sm"
            placeholder={t('Buscar documento…')}
            aria-label={t('Buscar documento…')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      )}
      <div className="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800">
        <table className="w-full table-fixed border-collapse text-left text-sm" data-testid="person-documents-table">
          <thead className="border-b border-neutral-200 bg-neutral-100 text-xs text-neutral-500 dark:border-neutral-800 dark:bg-neutral-800/40">
            <tr>
              <th className="px-3 py-2 font-medium">{t('Documento')}</th>
              <th className="w-40 px-3 py-2 font-medium max-sm:hidden">{t('Tipo')}</th>
              <th className="w-16 px-3 py-2 font-medium max-sm:hidden">{t('Año')}</th>
              <th className="w-28 px-3 py-2"><span className="sr-only">{t('Acciones')}</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {visible.map((item) => (
              <tr key={item.itemId} className="hover:bg-neutral-100 dark:hover:bg-neutral-800/40">
                <td className="px-3 py-2">
                  <button type="button" className="flex w-full min-w-0 items-center gap-3 text-left" title={item.title} onClick={() => onOpen(item)}>
                    <DocumentThumb item={item} />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 font-medium leading-5 text-neutral-800 dark:text-neutral-200">{item.title}</span>
                      <span className="block truncate text-xs leading-5 text-neutral-500">{archiveFileSummary(item)}</span>
                    </span>
                  </button>
                </td>
                <td className="px-3 py-2 text-xs text-neutral-500 max-sm:hidden"><span className="line-clamp-2">{item.docType ? docTypeLabel(item.docType) : '—'}</span></td>
                <td className="px-3 py-2 text-xs tabular-nums text-neutral-500 max-sm:hidden">{item.year ?? '—'}</td>
                <td className="px-2 py-2">
                  <div className="flex items-center">
                    <button className={RECORD_ROW_BUTTON_CLASS} aria-label={t('Ver documento')} title={t('Ver documento')} onClick={() => onOpen(item)}>
                      <Icon name="eye" size={15} />
                    </button>
                    {item.hasBlob && (
                      <>
                        <button className={RECORD_ROW_BUTTON_CLASS} aria-label={t('Abrir con su aplicación')} title={t('Abrir con su aplicación')} onClick={() => void openArchiveFile(item.itemId)}>
                          <Icon name="external" size={15} />
                        </button>
                        <button className={RECORD_ROW_BUTTON_CLASS} aria-label={t('Descargar una copia')} title={t('Descargar una copia')} onClick={() => void saveArchiveFile(item.itemId)}>
                          <Icon name="download" size={15} />
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 && <p className="px-3 py-6 text-center text-sm text-neutral-500">{t('Ningún documento coincide con los filtros.')}</p>}
      </div>
    </div>
  );
}

function DocumentThumb({ item }: { item: ArchiveItem }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-md bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
      {archivePreviewMode(item) === 'image' && !failed ? (
        <img src={archiveItemUrl(item)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" onError={() => setFailed(true)} />
      ) : (
        <Icon name={ARCHIVE_KIND_ICON[item.kind]} size={17} />
      )}
    </span>
  );
}
