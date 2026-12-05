// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Exports of a note or document. Citations are formatted with the Zotero CSL
 * style chosen for the document (or the one Zotero uses for Quick Copy), the
 * bibliography is built from the items actually cited, and footnotes, endnotes,
 * formulas, cross references and images travel with the text. Markdown, HTML,
 * PDF and LaTeX are plain exports; only DOCX keeps citations editable, as Zotero
 * Word plugin fields (see docx.ts).
 */
import type { NativeBlock, NativeInline } from '@shared/blockNoteDocument';
import type { NoteFootnote } from './noteHtml';
import { CALLOUT_BLOCK, MATH_BLOCK, RAW_BLOCK } from './noteHtml';
import { citationOccurrences, crossTargets, loadDocument, type CrossTarget } from './documents';
import { defaultLocale, defaultStyleId, escapeHtml, formatDocument, htmlToText, itemFromUris, parseCitation, styleInfo, zoteroFormat, type FormattedDocument } from './citations';
import { isNoteDoc, pickFile, safeFileName, service, Z, type AcademicSettings, type CitationItemData } from './host';
import { loadKatex, type Katex } from './katex';
import { safeHtml } from './safeHtml';
import { activeLang, tr } from './strings';
import type { ExportContext } from './DocumentView';

export type ExportFormat = 'markdown' | 'html' | 'pdf' | 'docx' | 'latex' | 'json';
export const EXPORT_FORMATS: Array<{ id: ExportFormat; label: Parameters<typeof tr>[0]; ext: string; filter: [string, string] }> = [
  { id: 'docx', label: 'exp.docxZotero', ext: 'docx', filter: ['Word', '*.docx'] },
  { id: 'pdf', label: 'exp.pdf', ext: 'pdf', filter: ['PDF', '*.pdf'] },
  { id: 'html', label: 'exp.html', ext: 'html', filter: ['HTML', '*.html; *.htm'] },
  { id: 'markdown', label: 'exp.markdown', ext: 'md', filter: ['Markdown', '*.md'] },
  { id: 'latex', label: 'exp.latex', ext: 'tex', filter: ['LaTeX', '*.tex'] },
  { id: 'json', label: 'exp.json', ext: 'json', filter: ['JSON', '*.json'] },
];

const g = globalThis as any;

// ---------------------------------------------------------------- what an export needs

/** The context of a document that is not open in an editor. */
export async function contextFor(docId: string): Promise<ExportContext> {
  const open = await loadDocument(docId);
  const settings = service().getSettings();
  const academic: AcademicSettings = open.advanced?.academic ?? { styleId: settings.styleId, locale: settings.locale, placement: settings.placement };
  return { blocks: open.blocks, notes: open.notes, citationItems: open.meta.citationItems, title: open.title, academic, kind: open.kind, libraryID: open.libraryID };
}

export interface Prepared {
  ctx: ExportContext;
  styleId: string;
  locale: string;
  /** Citations of the text become notes (note styles, or the writer's choice). */
  citationsAsNotes: boolean;
  formatted: FormattedDocument | null;
  targets: Map<string, CrossTarget>;
  /** Formatted HTML of the next occurrence of a citation. */
  cite(payload: string): string;
  /** Note number Zotero would give the next occurrence of a citation. */
  noteIndexOf(payload: string): number;
  bibliographyTitle: string;
}

export function prepare(ctx: ExportContext): Prepared {
  const settings = service().getSettings();
  const styleId = ctx.academic.styleId || settings.styleId || defaultStyleId();
  const locale = ctx.academic.locale || settings.locale || defaultLocale();
  const placement = ctx.academic.placement ?? settings.placement;
  const citationsAsNotes = placement === 'note' || (placement !== 'in-text' && Boolean(styleInfo(styleId)?.note));
  const occurrences = citationOccurrences(ctx.blocks, ctx.notes, citationsAsNotes);
  let formatted: FormattedDocument | null = null;
  if (occurrences.length) { try { formatted = formatDocument(occurrences, ctx.citationItems, styleId, locale); } catch (error) { console.error(error); } }
  const queues = new Map<string, Array<{ html: string; noteIndex: number }>>();
  occurrences.forEach((occurrence, index) => {
    const html = formatted?.ordered[index] ?? '';
    if (!queues.has(occurrence.payload)) queues.set(occurrence.payload, []);
    queues.get(occurrence.payload)!.push({ html, noteIndex: occurrence.noteIndex });
  });
  const next = (payload: string) => {
    const queue = queues.get(payload);
    if (!queue?.length) return null;
    return queue.length > 1 ? queue.shift()! : queue[0];
  };
  const fallback = (payload: string) => {
    const citation = parseCitation(payload);
    return citation ? zoteroFormat(citation, ctx.citationItems) : `(${escapeHtml(tr('cite.unresolved'))})`;
  };
  const peeked = new Map<string, number>();
  return {
    ctx, styleId, locale, citationsAsNotes, formatted,
    targets: new Map(crossTargets(ctx.blocks, ctx.kind === 'note').map(target => [target.id, target])),
    cite(payload) { const entry = next(payload); peeked.set(payload, entry?.noteIndex ?? 0); return entry?.html || fallback(payload); },
    noteIndexOf(payload) { return peeked.get(payload) ?? 0; },
    bibliographyTitle: ctx.academic.bibliographyTitle || tr('bib.heading'),
  };
}

/** The bibliography is included unless the writer turned it off. */
function wantsBibliography(prepared: Prepared): boolean {
  return prepared.ctx.academic.bibliography !== false && Boolean(prepared.formatted?.bibliographyEntries.length);
}

// ---------------------------------------------------------------- images

export interface ImageData { bytes: Uint8Array; mime: string; ext: string }
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' };

/** The bytes behind a stored image reference, whatever kind it is. */
export async function imageData(url: string, libraryID: number | null): Promise<ImageData | null> {
  try {
    let path = '', mime = '';
    const embedded = /^nodus-zotero-image:(\d+)\/([A-Z0-9]{8})$/.exec(url);
    const key = /^attachment-key:([A-Z0-9]{8})$/.exec(url);
    const asset = /^nodus-notepad-asset:([a-f0-9]{64}\.([a-z0-9]{1,5}))$/.exec(url);
    if (embedded || key) {
      const item = Z().Items.getByLibraryAndKey(embedded ? Number(embedded[1]) : libraryID, embedded ? embedded[2] : key![1]);
      path = item ? await item.getFilePathAsync() : '';
      mime = item?.attachmentContentType || 'image/png';
    } else if (asset) {
      path = service().assetPath(asset[1]) ?? '';
      mime = Object.entries(EXT).find(([, ext]) => ext === asset[2] || (asset[2] === 'jpeg' && ext === 'jpg'))?.[0] ?? 'image/png';
    } else if (url.startsWith('data:')) {
      const match = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(url);
      if (!match) return null;
      const bytes = match[2] ? Uint8Array.from(atob(match[3]), c => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(match[3]));
      return { bytes, mime: match[1], ext: EXT[match[1]] ?? 'png' };
    } else return null;
    if (!path) return null;
    const bytes: Uint8Array = await g.IOUtils.read(path);
    return { bytes, mime, ext: EXT[mime] ?? 'png' };
  } catch { return null; }
}
function dataUrl(image: ImageData): string {
  let binary = '';
  for (let i = 0; i < image.bytes.length; i += 0x8000) binary += String.fromCharCode(...image.bytes.subarray(i, i + 0x8000));
  return `data:${image.mime};base64,${btoa(binary)}`;
}
/** The stored reference of an annotation or note image written inline. */
export function inlineImageUrl(attrs: Record<string, string>, libraryID: number | null): string {
  if (attrs['data-attachment-key'] && libraryID != null) return `nodus-zotero-image:${libraryID}/${attrs['data-attachment-key']}`;
  return attrs.src ?? '';
}
export function parseAttrs(value: unknown): Record<string, string> {
  try { return JSON.parse(String(value ?? '{}')); } catch { return {}; }
}
export function annotationColor(value: unknown): string {
  try { const color = JSON.parse(decodeURIComponent(String(value ?? ''))).color; return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : ''; } catch { return ''; }
}
function annotationTextOf(entry: NativeInline): string {
  const text = String(entry.props?.text ?? '');
  return text || htmlToText(String(entry.props?.html ?? ''));
}
export function tableRows(block: NativeBlock): Array<Array<{ content: unknown; colspan: number; rowspan: number; header: boolean }>> {
  const rows = (block.content as { rows?: Array<{ cells: unknown[] }> })?.rows ?? [];
  const headerRows = Number(block.props?.headerRows ?? 0) || 0;
  return rows.map((row, index) => row.cells.map(cell => {
    const value = cell as { content?: unknown; props?: Record<string, unknown> };
    return { content: Array.isArray(cell) ? cell : value?.content, colspan: Number(value?.props?.colspan) || 1, rowspan: Number(value?.props?.rowspan) || 1, header: index < headerRows };
  }));
}

// ---------------------------------------------------------------- notes collected while rendering

interface NoteEntry { marker: string; anchor: string; body: string; kind: 'footnote' | 'endnote' }
class NoteBook {
  footnotes: NoteEntry[] = [];
  endnotes: NoteEntry[] = [];
  private seen = new Map<string, NoteEntry>();
  /** The marker of a writer's note, rendering its text the first time it is called. */
  call(id: string, note: NoteFootnote | undefined, render: (blocks: NativeBlock[]) => string): NoteEntry | null {
    if (!note) return null;
    const known = this.seen.get(id);
    if (known) return known;
    const kind = note.placement === 'endnote' ? 'endnote' : 'footnote';
    const list = kind === 'endnote' ? this.endnotes : this.footnotes;
    const entry: NoteEntry = { marker: kind === 'endnote' ? roman(list.length + 1) : String(list.length + 1), anchor: `${kind === 'endnote' ? 'en' : 'fn'}-${list.length + 1}`, body: '', kind };
    list.push(entry); this.seen.set(id, entry);
    entry.body = render(note.blocks);
    return entry;
  }
  /** A citation turned into a footnote. */
  citation(body: string): NoteEntry {
    const entry: NoteEntry = { marker: String(this.footnotes.length + 1), anchor: `fn-${this.footnotes.length + 1}`, body, kind: 'footnote' };
    this.footnotes.push(entry);
    return entry;
  }
}
function roman(value: number): string {
  const table: Array<[number, string]> = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let out = '';
  for (const [n, s] of table) while (value >= n) { out += s; value -= n; }
  return out;
}

// ---------------------------------------------------------------- HTML (also the source of the PDF)

const HTML_STYLE = `
:root{color-scheme:light}
body{font:16px/1.6 Georgia,"Times New Roman",serif;color:#1f1f1f;max-width:46rem;margin:3rem auto;padding:0 1.5rem}
h1,h2,h3,h4,h5,h6{font-family:-apple-system,"Segoe UI",Helvetica,Arial,sans-serif;line-height:1.25;margin:1.6em 0 .6em}
h1.doc-title{font-size:2rem;margin-top:0}
blockquote{margin:1em 0;padding:.2em 1em;border-left:3px solid #d0d0d0;color:#444}
aside.callout{margin:1em 0;padding:.6em 1em;border-radius:6px;background:#f4f4f4;border-left:4px solid #999}
aside.callout.info{border-color:#2ea8e5}aside.callout.tip{border-color:#5fb236}aside.callout.warning{border-color:#f19837}aside.callout.important{border-color:#e5483b}aside.callout.success{border-color:#5fb236}
pre{background:#f6f6f6;padding:.8em 1em;border-radius:6px;overflow:auto;font-size:.9em}
code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.92em}
table{border-collapse:collapse;margin:1em 0;width:100%}td,th{border:1px solid #ccc;padding:.35em .6em;vertical-align:top}th{background:#f3f3f3}
figure{margin:1.2em 0;text-align:center}figure img{max-width:100%;height:auto}figcaption{font-size:.9em;color:#555;margin-top:.4em}
img{max-width:100%}
.math-display{display:block;text-align:center;margin:1em 0;overflow-x:auto}
.highlight{border-radius:2px;padding:0 1px}
ul.checklist{list-style:none;padding-left:1.2em}ul.checklist li::before{content:"☐ ";}ul.checklist li.done::before{content:"☑ ";}
section.notes{font-size:.9em;border-top:1px solid #ddd;margin-top:2.5em}
section.notes ol{padding-left:1.6em}
.csl-entry{margin:.4em 0 .4em 2em;text-indent:-2em}
sup a{text-decoration:none}
@media print{body{margin:0;max-width:none}a{color:inherit}}
`;

export async function renderHtml(prepared: Prepared, options: { standalone?: boolean } = {}): Promise<string> {
  const { ctx } = prepared;
  const katex = await loadKatex().catch(() => null);
  const images = new Map<string, string>();
  // Images are inlined as data URLs so the file stands on its own.
  const collect = async (blocks: NativeBlock[]) => {
    for (const block of blocks) {
      if (block.type === 'image' && typeof block.props.url === 'string') images.set(block.props.url, '');
      const visit = (content: unknown) => {
        if (!Array.isArray(content)) { (content as { rows?: Array<{ cells: unknown[] }> })?.rows?.forEach(row => row.cells.forEach(cell => visit(Array.isArray(cell) ? cell : (cell as { content?: unknown }).content))); return; }
        for (const entry of content as NativeInline[]) {
          if (entry.type === 'zoteroImage') images.set(inlineImageUrl(parseAttrs(entry.props?.attrs), ctx.libraryID), '');
          if (entry.type === 'link') visit(entry.content);
        }
      };
      visit(block.content);
      await collect(block.children ?? []);
    }
  };
  await collect(ctx.blocks);
  for (const note of Object.values(ctx.notes)) await collect(note.blocks);
  for (const url of images.keys()) { const data = await imageData(url, ctx.libraryID); images.set(url, data ? dataUrl(data) : /^https?:/.test(url) ? url : ''); }

  const book = new NoteBook();
  const body = htmlBlocks(ctx.blocks, { prepared, katex, images, book, inNote: false });
  let html = `<h1 class="doc-title">${escapeHtml(ctx.title || tr('card.untitled'))}</h1>\n${body}`;
  const noteList = (entries: NoteEntry[], heading: string) => entries.length ? `<section class="notes"><h2>${escapeHtml(heading)}</h2><ol${entries[0].kind === 'endnote' ? ' type="i"' : ''}>${entries.map(entry => `<li id="${entry.anchor}">${entry.body} <a href="#ref-${entry.anchor}" aria-label="↩">↩</a></li>`).join('')}</ol></section>` : '';
  html += noteList(book.footnotes, tr('note.footnotes'));
  html += noteList(book.endnotes, tr('note.endnotes'));
  if (wantsBibliography(prepared)) html += `<section class="bibliography"><h2>${escapeHtml(prepared.bibliographyTitle)}</h2>${prepared.formatted!.bibliographyEntries.map(entry => safeHtml(entry)).join('\n')}</section>`;
  if (!options.standalone) return html;
  return `<!DOCTYPE html>\n<html lang="${activeLang()}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="generator" content="Nodus for Zotero">\n<title>${escapeHtml(ctx.title || tr('card.untitled'))}</title>\n<style>${HTML_STYLE}</style>\n</head>\n<body>\n${html}\n</body>\n</html>\n`;
}

interface HtmlContext { prepared: Prepared; katex: Katex | null; images: Map<string, string>; book: NoteBook; inNote: boolean }

function htmlBlocks(blocks: NativeBlock[], c: HtmlContext): string {
  const out: string[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const list = block.type === 'bulletListItem' ? 'ul' : block.type === 'numberedListItem' ? 'ol' : block.type === 'checkListItem' ? 'ul class="checklist"' : '';
    if (list) {
      const items: string[] = [];
      const start = Number(blocks[i].props.start) || 1;
      while (i < blocks.length && blocks[i].type === block.type) {
        const item = blocks[i];
        items.push(`<li${item.type === 'checkListItem' && item.props.checked ? ' class="done"' : ''}>${htmlInline(item.content, c)}${item.children?.length ? htmlBlocks(item.children, c) : ''}</li>`);
        i++;
      }
      i--;
      const tag = list.split(' ')[0];
      out.push(`<${list}${tag === 'ol' && start !== 1 ? ` start="${start}"` : ''}>${items.join('')}</${tag}>`);
      continue;
    }
    out.push(htmlBlock(block, c));
  }
  return out.join('\n');
}

function htmlBlock(block: NativeBlock, c: HtmlContext): string {
  const children = block.children?.length ? htmlBlocks(block.children, c) : '';
  const align = typeof block.props.textAlignment === 'string' && block.props.textAlignment !== 'left' ? ` style="text-align:${block.props.textAlignment}"` : '';
  switch (block.type) {
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(block.props.level) || 1));
      return `<h${level} id="b-${block.id}"${align}>${htmlInline(block.content, c)}</h${level}>${children}`;
    }
    case 'quote': return `<blockquote>${htmlInline(block.content, c)}${children}</blockquote>`;
    case CALLOUT_BLOCK: return `<aside class="callout ${escapeHtml(String(block.props.variant || 'info'))}">${htmlInline(block.content, c)}${children}</aside>`;
    case 'codeBlock': return `<pre><code${block.props.language ? ` class="language-${escapeHtml(String(block.props.language))}"` : ''}>${escapeHtml(plainInline(block.content))}</code></pre>`;
    case MATH_BLOCK: return `<div class="math-display">${mathHtml(c.katex, String(block.props.formula ?? ''), true)}</div>${children}`;
    case 'divider': return '<hr>';
    case 'image': {
      const src = c.images.get(String(block.props.url ?? '')) ?? '';
      const width = Number(block.props.previewWidth) ? ` width="${Number(block.props.previewWidth)}"` : '';
      const caption = String(block.props.caption ?? '');
      return src ? `<figure id="b-${block.id}"><img src="${escapeHtml(src)}" alt="${escapeHtml(String(block.props.caption ?? ''))}"${width}>${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}</figure>${children}` : `<p>[${escapeHtml(tr('exp.imageMissing'))}]</p>`;
    }
    case 'table': {
      const rows = tableRows(block).map(row => `<tr>${row.map(cell => { const tag = cell.header ? 'th' : 'td'; return `<${tag}${cell.colspan > 1 ? ` colspan="${cell.colspan}"` : ''}${cell.rowspan > 1 ? ` rowspan="${cell.rowspan}"` : ''}>${htmlInline(cell.content, c)}</${tag}>`; }).join('')}</tr>`);
      return `<table id="b-${block.id}"><tbody>${rows.join('')}</tbody></table>${children}`;
    }
    case RAW_BLOCK: {
      const holder = new DOMParser().parseFromString(`<body>${safeHtml(String(block.props.html ?? ''))}`, 'text/html').body;
      holder.querySelectorAll('img[data-attachment-key]').forEach(img => { const src = c.images.get(inlineImageUrl({ 'data-attachment-key': img.getAttribute('data-attachment-key') ?? '' }, c.prepared.ctx.libraryID)); if (src) img.setAttribute('src', src); });
      holder.querySelectorAll('[data-citation],[data-annotation]').forEach(node => { node.removeAttribute('data-citation'); node.removeAttribute('data-annotation'); });
      return holder.innerHTML + children;
    }
    default: {
      const content = htmlInline(block.content, c);
      return `<p${align}>${content || '<br>'}</p>${children}`;
    }
  }
}

function mathHtml(katex: Katex | null, formula: string, display: boolean): string {
  if (!katex) return `<code>${escapeHtml(display ? `$$${formula}$$` : `$${formula}$`)}</code>`;
  try { return katex.renderToString(formula, { output: 'mathml', displayMode: display, throwOnError: false }); } catch { return `<code>${escapeHtml(formula)}</code>`; }
}

export function plainInline(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return (content as NativeInline[]).map(entry => entry.type === 'text' ? entry.text ?? '' : entry.type === 'link' ? plainInline(entry.content) : '').join('');
}

function styleCss(styles: Record<string, unknown>): string {
  const css: string[] = [];
  const color = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value) ? value : '';
  if (color(styles.textColor)) css.push(`color:${styles.textColor}`);
  if (color(styles.backgroundColor)) css.push(`background-color:${styles.backgroundColor}`);
  return css.join(';');
}

function htmlInline(content: unknown, c: HtmlContext): string {
  if (typeof content === 'string') return escapeHtml(content);
  if (!Array.isArray(content)) return '';
  return (content as NativeInline[]).map(entry => {
    switch (entry.type) {
      case 'text': {
        let text = escapeHtml(entry.text ?? '').replace(/\n/g, '<br>');
        const styles = (entry.styles ?? {}) as Record<string, unknown>;
        if (styles.code) text = `<code>${text}</code>`;
        if (styles.bold) text = `<strong>${text}</strong>`;
        if (styles.italic) text = `<em>${text}</em>`;
        if (styles.underline) text = `<u>${text}</u>`;
        if (styles.strike) text = `<s>${text}</s>`;
        if (styles.subscript) text = `<sub>${text}</sub>`;
        if (styles.superscript) text = `<sup>${text}</sup>`;
        const css = styleCss(styles);
        return css ? `<span style="${css}">${text}</span>` : text;
      }
      case 'link': {
        const href = String(entry.href ?? '');
        const safe = /^(https?:|mailto:|zotero:|#)/i.test(href) ? href : '';
        return safe ? `<a href="${escapeHtml(safe)}">${htmlInline(entry.content, c)}</a>` : htmlInline(entry.content, c);
      }
      case 'nodusCitation': {
        const payload = String(entry.props?.payload ?? '');
        const formatted = safeHtml(c.prepared.cite(payload));
        if (c.inNote || !c.prepared.citationsAsNotes) return formatted;
        const note = c.book.citation(formatted);
        return `<sup id="ref-${note.anchor}"><a href="#${note.anchor}">${note.marker}</a></sup>`;
      }
      case 'zoteroAnnotation': {
        const color = annotationColor(entry.props?.annotation);
        const text = escapeHtml(annotationTextOf(entry));
        return color ? `<span class="highlight" style="background-color:${color}55">${text}</span>` : text;
      }
      case 'zoteroImage': {
        const attrs = parseAttrs(entry.props?.attrs);
        const src = c.images.get(inlineImageUrl(attrs, c.prepared.ctx.libraryID)) ?? '';
        return src ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(attrs.alt ?? '')}"${attrs.width ? ` width="${escapeHtml(attrs.width)}"` : ''}>` : `[${escapeHtml(tr('exp.imageMissing'))}]`;
      }
      case 'nodusFormula': return mathHtml(c.katex, String(entry.props?.formula ?? ''), false);
      case 'nodusFootnote': {
        const id = String(entry.props?.noteId ?? '');
        const note = c.book.call(id, c.prepared.ctx.notes[id], blocks => htmlBlocks(blocks, { ...c, inNote: true }).replace(/^<p>([\s\S]*)<\/p>$/, '$1'));
        return note ? `<sup id="ref-${note.anchor}"><a href="#${note.anchor}">${note.marker}</a></sup>` : '';
      }
      case 'nodusCrossReference': {
        const target = c.prepared.targets.get(String(entry.props?.targetId ?? ''));
        const label = target?.label ?? String(entry.props?.label ?? '');
        return target ? `<a href="#b-${escapeHtml(target.blockId)}">${escapeHtml(label)}</a>` : escapeHtml(label);
      }
      default: return escapeHtml(plainInline((entry as { content?: unknown }).content));
    }
  }).join('');
}

// ---------------------------------------------------------------- Markdown (clean, for other tools)

export function renderMarkdown(prepared: Prepared): string {
  const book = new NoteBook();
  const c: MdContext = { prepared, book, inNote: false };
  let md = `# ${mdEscape(prepared.ctx.title || tr('card.untitled'))}\n\n${mdBlocks(prepared.ctx.blocks, c, '')}`;
  const notes = [...book.footnotes, ...book.endnotes];
  if (notes.length) md += '\n\n' + notes.map(note => `[^${note.marker}]: ${note.body.replace(/\n+/g, ' ')}`).join('\n');
  if (wantsBibliography(prepared)) md += `\n\n## ${mdEscape(prepared.bibliographyTitle)}\n\n` + prepared.formatted!.bibliographyEntries.map(entry => cslMarkdown(entry)).join('\n\n');
  return md.trim() + '\n';
}
interface MdContext { prepared: Prepared; book: NoteBook; inNote: boolean }
function mdEscape(text: string): string { return text.replace(/([\\`*_[\]<>#|~])/g, '\\$1').replace(/^(\d+)\. /gm, '$1\\. ').replace(/^([-+]) /gm, '\\$1 '); }
/** CSL HTML (italics, bold) as Markdown. */
function cslMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}`, 'text/html');
  const visit = (node: Node): string => {
    if (node.nodeType === 3) return mdEscape(node.textContent ?? '');
    const element = node as Element;
    const inner = [...element.childNodes].map(visit).join('');
    if (/^(i|em)$/.test(element.localName)) return inner.trim() ? `*${inner}*` : inner;
    if (/^(b|strong)$/.test(element.localName)) return inner.trim() ? `**${inner}**` : inner;
    if (element.localName === 'sup') return `<sup>${inner}</sup>`;
    if (element.localName === 'sub') return `<sub>${inner}</sub>`;
    return inner;
  };
  return visit(doc.body).replace(/\s+/g, ' ').trim();
}
function mdBlocks(blocks: NativeBlock[], c: MdContext, indent: string): string {
  const out: string[] = [];
  let number = 0;
  blocks.forEach((block, index) => {
    if (block.type === 'numberedListItem') number = index > 0 && blocks[index - 1].type === 'numberedListItem' ? number + 1 : Number(block.props.start) || 1;
    out.push(mdBlock(block, c, indent, number));
  });
  // List items of one list stay together; other blocks are separated by a blank line.
  return out.reduce((text, part, index) => {
    if (!index) return part;
    const tight = /ListItem$/.test(blocks[index].type) && blocks[index].type === blocks[index - 1].type;
    return text + (tight ? '\n' : '\n\n') + part;
  }, '');
}
function mdBlock(block: NativeBlock, c: MdContext, indent: string, number: number): string {
  const text = mdInline(block.content, c);
  const childIndent = indent + '    ';
  const children = block.children?.length ? '\n' + (/ListItem$/.test(block.type) ? '' : '\n') + mdBlocks(block.children, c, /ListItem$/.test(block.type) ? childIndent : indent) : '';
  const prefix = (line: string, first: string, rest: string) => line.split('\n').map((part, index) => (index ? rest : first) + part).join('\n');
  switch (block.type) {
    case 'heading': return `${indent}${'#'.repeat(Math.min(6, Math.max(1, Number(block.props.level) || 1)))} ${text}${children}`;
    case 'bulletListItem': return prefix(text, `${indent}- `, `${indent}  `) + children;
    case 'numberedListItem': return prefix(text, `${indent}${number}. `, `${indent}   `) + children;
    case 'checkListItem': return prefix(text, `${indent}- [${block.props.checked ? 'x' : ' '}] `, `${indent}  `) + children;
    case 'quote': return prefix(text + (block.children?.length ? '\n\n' + mdBlocks(block.children, c, '') : ''), `${indent}> `, `${indent}> `);
    case CALLOUT_BLOCK: return prefix(`**${tr(`callout.${String(block.props.variant || 'info')}` as Parameters<typeof tr>[0])}:** ${text}` + (block.children?.length ? '\n\n' + mdBlocks(block.children, c, '') : ''), `${indent}> `, `${indent}> `);
    case 'codeBlock': return `${indent}\`\`\`${String(block.props.language ?? '')}\n${plainInline(block.content)}\n\`\`\``;
    case MATH_BLOCK: return `${indent}$$\n${String(block.props.formula ?? '')}\n$$`;
    case 'divider': return `${indent}---`;
    case 'image': return `${indent}![${mdEscape(String(block.props.caption ?? ''))}](${imageFileName(String(block.props.url ?? ''))})${block.props.caption ? `\n\n${indent}*${mdEscape(String(block.props.caption))}*` : ''}`;
    case 'table': {
      const rows = tableRows(block).map(row => row.map(cell => mdInline(cell.content, c).replace(/\|/g, '\\|').replace(/\n/g, ' ')));
      if (!rows.length) return '';
      const width = Math.max(...rows.map(row => row.length));
      const pad = (row: string[]) => [...row, ...Array(width - row.length).fill('')];
      return [`| ${pad(rows[0]).join(' | ')} |`, `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(row => `| ${pad(row).join(' | ')} |`)].map(line => indent + line).join('\n');
    }
    case RAW_BLOCK: return indent + mdEscape(htmlToText(safeHtml(String(block.props.html ?? ''))).trim());
    default: return indent + text + children;
  }
}
/** Markdown and LaTeX exports write images next to the file under these names. */
export function imageFileName(url: string): string {
  const embedded = /^nodus-zotero-image:(\d+)\/([A-Z0-9]{8})$/.exec(url);
  if (embedded) {
    let mime = 'image/png';
    try { mime = Z().Items.getByLibraryAndKey(Number(embedded[1]), embedded[2])?.attachmentContentType || mime; } catch { /* keep png */ }
    return `figures/${embedded[2]}.${EXT[mime] ?? 'png'}`;
  }
  const asset = /^nodus-notepad-asset:([a-f0-9]{16})[a-f0-9]*\.([a-z0-9]+)$/.exec(url);
  if (asset) return `figures/${asset[1]}.${asset[2]}`;
  return url.startsWith('data:') ? '' : url;
}
function mdInline(content: unknown, c: MdContext): string {
  if (typeof content === 'string') return mdEscape(content);
  if (!Array.isArray(content)) return '';
  return (content as NativeInline[]).map(entry => {
    switch (entry.type) {
      case 'text': {
        let text = mdEscape(entry.text ?? '');
        const styles = (entry.styles ?? {}) as Record<string, unknown>;
        if (!text.trim()) return text;
        if (styles.code) text = '`' + (entry.text ?? '') + '`';
        if (styles.bold) text = `**${text}**`;
        if (styles.italic) text = `*${text}*`;
        if (styles.strike) text = `~~${text}~~`;
        if (styles.subscript) text = `<sub>${text}</sub>`;
        if (styles.superscript) text = `<sup>${text}</sup>`;
        return text.replace(/\n/g, '  \n');
      }
      case 'link': return `[${mdInline(entry.content, c)}](${String(entry.href ?? '').replace(/[()\s]/g, encodeURIComponent)})`;
      case 'nodusCitation': {
        const text = cslMarkdown(c.prepared.cite(String(entry.props?.payload ?? '')));
        if (c.inNote || !c.prepared.citationsAsNotes) return text;
        return `[^${c.book.citation(text).marker}]`;
      }
      case 'zoteroAnnotation': return mdEscape(annotationTextOf(entry));
      case 'zoteroImage': { const attrs = parseAttrs(entry.props?.attrs); return `![${mdEscape(attrs.alt ?? '')}](${imageFileName(inlineImageUrl(attrs, c.prepared.ctx.libraryID))})`; }
      case 'nodusFormula': return `$${String(entry.props?.formula ?? '')}$`;
      case 'nodusFootnote': {
        const id = String(entry.props?.noteId ?? '');
        const note = c.book.call(id, c.prepared.ctx.notes[id], blocks => mdBlocks(blocks, { ...c, inNote: true }, ''));
        return note ? `[^${note.marker}]` : '';
      }
      case 'nodusCrossReference': {
        const target = c.prepared.targets.get(String(entry.props?.targetId ?? ''));
        return mdEscape(target?.label ?? String(entry.props?.label ?? ''));
      }
      default: return mdEscape(plainInline((entry as { content?: unknown }).content));
    }
  }).join('');
}

// ---------------------------------------------------------------- LaTeX with a BibTeX file from Zotero

const BIBTEX_TRANSLATOR = '9cb70025-a888-4a29-a210-93ec52da40d4';

/** BibTeX for every cited item, with the key Zotero's translator gives it. */
async function bibtexFor(ctx: ExportContext): Promise<{ bib: string; keys: Map<string, string> }> {
  const keys = new Map<string, string>();
  const entries: string[] = [];
  const used = new Set<string>();
  const uris = new Set<string>();
  const occurrences = citationOccurrences(ctx.blocks, ctx.notes);
  for (const { payload } of occurrences) for (const entry of parseCitation(payload)?.citationItems ?? []) if (entry.uris?.[0]) uris.add(entry.uris[0]);
  const unique = (key: string) => { let candidate = key || 'ref', n = 1; while (used.has(candidate)) candidate = `${key}${String.fromCharCode(96 + ++n)}`; used.add(candidate); return candidate; };
  for (const uri of uris) {
    const item = itemFromUris([uri]);
    let entry = '';
    if (item) {
      const translation = new (Z().Translate.Export)();
      translation.setItems([item]);
      translation.setTranslator(BIBTEX_TRANSLATOR);
      await translation.translate();
      entry = String(translation.string ?? '').trim();
    }
    if (!entry) entry = bibtexFromCsl(ctx.citationItems.find(stored => stored.uris.includes(uri))?.itemData);
    if (!entry) continue;
    const original = /^@\w+\{([^,]*),/.exec(entry)?.[1] ?? '';
    const key = unique(original.replace(/[^\w:.-]/g, ''));
    keys.set(uri, key);
    entries.push(entry.replace(/^(@\w+\{)[^,]*,/, `$1${key},`));
  }
  return { bib: entries.join('\n\n') + '\n', keys };
}
function bibtexFromCsl(data: any): string {
  if (!data) return '';
  const author = (data.author ?? []).map((name: any) => name.literal ?? [name.family, name.given].filter(Boolean).join(', ')).join(' and ');
  const year = data.issued?.['date-parts']?.[0]?.[0] ?? '';
  const fields: Array<[string, string]> = [['title', data.title], ['author', author], ['year', String(year)], ['journal', data['container-title']], ['publisher', data.publisher], ['doi', data.DOI], ['url', data.URL]].filter(([, value]) => value) as Array<[string, string]>;
  const key = `${(data.author?.[0]?.family ?? 'ref').replace(/[^\w]/g, '')}${year}`;
  return `@misc{${key},\n${fields.map(([name, value]) => `  ${name} = {${value}}`).join(',\n')}\n}`;
}

export function latexEscape(text: string): string {
  return text.replace(/[\\{}$&#^_%~]/g, char => ({ '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '#': '\\#', '^': '\\textasciicircum{}', _: '\\_', '%': '\\%', '~': '\\textasciitilde{}' }[char]!))
    .replace(/[“”]/g, '"').replace(/\u00a0/g, '~');
}

interface TexContext { prepared: Prepared; keys: Map<string, string>; images: Map<string, string>; inNote: boolean }

export async function renderLatex(prepared: Prepared, baseName: string): Promise<{ tex: string; bib: string; figures: Array<{ name: string; data: ImageData }> }> {
  const { ctx } = prepared;
  const { bib, keys } = await bibtexFor(ctx);
  const figures: Array<{ name: string; data: ImageData }> = [];
  const images = new Map<string, string>();
  const want = async (url: string) => {
    if (images.has(url)) return;
    const data = await imageData(url, ctx.libraryID);
    if (!data || !['png', 'jpg', 'pdf'].includes(data.ext)) { images.set(url, ''); return; }
    const name = `${baseName}-figures/figure-${figures.length + 1}.${data.ext}`;
    figures.push({ name, data }); images.set(url, name);
  };
  const walk = async (blocks: NativeBlock[]) => {
    for (const block of blocks) {
      if (block.type === 'image') await want(String(block.props.url ?? ''));
      if (Array.isArray(block.content)) for (const entry of block.content as NativeInline[]) if (entry.type === 'zoteroImage') await want(inlineImageUrl(parseAttrs(entry.props?.attrs), ctx.libraryID));
      await walk(block.children ?? []);
    }
  };
  await walk(ctx.blocks);
  for (const note of Object.values(ctx.notes)) await walk(note.blocks);
  const c: TexContext = { prepared, keys, images, inNote: false };
  const body = texBlocks(ctx.blocks, c);
  const babel = activeLang() === 'es' ? 'spanish' : 'english';
  const style = prepared.citationsAsNotes ? 'verbose-note' : 'authoryear';
  const tex = `% Exported from Nodus for Zotero. Citations use biblatex with the BibTeX file
% Zotero produced; the CSL style chosen in Zotero (${latexEscape(prepared.styleId).replace(/\n/g, ' ')}) has no exact
% biblatex equivalent, so adjust "style=" below to the one your venue requires.
\\documentclass[11pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage[${babel}]{babel}
\\usepackage{csquotes}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage[table]{xcolor}
\\usepackage{soul}
\\usepackage{ulem}
\\normalem
\\usepackage{enumitem}
\\usepackage{endnotes}
\\usepackage[style=${style},backend=biber]{biblatex}
\\addbibresource{${baseName}.bib}
\\usepackage{hyperref}
\\title{${latexEscape(ctx.title || tr('card.untitled'))}}
\\date{}
\\begin{document}
\\maketitle

${body}
${Object.values(ctx.notes).some(note => note.placement === 'endnote') ? '\n\\theendnotes\n' : ''}${prepared.ctx.academic.bibliography !== false && keys.size ? `\n\\printbibliography[title={${latexEscape(prepared.bibliographyTitle)}}]\n` : ''}
\\end{document}
`;
  return { tex, bib, figures };
}

function texBlocks(blocks: NativeBlock[], c: TexContext): string {
  const out: string[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const env = block.type === 'bulletListItem' ? 'itemize' : block.type === 'numberedListItem' ? 'enumerate' : block.type === 'checkListItem' ? 'itemize' : '';
    if (env) {
      const items: string[] = [];
      while (i < blocks.length && blocks[i].type === block.type) {
        const item = blocks[i];
        const mark = item.type === 'checkListItem' ? (item.props.checked ? '[$\\boxtimes$]' : '[$\\square$]') : '';
        items.push(`  \\item${mark} ${texInline(item.content, c)}${item.children?.length ? '\n' + texBlocks(item.children, c) : ''}`);
        i++;
      }
      i--;
      out.push(`\\begin{${env}}\n${items.join('\n')}\n\\end{${env}}`);
      continue;
    }
    out.push(texBlock(block, c));
  }
  return out.join('\n\n');
}
const SECTIONS = ['section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph', 'subparagraph'];
function texBlock(block: NativeBlock, c: TexContext): string {
  const children = block.children?.length ? '\n\n' + texBlocks(block.children, c) : '';
  const label = c.prepared.targets.has(block.id) ? `\\label{${block.id}}` : '';
  switch (block.type) {
    case 'heading': return `\\${SECTIONS[Math.min(5, Math.max(0, (Number(block.props.level) || 1) - 1))]}{${texInline(block.content, c)}}${label}${children}`;
    case 'quote': return `\\begin{quote}\n${texInline(block.content, c)}${children}\n\\end{quote}`;
    case CALLOUT_BLOCK: return `\\begin{quote}\n\\textbf{${latexEscape(tr(`callout.${String(block.props.variant || 'info')}` as Parameters<typeof tr>[0]))}:} ${texInline(block.content, c)}${children}\n\\end{quote}`;
    case 'codeBlock': return `\\begin{verbatim}\n${plainInline(block.content).replace(/\\end\{verbatim\}/g, '\\end {verbatim}')}\n\\end{verbatim}`;
    case MATH_BLOCK: return `\\[\n${String(block.props.formula ?? '')}\n\\]${children}`;
    case 'divider': return '\\noindent\\rule{\\linewidth}{0.4pt}';
    case 'image': {
      const file = c.images.get(String(block.props.url ?? ''));
      if (!file) return `% ${tr('exp.imageMissing')}`;
      return `\\begin{figure}[htbp]\n\\centering\n\\includegraphics[width=0.9\\linewidth]{${file}}\n${block.props.caption ? `\\caption{${latexEscape(String(block.props.caption))}}\n` : ''}${label}\n\\end{figure}${children}`;
    }
    case 'table': {
      const rows = tableRows(block);
      const width = Math.max(1, ...rows.map(row => row.reduce((sum, cell) => sum + cell.colspan, 0)));
      const lines = rows.map(row => row.map(cell => { const text = texInline(cell.content, c); return cell.colspan > 1 ? `\\multicolumn{${cell.colspan}}{|l|}{${text}}` : text; }).join(' & ') + ' \\\\ \\hline');
      return `\\begin{table}[htbp]\n\\centering\n\\begin{tabular}{|${'l|'.repeat(width)}}\n\\hline\n${lines.join('\n')}\n\\end{tabular}\n${label}\n\\end{table}${children}`;
    }
    case RAW_BLOCK: return latexEscape(htmlToText(safeHtml(String(block.props.html ?? ''))).trim());
    default: {
      const align = block.props.textAlignment;
      const text = texInline(block.content, c) + children;
      if (align === 'center') return `\\begin{center}\n${text}\n\\end{center}`;
      if (align === 'right') return `\\begin{flushright}\n${text}\n\\end{flushright}`;
      return text;
    }
  }
}
function texColor(value: unknown): string { return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.slice(1).toUpperCase() : ''; }
function texInline(content: unknown, c: TexContext): string {
  if (typeof content === 'string') return latexEscape(content);
  if (!Array.isArray(content)) return '';
  return (content as NativeInline[]).map(entry => {
    switch (entry.type) {
      case 'text': {
        let text = latexEscape(entry.text ?? '').replace(/\n/g, '\\\\\n');
        const styles = (entry.styles ?? {}) as Record<string, unknown>;
        if (styles.code) text = `\\texttt{${text}}`;
        if (styles.bold) text = `\\textbf{${text}}`;
        if (styles.italic) text = `\\emph{${text}}`;
        if (styles.underline) text = `\\uline{${text}}`;
        if (styles.strike) text = `\\sout{${text}}`;
        if (styles.subscript) text = `\\textsubscript{${text}}`;
        if (styles.superscript) text = `\\textsuperscript{${text}}`;
        if (texColor(styles.textColor)) text = `\\textcolor[HTML]{${texColor(styles.textColor)}}{${text}}`;
        if (texColor(styles.backgroundColor)) text = `\\colorbox[HTML]{${texColor(styles.backgroundColor)}}{${text}}`;
        return text;
      }
      case 'link': {
        const href = String(entry.href ?? '');
        return /^(https?:|mailto:)/i.test(href) ? `\\href{${href.replace(/[\\{}%#]/g, '\\$&')}}{${texInline(entry.content, c)}}` : texInline(entry.content, c);
      }
      case 'nodusCitation': {
        const citation = parseCitation(String(entry.props?.payload ?? ''));
        const parts = (citation?.citationItems ?? []).map(item => {
          const key = c.keys.get(item.uris?.[0] ?? '');
          if (!key) return null;
          const locator = item.locator ? `${item.label && item.label !== 'page' ? `${item.label} ` : ''}${item.locator}` : '';
          const pre = item.prefix ? `[${latexEscape(item.prefix)}]` : locator ? '[]' : '';
          return { key, pre, post: locator || item.suffix ? `[${latexEscape([locator, item.suffix].filter(Boolean).join(' '))}]` : '', suppress: Boolean(item['suppress-author']) };
        }).filter(Boolean) as Array<{ key: string; pre: string; post: string; suppress: boolean }>;
        if (!parts.length) return latexEscape(htmlToText(c.prepared.cite(String(entry.props?.payload ?? ''))));
        const command = c.inNote ? 'cite' : 'autocite';
        if (parts.length === 1) { const [part] = parts; return `\\${command}${part.suppress ? '*' : ''}${part.pre}${part.post}{${part.key}}`; }
        return `\\${command}s${parts.map(part => `${part.pre || (part.post ? '[]' : '')}${part.post}{${part.key}}`).join('')}`;
      }
      case 'zoteroAnnotation': return `\\enquote{${latexEscape(annotationTextOf(entry).replace(/^[«“"]|[»”"]$/g, ''))}}`;
      case 'zoteroImage': { const file = c.images.get(inlineImageUrl(parseAttrs(entry.props?.attrs), c.prepared.ctx.libraryID)); return file ? `\\includegraphics[width=0.9\\linewidth]{${file}}` : ''; }
      case 'nodusFormula': return `$${String(entry.props?.formula ?? '')}$`;
      case 'nodusFootnote': {
        const note = c.prepared.ctx.notes[String(entry.props?.noteId ?? '')];
        if (!note) return '';
        const text = texBlocks(note.blocks, { ...c, inNote: true }).replace(/\n\n+/g, '\\par ');
        return note.placement === 'endnote' ? `\\endnote{${text}}` : `\\footnote{${text}}`;
      }
      case 'nodusCrossReference': {
        const target = c.prepared.targets.get(String(entry.props?.targetId ?? ''));
        if (!target) return latexEscape(String(entry.props?.label ?? ''));
        return target.kind === 'heading' ? `\\hyperref[${target.blockId}]{${latexEscape(target.text || target.label)}}` : `${latexEscape(target.label.split(/\s/)[0])}~\\ref{${target.blockId}}`;
      }
      default: return latexEscape(plainInline((entry as { content?: unknown }).content));
    }
  }).join('');
}

// ---------------------------------------------------------------- JSON backup

export function renderJson(ctx: ExportContext, docId: string): string {
  return JSON.stringify({ format: 'nodus-notepad-export', version: 1, exported: new Date().toISOString(), source: isNoteDoc(docId) ? 'zotero-note' : 'nodus-notepad-document', title: ctx.title, blocks: ctx.blocks, notes: ctx.notes, citationItems: ctx.citationItems, academic: ctx.academic }, null, 2);
}

// ---------------------------------------------------------------- the whole export, with a file picker

/** Ask where to save and write the export. Returns the written path, or null when cancelled. */
export async function exportDocument(docId: string, format: ExportFormat, given?: ExportContext): Promise<string | null> {
  const ctx = given ?? await contextFor(docId);
  const spec = EXPORT_FORMATS.find(entry => entry.id === format)!;
  const base = safeFileName(ctx.title || tr('card.untitled'));
  const path = await pickFile('save', tr('exp.title'), { defaultName: `${base}.${spec.ext}`, filters: [spec.filter] });
  if (!path) return null;
  const finalPath = /\.[a-z0-9]+$/i.test(path) ? path : `${path}.${spec.ext}`;
  await writeExport(docId, format, ctx, finalPath);
  return finalPath;
}

export async function writeExport(docId: string, format: ExportFormat, ctx: ExportContext, path: string): Promise<void> {
  const io = g.IOUtils, paths = g.PathUtils;
  const prepared = prepare(ctx);
  switch (format) {
    case 'json': await io.writeUTF8(path, renderJson(ctx, docId)); return;
    case 'markdown': {
      const md = renderMarkdown(prepared);
      await io.writeUTF8(path, md);
      await writeFigures(ctx, md, paths.parent(path));
      return;
    }
    case 'html': await io.writeUTF8(path, await renderHtml(prepared, { standalone: true })); return;
    case 'pdf': await service().printPdf(await renderHtml(prepared, { standalone: true }), path); return;
    case 'latex': {
      const base = paths.filename(path).replace(/\.tex$/i, '');
      const dir = paths.parent(path);
      const { tex, bib, figures } = await renderLatex(prepared, base);
      await io.writeUTF8(path, tex);
      await io.writeUTF8(paths.join(dir, `${base}.bib`), bib);
      for (const figure of figures) {
        const target = paths.join(dir, ...figure.name.split('/'));
        await io.makeDirectory(paths.parent(target), { createAncestors: true, ignoreExisting: true });
        await io.write(target, figure.data.bytes);
      }
      return;
    }
    case 'docx': {
      const { renderDocx } = await import('./docx');
      await io.write(path, await renderDocx(prepared));
      return;
    }
  }
}

/** Images referenced by a Markdown export go to a figures folder beside it. */
async function writeFigures(ctx: ExportContext, md: string, dir: string) {
  const io = g.IOUtils, paths = g.PathUtils;
  const wanted = new Set<string>();
  const collect = (blocks: NativeBlock[]) => blocks.forEach(block => {
    if (block.type === 'image') wanted.add(String(block.props.url ?? ''));
    if (Array.isArray(block.content)) for (const entry of block.content as NativeInline[]) if (entry.type === 'zoteroImage') wanted.add(inlineImageUrl(parseAttrs(entry.props?.attrs), ctx.libraryID));
    collect(block.children ?? []);
  });
  collect(ctx.blocks);
  Object.values(ctx.notes).forEach(note => collect(note.blocks));
  for (const url of wanted) {
    const name = imageFileName(url);
    if (!name.startsWith('figures/') || !md.includes(name)) continue;
    const data = await imageData(url, ctx.libraryID);
    if (!data) continue;
    const file = paths.join(dir, 'figures', name.slice(8));
    await io.makeDirectory(paths.parent(file), { createAncestors: true, ignoreExisting: true });
    await io.write(file, data.bytes);
  }
}

export type { CitationItemData };
