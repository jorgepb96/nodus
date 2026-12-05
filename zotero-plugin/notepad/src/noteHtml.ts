// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Zotero note HTML ⇄ BlockNote JSON for Notepad in Nodus for Zotero.
//
// The note stays the only source of truth: Notepad converts it when it opens and writes
// it back as HTML that Zotero's own note editor (schema 10) reads unchanged. The mapping
// follows that schema node by node. Whatever BlockNote cannot express without loss — a
// table with several paragraphs in a cell, a code block with formatting, an unknown
// element — is kept verbatim in a raw block instead of being simplified, and Zotero's
// citation, annotation and image attributes are copied byte for byte.
import type { NativeBlock, NativeInline } from '@shared/blockNoteDocument';

export type BlockExtras = { indent?: number; dir?: string; htmlId?: string; listDir?: string };
export interface NoteFootnote { blocks: NativeBlock[]; placement: 'footnote' | 'endnote' }
export interface NoteMeta {
  /** data-schema-version of the wrapper; null when the note had none (old or empty notes). */
  schemaVersion: number | null;
  /** data-citation-items: CSL item data Zotero caches for citations, kept as found. */
  citationItems: Array<{ uris: string[]; itemData?: unknown }>;
  /** Attributes Zotero keeps that BlockNote blocks have no property for, by block ID. */
  extras: Record<string, BlockExtras>;
}
export interface ParsedNote { blocks: NativeBlock[]; meta: NoteMeta; notes: Record<string, NoteFootnote> }

/** Blocks Notepad adds to BlockNote's defaults for notes. */
export const RAW_BLOCK = 'zoteroRaw';
export const MATH_BLOCK = 'mathBlock';
export const CALLOUT_BLOCK = 'callout';
/** Inline atoms that carry Zotero data verbatim. */
export const CITATION_INLINE = 'nodusCitation';
export const ANNOTATION_INLINE = 'zoteroAnnotation';
export const IMAGE_INLINE = 'zoteroImage';
export const FORMULA_INLINE = 'nodusFormula';
export const FOOTNOTE_INLINE = 'nodusFootnote';
export const XREF_INLINE = 'nodusCrossReference';

/** Task items have no node in Zotero's schema: a ballot box keeps them readable there. */
export const CHECK_OPEN = '☐ ';
export const CHECK_DONE = '☑ ';
/** Callouts are a blockquote whose first paragraph starts with one of these marks. */
export const CALLOUT_MARKS: Record<string, string> = { info: 'ℹ️ ', tip: '💡 ', warning: '⚠️ ', important: '❗ ', success: '✅ ' };
/** The notes section: a heading with this ID, then an ordered list with back links. */
export const NOTES_HEADING_ID = 'nodus-notes';
const FOOTNOTE_HREF = /^#nodus-(fn|en)-([A-Za-z0-9_-]+)$/;
const BACKLINK_HREF = /^#nodus-(?:fn|en)ref-([A-Za-z0-9_-]+)$/;
const XREF_HREF = /^#nodus-xref-([A-Za-z0-9_-]+)$/;
const HEADING_ID = /^nodus-h-([A-Za-z0-9_-]+)$/;
/** The schema of the Zotero this format was mapped from. Never write a newer one:
 *  Zotero opens a note with a newer schema read-only. */
export const ZOTERO_SCHEMA_VERSION = 10;

type Styles = Record<string, string | boolean>;
let counter = 0;
const defaultId = () => {
  const random = globalThis.crypto?.randomUUID?.();
  return random ?? `b${Date.now().toString(36)}${(counter++).toString(36)}`;
};

export interface ParseOptions { parseHTML(html: string): Document; newId?: () => string }

// ───────────────────────────────────────────── HTML → blocks

export function noteHtmlToBlocks(html: string, options: ParseOptions): ParsedNote {
  const newId = options.newId ?? defaultId;
  const doc = options.parseHTML(`<!DOCTYPE html><html><body>${html || ''}</body></html>`);
  const meta: NoteMeta = { schemaVersion: null, citationItems: [], extras: {} };
  let container: Element = doc.body;
  // Zotero wraps the note in one <div data-schema-version>; older notes have no wrapper.
  const first = [...doc.body.children];
  if (first.length === 1 && first[0].localName === 'div' && (first[0].hasAttribute('data-schema-version') || first[0].hasAttribute('data-citation-items'))) {
    container = first[0];
    const version = Number.parseInt(container.getAttribute('data-schema-version') ?? '', 10);
    meta.schemaVersion = Number.isInteger(version) ? version : null;
    try {
      const items = JSON.parse(decodeURIComponent(container.getAttribute('data-citation-items') ?? '[]'));
      if (Array.isArray(items)) meta.citationItems = items;
    } catch { /* Zotero ignores an unreadable cache the same way. */ }
  }
  const notes: Record<string, NoteFootnote> = {};
  const usedIds = new Set<string>();
  const blockId = (preferred?: string) => {
    if (preferred && !usedIds.has(preferred)) { usedIds.add(preferred); return preferred; }
    let id = newId(); while (usedIds.has(id)) id = newId();
    usedIds.add(id); return id;
  };
  const extras = (id: string, element: Element) => {
    const value: BlockExtras = {};
    const indent = indentOf(element); if (indent) value.indent = indent;
    const dir = element.getAttribute('dir'); if (dir === 'ltr' || dir === 'rtl') value.dir = dir;
    if (Object.keys(value).length) meta.extras[id] = { ...meta.extras[id], ...value };
  };

  const parseBlocks = (parent: Element): NativeBlock[] => {
    const out: NativeBlock[] = [];
    let loose: ChildNode[] = [];
    const flushLoose = () => {
      // Text or inline elements directly inside a container become a paragraph,
      // the way Zotero's parser wraps them.
      if (loose.some(node => node.nodeType === 1 || (node.textContent ?? '').trim())) {
        const holder = doc.createElement('p');
        for (const node of loose) holder.appendChild(node.cloneNode(true));
        out.push(paragraph(holder));
      }
      loose = [];
    };
    const children = [...parent.childNodes];
    for (let index = 0; index < children.length; index++) {
      const node = children[index];
      if (node.nodeType !== 1) { if (node.nodeType === 3) loose.push(node); continue; }
      const element = node as Element;
      const name = element.localName;
      if (!BLOCK_TAGS.has(name)) { loose.push(node); continue; }
      flushLoose();
      // The notes section: <h2 id="nodus-notes"> followed by the ordered list.
      if (/^h[1-6]$/.test(name) && element.getAttribute('id') === NOTES_HEADING_ID) {
        let next = index + 1;
        while (next < children.length && children[next].nodeType === 3 && !(children[next].textContent ?? '').trim()) next++;
        const list = children[next] as Element | undefined;
        const parsed = list && list.nodeType === 1 && list.localName === 'ol' ? footnotesFrom(list) : null;
        if (parsed) { Object.assign(notes, parsed); index = next; continue; }
      }
      out.push(...blockFor(element));
    }
    flushLoose();
    return out;
  };

  const footnotesFrom = (list: Element): Record<string, NoteFootnote> | null => {
    const result: Record<string, NoteFootnote> = {};
    for (const li of [...list.children]) {
      if (li.localName !== 'li') return null;
      const firstBlock = li.firstElementChild;
      const back = firstBlock?.localName === 'p' ? firstBlock.querySelector(':scope > a[href]') : null;
      const match = back ? BACKLINK_HREF.exec(back.getAttribute('href') ?? '') : null;
      if (!back || !match || firstBlock!.firstElementChild !== back) return null;
      const placement = /^#nodus-enref-/.test(back.getAttribute('href') ?? '') ? 'endnote' : 'footnote';
      const copy = li.cloneNode(true) as Element;
      const copyBack = copy.firstElementChild!.querySelector(':scope > a[href]')!;
      // The back link and the space after it are layout, not content.
      const after = copyBack.nextSibling;
      if (after && after.nodeType === 3) after.textContent = (after.textContent ?? '').replace(/^\s+/, '');
      copyBack.remove();
      result[match[1]] = { blocks: parseBlocks(copy), placement };
    }
    return Object.keys(result).length ? result : null;
  };

  const paragraph = (element: Element): NativeBlock => {
    const id = blockId();
    extras(id, element);
    return { id, type: 'paragraph', props: alignment(element), content: inlineOf(element), children: [] };
  };

  const raw = (element: Element): NativeBlock => ({ id: blockId(), type: RAW_BLOCK, props: { html: element.outerHTML }, children: [] });

  const blockFor = (element: Element): NativeBlock[] => {
    const name = element.localName;
    if (name === 'p') return [paragraph(element)];
    if (/^h[1-6]$/.test(name)) {
      const htmlId = element.getAttribute('id') ?? '';
      const stable = HEADING_ID.exec(htmlId);
      const id = blockId(stable ? stable[1] : undefined);
      extras(id, element);
      if (htmlId && !stable) meta.extras[id] = { ...meta.extras[id], htmlId };
      return [{ id, type: 'heading', props: { level: Number(name[1]), ...alignment(element) }, content: inlineOf(element), children: [] }];
    }
    if (name === 'pre') {
      if (element.classList.contains('math')) {
        let formula = (element.textContent ?? '').trim();
        if (formula.startsWith('$$') && formula.endsWith('$$') && formula.length >= 4) formula = formula.slice(2, -2);
        return [{ id: blockId(), type: MATH_BLOCK, props: { formula }, children: [] }];
      }
      // BlockNote's code block is plain text: a formatted one stays as Zotero wrote it.
      if (element.children.length) return [raw(element)];
      const id = blockId(); extras(id, element);
      return [{ id, type: 'codeBlock', props: { language: 'text' }, content: [{ type: 'text', text: element.textContent ?? '', styles: {} }], children: [] }];
    }
    if (name === 'hr') return [{ id: blockId(), type: 'divider', props: {}, children: [] }];
    if (name === 'blockquote') return [quote(element)];
    if (name === 'ul' || name === 'ol') return list(element);
    if (name === 'table') return [tableOrNull(element) ?? raw(element)];
    if (name === 'img') {
      const holder = element.ownerDocument.createElement('p'); holder.appendChild(element.cloneNode(true));
      return [paragraph(holder)];
    }
    return [raw(element)];
  };

  const quote = (element: Element): NativeBlock => {
    const kids = [...element.children];
    const lead = kids[0]?.localName === 'p' ? kids[0] : null;
    const id = blockId();
    let content: NativeInline[] = lead ? inlineOf(lead) : [];
    let type = 'quote'; const props: Record<string, unknown> = {};
    const firstText = content[0]?.type === 'text' ? String(content[0].text ?? '') : '';
    const variant = Object.entries(CALLOUT_MARKS).find(([, mark]) => firstText.startsWith(mark));
    if (variant) {
      type = CALLOUT_BLOCK; props.variant = variant[0];
      const rest = firstText.slice(variant[1].length);
      content = rest ? [{ ...content[0], text: rest }, ...content.slice(1)] : content.slice(1);
    }
    const holder = element.ownerDocument.createElement('div');
    for (const node of [...element.childNodes]) if (node !== lead) holder.appendChild(node.cloneNode(true));
    const children = parseBlocks(holder);
    if (!lead) props.noLead = true;
    return { id, type, props, content, children };
  };

  const list = (element: Element): NativeBlock[] => {
    const ordered = element.localName === 'ol';
    const out: NativeBlock[] = [];
    const start = Number(element.getAttribute('start'));
    const dir = element.getAttribute('dir');
    for (const li of [...element.children]) {
      if (li.localName !== 'li') { out.push(...blockFor(li)); continue; }
      const kids = [...li.children];
      const lead = kids[0]?.localName === 'p' ? kids[0] : null;
      const id = blockId();
      let content = lead ? inlineOf(lead) : inlineOf(li, true);
      let type = ordered ? 'numberedListItem' : 'bulletListItem';
      const props: Record<string, unknown> = lead ? alignment(lead) : {};
      if (lead) extras(id, lead);
      if (dir === 'ltr' || dir === 'rtl') meta.extras[id] = { ...meta.extras[id], listDir: dir };
      const leadText = content[0]?.type === 'text' ? String(content[0].text ?? '') : '';
      if (!ordered && (leadText.startsWith(CHECK_OPEN) || leadText.startsWith(CHECK_DONE))) {
        type = 'checkListItem'; props.checked = leadText.startsWith(CHECK_DONE);
        const rest = leadText.slice(2);
        content = rest ? [{ ...content[0], text: rest }, ...content.slice(1)] : content.slice(1);
      }
      if (ordered && !out.some(block => block.type === 'numberedListItem') && Number.isInteger(start) && start !== 1 && element.hasAttribute('start')) props.start = start;
      const holder = element.ownerDocument.createElement('div');
      if (lead) for (const node of [...li.childNodes]) { if (node !== lead) holder.appendChild(node.cloneNode(true)); }
      else for (const child of kids) if (BLOCK_TAGS.has(child.localName)) holder.appendChild(child.cloneNode(true));
      out.push({ id, type, props, content, children: parseBlocks(holder) });
    }
    return out;
  };

  const table = (element: Element): NativeBlock | null => {
    const rows = [...element.querySelectorAll(':scope > tbody > tr, :scope > thead > tr, :scope > tr')];
    if (!rows.length || element.querySelector('table table')) return null;
    let headerRows = 0, inBody = false;
    const parsedRows: Array<{ cells: unknown[] }> = [];
    const widths: Array<number | undefined> = [];
    for (const row of rows) {
      const cells = [...row.children];
      if (!cells.length || cells.some(cell => cell.localName !== 'td' && cell.localName !== 'th')) return null;
      const header = cells.every(cell => cell.localName === 'th');
      if (cells.some(cell => cell.localName === 'th') && !header) return null;
      if (header) { if (inBody) return null; headerRows++; } else inBody = true;
      const out: unknown[] = [];
      let column = 0;
      for (const cell of cells) {
        const blocks = [...cell.children];
        // One paragraph per cell (or a bare text cell) is what BlockNote can edit.
        if (blocks.length > 1 || (blocks[0] && blocks[0].localName !== 'p')) return null;
        const holder = blocks[0] ?? cell;
        const colspan = Number(cell.getAttribute('colspan') || 1), rowspan = Number(cell.getAttribute('rowspan') || 1);
        const props: Record<string, unknown> = {};
        if (colspan > 1) props.colspan = colspan;
        if (rowspan > 1) props.rowspan = rowspan;
        const background = (cell as HTMLElement).style?.backgroundColor;
        if (background) props.backgroundColor = normalizeColor(background);
        if (blocks[0] && (indentOf(blocks[0]) || blocks[0].getAttribute('dir') || (blocks[0] as HTMLElement).style?.textAlign)) {
          const align = (blocks[0] as HTMLElement).style?.textAlign;
          if (indentOf(blocks[0]) || blocks[0].getAttribute('dir') || !['left', 'center', 'right', 'justify'].includes(align)) return null;
          props.textAlignment = align;
        }
        const colwidth = cell.getAttribute('data-colwidth');
        if (colwidth) {
          const parts = colwidth.split(',').map(Number);
          if (parts.length !== colspan || parts.some(n => !Number.isFinite(n))) return null;
          parts.forEach((width, offset) => {
            const at = column + offset;
            if (widths[at] !== undefined && widths[at] !== width) throw new TableWidthConflict();
            widths[at] = width;
          });
        }
        out.push({ type: 'tableCell', props, content: inlineOf(holder) });
        column += colspan;
      }
      parsedRows.push({ cells: out });
    }
    const content: Record<string, unknown> = { type: 'tableContent', rows: parsedRows };
    if (headerRows) content.headerRows = headerRows;
    if (widths.some(width => width !== undefined)) content.columnWidths = Array.from({ length: widths.length }, (_, index) => widths[index]);
    return { id: blockId(), type: 'table', props: {}, content, children: [] };
  };
  // Two cells that disagree on a column's width cannot share BlockNote's column widths.
  const tableOrNull = (element: Element) => { try { return table(element); } catch (error) { if (error instanceof TableWidthConflict) return null; throw error; } };

  // inline content ──────────────────────────────
  const inlineOf = (element: Element, stopAtBlocks = false): NativeInline[] => {
    const push = (out: NativeInline[], item: NativeInline) => {
      const last = out[out.length - 1];
      if (item.type === 'text' && last?.type === 'text' && sameStyles(last.styles ?? {}, item.styles ?? {})) last.text = String(last.text ?? '') + String(item.text ?? '');
      else out.push(item);
    };
    const walk = (out: NativeInline[], node: ChildNode, styles: Styles) => {
      if (node.nodeType === 3) {
        const text = (node.textContent ?? '').replace(/[ \t\r\n]+/g, ' ');
        if (text) push(out, { type: 'text', text, styles: { ...styles } });
        return;
      }
      if (node.nodeType !== 1) return;
      const element = node as HTMLElement;
      const name = element.localName;
      if (stopAtBlocks && BLOCK_TAGS.has(name)) return;
      if (name === 'br') { push(out, { type: 'text', text: '\n', styles: { ...styles } }); return; }
      if (name === 'img') { push(out, { type: IMAGE_INLINE, props: { attrs: JSON.stringify(sortObject(attributesOf(element))) } }); return; }
      if (name === 'span' && element.classList.contains('citation')) {
        push(out, { type: CITATION_INLINE, props: { payload: decodeAttribute(element.getAttribute('data-citation')), label: (element.textContent ?? '').trim(), html: element.innerHTML, zotero: 'true' } });
        return;
      }
      if (name === 'span' && (element.classList.contains('highlight') || element.classList.contains('underline')) && element.hasAttribute('data-annotation')) {
        push(out, { type: ANNOTATION_INLINE, props: { kind: element.classList.contains('highlight') ? 'highlight' : 'underline', annotation: element.getAttribute('data-annotation') ?? '', html: element.innerHTML, text: element.textContent ?? '', styles: JSON.stringify(sortObject(styles)) } });
        return;
      }
      if (name === 'span' && element.classList.contains('math')) {
        let formula = (element.textContent ?? '').trim();
        if (formula.startsWith('$') && formula.endsWith('$') && formula.length >= 2) formula = formula.slice(1, -1);
        push(out, { type: FORMULA_INLINE, props: { formula } }); return;
      }
      if (name === 'sup') {
        const link = element.children.length === 1 && element.firstElementChild?.localName === 'a' ? element.firstElementChild : null;
        const only = link && (element.textContent ?? '').trim() === (link.textContent ?? '').trim();
        const match = only ? FOOTNOTE_HREF.exec(link!.getAttribute('href') ?? '') : null;
        if (match) { push(out, { type: FOOTNOTE_INLINE, props: { noteId: match[2], label: element.textContent ?? '' } }); return; }
      }
      if (name === 'a' && element.hasAttribute('href')) {
        const href = element.getAttribute('href') ?? '';
        const xref = XREF_HREF.exec(href);
        if (xref) { push(out, { type: XREF_INLINE, props: { targetId: xref[1], label: element.textContent ?? '', documentId: '', documentKind: 'note' } }); return; }
        const content: NativeInline[] = [];
        for (const child of [...element.childNodes]) walk(content, child, styles);
        out.push({ type: 'link', href, content: content.filter(item => item.type === 'text') });
        // An atom inside a link (rare) cannot live in BlockNote's link: keep it after it.
        for (const item of content) if (item.type !== 'text') out.push(item);
        return;
      }
      const next = { ...styles, ...stylesOf(element) };
      for (const child of [...element.childNodes]) walk(out, child, next);
    };
    const out: NativeInline[] = [];
    for (const child of [...element.childNodes]) walk(out, child, {});
    // Zotero's parser drops whitespace at the edges of a block.
    const head = out[0]; if (head?.type === 'text') { head.text = String(head.text).replace(/^ +/, ''); if (!head.text) out.shift(); }
    const tail = out[out.length - 1]; if (tail?.type === 'text') { tail.text = String(tail.text).replace(/ +$/, ''); if (!tail.text) out.pop(); }
    return out;
  };

  return { blocks: parseBlocks(container), meta, notes };
}

class TableWidthConflict extends Error {}

const BLOCK_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'blockquote', 'hr', 'ul', 'ol', 'li', 'table', 'div', 'dl', 'dd', 'dt', 'figure', 'section', 'article', 'header', 'footer', 'aside', 'details', 'nav', 'address', 'form', 'fieldset', 'iframe', 'video', 'audio', 'object', 'embed', 'canvas', 'svg', 'math']);

function indentOf(element: Element): number {
  const padding = (element as HTMLElement).style?.paddingLeft || (element as HTMLElement).style?.paddingRight;
  const pixels = Number.parseInt(padding ?? '', 10);
  if (Number.isInteger(pixels) && `${pixels}px` === padding && pixels > 0 && pixels % 40 === 0) return pixels / 40;
  const value = Number.parseInt(element.getAttribute('data-indent') ?? '', 10);
  return Number.isInteger(value) && value >= 1 ? value : 0;
}
function alignment(element: Element): Record<string, unknown> {
  const align = ((element as HTMLElement).style?.textAlign ?? '').toLowerCase();
  return ['center', 'right', 'justify'].includes(align) ? { textAlignment: align } : {};
}
function decodeAttribute(value: string | null): string {
  if (!value) return '';
  try { return JSON.stringify(JSON.parse(decodeURIComponent(value))); } catch { return value; }
}
function attributesOf(element: Element): Record<string, string> {
  const out: Record<string, string> = {};
  for (const attribute of [...element.attributes]) out[attribute.name] = attribute.value;
  return out;
}
function sameStyles(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const ka = Object.keys(a).filter(key => a[key] !== false), kb = Object.keys(b).filter(key => b[key] !== false);
  return ka.length === kb.length && ka.every(key => a[key] === b[key]);
}
function stylesOf(element: HTMLElement): Styles {
  const name = element.localName;
  const styles: Styles = {};
  if (name === 'strong' || (name === 'b' && element.style?.fontWeight !== 'normal') || name === 'dt') styles.bold = true;
  if (['i', 'em', 'cite', 'dfn', 'q'].includes(name)) styles.italic = true;
  if (name === 'u') styles.underline = true;
  if (['s', 'strike', 'del'].includes(name)) styles.strike = true;
  if (name === 'sub') styles.subscript = true;
  if (name === 'sup') styles.superscript = true;
  if (['code', 'tt', 'kbd', 'samp', 'var'].includes(name)) styles.code = true;
  const style = element.style;
  if (style) {
    if (/^(bold(er)?|[5-9]\d{2,})$/.test(style.fontWeight ?? '')) styles.bold = true;
    if (style.fontStyle === 'italic') styles.italic = true;
    const decoration = `${style.textDecoration ?? ''} ${style.textDecorationLine ?? ''}`;
    if (/underline/.test(decoration)) styles.underline = true;
    if (/line-through/.test(decoration)) styles.strike = true;
    if (style.verticalAlign === 'sub') styles.subscript = true;
    if (style.verticalAlign === 'super') styles.superscript = true;
    if (style.color) styles.textColor = normalizeColor(style.color);
    if (style.backgroundColor) styles.backgroundColor = normalizeColor(style.backgroundColor);
    if (/monospace/i.test(style.fontFamily ?? '') || style.whiteSpace === 'pre') styles.code = true;
  }
  return styles;
}
/** Colours are stored as hex the way Zotero writes them; parsers return rgb(). */
export function normalizeColor(value: string): string {
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(value.trim());
  if (!rgb) return value.trim().toLowerCase();
  const hex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  const alpha = rgb[4] === undefined ? '' : hex(Math.round(Number(rgb[4]) * 255));
  return `#${hex(+rgb[1])}${hex(+rgb[2])}${hex(+rgb[3])}${alpha === 'ff' ? '' : alpha}`;
}

// ───────────────────────────────────────────── blocks → HTML

export interface SerializeOptions {
  /** Heading for the notes section, in the interface language. */
  notesHeading?: string;
  /** Text for an inserted citation whose HTML was never formatted (Zotero's preview). */
  formatCitation?(citation: unknown): string;
  /** Heading IDs to write (targets of cross references). */
  referencedHeadings?: Set<string>;
}

export function blocksToNoteHtml(blocks: NativeBlock[], meta: NoteMeta, notes: Record<string, NoteFootnote> = {}, options: SerializeOptions = {}): string {
  const referenced = options.referencedHeadings ?? collectCrossReferenceTargets(blocks, notes);
  const footnoteOrder: string[] = [];
  const inline = (content: unknown): string => {
    if (typeof content === 'string') return escapeText(content);
    if (!Array.isArray(content)) return '';
    return (content as NativeInline[]).map(item => inlineHtml(item)).join('');
  };
  const inlineHtml = (item: NativeInline): string => {
    const props = item.props ?? {};
    switch (item.type) {
      case 'text': return styled(escapeText(String(item.text ?? '')), item.styles ?? {});
      case 'link': return `<a href="${escapeAttribute(item.href ?? '')}">${inline(item.content)}</a>`;
      case CITATION_INLINE: {
        let citation: unknown = null;
        try { citation = JSON.parse(String(props.payload ?? '')); } catch { /* keep the stored HTML */ }
        const html = typeof props.html === 'string' && props.html ? props.html : citation && options.formatCitation ? options.formatCitation(citation) : escapeText(String(props.label ?? ''));
        return `<span class="citation" data-citation="${escapeAttribute(encodeURIComponent(JSON.stringify(citation ?? { citationItems: [], properties: {} })))}">${html}</span>`;
      }
      case ANNOTATION_INLINE: {
        const kind = props.kind === 'underline' ? 'underline' : 'highlight';
        let outer: Styles = {};
        try { outer = JSON.parse(String(props.styles || '{}')); } catch { /* none */ }
        return styled(`<span class="${kind}" data-annotation="${escapeAttribute(String(props.annotation ?? ''))}">${typeof props.html === 'string' ? props.html : escapeText(String(props.text ?? ''))}</span>`, outer);
      }
      case IMAGE_INLINE: {
        let attrs: Record<string, string> = {};
        try { attrs = JSON.parse(String(props.attrs ?? '{}')); } catch { /* none */ }
        const order = ['src', 'alt', 'title', 'width', 'height', 'data-attachment-key', 'data-annotation'];
        const names = [...order.filter(name => name in attrs), ...Object.keys(attrs).filter(name => !order.includes(name)).sort()];
        return `<img ${names.map(name => `${name}="${escapeAttribute(attrs[name])}"`).join(' ')}/>`;
      }
      case FORMULA_INLINE: return `<span class="math">$${escapeText(String(props.formula ?? ''))}$</span>`;
      case FOOTNOTE_INLINE: {
        const id = String(props.noteId ?? '');
        if (!footnoteOrder.includes(id)) footnoteOrder.push(id);
        const placement = notes[id]?.placement === 'endnote' ? 'en' : 'fn';
        return `<sup><a href="#nodus-${placement}-${escapeAttribute(id)}">${footnoteOrder.indexOf(id) + 1}</a></sup>`;
      }
      case XREF_INLINE: return `<a href="#nodus-xref-${escapeAttribute(String(props.targetId ?? ''))}">${escapeText(String(props.label ?? ''))}</a>`;
      default: return escapeText(String(item.text ?? props.label ?? ''));
    }
  };
  const blockAttrs = (block: NativeBlock, extra: Record<string, string> = {}) => {
    const style: string[] = [];
    const align = block.props.textAlignment;
    if (align && align !== 'left') style.push(`text-align: ${align}`);
    const more = meta.extras[block.id] ?? {};
    if (more.indent) style.push(`${more.dir === 'rtl' ? 'padding-right' : 'padding-left'}: ${40 * more.indent}px`);
    const attrs: Record<string, string> = { ...extra };
    if (style.length) attrs.style = style.join('; ') + ';';
    if (more.dir) attrs.dir = more.dir;
    if (more.indent) attrs['data-indent'] = String(more.indent);
    return Object.entries(attrs).map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`).join('');
  };
  /** Block colours have no place in Zotero's schema: they become the colour of the text. */
  const blockInline = (block: NativeBlock): string => {
    const color = block.props.textColor, background = block.props.backgroundColor;
    let html = inline(block.content);
    if (background && background !== 'default') html = `<span style="background-color: ${escapeAttribute(String(background))}">${html}</span>`;
    if (color && color !== 'default') html = `<span style="color: ${escapeAttribute(String(color))}">${html}</span>`;
    return html;
  };

  const render = (list: NativeBlock[]): string => {
    const out: string[] = [];
    for (let index = 0; index < list.length; index++) {
      const block = list[index];
      if (['bulletListItem', 'checkListItem', 'numberedListItem'].includes(block.type)) {
        const ordered = block.type === 'numberedListItem';
        const group: NativeBlock[] = [];
        while (index < list.length && (ordered ? list[index].type === 'numberedListItem' : ['bulletListItem', 'checkListItem'].includes(list[index].type))) group.push(list[index++]);
        index--;
        const start = ordered ? Number(group[0].props.start) : 1;
        const dir = meta.extras[group[0].id]?.listDir;
        const attrs = `${ordered && Number.isInteger(start) && start !== 1 ? ` start="${start}"` : ''}${dir ? ` dir="${dir}"` : ''}`;
        out.push(`<${ordered ? 'ol' : 'ul'}${attrs}>\n${group.map(item => {
          const mark = item.type === 'checkListItem' ? (item.props.checked ? CHECK_DONE : CHECK_OPEN) : '';
          const lead = item.content && (Array.isArray(item.content) ? item.content.length : true) || mark || !item.children?.length ? `<p${blockAttrs(item)}>${escapeText(mark)}${blockInline(item)}</p>` : '';
          return `<li>\n${lead}${item.children?.length ? '\n' + render(item.children) : ''}\n</li>`;
        }).join('\n')}\n</${ordered ? 'ol' : 'ul'}>`);
        continue;
      }
      out.push(renderBlock(block));
    }
    return out.join('\n');
  };
  const renderBlock = (block: NativeBlock): string => {
    switch (block.type) {
      case 'paragraph': return `<p${blockAttrs(block)}>${blockInline(block)}</p>${children(block)}`;
      case 'heading': {
        const level = Math.max(1, Math.min(6, Number(block.props.level) || 1));
        const extra: Record<string, string> = {};
        const known = meta.extras[block.id]?.htmlId;
        if (referenced.has(block.id)) extra.id = `nodus-h-${block.id}`; else if (known) extra.id = known;
        return `<h${level}${blockAttrs(block, extra)}>${blockInline(block)}</h${level}>${children(block)}`;
      }
      case 'quote': case CALLOUT_BLOCK: {
        const mark = block.type === CALLOUT_BLOCK ? CALLOUT_MARKS[String(block.props.variant)] ?? CALLOUT_MARKS.info : '';
        const empty = !Array.isArray(block.content) || !block.content.length;
        const lead = block.props.noLead && empty && !mark ? '' : `<p>${escapeText(mark)}${blockInline(block)}</p>`;
        const inner = [lead, block.children?.length ? render(block.children) : ''].filter(Boolean).join('\n');
        return `<blockquote>\n${inner || '<p></p>'}\n</blockquote>`;
      }
      case 'codeBlock': {
        const text = Array.isArray(block.content) ? (block.content as NativeInline[]).map(item => item.text ?? '').join('') : String(block.content ?? '');
        return `<pre${blockAttrs(block)}>${escapeText(text, false)}</pre>${children(block)}`;
      }
      case MATH_BLOCK: return `<pre class="math">$$${escapeText(String(block.props.formula ?? ''), false)}$$</pre>${children(block)}`;
      case 'divider': return `<hr/>${children(block)}`;
      case RAW_BLOCK: return String(block.props.html ?? '') + children(block);
      case 'table': return tableHtml(block) + children(block);
      case 'image': {
        // A BlockNote image from a paste (remote or data URL) is kept as Zotero does.
        const url = String(block.props.url ?? '');
        const caption = String(block.props.caption ?? '');
        const width = Number(block.props.previewWidth) || 0;
        const title = caption ? ` title="${escapeAttribute(caption)}"` : '';
        const size = width ? ` width="${Math.round(width)}"` : '';
        // An image uploaded in Notepad is already an embedded-image attachment of the note.
        const embedded = /^nodus-zotero-image:\d+\/([A-Z0-9]{8})$/.exec(url);
        if (embedded) return `<p><img data-attachment-key="${embedded[1]}"${size}${title}/></p>${children(block)}`;
        return `<p><img src="${escapeAttribute(url)}"${size}${title}/></p>${children(block)}`;
      }
      default: {
        // An unknown block (from a newer Notepad) is written as readable text, never dropped.
        const text = inline(block.content) || escapeText(String(block.props.markdown ?? block.props.name ?? ''));
        return `<p>${text}</p>${children(block)}`;
      }
    }
  };
  const children = (block: NativeBlock) => block.children?.length ? '\n' + render(block.children) : '';
  const tableHtml = (block: NativeBlock): string => {
    const content = (block.content ?? {}) as { rows?: Array<{ cells: unknown[] }>; headerRows?: number; columnWidths?: Array<number | null | undefined> };
    const widths = content.columnWidths ?? [];
    return `<table>\n<tbody>\n${(content.rows ?? []).map((row, rowIndex) => {
      let column = 0;
      return `<tr>\n${row.cells.map(cell => {
        const data = (Array.isArray(cell) ? { props: {}, content: cell } : cell) as { props?: Record<string, unknown>; content?: unknown };
        const props = data.props ?? {};
        const tag = rowIndex < (content.headerRows ?? 0) ? 'th' : 'td';
        const colspan = Number(props.colspan) || 1, rowspan = Number(props.rowspan) || 1;
        const cellWidths = widths.slice(column, column + colspan);
        column += colspan;
        const attrs: string[] = [];
        if (colspan > 1) attrs.push(`colspan="${colspan}"`);
        if (rowspan > 1) attrs.push(`rowspan="${rowspan}"`);
        if (cellWidths.length && cellWidths.every(width => typeof width === 'number')) attrs.push(`data-colwidth="${cellWidths.join(',')}"`);
        if (props.backgroundColor && props.backgroundColor !== 'default') attrs.push(`style="background-color: ${escapeAttribute(String(props.backgroundColor))};"`);
        const align = props.textAlignment && props.textAlignment !== 'left' ? ` style="text-align: ${escapeAttribute(String(props.textAlignment))};"` : '';
        return `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>\n<p${align}>${inline(data.content)}</p>\n</${tag}>`;
      }).join('\n')}\n</tr>`;
    }).join('\n')}\n</tbody>\n</table>`;
  };

  let body = render(blocks);
  // Note text added by footnotes inside other footnotes is numbered after the body's.
  if (footnoteOrder.length) {
    const items: string[] = [];
    for (let i = 0; i < footnoteOrder.length; i++) {
      const id = footnoteOrder[i];
      const note = notes[id];
      if (!note) continue;
      const kind = note.placement === 'endnote' ? 'en' : 'fn';
      const inner = render(note.blocks.length ? note.blocks : [{ id: 'empty', type: 'paragraph', props: {}, content: [], children: [] }]);
      // The back link opens the first paragraph so the list can be read back by ID.
      const withBack = inner.startsWith('<p') ? inner.replace(/^<p([^>]*)>/, `<p$1><a href="#nodus-${kind}ref-${escapeAttribute(id)}">↩</a> `) : `<p><a href="#nodus-${kind}ref-${escapeAttribute(id)}">↩</a></p>\n${inner}`;
      items.push(`<li>\n${withBack}\n</li>`);
    }
    if (items.length) body += `\n<h2 id="${NOTES_HEADING_ID}">${escapeText(options.notesHeading ?? 'Notes')}</h2>\n<ol>\n${items.join('\n')}\n</ol>`;
  }
  const version = chooseSchemaVersion(meta, blocks);
  const used = usedCitationUris(blocks, notes);
  const items = meta.citationItems.filter(item => Array.isArray(item.uris) && item.uris.some(uri => used.has(uri)));
  const itemsAttr = items.length ? ` data-citation-items="${escapeAttribute(encodeURIComponent(JSON.stringify(items)))}"` : '';
  return `<div${itemsAttr} data-schema-version="${version}">${body}\n</div>`;
}

/** Zotero writes the oldest schema that covers what a note uses (9, or 10 for underlines). */
function chooseSchemaVersion(meta: NoteMeta, blocks: NativeBlock[]): number {
  const needsTen = JSON.stringify(blocks).includes('"kind":"underline"');
  const base = meta.schemaVersion ?? 9;
  return Math.min(ZOTERO_SCHEMA_VERSION, Math.max(base, needsTen ? 10 : 9));
}

export function collectCrossReferenceTargets(blocks: NativeBlock[], notes: Record<string, NoteFootnote> = {}): Set<string> {
  const targets = new Set<string>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!value || typeof value !== 'object') return;
    const item = value as NativeInline;
    if (item.type === XREF_INLINE && item.props?.targetId) targets.add(String(item.props.targetId));
    for (const nested of Object.values(item)) if (nested && typeof nested === 'object') visit(nested);
  };
  visit(blocks); visit(Object.values(notes).map(note => note.blocks));
  return targets;
}

/** URIs of every item cited in the note (citations and annotations), for Zotero's cache. */
export function usedCitationUris(blocks: NativeBlock[], notes: Record<string, NoteFootnote> = {}): Set<string> {
  const uris = new Set<string>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!value || typeof value !== 'object') return;
    const item = value as NativeInline;
    if (item.type === CITATION_INLINE) {
      try { for (const entry of JSON.parse(String(item.props?.payload ?? '{}')).citationItems ?? []) for (const uri of entry.uris ?? []) uris.add(uri); } catch { /* unreadable */ }
    }
    if (item.type === ANNOTATION_INLINE || item.type === IMAGE_INLINE) {
      try {
        const raw = item.type === IMAGE_INLINE ? JSON.parse(String(item.props?.attrs ?? '{}'))['data-annotation'] : item.props?.annotation;
        const annotation = raw ? JSON.parse(decodeURIComponent(String(raw))) : null;
        for (const uri of annotation?.citationItem?.uris ?? []) uris.add(uri);
      } catch { /* unreadable */ }
    }
    for (const nested of Object.values(item)) if (nested && typeof nested === 'object') visit(nested);
  };
  visit(blocks); visit(Object.values(notes).map(note => note.blocks));
  return uris;
}

function styled(html: string, styles: Record<string, unknown>): string {
  let out = html;
  if (styles.code) out = `<code>${out}</code>`;
  if (styles.subscript) out = `<sub>${out}</sub>`;
  if (styles.superscript) out = `<sup>${out}</sup>`;
  if (typeof styles.backgroundColor === 'string' && styles.backgroundColor !== 'default') out = `<span style="background-color: ${escapeAttribute(styles.backgroundColor)}">${out}</span>`;
  if (typeof styles.textColor === 'string' && styles.textColor !== 'default') out = `<span style="color: ${escapeAttribute(styles.textColor)}">${out}</span>`;
  if (styles.strike) out = `<span style="text-decoration: line-through">${out}</span>`;
  if (styles.underline) out = `<u>${out}</u>`;
  if (styles.italic) out = `<em>${out}</em>`;
  if (styles.bold) out = `<strong>${out}</strong>`;
  return out;
}
export function escapeText(value: string, keepBreaks = true): string {
  let out = value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (keepBreaks) {
    // Zotero keeps runs of spaces as no-break space + space.
    out = out.replace(/ {2}/g, '  ').replace(/\n/g, '<br/>');
  }
  return out;
}
export function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ───────────────────────────────────────────── round-trip guard

/** A stable, ID-free description of a parsed note, for comparing two parses. */
export function canonicalNote(parsed: ParsedNote): string {
  // Block IDs are generated per parse; everything else must match.
  const strip = (blocks: NativeBlock[]): unknown => blocks.map(block => ({
    type: block.type, props: sortObject(block.props), content: block.content ?? null,
    extras: sortObject(parsed.meta.extras[block.id] ?? {}), children: strip(block.children ?? []),
  }));
  const notes = Object.fromEntries(Object.keys(parsed.notes).sort().map(id => [id, { placement: parsed.notes[id].placement, blocks: strip(parsed.notes[id].blocks) }]));
  return JSON.stringify({ blocks: strip(parsed.blocks), notes, citationItems: parsed.meta.citationItems });
}
function sortObject(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
}

/** Parse, write, parse again: the note is safe to edit when both parses agree. */
export function checkRoundTrip(html: string, options: ParseOptions & SerializeOptions): { ok: boolean; first: ParsedNote; html: string; difference?: string } {
  const first = noteHtmlToBlocks(html, options);
  const written = blocksToNoteHtml(first.blocks, first.meta, first.notes, options);
  const second = noteHtmlToBlocks(written, options);
  const a = canonicalNote(first), b = canonicalNote(second);
  if (a === b) return { ok: true, first, html: written };
  let at = 0; while (at < a.length && a[at] === b[at]) at++;
  return { ok: false, first, html: written, difference: `${a.slice(Math.max(0, at - 80), at + 80)}\n≠\n${b.slice(Math.max(0, at - 80), at + 80)}` };
}
