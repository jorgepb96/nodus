// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The BlockNote editor of Notepad for Zotero. It reuses the insert menu, the
 * block side menu, the file buttons and the AI review decorations of Nodus
 * Research Scriptor, with the Zotero note schema of schema.tsx.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { createExtension, type ExtensionOptions, type PartialBlock } from '@blocknote/core';
import { en, es } from '@blocknote/core/locales';
import { BlockNoteView } from '@blocknote/ariakit';
import { FilePanelController, FormattingToolbar, FormattingToolbarController, getDefaultReactSlashMenuItems, getFormattingToolbarItems, SideMenuController, TableHandlesController, useCreateBlockNote, type SideMenuProps } from '@blocknote/react';
import { insertOrUpdateBlockForSlashMenu } from '@blocknote/core/extensions';
import { TextSelection } from '@tiptap/pm/state';
import { closeHistory, redoDepth, undoDepth } from '@tiptap/pm/history';
import { EditorInsertController, EditorSideMenu, editorInsertMenuOptions, type EditorInsertHandle, type EditorInsertItem } from '../../../src/components/editor/EditorInsertMenu';
import { editorSideMenuOptions } from '../../../src/components/editor/editorSideMenu';
import { EditorFileDownloadButton } from '../../../src/components/editor/EditorFileDownloadButton';
import { createEditorReviewPlugin, editorReviewKey, reviewTextMap, type EditorReview } from '../../../src/components/editor/editorAiDecorations';
import { editorReviewDiff } from '@shared/editorAiReview';
import type { NativeBlock, NativeInline } from '@shared/blockNoteDocument';
import { schema, RenderContext, type RenderInfo, type NotepadEditor } from './schema';
import { Icon } from './shim/ui';
import { activeLang, tr } from './strings';
import { resolveImageUrl } from './images';

const AiReviewExtension = createExtension(({ options }: ExtensionOptions<{ getReview: () => EditorReview | null | undefined }>) => ({ key: 'nodusAiReview', prosemirrorPlugins: [createEditorReviewPlugin(options.getReview)] }));
type Partial_ = PartialBlock<typeof schema.blockSchema, typeof schema.inlineContentSchema, typeof schema.styleSchema>;

/** Inline atoms whose text the AI must never rewrite. */
export const PROTECTED_INLINES = ['nodusCitation', 'zoteroAnnotation', 'zoteroImage', 'nodusFootnote', 'nodusCrossReference', 'nodusFormula'];

export interface EditorHandle {
  getBlocks(): NativeBlock[];
  replaceAll(blocks: NativeBlock[], options?: { history?: boolean }): void;
  insertBlocks(blocks: NativeBlock[]): void;
  insertInline(content: NativeInline[]): void;
  /** True when the writer has put the caret in a paragraph, where an addition may go inline. */
  inlineTarget(): boolean;
  focus(): void;
  selection(): { anchorBlock?: string; from: number; to: number; text: string; protectedContent: boolean } | null;
  restoreSelection(selection: { from: number; to: number } | null | undefined): void;
  scrollRatio(): number;
  setScrollRatio(ratio: number): void;
  scrollToBlock(blockId: string): void;
  replaceRange(range: { from: number; to: number }, text: string): void;
  setReview(review: EditorReview | null): void;
  undo(): void;
  redo(): void;
  updateInline(match: (inline: NativeInline) => boolean, next: (inline: NativeInline) => NativeInline | null): void;
  firstBlockId(): string | null;
  editor(): NotepadEditor;
}

export interface EditorProps {
  docKey: string;
  initial: NativeBlock[];
  editable: boolean;
  reading: boolean;
  renderInfo: RenderInfo;
  academic: { footnotes: boolean; crossReferences: boolean; comments: boolean; bibliography: boolean };
  onChange(blocks: NativeBlock[]): void;
  onCite(payload?: string): void;
  onFootnote(noteId?: string, placement?: 'footnote' | 'endnote'): void;
  onCrossReference(): void;
  onComment?(): void;
  onBibliography?(): void;
  onOpenAnnotation(raw: string): void;
  onDropPayloads(payloads: Array<Record<string, unknown>>): void;
  uploadFile(file: File): Promise<string>;
  onHistory?(state: { canUndo: boolean; canRedo: boolean }): void;
  onSelectionChange?(): void;
}

function protectedBetween(editor: NotepadEditor, from: number, to: number): boolean {
  let found = false;
  editor.prosemirrorState.doc.nodesBetween(from, to, node => { if (PROTECTED_INLINES.includes(node.type.name)) found = true; });
  return found;
}

export const Editor = forwardRef<EditorHandle, EditorProps>((props, ref) => {
  const { docKey, initial, editable, reading, renderInfo, academic } = props;
  const callbacks = useRef(props); callbacks.current = props;
  const review = useRef<EditorReview | null>(null);
  // Whether the writer has placed the caret (click or key) since this document opened.
  // Until then the caret sits in the first block, usually the title, and an addition
  // from another module goes to the end of the document instead.
  const placed = useRef(false);
  useEffect(() => { placed.current = false; }, [docKey]);
  const originals = useMemo(() => {
    const map = new Map<string, NativeBlock>();
    const visit = (blocks: NativeBlock[]) => blocks.forEach(block => { map.set(block.id, block); visit(block.children ?? []); });
    visit(initial);
    return map;
  }, [docKey]);
  const dictionary = useMemo(() => {
    const base = activeLang() === 'es' ? es : en;
    return { ...base, placeholders: { ...base.placeholders, emptyDocument: tr('editor.placeholder'), default: tr('editor.placeholder') } };
  }, []);
  const editor = useCreateBlockNote({
    schema,
    dictionary,
    initialContent: initial.length ? initial as unknown as Partial_[] : undefined,
    uploadFile: file => callbacks.current.uploadFile(file),
    resolveFileUrl: resolveImageUrl,
    extensions: [AiReviewExtension({ getReview: () => review.current })],
    tables: { splitCells: true, cellBackgroundColor: true, cellTextColor: true, headers: true },
  }, [docKey]) as unknown as NotepadEditor;
  const root = useRef<HTMLDivElement>(null);
  const insertController = useRef<EditorInsertHandle>(null);

  /** BlockNote drops props it has no schema for (indentation kept by noteHtml, quote layout); keep them. */
  const read = useCallback((): NativeBlock[] => {
    const restore = (blocks: NativeBlock[]): NativeBlock[] => blocks.map(block => ({ ...block, props: { ...originals.get(block.id)?.props, ...block.props }, children: restore(block.children ?? []) }));
    return restore(editor.document as unknown as NativeBlock[]);
  }, [editor, originals]);
  const notifyHistory = () => queueMicrotask(() => { const state = editor.prosemirrorState; callbacks.current.onHistory?.({ canUndo: undoDepth(state) > 0, canRedo: redoDepth(state) > 0 }); });

  const InsertSideMenu = useMemo(() => function NotepadSideMenu(menuProps: SideMenuProps) {
    return <EditorSideMenu {...menuProps} onAddBlock={blockId => insertController.current?.openAtBlock(blockId)} />;
  }, []);

  const insertItems = useMemo((): EditorInsertItem[] => {
    const items = (getDefaultReactSlashMenuItems(editor as never) as EditorInsertItem[]).filter(item => !['audio', 'video', 'file', 'emoji'].includes(item.key));
    const academicGroup = tr('group.academic'), insertGroup = tr('group.insert');
    items.push(
      { key: 'zs_equation', title: tr('tool.mathBlock'), aliases: ['math', 'latex', 'equation', 'ecuacion'], group: insertGroup, icon: <Icon name="sigma" size={18} />, onItemClick: () => { insertOrUpdateBlockForSlashMenu(editor as never, { type: 'mathBlock', props: { formula: '' } } as never); } },
      { key: 'zs_formula', title: tr('tool.formula'), aliases: ['formula', 'inline math', 'formula en linea'], group: insertGroup, icon: <span aria-hidden="true">ƒx</span>, onItemClick: () => { editor.insertInlineContent([{ type: 'nodusFormula', props: { formula: 'x^2' } }] as never); editor.focus(); } },
      { key: 'zs_callout', title: tr('tool.callout'), aliases: ['callout', 'destacado', 'aviso', 'info'], group: insertGroup, icon: <Icon name="info" size={18} />, onItemClick: () => { insertOrUpdateBlockForSlashMenu(editor as never, { type: 'callout', props: { variant: 'info' } } as never); } },
      { key: 'zs_cite', title: tr('tool.cite'), aliases: ['cite', 'cita', 'citation', 'referencia'], group: academicGroup, icon: <Icon name="quote" size={18} />, onItemClick: () => callbacks.current.onCite() },
    );
    if (academic.footnotes) items.push(
      { key: 'zs_footnote', title: tr('tool.footnote'), aliases: ['footnote', 'nota al pie'], group: academicGroup, icon: <Icon name="footnote" size={18} />, onItemClick: () => callbacks.current.onFootnote(undefined, 'footnote') },
      { key: 'zs_endnote', title: tr('tool.endnote'), aliases: ['endnote', 'nota final'], group: academicGroup, icon: <Icon name="footnote" size={18} />, onItemClick: () => callbacks.current.onFootnote(undefined, 'endnote') },
    );
    if (academic.crossReferences) items.push({ key: 'zs_xref', title: tr('tool.xref'), aliases: ['xref', 'cross reference', 'referencia cruzada', 'figura', 'tabla'], group: academicGroup, icon: <Icon name="link" size={18} />, onItemClick: () => callbacks.current.onCrossReference() });
    if (academic.bibliography && callbacks.current.onBibliography) items.push({ key: 'zs_bibliography', title: tr('bib.insert'), aliases: ['bibliography', 'bibliografia', 'references'], group: academicGroup, icon: <Icon name="book" size={18} />, onItemClick: () => callbacks.current.onBibliography?.() });
    return items;
  }, [editor, academic.footnotes, academic.crossReferences, academic.bibliography]);

  const SelectionToolbar = useMemo(() => function NotepadSelectionToolbar() {
    const [more, setMore] = useState(false);
    const advanced = new Set(['strikeStyleButton', 'textAlignLeftButton', 'textAlignCenterButton', 'textAlignRightButton', 'nestBlockButton', 'unnestBlockButton', 'fileDeleteButton', 'fileReplaceButton', 'fileRenameButton']);
    const items = getFormattingToolbarItems().map(item => item.key === 'fileDownloadButton' ? <EditorFileDownloadButton key={item.key} /> : item);
    const toggle = (style: 'subscript' | 'superscript') => { const active = editor.getActiveStyles() as Record<string, unknown>; editor.toggleStyles({ [style]: true } as never); if (style === 'subscript' && active.superscript) editor.removeStyles({ superscript: true } as never); if (style === 'superscript' && active.subscript) editor.removeStyles({ subscript: true } as never); };
    const button = (key: string, label: string, icon: React.ReactNode, run: () => void) => <button key={key} type="button" className="bn-button zs-tb-btn" title={label} aria-label={label} onMouseDown={event => event.preventDefault()} onClick={run}>{icon}</button>;
    return <FormattingToolbar>
      {items.filter(item => !advanced.has(String(item.key)))}
      {button('cite', tr('tool.cite'), <Icon name="quote" size={16} />, () => callbacks.current.onCite())}
      {academic.footnotes && button('fn', tr('tool.footnote'), <Icon name="footnote" size={16} />, () => callbacks.current.onFootnote(undefined, 'footnote'))}
      {academic.comments && callbacks.current.onComment && button('cmt', tr('cmt.add'), <Icon name="comment" size={16} />, () => callbacks.current.onComment?.())}
      {button('more', tr('act.more'), <Icon name="more" size={16} />, () => setMore(open => !open))}
      {more && <span className="zs-tb-more" onMouseDown={event => event.preventDefault()}>
        {items.filter(item => advanced.has(String(item.key)))}
        {button('sub', tr('tool.subscript'), <span className="zs-tb-glyph">x<sub>2</sub></span>, () => toggle('subscript'))}
        {button('sup', tr('tool.superscript'), <span className="zs-tb-glyph">x<sup>2</sup></span>, () => toggle('superscript'))}
        {button('fx', tr('tool.formula'), <span className="zs-tb-glyph">ƒx</span>, () => { editor.insertInlineContent([{ type: 'nodusFormula', props: { formula: editor.getSelectedText() || 'x^2' } }] as never); setMore(false); })}
      </span>}
    </FormattingToolbar>;
  }, [editor, academic.footnotes, academic.comments]);

  useEffect(() => {
    const content = root.current?.querySelector<HTMLElement>('.bn-editor');
    content?.setAttribute('spellcheck', 'true');
    content?.setAttribute('aria-label', tr('mode.editor'));
  }, [editor]);

  useImperativeHandle(ref, () => ({
    getBlocks: read,
    editor: () => editor,
    replaceAll(blocks, options = {}) {
      editor.transact(tr => { if (options.history === false) tr.setMeta('addToHistory', false); else closeHistory(tr); });
      blocks.forEach(function visit(block) { originals.set(block.id, block); (block.children ?? []).forEach(visit); });
      editor.replaceBlocks(editor.document, (blocks.length ? blocks : [{ type: 'paragraph' }]) as never);
      if (options.history === false) editor.transact(tr => { tr.setMeta('addToHistory', false); });
    },
    insertBlocks(blocks) {
      if (!blocks.length) return;
      blocks.forEach(function visit(block) { originals.set(block.id, block); (block.children ?? []).forEach(visit); });
      const doc = editor.document;
      const cursor = placed.current ? editor.getTextCursorPosition().block : doc[doc.length - 1];
      const empty = cursor.type === 'paragraph' && Array.isArray(cursor.content) && cursor.content.length === 0;
      editor.transact(tr => closeHistory(tr));
      if (empty) editor.replaceBlocks([cursor], blocks as never);
      else editor.insertBlocks(blocks as never, cursor, 'after');
      const last = blocks[blocks.length - 1];
      try { editor.setTextCursorPosition(last.id, 'end'); } catch { /* not a text block */ }
      editor.focus(); notifyHistory();
    },
    insertInline(content) {
      editor.transact(tr => {
        closeHistory(tr);
        const before = tr.selection.$from.nodeBefore;
        const needsSpace = before && !(before.isText && /\s$/.test(before.text ?? ''));
        if (needsSpace && content[0]?.type !== 'text') editor.insertInlineContent([{ type: 'text', text: ' ', styles: {} }, ...content] as never);
        else editor.insertInlineContent(content as never);
      });
      editor.focus(); notifyHistory();
    },
    inlineTarget() {
      if (!placed.current) return false;
      try { return editor.getTextCursorPosition().block.type === 'paragraph'; } catch { return false; }
    },
    focus() { editor.focus(); },
    selection() {
      const state = editor.prosemirrorState;
      const { from, to } = state.selection;
      let anchorBlock: string | undefined;
      try { anchorBlock = editor.getTextCursorPosition().block.id; } catch { /* no text cursor */ }
      return { anchorBlock, from, to, text: reviewTextMap(state.doc, { from, to }).text, protectedContent: protectedBetween(editor, from, to) };
    },
    restoreSelection(selection) {
      if (!selection) return;
      const size = editor.prosemirrorState.doc.content.size;
      if (selection.from > size || selection.to > size) return;
      try { editor.transact(tr => { tr.setSelection(TextSelection.create(tr.doc, selection.from, selection.to)); tr.setMeta('addToHistory', false); }); } catch { /* not a text position any more */ }
    },
    scrollRatio() {
      const scroller = root.current?.closest<HTMLElement>('.zs-scroll');
      return scroller && scroller.scrollHeight > scroller.clientHeight ? scroller.scrollTop / (scroller.scrollHeight - scroller.clientHeight) : 0;
    },
    setScrollRatio(ratio) {
      const scroller = root.current?.closest<HTMLElement>('.zs-scroll');
      if (scroller) requestAnimationFrame(() => { scroller.scrollTop = ratio * (scroller.scrollHeight - scroller.clientHeight); });
    },
    scrollToBlock(blockId) {
      const element = root.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(blockId)}"]`);
      element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      element?.classList.add('zs-flash');
      setTimeout(() => element?.classList.remove('zs-flash'), 1400);
      try { if (editor.isEditable) editor.setTextCursorPosition(blockId, 'start'); } catch { /* a block without text */ }
    },
    replaceRange(range, text) {
      if (protectedBetween(editor, range.from, range.to)) throw new Error(tr('ai.protected'));
      const source = reviewTextMap(editor.prosemirrorState.doc, range);
      const oldLines = source.text.split('\n'), newLines = text.split('\n');
      if (oldLines.length === newLines.length) {
        // Word by word inside each paragraph: unchanged words keep their marks.
        const edits: Array<{ from: number; to: number; text: string }> = []; let lineOffset = 0;
        oldLines.forEach((line, index) => {
          const pieces = editorReviewDiff(line, newLines[index], true); let offset = 0;
          for (let i = 0; i < pieces.length; i++) {
            if (pieces[i].kind === 'same') { offset += pieces[i].value.length; continue; }
            const start = offset; let inserted = '';
            while (i < pieces.length && pieces[i].kind !== 'same') { if (pieces[i].kind === 'removed') offset += pieces[i].value.length; else inserted += pieces[i].value; i++; } i--;
            const from = start === line.length && start > 0 ? source.positions[lineOffset + start - 1] + 1 : source.positions[lineOffset + start];
            const to = offset > start ? source.positions[lineOffset + offset - 1] + 1 : from;
            edits.push({ from, to, text: inserted });
          }
          lineOffset += line.length + 1;
        });
        editor.transact(tr => { closeHistory(tr); for (const edit of edits.reverse()) tr.insertText(edit.text, edit.from, edit.to); });
      } else {
        editor.transact(tr => { closeHistory(tr); tr.insertText(text.replace(/\n+/g, ' '), range.from, range.to); });
      }
      notifyHistory();
    },
    setReview(next) {
      review.current = next;
      editor._tiptapEditor.view.dispatch(editor.prosemirrorState.tr.setMeta(editorReviewKey, next ?? null).setMeta('addToHistory', false));
    },
    undo() { editor.undo(); notifyHistory(); },
    redo() { editor.redo(); notifyHistory(); },
    updateInline(match, next) {
      const rewrite = (content: unknown): unknown => {
        if (!Array.isArray(content)) {
          const table = content as { type?: string; rows?: Array<{ cells: unknown[] }> } | undefined;
          if (table?.type === 'tableContent' && table.rows) return { ...table, rows: table.rows.map(row => ({ ...row, cells: row.cells.map(cell => Array.isArray(cell) ? rewrite(cell) : { ...(cell as object), content: rewrite((cell as { content?: unknown }).content) }) })) };
          return content;
        }
        return content.flatMap(item => {
          if (item?.type === 'link') return [{ ...item, content: rewrite(item.content) }];
          if (item && match(item as NativeInline)) { const replaced = next(item as NativeInline); return replaced ? [replaced] : []; }
          return [item];
        });
      };
      editor.transact(tr => closeHistory(tr));
      const visit = (blocks: typeof editor.document) => {
        for (const block of blocks) {
          const content = rewrite(block.content);
          if (JSON.stringify(content) !== JSON.stringify(block.content)) editor.updateBlock(block, { content } as never);
          visit(block.children);
        }
      };
      visit(editor.document);
      notifyHistory();
    },
    firstBlockId() { return editor.document[0]?.id ?? null; },
  }), [editor, read, originals]);

  const onDrop = (event: React.DragEvent) => {
    const data = event.dataTransfer;
    const types = [...data.types];
    if (!types.includes('zotero/annotation') && !types.includes('zotero/item')) return;
    event.preventDefault(); event.stopPropagation();
    if (!editor.isEditable) return;
    const position = editor.prosemirrorView.posAtCoords({ left: event.clientX, top: event.clientY });
    if (position) { editor.transact(tr => tr.setSelection(TextSelection.near(tr.doc.resolve(position.pos)))); placed.current = true; }
    const payloads: Array<Record<string, unknown>> = [];
    try {
      if (types.includes('zotero/annotation')) {
        for (const annotation of JSON.parse(data.getData('zotero/annotation')) as Array<{ libraryID: number; id: string }>) payloads.push({ kind: 'annotation', libraryID: annotation.libraryID, key: annotation.id });
      } else {
        for (const id of data.getData('zotero/item').split(',').map(Number).filter(Boolean)) payloads.push({ kind: 'item', id });
      }
    } catch { /* not Zotero data after all */ }
    if (payloads.length) callbacks.current.onDropPayloads(payloads);
  };

  return <div ref={root} className={`zs-editor${reading ? ' zs-editor--reading' : ''}`} data-doc={docKey}
    onDragOver={event => { const types = [...event.dataTransfer.types]; if (types.includes('zotero/annotation') || types.includes('zotero/item')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } }}
    onDropCapture={onDrop}
    onPointerDownCapture={() => { placed.current = true; }}
    onKeyDownCapture={() => { placed.current = true; }}
    onKeyDown={event => { const target = event.target as HTMLElement; if ((event.key === 'Enter' || event.key === ' ') && target.matches('[data-zs-citation],[data-zs-note],[data-zs-xref]')) { event.preventDefault(); target.click(); } }}
    onClickCapture={event => {
      const target = event.target as HTMLElement;
      const cite = target.closest<HTMLElement>('[data-zs-citation]');
      if (cite) { event.preventDefault(); event.stopPropagation(); if (editor.isEditable) callbacks.current.onCite(cite.dataset.zsCitation); return; }
      const note = target.closest<HTMLElement>('[data-zs-note]');
      if (note) { event.preventDefault(); event.stopPropagation(); callbacks.current.onFootnote(note.dataset.zsNote); return; }
      const xref = target.closest<HTMLElement>('[data-zs-xref]');
      if (xref) { event.preventDefault(); event.stopPropagation(); const id = xref.dataset.zsXref ?? ''; const element = root.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`); element?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
      const annotation = target.closest<HTMLElement>('[data-zs-annotation]');
      if (annotation && (event.metaKey || event.ctrlKey || !editor.isEditable || target.closest('.zs-image'))) { event.preventDefault(); event.stopPropagation(); callbacks.current.onOpenAnnotation(annotation.dataset.zsAnnotation ?? ''); return; }
      const anchor = target.closest<HTMLAnchorElement>('a[href]');
      if (anchor && (event.metaKey || event.ctrlKey || !editor.isEditable)) { event.preventDefault(); event.stopPropagation(); openLink(anchor.getAttribute('href') ?? ''); }
    }}
    onDoubleClick={event => { const annotation = (event.target as HTMLElement).closest<HTMLElement>('[data-zs-annotation]'); if (annotation) { event.preventDefault(); callbacks.current.onOpenAnnotation(annotation.dataset.zsAnnotation ?? ''); } }}>
    <RenderContext.Provider value={renderInfo}>
      <BlockNoteView editor={editor as never} editable={editable && !reading} theme={prefersDark() ? 'dark' : 'light'} formattingToolbar={false} sideMenu={false} slashMenu={false} filePanel={false} tableHandles={false}
        onSelectionChange={() => callbacks.current.onSelectionChange?.()}
        onChange={() => { callbacks.current.onChange(read()); notifyHistory(); }}>
        <FormattingToolbarController formattingToolbar={SelectionToolbar} floatingUIOptions={{ elementProps: { style: { zIndex: 40 } } }} />
        {editable && !reading && <FilePanelController floatingUIOptions={editorInsertMenuOptions} />}
        {editable && !reading && <SideMenuController sideMenu={InsertSideMenu} floatingUIOptions={editorSideMenuOptions} />}
        {editable && !reading && <TableHandlesController />}
        {editable && !reading && <EditorInsertController ref={insertController} items={insertItems} />}
      </BlockNoteView>
    </RenderContext.Provider>
  </div>;
});
Editor.displayName = 'NotepadEditor';

export function prefersDark(): boolean {
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches; } catch { return false; }
}

/** Links inside notes: Zotero's own protocol is handled in Zotero, the web in the browser. */
export function openLink(href: string) {
  const zotero = (globalThis as any).Zotero;
  if (!href || !zotero) return;
  const select = /^zotero:\/\/select\/(?:library|groups\/(\d+))\/items\/([A-Z0-9]{8})/.exec(href);
  if (select) {
    const libraryID = select[1] ? zotero.Groups.getLibraryIDFromGroupID(Number(select[1])) : zotero.Libraries.userLibraryID;
    const item = zotero.Items.getByLibraryAndKey(libraryID, select[2]);
    const win = zotero.getMainWindow();
    if (item && win) { win.ZoteroPane.selectItem(item.id); win.focus(); }
    return;
  }
  const pdf = /^zotero:\/\/open-pdf\/(?:library|groups\/(\d+))\/items\/([A-Z0-9]{8})(?:\?page=(\d+))?/.exec(href);
  if (pdf) {
    const libraryID = pdf[1] ? zotero.Groups.getLibraryIDFromGroupID(Number(pdf[1])) : zotero.Libraries.userLibraryID;
    const item = zotero.Items.getByLibraryAndKey(libraryID, pdf[2]);
    if (item) void zotero.Reader.open(item.id, pdf[3] ? { pageIndex: Number(pdf[3]) - 1 } : undefined);
    return;
  }
  if (/^(https?|mailto):/i.test(href)) zotero.launchURL(href);
}
