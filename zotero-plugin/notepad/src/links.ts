// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Notes that belong to several references at once. A Zotero note keeps them as
 * Zotero's own "Related" relations (both ways, as Zotero's item pane does), so
 * Zotero shows the same links and syncs them; an advanced document keeps them in
 * its `links`. Either way the note stays where it is: a standalone note is not
 * moved under any item.
 */
import { Z, type ZoteroItem } from './host';

/** The regular items a Zotero note is related to (its parent is not counted). */
export function relatedReferences(note: ZoteroItem | null): ZoteroItem[] {
  if (!note) return [];
  const zotero = Z();
  let uris: string[] = [];
  try { uris = note.getRelationsByPredicate(zotero.Relations.relatedItemPredicate) ?? []; } catch { uris = []; }
  const out: ZoteroItem[] = [];
  for (const uri of uris) {
    let item: ZoteroItem | null = null;
    try { const id = zotero.URI.getURIItemID(uri); item = id ? zotero.Items.get(id) : null; } catch { item = null; }
    if (item && !item.deleted && item.isRegularItem() && item.id !== note.parentID && !out.some(other => other.id === item!.id)) out.push(item);
  }
  return out;
}

/** Notes (child or standalone) related to a reference: what "Item notes" adds to the children. */
export function relatedNotes(item: ZoteroItem | null): ZoteroItem[] {
  if (!item) return [];
  const zotero = Z();
  let uris: string[] = [];
  try { uris = item.getRelationsByPredicate(zotero.Relations.relatedItemPredicate) ?? []; } catch { uris = []; }
  const out: ZoteroItem[] = [];
  for (const uri of uris) {
    let note: ZoteroItem | null = null;
    try { const id = zotero.URI.getURIItemID(uri); note = id ? zotero.Items.get(id) : null; } catch { note = null; }
    if (note && !note.deleted && note.isNote() && note.parentID !== item.id && !out.some(other => other.id === note!.id)) out.push(note);
  }
  return out;
}

/** Relate a note and a reference both ways. Zotero relates items of one library only. */
export async function relate(note: ZoteroItem, item: ZoteroItem): Promise<boolean> {
  if (note.libraryID !== item.libraryID) return false;
  const a = note.addRelatedItem(item);
  const b = item.addRelatedItem(note);
  if (a) await note.saveTx({ skipDateModifiedUpdate: true });
  if (b) await item.saveTx({ skipDateModifiedUpdate: true });
  return true;
}

export async function unrelate(note: ZoteroItem, item: ZoteroItem): Promise<void> {
  const a = note.removeRelatedItem(item);
  const b = item.removeRelatedItem(note);
  if (a) await note.saveTx({ skipDateModifiedUpdate: true });
  if (b) await item.saveTx({ skipDateModifiedUpdate: true });
}

/** The references of an advanced document's links that are still in Zotero. */
export function linkedReferences(links: Array<{ libraryID: number; key: string }> | undefined): ZoteroItem[] {
  const zotero = Z();
  const out: ZoteroItem[] = [];
  for (const link of links ?? []) {
    const item = zotero.Items.getByLibraryAndKey(link.libraryID, link.key);
    if (item && !item.deleted && !out.some(other => other.id === item.id)) out.push(item);
  }
  return out;
}
