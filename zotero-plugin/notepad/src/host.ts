// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The Notepad page runs with chrome privileges inside Zotero. notepad-boot.js
 * puts Zotero and the session-long Notepad service on the window before the
 * bundle loads; everything here reaches them through these accessors.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export type ZoteroItem = any;
export type ZoteroGlobal = any;

export interface NotepadEvent { kind: string; [key: string]: any }
export interface NotepadServiceApi {
  strings(key: string, vars?: Record<string, unknown>): string;
  version(): string;
  paths(): { root: string; docs: string; assets: string };
  listDocs(): Promise<DocSummary[]>;
  readDoc(id: string): Promise<AdvancedDoc | null>;
  writeDoc(doc: AdvancedDoc, options?: { snapshot?: boolean; reason?: string }): Promise<DocSummary>;
  createDoc(init?: Partial<AdvancedDoc>): Promise<AdvancedDoc>;
  deleteDoc(id: string): Promise<boolean>;
  restoreDoc(id: string): Promise<AdvancedDoc | null>;
  saveAsset(bytes: Uint8Array, ext: string): Promise<string>;
  assetPath(name: string): string;
  addHistory(docId: string, entry: Record<string, unknown>): Promise<number>;
  listHistory(docId: string): Promise<HistoryEntry[]>;
  readHistory(docId: string, time: number): Promise<any>;
  writeDraft(docId: string, data: Record<string, unknown>): Promise<void>;
  readDraft(docId: string): Promise<any>;
  clearDraft(docId: string): Promise<void>;
  noteDocId(item: ZoteroItem): string;
  noteFromDocId(docId: string): ZoteroItem | null;
  newNote(options?: { parentID?: number | null; libraryID?: number | null; collectionID?: number | null; html?: string }): Promise<ZoteroItem>;
  embedImages(note: ZoteroItem, doc: Document): Promise<void>;
  registerView(view: { id: string; layout: string; win?: Window; receive(event: NotepadEvent): void; flush?(): Promise<void> }): () => void;
  broadcast(event: NotepadEvent, exceptViewId?: string | null): void;
  acquire(docId: string, viewId: string, options?: { force?: boolean }): { ok: boolean; holder?: string };
  release(docId: string, viewId: string): void;
  holderOf(docId: string): { viewId: string; layout: string } | null;
  publishLive(docId: string, viewId: string, state: unknown): void;
  setActive(viewId: string, docId: string | null, title?: string, kind?: string): void;
  getActive(): { docId: string; title: string } | null;
  setHandoff(state: HandoffState | null): void;
  takeHandoff(layout: string): HandoffState | null;
  openWindow(options?: { docId?: string; state?: HandoffState | null; fullscreen?: boolean }): Window;
  takeOpen(): { docId: string; fullscreen?: boolean };
  takeFocus(): { collectionID: number; libraryID: number } | null;
  rememberWindow(win: Window): void;
  isWindowOpen(): boolean;
  openInSidebar(options?: { docId?: string; state?: HandoffState | null }): void;
  getPinned(): { docId: string; title: string } | null;
  setPinned(value: { docId: string; title: string } | null): void;
  getSession(): SessionState;
  setSession(value: SessionState): void;
  getSettings(): NotepadSettings;
  setSettings(patch: Partial<NotepadSettings>): NotepadSettings;
  add(payloads: Payload[], options?: { target?: AddTarget | null; mode?: string; parent?: Window | null; open?: boolean }): Promise<{ docId: string; title: string } | null>;
  contentFor(payloads: Payload[], mode: string): Promise<{ html: string; citationItems: CitationItemData[] }>;
  takeInbox(docId: string): Promise<Array<{ html: string; citationItems: CitationItemData[] }>>;
  openSource(target: { attachmentURI?: string; annotationKey?: string; position?: unknown; pageLabel?: string; libraryID?: number; key?: string }): Promise<boolean>;
  notify(text: string): void;
  activeReader(): any;
  printPdf(html: string, path: string): Promise<void>;
  onChange(listener: (event: NotepadEvent) => void): () => void;
  language(): 'es' | 'en';
}

export interface CitationItemData { uris: string[]; itemData?: any }
export interface DocSummary { id: string; title: string; created: number; modified: number; preview: string; tags: string[]; links: Array<{ libraryID: number; key: string }>; collections: number[]; libraryID: number | null; words: number }
export interface HistoryEntry { time: number; reason: string; title: string; kind: string; size: number }
export interface AcademicSettings { styleId?: string; locale?: string; placement?: 'in-text' | 'note'; bibliography?: boolean; bibliographyTitle?: string }
export interface DraftComment { id: string; blockId: string; quote: string; text: string; created: number; resolved?: boolean }
export interface ManuscriptPart { docId: string; title: string; include: boolean }
export interface AdvancedDoc {
  id: string; format: 'nodus-notepad-document'; version: number; title: string; created: number; modified: number;
  blocks: any[]; notes: Record<string, any>; citationItems: CitationItemData[];
  academic: AcademicSettings; comments: DraftComment[]; manuscript: { parts: ManuscriptPart[] } | null;
  tags: string[]; links: Array<{ libraryID: number; key: string }>; collections: number[]; libraryID: number | null;
  preview: string; words: number;
}
export interface HandoffState { docId: string; mode?: string; selection?: { anchorBlock?: string; from: number; to: number } | null; scrollRatio?: number; blocks?: unknown; notes?: unknown; dirty?: boolean; to?: string }
export interface SessionState { tabs: string[]; active: string; left?: number; right?: number; leftOpen?: boolean; rightOpen?: boolean; rightTab?: string }
export interface NotepadSettings { lastMode?: string; sort?: string; scope?: 'item' | 'all'; styleId?: string; locale?: string; placement?: 'in-text' | 'note'; aiModel?: string; filters?: unknown; fontSize?: number }
export type AddTarget = { docId: string } | { newNote: { parentID?: number | null; collectionID?: number | null } } | { newDoc: true; title?: string };
export type Payload =
  | { kind: 'annotation'; libraryID: number; key: string; mode?: string }
  | { kind: 'selection'; attachmentID: number; text: string; position?: unknown; pageLabel?: string; color?: string; mode?: string }
  | { kind: 'item'; id: number; locator?: string; mode?: string }
  | { kind: 'html'; html: string; mode?: string }
  | { kind: 'text'; text: string; mode?: string }
  | { kind: 'image'; dataURL: string; caption?: string; width?: number; mode?: string };

const g = globalThis as any;
export function Z(): ZoteroGlobal { return g.Zotero; }
export function service(): NotepadServiceApi { return g.NodusNotepadService; }
export function hasHost(): boolean { return Boolean(g.Zotero && g.NodusNotepadService); }
export function pluginVersion(): string { return g.NODUS_NOTEPAD_VERSION || ''; }
export function noteDocId(item: ZoteroItem): string { return `note:${item.libraryID}/${item.key}`; }
export function isNoteDoc(docId: string): boolean { return docId.startsWith('note:'); }
export function advancedId(docId: string): string { return docId.replace(/^doc:/, ''); }

/** Mozilla's file picker; resolves a path or null. */
export async function pickFile(mode: 'open' | 'save', title: string, options: { defaultName?: string; filters?: Array<[string, string]> } = {}): Promise<string | null> {
  const win = window as any;
  const nsIFilePicker = (g.Components as any).interfaces.nsIFilePicker;
  const picker = (g.Components as any).classes['@mozilla.org/filepicker;1'].createInstance(nsIFilePicker);
  const context = win.browsingContext ?? win.docShell?.browsingContext ?? win.top?.browsingContext;
  picker.init(context, title, mode === 'save' ? nsIFilePicker.modeSave : nsIFilePicker.modeOpen);
  for (const [label, pattern] of options.filters ?? []) picker.appendFilter(label, pattern);
  if (options.defaultName) picker.defaultString = options.defaultName;
  const result = await new Promise<number>(resolve => picker.open(resolve));
  if (result === nsIFilePicker.returnCancel) return null;
  return picker.file?.path ?? null;
}
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are not allowed in file names
  return (name || 'document').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'document';
}
