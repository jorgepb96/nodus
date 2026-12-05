// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * One open document: header, editor (or Markdown, or reading view), status,
 * autosave and the safety around it — the single-writer link between the
 * sidebar and the window, external changes, conflicts and crash recovery.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { NativeBlock, NativeInline } from '@shared/blockNoteDocument';
import { isNoteDoc, service, Z, type AcademicSettings, type AdvancedDoc, type CitationItemData, type HandoffState, type NotepadEvent } from './host';
import { ConflictError, citationOccurrences, countWords, crossTargets, inlineText, loadDocument, mergeCitationItems, newId, numberNotes, parseHTML, saveDocument, type OpenDocument } from './documents';
import { noteHtmlToBlocks, type NoteFootnote } from './noteHtml';
import { blocksToMarkdown, markdownLosses, markdownToBlocks } from './markdown';
import { Editor, type EditorHandle } from './Editor';
import type { RenderInfo } from './schema';
import { defaultLocale, defaultStyleId, formatDocument, styleInfo, parseCitation, storeItems, zoteroFormat, htmlToText, type ZoteroCitation } from './citations';
import { CitationDialog, FootnoteDialog, CrossReferenceDialog, ReferencePicker } from './dialogs';
import { linkedReferences, relate, relatedReferences, unrelate } from './links';
import { referenceLabel } from './library';
import { Panel, type PanelId } from './Panels';
import { Icon } from './shim/ui';
import { tr } from './strings';
import { Confirm, ErrorBoundary, IconButton, Prompt, Segmented, useMenu, useToast, type MenuItem } from './ui';
import * as actions from './actions';
import { dataUrlBytes } from './images';

export type Mode = 'editor' | 'markdown' | 'reading';
export interface DocumentHandle {
  docId: string;
  receive(event: NotepadEvent): void;
  flush(): Promise<boolean>;
  handoff(): HandoffState;
  insertHtml(html: string, citationItems: CitationItemData[]): Promise<void>;
  title(): string;
}
export interface DocumentViewProps {
  docId: string;
  viewId: string;
  layout: 'sidebar' | 'window';
  initial?: HandoffState | null;
  panel: PanelId | null;
  onPanel(panel: PanelId | null): void;
  panelSlot?: HTMLElement | null;
  focus?: boolean;
  onBack?(): void;
  onExpand?(state: HandoffState): void;
  onToSidebar?(state: HandoffState): void;
  onOpenDoc(docId: string): void;
  onExport(docId: string, context?: ExportContext): void;
  onTitle?(title: string): void;
  onClosed?(): void;
  onPickReference(): Promise<any>;
  onPickDocument(title: string): Promise<string | null>;
}
export interface ExportContext { blocks: NativeBlock[]; notes: Record<string, NoteFootnote>; citationItems: CitationItemData[]; title: string; academic: AcademicSettings; kind: 'note' | 'doc'; libraryID: number | null }

type Status = 'saved' | 'saving' | 'dirty' | 'error' | 'readonly' | 'follower';
const SAVE_DELAY = 1200;
const DRAFT_DELAY = 400;

export const DocumentView = forwardRef<DocumentHandle, DocumentViewProps>((props, ref) => {
  const { docId, viewId, layout, panel, onPanel } = props;
  const [open, setOpen] = useState<OpenDocument | null>(null);
  const [failed, setFailed] = useState('');
  const [blocks, setBlocks] = useState<NativeBlock[]>([]);
  const [notes, setNotes] = useState<Record<string, NoteFootnote>>({});
  const [citationItems, setCitationItems] = useState<CitationItemData[]>([]);
  const [mode, setMode] = useState<Mode>((props.initial?.mode as Mode) ?? 'editor');
  const [markdown, setMarkdown] = useState('');
  const [status, setStatus] = useState<Status>('saved');
  const [writer, setWriter] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ time: number; blocks: NativeBlock[]; notes: Record<string, NoteFootnote> } | null>(null);
  const [dialog, setDialog] = useState<null | { kind: 'cite'; payload?: string } | { kind: 'note'; noteId: string; created?: boolean } | { kind: 'xref' } | { kind: 'loss'; list: string[] } | { kind: 'rename' } | { kind: 'delete' } | { kind: 'link' }>(null);
  const [linkTick, setLinkTick] = useState(0);
  const [editorKey, setEditorKey] = useState(0);
  const [history, setHistoryState] = useState({ canUndo: false, canRedo: false });
  const [academic, setAcademic] = useState<AcademicSettings>({});
  const [comments, setComments] = useState<AdvancedDoc['comments']>([]);
  const [selectionTick, setSelectionTick] = useState(0);
  const editor = useRef<EditorHandle>(null);
  const state = useRef({ open: null as OpenDocument | null, blocks: [] as NativeBlock[], notes: {} as Record<string, NoteFootnote>, citationItems: [] as CitationItemData[], dirty: false, saving: null as Promise<boolean> | null, again: false, writer: false, mode: 'editor' as Mode, markdown: '', academic: {} as AcademicSettings, comments: [] as AdvancedDoc['comments'], lastSnapshot: 0 });
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const draftTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const liveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const toast = useToast();
  const menu = useMenu();
  state.current.writer = writer; state.current.mode = mode; state.current.academic = academic; state.current.comments = comments;

  // ------------------------------------------------------------ loading

  const load = useCallback(async (reason: 'open' | 'reload' = 'open') => {
    try {
      const doc = await loadDocument(docId);
      state.current.open = doc;
      state.current.blocks = doc.blocks; state.current.notes = doc.notes; state.current.citationItems = doc.meta.citationItems;
      state.current.dirty = false;
      setOpen(doc); setBlocks(doc.blocks); setNotes(doc.notes); setCitationItems(doc.meta.citationItems);
      setAcademic(doc.advanced?.academic ?? {}); setComments(doc.advanced?.comments ?? []);
      setEditorKey(key => key + 1);
      setConflict(null);
      if (reason === 'open') {
        const saved = await service().readDraft(docId);
        if (saved && saved.time > doc.modified + 1000 && !doc.readOnly) setDraft({ time: saved.time, blocks: saved.blocks, notes: saved.notes ?? {} });
        else if (saved) await service().clearDraft(docId);
        if (doc.kind === 'doc') {
          const inbox = await service().takeInbox(docId);
          for (const entry of inbox) await insertHtmlRef.current(entry.html, entry.citationItems);
        }
      }
      props.onTitle?.(doc.title);
      return doc;
    } catch (error) { setFailed(String((error as Error)?.message ?? error)); return null; }
  }, [docId]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const doc = await load('open');
      if (!alive || !doc) return;
      if (doc.readOnly) { setStatus('readonly'); return; }
      const claim = service().acquire(docId, viewId);
      setWriter(claim.ok); state.current.writer = claim.ok;
      setStatus(claim.ok ? 'saved' : 'follower');
      service().setActive(viewId, docId, doc.title || tr('card.untitled'), doc.kind);
      if (props.initial) requestAnimationFrame(() => {
        if (props.initial?.selection) editor.current?.restoreSelection(props.initial.selection);
        if (props.initial?.scrollRatio) editor.current?.setScrollRatio(props.initial.scrollRatio);
        if (props.initial?.blocks && props.initial.dirty) { editor.current?.replaceAll(props.initial.blocks as NativeBlock[]); changed(props.initial.blocks as NativeBlock[]); }
        editor.current?.focus();
      });
    })();
    return () => {
      alive = false;
      void flushRef.current().finally(() => service().release(docId, viewId));
      service().setActive(viewId, null);
    };
  }, [docId]);

  // ------------------------------------------------------------ saving

  const save = useCallback(async (options: { force?: boolean } = {}): Promise<boolean> => {
    const s = state.current;
    if (!s.open || s.open.readOnly || !s.writer) return true;
    if (s.saving) { s.again = true; return s.saving; }
    if (!s.dirty && !options.force) return true;
    clearTimeout(saveTimer.current);
    setStatus('saving');
    const run = (async () => {
      try {
        const snapshot = Date.now() - s.lastSnapshot > 10 * 60 * 1000;
        const opened = { ...s.open!, meta: { ...s.open!.meta, citationItems: s.citationItems } };
        s.dirty = false;
        const next = await saveDocument(opened, s.blocks, s.notes, { force: options.force, snapshot, extra: s.open!.kind === 'doc' ? { academic: s.academic, comments: s.comments } : undefined });
        if (snapshot) s.lastSnapshot = Date.now();
        s.open = next;
        setOpen(next);
        props.onTitle?.(next.title);
        await service().clearDraft(docId);
        setStatus(s.dirty ? 'dirty' : 'saved');
        return true;
      } catch (error) {
        s.dirty = true;
        if (error instanceof ConflictError) { setConflict(error.current); setStatus('dirty'); return false; }
        setStatus('error');
        toast(tr('status.error') + ': ' + String((error as Error)?.message ?? error));
        return false;
      } finally {
        s.saving = null;
        if (s.again) { s.again = false; void save(); }
      }
    })();
    s.saving = run;
    return run;
  }, [docId]);
  const flush = useCallback(async () => {
    clearTimeout(saveTimer.current);
    if (state.current.mode === 'markdown') applyMarkdown(state.current.markdown, false);
    return save();
  }, [save]);
  const flushRef = useRef(flush); flushRef.current = flush;

  const changed = useCallback((next: NativeBlock[], nextNotes?: Record<string, NoteFootnote>) => {
    const s = state.current;
    if (!s.writer || !s.open || s.open.readOnly) return;
    s.blocks = next; if (nextNotes) s.notes = nextNotes;
    s.dirty = true;
    setBlocks(next); if (nextNotes) setNotes(nextNotes);
    setStatus('dirty');
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { void save(); }, SAVE_DELAY);
    clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => { void service().writeDraft(docId, { blocks: s.blocks, notes: s.notes }); }, DRAFT_DELAY);
    clearTimeout(liveTimer.current);
    liveTimer.current = setTimeout(() => service().publishLive(docId, viewId, { blocks: s.blocks, notes: s.notes, citationItems: s.citationItems }), 300);
  }, [docId, save]);
  const setNotesAndSave = (next: Record<string, NoteFootnote>) => { changed(state.current.blocks, next); };
  const setCitationStore = (next: CitationItemData[]) => { state.current.citationItems = next; setCitationItems(next); };

  // ------------------------------------------------------------ markdown mode

  const applyMarkdown = (text: string, toEditor: boolean) => {
    const next = markdownToBlocks(text, state.current.blocks);
    if (JSON.stringify(next) !== JSON.stringify(state.current.blocks)) changed(next);
    if (toEditor) editor.current?.replaceAll(next);
  };
  const switchMode = (next: Mode, confirmed = false) => {
    if (next === mode) return;
    if (next === 'markdown' && !confirmed) {
      const losses = markdownLosses(state.current.blocks);
      if (losses.length) { setDialog({ kind: 'loss', list: losses }); return; }
    }
    if (mode === 'markdown') applyMarkdown(state.current.markdown, true);
    if (next === 'markdown') { const text = blocksToMarkdown(state.current.blocks); state.current.markdown = text; setMarkdown(text); }
    setMode(next);
  };
  const markdownTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // ------------------------------------------------------------ inserting

  const insertHtml = useCallback(async (html: string, incoming: CitationItemData[]) => {
    const s = state.current;
    if (!s.open) return;
    let source = html;
    // Images from annotations arrive as data: URLs; a note stores them as embedded-image attachments.
    if (/<img[^>]+src="data:/.test(source)) {
      const doc = parseHTML(`<body>${source}</body>`);
      if (s.open.kind === 'note') {
        const item = service().noteFromDocId(docId);
        if (item) await service().embedImages(item, doc);
      } else {
        for (const img of [...doc.querySelectorAll('img[src^="data:"]')]) {
          const { bytes, mime } = await dataUrlBytes(img.getAttribute('src')!);
          const name = await service().saveAsset(bytes, mime.split('/')[1] || 'png');
          img.setAttribute('src', `nodus-notepad-asset:${name}`);
        }
      }
      source = doc.body.innerHTML;
    }
    const parsed = noteHtmlToBlocks(source, { parseHTML, newId });
    if (incoming.length) setCitationStore(mergeCitationItems(s.citationItems, incoming));
    if (parsed.meta.citationItems.length) setCitationStore(mergeCitationItems(state.current.citationItems, parsed.meta.citationItems));
    if (Object.keys(parsed.notes).length) state.current.notes = { ...state.current.notes, ...parsed.notes };
    if (state.current.mode === 'markdown') {
      const next = [...state.current.blocks, ...parsed.blocks];
      changed(next); const text = blocksToMarkdown(next); state.current.markdown = text; setMarkdown(text); return;
    }
    const single = parsed.blocks.length === 1 && parsed.blocks[0].type === 'paragraph' && !(parsed.blocks[0].children ?? []).length;
    const handle = editor.current;
    if (!handle) return;
    if (single && handle.inlineTarget() && Array.isArray(parsed.blocks[0].content) && parsed.blocks[0].content.length) handle.insertInline(parsed.blocks[0].content as NativeInline[]);
    else handle.insertBlocks(parsed.blocks);
  }, [docId, changed]);
  const insertHtmlRef = useRef(insertHtml); insertHtmlRef.current = insertHtml;

  const insertPayloads = async (payloads: Array<Record<string, unknown>>, mode = service().getSettings().lastMode || 'fragmentCite') => {
    try {
      const { html, citationItems: items } = await service().contentFor(payloads as never, mode);
      if (html) await insertHtml(html, items);
    } catch (error) { toast(tr('error.generic', { error: String((error as Error)?.message ?? error) })); }
  };

  // ------------------------------------------------------------ events from the service

  const handoffState = (): HandoffState => {
    const selection = editor.current?.selection();
    return { docId, mode: state.current.mode, selection: selection ? { anchorBlock: selection.anchorBlock, from: selection.from, to: selection.to } : null, scrollRatio: editor.current?.scrollRatio() ?? 0, blocks: state.current.blocks, notes: state.current.notes, dirty: state.current.dirty };
  };

  useImperativeHandle(ref, () => ({
    docId,
    flush,
    title: () => state.current.open?.title ?? '',
    insertHtml,
    handoff: handoffState,
    receive(event) {
      if (event.kind === 'insert' && event.docId === docId) void insertHtml(event.html, event.citationItems ?? []);
      else if (event.kind === 'live' && event.docId === docId && !state.current.writer) {
        state.current.blocks = event.state.blocks; state.current.notes = event.state.notes ?? {};
        setBlocks(event.state.blocks); setNotes(event.state.notes ?? {});
        if (event.state.citationItems) setCitationStore(event.state.citationItems);
        editor.current?.replaceAll(event.state.blocks, { history: false });
      } else if (event.kind === 'revoke' && event.docId === docId) {
        void flush().then(() => { state.current.writer = false; setWriter(false); setStatus('follower'); });
      } else if (event.kind === 'released' && event.docId === docId && !state.current.writer && state.current.open && !state.current.open.readOnly) {
        const claim = service().acquire(docId, viewId);
        if (claim.ok) { state.current.writer = true; setWriter(true); void load('reload').then(() => setStatus('saved')); }
      } else if (event.kind === 'items' && isNoteDoc(docId)) {
        const item = service().noteFromDocId(docId);
        if (!item || !event.ids.includes(item.id)) return;
        if (event.event === 'delete' || event.event === 'trash') { void load('reload'); return; }
        const current = item.getNote();
        const open = state.current.open;
        if (!open || current === open.baseHtml) return;
        if (state.current.saving) return;
        if (!state.current.dirty) {
          void service().addHistory(docId, { kind: 'note', html: open.baseHtml, reason: 'external', title: open.title });
          void load('reload').then(() => toast(tr('external.reloaded')));
        } else setConflict(current);
      }
    },
  }), [docId, flush, insertHtml, load]);

  // ------------------------------------------------------------ academic rendering

  const isDoc = open?.kind === 'doc';
  const styleId = isDoc ? academic.styleId || defaultStyleId() : '';
  const citationsAsNotes = isDoc && (academic.placement === 'note' || (academic.placement !== 'in-text' && Boolean(styleInfo(styleId)?.note)));
  const occurrences = useMemo(() => citationOccurrences(blocks, notes, citationsAsNotes), [blocks, notes, citationsAsNotes]);
  const occurrenceKey = JSON.stringify(occurrences);
  const formatted = useMemo(() => {
    if (!isDoc || !occurrences.length) return null;
    try { return formatDocument(occurrences, citationItems, styleId, academic.locale || defaultLocale()); } catch { return null; }
  }, [isDoc, occurrenceKey, citationItems, styleId, academic.locale]);
  const numbering = useMemo(() => numberNotes(blocks, notes), [blocks, notes]);
  const targets = useMemo(() => crossTargets(blocks, !isDoc), [blocks, isDoc]);
  const renderInfo = useMemo<RenderInfo>(() => {
    const citations = new Map<string, string>();
    if (formatted) {
      if (citationsAsNotes) occurrences.forEach(occurrence => { if (!citations.has(occurrence.payload)) citations.set(occurrence.payload, `<sup>${occurrence.noteIndex}</sup>`); });
      else for (const [payload, text] of formatted.citations) citations.set(payload, text);
    }
    return { citations, notes: numbering.notes, targets: new Map(targets.map(target => [target.id, target.label])), libraryID: open?.libraryID ?? null };
  }, [formatted, numbering, targets, open?.libraryID, citationsAsNotes]);
  const counts = useMemo(() => countWords(blocks), [blocks]);

  // ------------------------------------------------------------ dialogs' actions

  const applyCitation = (citation: ZoteroCitation, previous?: string) => {
    const store = storeItems(state.current.citationItems, citation);
    setCitationStore(store);
    const payload = JSON.stringify(citation);
    const html = zoteroFormat(citation, store);
    const inline: NativeInline = { type: 'nodusCitation', props: { payload, label: htmlToText(html), html: isDoc ? '' : html, zotero: 'true' } } as NativeInline;
    if (previous) editor.current?.updateInline(item => item.type === 'nodusCitation' && item.props?.payload === previous, () => inline);
    else editor.current?.insertInline([inline]);
  };
  const removeCitation = (payload: string) => editor.current?.updateInline(item => item.type === 'nodusCitation' && item.props?.payload === payload, () => null);
  const openFootnote = (noteId?: string, placement: 'footnote' | 'endnote' = 'footnote') => {
    if (noteId) { setDialog({ kind: 'note', noteId }); return; }
    if (state.current.mode !== 'editor') switchMode('editor');
    const id = newId();
    state.current.notes = { ...state.current.notes, [id]: { blocks: [], placement } };
    setNotes(state.current.notes);
    editor.current?.insertInline([{ type: 'nodusFootnote', props: { noteId: id, label: '' } } as NativeInline]);
    setDialog({ kind: 'note', noteId: id, created: true });
  };
  const addComment = () => {
    const selection = editor.current?.selection();
    if (!selection || !selection.text.trim()) { toast(tr('ai.selectFirst')); return; }
    onPanel('comments');
    window.dispatchEvent(new CustomEvent('zs-new-comment', { detail: { blockId: selection.anchorBlock ?? '', quote: selection.text.slice(0, 300) } }));
  };
  const updateComments = (next: AdvancedDoc['comments']) => { state.current.comments = next; setComments(next); state.current.dirty = true; changed(state.current.blocks); };
  const updateAcademic = (next: AcademicSettings) => { state.current.academic = next; setAcademic(next); changed(state.current.blocks); };
  const insertBibliography = () => {
    const formattedBib = formatDocument(occurrences, state.current.citationItems, academic.styleId || defaultStyleId(), academic.locale || defaultLocale());
    if (!formattedBib.bibliographyEntries.length) { toast(tr('bib.empty')); return; }
    const html = `<h2>${tr('bib.heading')}</h2>` + formattedBib.bibliographyEntries.map(entry => `<p>${entry.replace(/^\s*<div[^>]*>|<\/div>\s*$/g, '')}</p>`).join('');
    void insertHtml(html, []);
  };
  const uploadFile = async (file: File): Promise<string> => {
    const s = state.current;
    if (s.open?.kind === 'note') {
      const item = service().noteFromDocId(docId);
      const attachment = await Z().Attachments.importEmbeddedImage({ blob: file, parentItemID: item.id });
      return `nodus-zotero-image:${item.libraryID}/${attachment.key}`;
    }
    const name = await service().saveAsset(new Uint8Array(await file.arrayBuffer()), (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg'));
    return `nodus-notepad-asset:${name}`;
  };
  const openAnnotation = (raw: string) => {
    try {
      const data = JSON.parse(decodeURIComponent(raw));
      void service().openSource({ attachmentURI: data.attachmentURI, annotationKey: data.annotationKey, position: data.position, pageLabel: data.pageLabel }).then(ok => { if (!ok) toast(tr('annotation.missing')); });
    } catch { toast(tr('annotation.missing')); }
  };
  const exportContext = (): ExportContext => ({ blocks: state.current.blocks, notes: state.current.notes, citationItems: state.current.citationItems, title: state.current.open?.title ?? '', academic: state.current.academic, kind: state.current.open?.kind ?? 'note', libraryID: state.current.open?.libraryID ?? null });

  // ------------------------------------------------------------ conflict and recovery

  const resolveConflict = async (choice: 'reload' | 'mine' | 'copy') => {
    const s = state.current;
    if (choice === 'reload') { if (s.open) await service().addHistory(docId, { kind: 'note', html: '', reason: 'conflict', title: s.open.title, blocks: s.blocks }); await load('reload'); setStatus('saved'); return; }
    if (choice === 'mine') { setConflict(null); s.dirty = true; await save({ force: true }); return; }
    const item = service().noteFromDocId(docId);
    const id = await actions.createNote({ parentID: item?.parentID ?? null, libraryID: item?.libraryID ?? null });
    const copy = await loadDocument(id);
    await saveDocument({ ...copy, meta: { ...copy.meta, citationItems: s.citationItems } }, s.blocks, s.notes, { force: true });
    await load('reload'); setStatus('saved');
    props.onOpenDoc(id);
  };
  const recover = (restore: boolean) => {
    const saved = draft; setDraft(null);
    if (restore && saved) { editor.current?.replaceAll(saved.blocks); changed(saved.blocks, saved.notes); }
    else void service().clearDraft(docId);
  };

  // ------------------------------------------------------------ header

  const pinned = service().getPinned();
  const isPinned = pinned?.docId === docId;
  const moreMenu = (event: React.MouseEvent) => {
    const items: MenuItem[] = [
      { label: tr('tool.cite'), icon: 'quote', run: () => setDialog({ kind: 'cite' }), disabled: !writer },
      { label: tr('tool.footnote'), icon: 'footnote', run: () => openFootnote(undefined, 'footnote'), disabled: !writer },
      { label: tr('tool.xref'), icon: 'link', run: () => setDialog({ kind: 'xref' }), disabled: !writer },
      { label: tr('bib.insert'), icon: 'book', run: insertBibliography, disabled: !writer },
      { separator: true, label: '' },
      ...(layout === 'sidebar' ? ([['sources', 'tool.sources', 'highlighter'], ['outline', 'tool.outline', 'outline'], ['find', 'tool.find', 'search'], ['history', 'tool.history', 'history'], ['ai', 'tool.ai', 'sparkles'], ['style', 'tool.settings', 'sliders']] as const).map(([id, label, icon]) => ({ label: tr(label), icon, run: () => onPanel(id) })) : []),
      ...(layout === 'sidebar' && isDoc ? [{ label: tr('tool.comments'), icon: 'comment', run: () => onPanel('comments') }, { label: tr('tool.manuscript'), icon: 'layers', run: () => onPanel('manuscript') }] : []),
      { separator: true, label: '' },
      { label: isPinned ? tr('act.unpin') : tr('act.pin'), icon: 'pin', run: () => { service().setPinned(isPinned ? null : { docId, title: open?.title ?? '' }); toast(isPinned ? tr('toast.unpinned') : tr('toast.pinned', { title: open?.title || tr('card.untitled') })); } },
      { label: tr('act.rename'), icon: 'pencil', run: () => setDialog({ kind: 'rename' }), disabled: Boolean(open?.readOnly) },
      { label: tr('act.duplicate'), icon: 'copy', run: () => void flush().then(() => actions.duplicate(docId)).then(id => props.onOpenDoc(id)) },
      { label: tr('act.export'), icon: 'download', run: () => void flush().then(() => props.onExport(docId, exportContext())) },
      open?.kind === 'note' ? { label: tr('act.openZotero'), icon: 'external', run: () => void flush().then(() => actions.openInZotero(docId)) } : null,
      open?.parentItemID ? { label: tr('act.showItem'), icon: 'library', run: () => actions.showInLibrary(open.parentItemID) } : null,
      open?.kind === 'note' ? { label: tr('act.convertDoc'), icon: 'layers', run: () => void flush().then(() => actions.convertToAdvanced(docId)).then(id => props.onOpenDoc(id)) } : { label: tr('act.convertNote'), icon: 'notes', run: () => void flush().then(() => actions.convertToNote(docId, null)).then(id => { toast(tr('convert.done', { title: actions.titleOf(id) })); props.onOpenDoc(id); }) },
      { separator: true, label: '' },
      { label: open?.kind === 'note' ? tr('act.trash') : tr('act.delete'), icon: 'trash', danger: true, run: () => setDialog({ kind: 'delete' }) },
    ].filter(Boolean) as MenuItem[];
    menu(items, event);
  };

  if (failed) return <div className="zs-doc zs-doc--failed"><p>{tr('editor.failed')}</p><code>{failed}</code>{props.onBack && <button type="button" className="zs-btn" onClick={props.onBack}>{tr('act.back')}</button>}</div>;
  if (!open) return <div className="zs-doc zs-loading">{tr('editor.loading')}</div>;
  if (open.readOnly === 'missing') return <div className="zs-doc zs-doc--failed"><p>{tr('editor.missing')}</p>{props.onBack && <button type="button" className="zs-btn" onClick={props.onBack}>{tr('act.back')}</button>}</div>;

  const editable = writer && !open.readOnly;
  const statusText = status === 'saving' ? tr('status.saving') : status === 'dirty' ? tr('status.unsaved') : status === 'error' ? tr('status.error') : status === 'readonly' ? tr('status.readonly') : status === 'follower' ? tr('status.otherView') : tr('status.saved');
  const title = open.title || tr('card.untitled');
  const panelContent = panel && <Panel id={panel} layout={layout} onClose={() => onPanel(null)}
    doc={{ docId, kind: open.kind, title, blocks, notes, citationItems, academic, comments, libraryID: open.libraryID, parentItemID: open.parentItemID, editable, formatted, targets, selectionTick }}
    editor={editor} onInsertPayloads={insertPayloads} onInsertHtml={html => insertHtml(html, [])} onAcademic={updateAcademic} onComments={updateComments}
    onRestore={async entry => {
      const s = state.current;
      await service().addHistory(docId, s.open?.kind === 'note' ? { kind: 'note', html: s.open.baseHtml, reason: 'restore', title } : { kind: 'doc', doc: s.open?.advanced, reason: 'restore', title });
      let restored: NativeBlock[] = [], restoredNotes: Record<string, NoteFootnote> = {};
      if (entry.html) { const parsed = noteHtmlToBlocks(entry.html, { parseHTML, newId }); restored = parsed.blocks; restoredNotes = parsed.notes; setCitationStore(mergeCitationItems(s.citationItems, parsed.meta.citationItems)); }
      else if (entry.doc) { restored = entry.doc.blocks; restoredNotes = entry.doc.notes ?? {}; }
      else if (entry.blocks) restored = entry.blocks;
      editor.current?.replaceAll(restored); changed(restored, restoredNotes); toast(tr('hist.restored'));
    }}
    onOpenDoc={props.onOpenDoc} onPickDocument={props.onPickDocument} onExport={(context) => props.onExport(docId, context ?? exportContext())} exportContext={exportContext} onSave={() => flush()}
  />;

  return <div className={`zs-doc zs-doc--${layout}${props.focus ? ' zs-doc--focus' : ''}`}>
    <header className="zs-doc-head">
      {props.onBack && <IconButton icon="chevron-left" label={tr('act.back')} onClick={() => { void flush(); props.onBack!(); }} />}
      <button type="button" className="zs-doc-title" title={title} onDoubleClick={() => !open.readOnly && setDialog({ kind: 'rename' })}>
        <Icon name={open.kind === 'doc' ? 'layers' : 'notes'} size={14} />
        <span>{title}</span>
        {isPinned && <Icon name="pin" size={12} className="zs-pin" />}
      </button>
      <Segmented compact value={mode} label={tr('mode.editor')} onChange={value => switchMode(value)} options={[{ value: 'editor', label: tr('mode.editor'), icon: 'pencil' }, { value: 'markdown', label: tr('mode.markdown'), icon: 'markdown' }, { value: 'reading', label: tr('mode.reading'), icon: 'bookOpen' }]} />
      {layout === 'sidebar' && <IconButton icon="maximize" label={tr('act.expand')} onClick={() => void flush().then(() => props.onExpand?.(handoffState()))} />}
      {layout === 'window' && props.onToSidebar && <IconButton icon="sidebar" label={tr('act.toSidebar')} onClick={() => void flush().then(() => props.onToSidebar?.(handoffState()))} />}
      <IconButton icon="more" label={tr('act.more')} onClick={moreMenu} />
    </header>
    <LinkedReferences docId={docId} open={open} editable={Boolean(editable)} tick={linkTick} onAdd={() => setDialog({ kind: 'link' })}
      onRemove={async item => {
        if (open.kind === 'note') { const note = actions.noteItemOf(docId); if (note) await unrelate(note, item); }
        else { const advanced = state.current.open?.advanced; if (advanced) { state.current.open = { ...state.current.open!, advanced: { ...advanced, links: (advanced.links ?? []).filter(link => !(link.libraryID === item.libraryID && link.key === item.key)) } }; setOpen(state.current.open); await save({ force: true }); } }
        setLinkTick(tick => tick + 1);
      }} />
    {open.readOnly && <div className="zs-banner zs-banner--info">
      <Icon name="lock" size={14} /><div><b>{tr('protect.title')}</b><p>{open.readOnly === 'schema' ? tr('protect.schema') : open.readOnly === 'roundtrip' ? tr('protect.roundtrip') : tr('status.readonly')}</p>
        <div className="zs-row">{open.kind === 'note' && <button type="button" className="zs-btn" onClick={() => actions.openInZotero(docId)}>{tr('act.openZotero')}</button>}
          {open.readOnly === 'roundtrip' && <button type="button" className="zs-btn zs-btn--primary" onClick={() => void actions.duplicate(docId).then(props.onOpenDoc)}>{tr('protect.editCopy')}</button>}</div></div>
    </div>}
    {status === 'follower' && <div className="zs-banner"><Icon name="info" size={14} /><span>{tr('status.otherView')}</span>
      <button type="button" className="zs-btn" onClick={() => { const claim = service().acquire(docId, viewId, { force: true }); if (claim.ok) { state.current.writer = true; setWriter(true); setStatus('saved'); void load('reload'); } }}>{tr('mode.editor')}</button></div>}
    {conflict != null && <div className="zs-banner zs-banner--warn"><Icon name="alert" size={14} /><div><b>{tr('conflict.title')}</b><p>{tr('conflict.body')}</p>
      <div className="zs-row zs-wrap"><button type="button" className="zs-btn" onClick={() => void resolveConflict('reload')}>{tr('conflict.reload')}</button><button type="button" className="zs-btn" onClick={() => void resolveConflict('copy')}>{tr('conflict.copy')}</button><button type="button" className="zs-btn zs-btn--primary" onClick={() => void resolveConflict('mine')}>{tr('conflict.keepMine')}</button></div></div></div>}
    {draft && <div className="zs-banner zs-banner--warn"><Icon name="history" size={14} /><div><b>{tr('recover.title')}</b><p>{tr('recover.body', { time: new Date(draft.time).toLocaleString() })}</p>
      <div className="zs-row"><button type="button" className="zs-btn" onClick={() => recover(false)}>{tr('recover.discard')}</button><button type="button" className="zs-btn zs-btn--primary" onClick={() => recover(true)}>{tr('recover.restore')}</button></div></div></div>}
    <div className="zs-doc-body">
      <ErrorBoundary key={`${docId}:${editorKey}:${mode}`} onError={error => { try { (globalThis as any).Zotero?.logError?.(error); } catch (e) { /* no logger */ } }}
        fallback={(error, reset) => <div className="zs-doc zs-doc--failed" role="alert">
          <p>{tr('editor.failed')}</p>
          <code>{String(error?.message || error)}</code>
          {error?.stack && <pre className="zs-error-stack">{String(error.stack).split('\n').slice(0, 8).join('\n')}</pre>}
          <div className="zs-row">
            <button type="button" className="zs-btn zs-btn--primary" onClick={() => { reset(); try { switchMode('editor'); } catch (e) { setMode('editor'); } }}>{tr('mode.editor')}</button>
            {props.onBack && <button type="button" className="zs-btn" onClick={props.onBack}>{tr('act.back')}</button>}
          </div>
        </div>}>
      <div className="zs-scroll">
        <div className="zs-page" style={{ display: mode === 'markdown' ? 'none' : undefined }}>
          {open.kind === 'doc' && mode === 'reading' && <h1 className="zs-reading-title">{title}</h1>}
          <Editor key={`${docId}:${editorKey}`} ref={editor} docKey={`${docId}:${editorKey}`} initial={state.current.blocks} editable={editable} reading={mode === 'reading'} renderInfo={renderInfo}
            academic={{ footnotes: true, crossReferences: true, comments: Boolean(isDoc), bibliography: true }}
            onChange={next => changed(next)} onCite={payload => editable && setDialog({ kind: 'cite', payload })} onFootnote={openFootnote} onCrossReference={() => setDialog({ kind: 'xref' })}
            onComment={isDoc ? addComment : undefined} onBibliography={insertBibliography} onOpenAnnotation={openAnnotation} onDropPayloads={payloads => void insertPayloads(payloads)} uploadFile={uploadFile}
            onHistory={setHistoryState} onSelectionChange={() => setSelectionTick(tick => tick + 1)} />
          <NotesList notes={notes} order={numbering.order} numbers={numbering.notes} onOpen={noteId => setDialog({ kind: 'note', noteId })} />
          {isDoc && academic.bibliography !== false && formatted?.bibliography && <section className="zs-bibliography"><h2>{academic.bibliographyTitle || tr('bib.heading')}</h2><div dangerouslySetInnerHTML={{ __html: sanitizeBib(formatted.bibliography) }} /></section>}
        </div>
        {mode === 'markdown' && <textarea className="zs-markdown" value={markdown} spellCheck readOnly={!editable} aria-label={tr('mode.markdown')}
          onChange={event => { const text = event.target.value; state.current.markdown = text; setMarkdown(text); clearTimeout(markdownTimer.current); markdownTimer.current = setTimeout(() => applyMarkdown(text, false), 700); }} />}
      </div>
      {layout === 'sidebar' && panel && <div className="zs-sheet">{panelContent}</div>}
      </ErrorBoundary>
    </div>
    <footer className="zs-doc-foot">
      <span className={`zs-status zs-status--${status}`}>{statusText}</span>
      <span className="zs-count">{tr('status.words', { w: counts.words.toLocaleString(), c: counts.characters.toLocaleString() })}</span>
      <span className="zs-foot-tools">
        <IconButton icon="undo" label={tr('act.undo')} size={14} disabled={!history.canUndo || !editable} onClick={() => editor.current?.undo()} />
        <IconButton icon="redo" label={tr('act.redo')} size={14} disabled={!history.canRedo || !editable} onClick={() => editor.current?.redo()} />
      </span>
    </footer>
    {layout === 'window' && props.panelSlot && panel && createPortal(panelContent, props.panelSlot)}
    {dialog?.kind === 'cite' && <CitationDialog payload={dialog.payload} store={citationItems} docItemID={open.parentItemID} onClose={() => setDialog(null)}
      onRemove={dialog.payload ? () => { removeCitation(dialog.payload!); setDialog(null); } : undefined}
      onInsert={citation => { applyCitation(citation, dialog.payload); setDialog(null); }} />}
    {dialog?.kind === 'note' && <FootnoteDialog note={notes[dialog.noteId] ?? { blocks: [], placement: 'footnote' }} number={numbering.notes.get(dialog.noteId)}
      onClose={() => { if (dialog.created && !(state.current.notes[dialog.noteId]?.blocks ?? []).some(block => inlineText(block.content).trim())) { editor.current?.updateInline(item => item.type === 'nodusFootnote' && item.props?.noteId === dialog.noteId, () => null); const { [dialog.noteId]: _gone, ...rest } = state.current.notes; void _gone; setNotesAndSave(rest); } setDialog(null); }}
      onSave={note => { setNotesAndSave({ ...state.current.notes, [dialog.noteId]: note }); setDialog(null); }}
      onRemove={() => { editor.current?.updateInline(item => item.type === 'nodusFootnote' && item.props?.noteId === dialog.noteId, () => null); const { [dialog.noteId]: _gone, ...rest } = state.current.notes; void _gone; setNotesAndSave(rest); setDialog(null); }} />}
    {dialog?.kind === 'link' && <ReferencePicker onClose={() => setDialog(null)} onPick={async item => {
      setDialog(null);
      try {
        if (open.kind === 'note') {
          const note = actions.noteItemOf(docId);
          if (note && !(await relate(note, item))) { toast(tr('links.otherLibrary')); return; }
        } else {
          const advanced = state.current.open?.advanced;
          if (!advanced || (advanced.links ?? []).some(link => link.libraryID === item.libraryID && link.key === item.key)) return;
          state.current.open = { ...state.current.open!, advanced: { ...advanced, links: [...(advanced.links ?? []), { libraryID: item.libraryID, key: item.key }] } };
          setOpen(state.current.open); await save({ force: true });
        }
        setLinkTick(tick => tick + 1);
      } catch (error) { toast(tr('error.generic', { error: String((error as Error)?.message ?? error) })); }
    }} />}
    {dialog?.kind === 'xref' && <CrossReferenceDialog targets={targets} onClose={() => setDialog(null)} onInsert={target => { editor.current?.insertInline([{ type: 'nodusCrossReference', props: { targetId: target.id, label: target.label, documentId: '', documentKind: target.kind } } as NativeInline]); setDialog(null); }} />}
    {dialog?.kind === 'loss' && <Confirm title={tr('mode.lossTitle')} body={tr('mode.lossBody', { list: dialog.list.join(', ') })} confirm={tr('mode.continue')} onCancel={() => setDialog(null)} onConfirm={() => { setDialog(null); switchMode('markdown', true); }} />}
    {dialog?.kind === 'rename' && <Prompt title={tr('act.rename')} label={tr('rename.prompt')} initial={open.title} onCancel={() => setDialog(null)} onSubmit={value => {
      setDialog(null); if (!value) return;
      if (open.kind === 'doc') { state.current.open = { ...state.current.open!, title: value }; setOpen(state.current.open); props.onTitle?.(value); void save({ force: true }); return; }
      // A note's title is its first line.
      const current = state.current.blocks; const first = current[0];
      const heading: NativeBlock = { id: first?.type === 'heading' ? first.id : newId(), type: 'heading', props: { level: 1, ...(first?.type === 'heading' ? first.props : {}) }, content: [{ type: 'text', text: value, styles: {} }], children: first?.type === 'heading' ? first.children ?? [] : [] };
      const next = first?.type === 'heading' ? [heading, ...current.slice(1)] : [heading, ...current];
      editor.current?.replaceAll(next); changed(next); void save();
    }} />}
    {dialog?.kind === 'delete' && <Confirm danger title={open.kind === 'note' ? tr('confirm.delete.title') : tr('confirm.deleteDoc.title')} body={tr(open.kind === 'note' ? 'confirm.delete.body' : 'confirm.deleteDoc.body', { title })} confirm={open.kind === 'note' ? tr('act.trash') : tr('act.delete')}
      onCancel={() => setDialog(null)} onConfirm={() => { setDialog(null); state.current.dirty = false; clearTimeout(saveTimer.current); void actions.remove(docId).then(() => { toast(tr('toast.deleted')); props.onClosed?.(); }); }} />}
  </div>;
});
DocumentView.displayName = 'DocumentView';

/**
 * The references a note belongs to: its parent, and the others it is linked to
 * (Zotero's "Related" for notes, the document's links for advanced documents).
 * A standalone note linked to several works is how a cross-cutting note is kept.
 */
function LinkedReferences({ docId, open, editable, tick, onAdd, onRemove }: { docId: string; open: OpenDocument; editable: boolean; tick: number; onAdd(): void; onRemove(item: any): void }) {
  const [, rerender] = useState(0);
  useEffect(() => service().onChange(event => { if (event.kind === 'items' || event.kind === 'modified') rerender(n => n + 1); }), []);
  void tick;
  const parent = open.parentItemID ? Z().Items.get(open.parentItemID) : null;
  const refs: any[] = open.kind === 'note' ? relatedReferences(actions.noteItemOf(docId)) : linkedReferences(open.advanced?.links);
  if (!parent && !refs.length && !editable) return null;
  return <div className="zs-links" aria-label={tr('links.title')}>
    <Icon name="link" size={13} />
    {parent && <button type="button" className="zs-link-chip zs-link-chip--parent" title={tr('links.parent') + ': ' + referenceLabel(parent)} onClick={() => actions.showInLibrary(parent.id)}>{referenceLabel(parent)}</button>}
    {refs.map(item => <span key={item.id} className="zs-link-chip" title={referenceLabel(item)}>
      <button type="button" onClick={() => actions.showInLibrary(item.id)}>{referenceLabel(item)}</button>
      {editable && <button type="button" className="zs-link-x" aria-label={tr('links.remove')} title={tr('links.remove')} onClick={() => onRemove(item)}><Icon name="x" size={11} /></button>}
    </span>)}
    {!parent && !refs.length && <span className="zs-muted">{tr('links.none')}</span>}
    {editable && <button type="button" className="zs-link-add" onClick={onAdd} title={tr('links.add')}><Icon name="plus" size={12} />{tr('links.add')}</button>}
  </div>;
}

function sanitizeBib(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}`, 'text/html');
  for (const element of [...doc.body.querySelectorAll('*')]) { for (const attribute of [...element.attributes]) if (attribute.name.startsWith('on') || (attribute.name === 'href' && !/^(https?:|#)/.test(attribute.value))) element.removeAttribute(attribute.name); if (['SCRIPT', 'STYLE', 'IFRAME'].includes(element.tagName)) element.remove(); }
  return doc.body.innerHTML;
}

function NotesList({ notes, order, numbers, onOpen }: { notes: Record<string, NoteFootnote>; order: string[]; numbers: Map<string, number>; onOpen(noteId: string): void }) {
  if (!order.length) return null;
  const groups = (['footnote', 'endnote'] as const).map(placement => order.filter(id => (notes[id]?.placement ?? 'footnote') === placement)).filter(list => list.length);
  return <section className="zs-notes" aria-label={tr('notes.heading')}>
    <h2>{tr('notes.heading')}</h2>
    {groups.map((list, index) => <ol key={index} className={index ? 'zs-endnotes' : ''}>
      {list.map(id => <li key={id} value={numbers.get(id)} onClick={() => onOpen(id)} title={tr('note.edit')}>
        {(notes[id]?.blocks ?? []).map(block => inlineText(block.content)).join(' ') || '…'}
      </li>)}
    </ol>)}
  </section>;
}
export { parseCitation };
