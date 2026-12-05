// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * One model for the two kinds of Notepad document.
 *
 * A Zotero note is its HTML: Notepad reads it, converts it to blocks, and on
 * save writes Zotero note HTML back through the Zotero API. Before writing it
 * compares the note with the version it opened: a change made meanwhile in
 * Zotero's editor (or by sync) is never overwritten silently.
 *
 * An advanced document is a JSON file of Notepad's (blocks, notes, academic
 * settings, comments, manuscript parts) that Zotero has no structure for.
 */
import { advancedId, isNoteDoc, service, type AdvancedDoc, type CitationItemData, type ZoteroItem } from './host';
import { blocksToNoteHtml, checkRoundTrip, noteHtmlToBlocks, NOTES_HEADING_ID, ZOTERO_SCHEMA_VERSION, type NoteFootnote, type NoteMeta } from './noteHtml';
import type { NativeBlock } from '@shared/blockNoteDocument';
import { parseCitation, zoteroFormat } from './citations';
import { tr } from './strings';

export type ReadOnlyReason = false | 'schema' | 'roundtrip' | 'trash' | 'locked' | 'missing';
export interface OpenDocument {
  docId: string;
  kind: 'note' | 'doc';
  title: string;
  blocks: NativeBlock[];
  notes: Record<string, NoteFootnote>;
  meta: NoteMeta;
  libraryID: number | null;
  parentItemID: number | null;
  readOnly: ReadOnlyReason;
  /** The note HTML this copy was made from (conflict detection). */
  baseHtml: string;
  /** The same content as Notepad writes it. Zotero's formatting of a note differs from
   * Notepad's, so a note opened and left alone is never rewritten (its date stays). */
  baseCanonical?: string;
  /** The advanced document as last read or written. */
  advanced: AdvancedDoc | null;
  modified: number;
}

export function parseHTML(html: string): Document { return new DOMParser().parseFromString(html, 'text/html'); }
let counter = 0;
export function newId(): string { return `zs${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`; }

export function noteItem(docId: string): ZoteroItem | null { return service().noteFromDocId(docId); }

export async function loadDocument(docId: string): Promise<OpenDocument> {
  if (isNoteDoc(docId)) {
    const item = noteItem(docId);
    if (!item) return missing(docId, 'note');
    const html: string = item.getNote();
    const parsed = noteHtmlToBlocks(html, { parseHTML, newId });
    let readOnly: ReadOnlyReason = false;
    if ((parsed.meta.schemaVersion ?? 0) > ZOTERO_SCHEMA_VERSION) readOnly = 'schema';
    else if (item.deleted || (item.parentItem && item.parentItem.deleted)) readOnly = 'trash';
    else if (!item.isEditable()) readOnly = 'locked';
    else if (html.trim()) {
      const check = checkRoundTrip(html, { parseHTML, newId, notesHeading: tr('notes.heading') });
      if (!check.ok) readOnly = 'roundtrip';
    }
    return { docId, kind: 'note', title: item.getNoteTitle() || '', blocks: parsed.blocks, notes: parsed.notes, meta: parsed.meta, libraryID: item.libraryID, parentItemID: item.parentID || null, readOnly, baseHtml: html, baseCanonical: safeCanonical(parsed.blocks, parsed.meta, parsed.notes), advanced: null, modified: Date.parse(item.dateModified + 'Z') || 0 };
  }
  const doc = await service().readDoc(advancedId(docId));
  if (!doc) return missing(docId, 'doc');
  return { docId, kind: 'doc', title: doc.title, blocks: doc.blocks ?? [], notes: doc.notes ?? {}, meta: { schemaVersion: null, citationItems: doc.citationItems ?? [], extras: (doc as AdvancedDoc & { extras?: NoteMeta['extras'] }).extras ?? {} }, libraryID: doc.libraryID, parentItemID: null, readOnly: false, baseHtml: '', advanced: doc, modified: doc.modified };
}
function missing(docId: string, kind: 'note' | 'doc'): OpenDocument {
  return { docId, kind, title: '', blocks: [], notes: {}, meta: { schemaVersion: null, citationItems: [], extras: {} }, libraryID: null, parentItemID: null, readOnly: 'missing', baseHtml: '', advanced: null, modified: 0 };
}


function safeCanonical(blocks: NativeBlock[], meta: NoteMeta, notes: Record<string, NoteFootnote>): string | undefined {
  try { return noteHtmlFor(blocks, meta, notes); } catch { return undefined; }
}

export function noteHtmlFor(blocks: NativeBlock[], meta: NoteMeta, notes: Record<string, NoteFootnote>): string {
  return blocksToNoteHtml(blocks, meta, notes, {
    notesHeading: tr('notes.heading'),
    formatCitation: citation => zoteroFormat(citation as ReturnType<typeof parseCitation> & object, meta.citationItems),
  });
}

export class ConflictError extends Error {
  constructor(public current: string) { super('conflict'); }
}

/** Write a document. For notes, `force` overwrites a version changed elsewhere (kept in history first). */
export async function saveDocument(open: OpenDocument, blocks: NativeBlock[], notes: Record<string, NoteFootnote>, options: { title?: string; force?: boolean; snapshot?: boolean; extra?: Partial<AdvancedDoc> } = {}): Promise<OpenDocument> {
  if (open.readOnly) throw new Error(String(open.readOnly));
  if (open.kind === 'note') {
    const item = noteItem(open.docId);
    if (!item) throw new Error(tr('editor.missing'));
    const current: string = item.getNote();
    if (current !== open.baseHtml && !options.force) throw new ConflictError(current);
    if (current !== open.baseHtml || options.snapshot) await service().addHistory(open.docId, { kind: 'note', html: current, reason: current !== open.baseHtml ? 'conflict' : 'auto', title: item.getNoteTitle() });
    const html = noteHtmlFor(blocks, open.meta, notes);
    if (html === current || (current === open.baseHtml && html === open.baseCanonical)) return { ...open, blocks, notes, baseHtml: current };
    item.setNote(html);
    await item.saveTx({ notifierData: { nodusNotepad: true } });
    return { ...open, blocks, notes, baseHtml: item.getNote(), baseCanonical: html, title: item.getNoteTitle() || '', modified: Date.now() };
  }
  const base = open.advanced ?? (await service().readDoc(advancedId(open.docId)));
  if (!base) throw new Error(tr('editor.missing'));
  const doc: AdvancedDoc = { ...base, ...options.extra, title: options.title ?? open.title, blocks, notes, citationItems: open.meta.citationItems, preview: previewText(blocks), words: countWords(blocks).words };
  (doc as AdvancedDoc & { extras?: NoteMeta['extras'] }).extras = open.meta.extras;
  await service().writeDoc(doc, { snapshot: options.snapshot, reason: 'auto' });
  return { ...open, blocks, notes, advanced: doc, title: doc.title, modified: doc.modified };
}

// ---------------------------------------------------------------- text helpers

export function inlineText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) {
    const rows = (content as { rows?: Array<{ cells: unknown[] }> } | undefined)?.rows;
    return rows ? rows.map(row => row.cells.map(cell => inlineText(Array.isArray(cell) ? cell : (cell as { content?: unknown })?.content)).join(' ')).join('\n') : '';
  }
  return content.map(item => {
    if (!item || typeof item !== 'object') return '';
    if (item.type === 'text') return item.text ?? '';
    if (item.type === 'link') return inlineText(item.content);
    if (item.type === 'zoteroAnnotation') return item.props?.text ?? '';
    if (item.type === 'nodusCitation') return item.props?.label ?? '';
    if (item.type === 'nodusFormula') return item.props?.formula ?? '';
    return '';
  }).join('');
}
export function blocksText(blocks: NativeBlock[]): string {
  const out: string[] = [];
  const visit = (list: NativeBlock[]) => { for (const block of list) { const text = block.type === 'mathBlock' ? String(block.props?.formula ?? '') : block.type === 'zoteroRaw' ? new DOMParser().parseFromString(String(block.props?.html ?? ''), 'text/html').body.textContent ?? '' : inlineText(block.content); if (text) out.push(text); visit(block.children ?? []); } };
  visit(blocks);
  return out.join('\n');
}
export function previewText(blocks: NativeBlock[]): string { return blocksText(blocks).replace(/\s+/g, ' ').trim().slice(0, 400); }
export function countWords(blocks: NativeBlock[]): { words: number; characters: number } {
  const text = blocksText(blocks);
  const words = text.trim() ? text.trim().split(/\s+/u).filter(word => /[\p{L}\p{N}]/u.test(word)).length : 0;
  return { words, characters: text.replace(/\n/g, '').length };
}
export function firstLineTitle(blocks: NativeBlock[]): string {
  for (const block of blocks) { const text = inlineText(block.content).trim(); if (text) return text.slice(0, 200); }
  return '';
}

// ---------------------------------------------------------------- academic structure

export interface NoteNumbering { notes: Map<string, number>; order: string[] }
/** Note calls are numbered in reading order; footnotes and endnotes each have their own sequence. */
export function numberNotes(blocks: NativeBlock[], notes: Record<string, NoteFootnote>): NoteNumbering {
  const numbers = new Map<string, number>(); const order: string[] = [];
  const counters = { footnote: 0, endnote: 0 };
  const visitInline = (content: unknown) => {
    if (!Array.isArray(content)) { const rows = (content as { rows?: Array<{ cells: unknown[] }> })?.rows; rows?.forEach(row => row.cells.forEach(cell => visitInline(Array.isArray(cell) ? cell : (cell as { content?: unknown }).content))); return; }
    for (const item of content) {
      if (item?.type === 'link') visitInline(item.content);
      if (item?.type === 'nodusFootnote') {
        const id = String(item.props?.noteId ?? '');
        if (!id || numbers.has(id)) continue;
        const placement = notes[id]?.placement === 'endnote' ? 'endnote' : 'footnote';
        numbers.set(id, ++counters[placement]);
        order.push(id);
      }
    }
  };
  const visit = (list: NativeBlock[]) => list.forEach(block => { visitInline(block.content); visit(block.children ?? []); });
  visit(blocks);
  return { notes: numbers, order };
}

export interface CrossTarget { id: string; kind: 'heading' | 'figure' | 'table'; label: string; text: string; blockId: string }
/** Headings, captioned images and tables a cross-reference can point to. */
/** Zotero notes keep ids only on headings, so there only sections can be referred to. */
export function crossTargets(blocks: NativeBlock[], headingsOnly = false): CrossTarget[] {
  const out: CrossTarget[] = [];
  let figures = 0, tables = 0;
  const visit = (list: NativeBlock[]) => {
    for (const block of list) {
      if (block.type === 'heading') {
        const text = inlineText(block.content).trim();
        if (text) out.push({ id: block.id, kind: 'heading', label: text, text, blockId: block.id });
      } else if (block.type === 'image' && !headingsOnly) {
        figures++;
        const caption = String(block.props?.caption ?? '');
        out.push({ id: block.id, kind: 'figure', label: `${tr('xref.figure')} ${figures}`, text: caption, blockId: block.id });
      } else if (block.type === 'table' && !headingsOnly) {
        tables++;
        out.push({ id: block.id, kind: 'table', label: `${tr('xref.table')} ${tables}`, text: inlineText(block.content).slice(0, 80), blockId: block.id });
      }
      visit(block.children ?? []);
    }
  };
  visit(blocks);
  return out;
}

/**
 * Citations in reading order with the note each sits in, as a word processor
 * numbers them: footnotes and, when citations become notes, every citation of
 * the text take the next footnote number; a citation inside a note gets that
 * note's number. A note's text is read where it is first called.
 */
export function citationOccurrences(blocks: NativeBlock[], notes: Record<string, NoteFootnote>, citationsAsNotes = false): Array<{ payload: string; noteIndex: number }> {
  const out: Array<{ payload: string; noteIndex: number }> = [];
  const counters = { footnote: 0, endnote: 0 };
  const seen = new Set<string>();
  const visitInline = (content: unknown, inNote: number) => {
    if (!Array.isArray(content)) { const rows = (content as { rows?: Array<{ cells: unknown[] }> })?.rows; rows?.forEach(row => row.cells.forEach(cell => visitInline(Array.isArray(cell) ? cell : (cell as { content?: unknown }).content, inNote))); return; }
    for (const item of content) {
      if (item?.type === 'link') visitInline(item.content, inNote);
      else if (item?.type === 'nodusCitation') out.push({ payload: String(item.props?.payload ?? ''), noteIndex: inNote || (citationsAsNotes ? ++counters.footnote : 0) });
      else if (item?.type === 'nodusFootnote') {
        const id = String(item.props?.noteId ?? '');
        const note = notes[id];
        if (!note || seen.has(id)) continue;
        seen.add(id);
        const index = ++counters[note.placement === 'endnote' ? 'endnote' : 'footnote'];
        visitBlocks(note.blocks, index);
      }
    }
  };
  const visitBlocks = (list: NativeBlock[], inNote: number) => list.forEach(block => { visitInline(block.content, inNote); visitBlocks(block.children ?? [], inNote); });
  visitBlocks(blocks, 0);
  return out;
}

export function mergeCitationItems(store: CitationItemData[], incoming: CitationItemData[]): CitationItemData[] {
  const next = [...store];
  for (const entry of incoming) if (!next.some(item => item.uris.some(uri => entry.uris.includes(uri)))) next.push(entry);
  return next;
}
export const NOTES_ID = NOTES_HEADING_ID;
