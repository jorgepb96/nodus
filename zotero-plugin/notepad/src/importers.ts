// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Imports into a new Zotero note or advanced document: Markdown (with the
 * Notepad tokens its own Markdown mode writes), HTML (sanitised, read with the
 * same converter as Zotero notes), plain text and Notepad JSON backups.
 */
import type { NativeBlock } from '@shared/blockNoteDocument';
import { markdownToBlocks } from './markdown';
import { noteHtmlToBlocks, type NoteFootnote } from './noteHtml';
import { firstLineTitle, newId, noteHtmlFor, parseHTML } from './documents';
import { createAdvanced, createNote } from './actions';
import { pickFile, type CitationItemData } from './host';
import { safeHtml } from './safeHtml';
import { tr } from './strings';

export interface Imported { title: string; blocks: NativeBlock[]; notes: Record<string, NoteFootnote>; citationItems: CitationItemData[] }

const g = globalThis as any;

export function parseImport(name: string, text: string): Imported {
  const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();
  const base = name.replace(/\.[a-z0-9]+$/i, '');
  if (ext === 'json') {
    const data = JSON.parse(text);
    if (!Array.isArray(data?.blocks) || !['nodus-notepad-export', 'nodus-notepad-document'].includes(data?.format)) throw new Error(tr('imp.unsupported'));
    return { title: String(data.title ?? base), blocks: data.blocks, notes: data.notes ?? {}, citationItems: Array.isArray(data.citationItems) ? data.citationItems : [] };
  }
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml') {
    const doc = parseHTML(text);
    const title = doc.querySelector('title')?.textContent?.trim();
    const body = safeHtml(doc.body?.innerHTML ?? text);
    const parsed = noteHtmlToBlocks(body, { parseHTML, newId });
    return { title: title || firstLineTitle(parsed.blocks) || base, blocks: parsed.blocks, notes: parsed.notes, citationItems: parsed.meta.citationItems };
  }
  if (ext === 'md' || ext === 'markdown' || ext === 'mdown' || ext === 'qmd' || ext === 'rmd') {
    const blocks = markdownToBlocks(text.replace(/^---\n[\s\S]*?\n---\n/, ''));
    return { title: firstLineTitle(blocks) || base, blocks, notes: {}, citationItems: [] };
  }
  if (ext === 'txt' || ext === 'text' || !ext) {
    const blocks: NativeBlock[] = text.replace(/\r\n?/g, '\n').split(/\n{2,}/).filter(part => part.trim()).map(part => ({ id: newId(), type: 'paragraph', props: {}, content: [{ type: 'text', text: part.trim(), styles: {} }], children: [] }));
    return { title: firstLineTitle(blocks) || base, blocks, notes: {}, citationItems: [] };
  }
  throw new Error(tr('imp.unsupported'));
}

/** Create the note or document from imported content. Returns its document id. */
export async function createFromImport(imported: Imported, as: 'note' | 'doc', parentID: number | null): Promise<string> {
  if (as === 'doc') return createAdvanced({ title: imported.title, blocks: imported.blocks, notes: imported.notes, citationItems: imported.citationItems });
  let blocks = imported.blocks;
  // A Zotero note's title is its first line.
  const first = blocks[0];
  const firstText = first && Array.isArray(first.content) ? first.content.map((entry: any) => entry.text ?? '').join('').trim() : '';
  if (imported.title && firstText !== imported.title) blocks = [{ id: newId(), type: 'heading', props: { level: 1 }, content: [{ type: 'text', text: imported.title, styles: {} }], children: [] }, ...blocks];
  const html = noteHtmlFor(blocks, { schemaVersion: null, citationItems: imported.citationItems, extras: {} }, imported.notes);
  return createNote({ parentID, html });
}

export async function pickImport(): Promise<{ name: string; text: string } | null> {
  const path = await pickFile('open', tr('imp.title'), { filters: [[tr('imp.title'), '*.md; *.markdown; *.html; *.htm; *.txt; *.json']] });
  if (!path) return null;
  return { name: g.PathUtils.filename(path), text: await g.IOUtils.readUTF8(path) };
}
