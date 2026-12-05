// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The two places Notepad lives. In the sidebar: the notes explorer, and the
 * editor of one note or document at a time. In its own window: notes and
 * collections on the left, the editor with tabs in the centre and references,
 * annotations and tools on the right, with panes that collapse and resize.
 * Both register with the Notepad service, which keeps one writer per
 * document and hands the open document, its mode, selection and scroll over
 * when it moves between them.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Explorer } from './Explorer';
import { DocumentView, type DocumentHandle, type ExportContext } from './DocumentView';
import { WINDOW_PANELS, type PanelId } from './Panels';
import { DocumentPicker, ReferencePicker } from './dialogs';
import { Empty, ErrorBoundary, IconButton, Modal, Resizer, useMenu, useToast } from './ui';
import { Icon } from './shim/ui';
import { currentItem, invalidateAll, EMPTY_FILTERS } from './library';
import { titleOf } from './actions';
import { EXPORT_FORMATS, contextFor, exportDocument, writeExport, type ExportFormat } from './exporters';
import { createFromImport, parseImport, pickImport, type Imported } from './importers';
import { isNoteDoc, service, type HandoffState, type NotepadEvent, type ZoteroItem } from './host';
import { tr } from './strings';

type Layout = 'sidebar' | 'window';
const g = globalThis as any;
/** Gecko's chrome windows expose fullScreen. */
const chromeWindow = window as unknown as Window & { fullScreen: boolean };

/** Dialogs shared by both layouts: export, import, reference and document pickers. */
function useSharedDialogs(item: ZoteroItem | null, open: (docId: string) => void) {
  const toast = useToast();
  const [exporting, setExporting] = useState<{ docId: string; context?: ExportContext } | null>(null);
  const [importing, setImporting] = useState<{ name: string; data: Imported } | null>(null);
  const [picking, setPicking] = useState<null | { kind: 'reference'; resolve(item: ZoteroItem | null): void } | { kind: 'document'; title: string; resolve(docId: string | null): void }>(null);

  const onExport = useCallback((docId: string, context?: ExportContext) => setExporting({ docId, context }), []);
  const onImport = useCallback(async () => {
    try {
      const file = await pickImport();
      if (!file) return;
      setImporting({ name: file.name, data: parseImport(file.name, file.text) });
    } catch (error) { toast(tr('imp.failed', { error: String((error as Error)?.message ?? error) })); }
  }, [toast]);
  const onPickReference = useCallback(() => new Promise<ZoteroItem | null>(resolve => setPicking({ kind: 'reference', resolve })), []);
  const onPickDocument = useCallback((title: string) => new Promise<string | null>(resolve => setPicking({ kind: 'document', title, resolve })), []);

  const runExport = async (format: ExportFormat) => {
    const job = exporting!;
    setExporting(null);
    try {
      const path = await exportDocument(job.docId, format, job.context);
      if (path) toast(tr('exp.done', { name: g.PathUtils.filename(path) }) + (format === 'docx' ? ` ${tr('exp.docxNote')}` : ''));
    } catch (error) { console.error(error); toast(tr('exp.failed', { error: String((error as Error)?.message ?? error) })); }
  };
  const runImport = async (as: 'note' | 'doc') => {
    const job = importing!;
    setImporting(null);
    try {
      const docId = await createFromImport(job.data, as, as === 'note' && item?.isRegularItem?.() ? item.id : null);
      invalidateAll();
      toast(tr('imp.done', { title: job.data.title || tr('card.untitled') }));
      open(docId);
    } catch (error) { toast(tr('imp.failed', { error: String((error as Error)?.message ?? error) })); }
  };

  const dialogs = <>
    {exporting && <Modal title={tr('exp.title')} onClose={() => setExporting(null)}>
      <div className="zs-choice-list">
        {EXPORT_FORMATS.map(format => <button key={format.id} type="button" className="zs-choice" onClick={() => void runExport(format.id)}>
          <Icon name={format.id === 'json' ? 'file' : format.id === 'pdf' ? 'file-check' : format.id === 'docx' ? 'file' : 'download'} size={15} />
          <span><b>{tr(format.label)}</b>{format.id === 'docx' && <small>{tr('exp.docxNote')}</small>}{format.id === 'latex' && <small>{tr('exp.latexNote')}</small>}</span>
        </button>)}
      </div>
      <p className="zs-hint">{tr('exp.plainNote')}</p>
    </Modal>}
    {importing && <Modal title={tr('imp.as')} onClose={() => setImporting(null)}>
      <p className="zs-hint"><b>{importing.data.title || importing.name}</b></p>
      <div className="zs-choice-list">
        <button type="button" className="zs-choice" onClick={() => void runImport('note')}><Icon name="notes" size={15} /><span><b>{tr('imp.note')}</b></span></button>
        <button type="button" className="zs-choice" onClick={() => void runImport('doc')}><Icon name="layers" size={15} /><span><b>{tr('imp.doc')}</b></span></button>
      </div>
    </Modal>}
    {picking?.kind === 'reference' && <ReferencePicker onClose={() => { picking.resolve(null); setPicking(null); }} onPick={picked => { picking.resolve(picked); setPicking(null); }} />}
    {picking?.kind === 'document' && <DocumentPicker title={picking.title} onClose={() => { picking.resolve(null); setPicking(null); }} onPick={entry => { picking.resolve(entry.docId); setPicking(null); }} />}
  </>;
  return { dialogs, onExport, onImport, onPickReference, onPickDocument };
}

/** The item the library or reader shows, followed without replacing an open note. */
function useCurrentItem(): ZoteroItem | null {
  const [item, setItem] = useState<ZoteroItem | null>(() => currentItem());
  useEffect(() => {
    const tick = () => { const next = currentItem(); setItem((prev: ZoteroItem | null) => (prev?.id ?? null) === (next?.id ?? null) ? prev : next); };
    const timer = setInterval(tick, 700);
    window.addEventListener('focus', tick);
    return () => { clearInterval(timer); window.removeEventListener('focus', tick); };
  }, []);
  return item;
}

/** Refresh the explorer when notes or documents change, at most a few times a second. */
function useRefreshKey(): [number, () => void] {
  const [key, setKey] = useState(0);
  const pending = useRef<ReturnType<typeof setTimeout>>(undefined);
  const bump = useCallback(() => {
    if (pending.current) return;
    pending.current = setTimeout(() => { pending.current = undefined; invalidateAll(); setKey(k => k + 1); }, 250);
  }, []);
  return [key, bump];
}

function viewIdFor(layout: Layout): string { return `${layout}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`; }

/** A crashed view is reported to Zotero's error log, never just swallowed. */
function reportNotepadError(error: Error) {
  try { (globalThis as any).Zotero?.logError?.(error); } catch (e) { /* no logger */ }
}

/** The panel shown when a view crashed: the error itself, a way back and retry. */
function crashedView(error: Error, reset: () => void, back: () => void) {
  return <div className="zs-doc zs-doc--failed" role="alert">
    <p>{tr('editor.failed')}</p>
    <code>{String(error?.message || error)}</code>
    {error?.stack && <pre className="zs-error-stack">{String(error.stack).split('\n').slice(0, 8).join('\n')}</pre>}
    <div className="zs-row">
      <button type="button" className="zs-btn" onClick={back}>{tr('act.back')}</button>
      <button type="button" className="zs-btn zs-btn--primary" onClick={reset}>{tr('act.retry')}</button>
    </div>
  </div>;
}

// ---------------------------------------------------------------- sidebar

export function SidebarApp() {
  const viewId = useMemo(() => viewIdFor('sidebar'), []);
  const item = useCurrentItem();
  const [refreshKey, refresh] = useRefreshKey();
  const [doc, setDoc] = useState<{ docId: string; initial: HandoffState | null } | null>(null);
  const [panel, setPanel] = useState<PanelId | null>(null);
  const [pinned, setPinned] = useState(() => service().getPinned());
  const handle = useRef<DocumentHandle>(null);

  const open = useCallback((docId: string, initial: HandoffState | null = null) => { setPanel(null); setDoc({ docId, initial }); }, []);
  const shared = useSharedDialogs(item, docId => open(docId));

  useEffect(() => {
    const unregister = service().registerView({
      id: viewId, layout: 'sidebar', win: window,
      receive(event: NotepadEvent) {
        if (event.kind === 'open') {
          const initial = event.fromHandoff ? service().takeHandoff('sidebar') : null;
          if (event.docId) open(event.docId, initial);
          return;
        }
        if (event.kind === 'pinned') setPinned(event.pinned);
        if (['items', 'docs', 'added'].includes(event.kind)) refresh();
        handle.current?.receive(event);
      },
      async flush() { await handle.current?.flush(); },
    });
    // The sidebar may have been opened to receive a document from the window.
    const pending = service().takeHandoff('sidebar');
    if (pending?.docId) open(pending.docId, pending);
    else if (!doc && pinned?.docId) open(pinned.docId);
    return unregister;
  }, [viewId]);

  const expand = (state: HandoffState) => {
    service().openWindow({ docId: state.docId, state });
    setDoc(null);
  };

  if (doc) return <div className="zs-app zs-app--sidebar">
    <ErrorBoundary key={doc.docId} onError={reportNotepadError}
      fallback={(error, reset) => crashedView(error, reset, () => { setDoc(null); setPanel(null); })}>
      <DocumentView key={doc.docId} ref={handle} docId={doc.docId} viewId={viewId} layout="sidebar" initial={doc.initial}
        panel={panel} onPanel={setPanel}
        onBack={() => { setDoc(null); setPanel(null); }}
        onExpand={expand}
        onOpenDoc={docId => open(docId)}
        onExport={shared.onExport}
        onClosed={() => setDoc(null)}
        onPickReference={shared.onPickReference}
        onPickDocument={shared.onPickDocument} />
    </ErrorBoundary>
    {shared.dialogs}
  </div>;

  return <div className="zs-app zs-app--sidebar">
    <Explorer layout="sidebar" item={item} activeDocId={null} pinnedDocId={pinned?.docId ?? null} refreshKey={refreshKey}
      onOpen={(docId, options) => options?.window ? service().openWindow({ docId }) : open(docId)}
      onExport={docId => shared.onExport(docId)} onImport={() => void shared.onImport()} onPickReference={shared.onPickReference} />
    <footer className="zs-sidebar-foot">
      <button type="button" className="zs-link-btn" onClick={() => service().openWindow({})}><Icon name="maximize" size={13} />{tr('act.openWindow')}</button>
      {pinned && <button type="button" className="zs-link-btn" title={pinned.title} onClick={() => open(pinned.docId)}><Icon name="pin" size={13} /><span className="zs-ellipsis">{pinned.title || titleOf(pinned.docId) || tr('card.untitled')}</span></button>}
    </footer>
    {shared.dialogs}
  </div>;
}

// ---------------------------------------------------------------- window

interface Tab { docId: string; title: string }

export function WindowApp() {
  const viewId = useMemo(() => viewIdFor('window'), []);
  const item = useCurrentItem();
  const [refreshKey, refresh] = useRefreshKey();
  const session = useMemo(() => service().getSession(), []);
  const [tabs, setTabs] = useState<Tab[]>(() => (session.tabs ?? []).filter(Boolean).map(docId => ({ docId, title: isNoteDoc(docId) ? titleOf(docId) : '' })));
  const [active, setActive] = useState<string>(session.active && session.tabs?.includes(session.active) ? session.active : session.tabs?.[0] ?? '');
  const [initial, setInitial] = useState<HandoffState | null>(null);
  const [left, setLeft] = useState(session.left ?? 300);
  const [right, setRight] = useState(session.right ?? 340);
  const [leftOpen, setLeftOpen] = useState(session.leftOpen ?? true);
  const [rightOpen, setRightOpen] = useState(session.rightOpen ?? true);
  const [rightTab, setRightTab] = useState<PanelId>((session.rightTab as PanelId) ?? 'sources');
  const [focus, setFocus] = useState(false);
  const [fullscreen, setFullscreen] = useState(Boolean(chromeWindow.fullScreen));
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [explorerKey, setExplorerKey] = useState(0);
  const [pinned, setPinned] = useState(() => service().getPinned());
  const handle = useRef<DocumentHandle>(null);
  const menu = useMenu();

  const openDoc = useCallback((docId: string, state: HandoffState | null = null) => {
    if (!docId) return;
    setTabs(list => list.some(tab => tab.docId === docId) ? list : [...list, { docId, title: isNoteDoc(docId) ? titleOf(docId) : '' }]);
    setInitial(state);
    setActive(docId);
  }, []);
  const shared = useSharedDialogs(item, docId => openDoc(docId));

  // A collection chosen in Zotero's collection menu opens the explorer on it.
  const applyFocus = useCallback(() => {
    const focusOn = service().takeFocus();
    if (!focusOn) return;
    service().setSettings({ scope: 'all', filters: { ...EMPTY_FILTERS, libraries: [focusOn.libraryID], collections: [focusOn.collectionID], subcollections: true } });
    setLeftOpen(true);
    setExplorerKey(k => k + 1);
  }, []);

  useEffect(() => {
    const api = {
      /** Write a document in a format without the file picker (scripted checks). */
      async exportTo(docId: string, format: ExportFormat, path: string) {
        await writeExport(docId, format, await contextFor(docId), path);
      },
      receive(event: NotepadEvent) {
        if (event.kind === 'open') {
          const state = service().takeHandoff('window');
          if (event.docId) openDoc(event.docId, state && state.docId === event.docId ? state : null);
          if (event.fullscreen) { chromeWindow.fullScreen = true; setFullscreen(true); }
          applyFocus();
        }
      },
    };
    (window as any).NodusNotepad = api;
    const unregister = service().registerView({
      id: viewId, layout: 'window', win: window,
      receive(event: NotepadEvent) {
        if (event.kind === 'pinned') setPinned(event.pinned);
        if (['items', 'docs', 'added'].includes(event.kind)) refresh();
        if (event.kind === 'docs' && event.deleted) closeTab(`doc:${event.id}`);
        handle.current?.receive(event);
      },
      async flush() { await handle.current?.flush(); },
    });
    const start = service().takeOpen();
    const state = service().takeHandoff('window');
    if (start.docId) openDoc(start.docId, state && state.docId === start.docId ? state : null);
    if (start.fullscreen) { chromeWindow.fullScreen = true; setFullscreen(true); }
    applyFocus();
    const remember = () => service().rememberWindow(window);
    // React does not unmount when the window closes: let the edits go, then release the
    // documents this window held so the sidebar can edit them.
    const onUnload = () => { remember(); void Promise.resolve(handle.current?.flush()).finally(unregister); };
    window.addEventListener('resize', remember);
    window.addEventListener('unload', onUnload);
    const onFull = () => setFullscreen(Boolean(chromeWindow.fullScreen));
    window.addEventListener('fullscreen', onFull);
    window.addEventListener('sizemodechange', onFull);
    return () => { unregister(); window.removeEventListener('resize', remember); window.removeEventListener('unload', onUnload); window.removeEventListener('fullscreen', onFull); window.removeEventListener('sizemodechange', onFull); };
  }, [viewId]);

  // The layout and open tabs come back next time.
  useEffect(() => {
    service().setSession({ tabs: tabs.map(tab => tab.docId), active, left, right, leftOpen, rightOpen, rightTab });
  }, [tabs, active, left, right, leftOpen, rightOpen, rightTab]);

  useEffect(() => {
    const title = tabs.find(tab => tab.docId === active)?.title;
    document.title = title ? `${title} · ${tr('app.name')}` : tr('app.name');
  }, [tabs, active]);

  const closeTab = (docId: string) => {
    setTabs(list => {
      const index = list.findIndex(tab => tab.docId === docId);
      if (index < 0) return list;
      const next = list.filter(tab => tab.docId !== docId);
      setActive(current => current === docId ? (next[index] ?? next[index - 1])?.docId ?? '' : current);
      return next;
    });
  };
  const toSidebar = (state: HandoffState) => {
    service().openInSidebar({ docId: state.docId, state });
    closeTab(state.docId);
  };
  const toggleFullscreen = () => { chromeWindow.fullScreen = !chromeWindow.fullScreen; setFullscreen(!fullscreen); };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === 's') { event.preventDefault(); void handle.current?.flush(); }
      else if (mod && event.key.toLowerCase() === 'w' && active) { event.preventDefault(); void handle.current?.flush().then(() => closeTab(active)); }
      else if (mod && event.shiftKey && event.key.toLowerCase() === 'f') { event.preventDefault(); setFocus(value => !value); }
      else if (event.key === 'Escape' && focus && !document.querySelector('.zs-modal, .zs-menu')) setFocus(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, focus]);

  const panelTabs = WINDOW_PANELS.filter(panel => !panel.docsOnly || !isNoteDoc(active));
  const shownRight: PanelId | null = rightOpen && active ? (panelTabs.some(panel => panel.id === rightTab) ? rightTab : panelTabs[0].id) : null;
  const showLeft = leftOpen && !focus;
  const showRight = Boolean(shownRight) && !focus;

  const tabMenu = (event: React.MouseEvent, tab: Tab) => menu([
    { label: tr('act.close'), icon: 'x', run: () => closeTab(tab.docId) },
    { label: tr('act.closeOthers'), run: () => { setTabs(list => list.filter(other => other.docId === tab.docId)); setActive(tab.docId); } },
    { label: tr('act.toSidebar'), icon: 'sidebar', run: () => service().openInSidebar({ docId: tab.docId }) },
  ], event);

  return <div className={`zs-app zs-app--window${focus ? ' zs-app--focus' : ''}`}>
    <header className="zs-win-bar">
      <IconButton icon="sidebar" label={tr('win.toggleLeft')} active={showLeft} onClick={() => { setFocus(false); setLeftOpen(value => !value); }} />
      <div className="zs-tabs" role="tablist">
        {tabs.map(tab => <div key={tab.docId} role="tab" aria-selected={tab.docId === active} className={`zs-tab${tab.docId === active ? ' is-active' : ''}`}
          onClick={() => { setInitial(null); setActive(tab.docId); }} onAuxClick={event => { if (event.button === 1) closeTab(tab.docId); }} onContextMenu={event => { event.preventDefault(); tabMenu(event, tab); }} title={tab.title}>
          <Icon name={isNoteDoc(tab.docId) ? 'notes' : 'layers'} size={12} />
          <span className="zs-ellipsis">{tab.title || tr('card.untitled')}</span>
          {pinned?.docId === tab.docId && <Icon name="pin" size={11} className="zs-pin" />}
          <button type="button" className="zs-tab-close" aria-label={tr('act.close')} onClick={event => { event.stopPropagation(); if (tab.docId === active) void handle.current?.flush().then(() => closeTab(tab.docId)); else closeTab(tab.docId); }}><Icon name="x" size={11} /></button>
        </div>)}
      </div>
      <IconButton icon="focus" label={tr('win.focus')} active={focus} onClick={() => setFocus(value => !value)} />
      <IconButton icon={fullscreen ? 'minimize' : 'maximize'} label={fullscreen ? tr('win.exitFullscreen') : tr('win.fullscreen')} onClick={toggleFullscreen} />
      <IconButton icon="sidebar" className="zs-flip" label={tr('win.toggleRight')} active={showRight} onClick={() => { setFocus(false); setRightOpen(value => !value); }} />
    </header>
    <div className="zs-win-body">
      {showLeft && <aside className="zs-pane zs-pane--left" style={{ width: left }}>
        <Explorer key={explorerKey} layout="window" item={item} activeDocId={active || null} pinnedDocId={pinned?.docId ?? null} refreshKey={refreshKey}
          onOpen={docId => openDoc(docId)} onExport={docId => shared.onExport(docId)} onImport={() => void shared.onImport()} onPickReference={shared.onPickReference} />
        <Resizer side="left" onResize={delta => setLeft(width => Math.max(220, Math.min(560, width + delta)))} />
      </aside>}
      <main className="zs-pane zs-pane--center">
        {active ? <ErrorBoundary key={active} onError={reportNotepadError}
          fallback={(error, reset) => crashedView(error, reset, () => { closeTab(active); })}>
          <DocumentView key={active} ref={handle} docId={active} viewId={viewId} layout="window" initial={initial?.docId === active ? initial : null}
            panel={showRight ? shownRight : null} onPanel={next => { if (next) { setRightTab(next); setRightOpen(true); setFocus(false); } else setRightOpen(false); }}
            panelSlot={slot} focus={focus}
            onToSidebar={toSidebar}
            onOpenDoc={docId => openDoc(docId)}
            onExport={shared.onExport}
            onTitle={title => setTabs(list => list.map(tab => tab.docId === active ? { ...tab, title } : tab))}
            onClosed={() => closeTab(active)}
            onPickReference={shared.onPickReference}
            onPickDocument={shared.onPickDocument} />
        </ErrorBoundary>
          : <Empty icon="notes" text={tr('tabs.empty')}>
            <button type="button" className="zs-btn" onClick={() => setLeftOpen(true)}>{tr('win.toggleLeft')}</button>
          </Empty>}
      </main>
      {showRight && <aside className="zs-pane zs-pane--right" style={{ width: right }}>
        <Resizer side="right" onResize={delta => setRight(width => Math.max(260, Math.min(640, width - delta)))} />
        <nav className="zs-panel-tabs" aria-label={tr('win.tools')}>
          {panelTabs.map(panel => <IconButton key={panel.id} icon={panel.icon} label={tr(panel.label)} active={panel.id === shownRight} onClick={() => setRightTab(panel.id)} />)}
          <span className="zs-grow" />
          <IconButton icon="x" label={tr('act.close')} onClick={() => setRightOpen(false)} />
        </nav>
        <div className="zs-panel-slot" ref={setSlot} />
      </aside>}
    </div>
    {shared.dialogs}
  </div>;
}

