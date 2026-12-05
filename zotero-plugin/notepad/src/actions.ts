// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/** Note and document actions shared by the explorer, the editor header and the picker. */
import { advancedId, isNoteDoc, noteDocId, service, Z, type AdvancedDoc, type ZoteroItem } from './host';
import { invalidateAll } from './library';
import { loadDocument, noteHtmlFor, newId } from './documents';
import { escapeHtml } from './citations';
import { tr } from './strings';
import type { NativeBlock } from '@shared/blockNoteDocument';
import type { NoteFootnote } from './noteHtml';

export async function createNote(options: { parentID?: number | null; collectionID?: number | null; libraryID?: number | null; html?: string } = {}): Promise<string> {
  const note = await service().newNote({ ...options, html: options.html ?? '<div data-schema-version="9"><p></p></div>' });
  invalidateAll();
  return noteDocId(note);
}
export async function createAdvanced(init: Partial<AdvancedDoc> = {}): Promise<string> {
  const doc = await service().createDoc({ title: init.title ?? '', ...init });
  invalidateAll();
  return `doc:${doc.id}`;
}

export function titleOf(docId: string): string {
  if (isNoteDoc(docId)) return service().noteFromDocId(docId)?.getNoteTitle() || tr('card.untitled');
  return '';
}

/** A Zotero note's title is its first line: renaming rewrites that line only. */
export async function renameNote(docId: string, title: string) {
  const open = await loadDocument(docId);
  if (open.readOnly) throw new Error(tr('status.readonly'));
  const blocks = [...open.blocks];
  const first = blocks[0];
  const heading: NativeBlock = { id: first?.type === 'heading' ? first.id : newId(), type: 'heading', props: { level: 1, ...(first?.type === 'heading' ? first.props : {}) }, content: [{ type: 'text', text: title, styles: {} }], children: [] };
  if (first?.type === 'heading') blocks[0] = { ...heading, children: first.children ?? [] };
  else blocks.unshift(heading);
  const item = service().noteFromDocId(docId);
  item.setNote(noteHtmlFor(blocks, open.meta, open.notes));
  await item.saveTx();
  invalidateAll();
}
export async function renameDoc(docId: string, title: string) {
  const doc = await service().readDoc(advancedId(docId));
  if (!doc) return;
  await service().writeDoc({ ...doc, title });
  invalidateAll();
}
export async function rename(docId: string, title: string) { return isNoteDoc(docId) ? renameNote(docId, title) : renameDoc(docId, title); }

export async function duplicate(docId: string): Promise<string> {
  if (isNoteDoc(docId)) {
    const item = service().noteFromDocId(docId);
    const copy = new (Z().Item)('note');
    copy.libraryID = item.libraryID;
    if (item.parentID) copy.parentID = item.parentID;
    else for (const id of item.getCollections()) copy.addToCollection(id);
    copy.setNote(item.getNote());
    await copy.saveTx();
    // Embedded images are attachments of the original note; Zotero copies them for a duplicate.
    try { await Z().Notes.copyEmbeddedImages(item, copy); } catch { /* an older Zotero */ }
    const open = await loadDocument(noteDocId(copy));
    if (!open.readOnly && open.blocks[0]) {
      const first = open.blocks[0];
      const text = (Array.isArray(first.content) ? first.content : []).map(part => part.type === 'text' ? part.text : '').join('');
      if (text) await renameNote(noteDocId(copy), text + tr('toast.copySuffix'));
    }
    invalidateAll();
    return noteDocId(copy);
  }
  const doc = await service().readDoc(advancedId(docId));
  if (!doc) throw new Error(tr('editor.missing'));
  const copy = await service().createDoc({ ...doc, id: undefined, title: (doc.title || tr('card.untitled')) + tr('toast.copySuffix') } as Partial<AdvancedDoc>);
  invalidateAll();
  return `doc:${copy.id}`;
}

export async function remove(docId: string) {
  if (isNoteDoc(docId)) {
    const item = service().noteFromDocId(docId);
    if (!item) return;
    await service().addHistory(docId, { kind: 'note', html: item.getNote(), reason: 'manual', title: item.getNoteTitle() });
    item.deleted = true;
    await item.saveTx();
  } else await service().deleteDoc(advancedId(docId));
  const pinned = service().getPinned();
  if (pinned?.docId === docId) service().setPinned(null);
  invalidateAll();
}

export function openInZotero(docId: string) {
  const item = service().noteFromDocId(docId);
  if (!item) return;
  const win = Z().getMainWindow();
  try { win.ZoteroPane.openNoteWindow(item.id); } catch { win.ZoteroPane.selectItem(item.id); }
}
export function noteItemOf(docId: string) { return service().noteFromDocId(docId); }
export function showInLibrary(itemID: number | null) {
  if (!itemID) return;
  const win = Z().getMainWindow();
  win.ZoteroPane.selectItem(itemID);
  win.focus();
}

/** What an advanced document loses as a Zotero note, for the warning before converting. */
export function conversionLimits(doc: AdvancedDoc): string[] {
  const out: string[] = [];
  if (doc.comments?.length) out.push(tr('limit.comments'));
  if (doc.manuscript?.parts?.length) out.push(tr('limit.manuscript'));
  if (doc.academic?.styleId) out.push(tr('limit.style'));
  return out;
}
export async function convertToNote(docId: string, parentID: number | null): Promise<string> {
  const doc = await service().readDoc(advancedId(docId));
  if (!doc) throw new Error(tr('editor.missing'));
  const title: NativeBlock[] = doc.title ? [{ id: newId(), type: 'heading', props: { level: 1 }, content: [{ type: 'text', text: doc.title, styles: {} }], children: [] }] : [];
  const html = noteHtmlFor([...title, ...doc.blocks], { schemaVersion: null, citationItems: doc.citationItems ?? [], extras: {} }, doc.notes as Record<string, NoteFootnote>);
  const note = await service().newNote({ parentID, libraryID: doc.libraryID, html });
  // Asset images become embedded images of the new note.
  const parsed = new DOMParser().parseFromString(note.getNote(), 'text/html');
  const assets = [...parsed.querySelectorAll('img[src^="nodus-notepad-asset:"]')];
  if (assets.length) {
    for (const img of assets) {
      const name = img.getAttribute('src')!.slice('nodus-notepad-asset:'.length);
      const path = service().assetPath(name);
      if (!path) continue;
      const bytes = await (globalThis as any).IOUtils.read(path);
      const attachment = await Z().Attachments.importEmbeddedImage({ blob: new Blob([bytes], { type: `image/${name.split('.').pop()}` }), parentItemID: note.id });
      img.removeAttribute('src'); img.setAttribute('data-attachment-key', attachment.key);
    }
    note.setNote(parsed.body.innerHTML);
    await note.saveTx();
  }
  invalidateAll();
  return noteDocId(note);
}
export async function convertToAdvanced(docId: string): Promise<string> {
  const open = await loadDocument(docId);
  const item: ZoteroItem = service().noteFromDocId(docId);
  const parent = item?.parentItem;
  const id = await createAdvanced({
    title: open.title, blocks: open.blocks, notes: open.notes, citationItems: open.meta.citationItems, libraryID: open.libraryID,
    links: parent ? [{ libraryID: parent.libraryID, key: parent.key }] : [], collections: item?.getCollections?.() ?? [],
  });
  return id;
}

export function linkHtml(item: ZoteroItem): string {
  return `<a href="zotero://select/library/items/${item.key}">${escapeHtml(item.getNoteTitle?.() || item.getDisplayTitle?.() || '')}</a>`;
}
