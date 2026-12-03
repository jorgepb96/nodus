// Create evidence-archive entries (one per file, or one text entry when there is no
// file) with their description, provenance, classification, folders and person links.
// Shared by the archive IPC (the genealogy "new entry" modal) and the MCP write tools,
// so both paths ingest, de-duplicate and link documents identically.

import type { ArchiveEntryCreateInput, ArchiveIngestSummary } from '@shared/types';
import { createItem, getItem, linkItemPerson, setItemFolders, updateItem } from '../db/archiveRepo';
import { getSettings } from '../db/settingsRepo';
import { embedArchiveBacklog } from './archiveDiscovery';
import { ingestArchiveFile } from './archiveIngest';

export interface ArchiveEntryOptions {
  /** Run the configured vision model on ingested images (description + OCR). Default true. */
  analyzeImages?: boolean;
}

export async function createArchiveEntries(
  input: ArchiveEntryCreateInput,
  filePaths: string[] = input.paths ?? [],
  options: ArchiveEntryOptions = {}
): Promise<ArchiveIngestSummary> {
  const paths = [...new Set(filePaths.filter((filePath) => typeof filePath === 'string' && filePath.trim()))];
  const settings = getSettings();
  const ocr = { enabled: settings.ocrEnabled, languages: settings.ocrLanguages, maxPages: settings.ocrMaxPages };
  const visionModel = options.analyzeImages === false
    ? null
    : settings.visionModel ?? settings.extractionModel ?? settings.synthesisModel ?? null;
  let added = 0;
  let duplicates = 0;
  const items = [];

  if (paths.length === 0) {
    const item = createItem({
      title: input.title.trim() || 'Entrada sin título',
      kind: 'text',
      folderId: input.folderIds?.[0] ?? null,
      description: input.description?.trim() || null,
      source: input.source?.trim() || null,
      extractedText: input.extractedText?.trim() || null,
      docType: input.docType ?? null,
      metadata: input.metadata ?? null,
      tags: input.tags,
    });
    setItemFolders(item.itemId, input.folderIds ?? []);
    for (const personId of input.personIds ?? []) linkItemPerson(item.itemId, personId);
    items.push(getItem(item.itemId) ?? item);
    added = 1;
  } else {
    for (const filePath of paths) {
      const result = await ingestArchiveFile(filePath, {
        folderId: input.folderIds?.[0] ?? null,
        title: paths.length === 1 ? input.title.trim() || undefined : undefined,
        tags: input.tags,
        ocr,
        visionModel,
        docType: input.docType ?? null,
      });
      if (result.duplicate) {
        duplicates += 1;
        items.push(result.item);
        continue;
      }
      added += 1;
      const updated = updateItem(result.item.itemId, {
        description: input.description?.trim() || result.item.description,
        source: input.source?.trim() || null,
        extractedText: input.extractedText?.trim() || result.item.extractedText,
        docType: input.docType ?? null,
        metadata: input.metadata ?? null,
      }) ?? result.item;
      setItemFolders(updated.itemId, input.folderIds ?? []);
      for (const personId of input.personIds ?? []) linkItemPerson(updated.itemId, personId);
      items.push(getItem(updated.itemId) ?? updated);
    }
  }
  void embedArchiveBacklog().catch(() => undefined);
  return { added, duplicates, items };
}
