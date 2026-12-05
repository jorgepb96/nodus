// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * What the notes explorer lists: Zotero notes, read through the Zotero API
 * (never copied), and Notepad's advanced documents.
 */
import { noteDocId, service, Z, type DocSummary, type ZoteroItem } from './host';
import { plainText } from './safeHtml';
import { linkedReferences, relatedNotes, relatedReferences } from './links';
import { tr } from './strings';

export interface Entry {
  docId: string;
  kind: 'note' | 'doc';
  title: string;
  preview: string;
  created: number;
  modified: number;
  libraryID: number | null;
  itemID: number | null;
  parentID: number | null;
  parentLabel: string;
  parentSearch: string;
  /** References the note is linked to besides its parent (Zotero's "Related"). */
  linked: number[];
  collections: number[];
  tags: string[];
  text: string;
}
export interface Filters {
  libraries: number[];
  collections: number[];
  subcollections: boolean;
  type: 'all' | 'child' | 'standalone' | 'advanced';
  tags: string[];
  createdFrom?: string; createdTo?: string; modifiedFrom?: string; modifiedTo?: string;
}
export const EMPTY_FILTERS: Filters = { libraries: [], collections: [], subcollections: true, type: 'all', tags: [] };
export type SortKey = 'modified' | 'created' | 'title';

const textCache = new Map<number, { modified: string; text: string; preview: string }>();
function zoteroDate(value: string): number { return value ? Date.parse(value.replace(' ', 'T') + 'Z') || 0 : 0; }

export function referenceLabel(item: ZoteroItem | null): string {
  if (!item) return '';
  const creators = item.getCreators?.() ?? [];
  const first = creators[0] ? (creators[0].lastName || creators[0].name || '') : '';
  const author = creators.length > 2 ? `${first} et al.` : creators.length === 2 ? `${first} & ${creators[1].lastName || creators[1].name || ''}` : first;
  let year = '';
  try { year = Z().Date.multipartToStr(item.getField('date', true, true)).slice(0, 4); } catch { /* no date */ }
  const title = item.getDisplayTitle?.() ?? '';
  const head = [author, year].filter(Boolean).join(', ');
  return head ? `${head} · ${title}` : title;
}

export function noteEntry(item: ZoteroItem): Entry {
  const modified = item.dateModified as string;
  let cached = textCache.get(item.id);
  if (!cached || cached.modified !== modified) {
    const text = plainText(item.getNote() ?? '');
    const title = item.getNoteTitle() || '';
    const rest = text.startsWith(title) ? text.slice(title.length) : text;
    cached = { modified, text, preview: rest.replace(/\s+/g, ' ').trim().slice(0, 220) };
    textCache.set(item.id, cached);
  }
  const parent = item.parentID ? Z().Items.get(item.parentID) : null;
  const related = relatedReferences(item);
  // A note linked to several references is found under each of their collections.
  const collections = new Set<number>([...(item.getCollections?.() ?? []), ...(parent?.getCollections?.() ?? []), ...related.flatMap(ref => ref.getCollections?.() ?? [])]);
  const label = parent ? referenceLabel(parent) : related.length ? referenceLabel(related[0]) + (related.length > 1 ? ` +${related.length - 1}` : '') : '';
  return {
    docId: noteDocId(item), kind: 'note', title: item.getNoteTitle() || '', preview: cached.preview,
    created: zoteroDate(item.dateAdded), modified: zoteroDate(modified), libraryID: item.libraryID, itemID: item.id,
    parentID: item.parentID || null, parentLabel: label,
    parentSearch: [parent, ...related].filter(Boolean).map(referenceSearch).join(' '),
    linked: related.map(ref => ref.id),
    collections: [...collections], tags: (item.getTags?.() ?? []).map((tag: { tag: string }) => tag.tag), text: cached.text,
  };
}
function referenceSearch(item: ZoteroItem): string {
  return [item.getDisplayTitle(), ...(item.getCreators() ?? []).map((c: { lastName?: string; firstName?: string; name?: string }) => [c.firstName, c.lastName, c.name].filter(Boolean).join(' ')), item.getField('date')].join(' ');
}
export function docEntry(doc: DocSummary): Entry {
  const refs = linkedReferences(doc.links);
  const first = refs[0] ?? null;
  return {
    docId: `doc:${doc.id}`, kind: 'doc', title: doc.title, preview: doc.preview, created: doc.created, modified: doc.modified,
    libraryID: doc.libraryID, itemID: null, parentID: first?.id ?? null, parentLabel: first ? referenceLabel(first) + (refs.length > 1 ? ` +${refs.length - 1}` : '') : '',
    parentSearch: refs.map(referenceSearch).join(' '), linked: refs.slice(1).map(ref => ref.id),
    collections: doc.collections ?? [], tags: doc.tags ?? [], text: doc.preview,
  };
}

/** Child notes of a reference, notes related to it (Zotero's "Related") and advanced documents linked to it. */
export async function itemEntries(item: ZoteroItem | null): Promise<Entry[]> {
  if (!item) return [];
  const zotero = Z();
  const top = item.isRegularItem() ? item : item.parentID ? zotero.Items.get(item.parentID) : item;
  if (!top) return [];
  const notes = await zotero.Items.getAsync(top.getNotes?.() ?? []);
  const entries: Entry[] = notes.filter((note: ZoteroItem) => !note.deleted).map(noteEntry);
  for (const note of relatedNotes(top)) if (!entries.some(entry => entry.itemID === note.id)) entries.push(noteEntry(note));
  for (const doc of await service().listDocs()) if ((doc.links ?? []).some(link => link.libraryID === top.libraryID && link.key === top.key)) entries.push(docEntry(doc));
  return entries;
}

let allCache: { time: number; entries: Promise<Entry[]> } | null = null;
export function invalidateAll() { allCache = null; }
/** Every note in every library, plus advanced documents. Cached until a note changes. */
export function allEntries(): Promise<Entry[]> {
  if (allCache) return allCache.entries;
  const entries = (async () => {
    const zotero = Z();
    const out: Entry[] = [];
    for (const library of zotero.Libraries.getAll()) {
      if (!['user', 'group'].includes(library.libraryType)) continue;
      const search = new zotero.Search();
      search.libraryID = library.libraryID;
      search.addCondition('itemType', 'is', 'note');
      search.addCondition('deleted', 'false');
      const ids: number[] = await search.search();
      const items = await zotero.Items.getAsync(ids);
      for (const item of items) if (!item.deleted && !(item.parentItem && item.parentItem.deleted)) out.push(noteEntry(item));
    }
    for (const doc of await service().listDocs()) out.push(docEntry(doc));
    return out;
  })();
  allCache = { time: Date.now(), entries };
  entries.catch(() => { allCache = null; });
  return entries;
}

function fold(value: string): string { return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
export function descendantCollections(ids: number[]): Set<number> {
  const out = new Set<number>(ids);
  const zotero = Z();
  const visit = (id: number) => { const collection = zotero.Collections.get(id); for (const child of collection?.getChildCollections?.(false) ?? []) if (!out.has(child.id)) { out.add(child.id); visit(child.id); } };
  ids.forEach(visit);
  return out;
}
export function filterEntries(entries: Entry[], query: string, filters: Filters, sort: SortKey): Entry[] {
  const terms = fold(query.trim()).split(/\s+/).filter(Boolean);
  const collections = filters.collections.length ? (filters.subcollections ? descendantCollections(filters.collections) : new Set(filters.collections)) : null;
  const day = (value: string | undefined, end: boolean) => value ? Date.parse(value + (end ? 'T23:59:59' : 'T00:00:00')) : null;
  const cFrom = day(filters.createdFrom, false), cTo = day(filters.createdTo, true), mFrom = day(filters.modifiedFrom, false), mTo = day(filters.modifiedTo, true);
  const out = entries.filter(entry => {
    if (filters.libraries.length && (entry.libraryID == null || !filters.libraries.includes(entry.libraryID))) return false;
    if (collections && !entry.collections.some(id => collections.has(id))) return false;
    if (filters.type === 'child' && !(entry.kind === 'note' && entry.parentID)) return false;
    if (filters.type === 'standalone' && !(entry.kind === 'note' && !entry.parentID)) return false;
    if (filters.type === 'advanced' && entry.kind !== 'doc') return false;
    if (filters.tags.length && !filters.tags.every(tag => entry.tags.includes(tag))) return false;
    if (cFrom != null && entry.created < cFrom) return false;
    if (cTo != null && entry.created > cTo) return false;
    if (mFrom != null && entry.modified < mFrom) return false;
    if (mTo != null && entry.modified > mTo) return false;
    if (terms.length) {
      const haystack = fold([entry.title, entry.text, entry.tags.join(' '), entry.parentSearch].join(' '));
      if (!terms.every(term => haystack.includes(term))) return false;
    }
    return true;
  });
  const title = (entry: Entry) => entry.title || tr('card.untitled');
  out.sort((a, b) => sort === 'title' ? title(a).localeCompare(title(b)) : sort === 'created' ? b.created - a.created : b.modified - a.modified);
  return out;
}
export function activeFilterCount(filters: Filters): number {
  return (filters.libraries.length ? 1 : 0) + (filters.collections.length ? 1 : 0) + (filters.type !== 'all' ? 1 : 0) + (filters.tags.length ? 1 : 0)
    + (filters.createdFrom || filters.createdTo ? 1 : 0) + (filters.modifiedFrom || filters.modifiedTo ? 1 : 0);
}

export interface CollectionNode { id: number; name: string; libraryID: number; children: CollectionNode[] }
export function collectionTree(libraryID: number): CollectionNode[] {
  const zotero = Z();
  const build = (collections: ZoteroItem[]): CollectionNode[] => collections
    .filter(collection => !collection.deleted)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(collection => ({ id: collection.id, name: collection.name, libraryID, children: build(collection.getChildCollections(false)) }));
  return build(zotero.Collections.getByLibrary(libraryID, false));
}
export function libraries(): Array<{ id: number; name: string }> {
  const zotero = Z();
  return zotero.Libraries.getAll().filter((library: { libraryType: string }) => ['user', 'group'].includes(library.libraryType)).map((library: { libraryID: number; name: string }) => ({ id: library.libraryID, name: library.name }));
}
export function allTags(entries: Entry[]): string[] {
  const set = new Set<string>();
  for (const entry of entries) for (const tag of entry.tags) set.add(tag);
  return [...set].sort((a, b) => a.localeCompare(b));
}

/** The reference in front of the user: the open reader's document, or the item selected in the library. */
export function currentItem(): ZoteroItem | null {
  const zotero = Z();
  try {
    const win = zotero.getMainWindow();
    const tabs = win?.Zotero_Tabs;
    if (tabs && tabs.selectedType && tabs.selectedType !== 'library') {
      const reader = zotero.Reader.getByTabID(tabs.selectedID);
      const attachment = reader && zotero.Items.get(reader.itemID);
      return attachment ? (attachment.parentItem ?? attachment) : null;
    }
    const selected = win?.ZoteroPane?.getSelectedItems?.() ?? [];
    const item = selected[0];
    if (!item) return null;
    if (item.isRegularItem()) return item;
    if (item.parentItem) return item.parentItem;
    return null;
  } catch { return null; }
}
