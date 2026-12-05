// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only

/* Nodus for Zotero — Notepad service.
 *
 * Lives for the whole Zotero session (started by bootstrap.js). Notepad shows the same
 * documents in two places, the sidebar section and its own window; this service is what
 * they share: which view is editing a document (one writer at a time, the other follows),
 * the hand-over of an open document between them, the pinned working document, the
 * "Add to Notepad" entry point every other feature uses, and the files of advanced
 * documents.
 *
 * Zotero notes stay in Zotero: their HTML is the only copy. Under the Zotero data
 * directory Notepad keeps only what Zotero has no place for:
 *   nodus-notepad/docs/<id>.json            advanced documents (atomic writes + .bak)
 *   nodus-notepad/assets/<name>             images of advanced documents
 *   nodus-notepad/history/<doc>/<time>.json restorable versions (notes and documents)
 *   nodus-notepad/drafts/<doc>.json         unsaved edits, for crash recovery
 *   nodus-notepad/inbox/<doc>.json          content added to a closed advanced document
 *   nodus-notepad/trash/<id>.json           deleted advanced documents (30 days)
 */
/* eslint-disable no-undef */
const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");
const { setTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
import { NOTES_DIR, noteRestoreAction } from "./backup-core.sys.mjs";

const WINDOW_NAME = "nodus-notepad";
const PICKER_NAME = "nodus-notepad-picker";
const WINDOW_PREF = "nodus.notepadWindow";
const PINNED_PREF = "nodus.notepadPinned";
const SESSION_PREF = "nodus.notepadSession";
const SETTINGS_PREF = "nodus.notepadSettings";
const HISTORY_KEEP = 40;
const TRASH_DAYS = 30;

let pluginVersion = "";
let pluginID = "";
let root = "";
let notepadWindow = null;
let pendingOpen = null;
let handoff = null;
let notifierID = null;
let annotationMenuListener = null;
const menus = [];
const views = new Map();
const holders = new Map();
const listeners = new Set();
const locks = new Map();
let active = null;

const STRINGS = {
  es: {
    "menu.open": "Cuaderno",
    "menu.openNote": "Abrir en el Cuaderno",
    "menu.addItems": "Añadir al Cuaderno",
    "menu.collection": "Abrir notas en el Cuaderno",
    "menu.addAnnotation": "Añadir al Cuaderno",
    "menu.addAnnotations": "Añadir anotaciones al Cuaderno",
    "popup.add": "Añadir al Cuaderno",
    "added": "Añadido a «{title}».",
    "untitled": "Sin título",
    "headline": "Cuaderno",
    "notesRestored": "Copia restaurada: {created} notas recuperadas, {history} con su versión de la copia en el historial.",
    "noAnnotationImage": "[Imagen de la anotación no disponible]",
  },
  en: {
    "menu.open": "Notepad",
    "menu.openNote": "Open in Notepad",
    "menu.addItems": "Add to Notepad",
    "menu.collection": "Open notes in Notepad",
    "menu.addAnnotation": "Add to Notepad",
    "menu.addAnnotations": "Add annotations to Notepad",
    "popup.add": "Add to Notepad",
    "added": "Added to “{title}”.",
    "untitled": "Untitled",
    "headline": "Notepad",
    "notesRestored": "Backup restored: {created} notes recovered, {history} with the backup's version in their history.",
    "noAnnotationImage": "[Annotation image not available]",
  },
};
function lang() { try { return Zotero.Prefs.get("nodus.lang") === "es" ? "es" : "en"; } catch (e) { return "en"; } }
function t(key, vars) {
  const text = (STRINGS[lang()] || STRINGS.en)[key] || key;
  return text.replace(/\{(\w+)\}/g, (m, n) => (vars && n in vars ? String(vars[n]) : m));
}

// ───────────────────────────── files

const P = {
  docs: () => PathUtils.join(root, "docs"),
  doc: (id) => PathUtils.join(root, "docs", safeName(id) + ".json"),
  assets: () => PathUtils.join(root, "assets"),
  history: (docId) => PathUtils.join(root, "history", safeName(docId)),
  drafts: () => PathUtils.join(root, "drafts"),
  draft: (docId) => PathUtils.join(root, "drafts", safeName(docId) + ".json"),
  inbox: (docId) => PathUtils.join(root, "inbox", safeName(docId) + ".json"),
  trash: () => PathUtils.join(root, "trash"),
};
function safeName(id) { return String(id || "").replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 120) || "doc"; }
async function ensureDir(path) { await IOUtils.makeDirectory(path, { ignoreExisting: true, createAncestors: true }); }
async function readJSON(path, fallback = null) {
  try { return JSON.parse(await IOUtils.readUTF8(path)); } catch (e) { return fallback; }
}
/** Write through a temporary file, keeping the previous good version as .bak. */
async function writeJSON(path, value, { backup = false } = {}) {
  await ensureDir(PathUtils.parent(path));
  const text = JSON.stringify(value);
  if (backup && await IOUtils.exists(path)) { try { await IOUtils.copy(path, path + ".bak"); } catch (e) {} }
  await IOUtils.writeUTF8(path, text, { tmpPath: path + ".tmp" });
}
function withLock(key, fn) {
  const previous = locks.get(key) || Promise.resolve();
  const next = previous.catch(() => {}).then(fn);
  locks.set(key, next);
  next.finally(() => { if (locks.get(key) === next) locks.delete(key); }).catch(() => {});
  return next;
}
/** Web APIs a system module may lack: borrow them from the main window. */
function webGlobal(name) {
  if (typeof globalThis[name] !== "undefined") return name === "fetch" ? globalThis.fetch.bind(globalThis) : globalThis[name];
  const win = Zotero.getMainWindow();
  return name === "fetch" ? win.fetch.bind(win) : win[name];
}
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }

// ───────────────────────────── advanced documents

async function listDocs() {
  await ensureDir(P.docs());
  const out = [];
  for (const path of await IOUtils.getChildren(P.docs())) {
    if (!path.endsWith(".json")) continue;
    const doc = await readJSON(path);
    if (!doc || !doc.id) continue;
    out.push(summary(doc));
  }
  return out;
}
function summary(doc) {
  return {
    id: doc.id, title: doc.title || "", created: doc.created || 0, modified: doc.modified || 0,
    preview: String(doc.preview || "").slice(0, 400), tags: doc.tags || [], links: doc.links || [],
    collections: doc.collections || [], libraryID: doc.libraryID || null, words: doc.words || 0,
  };
}
async function readDoc(id) {
  const doc = await readJSON(P.doc(id));
  if (doc && doc.id) return doc;
  // A crash between the temporary file and the rename leaves the previous version.
  const backup = await readJSON(P.doc(id) + ".bak");
  return backup && backup.id ? backup : null;
}
async function writeDoc(doc, { snapshot = false, reason = "auto" } = {}) {
  if (!doc || !doc.id) throw new Error("document without id");
  return withLock("doc:" + doc.id, async () => {
    const previous = await readJSON(P.doc(doc.id));
    if (previous && snapshot) await addHistory("doc:" + doc.id, { kind: "doc", doc: previous, reason, title: previous.title || "" });
    doc.modified = Date.now();
    if (!doc.created) doc.created = doc.modified;
    await writeJSON(P.doc(doc.id), doc, { backup: true });
    emit({ kind: "docs", id: doc.id });
    return summary(doc);
  });
}
async function createDoc(init = {}) {
  const now = Date.now();
  const doc = {
    id: uid(), format: "nodus-notepad-document", version: 1, title: init.title || "", created: now, modified: now,
    blocks: init.blocks || [], notes: init.notes || {}, citationItems: init.citationItems || [],
    academic: init.academic || {}, comments: [], manuscript: init.manuscript || null,
    tags: init.tags || [], links: init.links || [], collections: init.collections || [], libraryID: init.libraryID || null,
    preview: init.preview || "", words: 0,
  };
  await writeDoc(doc);
  return doc;
}
async function deleteDoc(id) {
  const doc = await readDoc(id);
  if (!doc) return false;
  await ensureDir(P.trash());
  await writeJSON(PathUtils.join(P.trash(), safeName(id) + ".json"), { ...doc, deleted: Date.now() });
  await IOUtils.remove(P.doc(id), { ignoreAbsent: true });
  await IOUtils.remove(P.doc(id) + ".bak", { ignoreAbsent: true });
  emit({ kind: "docs", id, deleted: true });
  return true;
}
async function restoreDoc(id) {
  const path = PathUtils.join(P.trash(), safeName(id) + ".json");
  const doc = await readJSON(path);
  if (!doc) return null;
  delete doc.deleted;
  await writeDoc(doc);
  await IOUtils.remove(path, { ignoreAbsent: true });
  return doc;
}
async function purgeTrash() {
  try {
    if (!(await IOUtils.exists(P.trash()))) return;
    const limit = Date.now() - TRASH_DAYS * 86400000;
    for (const path of await IOUtils.getChildren(P.trash())) {
      const doc = await readJSON(path);
      if (!doc || (doc.deleted || 0) < limit) await IOUtils.remove(path, { ignoreAbsent: true });
    }
  } catch (e) { Zotero.logError(e); }
}

// ───────────────────────────── assets of advanced documents

async function saveAsset(bytes, ext) {
  await ensureDir(P.assets());
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = await webGlobal("crypto").subtle.digest("SHA-256", data);
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const name = hash + "." + String(ext || "png").replace(/[^a-z0-9]/gi, "").toLowerCase();
  const path = PathUtils.join(P.assets(), name);
  if (!(await IOUtils.exists(path))) await IOUtils.write(path, data, { tmpPath: path + ".tmp" });
  return name;
}
function assetPath(name) {
  const clean = String(name || "");
  if (!/^[a-f0-9]{64}\.[a-z0-9]{1,5}$/.test(clean)) return "";
  return PathUtils.join(P.assets(), clean);
}

// ───────────────────────────── history and recovery

async function addHistory(docId, entry) {
  const dir = P.history(docId);
  await ensureDir(dir);
  const time = Date.now();
  await writeJSON(PathUtils.join(dir, time + ".json"), { time, ...entry });
  const files = (await IOUtils.getChildren(dir)).filter((p) => p.endsWith(".json")).sort();
  for (const old of files.slice(0, Math.max(0, files.length - HISTORY_KEEP))) await IOUtils.remove(old, { ignoreAbsent: true });
  emit({ kind: "history", docId });
  return time;
}
async function listHistory(docId) {
  const dir = P.history(docId);
  if (!(await IOUtils.exists(dir))) return [];
  const out = [];
  for (const path of (await IOUtils.getChildren(dir)).filter((p) => p.endsWith(".json")).sort().reverse()) {
    const entry = await readJSON(path);
    if (entry) out.push({ time: entry.time, reason: entry.reason || "auto", title: entry.title || "", kind: entry.kind, size: (entry.html || "").length || JSON.stringify(entry.doc || {}).length });
  }
  return out;
}
async function readHistory(docId, time) { return readJSON(PathUtils.join(P.history(docId), Number(time) + ".json")); }
async function writeDraft(docId, data) { await writeJSON(P.draft(docId), { docId, time: Date.now(), ...data }); }
async function readDraft(docId) { return readJSON(P.draft(docId)); }
async function clearDraft(docId) { await IOUtils.remove(P.draft(docId), { ignoreAbsent: true }); }

// ───────────────────────────── views: one writer per document

/** view: { id, layout: "sidebar"|"window"|"picker", receive(event) } */
function registerView(view) {
  views.set(view.id, view);
  return () => dropView(view.id);
}
function dropView(viewId) {
  if (!views.delete(viewId)) return;
  for (const [docId, holder] of [...holders]) if (holder === viewId) { holders.delete(docId); broadcast({ kind: "released", docId }); }
}
/** A view whose page is gone (its window closed before React could unregister it). */
function isDeadView(view, error) {
  try { if (view.win && view.win.closed) return true; } catch (e) { return true; }
  const text = String((error && (error.name || error.message)) || error || "");
  return /NS_ERROR_NOT_INITIALIZED|dead object/i.test(text);
}
function broadcast(event, exceptViewId = null) {
  for (const view of [...views.values()]) {
    if (view.id === exceptViewId) continue;
    if (isDeadView(view, null)) { dropView(view.id); continue; }
    try { view.receive(event); } catch (e) { if (isDeadView(view, e)) dropView(view.id); else Zotero.logError(e); }
  }
  for (const fn of [...listeners]) { try { fn(event); } catch (e) { Zotero.logError(e); } }
}
function emit(event) { broadcast(event); }
/** The view that edits a document. A second view opens it read-only and follows. */
function acquire(docId, viewId, { force = false } = {}) {
  const holder = holders.get(docId);
  if (holder && holder !== viewId && views.has(holder) && !force) return { ok: false, holder: views.get(holder).layout };
  if (holder && holder !== viewId && force) {
    const previous = views.get(holder);
    try { previous && previous.receive({ kind: "revoke", docId, to: viewId }); } catch (e) {}
  }
  holders.set(docId, viewId);
  broadcast({ kind: "acquired", docId, viewId }, viewId);
  return { ok: true };
}
function release(docId, viewId) {
  if (holders.get(docId) !== viewId) return;
  holders.delete(docId);
  broadcast({ kind: "released", docId }, viewId);
}
function holderOf(docId) { const id = holders.get(docId); return id && views.has(id) ? { viewId: id, layout: views.get(id).layout } : null; }
/** Live content from the writing view to the views that follow it. */
function publishLive(docId, viewId, state) { broadcast({ kind: "live", docId, viewId, state }, viewId); }
function setActive(viewId, docId, title, kind) {
  active = docId ? { viewId, docId, title: title || "", kind: kind || "", time: Date.now() } : (active && active.viewId === viewId ? null : active);
  broadcast({ kind: "active", active });
}

// ───────────────────────────── moving between the sidebar and the window

function setHandoff(state) { handoff = state ? { ...state, time: Date.now() } : null; }
function takeHandoff(layout) {
  const h = handoff;
  if (!h || Date.now() - h.time > 60000 || (h.to && h.to !== layout)) return null;
  handoff = null;
  return h;
}
function windowApi() {
  if (!notepadWindow || notepadWindow.closed) return null;
  try { const w = notepadWindow.wrappedJSObject || notepadWindow; return w.NodusNotepad || null; } catch (e) { return null; }
}
/** Open the Notepad window (or bring it forward), optionally on a document. */
function openWindow({ docId = "", state = null, fullscreen = false } = {}) {
  if (state) setHandoff({ ...state, to: "window" });
  pendingOpen = { docId, fullscreen };
  const api = windowApi();
  if (api) {
    try { api.receive({ kind: "open", ...takeOpen() }); } catch (e) { Zotero.logError(e); }
    notepadWindow.focus();
    return notepadWindow;
  }
  const geo = jsonPref(WINDOW_PREF, {});
  const w = Math.max(760, Number(geo.width) || 1360), h = Math.max(520, Number(geo.height) || 880);
  let features = "chrome,dialog=no,resizable,minimizable,titlebar,width=" + w + ",height=" + h;
  if (Number.isFinite(geo.x) && Number.isFinite(geo.y)) features += ",left=" + geo.x + ",top=" + geo.y; else features += ",centerscreen";
  const url = "chrome://nodus/content/notepad.html?layout=window" + (pluginVersion ? "&v=" + encodeURIComponent(pluginVersion) : "");
  notepadWindow = Services.ww.openWindow(null, url, WINDOW_NAME, features, null);
  notepadWindow.addEventListener("load", () => {
    try {
      if (geo.maximized) notepadWindow.maximize();
      if (fullscreen) notepadWindow.fullScreen = true;
    } catch (e) {}
  }, { once: true });
  return notepadWindow;
}
function takeOpen() { const p = pendingOpen; pendingOpen = null; return p || { docId: "" }; }
function rememberWindow(win) {
  try {
    const maximized = win.windowState === win.STATE_MAXIMIZED;
    const prev = jsonPref(WINDOW_PREF, {});
    Zotero.Prefs.set(WINDOW_PREF, JSON.stringify(maximized ? { ...prev, maximized: true } : { x: win.screenX, y: win.screenY, width: win.outerWidth, height: win.outerHeight, maximized: false }));
  } catch (e) {}
}
/** Back to the sidebar: bootstrap opens the panel on the Notepad section. */
let sidebarOpener = null;
function setSidebarOpener(fn) { sidebarOpener = fn; }
function openInSidebar({ docId = "", state = null } = {}) {
  if (state) setHandoff({ ...state, to: "sidebar" });
  const sidebar = [...views.values()].find((v) => v.layout === "sidebar");
  if (sidebar) { try { sidebar.receive({ kind: "open", docId, fromHandoff: !!state }); } catch (e) { Zotero.logError(e); } }
  try { sidebarOpener && sidebarOpener({ docId }); } catch (e) { Zotero.logError(e); }
  const win = Zotero.getMainWindow();
  try { win && win.focus(); } catch (e) {}
}

// ───────────────────────────── preferences

function jsonPref(name, fallback) { try { const v = JSON.parse(Zotero.Prefs.get(name) || "null"); return v && typeof v === "object" ? v : fallback; } catch (e) { return fallback; } }
function getPinned() { return jsonPref(PINNED_PREF, null); }
function setPinned(value) {
  Zotero.Prefs.set(PINNED_PREF, value ? JSON.stringify({ docId: value.docId, title: value.title || "" }) : "");
  broadcast({ kind: "pinned", pinned: getPinned() });
}
function getSession() { return jsonPref(SESSION_PREF, { tabs: [], active: "" }); }
function setSession(value) { Zotero.Prefs.set(SESSION_PREF, JSON.stringify(value || {})); }
function getSettings() { return jsonPref(SETTINGS_PREF, {}); }
function setSettings(patch) {
  const next = { ...getSettings(), ...(patch || {}) };
  Zotero.Prefs.set(SETTINGS_PREF, JSON.stringify(next));
  broadcast({ kind: "settings", settings: next });
  return next;
}

// ───────────────────────────── document identity

/** "note:<libraryID>/<key>" for a Zotero note, "doc:<id>" for an advanced document. */
function noteDocId(item) { return "note:" + item.libraryID + "/" + item.key; }
function noteFromDocId(docId) {
  const m = /^note:(\d+)\/([A-Z0-9]{8})$/.exec(String(docId || ""));
  return m ? Zotero.Items.getByLibraryAndKey(Number(m[1]), m[2]) || null : null;
}
function docTitle(docId) {
  const note = noteFromDocId(docId);
  if (note) return note.getNoteTitle() || t("untitled");
  return "";
}

// ───────────────────────────── content for "Add to Notepad"

function escapeHtml(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function textToHtml(text) {
  return String(text || "").trim().split(/\n{2,}/).map((p) => "<p>" + escapeHtml(p).replace(/\n/g, "<br/>") + "</p>").join("");
}
function quoteMarks() { return lang() === "es" ? ["«", "»"] : ["“", "”"]; }
function citationFor(item, locator, store) {
  const uris = [Zotero.URI.getItemURI(item)];
  const itemData = Zotero.Utilities.Item.itemToCSLJSON(item);
  if (!store.some((entry) => entry.uris.some((u) => uris.includes(u)))) store.push({ uris, itemData });
  const citationItem = { uris };
  if (locator) citationItem.locator = String(locator);
  const citation = { citationItems: [citationItem], properties: {} };
  const withData = JSON.parse(JSON.stringify(citation));
  withData.citationItems[0].itemData = itemData;
  let formatted = "";
  try { formatted = Zotero.EditorInstanceUtilities.formatCitation(withData); } catch (e) { formatted = "(" + escapeHtml(item.getDisplayTitle()) + ")"; }
  return { html: '<span class="citation" data-citation="' + encodeURIComponent(JSON.stringify(citation)) + '">' + formatted + "</span>", citationItem };
}
function topItemOf(attachment) { return attachment && attachment.parentID ? Zotero.Items.get(attachment.parentID) : null; }
async function annotationJSON(annotation) {
  if (annotation.annotationType === "image") {
    try {
      if (!(await Zotero.Annotations.hasCacheImage(annotation))) await Zotero.PDFWorker.renderAttachmentAnnotations(annotation.parentID);
    } catch (e) { Zotero.debug(e); }
  }
  const json = await Zotero.Annotations.toJSON(annotation);
  json.id = annotation.key;
  json.attachmentItemID = annotation.parentID;
  return json;
}
function imageSize(json) {
  try {
    const rect = json.position.rects[0];
    const width = Math.round((rect[2] - rect[0]) * (96 / 72) * 1.25);
    return { width, height: Math.round(((rect[3] - rect[1]) * width) / (rect[2] - rect[0])) };
  } catch (e) { return { width: 400, height: 0 }; }
}
/** One payload as Zotero note HTML in the chosen insertion mode. */
async function payloadHtml(payload, mode, citationItems) {
  const [open, close] = quoteMarks();
  if (payload.kind === "annotation") {
    const annotation = Zotero.Items.getByLibraryAndKey(payload.libraryID, payload.key);
    if (!annotation || !annotation.isAnnotation()) return "";
    const json = await annotationJSON(annotation);
    const attachment = Zotero.Items.get(annotation.parentID);
    const top = topItemOf(attachment);
    const stored = { attachmentURI: Zotero.URI.getItemURI(attachment), annotationKey: annotation.key, color: json.color, pageLabel: json.pageLabel, position: json.position };
    const cite = top ? citationFor(top, json.pageLabel, citationItems) : null;
    if (cite) stored.citationItem = cite.citationItem;
    const data = encodeURIComponent(JSON.stringify(stored));
    const text = json.text ? escapeHtml(json.text.trim()).replace(/\n/g, "<br/>") : "";
    const comment = json.comment ? escapeHtml(json.comment.trim()).replace(/\n/g, "<br/>") : "";
    const type = json.type === "underline" ? "underline" : "highlight";
    const span = text ? '<span class="' + type + '" data-annotation="' + data + '">' + open + text + close + "</span>" : "";
    const citation = cite ? cite.html : "";
    if (json.type === "image" || json.type === "ink" || mode === "image") {
      const size = imageSize(json);
      const img = json.image ? '<img src="' + escapeHtml(json.image) + '" width="' + size.width + '"' + (size.height ? ' height="' + size.height + '"' : "") + ' data-annotation="' + data + '"/>' : escapeHtml(t("noAnnotationImage"));
      return "<p>" + img + (citation ? "<br/>" + citation : "") + (comment && mode !== "fragment" ? " " + comment : "") + "</p>";
    }
    switch (mode) {
      case "fragment": return span ? "<p>" + span + "</p>" : comment ? "<p>" + comment + "</p>" : "";
      case "comment": return comment ? "<p>" + comment + "</p>" : "";
      case "cite": return citation ? "<p>" + citation + "</p>" : "";
      case "annotationComment": return "<p>" + [span, citation, comment].filter(Boolean).join(" ") + "</p>";
      default: return "<p>" + [span, citation].filter(Boolean).join(" ") + "</p>";
    }
  }
  if (payload.kind === "selection") {
    const attachment = Zotero.Items.get(payload.attachmentID);
    if (!attachment) return textToHtml(payload.text);
    const top = topItemOf(attachment);
    const stored = { attachmentURI: Zotero.URI.getItemURI(attachment), pageLabel: payload.pageLabel || "", position: payload.position || null, color: payload.color || "#ffd400" };
    const cite = top ? citationFor(top, payload.pageLabel, citationItems) : null;
    if (cite) stored.citationItem = cite.citationItem;
    const text = escapeHtml(String(payload.text || "").trim()).replace(/\n/g, "<br/>");
    const span = '<span class="highlight" data-annotation="' + encodeURIComponent(JSON.stringify(stored)) + '">' + open + text + close + "</span>";
    if (mode === "cite") return cite ? "<p>" + cite.html + "</p>" : "";
    if (mode === "fragment") return "<p>" + span + "</p>";
    return "<p>" + span + (cite ? " " + cite.html : "") + "</p>";
  }
  if (payload.kind === "item") {
    const item = Zotero.Items.get(payload.id) || (payload.libraryID && Zotero.Items.getByLibraryAndKey(payload.libraryID, payload.key));
    if (!item) return "";
    if (item.isNote()) {
      if (mode === "link") return '<p><a href="zotero://select/library/items/' + item.key + '">' + escapeHtml(item.getNoteTitle() || t("untitled")) + "</a></p>";
      return noteBody(item.getNote(), citationItems);
    }
    if (item.isAnnotation()) return payloadHtml({ kind: "annotation", libraryID: item.libraryID, key: item.key }, mode, citationItems);
    const regular = item.isRegularItem() ? item : topItemOf(item);
    if (!regular) return "";
    return "<p>" + citationFor(regular, payload.locator || "", citationItems).html + "</p>";
  }
  if (payload.kind === "html") return String(payload.html || "");
  if (payload.kind === "text") return textToHtml(payload.text);
  if (payload.kind === "image") {
    const caption = payload.caption ? "<p>" + escapeHtml(payload.caption) + "</p>" : "";
    const src = payload.dataURL || bytesToDataURL(payload.bytes, payload.name);
    if (!src) return "";
    return '<p><img src="' + escapeHtml(src) + '"' + (payload.width ? ' width="' + Number(payload.width) + '"' : "") + "/></p>" + caption;
  }
  return "";
}
const IMAGE_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };
function bytesToDataURL(bytes, name) {
  if (!bytes || !bytes.length) return "";
  const type = IMAGE_TYPES[String(name || "").split(".").pop().toLowerCase()] || "image/png";
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, Array.from(bytes.subarray ? bytes.subarray(i, i + 0x8000) : bytes.slice(i, i + 0x8000)));
  const encode = typeof btoa === "function" ? btoa : (value) => Zotero.getMainWindow().btoa(value);
  return "data:" + type + ";base64," + encode(binary);
}
/** The body of another note, with its stored citation items merged in. */
function noteBody(html, citationItems) {
  const win = Zotero.getMainWindow();
  const doc = new win.DOMParser().parseFromString(String(html || ""), "text/html");
  const wrapper = doc.body.firstElementChild && doc.body.firstElementChild.hasAttribute("data-citation-items") ? doc.body.firstElementChild : null;
  if (wrapper) {
    try {
      for (const entry of JSON.parse(decodeURIComponent(wrapper.getAttribute("data-citation-items"))) || []) {
        if (!citationItems.some((c) => c.uris.some((u) => entry.uris.includes(u)))) citationItems.push(entry);
      }
    } catch (e) {}
    return wrapper.innerHTML;
  }
  return doc.body.innerHTML;
}
async function contentFor(payloads, mode) {
  const citationItems = [];
  const parts = [];
  for (const payload of payloads || []) {
    try {
      const html = await payloadHtml(payload, payload.mode || mode, citationItems);
      if (html) parts.push(html);
    } catch (e) { Zotero.logError(e); }
  }
  return { html: parts.join("\n"), citationItems };
}

// ───────────────────────────── writing into a note nobody has open

/** Images that arrived as data: URLs become embedded-image attachments of the note. */
async function embedImages(note, doc) {
  for (const img of [...doc.querySelectorAll("img[src^='data:']")]) {
    try {
      const response = await webGlobal("fetch")(img.getAttribute("src"));
      const blob = await response.blob();
      const attachment = await Zotero.Attachments.importEmbeddedImage({ blob, parentItemID: note.id });
      img.removeAttribute("src");
      img.setAttribute("data-attachment-key", attachment.key);
    } catch (e) { Zotero.logError(e); }
  }
}
async function appendToNote(note, html, citationItems) {
  return withLock("note:" + note.id, async () => {
    const previous = note.getNote();
    await addHistory(noteDocId(note), { kind: "note", html: previous, reason: "external", title: note.getNoteTitle() });
    const win = Zotero.getMainWindow();
    const doc = new win.DOMParser().parseFromString(previous || "", "text/html");
    let wrapper = doc.body.firstElementChild && doc.body.firstElementChild.localName === "div" && doc.body.firstElementChild.hasAttribute("data-schema-version") ? doc.body.firstElementChild : null;
    if (!wrapper) {
      wrapper = doc.createElement("div");
      wrapper.setAttribute("data-schema-version", "9");
      while (doc.body.firstChild) wrapper.append(doc.body.firstChild);
      doc.body.append(wrapper);
    }
    const fragment = new win.DOMParser().parseFromString("<body>" + html + "</body>", "text/html");
    for (const node of [...fragment.body.childNodes]) wrapper.append(doc.importNode(node, true));
    if (citationItems.length) {
      let stored = [];
      try { stored = JSON.parse(decodeURIComponent(wrapper.getAttribute("data-citation-items") || "%5B%5D")) || []; } catch (e) {}
      for (const entry of citationItems) if (!stored.some((s) => s.uris.some((u) => entry.uris.includes(u)))) stored.push(entry);
      wrapper.setAttribute("data-citation-items", encodeURIComponent(JSON.stringify(stored)));
    }
    if (doc.querySelector("img[src^='data:']")) {
      if (!note.id) await note.saveTx();
      await embedImages(note, doc);
    }
    note.setNote(wrapper.outerHTML);
    await note.saveTx();
    return note;
  });
}
async function newNote({ parentID = null, libraryID = null, collectionID = null, html = "" } = {}) {
  const note = new Zotero.Item("note");
  const parent = parentID ? Zotero.Items.get(parentID) : null;
  note.libraryID = parent ? parent.libraryID : (libraryID || Zotero.Libraries.userLibraryID);
  if (parent) note.parentID = parent.id;
  else if (collectionID) note.addToCollection(collectionID);
  // Zotero stores a note as <div class="zotero-note znv1">…</div> and normalises an empty
  // one to an empty paragraph; start there so the first save does not rewrite it.
  note.setNote(html || '<div data-schema-version="9"><p></p></div>');
  await note.saveTx();
  return note;
}

/** Add content to Notepad. target: {docId} | {newNote:{parentID?}} | {newDoc:true} | null (ask). */
async function add(payloads, { target = null, mode = "fragmentCite", parent = null, open = false } = {}) {
  let choice = target ? { target, mode, open } : null;
  if (!choice) choice = await pick(parent, payloads);
  if (!choice) return null;
  mode = choice.mode || mode;
  const { html, citationItems } = await contentFor(payloads, mode);
  if (!html) return null;
  let docId = choice.target.docId || "";
  if (choice.target.newNote) {
    const note = await newNote({ parentID: choice.target.newNote.parentID || null, collectionID: choice.target.newNote.collectionID || null });
    docId = noteDocId(note);
  } else if (choice.target.newDoc) {
    docId = "doc:" + (await createDoc({ title: choice.target.title || "" })).id;
  }
  const holder = holderOf(docId);
  if (holder) {
    const view = views.get(holder.viewId);
    view.receive({ kind: "insert", docId, html, citationItems });
  } else if (docId.startsWith("note:")) {
    const note = noteFromDocId(docId);
    if (!note) throw new Error("note not found");
    await appendToNote(note, html, citationItems);
  } else {
    const path = P.inbox(docId.slice(4));
    const inbox = (await readJSON(path)) || { entries: [] };
    inbox.entries.push({ time: Date.now(), html, citationItems });
    await writeJSON(path, inbox);
  }
  const title = choice.title || docTitle(docId) || t("untitled");
  if (choice.open || open) {
    const view = holder ? views.get(holder.viewId) : null;
    if (view && view.layout === "window") openWindow({ docId }); else openInSidebar({ docId });
  } else if (!holder || views.get(holder.viewId).layout !== "window") notify(t("added", { title }));
  emit({ kind: "added", docId });
  return { docId, title };
}
async function takeInbox(docId) {
  const path = P.inbox(String(docId).replace(/^doc:/, ""));
  const inbox = await readJSON(path);
  if (!inbox) return [];
  await IOUtils.remove(path, { ignoreAbsent: true });
  return inbox.entries || [];
}
function notify(text) {
  try {
    const pw = new Zotero.ProgressWindow({ closeOnClick: true });
    pw.changeHeadline(t("headline"));
    pw.addDescription(text);
    pw.show();
    pw.startCloseTimer(3500);
  } catch (e) {}
}
/** The picker (a small modal window of the Notepad bundle). Resolves {target, mode, open, title} | null. */
async function pick(parent, payloads) {
  const reader = activeReader();
  const args = {
    payloads: (payloads || []).map((p) => ({ kind: p.kind, libraryID: p.libraryID, key: p.key, id: p.id, attachmentID: p.attachmentID, text: String(p.text || p.caption || p.name || "").slice(0, 400), html: p.html ? String(p.html).slice(0, 2000) : "" })),
    active: active ? { docId: active.docId, title: active.title } : null,
    pinned: getPinned(),
    readerItemID: reader ? reader.itemID : null,
    settings: getSettings(),
    result: null,
    version: pluginVersion,
  };
  args.wrappedJSObject = args;
  const url = "chrome://nodus/content/notepad.html?layout=picker" + (pluginVersion ? "&v=" + encodeURIComponent(pluginVersion) : "");
  const owner = parent || Zotero.getMainWindow();
  Services.ww.openWindow(owner, url, PICKER_NAME, "chrome,modal,centerscreen,dialog,resizable=yes,width=460,height=600", args);
  const result = args.result || null;
  if (result && result.mode) setSettings({ lastMode: result.mode });
  return result;
}
function activeReader() {
  try {
    const win = Zotero.getMainWindow();
    const tabID = win && win.Zotero_Tabs && win.Zotero_Tabs.selectedID;
    return tabID ? Zotero.Reader.getByTabID(tabID) : null;
  } catch (e) { return null; }
}

// ───────────────────────────── opening sources

/** Open the document an annotation (or a stored position) belongs to, at its place. */
async function openSource({ attachmentURI = "", annotationKey = "", position = null, pageLabel = "", libraryID = null, key = "" } = {}) {
  let attachment = null;
  if (attachmentURI) attachment = await Zotero.URI.getURIItem(attachmentURI);
  if (!attachment && libraryID && key) {
    const annotation = Zotero.Items.getByLibraryAndKey(libraryID, key);
    if (annotation && annotation.isAnnotation()) { attachment = Zotero.Items.get(annotation.parentID); annotationKey = annotation.key; }
  }
  if (!attachment) return false;
  const location = {};
  if (annotationKey && attachment.getAnnotations().some((a) => a.key === annotationKey)) location.annotationID = annotationKey;
  else if (position) location.position = position;
  else if (pageLabel) location.pageLabel = pageLabel;
  await Zotero.Reader.open(attachment.id, location, { openInBackground: false });
  try { Zotero.getMainWindow().focus(); } catch (e) {}
  return true;
}

// ───────────────────────────── menus and the reader

function registerMenus() {
  const addMenu = (menuID, target, onShowing, onCommand) => {
    try {
      const key = Zotero.MenuManager.registerMenu({ menuID, pluginID, target, menus: [{ menuType: "menuitem", onShowing, onCommand }] });
      if (key) menus.push(key);
    } catch (e) { Zotero.logError(e); }
  };
  addMenu("nodus-notepad-items", "main/library/item",
    (_e, ctx) => {
      const items = ctx.items || [];
      const single = items.length === 1 && items[0].isNote();
      ctx.menuElem.setAttribute("label", t(single ? "menu.openNote" : "menu.addItems"));
      ctx.setVisible(items.length > 0);
    },
    (_e, ctx) => {
      const items = ctx.items || [];
      if (items.length === 1 && items[0].isNote()) { openInSidebar({ docId: noteDocId(items[0]) }); return; }
      add(items.map((i) => ({ kind: "item", id: i.id })), { parent: ctx.menuElem.ownerDocument.defaultView }).catch(Zotero.logError);
    });
  addMenu("nodus-notepad-tools", "main/menubar/tools",
    (_e, ctx) => ctx.menuElem.setAttribute("label", t("menu.open")),
    () => openWindow({}));
  addMenu("nodus-notepad-collection", "main/library/collection",
    (_e, ctx) => { ctx.menuElem.setAttribute("label", t("menu.collection")); const row = ctx.collectionTreeRow; ctx.setVisible(!!(row && row.isCollection && row.isCollection())); },
    (_e, ctx) => { const row = ctx.collectionTreeRow; pendingFocus = row && row.ref ? { collectionID: row.ref.id, libraryID: row.ref.libraryID } : null; openWindow({}); });
  annotationMenuListener = (event) => {
    try {
      const { reader, params, append } = event;
      const keys = (params && params.ids) || [];
      if (!keys.length || !reader) return;
      const attachment = Zotero.Items.get(reader.itemID);
      if (!attachment) return;
      append({
        label: t(keys.length > 1 ? "menu.addAnnotations" : "menu.addAnnotation"),
        onCommand: () => add(keys.map((key) => ({ kind: "annotation", libraryID: attachment.libraryID, key })), { parent: Zotero.getMainWindow() }).catch(Zotero.logError),
      });
    } catch (e) { Zotero.logError(e); }
  };
  try { Zotero.Reader.registerEventListener("createAnnotationContextMenu", annotationMenuListener, pluginID); } catch (e) { Zotero.logError(e); }
}
let pendingFocus = null;
function takeFocus() { const f = pendingFocus; pendingFocus = null; return f; }

/** Notes edited elsewhere (Zotero's editor, sync, another plugin) reach every view. */
function startNotifier() {
  notifierID = Zotero.Notifier.registerObserver({
    notify(event, type, ids, extraData) {
      if (type !== "item") return;
      if (!["modify", "trash", "delete", "add", "refresh"].includes(event)) return;
      broadcast({ kind: "items", event, ids: ids.slice(0, 2000), extra: event === "delete" ? extraData : null });
    },
  }, ["item"], "nodusNotepad");
}

// ───────────────────────────── notes from a restored backup

/**
 * A backup restored at startup leaves its Zotero notes in <data>/nodus-notepad-notes/.
 * Missing notes come back with their key (links and citations to them still work),
 * under their parent or in their collections, with tags, related items and images.
 * A note that is still in Zotero is never overwritten: if its text differs, the
 * backed-up text becomes a version in its history.
 */
async function restoreBackedUpNotes() {
  const dir = PathUtils.join(Zotero.DataDirectory.dir, NOTES_DIR);
  if (!(await IOUtils.exists(dir))) return null;
  try { await Zotero.Schema.schemaUpdatePromise; } catch (e) {}
  const result = { at: Date.now(), created: 0, same: 0, history: 0, failed: 0 };
  const created = [];
  const files = (await IOUtils.getChildren(dir)).filter((p) => p.endsWith(".json")).sort();
  for (const path of files) {
    let record = null;
    try { record = JSON.parse(await IOUtils.readUTF8(path)); } catch (e) { result.failed++; continue; }
    try {
      if (!record || !Zotero.Libraries.exists(Number(record.libraryID)) || !Zotero.Libraries.get(Number(record.libraryID)).editable) { result.failed++; continue; }
      const current = Zotero.Items.getByLibraryAndKey(Number(record.libraryID), record.key) || null;
      const action = noteRestoreAction(record, current ? { isNote: current.isNote(), html: current.isNote() ? current.getNote() : "" } : null);
      if (action === "skip") { result.failed++; continue; }
      if (action === "same") { result.same++; continue; }
      if (action === "history") {
        await addHistory(noteDocId(current), { kind: "note", html: record.html, reason: "backup", title: record.title || "" });
        result.history++;
        continue;
      }
      created.push({ note: await noteFromRecord(record, action === "create"), record });
      result.created++;
    } catch (e) { Zotero.logError(e); result.failed++; }
  }
  // Related items once every note is back, so notes related to each other find each other.
  for (const { note, record } of created) {
    for (const ref of record.related || []) {
      const other = Zotero.Items.getByLibraryAndKey(Number(ref.libraryID), ref.key);
      if (!other || other.libraryID !== note.libraryID) continue;
      try {
        if (note.addRelatedItem(other)) await note.saveTx({ skipDateModifiedUpdate: true });
        if (other.addRelatedItem(note)) await other.saveTx({ skipDateModifiedUpdate: true });
      } catch (e) { Zotero.logError(e); }
    }
  }
  await IOUtils.remove(dir, { recursive: true, ignoreAbsent: true });
  try { Zotero.Prefs.set("nodus.notepadNotesRestore", JSON.stringify(result)); } catch (e) {}
  if (result.created || result.history) notify(t("notesRestored", { created: result.created, history: result.history }));
  emit({ kind: "items", event: "add", ids: created.map((c) => c.note.id) });
  return result;
}
async function noteFromRecord(record, keepKey) {
  const libraryID = Number(record.libraryID);
  // A new item with a chosen key, as Zotero's sync creates one: after setting the key,
  // loadPrimaryData finds no row and marks the item as new; without it setNote throws.
  let note = new Zotero.Item("note");
  note.libraryID = libraryID;
  if (keepKey) {
    try { note.key = record.key; await note.loadPrimaryData(); }
    catch (e) { Zotero.logError(e); note = new Zotero.Item("note"); note.libraryID = libraryID; }
  }
  const parent = record.parentKey ? Zotero.Items.getByLibraryAndKey(libraryID, record.parentKey) : null;
  if (parent && parent.isRegularItem() && !parent.deleted) note.parentID = parent.id;
  else {
    for (const key of record.collectionKeys || []) {
      const collection = Zotero.Collections.getByLibraryAndKey(libraryID, key);
      if (collection && !collection.deleted) note.addToCollection(collection.id);
    }
  }
  for (const tag of record.tags || []) if (tag && tag.tag) note.addTag(String(tag.tag), Number(tag.type) || 0);
  note.setNote(String(record.html || ""));
  await note.saveTx({ notifierData: { nodusNotepad: true } });
  // Embedded images come back as new image attachments of the note; the HTML follows their new keys.
  let html = note.getNote();
  const win = Zotero.getMainWindow();
  for (const image of record.images || []) {
    try {
      const binary = (win || globalThis).atob(String(image.data || ""));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const blob = new win.Blob([bytes], { type: image.contentType || "image/png" });
      const attachment = await Zotero.Attachments.importEmbeddedImage({ blob, parentItemID: note.id, saveOptions: { notifierData: { nodusNotepad: true } } });
      if (attachment && image.key) html = html.split('data-attachment-key="' + image.key + '"').join('data-attachment-key="' + attachment.key + '"');
    } catch (e) { Zotero.logError(e); }
  }
  if (html !== note.getNote()) { note.setNote(html); await note.saveTx({ notifierData: { nodusNotepad: true } }); }
  return note;
}

// ───────────────────────────── PDF

/** Print standalone HTML (the HTML export) to a PDF file with Gecko's PDF printer. */
async function printPdf(html, path) {
  const dir = await IOUtils.createUniqueDirectory(PathUtils.tempDir, "nodus-notepad-pdf");
  const file = PathUtils.join(dir, "document.html");
  const staging = PathUtils.join(dir, "document.pdf");
  await IOUtils.writeUTF8(file, html);
  // Zotero's own hidden browser: a remote <browser> in the main window that it moves to
  // the process the URL needs. A plain in-process content browser never leaves
  // about:blank for a file: URL in Zotero 9.
  const { HiddenBrowser } = ChromeUtils.importESModule("chrome://zotero/content/HiddenBrowser.mjs");
  const browser = new HiddenBrowser({ useHiddenFrame: false, blockRemoteResources: true });
  try {
    if (!(await browser.load(PathUtils.toFileURI(file)))) throw new Error("The document to print did not load");
    await browser.waitForDocument();
    const settings = Cc["@mozilla.org/gfx/printsettings-service;1"].getService(Ci.nsIPrintSettingsService).createNewPrintSettings();
    const native = Ci.nsIPrintSettings;
    const margin = 20 / 25.4;
    Object.assign(settings, {
      printerName: "Mozilla Save to PDF",
      paperWidth: 210, paperHeight: 297, paperSizeUnit: native.kPaperSizeMillimeters, orientation: native.kPortraitOrientation,
      unwriteableMarginTop: 0, unwriteableMarginBottom: 0, unwriteableMarginLeft: 0, unwriteableMarginRight: 0,
      marginTop: margin, marginBottom: margin, marginLeft: margin, marginRight: margin,
      scaling: 1, shrinkToFit: true, printInColor: true, printBGColors: true, printBGImages: true,
      headerStrLeft: "", headerStrCenter: "", headerStrRight: "", footerStrLeft: "", footerStrCenter: "&P", footerStrRight: "",
      printSilent: true, outputFormat: native.kOutputFormatPDF, outputDestination: native.kOutputDestinationFile,
    });
    settings.toFileName = staging;
    await browser.browsingContext.print(settings);
    await IOUtils.move(staging, path);
  } finally {
    browser.destroy();
    await IOUtils.remove(dir, { recursive: true, ignoreAbsent: true }).catch((e) => Zotero.logError(e));
  }
}

// ───────────────────────────── public API

export const NotepadService = {
  strings: t,
  language: lang,
  version: () => pluginVersion,
  paths: () => ({ root, docs: P.docs(), assets: P.assets() }),
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  // documents
  listDocs, readDoc, writeDoc, createDoc, deleteDoc, restoreDoc,
  saveAsset, assetPath,
  addHistory, listHistory, readHistory,
  writeDraft, readDraft, clearDraft,
  noteDocId, noteFromDocId, newNote, appendToNote, embedImages,
  // views
  registerView, broadcast, acquire, release, holderOf, publishLive, setActive, getActive: () => active,
  setHandoff, takeHandoff,
  openWindow, takeOpen, takeFocus, rememberWindow, windowApi, isWindowOpen: () => !!(notepadWindow && !notepadWindow.closed),
  openInSidebar, setSidebarOpener,
  getPinned, setPinned, getSession, setSession, getSettings, setSettings,
  // content
  add, contentFor, takeInbox, pick, openSource, notify, activeReader, printPdf,

  async start({ version, pluginID: id }) {
    pluginVersion = String(version || "");
    pluginID = id || "";
    root = PathUtils.join(Zotero.DataDirectory.dir, "nodus-notepad");
    await ensureDir(P.docs());
    registerMenus();
    startNotifier();
    purgeTrash();
    restoreBackedUpNotes().catch((e) => Zotero.logError(e));
  },
  restoreBackedUpNotes,
  async shutdown() {
    for (const key of menus.splice(0)) { try { Zotero.MenuManager.unregisterMenu(key); } catch (e) {} }
    if (annotationMenuListener) { try { Zotero.Reader.unregisterEventListener("createAnnotationContextMenu", annotationMenuListener); } catch (e) {} annotationMenuListener = null; }
    if (notifierID) { try { Zotero.Notifier.unregisterObserver(notifierID); } catch (e) {} notifierID = null; }
    // Every view saves what it has before the plugin goes away. Zotero waits for the
    // plugin's shutdown before it closes its database, so a view whose page is already
    // gone (the main window closes first when Zotero quits) cannot hold the quit: each
    // flush gets a few seconds, and a dead view none.
    const bounded = (promise, ms) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))]);
    await Promise.all([...views.values()].map(async (view) => {
      if (isDeadView(view, null) || !view.flush) return;
      try { await bounded(Promise.resolve(view.flush()), 4000); } catch (e) {}
    }));
    try { if (notepadWindow && !notepadWindow.closed) notepadWindow.close(); } catch (e) {}
    notepadWindow = null;
    await bounded(Promise.all([...locks.values()].map((p) => p.catch(() => {}))), 4000);
    views.clear(); holders.clear(); listeners.clear();
    sidebarOpener = null; active = null; handoff = null;
  },
};
