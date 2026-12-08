import type { ArchiveItemFile } from '@shared/archiveTypes';
import type { ArchiveItem } from '@shared/types';

/** Stable URL for Chromium's range-aware, database-backed preservation protocol. */
export function archiveFileUrl(
  file: Pick<ArchiveItemFile, 'fileId' | 'contentHash' | 'createdAt'>
): string {
  const revision = file.contentHash || file.createdAt;
  return `nodus-archive://file/${encodeURIComponent(file.fileId)}?v=${encodeURIComponent(revision)}`;
}

/**
 * The attachment stored on an archive item, served by the same range-aware protocol. The file name
 * closes the path because it is what Chromium's PDF viewer shows as the document title.
 */
export function archiveItemUrl(item: Pick<ArchiveItem, 'itemId' | 'fileName' | 'contentHash' | 'updatedAt'>): string {
  const revision = item.contentHash || item.updatedAt || '';
  const name = item.fileName ? `/${encodeURIComponent(item.fileName)}` : '';
  return `nodus-archive://item/${encodeURIComponent(item.itemId)}${name}?v=${encodeURIComponent(revision)}`;
}
