// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only

/* Nodus for Zotero — Research Canvas service.
 *
 * Lives for the whole Zotero session (started by bootstrap.js). It owns the files on disk,
 * the window, the Zotero menus and the "Add to Canvas" entry point every other feature
 * uses, so content can reach a canvas without opening Research Canvas first.
 *
 * Layout under the Zotero data directory:
 *   nodus-canvas/index.json                 folders and one summary per canvas
 *   nodus-canvas/canvases/<id>.json         the canvas document (atomic writes)
 *   nodus-canvas/canvases/<id>.json.bak     the previous good version (recovery)
 *   nodus-canvas/assets/<id>/<asset>        images and files added to that canvas
 *   nodus-canvas/history/<id>/<time>.json   restorable versions (at most HISTORY_KEEP)
 */
/* eslint-disable no-undef */
import * as core from "./canvas-core.sys.mjs";
import * as sources from "./canvas-sources.sys.mjs";
import { canvasStrings } from "./canvas-strings.sys.mjs";

const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");

const WINDOW_NAME = "nodus-research-canvas";
const PICKER_NAME = "nodus-research-canvas-picker";
const HISTORY_KEEP = 30;
const HISTORY_EVERY_MS = 4 * 60 * 1000;
const RELATIONS_PREF = "nodus.canvasRelations";
const LAYOUT_PREF = "nodus.canvasLayout";
const WINDOW_PREF = "nodus.canvasWindow";
const LAST_PREF = "nodus.canvasLast";

let pluginVersion = "";
let root = "";
let index = null;
let indexWrite = Promise.resolve();
const locks = new Map();
const listeners = new Set();
const menus = [];
let canvasWindow = null;
let annotationMenuListener = null;
let pendingOpen = null;

const lang = () => (Zotero.Prefs.get("nodus.lang") === "es" ? "es" : "en");
const tr = () => canvasStrings(lang());
const P = {
  root: () => root,
  index: () => PathUtils.join(root, "index.json"),
  canvases: () => PathUtils.join(root, "canvases"),
  doc: (id) => PathUtils.join(root, "canvases", safe(id) + ".json"),
  bak: (id) => PathUtils.join(root, "canvases", safe(id) + ".json.bak"),
  assets: (id) => PathUtils.join(root, "assets", safe(id)),
  history: (id) => PathUtils.join(root, "history", safe(id)),
};
function safe(id) { const s = String(id || ""); if (!/^[\w-]+$/.test(s)) throw new Error("CANVAS_BAD_ID"); return s; }
function emit(ev) { for (const fn of listeners) { try { fn(ev); } catch (e) { Zotero.logError(e); } } }
async function ensureDir(path) { await IOUtils.makeDirectory(path, { createAncestors: true, ignoreExisting: true }); }
async function exists(path) { try { return await IOUtils.exists(path); } catch (e) { return false; } }

/** One write at a time per canvas, in order. */
function withLock(id, fn) {
  const prev = locks.get(id) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  locks.set(id, next.finally(() => { if (locks.get(id) === next) locks.delete(id); }));
  return next;
}

// ───────────────────────────── index

function emptyIndex() { return { version: 1, folders: [], canvases: {} }; }
async function loadIndex() {
  if (index) return index;
  try { index = (await exists(P.index())) ? await IOUtils.readJSON(P.index()) : emptyIndex(); }
  catch (e) { Zotero.logError(e); index = emptyIndex(); }
  if (!index || typeof index !== "object") index = emptyIndex();
  if (!Array.isArray(index.folders)) index.folders = [];
  if (!index.canvases || typeof index.canvases !== "object") index.canvases = {};
  // Canvases on disk that the index lost (a crash between two writes) come back.
  try {
    for (const child of await IOUtils.getChildren(P.canvases())) {
      const m = /([\w-]+)\.json$/.exec(child);
      if (!m || index.canvases[m[1]]) continue;
      try { const doc = core.normalizeDocument(await IOUtils.readJSON(child)); index.canvases[doc.id] = summary(doc); } catch (e) {}
    }
  } catch (e) {}
  return index;
}
function saveIndex() {
  const snapshot = JSON.stringify(index);
  indexWrite = indexWrite.catch(() => {}).then(async () => {
    await ensureDir(root);
    await IOUtils.writeUTF8(P.index(), snapshot, { tmpPath: P.index() + ".tmp" });
  });
  return indexWrite;
}
function summary(doc) {
  return {
    id: doc.id, name: doc.name, folder: doc.folder || "", archived: !!doc.archived,
    created: doc.created, modified: doc.modified, stats: core.stats(doc), thumb: core.thumbnailSvg(doc),
  };
}

// ───────────────────────────── canvases

async function list() {
  const idx = await loadIndex();
  return { folders: idx.folders.slice(), canvases: Object.values(idx.canvases).sort((a, b) => b.modified - a.modified) };
}
async function create({ name, folder = "", template = "blank" } = {}) {
  const t = tr();
  const doc = core.createDocument({ name: (name || "").trim() || t("untitledCanvas"), folder });
  if (template && template !== "blank") {
    const built = core.buildTemplate(template, (k) => t(k));
    doc.elements = built.elements;
    doc.edges = built.edges;
  }
  await writeDoc(doc, { force: true });
  emit({ kind: "list" });
  return doc;
}
async function readDocFile(path) {
  const text = await IOUtils.readUTF8(path);
  return core.normalizeDocument(JSON.parse(text));
}
/** The canvas document. A damaged file falls back to the last good version. */
async function load(id) {
  safe(id);
  let doc = null, recovered = false;
  try { doc = await readDocFile(P.doc(id)); }
  catch (e) {
    if (await exists(P.bak(id))) { try { doc = await readDocFile(P.bak(id)); recovered = true; } catch (x) { Zotero.logError(x); } }
    if (!doc) throw new Error("CANVAS_NOT_FOUND");
  }
  doc.id = id;
  await collectGarbage(doc);
  return { doc, recovered };
}
/** Write a document: the old file becomes the .bak, and a version joins the history every few minutes. */
async function writeDoc(doc, { force = false } = {}) {
  const id = safe(doc.id);
  return withLock(id, async () => {
    await ensureDir(P.canvases());
    const json = JSON.stringify(doc);
    if (await exists(P.doc(id))) { try { await IOUtils.copy(P.doc(id), P.bak(id)); } catch (e) {} }
    await IOUtils.writeUTF8(P.doc(id), json, { tmpPath: P.doc(id) + ".tmp" });
    const idx = await loadIndex();
    const prev = idx.canvases[id];
    idx.canvases[id] = summary(doc);
    if (force || !prev || !prev.lastHistory || Date.now() - prev.lastHistory > HISTORY_EVERY_MS) {
      await snapshot(id, json);
      idx.canvases[id].lastHistory = Date.now();
    } else idx.canvases[id].lastHistory = prev.lastHistory;
    await saveIndex();
    emit({ kind: "saved", id, summary: idx.canvases[id] });
    return idx.canvases[id];
  });
}
async function save(doc) { return writeDoc(core.normalizeDocument(doc)); }

async function snapshot(id, json) {
  const dir = P.history(id);
  await ensureDir(dir);
  await IOUtils.writeUTF8(PathUtils.join(dir, Date.now() + ".json"), json);
  const files = (await IOUtils.getChildren(dir)).filter((p) => /\d+\.json$/.test(p)).sort();
  for (const old of files.slice(0, Math.max(0, files.length - HISTORY_KEEP))) { try { await IOUtils.remove(old); } catch (e) {} }
}
async function history(id) {
  const dir = P.history(id);
  if (!(await exists(dir))) return [];
  const out = [];
  for (const p of await IOUtils.getChildren(dir)) {
    const m = /(\d+)\.json$/.exec(p);
    if (!m) continue;
    let info = { size: 0 };
    try { info = await IOUtils.stat(p); } catch (e) {}
    out.push({ stamp: Number(m[1]), size: info.size || 0 });
  }
  return out.sort((a, b) => b.stamp - a.stamp);
}
async function historyVersion(id, stamp) {
  const doc = await readDocFile(PathUtils.join(P.history(id), Number(stamp) + ".json"));
  doc.id = id;
  return doc;
}

async function rename(id, name) { return mutateSummary(id, (doc) => { doc.name = String(name || "").trim() || doc.name; }); }
async function setArchived(id, archived) { return mutateSummary(id, (doc) => { doc.archived = !!archived; }); }
async function moveToFolder(id, folder) { return mutateSummary(id, (doc) => { doc.folder = folder || ""; }); }
async function mutateSummary(id, fn) {
  // An open canvas is changed through its window, so the window's copy stays the truth.
  const api = windowApi();
  if (api && api.currentId && api.currentId() === id && api.mutateMeta) { api.mutateMeta(fn); return; }
  const { doc } = await load(id);
  fn(doc);
  await writeDoc(doc, { force: true });
  emit({ kind: "list" });
}
async function duplicate(id) {
  const { doc } = await load(id);
  const copy = core.clone(doc);
  copy.id = core.newId("cv");
  copy.name = tr()("copyOf", { name: doc.name });
  copy.created = copy.modified = Date.now();
  copy.archived = false;
  if (await exists(P.assets(id))) {
    await ensureDir(P.assets(copy.id));
    for (const p of await IOUtils.getChildren(P.assets(id))) await IOUtils.copy(p, PathUtils.join(P.assets(copy.id), PathUtils.filename(p)));
  }
  await writeDoc(copy, { force: true });
  emit({ kind: "list" });
  return copy;
}
async function remove(id) {
  safe(id);
  for (const p of [P.doc(id), P.bak(id)]) { try { await IOUtils.remove(p, { ignoreAbsent: true }); } catch (e) {} }
  for (const p of [P.assets(id), P.history(id)]) { try { await IOUtils.remove(p, { recursive: true, ignoreAbsent: true }); } catch (e) {} }
  const idx = await loadIndex();
  delete idx.canvases[id];
  await saveIndex();
  emit({ kind: "list", removed: id });
}

// ───────────────────────────── folders

async function createFolder(name, parent = "") {
  const idx = await loadIndex();
  const folder = { id: core.newId("fd"), name: String(name || "").trim() || tr()("newFolder"), parent: parent || "" };
  idx.folders.push(folder);
  await saveIndex();
  emit({ kind: "list" });
  return folder;
}
async function renameFolder(id, name) {
  const idx = await loadIndex();
  const f = idx.folders.find((x) => x.id === id);
  if (f) { f.name = String(name || "").trim() || f.name; await saveIndex(); emit({ kind: "list" }); }
}
/** Deleting a folder keeps its canvases: they move up to the parent folder. */
async function deleteFolder(id) {
  const idx = await loadIndex();
  const f = idx.folders.find((x) => x.id === id);
  if (!f) return;
  for (const c of Object.values(idx.canvases)) if (c.folder === id) await moveToFolder(c.id, f.parent || "");
  for (const sub of idx.folders) if (sub.parent === id) sub.parent = f.parent || "";
  idx.folders = idx.folders.filter((x) => x.id !== id);
  await saveIndex();
  emit({ kind: "list" });
}

// ───────────────────────────── assets

const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg", "application/pdf": "pdf" };
const MIME = Object.fromEntries(Object.entries(EXT).map(([k, v]) => [v, k]));
MIME.jpeg = "image/jpeg";
function mimeFor(name, given) { if (given) return given; const ext = String(name || "").split(".").pop().toLowerCase(); return MIME[ext] || "application/octet-stream"; }
function dataUrlBytes(url) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(String(url));
  if (!m) throw new Error("CANVAS_BAD_DATA_URL");
  const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i) & 255;
  return { bytes, mime: m[1] || "application/octet-stream" };
}
/** Store a file for a canvas: {bytes|path|dataURL, name, mime}. Returns [assetId, asset]. */
async function addAsset(canvasId, { bytes, path, dataURL, name = "", mime = "" }) {
  let data = bytes;
  if (dataURL) { const d = dataUrlBytes(dataURL); data = d.bytes; mime = mime || d.mime; }
  if (!data && path) data = await IOUtils.read(path);
  if (!data) throw new Error("CANVAS_NO_FILE");
  mime = mimeFor(name, mime);
  const ext = (String(name).includes(".") ? String(name).split(".").pop().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) : "") || EXT[mime] || "bin";
  const assetId = core.newId("as") + "." + ext;
  await ensureDir(P.assets(canvasId));
  await IOUtils.write(PathUtils.join(P.assets(canvasId), assetId), data);
  return [assetId, { name: name || assetId, mime, size: data.byteLength || data.length || 0, file: assetId }];
}
function assetPath(canvasId, assetId) { return PathUtils.join(P.assets(canvasId), safeAsset(assetId)); }
function assetURL(canvasId, assetId) { return PathUtils.toFileURI(assetPath(canvasId, assetId)); }
function safeAsset(id) { const s = String(id || ""); if (!/^[\w.-]+$/.test(s) || s.includes("..")) throw new Error("CANVAS_BAD_ID"); return s; }
async function assetDataURL(canvasId, assetId, mime) {
  const bytes = await IOUtils.read(assetPath(canvasId, assetId));
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return "data:" + (mime || mimeFor(assetId)) + ";base64," + btoa(s);
}
/** Files no element uses any more are removed when a canvas opens (undo history is per session). */
async function collectGarbage(doc) {
  const used = new Set(doc.elements.map((e) => e.data && e.data.asset).filter(Boolean));
  for (const el of doc.elements) for (const k of ["thumbAsset", "faviconAsset"]) if (el.data && el.data[k]) used.add(el.data[k]);
  for (const k of Object.keys(doc.assets || {})) if (!used.has(k)) delete doc.assets[k];
  try {
    if (!(await exists(P.assets(doc.id)))) return;
    for (const p of await IOUtils.getChildren(P.assets(doc.id))) if (!used.has(PathUtils.filename(p))) await IOUtils.remove(p);
  } catch (e) { Zotero.logError(e); }
}

// ───────────────────────────── backups (native JSON)

async function exportBackup(id) {
  const api = windowApi();
  const doc = api && api.currentId && api.currentId() === id ? api.snapshot() : (await load(id)).doc;
  const files = {};
  for (const [assetId, a] of Object.entries(doc.assets || {})) {
    try { files[assetId] = await assetDataURL(id, assetId, a.mime); } catch (e) {}
  }
  return core.backupPayload(doc, files);
}
async function importBackup(json, { folder = "" } = {}) {
  const { doc, files } = core.readBackup(json);
  doc.id = core.newId("cv");
  doc.folder = folder;
  doc.created = Date.now();
  for (const [assetId, url] of Object.entries(files)) {
    if (!/^[\w.-]+$/.test(assetId)) continue;
    try { const { bytes } = dataUrlBytes(url); await ensureDir(P.assets(doc.id)); await IOUtils.write(PathUtils.join(P.assets(doc.id), assetId), bytes); } catch (e) {}
  }
  await writeDoc(doc, { force: true });
  emit({ kind: "list" });
  return doc;
}
/** A JSON Canvas file read from disk; files beside it come in as assets. */
async function importJsonCanvas(path) {
  const text = await IOUtils.readUTF8(path);
  const dir = PathUtils.parent(path);
  const name = PathUtils.filename(path).replace(/\.canvas$/i, "");
  const tmpId = core.newId("cv");
  const pending = [];
  const { doc, warnings } = core.fromJsonCanvas(text, {
    name,
    resolveFile: (file) => {
      const parts = String(file).split("/").filter((p) => p && p !== "..");
      const candidates = [PathUtils.join(dir, ...parts), PathUtils.join(dir, parts[parts.length - 1] || "")];
      const asset = core.newId("as") + "." + (String(file).split(".").pop().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin");
      pending.push({ asset, candidates, name: parts[parts.length - 1] || file });
      return { asset };
    },
  });
  doc.id = tmpId;
  const lost = new Set();
  for (const p of pending) {
    let found = null;
    for (const c of p.candidates) if (c && (await exists(c))) { found = c; break; }
    if (!found) { lost.add(p.asset); continue; }
    await ensureDir(P.assets(tmpId));
    await IOUtils.copy(found, PathUtils.join(P.assets(tmpId), p.asset));
    let size = 0;
    try { size = (await IOUtils.stat(found)).size; } catch (e) {}
    doc.assets[p.asset] = { name: p.name, mime: mimeFor(p.name), size, file: p.asset };
  }
  for (const el of doc.elements) if (el.data && lost.has(el.data.asset)) { el.type = "file"; el.data = { asset: "", name: el.data.name, missing: true }; }
  if (lost.size) warnings.push("missing-files");
  await writeDoc(doc, { force: true });
  emit({ kind: "list" });
  return { doc, warnings: [...new Set(warnings)] };
}

// ───────────────────────────── relation types, layout

function relations() {
  let custom = [];
  try { custom = JSON.parse(Zotero.Prefs.get(RELATIONS_PREF) || "[]"); } catch (e) {}
  return Array.isArray(custom) ? custom.filter((r) => r && r.id && r.label) : [];
}
function setRelations(list) {
  Zotero.Prefs.set(RELATIONS_PREF, JSON.stringify((list || []).map((r) => ({
    id: String(r.id), label: String(r.label).slice(0, 60), color: core.isHex(r.color) ? r.color : "#6b7280",
    dash: core.DASHES.includes(r.dash) ? r.dash : "solid", startCap: core.CAPS.includes(r.startCap) ? r.startCap : "none",
    endCap: core.CAPS.includes(r.endCap) ? r.endCap : "arrow", width: Number(r.width) || 2, route: core.ROUTES.includes(r.route) ? r.route : "",
  }))));
  emit({ kind: "relations" });
}
function jsonPref(name, fallback) { try { const v = JSON.parse(Zotero.Prefs.get(name) || "null"); return v && typeof v === "object" ? v : fallback; } catch (e) { return fallback; } }
const layout = () => jsonPref(LAYOUT_PREF, {});
const setLayout = (v) => Zotero.Prefs.set(LAYOUT_PREF, JSON.stringify(v || {}));

// ───────────────────────────── the window

function windowApi() {
  if (!canvasWindow || canvasWindow.closed) return null;
  try { const w = canvasWindow.wrappedJSObject || canvasWindow; return w.NodusResearchCanvas || null; } catch (e) { return null; }
}
/** Open Research Canvas (or bring it forward) on a canvas, or on the gallery. */
function openWindow({ canvasId = "", focus = null } = {}) {
  pendingOpen = { canvasId, focus };
  const api = windowApi();
  if (api) { try { api.receive(takeOpen()); } catch (e) { Zotero.logError(e); } canvasWindow.focus(); return canvasWindow; }
  const geo = jsonPref(WINDOW_PREF, {});
  const w = Math.max(900, Number(geo.width) || 1440), h = Math.max(620, Number(geo.height) || 900);
  let features = "chrome,dialog=no,resizable,minimizable,titlebar,width=" + w + ",height=" + h;
  if (Number.isFinite(geo.x) && Number.isFinite(geo.y)) features += ",left=" + geo.x + ",top=" + geo.y; else features += ",centerscreen";
  const url = "chrome://nodus/content/research-canvas.html" + (pluginVersion ? "?v=" + encodeURIComponent(pluginVersion) : "");
  canvasWindow = Services.ww.openWindow(null, url, WINDOW_NAME, features, null);
  if (geo.maximized) canvasWindow.addEventListener("load", () => { try { canvasWindow.maximize(); } catch (e) {} }, { once: true });
  return canvasWindow;
}
function takeOpen() { const p = pendingOpen; pendingOpen = null; return p || { canvasId: "" }; }
function rememberWindow(win) {
  try {
    const maximized = win.windowState === win.STATE_MAXIMIZED;
    const prev = jsonPref(WINDOW_PREF, {});
    Zotero.Prefs.set(WINDOW_PREF, JSON.stringify(maximized ? { ...prev, maximized: true } : { x: win.screenX, y: win.screenY, width: win.outerWidth, height: win.outerHeight, maximized: false }));
  } catch (e) {}
}

// ───────────────────────────── Add to Canvas

/** Elements for payloads: {kind:"zotero", libraryID, key} | {kind:"item", id} | {kind:"html", html, title} |
 *  {kind:"text", text} | {kind:"image", bytes|dataURL|path, name, width, height} | {kind:"url", url}. */
async function elementsFor(canvasId, payloads, assets) {
  const out = [];
  for (const p of payloads || []) {
    try {
      if (p.kind === "zotero" || p.kind === "item") {
        const item = p.kind === "item" ? Zotero.Items.get(p.id) : sources.itemByRef(p);
        const el = item ? sources.elementForItem(item) : null;
        if (el) out.push(el);
      } else if (p.kind === "html" || p.kind === "text") {
        const body = p.kind === "html" ? String(p.html || "") : core.textToHtml(p.text);
        const head = p.title ? "<h3>" + core.escapeHtml(p.title) + "</h3>" : "";
        const len = core.plainText(body).length;
        out.push(core.createElement("note", { w: len > 600 ? 380 : 300, h: Math.min(460, 110 + Math.ceil(len / 45) * 20), data: { html: head + body, origin: p.origin || "" }, style: { color: p.color || "default" } }));
      } else if (p.kind === "image") {
        const [assetId, asset] = await addAsset(canvasId, { bytes: p.bytes, dataURL: p.dataURL, path: p.path, name: p.name || "image.png", mime: p.mime });
        assets[assetId] = asset;
        const w = Math.min(480, Number(p.width) || 360), h = p.width && p.height ? Math.round((w * p.height) / p.width) : 260;
        out.push(core.createElement("image", { w, h, data: { asset: assetId, name: p.name || "", alt: p.alt || p.name || "" } }));
      } else if (p.kind === "url") {
        const c = core.classifyUrl(p.url);
        if (!c) continue;
        if (c.kind === "youtube") out.push(core.createElement("youtube", { data: { url: c.url, videoId: c.videoId, start: c.start, title: p.title || "" } }));
        else if (c.kind === "image") out.push(core.createElement("image", { data: { src: c.url, name: c.url.split("/").pop() } }));
        else out.push(core.createElement("link", { data: { url: c.url, title: p.title || c.url } }));
      }
    } catch (e) { Zotero.logError(e); }
  }
  return out;
}
/** Place new elements in a grid to the right of everything already on the canvas. */
function placeAfter(doc, els) {
  const box = core.unionBounds(doc.elements.map(core.bounds));
  const startX = box ? box.x + box.w + 80 : 0, startY = box ? box.y : 0;
  const pos = core.gridLayout(els.map((e) => ({ w: e.w, h: e.h })), { x: startX, y: startY, columns: Math.max(1, Math.min(4, Math.ceil(Math.sqrt(els.length)))) });
  els.forEach((e, i) => { e.x = pos[i].x; e.y = pos[i].y; });
}
/** Add content to a canvas. Without a canvas the picker asks which one (or a new one). */
async function addToCanvas(payloads, { canvasId = "", parent = null, open = null } = {}) {
  let target = canvasId, openAfter = open;
  if (!target) {
    const choice = await pick(parent, payloads.length);
    if (!choice) return null;
    if (choice.newName != null) target = (await create({ name: choice.newName })).id;
    else target = choice.canvasId;
    if (openAfter == null) openAfter = !!choice.open;
  }
  Zotero.Prefs.set(LAST_PREF, target);
  const api = windowApi();
  if (api && api.currentId && api.currentId() === target) {
    const assets = {};
    const els = await elementsFor(target, payloads, assets);
    api.insertElements(els, assets);
    canvasWindow.focus();
    return { canvasId: target, added: els.length };
  }
  const added = await withLock("add:" + target, async () => {
    const { doc } = await load(target);
    const assets = {};
    const els = await elementsFor(target, payloads, assets);
    placeAfter(doc, els);
    doc.elements.push(...els);
    Object.assign(doc.assets, assets);
    doc.modified = Date.now();
    await writeDoc(doc);
    return els.length;
  });
  emit({ kind: "list" });
  if (openAfter) openWindow({ canvasId: target });
  else notify(tr()("addedTo", { n: added, name: (index && index.canvases[target] && index.canvases[target].name) || "" }));
  return { canvasId: target, added };
}
function notify(text) {
  try {
    const pw = new Zotero.ProgressWindow({ closeOnClick: true });
    pw.changeHeadline("Research Canvas");
    pw.addDescription(text);
    pw.show();
    pw.startCloseTimer(3500);
  } catch (e) {}
}
/** The canvas picker, a small modal window. Resolves {canvasId} | {newName} | null. */
async function pick(parent, count) {
  const data = await list();
  const args = { canvases: data.canvases.filter((c) => !c.archived), folders: data.folders, last: Zotero.Prefs.get(LAST_PREF) || "", count, lang: lang(), result: null, version: pluginVersion };
  args.wrappedJSObject = args;
  const url = "chrome://nodus/content/canvas-picker.html" + (pluginVersion ? "?v=" + encodeURIComponent(pluginVersion) : "");
  const owner = parent || Zotero.getMainWindow();
  Services.ww.openWindow(owner, url, PICKER_NAME, "chrome,modal,centerscreen,dialog,resizable=no,width=440,height=540", args);
  return args.result || null;
}

// ───────────────────────────── menus

function registerMenus(pluginID) {
  const add = (menuID, target, onShowing, onCommand) => {
    try {
      const key = Zotero.MenuManager.registerMenu({ menuID, pluginID, target, menus: [{ menuType: "menuitem", onShowing, onCommand }] });
      if (key) menus.push(key);
    } catch (e) { Zotero.logError(e); }
  };
  add("research-canvas-items", "main/library/item",
    (_e, ctx) => { ctx.menuElem.setAttribute("label", tr()("menu.addItems")); ctx.setVisible((ctx.items || []).length > 0); },
    (_e, ctx) => addToCanvas((ctx.items || []).map((i) => ({ kind: "item", id: i.id })), { parent: ctx.menuElem.ownerDocument.defaultView }).catch(Zotero.logError));
  add("research-canvas-tools", "main/menubar/tools",
    (_e, ctx) => ctx.menuElem.setAttribute("label", tr()("menu.open")),
    () => openWindow({}));
  add("research-canvas-collection", "main/library/collection",
    (_e, ctx) => { ctx.menuElem.setAttribute("label", tr()("menu.openCollection")); const row = ctx.collectionTreeRow; ctx.setVisible(!!(row && row.isCollection && row.isCollection())); },
    (_e, ctx) => { const row = ctx.collectionTreeRow; openWindow({ focus: row && row.ref ? { kind: "collection", id: row.ref.id } : null }); });
  // Annotations in the reader's sidebar and on the page.
  annotationMenuListener = (event) => {
    try {
      const { reader, params, append } = event;
      const keys = (params && params.ids) || [];
      if (!keys.length || !reader) return;
      const att = Zotero.Items.get(reader.itemID);
      if (!att) return;
      append({
        label: tr()(keys.length > 1 ? "menu.addAnnotations" : "menu.addAnnotation"),
        onCommand: () => addToCanvas(keys.map((key) => ({ kind: "zotero", libraryID: att.libraryID, key })), { parent: Zotero.getMainWindow() }).catch(Zotero.logError),
      });
    } catch (e) { Zotero.logError(e); }
  };
  try { Zotero.Reader.registerEventListener("createAnnotationContextMenu", annotationMenuListener, pluginID); } catch (e) { Zotero.logError(e); }
}

// ───────────────────────────── public API

export const CanvasService = {
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  strings: () => tr(),
  language: lang,
  list, create, load, save, rename, duplicate, remove, setArchived, moveToFolder, history, historyVersion,
  createFolder, renameFolder, deleteFolder,
  addAsset, assetPath, assetURL, assetDataURL, mimeFor,
  exportBackup, importBackup, importJsonCanvas,
  relations, setRelations, layout, setLayout,
  openWindow, takeOpen, rememberWindow, windowApi,
  addToCanvas, elementsFor, placeAfter, pick,
  paths: () => ({ root }),
  isOpen: () => !!windowApi(),

  async start({ version, pluginID }) {
    pluginVersion = String(version || "");
    root = PathUtils.join(Zotero.DataDirectory.dir, "nodus-canvas");
    await ensureDir(P.canvases());
    await loadIndex();
    registerMenus(pluginID);
  },
  async shutdown() {
    for (const key of menus.splice(0)) { try { Zotero.MenuManager.unregisterMenu(key); } catch (e) {} }
    if (annotationMenuListener) { try { Zotero.Reader.unregisterEventListener("createAnnotationContextMenu", annotationMenuListener); } catch (e) {} annotationMenuListener = null; }
    try { const api = windowApi(); if (api && api.flush) await api.flush(); } catch (e) {}
    try { if (canvasWindow && !canvasWindow.closed) canvasWindow.close(); } catch (e) {}
    canvasWindow = null;
    await Promise.all([...locks.values()].map((p) => p.catch(() => {})));
    await indexWrite.catch(() => {});
    sources.stopSources();
    listeners.clear();
    index = null;
  },
};
