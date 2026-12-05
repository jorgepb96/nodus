// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Markdown mode of Notepad in Zotero. It reuses Nodus Scriptor's Markdown projection
// (shared/blockNoteDocument), which keeps unchanged blocks and their properties when the
// text comes back, and adds the blocks that only notes have: display math, callouts and
// the raw HTML Notepad preserves. Citations, notes, cross-references, annotations and
// images travel as reversible comment tokens around a readable label. The shared code
// never sees those tokens: they become plain placeholders before it parses the text and
// atoms again after, so a token may also open a paragraph.
import { blockNoteToMarkdown, markdownToBlockNote, nativeBlockMarkdown, type NativeBlock } from '@shared/blockNoteDocument';
import { CALLOUT_BLOCK, CALLOUT_MARKS, MATH_BLOCK, RAW_BLOCK } from './noteHtml';

const PLACEHOLDER = (n: number) => `@@notepad-block-${n}@@`;

// ── inline atoms
const INLINE_TYPES = new Set(['nodusCitation', 'nodusFootnote', 'nodusCrossReference', 'zoteroAnnotation', 'zoteroImage']);
const INLINE_TOKEN = /<!--zotero:inline:([^\s>]+?)-->[\s\S]*?<!--\/zotero:inline-->/g;
const INLINE_MARK = /@@notepadinline([0-9a-z]+)@@/g;
type Registry = Map<string, Record<string, unknown>>;
function hashOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 0x01000193); }
  return (hash >>> 0).toString(36) + text.length.toString(36);
}
function markFor(entry: Record<string, unknown>, registry: Registry): string {
  const hash = hashOf(JSON.stringify(entry));
  registry.set(hash, entry);
  return `@@notepadinline${hash}@@`;
}
function inlineLabel(entry: Record<string, unknown>): string {
  const props = (entry.props ?? {}) as Record<string, unknown>;
  const label = props.label || props.text || (entry.type === 'nodusFootnote' ? '[Note]' : entry.type === 'zoteroImage' ? '[Image]' : 'Reference');
  return String(label).replace(/[<>\n]/g, ' ');
}
/** Inline atoms become placeholder text the shared Markdown code passes through. */
function withInlineMarks(blocks: NativeBlock[], registry: Registry): NativeBlock[] {
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit);
    if (!value || typeof value !== 'object') return value;
    const item = value as Record<string, unknown>;
    if (typeof item.type === 'string' && INLINE_TYPES.has(item.type)) return { type: 'text', text: markFor(item, registry), styles: {} };
    return Object.fromEntries(Object.entries(item).map(([key, nested]) => [key, key === 'props' ? nested : visit(nested)]));
  };
  return blocks.map(block => visit(block) as NativeBlock);
}
/** Placeholder text back to the atoms it stands for, splitting the text around them. */
function fromInlineMarks(blocks: NativeBlock[], registry: Registry): NativeBlock[] {
  if (!registry.size) return blocks;
  const split = (item: Record<string, unknown>): unknown[] => {
    const text = String(item.text);
    const out: unknown[] = [];
    let cursor = 0;
    for (const match of text.matchAll(INLINE_MARK)) {
      const entry = registry.get(match[1]);
      if (!entry) continue;
      if (match.index! > cursor) out.push({ ...item, text: text.slice(cursor, match.index) });
      out.push(structuredClone(entry));
      cursor = match.index! + match[0].length;
    }
    if (!out.length) return [item];
    if (cursor < text.length) out.push({ ...item, text: text.slice(cursor) });
    return out;
  };
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.flatMap(element => {
      const item = element as Record<string, unknown> | null;
      if (item && typeof item === 'object' && item.type === 'text' && typeof item.text === 'string' && item.text.includes('@@notepadinline')) return split(item);
      return [visit(element)];
    });
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, nested]) => [key, key === 'props' ? nested : visit(nested)]));
  };
  return blocks.map(block => visit(block) as NativeBlock);
}
/** Tokens typed or kept in the Markdown text become placeholders before parsing. */
function tokensToMarks(text: string, registry: Registry): string {
  return text.replace(INLINE_TOKEN, (whole, encoded: string) => {
    try {
      const entry = JSON.parse(decodeURIComponent(encoded)) as Record<string, unknown>;
      return typeof entry?.type === 'string' && INLINE_TYPES.has(entry.type) ? markFor(entry, registry) : whole;
    } catch { return whole; }
  });
}
function marksToTokens(text: string, registry: Registry): string {
  return text.replace(INLINE_MARK, (whole, hash: string) => {
    const entry = registry.get(hash);
    return entry ? `<!--zotero:inline:${encodeURIComponent(JSON.stringify(entry))}-->${inlineLabel(entry)}<!--/zotero:inline-->` : whole;
  });
}
const PLACEHOLDER_LINE = /^@@notepad-block-(\d+)@@$/;

// A line break inside a paragraph (Zotero's <br>) would split the block in Markdown.
const BREAK = '<br>';
function withBreakTokens(blocks: NativeBlock[]): NativeBlock[] {
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit);
    if (!value || typeof value !== 'object') return value;
    const item = value as Record<string, unknown>;
    if (item.type === 'text' && typeof item.text === 'string' && item.text.includes('\n')) return { ...item, text: item.text.replace(/\n/g, BREAK) };
    return Object.fromEntries(Object.entries(item).map(([key, nested]) => [key, key === 'props' ? nested : visit(nested)]));
  };
  return blocks.map(block => block.type === 'codeBlock' ? block : visit(block) as NativeBlock);
}
function fromBreakTokens(blocks: NativeBlock[]): NativeBlock[] {
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit);
    if (!value || typeof value !== 'object') return value;
    const item = value as Record<string, unknown>;
    if (item.type === 'text' && typeof item.text === 'string' && /<br\s*\/?>/i.test(item.text)) return { ...item, text: item.text.replace(/<br\s*\/?>/gi, '\n') };
    return Object.fromEntries(Object.entries(item).map(([key, nested]) => [key, key === 'props' ? nested : visit(nested)]));
  };
  return blocks.map(block => block.type === 'codeBlock' ? block : visit(block) as NativeBlock);
}

export function blocksToMarkdown(input: NativeBlock[]): string {
  const registry: Registry = new Map();
  const blocks = withBreakTokens(withInlineMarks(input, registry));
  return marksToTokens(blocks.map(block => {
    if (block.type === MATH_BLOCK) return `$$\n${String(block.props.formula ?? '')}\n$$`;
    if (block.type === CALLOUT_BLOCK) {
      const inner = blockNoteToMarkdown([{ ...block, type: 'paragraph', props: {}, children: [] }]);
      const rest = block.children?.length ? '\n' + blockNoteToMarkdown(block.children) : '';
      return `${inner ? '' : ''}> [!${String(block.props.variant || 'info')}] ${inner}${rest}`.split('\n').map((line, index) => index === 0 ? line : `> ${line}`).join('\n');
    }
    if (block.type === RAW_BLOCK) return `<!-- zotero:raw -->\n${String(block.props.html ?? '')}\n<!-- /zotero:raw -->`;
    return blockNoteToMarkdown([block]);
  }).join('\n\n').trimEnd(), registry);
}

export function markdownToBlocks(markdown: string, previous?: NativeBlock[] | null): NativeBlock[] {
  const registry: Registry = new Map();
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const custom: NativeBlock[] = [];
  const out: string[] = [];
  const keep = (block: NativeBlock) => { out.push('', PLACEHOLDER(custom.length), ''); custom.push(block); };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '<!-- zotero:raw -->') {
      const end = lines.indexOf('<!-- /zotero:raw -->', i + 1);
      if (end > i) { keep(newBlock(RAW_BLOCK, { html: lines.slice(i + 1, end).join('\n') })); i = end; continue; }
    }
    const inlineMath = /^\$\$(.+)\$\$\s*$/.exec(line.trim());
    if (inlineMath) { keep(newBlock(MATH_BLOCK, { formula: inlineMath[1].trim() })); continue; }
    if (line.trim() === '$$') {
      const end = lines.findIndex((entry, index) => index > i && entry.trim() === '$$');
      if (end > i) { keep(newBlock(MATH_BLOCK, { formula: lines.slice(i + 1, end).join('\n') })); i = end; continue; }
    }
    const callout = /^>\s*\[!([a-z]+)\]\s?(.*)$/i.exec(line);
    if (callout && callout[1].toLowerCase() in CALLOUT_MARKS) {
      const body = [callout[2]];
      while (i + 1 < lines.length && /^>\s?/.test(lines[i + 1])) body.push(lines[++i].replace(/^>\s?/, ''));
      const [lead, ...rest] = fromInlineMarks(markdownToBlockNote(tokensToMarks(body.join('\n'), registry)), registry);
      keep({ ...newBlock(CALLOUT_BLOCK, { variant: callout[1].toLowerCase() }), content: lead?.content ?? [], children: [...(lead?.children ?? []), ...rest] });
      continue;
    }
    out.push(line);
  }
  const text = tokensToMarks(out.join('\n'), registry);
  let parsed: NativeBlock[];
  // Nodus Research refuses an edit that drops a structured citation; here deleting a
  // citation in Markdown is a normal edit, so fall back to a parse without reuse.
  const prior = previous ? withBreakTokens(withInlineMarks(previous, registry)) : null;
  try { parsed = markdownToBlockNote(text, prior); } catch { parsed = markdownToBlockNote(text); }
  const previousCustom = new Map<string, NativeBlock[]>();
  for (const block of previous ?? []) if ([MATH_BLOCK, CALLOUT_BLOCK, RAW_BLOCK].includes(block.type)) {
    const key = blocksToMarkdown([block]);
    previousCustom.set(key, [...(previousCustom.get(key) ?? []), block]);
  }
  return fromInlineMarks(fromBreakTokens(parsed), registry).map(block => {
    const text = block.type === 'paragraph' ? nativeBlockMarkdown(block).trim() : '';
    const match = PLACEHOLDER_LINE.exec(text);
    if (!match) return block;
    const made = custom[Number(match[1])];
    const reused = previousCustom.get(blocksToMarkdown([made]))?.shift();
    return reused ? structuredClone(reused) : made;
  });
}

function newBlock(type: string, props: Record<string, unknown>): NativeBlock {
  return { id: globalThis.crypto?.randomUUID?.() ?? `m${Math.random().toString(36).slice(2)}`, type, props, content: [], children: [] };
}

/** Block types that would not come back identical from Markdown, for the warning. */
export function markdownLosses(blocks: NativeBlock[]): string[] {
  // What a trip through Markdown must keep: the block structure and its text.
  // Default properties the editor fills in (alignment, colours) are not losses,
  // and inline atoms travel as reversible tokens.
  const shape = (content: unknown): unknown => {
    if (!Array.isArray(content)) return content ?? [];
    return content.map(item => {
      const entry = item as { type?: string; text?: string } | null;
      return entry && typeof entry.text === 'string' ? entry.text : { type: entry?.type ?? '' };
    });
  };
  const strip = (list: NativeBlock[]): unknown => list.map(block => ({ type: block.type, content: shape(block.content), children: strip(block.children ?? []) }));
  const back = markdownToBlocks(blocksToMarkdown(blocks), null);
  const lost = new Set<string>();
  const compare = (a: NativeBlock[], b: NativeBlock[]) => {
    a.forEach((block, index) => {
      const other = b[index];
      if (!other || JSON.stringify(strip([block])) !== JSON.stringify(strip([other]))) lost.add(block.type);
    });
  };
  compare(blocks, back);
  return [...lost];
}
