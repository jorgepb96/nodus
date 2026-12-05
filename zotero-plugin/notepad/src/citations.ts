// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Citations are Zotero citations: the same JSON Zotero writes in note
 * `data-citation` attributes and Word fields ({citationItems:[{uris, locator,
 * label, prefix, suffix, suppress-author}], properties}). Formatting uses the
 * CSL styles and engine installed in Zotero. Nothing is invented: an item that
 * is neither in the library nor in the document's stored item data stays
 * visibly unresolved.
 */
import { Z, type CitationItemData, type ZoteroItem } from './host';
import { activeLang, tr } from './strings';

export interface CitationEntry { uris: string[]; locator?: string; label?: string; prefix?: string; suffix?: string; 'suppress-author'?: boolean; itemData?: unknown }
export interface ZoteroCitation { citationItems: CitationEntry[]; properties: Record<string, unknown> }
export const LOCATOR_LABELS = ['page', 'chapter', 'section', 'paragraph', 'figure', 'line', 'note', 'volume', 'folio'] as const;

export function parseCitation(payload: string): ZoteroCitation | null {
  try {
    const value = JSON.parse(payload);
    return value && Array.isArray(value.citationItems) ? value : null;
  } catch { return null; }
}
export function itemFromUris(uris: string[]): ZoteroItem | null {
  const zotero = Z();
  for (const uri of uris ?? []) {
    try {
      const ref = zotero.URI.getURIItemLibraryKey(uri);
      const item = ref && zotero.Items.getByLibraryAndKey(ref.libraryID, ref.key);
      if (item) return item;
    } catch { /* another library */ }
  }
  return null;
}
export function itemUri(item: ZoteroItem): string { return Z().URI.getItemURI(item); }
export function cslData(item: ZoteroItem): unknown { return Z().Utilities.Item.itemToCSLJSON(item); }

/** Item data to store with a document for every citation of these items. */
export function storeItems(store: CitationItemData[], citation: ZoteroCitation): CitationItemData[] {
  const next = [...store];
  for (const entry of citation.citationItems) {
    if (next.some(stored => stored.uris.some(uri => entry.uris.includes(uri)))) continue;
    const item = itemFromUris(entry.uris);
    if (item) next.push({ uris: entry.uris, itemData: cslData(item) });
  }
  return next;
}

/** Zotero's own preview format, the one its note editor shows. */
export function zoteroFormat(citation: ZoteroCitation, store: CitationItemData[]): string {
  const withData = { ...citation, citationItems: citation.citationItems.map(entry => ({ ...entry, itemData: entry.itemData ?? (itemFromUris(entry.uris) ? cslData(itemFromUris(entry.uris)) : store.find(s => s.uris.some(u => entry.uris.includes(u)))?.itemData) })) };
  if (withData.citationItems.some(entry => !entry.itemData)) return `(${escapeHtml(tr('cite.unresolved'))})`;
  try { return Z().EditorInstanceUtilities.formatCitation(withData); }
  catch { return `(${escapeHtml(tr('cite.unresolved'))})`; }
}
export function escapeHtml(value: string): string { return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
export function htmlToText(html: string): string { const doc = new DOMParser().parseFromString(`<body>${html}`, 'text/html'); return doc.body.textContent ?? ''; }

// ---------------------------------------------------------------- styles

export interface StyleInfo { id: string; title: string; note: boolean; bibliography: boolean }
export function listStyles(): StyleInfo[] {
  try {
    return Z().Styles.getVisible().map((style: any) => ({ id: style.styleID, title: style.title, note: style.class === 'note', bibliography: Boolean(style.hasBibliography) }));
  } catch { return []; }
}
export function styleInfo(id: string | undefined): StyleInfo | null {
  if (!id) return null;
  try { const style = Z().Styles.get(id); return style ? { id: style.styleID, title: style.title, note: style.class === 'note', bibliography: Boolean(style.hasBibliography) } : null; } catch { return null; }
}
export function defaultStyleId(): string {
  try {
    const fromPref = Z().Prefs.get('export.lastStyle') || Z().Prefs.get('export.quickCopy.setting')?.replace(/^bibliography=/, '');
    if (fromPref && Z().Styles.get(fromPref)) return fromPref;
  } catch { /* no preference */ }
  return 'http://www.zotero.org/styles/chicago-author-date';
}
export function listLocales(): Array<[string, string]> {
  try {
    const locales = Z().Styles.locales as Record<string, string>;
    return Object.entries(locales).sort((a, b) => a[1].localeCompare(b[1]));
  } catch { return [['en-US', 'English (US)'], ['es-ES', 'Español']]; }
}
export function defaultLocale(): string { return activeLang() === 'es' ? 'es-ES' : 'en-US'; }

// ---------------------------------------------------------------- formatting a whole document

export interface CitationOccurrence { payload: string; noteIndex: number }
export interface FormattedDocument {
  /** Display text (HTML) by payload, in document order. */
  citations: Map<string, string>;
  /** Display text for each occurrence, by index (exports, which need positions). */
  ordered: string[];
  bibliography: string;
  bibliographyEntries: string[];
  unresolved: number;
  noteStyle: boolean;
}

/** Format every citation of a document in order with a Zotero CSL style. */
export function formatDocument(occurrences: CitationOccurrence[], store: CitationItemData[], styleId: string, locale: string): FormattedDocument {
  const zotero = Z();
  const empty: FormattedDocument = { citations: new Map(), ordered: [], bibliography: '', bibliographyEntries: [], unresolved: 0, noteStyle: false };
  const style = zotero.Styles.get(styleId) ?? zotero.Styles.get(defaultStyleId());
  if (!style) return empty;
  const engine = style.getCiteProc(locale, 'html');
  // Items no longer in the library are formatted from the data stored with the document.
  const cached = new Map<string, any>();
  const system = engine.sys;
  const retrieve = system.retrieveItem.bind(system);
  system.retrieveItem = (id: string | number) => typeof id === 'string' && cached.has(id) ? cached.get(id) : retrieve(id);
  let unresolved = 0;
  const citations = occurrences.map(({ payload, noteIndex }, index) => {
    const citation = parseCitation(payload);
    const items = (citation?.citationItems ?? []).flatMap(entry => {
      const item = itemFromUris(entry.uris);
      let id: string | number;
      if (item) id = item.id;
      else {
        const stored = store.find(s => s.uris.some(u => entry.uris.includes(u)))?.itemData as Record<string, unknown> | undefined;
        if (!stored) { unresolved++; return []; }
        id = `cache:${entry.uris[0]}`;
        cached.set(id, { ...stored, id });
      }
      const out: Record<string, unknown> = { id };
      if (entry.locator) { out.locator = entry.locator; out.label = entry.label || 'page'; }
      if (entry.prefix) out.prefix = entry.prefix;
      if (entry.suffix) out.suffix = entry.suffix;
      if (entry['suppress-author']) out['suppress-author'] = true;
      return [out];
    });
    return { citationID: `c${index}`, citationItems: items, properties: { noteIndex } };
  });
  const usable = citations.filter(c => c.citationItems.length);
  const ordered: string[] = occurrences.map(() => `(${escapeHtml(tr('cite.unresolved'))})`);
  const map = new Map<string, string>();
  if (usable.length) {
    const result = engine.rebuildProcessorState(usable, 'html', []) as Array<[string, number, string]>;
    for (const [citationID, , text] of result) {
      const index = Number(citationID.slice(1));
      ordered[index] = text;
    }
  }
  occurrences.forEach(({ payload }, index) => { if (!map.has(payload)) map.set(payload, ordered[index]); });
  let bibliography = '', bibliographyEntries: string[] = [];
  if (usable.length && style.hasBibliography) {
    try {
      const bib = engine.makeBibliography();
      if (bib) { bibliographyEntries = bib[1]; bibliography = bib[0].bibstart + bib[1].join('') + bib[0].bibend; }
    } catch { /* a style without a bibliography section */ }
  }
  try { engine.free?.(); } catch { /* citeproc-rs only */ }
  return { citations: map, ordered, bibliography, bibliographyEntries, unresolved, noteStyle: style.class === 'note' };
}

// ---------------------------------------------------------------- library search for the citation dialog

export interface ItemHit { id: number; title: string; creators: string; year: string; type: string; libraryName: string }
export async function searchLibrary(query: string, limit = 40): Promise<ItemHit[]> {
  const zotero = Z();
  const q = query.trim();
  if (!q) return [];
  const ids = new Set<number>();
  for (const library of zotero.Libraries.getAll()) {
    if (!['user', 'group'].includes(library.libraryType)) continue;
    const search = new zotero.Search();
    search.libraryID = library.libraryID;
    search.addCondition('quicksearch-titleCreatorYear', 'contains', q);
    search.addCondition('itemType', 'isNot', 'attachment');
    search.addCondition('itemType', 'isNot', 'note');
    search.addCondition('itemType', 'isNot', 'annotation');
    for (const id of await search.search()) { ids.add(id); if (ids.size >= limit * 2) break; }
  }
  const items = (await zotero.Items.getAsync([...ids])).filter((item: ZoteroItem) => item.isRegularItem() && !item.deleted);
  return items.slice(0, limit).map(hitFor);
}
export function hitFor(item: ZoteroItem): ItemHit {
  const zotero = Z();
  const creators = item.getCreators().slice(0, 3).map((c: { lastName?: string; name?: string }) => c.lastName || c.name || '').filter(Boolean).join(', ') + (item.getCreators().length > 3 ? ' et al.' : '');
  let year = '';
  try { year = zotero.Date.multipartToStr(item.getField('date', true, true)).slice(0, 4) || ''; } catch { year = String(item.getField('date') || '').slice(0, 4); }
  let libraryName = '';
  try { libraryName = zotero.Libraries.getName(item.libraryID); } catch { /* unnamed */ }
  return { id: item.id, title: item.getDisplayTitle(), creators, year, type: zotero.ItemTypes.getLocalizedString(item.itemType), libraryName };
}
