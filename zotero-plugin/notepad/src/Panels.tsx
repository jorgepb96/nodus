// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The side panels of a document: sources, references, outline, find, history,
 * comments, manuscript, style and AI help. In the window they fill the right
 * pane; in the sidebar they open as a sheet over the editor.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { TextSelection } from '@tiptap/pm/state';
import type { NativeBlock } from '@shared/blockNoteDocument';
import { service, Z, type AcademicSettings, type AdvancedDoc, type CitationItemData, type HistoryEntry, type ZoteroItem } from './host';
import { blocksText, inlineText, type CrossTarget } from './documents';
import { defaultLocale, defaultStyleId, itemFromUris, listLocales, listStyles, styleInfo, type FormattedDocument } from './citations';
import type { NoteFootnote } from './noteHtml';
import type { EditorHandle } from './Editor';
import { reviewTextMap } from '../../../src/components/editor/editorAiDecorations';
import { AI_ACTIONS, aiModel, runAi, type AiAction } from './ai';
import { currentItem, descendantCollections, collectionTree, libraries, referenceLabel, type CollectionNode } from './library';
import { DocumentPicker } from './dialogs';
import { Icon } from './shim/ui';
import { tr, type StringKey } from './strings';
import { Empty, IconButton, Segmented, Select, relativeTime, useMenu, useToast, Modal } from './ui';
import { safeHtml } from './safeHtml';
import type { ExportContext } from './DocumentView';

export type PanelId = 'sources' | 'references' | 'outline' | 'find' | 'history' | 'comments' | 'manuscript' | 'style' | 'ai';
export const WINDOW_PANELS: Array<{ id: PanelId; label: StringKey; icon: string; docsOnly?: boolean }> = [
  { id: 'sources', label: 'tool.sources', icon: 'highlighter' },
  { id: 'references', label: 'tool.bibliography', icon: 'book' },
  { id: 'outline', label: 'tool.outline', icon: 'outline' },
  { id: 'comments', label: 'tool.comments', icon: 'comment', docsOnly: true },
  { id: 'history', label: 'tool.history', icon: 'history' },
  { id: 'manuscript', label: 'tool.manuscript', icon: 'layers', docsOnly: true },
  { id: 'style', label: 'tool.settings', icon: 'sliders' },
  { id: 'ai', label: 'tool.ai', icon: 'sparkles' },
];

export interface PanelDoc {
  docId: string; kind: 'note' | 'doc'; title: string; blocks: NativeBlock[]; notes: Record<string, NoteFootnote>;
  citationItems: CitationItemData[]; academic: AcademicSettings; comments: AdvancedDoc['comments'];
  libraryID: number | null; parentItemID: number | null; editable: boolean; formatted: FormattedDocument | null; targets: CrossTarget[]; selectionTick: number;
}
export interface PanelProps {
  id: PanelId;
  layout: 'sidebar' | 'window';
  doc: PanelDoc;
  editor: RefObject<EditorHandle | null>;
  onClose(): void;
  onInsertPayloads(payloads: Array<Record<string, unknown>>, mode?: string): Promise<void>;
  onInsertHtml(html: string): Promise<void>;
  onAcademic(next: AcademicSettings): void;
  onComments(next: AdvancedDoc['comments']): void;
  onRestore(entry: { html?: string; doc?: AdvancedDoc; blocks?: NativeBlock[] }): Promise<void>;
  onOpenDoc(docId: string): void;
  onPickDocument(title: string): Promise<string | null>;
  onExport(context?: ExportContext): void;
  exportContext(): ExportContext;
  onSave(): Promise<boolean>;
}

export function Panel(props: PanelProps) {
  const meta = WINDOW_PANELS.find(panel => panel.id === props.id) ?? { label: 'tool.find' as StringKey, icon: 'search' };
  const body = (() => {
    switch (props.id) {
      case 'sources': return <SourcesPanel {...props} />;
      case 'references': return <ReferencesPanel {...props} />;
      case 'outline': return <OutlinePanel {...props} />;
      case 'find': return <FindPanel {...props} />;
      case 'history': return <HistoryPanel {...props} />;
      case 'comments': return <CommentsPanel {...props} />;
      case 'manuscript': return <ManuscriptPanel {...props} />;
      case 'style': return <StylePanel {...props} />;
      case 'ai': return <AiPanel {...props} />;
    }
  })();
  return <div className={`zs-panel zs-panel--${props.id}`}>
    {props.layout === 'sidebar' && <header className="zs-panel-head"><Icon name={meta.icon} size={14} /><b>{tr(meta.label)}</b><IconButton icon="x" label={tr('act.close')} onClick={props.onClose} /></header>}
    <div className="zs-panel-body">{body}</div>
  </div>;
}

// ---------------------------------------------------------------- sources

const COLORS = ['#ffd400', '#ff6666', '#5fb236', '#2ea8e5', '#a28ae5', '#e56eee', '#f19837', '#aaaaaa'];
interface AnnotationRow { id: number; key: string; libraryID: number; type: string; text: string; comment: string; color: string; page: string; tags: string[]; attachmentID: number; docTitle: string; docLabel: string; authors: string; sort: string }
const INSERT_MODES: Array<[string, StringKey]> = [['fragmentCite', 'ins.fragmentCite'], ['fragment', 'ins.fragment'], ['annotationComment', 'ins.annotationComment'], ['comment', 'ins.comment'], ['cite', 'ins.cite'], ['image', 'ins.image']];

async function annotationsFor(scope: 'item' | 'collection' | 'library', ref: { itemID?: number | null; collectionID?: number | null; libraryID?: number | null; subcollections?: boolean }): Promise<AnnotationRow[]> {
  const zotero = Z();
  let attachments: ZoteroItem[] = [];
  if (scope === 'item') {
    const item = ref.itemID ? zotero.Items.get(ref.itemID) : null;
    const top = item ? (item.isRegularItem() ? item : item.parentItem ?? item) : null;
    if (!top) return [];
    attachments = top.isAttachment() ? [top] : zotero.Items.get(top.getAttachments());
  } else if (scope === 'collection') {
    if (!ref.collectionID) return [];
    const ids = ref.subcollections ? [...descendantCollections([ref.collectionID])] : [ref.collectionID];
    const items = ids.flatMap(id => zotero.Collections.get(id)?.getChildItems(false) ?? []);
    attachments = items.flatMap((item: ZoteroItem) => item.isRegularItem() ? zotero.Items.get(item.getAttachments()) : item.isAttachment() ? [item] : []);
  } else {
    const libraryID = ref.libraryID ?? zotero.Libraries.userLibraryID;
    const rows: number[] = await zotero.DB.columnQueryAsync('SELECT IA.itemID FROM itemAnnotations IA JOIN items I USING (itemID) WHERE I.libraryID=? ORDER BY I.dateModified DESC LIMIT 3000', [libraryID]);
    const annotations = await zotero.Items.getAsync(rows);
    return annotations.filter((a: ZoteroItem) => !a.deleted).map(rowFor);
  }
  const out: AnnotationRow[] = [];
  for (const attachment of attachments) {
    if (!attachment || attachment.deleted || !attachment.isFileAttachment?.()) continue;
    for (const annotation of attachment.getAnnotations()) out.push(rowFor(annotation));
  }
  return out;
}
function rowFor(annotation: ZoteroItem): AnnotationRow {
  const zotero = Z();
  const attachment = zotero.Items.get(annotation.parentID);
  const top = attachment?.parentItem ?? attachment;
  const creators = top?.getCreators?.() ?? [];
  return {
    id: annotation.id, key: annotation.key, libraryID: annotation.libraryID, type: annotation.annotationType, text: annotation.annotationText || '', comment: annotation.annotationComment || '',
    color: (annotation.annotationColor || '').toLowerCase(), page: annotation.annotationPageLabel || '', tags: annotation.getTags().map((tag: { tag: string }) => tag.tag),
    attachmentID: annotation.parentID, docTitle: top?.getDisplayTitle?.() ?? '', docLabel: referenceLabel(top), authors: creators.map((c: { lastName?: string; name?: string }) => c.lastName || c.name || '').join(' '),
    sort: `${annotation.parentID}|${annotation.annotationSortIndex || ''}`,
  };
}

function SourcesPanel({ doc, onInsertPayloads, onInsertHtml }: PanelProps) {
  const [tab, setTab] = useState<'annotations' | 'notes'>('annotations');
  const [scope, setScope] = useState<'item' | 'collection' | 'library'>('item');
  const [collectionID, setCollectionID] = useState<number | null>(null);
  const [libraryID, setLibraryID] = useState<number | null>(doc.libraryID);
  const [rows, setRows] = useState<AnnotationRow[] | null>(null);
  const [query, setQuery] = useState('');
  const [colors, setColors] = useState<string[]>([]);
  const [kind, setKind] = useState<'all' | 'highlight' | 'comment' | 'image'>('all');
  const [tag, setTag] = useState('');
  const [documentFilter, setDocumentFilter] = useState(0);
  const [mode, setMode] = useState(service().getSettings().lastMode || 'fragmentCite');
  const [pickCollection, setPickCollection] = useState(false);
  const [readerItem, setReaderItem] = useState<number | null>(() => currentItem()?.id ?? doc.parentItemID);
  const menu = useMenu();
  const toast = useToast();
  useEffect(() => { const timer = setInterval(() => { const id = currentItem()?.id ?? doc.parentItemID; setReaderItem(current => current === id ? current : id); }, 1000); return () => clearInterval(timer); }, [doc.parentItemID]);
  useEffect(() => {
    let live = true; setRows(null);
    void annotationsFor(scope, { itemID: readerItem, collectionID, libraryID, subcollections: true }).then(list => { if (live) setRows(list.sort((a, b) => a.sort.localeCompare(b.sort))); }).catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, [scope, readerItem, collectionID, libraryID]);
  const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const documents = useMemo(() => { const map = new Map<number, string>(); for (const row of rows ?? []) map.set(row.attachmentID, row.docTitle); return [...map]; }, [rows]);
  const tags = useMemo(() => [...new Set((rows ?? []).flatMap(row => row.tags))].sort(), [rows]);
  const shown = (rows ?? []).filter(row => {
    if (colors.length && !colors.includes(row.color)) return false;
    if (kind === 'highlight' && !['highlight', 'underline'].includes(row.type)) return false;
    if (kind === 'comment' && !row.comment) return false;
    if (kind === 'image' && !['image', 'ink'].includes(row.type)) return false;
    if (tag && !row.tags.includes(tag)) return false;
    if (documentFilter && row.attachmentID !== documentFilter) return false;
    if (query && !fold(`${row.text} ${row.comment} ${row.tags.join(' ')} ${row.docTitle} ${row.authors}`).includes(fold(query))) return false;
    return true;
  });
  const insert = (rowsToInsert: AnnotationRow[], insertMode = mode) => { service().setSettings({ lastMode: insertMode }); void onInsertPayloads(rowsToInsert.map(row => ({ kind: 'annotation', libraryID: row.libraryID, key: row.key })), insertMode); };
  const rowMenu = (row: AnnotationRow, event: React.MouseEvent) => menu([
    ...INSERT_MODES.filter(([value]) => value !== 'image' || ['image', 'ink'].includes(row.type)).map(([value, label]) => ({ label: tr(label), checked: value === mode, run: () => insert([row], value) })),
    { separator: true, label: '' },
    { label: tr('src.openPage'), icon: 'locate', run: () => void service().openSource({ libraryID: row.libraryID, key: row.key }) },
  ], event);
  const scopeLabel = scope === 'collection' && collectionID ? Z().Collections.get(collectionID)?.name ?? tr('src.scope.collection') : '';
  if (!doc.editable) return <Empty icon="lock" text={tr('status.readonly')} />;
  return <div className="zs-sources">
    <Segmented value={tab} onChange={setTab} options={[{ value: 'annotations', label: tr('src.annotations') }, { value: 'notes', label: tr('src.notes') }]} />
    {tab === 'notes' ? <NotesSource onInsertHtml={onInsertHtml} toast={toast} /> : <>
      <div className="zs-row zs-wrap">
        <Select label={tr('src.scope.item')} value={scope} onChange={value => { setScope(value); if (value === 'collection' && !collectionID) setPickCollection(true); }} options={[{ value: 'item', label: tr('src.scope.item') }, { value: 'collection', label: scopeLabel || tr('src.scope.collection') }, { value: 'library', label: tr('src.scope.library') }]} />
        {scope === 'collection' && <button type="button" className="zs-btn zs-btn--small" onClick={() => setPickCollection(true)}><Icon name="folder" size={12} />{scopeLabel || tr('src.scope.collection')}</button>}
        {scope === 'library' && <Select label={tr('filter.libraries')} value={String(libraryID ?? Z().Libraries.userLibraryID)} onChange={value => setLibraryID(Number(value))} options={libraries().map(lib => ({ value: String(lib.id), label: lib.name }))} />}
      </div>
      <label className="zs-search"><Icon name="search" size={14} /><input type="search" value={query} placeholder={tr('src.search')} onChange={event => setQuery(event.target.value)} /></label>
      <div className="zs-row zs-wrap zs-src-filters">
        <div className="zs-swatches" role="group" aria-label={tr('src.colors')}>{COLORS.map(color => <button key={color} type="button" className={`zs-swatch${colors.includes(color) ? ' zs-on' : ''}`} style={{ background: color }} aria-pressed={colors.includes(color)} title={color} onClick={() => setColors(list => list.includes(color) ? list.filter(c => c !== color) : [...list, color])} />)}</div>
        <Select label={tr('src.kind')} value={kind} onChange={setKind} options={[{ value: 'all', label: tr('type.all') }, { value: 'highlight', label: tr('src.kind.highlight') }, { value: 'comment', label: tr('src.kind.comment') }, { value: 'image', label: tr('src.kind.image') }]} />
        {tags.length > 0 && <Select label={tr('filter.tags')} value={tag} onChange={setTag} options={[{ value: '', label: tr('filter.tags') }, ...tags.map(value => ({ value, label: value }))]} />}
        {documents.length > 1 && <Select label={tr('src.document')} value={String(documentFilter)} onChange={value => setDocumentFilter(Number(value))} options={[{ value: '0', label: tr('src.document') }, ...documents.map(([id, title]) => ({ value: String(id), label: title }))]} />}
      </div>
      <div className="zs-row zs-src-mode"><span className="zs-muted zs-small">{tr('src.insertAs')}</span><Select label={tr('src.insertAs')} value={mode} onChange={value => { setMode(value); service().setSettings({ lastMode: value }); }} options={INSERT_MODES.map(([value, label]) => ({ value, label: tr(label) }))} /></div>
      <div className="zs-src-list">
        {rows === null ? <p className="zs-muted">{tr('src.loading')}</p> : scope === 'item' && !readerItem ? <Empty icon="file" text={tr('src.noItem')} /> : !shown.length ? <Empty icon="highlighter" text={tr('src.empty')} /> : <>
          <p className="zs-muted zs-small">{tr('src.dragHint')}</p>
          {shown.slice(0, 400).map(row => <div key={row.id} className="zs-ann" draggable tabIndex={0} style={{ borderInlineStartColor: row.color || 'var(--nd-border)' }}
            onDragStart={event => { event.dataTransfer.setData('zotero/annotation', JSON.stringify([{ libraryID: row.libraryID, id: row.key }])); event.dataTransfer.setData('text/plain', row.text || row.comment); event.dataTransfer.effectAllowed = 'copy'; }}
            onClick={() => insert([row])} onContextMenu={event => rowMenu(row, event)} onKeyDown={event => { if (event.key === 'Enter') insert([row]); }}>
            {row.text && <p className="zs-ann-text">{row.text}</p>}
            {['image', 'ink'].includes(row.type) && <p className="zs-ann-text zs-muted"><Icon name="image" size={12} /> {tr('src.kind.image')}</p>}
            {row.comment && <p className="zs-ann-comment">{row.comment}</p>}
            <div className="zs-ann-meta">
              {scope !== 'item' && <span className="zs-ann-doc" title={row.docLabel}>{row.docLabel}</span>}
              {row.page && <span>{tr('src.page', { p: row.page })}</span>}
              {row.tags.slice(0, 3).map(t => <span key={t} className="zs-ann-tag">#{t}</span>)}
              <button type="button" className="zs-icon-btn zs-ann-open" title={tr('src.openPage')} aria-label={tr('src.openPage')} onClick={event => { event.stopPropagation(); void service().openSource({ libraryID: row.libraryID, key: row.key }); }}><Icon name="locate" size={12} /></button>
              <button type="button" className="zs-icon-btn" title={tr('src.insertAs')} aria-label={tr('src.insertAs')} onClick={event => { event.stopPropagation(); rowMenu(row, event); }}><Icon name="more" size={12} /></button>
            </div>
          </div>)}
        </>}
      </div>
      {pickCollection && <CollectionPicker onClose={() => { setPickCollection(false); if (!collectionID) setScope('item'); }} onPick={id => { setCollectionID(id); setPickCollection(false); }} />}
    </>}
  </div>;
}
function NotesSource({ onInsertHtml, toast }: { onInsertHtml(html: string): Promise<void>; toast(text: string): void }) {
  const [picking, setPicking] = useState<null | 'content' | 'link'>(null);
  return <div className="zs-col">
    <button type="button" className="zs-btn" onClick={() => setPicking('content')}><Icon name="notes" size={14} />{tr('ins.note')}</button>
    <button type="button" className="zs-btn" onClick={() => setPicking('link')}><Icon name="link" size={14} />{tr('ins.link')}</button>
    {picking && <DocumentPicker title={tr('pick.note')} onClose={() => setPicking(null)} onPick={entry => {
      const how = picking; setPicking(null);
      if (entry.kind !== 'note') { toast(tr('type.note')); return; }
      void service().contentFor([{ kind: 'item', id: entry.itemID! }], how === 'link' ? 'link' : 'note').then(({ html }) => onInsertHtml(html));
    }} />}
  </div>;
}
function CollectionPicker({ onPick, onClose }: { onPick(id: number): void; onClose(): void }) {
  const tree = (nodes: CollectionNode[], depth = 0): React.ReactNode => nodes.map(node => <div key={node.id}>
    <button type="button" className="zs-pick-row" style={{ paddingInlineStart: 8 + depth * 14 }} onClick={() => onPick(node.id)}><Icon name="folder" size={13} /><span>{node.name}</span></button>
    {tree(node.children, depth + 1)}
  </div>);
  return <Modal title={tr('filter.collections')} onClose={onClose}>
    <div className="zs-pick-list">{libraries().map(lib => { const nodes = collectionTree(lib.id); return nodes.length ? <div key={lib.id}><div className="zs-tree-lib">{lib.name}</div>{tree(nodes)}</div> : null; })}</div>
  </Modal>;
}

// ---------------------------------------------------------------- references

function ReferencesPanel({ doc, onInsertHtml }: PanelProps) {
  const cited = useMemo(() => {
    const uris = new Map<string, ZoteroItem | null>();
    const visit = (content: unknown) => {
      if (!Array.isArray(content)) { (content as { rows?: Array<{ cells: unknown[] }> })?.rows?.forEach(row => row.cells.forEach(cell => visit(Array.isArray(cell) ? cell : (cell as { content?: unknown }).content))); return; }
      for (const item of content) {
        if (item?.type === 'link') visit(item.content);
        if (item?.type === 'nodusCitation') try { for (const entry of JSON.parse(item.props.payload).citationItems ?? []) { const key = entry.uris?.[0]; if (key && !uris.has(key)) uris.set(key, itemFromUris(entry.uris)); } } catch { /* unreadable */ }
      }
    };
    const walk = (blocks: NativeBlock[]) => blocks.forEach(block => { visit(block.content); walk(block.children ?? []); });
    walk(doc.blocks); Object.values(doc.notes).forEach(note => walk(note.blocks));
    return [...uris];
  }, [doc.blocks, doc.notes]);
  if (!cited.length) return <Empty icon="book" text={tr('bib.empty')} />;
  return <div className="zs-col">
    {doc.formatted?.bibliography ? <div className="zs-bib-preview" dangerouslySetInnerHTML={{ __html: safeHtml(doc.formatted.bibliography) }} />
      : <ul className="zs-ref-list">{cited.map(([uri, item]) => <li key={uri}>{item ? referenceLabel(item) : <span className="zs-muted">{tr('cite.unresolved')}</span>}</li>)}</ul>}
    {doc.kind === 'note' && <p className="zs-muted zs-small">{tr('style.noteOnly')}</p>}
    {doc.editable && <button type="button" className="zs-btn" onClick={() => {
      const items = cited.map(([, item]) => item).filter(Boolean);
      if (doc.formatted?.bibliographyEntries.length) void onInsertHtml(`<h2>${tr('bib.heading')}</h2>` + doc.formatted.bibliographyEntries.map(entry => `<p>${entry.replace(/^\s*<div[^>]*>|<\/div>\s*$/g, '')}</p>`).join(''));
      else {
        const html = Z().QuickCopy.getContentFromItems(items, `bibliography=${defaultStyleId()}`)?.html ?? '';
        void onInsertHtml(`<h2>${tr('bib.heading')}</h2>` + html.replace(/<div class="csl-entry"[^>]*>/g, '<p>').replace(/<\/div>/g, '</p>').replace(/<div[^>]*>/g, ''));
      }
    }}><Icon name="book" size={14} />{tr('bib.insert')}</button>}
  </div>;
}

// ---------------------------------------------------------------- outline

function OutlinePanel({ doc, editor }: PanelProps) {
  const headings: Array<{ id: string; level: number; text: string }> = [];
  const visit = (blocks: NativeBlock[]) => blocks.forEach(block => { if (block.type === 'heading') headings.push({ id: block.id, level: Number(block.props?.level) || 1, text: inlineText(block.content) }); visit(block.children ?? []); });
  visit(doc.blocks);
  if (!headings.length) return <Empty icon="outline" text={tr('outline.empty')} />;
  const min = Math.min(...headings.map(h => h.level));
  return <nav className="zs-outline">{headings.map(heading => <button key={heading.id} type="button" className={`zs-outline-item zs-outline-l${heading.level}`} style={{ paddingInlineStart: 8 + (heading.level - min) * 14 }} onClick={() => editor.current?.scrollToBlock(heading.id)}>{heading.text || '…'}</button>)}</nav>;
}

// ---------------------------------------------------------------- find and replace

function FindPanel({ doc, editor }: PanelProps) {
  const [query, setQuery] = useState('');
  const [replace, setReplace] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [index, setIndex] = useState(0);
  const matches = useMemo(() => {
    const handle = editor.current; if (!handle || !query) return [] as Array<{ from: number; to: number }>;
    const bn = handle.editor(); const doc_ = bn.prosemirrorState.doc;
    const map = reviewTextMap(doc_, { from: 0, to: doc_.content.size });
    const hay = caseSensitive ? map.text : map.text.toLowerCase(); const needle = caseSensitive ? query : query.toLowerCase();
    const out: Array<{ from: number; to: number }> = []; let at = hay.indexOf(needle);
    while (at >= 0 && out.length < 2000) { const end = at + needle.length; if (!map.text.slice(at, end).includes('\n')) out.push({ from: map.positions[at], to: map.positions[end - 1] + 1 }); at = hay.indexOf(needle, end); }
    return out;
  }, [query, caseSensitive, doc.blocks]);
  const go = (i: number) => {
    const handle = editor.current; const match = matches[i]; if (!handle || !match) return;
    setIndex(i);
    const bn = handle.editor();
    bn.transact(tr => { tr.setSelection(TextSelection.create(tr.doc, match.from, match.to)); tr.scrollIntoView(); tr.setMeta('addToHistory', false); });
    bn.prosemirrorView.dom.ownerDocument.defaultView?.getSelection();
    const coords = bn.prosemirrorView.coordsAtPos(match.from);
    const scroller = bn.prosemirrorView.dom.closest('.zs-scroll'); if (scroller) { const box = scroller.getBoundingClientRect(); if (coords.top < box.top + 30 || coords.bottom > box.bottom - 30) scroller.scrollTop += coords.top - box.top - box.height / 3; }
  };
  useEffect(() => { if (matches.length) go(0); else setIndex(0); }, [matches.length, query]);
  const replaceOne = () => { const match = matches[index]; if (!match || !doc.editable) return; editor.current?.editor().transact(tr => { tr.insertText(replace, match.from, match.to); }); };
  const replaceAll = () => { if (!doc.editable) return; editor.current?.editor().transact(tr => { for (const match of [...matches].reverse()) tr.insertText(replace, match.from, match.to); }); };
  return <div className="zs-find">
    <label className="zs-search"><Icon name="search" size={14} /><input autoFocus type="search" value={query} placeholder={tr('find.placeholder')} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') go(matches.length ? (index + (event.shiftKey ? matches.length - 1 : 1)) % matches.length : 0); }} /></label>
    <div className="zs-row"><span className="zs-muted zs-small">{query ? matches.length ? tr('find.count', { i: index + 1, n: matches.length }) : tr('find.none') : ''}</span><span className="zs-grow" />
      <IconButton icon="chevron-left" label="↑" onClick={() => go((index + matches.length - 1) % Math.max(1, matches.length))} disabled={!matches.length} />
      <IconButton icon="chevron-right" label="↓" onClick={() => go((index + 1) % Math.max(1, matches.length))} disabled={!matches.length} /></div>
    <label className="zs-check"><input type="checkbox" checked={caseSensitive} onChange={event => setCaseSensitive(event.target.checked)} /><span>{tr('find.caseSensitive')}</span></label>
    {doc.editable && <><input className="zs-input" value={replace} placeholder={tr('find.replace')} onChange={event => setReplace(event.target.value)} />
      <div className="zs-row"><button type="button" className="zs-btn" disabled={!matches.length} onClick={replaceOne}>{tr('find.replaceOne')}</button><button type="button" className="zs-btn" disabled={!matches.length} onClick={replaceAll}>{tr('find.replaceAll')}</button></div></>}
  </div>;
}

// ---------------------------------------------------------------- history

function HistoryPanel({ doc, onRestore, onSave }: PanelProps) {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [preview, setPreview] = useState<{ time: number; text: string; entry: { html?: string; doc?: AdvancedDoc; blocks?: NativeBlock[] } } | null>(null);
  const toast = useToast();
  const reload = () => void service().listHistory(doc.docId).then(setEntries);
  useEffect(() => { reload(); const off = (service() as unknown as { onChange(fn: (event: { kind: string; docId?: string }) => void): () => void }).onChange(event => { if (event.kind === 'history' && event.docId === doc.docId) reload(); }); return off; }, [doc.docId]);
  const open = async (time: number) => {
    const entry = await service().readHistory(doc.docId, time);
    if (!entry) return;
    const text = entry.html ? new DOMParser().parseFromString(entry.html, 'text/html').body.textContent ?? '' : entry.doc ? blocksText(entry.doc.blocks ?? []) : entry.blocks ? blocksText(entry.blocks) : '';
    setPreview({ time, text, entry });
  };
  const snapshot = async () => {
    await onSave();
    if (doc.kind === 'note') { const item = service().noteFromDocId(doc.docId); await service().addHistory(doc.docId, { kind: 'note', html: item.getNote(), reason: 'manual', title: doc.title }); }
    else await service().addHistory(doc.docId, { kind: 'doc', doc: await service().readDoc(doc.docId.slice(4)), reason: 'manual', title: doc.title });
    toast(tr('hist.snapshot'));
  };
  return <div className="zs-history">
    <button type="button" className="zs-btn" onClick={() => void snapshot()}><Icon name="history" size={14} />{tr('hist.snapshot')}</button>
    {entries === null ? <p className="zs-muted">…</p> : !entries.length ? <Empty icon="history" text={tr('hist.empty')} /> : <ul className="zs-hist-list">
      {entries.map(entry => <li key={entry.time}><button type="button" className={`zs-hist-row${preview?.time === entry.time ? ' zs-on' : ''}`} onClick={() => void open(entry.time)}>
        <b>{new Date(entry.time).toLocaleString()}</b><small>{tr(`hist.reason.${entry.reason}` as StringKey)} · {relativeTime(entry.time)}</small>
      </button></li>)}
    </ul>}
    {preview && <div className="zs-hist-preview"><pre>{preview.text.slice(0, 4000)}</pre>
      {doc.editable && <button type="button" className="zs-btn zs-btn--primary" onClick={() => { void onRestore(preview.entry); setPreview(null); }}>{tr('hist.restore')}</button>}</div>}
  </div>;
}

// ---------------------------------------------------------------- comments on the draft

function CommentsPanel({ doc, editor, onComments }: PanelProps) {
  const [draft, setDraft] = useState<{ blockId: string; quote: string } | null>(null);
  const [text, setText] = useState('');
  const [showResolved, setShowResolved] = useState(false);
  useEffect(() => {
    const handler = (event: Event) => { setDraft((event as CustomEvent).detail); setText(''); };
    window.addEventListener('zs-new-comment', handler);
    return () => window.removeEventListener('zs-new-comment', handler);
  }, []);
  // Mark commented blocks in the editor.
  useEffect(() => {
    const root = editor.current?.editor().domElement;
    if (!root) return;
    root.querySelectorAll('[data-zs-comment]').forEach(el => el.removeAttribute('data-zs-comment'));
    for (const comment of doc.comments) if (!comment.resolved) root.querySelector(`[data-id="${CSS.escape(comment.blockId)}"]`)?.setAttribute('data-zs-comment', 'true');
  }, [doc.comments, doc.blocks]);
  if (doc.kind !== 'doc') return <Empty icon="comment" text={tr('cmt.onlyDocs')} />;
  const ids = new Set<string>(); const visit = (blocks: NativeBlock[]) => blocks.forEach(block => { ids.add(block.id); visit(block.children ?? []); }); visit(doc.blocks);
  const list = doc.comments.filter(comment => showResolved || !comment.resolved);
  return <div className="zs-comments">
    {draft && <div className="zs-cmt-new"><blockquote>{draft.quote}</blockquote>
      <textarea className="zs-input zs-textarea" autoFocus rows={3} placeholder={tr('cmt.placeholder')} value={text} onChange={event => setText(event.target.value)} />
      <div className="zs-row-end"><button type="button" className="zs-btn" onClick={() => setDraft(null)}>{tr('act.cancel')}</button>
        <button type="button" className="zs-btn zs-btn--primary" disabled={!text.trim()} onClick={() => { onComments([...doc.comments, { id: `c${Date.now().toString(36)}`, blockId: draft.blockId, quote: draft.quote, text: text.trim(), created: Date.now() }]); setDraft(null); }}>{tr('act.save')}</button></div></div>}
    {!list.length && !draft && <Empty icon="comment" text={tr('cmt.empty')} />}
    {list.map(comment => <div key={comment.id} className={`zs-cmt${comment.resolved ? ' zs-cmt--resolved' : ''}`}>
      <button type="button" className="zs-cmt-quote" onClick={() => editor.current?.scrollToBlock(comment.blockId)} disabled={!ids.has(comment.blockId)} title={ids.has(comment.blockId) ? undefined : tr('cmt.detached')}>“{comment.quote}”</button>
      <p>{comment.text}</p>
      <div className="zs-row"><small className="zs-muted">{relativeTime(comment.created)}</small><span className="zs-grow" />
        <button type="button" className="zs-linkbtn" onClick={() => onComments(doc.comments.map(c => c.id === comment.id ? { ...c, resolved: !c.resolved } : c))}>{comment.resolved ? tr('cmt.reopen') : tr('cmt.resolve')}</button>
        <IconButton icon="trash" label={tr('act.delete')} size={12} onClick={() => onComments(doc.comments.filter(c => c.id !== comment.id))} /></div>
    </div>)}
    {doc.comments.some(comment => comment.resolved) && <label className="zs-check"><input type="checkbox" checked={showResolved} onChange={event => setShowResolved(event.target.checked)} /><span>{tr('cmt.resolved')}</span></label>}
  </div>;
}

// ---------------------------------------------------------------- manuscript composed by reference

function ManuscriptPanel({ doc, onOpenDoc, onPickDocument, onExport, exportContext }: PanelProps) {
  const [manuscript, setManuscript] = useState<AdvancedDoc['manuscript']>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const toast = useToast();
  useEffect(() => { void service().readDoc(doc.docId.slice(4)).then(full => setManuscript(full?.manuscript ?? { parts: [] })); }, [doc.docId]);
  useEffect(() => {
    const next: Record<string, string> = {};
    for (const part of manuscript?.parts ?? []) next[part.docId] = part.docId.startsWith('note:') ? service().noteFromDocId(part.docId)?.getNoteTitle() ?? '' : part.title;
    setTitles(next);
  }, [manuscript]);
  if (doc.kind !== 'doc') return <Empty icon="layers" text={tr('cmt.onlyDocs')} />;
  const write = async (next: NonNullable<AdvancedDoc['manuscript']>) => {
    setManuscript(next);
    const full = await service().readDoc(doc.docId.slice(4));
    if (full) await service().writeDoc({ ...full, manuscript: next });
  };
  const parts = manuscript?.parts ?? [];
  const move = (index: number, delta: number) => { const next = [...parts]; const [part] = next.splice(index, 1); next.splice(index + delta, 0, part); void write({ parts: next }); };
  const exportAll = async () => {
    const { loadDocument } = await import('./documents');
    const base = exportContext();
    const blocks = [...base.blocks]; let notes = { ...base.notes }; let citationItems = [...base.citationItems];
    for (const part of parts.filter(p => p.include)) {
      const open = await loadDocument(part.docId);
      if (open.readOnly === 'missing') continue;
      if (open.kind === 'doc' && open.title) blocks.push({ id: `ms-${part.docId}`, type: 'heading', props: { level: 1 }, content: [{ type: 'text', text: open.title, styles: {} }], children: [] });
      blocks.push(...open.blocks); notes = { ...notes, ...open.notes };
      for (const item of open.meta.citationItems) if (!citationItems.some(c => c.uris.some(u => item.uris.includes(u)))) citationItems = [...citationItems, item];
    }
    onExport({ ...base, blocks, notes, citationItems });
  };
  return <div className="zs-manuscript">
    <p className="zs-muted zs-small">{tr('ms.hint')}</p>
    {!parts.length ? <Empty icon="layers" text={tr('ms.empty')} /> : <ol className="zs-ms-list">{parts.map((part, index) => <li key={part.docId} className={part.include ? '' : 'zs-ms-off'}>
      <label className="zs-check"><input type="checkbox" checked={part.include} onChange={event => void write({ parts: parts.map((p, i) => i === index ? { ...p, include: event.target.checked } : p) })} /></label>
      <button type="button" className="zs-linkbtn zs-ms-title" onClick={() => onOpenDoc(part.docId)}>{titles[part.docId] || part.title || tr('ms.missing')}</button>
      <IconButton icon="chevron-left" className="zs-rot90" label={tr('ms.up')} size={12} disabled={index === 0} onClick={() => move(index, -1)} />
      <IconButton icon="chevron-right" className="zs-rot90" label={tr('ms.down')} size={12} disabled={index === parts.length - 1} onClick={() => move(index, 1)} />
      <IconButton icon="x" label={tr('ms.remove')} size={12} onClick={() => void write({ parts: parts.filter((_, i) => i !== index) })} />
    </li>)}</ol>}
    <div className="zs-row zs-wrap">
      <button type="button" className="zs-btn" onClick={() => void onPickDocument(tr('pick.part')).then(id => { if (id && id !== doc.docId && !parts.some(p => p.docId === id)) void write({ parts: [...parts, { docId: id, title: '', include: true }] }); else if (id === doc.docId) toast(tr('ms.missing')); })}><Icon name="plus" size={14} />{tr('ms.add')}</button>
      {parts.length > 0 && <button type="button" className="zs-btn" onClick={() => void exportAll()}><Icon name="download" size={14} />{tr('ms.export')}</button>}
    </div>
  </div>;
}

// ---------------------------------------------------------------- style and format

function StylePanel({ doc, onAcademic }: PanelProps) {
  const styles = useMemo(listStyles, []);
  const locales = useMemo(listLocales, []);
  const [query, setQuery] = useState('');
  const [choosing, setChoosing] = useState(false);
  if (doc.kind !== 'doc') return <div className="zs-col"><p className="zs-muted">{tr('style.noteOnly')}</p></div>;
  const academic = doc.academic;
  const current = styleInfo(academic.styleId || defaultStyleId());
  const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return <div className="zs-style">
    <div className="zs-field"><span>{tr('style.title')}</span>
      <button type="button" className="zs-select" onClick={() => setChoosing(true)}><span className="zs-select-label">{current?.title ?? '—'}</span><Icon name="chevron" size={12} /></button></div>
    <div className="zs-field"><span>{tr('style.locale')}</span>
      <Select label={tr('style.locale')} value={academic.locale || defaultLocale()} onChange={locale => onAcademic({ ...academic, locale })} options={locales.map(([value, label]) => ({ value, label }))} /></div>
    <div className="zs-field"><span>{tr('style.placement')}</span>
      <Segmented value={academic.placement ?? (current?.note ? 'note' : 'in-text')} onChange={placement => onAcademic({ ...academic, placement })} options={[{ value: 'in-text', label: tr('style.inText') }, { value: 'note', label: tr('style.footnotes') }]} /></div>
    <label className="zs-check"><input type="checkbox" checked={academic.bibliography !== false} onChange={event => onAcademic({ ...academic, bibliography: event.target.checked })} /><span>{tr('style.bibliography')}</span></label>
    {academic.bibliography !== false && <label className="zs-field"><span>{tr('style.bibTitle')}</span><input className="zs-input" value={academic.bibliographyTitle ?? ''} placeholder={tr('bib.heading')} onChange={event => onAcademic({ ...academic, bibliographyTitle: event.target.value })} /></label>}
    {choosing && <Modal title={tr('style.title')} onClose={() => setChoosing(false)}>
      <label className="zs-search"><Icon name="search" size={14} /><input autoFocus type="search" value={query} placeholder={tr('style.search')} onChange={event => setQuery(event.target.value)} /></label>
      <div className="zs-pick-list">{styles.filter(style => !query || fold(style.title).includes(fold(query))).slice(0, 300).map(style => <button key={style.id} type="button" className={`zs-pick-row${style.id === current?.id ? ' zs-on' : ''}`} onClick={() => { onAcademic({ ...academic, styleId: style.id, placement: style.note ? 'note' : 'in-text' }); setChoosing(false); }}>
        <span><b>{style.title}</b>{style.note && <small>{tr('style.note')}</small>}</span>
      </button>)}</div>
    </Modal>}
  </div>;
}

// ---------------------------------------------------------------- AI writing help

function AiPanel({ doc, editor }: PanelProps) {
  const [busy, setBusy] = useState<AiAction | null>(null);
  const [proposal, setProposal] = useState<{ range: { from: number; to: number }; original: string; text: string; done: boolean } | null>(null);
  const [error, setError] = useState('');
  const [language, setLanguage] = useState('English');
  const abort = useRef<AbortController | null>(null);
  const toast = useToast();
  const model = aiModel();
  const selection = editor.current?.selection();
  void doc.selectionTick;
  useEffect(() => () => { abort.current?.abort(); editor.current?.setReview(null); }, []);
  if (!model) return <Empty icon="sparkles" text={tr('ai.noModel')} />;
  if (!doc.editable) return <Empty icon="lock" text={tr('status.readonly')} />;
  const start = async (action: AiAction) => {
    setError('');
    const current = editor.current?.selection();
    if (!current || !current.text.trim()) { setError(tr('ai.selectFirst')); return; }
    if (current.protectedContent) { setError(tr('ai.protected')); return; }
    abort.current?.abort();
    const controller = new AbortController(); abort.current = controller;
    const range = { from: current.from, to: current.to };
    setBusy(action); setProposal({ range, original: current.text, text: '', done: false });
    try {
      const result = await runAi(action, current.text, { language, signal: controller.signal, onDelta: text => { setProposal({ range, original: current.text, text, done: false }); editor.current?.setReview({ range, original: current.text, proposed: text, complete: false }); } });
      setProposal({ range, original: current.text, text: result, done: true });
      editor.current?.setReview({ range, original: current.text, proposed: result, complete: true });
    } catch (e) {
      if (!controller.signal.aborted) setError(String((e as Error)?.message) === 'no-model' ? tr('ai.noModel') : tr('ai.failed', { error: String((e as Error)?.message ?? e) }));
      editor.current?.setReview(null); setProposal(null);
    } finally { setBusy(null); }
  };
  const accept = () => {
    if (!proposal) return;
    try { editor.current?.setReview(null); editor.current?.replaceRange(proposal.range, proposal.text); toast(tr('ai.applied')); }
    catch (e) { setError(String((e as Error)?.message ?? e)); }
    setProposal(null);
  };
  const reject = () => { abort.current?.abort(); editor.current?.setReview(null); setProposal(null); };
  return <div className="zs-ai">
    <p className="zs-muted zs-small">{tr('ai.model')}: {model.model.model}</p>
    {!proposal && <>
      <p className="zs-muted zs-small">{selection?.text.trim() ? `“${selection.text.slice(0, 120)}${selection.text.length > 120 ? '…' : ''}”` : tr('ai.selectFirst')}</p>
      <div className="zs-ai-actions">{AI_ACTIONS.map(action => <button key={action} type="button" className="zs-btn" disabled={Boolean(busy)} onClick={() => void start(action)}>{tr(`ai.${action}` as StringKey)}</button>)}</div>
      <label className="zs-field"><span>{tr('ai.language')}</span><input className="zs-input" value={language} onChange={event => setLanguage(event.target.value)} /></label>
    </>}
    {proposal && <div className="zs-ai-review">
      <p className="zs-small">{proposal.done ? tr('ai.review') : tr('ai.working')}</p>
      <div className="zs-ai-text">{proposal.text || '…'}</div>
      <div className="zs-row-end"><button type="button" className="zs-btn" onClick={reject}>{tr('act.reject')}</button><button type="button" className="zs-btn zs-btn--primary" disabled={!proposal.done || !proposal.text} onClick={accept}>{tr('act.accept')}</button></div>
    </div>}
    {error && <p className="zs-error" role="alert">{error}</p>}
  </div>;
}
