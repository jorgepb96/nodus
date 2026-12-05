// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Word export whose citations and bibliography are Zotero Word plugin fields:
 * ADDIN ZOTERO_ITEM CSL_CITATION / ZOTERO_BIBL fields carrying the cited items,
 * and the document preferences (style, locale, field type) Zotero keeps in the
 * ZOTERO_PREF_n custom properties. Opened in Word with the Zotero plugin, the
 * citations can be edited and refreshed like ones inserted there. With a note
 * style, citations of the text are written inside real footnotes.
 */
import { AlignmentType, BorderStyle, Bookmark, Document, EndnoteReferenceRun, ExternalHyperlink, Footer, FootnoteReferenceRun, HeadingLevel, ImageRun, ImportedXmlComponent, InternalHyperlink, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType, type ParagraphChild } from 'docx';
import { imageFit, math, styledCsl } from './docxParts';
import type { NativeBlock, NativeInline } from '@shared/blockNoteDocument';
import { CALLOUT_BLOCK, MATH_BLOCK, RAW_BLOCK } from './noteHtml';
import { cslData, htmlToText, itemFromUris, parseCitation } from './citations';
import { annotationColor, imageData, inlineImageUrl, parseAttrs, plainInline, tableRows, type ImageData, type Prepared } from './exporters';
import { safeHtml } from './safeHtml';
import { Z } from './host';
import { tr } from './strings';

const CSL_SCHEMA = 'https://github.com/citation-style-language/schema/raw/master/csl-citation.json';
type Note = { children: Paragraph[] };

function xmlEscape(text: string): string { return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function raw(xml: string): ParagraphChild { return ImportedXmlComponent.fromXmlString(xml) as unknown as ParagraphChild; }
const FIELD_BEGIN = () => raw('<w:r><w:fldChar w:fldCharType="begin"/></w:r>');
const FIELD_SEPARATE = () => raw('<w:r><w:fldChar w:fldCharType="separate"/></w:r>');
const FIELD_END = () => raw('<w:r><w:fldChar w:fldCharType="end"/></w:r>');
const FIELD_CODE = (code: string) => raw(`<w:r><w:instrText xml:space="preserve">${xmlEscape(code)}</w:instrText></w:r>`);
function randomId(length = 8): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), byte => chars[byte % chars.length]).join('');
}
function bookmarkName(id: string): string { return ('b' + id.replace(/[^a-zA-Z0-9_]/g, '_')).slice(0, 36); }
function hex(value: unknown): string | undefined { return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.slice(1).toUpperCase() : undefined; }

/** The JSON Zotero's Word plugin stores in a citation field. */
export function zoteroCitationJson(payload: string, formattedHtml: string, noteIndex: number, store: Array<{ uris: string[]; itemData?: any }>): string | null {
  const citation = parseCitation(payload);
  if (!citation?.citationItems.length) return null;
  const items = citation.citationItems.map(entry => {
    const item = itemFromUris(entry.uris);
    const data: any = item ? cslData(item) : store.find(stored => stored.uris.some(uri => entry.uris.includes(uri)))?.itemData;
    if (!data) return null;
    const id = item?.id ?? Number.parseInt(String(entry.uris[0]).replace(/\D/g, '').slice(-9) || '0', 10);
    const out: Record<string, unknown> = { id, uris: entry.uris, itemData: { ...data, id } };
    if (entry.locator) { out.locator = entry.locator; out.label = entry.label || 'page'; }
    if (entry.prefix) out.prefix = entry.prefix;
    if (entry.suffix) out.suffix = entry.suffix;
    if (entry['suppress-author']) out['suppress-author'] = true;
    return out;
  });
  if (items.some(item => !item)) return null;
  const plain = htmlToText(formattedHtml);
  return JSON.stringify({ citationID: randomId(), properties: { formattedCitation: plain, plainCitation: plain, noteIndex }, citationItems: items, schema: CSL_SCHEMA });
}

/** Document preferences, split into the 255-character custom properties Zotero reads. */
export function zoteroPrefs(styleId: string, locale: string, hasBibliography: boolean, noteStyle: boolean): Array<{ name: string; value: string }> {
  let version = '7.0';
  try { version = Z().version || version; } catch { /* outside Zotero */ }
  const data = `<data data-version="3" zotero-version="${xmlEscape(version)}"><session id="${randomId()}"/><style id="${xmlEscape(styleId)}" locale="${xmlEscape(locale)}" hasBibliography="${hasBibliography ? 1 : 0}" bibliographyStyleHasBeenSet="0"/><prefs><pref name="fieldType" value="Field"/>${noteStyle ? '<pref name="noteType" value="1"/>' : ''}</prefs></data>`;
  const out: Array<{ name: string; value: string }> = [];
  for (let i = 0; i < data.length; i += 255) out.push({ name: `ZOTERO_PREF_${out.length + 1}`, value: data.slice(i, i + 255) });
  return out;
}

interface Ctx {
  prepared: Prepared;
  images: Map<string, ImageData | null>;
  footnotes: Record<number, Note>;
  endnotes: Record<number, Note>;
  counters: { footnote: number; endnote: number; list: number };
  noteDepth: number;
  seenNotes: Map<string, { kind: 'footnote' | 'endnote'; id: number }>;
  citationsWritten: number;
  /** Footnote number of the note being written, 0 outside notes. */
  currentNote: number;
}

export async function renderDocx(prepared: Prepared): Promise<Uint8Array> {
  const { ctx } = prepared;
  const images = new Map<string, ImageData | null>();
  const collect = async (blocks: NativeBlock[]) => {
    for (const block of blocks) {
      if (block.type === 'image') { const url = String(block.props.url ?? ''); if (!images.has(url)) images.set(url, await imageData(url, ctx.libraryID)); }
      if (Array.isArray(block.content)) for (const entry of block.content as NativeInline[]) if (entry.type === 'zoteroImage') { const url = inlineImageUrl(parseAttrs(entry.props?.attrs), ctx.libraryID); if (!images.has(url)) images.set(url, await imageData(url, ctx.libraryID)); }
      await collect(block.children ?? []);
    }
  };
  await collect(ctx.blocks);
  for (const note of Object.values(ctx.notes)) await collect(note.blocks);

  const c: Ctx = { prepared, images, footnotes: {}, endnotes: {}, counters: { footnote: 0, endnote: 0, list: 0 }, noteDepth: 0, seenNotes: new Map(), citationsWritten: 0, currentNote: 0 };
  const children: Array<Paragraph | Table> = [new Paragraph({ text: ctx.title || tr('card.untitled'), heading: HeadingLevel.TITLE })];
  children.push(...blocks(ctx.blocks, c, 0));
  const bibliography = prepared.ctx.academic.bibliography !== false && prepared.formatted?.bibliographyEntries.length ? prepared.formatted.bibliographyEntries : [];
  if (bibliography.length) {
    children.push(new Paragraph({ text: prepared.bibliographyTitle, heading: HeadingLevel.HEADING_1 }));
    bibliography.forEach((entry, index) => {
      const runs: ParagraphChild[] = styledCsl(safeHtml(entry).replace(/<\/?div[^>]*>/g, ''));
      if (index === 0) runs.unshift(FIELD_BEGIN(), FIELD_CODE(' ADDIN ZOTERO_BIBL {"uncited":[],"omitted":[],"custom":[]} CSL_BIBLIOGRAPHY '), FIELD_SEPARATE());
      if (index === bibliography.length - 1) runs.push(FIELD_END());
      children.push(new Paragraph({ children: runs, indent: { left: 454, hanging: 454 }, spacing: { after: 160 } }));
    });
  }
  const noteStyle = Boolean(prepared.formatted?.noteStyle);
  const document = new Document({
    creator: 'Nodus for Zotero', title: ctx.title,
    footnotes: c.footnotes, endnotes: c.endnotes,
    customProperties: c.citationsWritten || bibliography.length ? zoteroPrefs(prepared.styleId, prepared.locale, bibliography.length > 0, noteStyle) : [],
    styles: {
      default: { document: { run: { font: 'Times New Roman', size: 24 }, paragraph: { spacing: { line: 360 } } } },
      paragraphStyles: [
        { id: 'Title', name: 'Title', basedOn: 'Normal', run: { font: 'Arial', color: '171717', size: 40 }, paragraph: { spacing: { after: 300 } } },
        ...Array.from({ length: 6 }, (_, index) => ({ id: `Heading${index + 1}`, name: `Heading ${index + 1}`, basedOn: 'Normal', next: 'Normal', run: { font: 'Arial', color: '171717', bold: true, size: [32, 28, 26, 24, 22, 22][index] }, paragraph: { spacing: { before: 280, after: 160 } } })),
        { id: 'FootnoteText', name: 'footnote text', basedOn: 'Normal', run: { size: 20 }, paragraph: { spacing: { line: 240, after: 60 } } },
      ],
    },
    numbering: { config: [{ reference: 'notepad-numbered', levels: Array.from({ length: 9 }, (_, level) => ({ level, format: 'decimal' as const, text: `%${level + 1}.`, alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } } })) }] },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1418, bottom: 1418, left: 1418, right: 1418 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT] })] })] }) },
      children,
    }],
  });
  return new Uint8Array(await Packer.toArrayBuffer(document));
}

function blocks(list: NativeBlock[], c: Ctx, depth: number, parentInstance?: number): Array<Paragraph | Table> {
  let instance = parentInstance ?? 0;
  return list.flatMap((block, index) => {
    if (block.type === 'numberedListItem' && (index === 0 || list[index - 1].type !== 'numberedListItem')) instance = parentInstance ?? ++c.counters.list;
    const own = blockParts(block, c, depth, instance);
    const nestedDepth = /ListItem$/.test(block.type) ? depth + 1 : depth;
    return [...own, ...blocks(block.children ?? [], c, nestedDepth, block.type === 'numberedListItem' ? instance : undefined)];
  });
}

function blockParts(block: NativeBlock, c: Ctx, depth: number, instance: number): Array<Paragraph | Table> {
  const target = c.prepared.targets.has(block.id);
  const mark = (runs: ParagraphChild[]) => target ? [new Bookmark({ id: bookmarkName(block.id), children: [new TextRun('')] }), ...runs] : runs;
  const align = block.props.textAlignment === 'center' ? AlignmentType.CENTER : block.props.textAlignment === 'right' ? AlignmentType.RIGHT : block.props.textAlignment === 'justify' ? AlignmentType.JUSTIFIED : undefined;
  switch (block.type) {
    case 'heading': {
      const levels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
      return [new Paragraph({ heading: levels[Math.min(5, Math.max(0, (Number(block.props.level) || 1) - 1))], alignment: align, children: mark(inline(block.content, c)) })];
    }
    case 'bulletListItem': return [new Paragraph({ bullet: { level: Math.min(8, depth) }, children: mark(inline(block.content, c)) })];
    case 'checkListItem': return [new Paragraph({ bullet: { level: Math.min(8, depth) }, children: mark([new TextRun(block.props.checked ? '☑ ' : '☐ '), ...inline(block.content, c)]) })];
    case 'numberedListItem': return [new Paragraph({ numbering: { reference: 'notepad-numbered', instance, level: Math.min(8, depth) }, children: mark(inline(block.content, c)) })];
    case 'quote': return [new Paragraph({ indent: { left: 720, right: 360 }, children: mark(inline(block.content, c)) })];
    case CALLOUT_BLOCK: {
      const label = tr(`callout.${String(block.props.variant || 'info')}` as Parameters<typeof tr>[0]);
      return [new Paragraph({ shading: { type: ShadingType.CLEAR, fill: 'F2F2F2', color: 'auto' }, border: { left: { style: BorderStyle.SINGLE, size: 18, color: '999999', space: 6 } }, indent: { left: 240 }, children: mark([new TextRun({ text: `${label}: `, bold: true }), ...inline(block.content, c)]) })];
    }
    case 'codeBlock': return plainInline(block.content).split('\n').map(line => new Paragraph({ spacing: { after: 0, line: 240 }, shading: { type: ShadingType.CLEAR, fill: 'F4F4F4', color: 'auto' }, children: [new TextRun({ text: line, font: 'Courier New', size: 20 })] }));
    case MATH_BLOCK: return [new Paragraph({ alignment: AlignmentType.CENTER, children: mark([formula(String(block.props.formula ?? ''))]) })];
    case 'divider': return [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'AAAAAA', space: 1 } }, children: [] })];
    case 'image': {
      const data = c.images.get(String(block.props.url ?? ''));
      const caption = String(block.props.caption ?? '');
      const picture = imageRun(data, Number(block.props.previewWidth) || 0);
      return [
        new Paragraph({ alignment: AlignmentType.CENTER, keepNext: Boolean(caption), children: mark([picture ?? new TextRun(`[${tr('exp.imageMissing')}]`)]) }),
        ...(caption ? [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: caption, italics: true, size: 20 })] })] : []),
      ];
    }
    case 'table': {
      const rows = tableRows(block);
      if (!rows.length) return [];
      const table = new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: rows.map(row => new TableRow({ tableHeader: row[0]?.header, children: row.map(cell => new TableCell({ columnSpan: cell.colspan > 1 ? cell.colspan : undefined, rowSpan: cell.rowspan > 1 ? cell.rowspan : undefined, children: [new Paragraph({ children: inline(cell.content, c) })] })) })),
      });
      return target ? [new Paragraph({ children: mark([]) }), table] : [table];
    }
    case RAW_BLOCK: {
      const text = htmlToText(safeHtml(String(block.props.html ?? ''))).trim();
      return text.split(/\n{2,}/).map(part => new Paragraph({ children: [new TextRun(part)] }));
    }
    default: return [new Paragraph({ alignment: align, children: mark(inline(block.content, c)) })];
  }
}

function imageRun(data: ImageData | null | undefined, width: number): ParagraphChild | null {
  if (!data || !['png', 'jpg'].includes(data.ext)) return null;
  try {
    return new ImageRun({ type: data.ext as 'png' | 'jpg', data: data.bytes, transformation: imageFit(data.bytes, Math.min(600, width || 600), 800) });
  } catch { return null; }
}
function formula(source: string): ParagraphChild {
  try { return math(source); } catch { return new TextRun({ text: source, font: 'Cambria Math' }); }
}

function inline(content: unknown, c: Ctx): ParagraphChild[] {
  if (typeof content === 'string') return [new TextRun(content)];
  if (!Array.isArray(content)) return [];
  return (content as NativeInline[]).flatMap((entry): ParagraphChild[] => {
    switch (entry.type) {
      case 'text': {
        const styles = (entry.styles ?? {}) as Record<string, unknown>;
        const fill = hex(styles.backgroundColor);
        const parts = String(entry.text ?? '').split('\n');
        return parts.map((text, index) => new TextRun({
          text, break: index ? 1 : undefined,
          bold: styles.bold ? true : undefined, italics: styles.italic ? true : undefined, strike: styles.strike ? true : undefined,
          underline: styles.underline ? {} : undefined, font: styles.code ? 'Courier New' : undefined,
          superScript: styles.superscript ? true : undefined, subScript: styles.subscript ? true : undefined,
          color: hex(styles.textColor), shading: fill ? { type: ShadingType.CLEAR, fill, color: 'auto' } : undefined,
        }));
      }
      case 'link': {
        const href = String(entry.href ?? '');
        const runs = inline(entry.content, c);
        return /^(https?:|mailto:)/i.test(href) ? [new ExternalHyperlink({ link: href, children: runs })] : runs;
      }
      case 'nodusCitation': return citation(String(entry.props?.payload ?? ''), c);
      case 'zoteroAnnotation': {
        const color = annotationColor(entry.props?.annotation);
        const text = String(entry.props?.text ?? '') || htmlToText(String(entry.props?.html ?? ''));
        return [new TextRun({ text, shading: color ? { type: ShadingType.CLEAR, fill: blend(color), color: 'auto' } : undefined })];
      }
      case 'zoteroImage': {
        const attrs = parseAttrs(entry.props?.attrs);
        const run = imageRun(c.images.get(inlineImageUrl(attrs, c.prepared.ctx.libraryID)), Number(attrs.width) || 0);
        return [run ?? new TextRun(`[${tr('exp.imageMissing')}]`)];
      }
      case 'nodusFormula': return [formula(String(entry.props?.formula ?? ''))];
      case 'nodusFootnote': return noteCall(String(entry.props?.noteId ?? ''), c);
      case 'nodusCrossReference': {
        const target = c.prepared.targets.get(String(entry.props?.targetId ?? ''));
        const label = target?.label ?? String(entry.props?.label ?? '');
        return target ? [new InternalHyperlink({ anchor: bookmarkName(target.blockId), children: [new TextRun(label)] })] : [new TextRun(label)];
      }
      default: return [new TextRun(plainInline((entry as { content?: unknown }).content))];
    }
  });
}

/** Annotation colours are light enough to read black text over them. */
function blend(color: string): string {
  const value = Number.parseInt(color.slice(1), 16);
  const mix = (channel: number) => Math.round(channel + (255 - channel) * 0.55).toString(16).padStart(2, '0');
  return (mix(value >> 16) + mix((value >> 8) & 255) + mix(value & 255)).toUpperCase();
}

function citation(payload: string, c: Ctx): ParagraphChild[] {
  const html = safeHtml(c.prepared.cite(payload));
  const asNote = c.prepared.citationsAsNotes && !c.noteDepth;
  const noteIndex = asNote ? c.counters.footnote + 1 : c.noteDepth ? c.currentNote : 0;
  const json = zoteroCitationJson(payload, html, noteIndex, c.prepared.ctx.citationItems);
  const result = styledCsl(html);
  const runs = json ? [FIELD_BEGIN(), FIELD_CODE(` ADDIN ZOTERO_ITEM CSL_CITATION ${json} `), FIELD_SEPARATE(), ...result, FIELD_END()] : result;
  if (json) c.citationsWritten++;
  if (!asNote) return runs;
  const id = ++c.counters.footnote;
  c.footnotes[id] = { children: [new Paragraph({ children: runs })] };
  return [new FootnoteReferenceRun(id)];
}

function noteCall(noteId: string, c: Ctx): ParagraphChild[] {
  const note = c.prepared.ctx.notes[noteId];
  if (!note) return [];
  // Word has no notes inside notes: a note called from a note is written in brackets.
  if (c.noteDepth) return [new TextRun(' ('), ...note.blocks.flatMap(block => inline(block.content, c)), new TextRun(')')];
  const known = c.seenNotes.get(noteId);
  if (known) return [known.kind === 'endnote' ? new EndnoteReferenceRun(known.id) : new FootnoteReferenceRun(known.id)];
  const kind = note.placement === 'endnote' ? 'endnote' : 'footnote';
  const id = ++c.counters[kind];
  c.seenNotes.set(noteId, { kind, id });
  c.noteDepth++;
  const outer = c.currentNote; c.currentNote = kind === 'footnote' ? id : 0;
  const body = blocks(note.blocks, c, 0).filter((part): part is Paragraph => part instanceof Paragraph);
  c.noteDepth--; c.currentNote = outer;
  (kind === 'endnote' ? c.endnotes : c.footnotes)[id] = { children: body.length ? body : [new Paragraph('')] };
  return [kind === 'endnote' ? new EndnoteReferenceRun(id) : new FootnoteReferenceRun(id)];
}
