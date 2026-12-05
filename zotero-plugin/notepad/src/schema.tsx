// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The BlockNote schema of Notepad for Zotero: BlockNote's own blocks plus the
 * Zotero note structures that noteHtml.ts reads and writes (citations, linked
 * annotations, embedded images, display maths, callouts, preserved HTML) and
 * the academic inlines shared with Nodus Research Scriptor (formula, note call,
 * cross-reference).
 */
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { BlockNoteSchema, COLORS_DEFAULT, createHeadingBlockSpec, createStyleSpec, defaultBlockSpecs, defaultInlineContentSpecs, defaultStyleSpecs } from '@blocknote/core';
import { createReactBlockSpec, createReactInlineContentSpec } from '@blocknote/react';
import { safeHtml } from './safeHtml';
import { tr } from './strings';
import { katexHtml, useKatex } from './katex';
import { CALLOUT_MARKS } from './noteHtml';
import { attachmentImageUrl, assetUrl } from './images';

export interface RenderInfo {
  /** Formatted citation text by citation payload (advanced documents with their own style). */
  citations: Map<string, string>;
  /** Number of each note call, by note id. */
  notes: Map<string, number>;
  /** Visible label of each cross-reference target, by id. */
  targets: Map<string, string>;
  libraryID: number | null;
}
export const RenderContext = createContext<RenderInfo>({ citations: new Map(), notes: new Map(), targets: new Map(), libraryID: null });

function SafeHtml({ html, className, tag = 'span' }: { html: string; className?: string; tag?: 'span' | 'div' }) {
  const Tag = tag;
  return <Tag className={className} dangerouslySetInnerHTML={{ __html: safeHtml(html) }} />;
}

// ---------------------------------------------------------------- inlines

const citation = createReactInlineContentSpec({ type: 'nodusCitation', propSchema: { payload: { default: '' }, label: { default: '' }, html: { default: '' }, zotero: { default: '' } }, content: 'none' }, {
  render: function Citation({ inlineContent }) {
    const info = useContext(RenderContext);
    const { payload, label, html } = inlineContent.props;
    const formatted = info.citations.get(payload);
    return <span className="zs-citation" data-zs-citation={payload} role="button" tabIndex={0}>
      {formatted ? <SafeHtml html={formatted} /> : html ? <SafeHtml html={html} /> : label || '(?)'}
    </span>;
  },
});

const annotation = createReactInlineContentSpec({ type: 'zoteroAnnotation', propSchema: { kind: { default: 'highlight' }, annotation: { default: '' }, html: { default: '' }, text: { default: '' }, styles: { default: '' } }, content: 'none' }, {
  render: function Annotation({ inlineContent }) {
    const { kind, annotation: raw, html, text } = inlineContent.props;
    let color = '';
    try { color = JSON.parse(decodeURIComponent(raw)).color ?? ''; } catch { /* keep the default colour */ }
    const style = color && /^#[0-9a-f]{6}$/i.test(color) ? (kind === 'underline' ? { textDecorationColor: color } : { backgroundColor: `${color}55` }) : undefined;
    return <span className={`zs-annotation zs-annotation--${kind}`} data-zs-annotation={raw} style={style} title={tr('link.openPage')}>
      {html ? <SafeHtml html={html} /> : text}
    </span>;
  },
});

function ZoteroImage({ attrs }: { attrs: string }) {
  const info = useContext(RenderContext);
  const [src, setSrc] = useState('');
  let parsed: Record<string, string> = {};
  try { parsed = JSON.parse(attrs); } catch { /* broken attributes */ }
  const key = parsed['data-attachment-key'];
  useEffect(() => {
    let live = true;
    if (key && info.libraryID != null) void attachmentImageUrl(info.libraryID, key).then(url => { if (live) setSrc(url); });
    else if (parsed.src && /^(data:image\/|https?:|blob:)/.test(parsed.src)) setSrc(parsed.src);
    return () => { live = false; };
  }, [attrs, info.libraryID]);
  const width = Number(parsed.width) || undefined;
  return <span className="zs-image" data-zs-annotation={parsed['data-annotation'] || undefined}>
    {src ? <img src={src} alt={parsed.alt || ''} style={width ? { width: `min(${width}px, 100%)` } : undefined} draggable={false} /> : <span className="zs-image-missing">▢</span>}
  </span>;
}
const image = createReactInlineContentSpec({ type: 'zoteroImage', propSchema: { attrs: { default: '{}' } }, content: 'none' }, {
  render: ({ inlineContent }) => <ZoteroImage attrs={inlineContent.props.attrs} />,
});

const formula = createReactInlineContentSpec({ type: 'nodusFormula', propSchema: { formula: { default: '' } }, content: 'none' }, {
  render: function Formula({ inlineContent, editor, updateInlineContent }) {
    const katex = useKatex();
    const [editing, setEditing] = useState(false), [draft, setDraft] = useState('');
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => { if (editing) { input.current?.focus(); input.current?.select(); } }, [editing]);
    const finish = (save: boolean) => {
      if (save && draft.trim() && draft !== inlineContent.props.formula) updateInlineContent({ type: 'nodusFormula', props: { formula: draft } });
      setEditing(false); editor.focus();
    };
    return <span className="zs-formula" role={editor.isEditable ? 'button' : undefined} tabIndex={editor.isEditable ? 0 : undefined} title={tr('tool.formula')} onClick={event => { event.stopPropagation(); if (!editing && editor.isEditable) { setDraft(inlineContent.props.formula); setEditing(true); } }}>
      {editing ? <input ref={input} className="zs-formula-input" value={draft} onChange={event => setDraft(event.target.value)} onBlur={() => finish(true)} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); finish(event.key === 'Enter'); } }} />
        : <span dangerouslySetInnerHTML={{ __html: katexHtml(katex, inlineContent.props.formula, false) }} />}
    </span>;
  },
});

const footnote = createReactInlineContentSpec({ type: 'nodusFootnote', propSchema: { noteId: { default: '' }, label: { default: '' } }, content: 'none' }, {
  render: function Footnote({ inlineContent }) {
    const info = useContext(RenderContext);
    const number = info.notes.get(inlineContent.props.noteId);
    return <sup className="zs-note-call" data-zs-note={inlineContent.props.noteId} role="button" tabIndex={0}>{number ?? (inlineContent.props.label || '•')}</sup>;
  },
});

const crossReference = createReactInlineContentSpec({ type: 'nodusCrossReference', propSchema: { targetId: { default: '' }, documentId: { default: '' }, documentKind: { default: 'note' }, label: { default: '' } }, content: 'none' }, {
  render: function CrossReference({ inlineContent }) {
    const info = useContext(RenderContext);
    const label = info.targets.get(inlineContent.props.targetId);
    return <span className={`zs-xref${label ? '' : ' zs-xref--missing'}`} data-zs-xref={inlineContent.props.targetId} role="button" tabIndex={0} title={label ? undefined : tr('xref.missing')}>{label ?? (inlineContent.props.label || tr('xref.missing'))}</span>;
  },
});

// ---------------------------------------------------------------- blocks

const raw = createReactBlockSpec({ type: 'zoteroRaw', propSchema: { html: { default: '' } }, content: 'none' }, {
  render: function Raw({ block, editor }) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(block.props.html);
    return <div className="zs-raw" data-zs-raw="true">
      <SafeHtml tag="div" className="zs-raw-content" html={block.props.html} />
      {editor.isEditable && <div className="zs-raw-bar" contentEditable={false}>
        <span className="zs-raw-label">{tr('raw.label')}</span>
        <button type="button" className="zs-linkbtn" onClick={() => { setDraft(block.props.html); setEditing(value => !value); }}>{tr('raw.edit')}</button>
      </div>}
      {editing && <div className="zs-raw-editor" contentEditable={false}>
        <textarea value={draft} spellCheck={false} onChange={event => setDraft(event.target.value)} onKeyDown={event => event.stopPropagation()} />
        <div className="zs-row-end">
          <button type="button" className="zs-btn" onClick={() => setEditing(false)}>{tr('act.cancel')}</button>
          <button type="button" className="zs-btn zs-btn--primary" onClick={() => { editor.updateBlock(block, { props: { html: draft } }); setEditing(false); }}>{tr('act.apply')}</button>
        </div>
      </div>}
    </div>;
  },
})();

const mathBlock = createReactBlockSpec({ type: 'mathBlock', propSchema: { formula: { default: '' } }, content: 'none' }, {
  render: function MathBlock({ block, editor }) {
    const katex = useKatex();
    const [editing, setEditing] = useState(!block.props.formula && editor.isEditable);
    const [draft, setDraft] = useState(block.props.formula);
    const area = useRef<HTMLTextAreaElement>(null);
    useEffect(() => { if (editing) area.current?.focus(); }, [editing]);
    const commit = () => { if (draft !== block.props.formula) editor.updateBlock(block, { props: { formula: draft } }); setEditing(false); };
    return <div className="zs-math" contentEditable={false}>
      <div className="zs-math-render" role={editor.isEditable ? 'button' : undefined} tabIndex={editor.isEditable ? 0 : undefined} title={tr('math.edit')} onClick={() => { if (editor.isEditable) { setDraft(block.props.formula); setEditing(true); } }}
        dangerouslySetInnerHTML={{ __html: block.props.formula ? katexHtml(katex, block.props.formula, true) : `<span class="zs-muted">${tr('math.edit')}</span>` }} />
      {editing && <textarea ref={area} className="zs-math-input" value={draft} spellCheck={false} onChange={event => setDraft(event.target.value)} onBlur={commit}
        onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape' || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) { event.preventDefault(); commit(); editor.focus(); } }} />}
    </div>;
  },
})();

export const CALLOUT_VARIANTS = Object.keys(CALLOUT_MARKS);
const callout = createReactBlockSpec({ type: 'callout', propSchema: { variant: { default: 'info', values: CALLOUT_VARIANTS as unknown as readonly ['info'] } }, content: 'inline' }, {
  render: function Callout({ block, editor, contentRef }) {
    const variant = block.props.variant as string;
    const next = () => CALLOUT_VARIANTS[(CALLOUT_VARIANTS.indexOf(variant) + 1) % CALLOUT_VARIANTS.length];
    return <div className={`zs-callout zs-callout--${variant}`}>
      <button type="button" contentEditable={false} className="zs-callout-mark" title={tr(`callout.${variant}` as 'callout.info')} disabled={!editor.isEditable} onClick={() => editor.updateBlock(block, { props: { variant: next() as 'info' } })}>{CALLOUT_MARKS[variant]?.trim()}</button>
      <div className="zs-callout-body" ref={contentRef} />
    </div>;
  },
})();

// ---------------------------------------------------------------- styles

function colorStyle<T extends 'textColor' | 'backgroundColor'>(type: T) {
  const property = type === 'textColor' ? 'color' : 'backgroundColor';
  const render = (value: string, external = false) => {
    const span = document.createElement('span');
    if (value !== 'default' && (external || !(value in COLORS_DEFAULT))) {
      const color = external && value in COLORS_DEFAULT ? COLORS_DEFAULT[value as keyof typeof COLORS_DEFAULT][type === 'textColor' ? 'text' : 'background'] : value;
      if (CSS.supports('color', color)) span.style[property] = color;
    } else if (value !== 'default') span.dataset[type === 'textColor' ? 'textColor' : 'backgroundColor'] = value;
    return { dom: span, contentDOM: span };
  };
  return createStyleSpec({ type, propSchema: 'string' }, { render: value => render(value), toExternalHTML: value => render(value, true), parse: element => element.tagName === 'SPAN' && element.style[property] ? element.style[property] : undefined });
}
const subscript = createStyleSpec({ type: 'subscript', propSchema: 'boolean' }, { render: () => { const dom = document.createElement('sub'); return { dom, contentDOM: dom }; }, parse: element => element.tagName === 'SUB' ? true : undefined });
const superscript = createStyleSpec({ type: 'superscript', propSchema: 'boolean' }, { render: () => { const dom = document.createElement('sup'); return { dom, contentDOM: dom }; }, parse: element => element.tagName === 'SUP' && !element.querySelector('a[href^="#nodus-"]') ? true : undefined });

const { audio: _audio, video: _video, file: _file, toggleListItem: _toggle, ...blocks } = defaultBlockSpecs as typeof defaultBlockSpecs & { toggleListItem?: unknown };
void _audio; void _video; void _file; void _toggle;

export const schema = BlockNoteSchema.create({
  blockSpecs: { ...blocks, heading: createHeadingBlockSpec({ levels: [1, 2, 3, 4, 5, 6] }), zoteroRaw: raw, mathBlock, callout },
  inlineContentSpecs: { ...defaultInlineContentSpecs, nodusCitation: citation, zoteroAnnotation: annotation, zoteroImage: image, nodusFormula: formula, nodusFootnote: footnote, nodusCrossReference: crossReference },
  styleSpecs: { ...defaultStyleSpecs, textColor: colorStyle('textColor'), backgroundColor: colorStyle('backgroundColor'), subscript, superscript },
});
export type NotepadSchema = typeof schema;
export type NotepadEditor = import('@blocknote/core').BlockNoteEditor<NotepadSchema['blockSchema'], NotepadSchema['inlineContentSchema'], NotepadSchema['styleSchema']>;
export { assetUrl };
