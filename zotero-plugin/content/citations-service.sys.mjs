// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Smart Citations: the session service. Preferences, the local bibliographic index (kept
// up to date by Zotero's notifier), attachment availability, the analysis cache, the
// matches the reader confirmed, and the actions of the popover. Everything is local:
// nothing here talks to a server unless the reader asks for an online search.

/* eslint-disable no-undef */
import { LibraryIndex, makeRecord, matchReference, matchAuthorYear, searchIndex, LEVEL } from "./citations-match.sys.mjs";
import { ENGINE_VERSION, rangeRects } from "./citations-doc.sys.mjs";
import { normWords, pageLines } from "./citations-text.sys.mjs";
import { citationText } from "./citations-strings.sys.mjs";

const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");
const { setTimeout, clearTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");

const PREFIX = "nodus.citations.";
export const DEFAULTS = {
  enabled: false, auto: true,
  body: true, notes: true, endnotes: true, bibliography: true, abbreviated: true,
  missing: true, ambiguous: true, style: "underline", colors: "", libraries: "", remember: true,
};
export const DEFAULT_COLORS = {
  light: { green: "#28794a", orange: "#b0640c", red: "#b52f42", gray: "#7a7a84" },
  dark: { green: "#72c894", orange: "#f1b66b", red: "#f18a98", gray: "#aaaab4" },
};
const FULLTEXT_TYPES = { "application/pdf": "PDF", "application/epub+zip": "EPUB" };
const CACHE_DIR = "nodus-zotero-citations";
const DECISIONS_FILE = "nodus-citations.json";
const MAX_CACHE_FILES = 300;

const listeners = new Set();
const observers = [];
let notifierID = null;
let index = null, indexPromise = null, indexedLibraries = null;
let availabilityCache = new Map();
let matchCache = new Map();
let decisions = null, decisionsPath = null, cacheDir = null, saveTimer = null;
let changeTimer = null, pendingChange = new Set();
let worker = null, workerJobs = new Map(), workerSeq = 0, workerURL = "";
let started = false;

function lang() { return Zotero.Prefs.get("nodus.lang") === "es" ? "es" : "en"; }
export function t(key, values) { return citationText(lang(), key, values); }

export function pref(key) {
  const v = Zotero.Prefs.get(PREFIX + key);
  return v === undefined || v === null ? DEFAULTS[key] : v;
}
export function setPref(key, value) { Zotero.Prefs.set(PREFIX + key, value); }

export function colors(scheme) {
  const base = { ...DEFAULT_COLORS[scheme === "dark" ? "dark" : "light"] };
  try {
    const custom = JSON.parse(pref("colors") || "{}");
    for (const k of Object.keys(base)) if (/^#[0-9a-f]{6}$/i.test(custom[k] || "")) base[k] = custom[k];
  } catch (e) {}
  return base;
}

function emit(kind, detail) {
  for (const fn of listeners) { try { fn({ kind, ...detail }); } catch (e) { Zotero.logError(e); } }
}
function emitSoon(kind) {
  pendingChange.add(kind);
  if (changeTimer) return;
  changeTimer = setTimeout(() => {
    changeTimer = null;
    const kinds = [...pendingChange];
    pendingChange.clear();
    for (const k of kinds) emit(k);
  }, 350);
}

// ───────────────────────────────────────────────────────────── libraries & index

export function availableLibraries() {
  return Zotero.Libraries.getAll()
    .filter((l) => ["user", "group"].includes(l.libraryType))
    .map((l) => ({ libraryID: l.libraryID, name: l.name, type: l.libraryType }));
}
export function includedLibraries() {
  const all = availableLibraries().map((l) => l.libraryID);
  let chosen = null;
  try { chosen = JSON.parse(pref("libraries") || "null"); } catch (e) {}
  return Array.isArray(chosen) && chosen.length ? all.filter((id) => chosen.includes(id)) : all;
}

function fieldsOf(item) {
  const get = (f) => { try { return item.getField(f) || ""; } catch (e) { return ""; } };
  return {
    id: item.id, libraryID: item.libraryID, key: item.key, itemType: item.itemType,
    title: get("title"), shortTitle: get("shortTitle"), date: get("date"), extra: get("extra"),
    DOI: get("DOI"), ISBN: get("ISBN"), publicationTitle: get("publicationTitle"), bookTitle: get("bookTitle"),
    proceedingsTitle: get("proceedingsTitle"), websiteTitle: get("websiteTitle"), seriesTitle: get("seriesTitle"),
    publisher: get("publisher"), volume: get("volume"), issue: get("issue"), pages: get("pages"), edition: get("edition"),
    dateAdded: item.dateAdded || "",
    creators: item.getCreators().map((c) => ({ lastName: c.lastName || "", firstName: c.firstName || "", name: c.fieldMode === 1 ? c.lastName : "", creatorType: Zotero.CreatorTypes.getName(c.creatorTypeID) })),
  };
}
function indexable(item) {
  return item && !item.deleted && item.isRegularItem && item.isRegularItem() && !item.isFeedItem;
}

/** The index of the included libraries, built once and then kept current. */
export function ensureIndex() {
  const wanted = includedLibraries().join(",");
  if (index && indexedLibraries === wanted) return Promise.resolve(index);
  if (indexPromise && indexedLibraries === wanted) return indexPromise;
  indexedLibraries = wanted;
  const next = new LibraryIndex();
  indexPromise = (async () => {
    for (const libraryID of includedLibraries()) {
      const items = await Zotero.Items.getAll(libraryID, true, false);
      let n = 0;
      for (const item of items) {
        if (indexable(item)) { try { next.put(makeRecord(fieldsOf(item))); } catch (e) {} }
        if (++n % 400 === 0) await new Promise((r) => setTimeout(r, 0));
      }
    }
    if (indexedLibraries === wanted) { index = next; matchCache.clear(); emit("index"); }
    return next;
  })().catch((e) => { Zotero.logError(e); indexPromise = null; throw e; });
  return indexPromise;
}
export function indexSize() { return index ? index.size : null; }

function onNotify(event, type, ids) {
  if (type !== "item") return;
  let library = false;
  const libs = new Set(includedLibraries());
  for (const id of ids) {
    availabilityCache.clear(); // an attachment, its file or its parent changed
    if (!index) continue;
    if (event === "delete" || event === "trash") { if (index.get(id)) { index.remove(id); library = true; } continue; }
    const item = Zotero.Items.get(id);
    if (!item) continue;
    if (item.isAttachment && item.isAttachment()) continue;
    if (indexable(item) && libs.has(item.libraryID)) { index.put(makeRecord(fieldsOf(item))); library = true; }
    else if (index.get(id)) { index.remove(id); library = true; }
  }
  if (library) matchCache.clear();
  emitSoon("library");
}

// ───────────────────────────────────────────────────────────── availability

/**
 * Whether an item has a full-text attachment the reader can open: a PDF or EPUB whose file
 * exists here, or (green too) one Zotero will download from its storage when opened.
 */
export async function availability(itemID) {
  if (availabilityCache.has(itemID)) return availabilityCache.get(itemID);
  const promise = (async () => {
    const item = Zotero.Items.get(itemID);
    if (!item || item.deleted) return { state: "none" };
    let pending = null, missing = false;
    const atts = item.isRegularItem() ? item.getAttachments().map((id) => Zotero.Items.get(id)) : [item];
    for (const a of atts) {
      if (!a || a.deleted || !a.isFileAttachment || !a.isFileAttachment()) continue;
      const kind = FULLTEXT_TYPES[a.attachmentContentType];
      if (!kind) continue;
      const linked = a.attachmentLinkMode === Zotero.Attachments.LINK_MODE_LINKED_FILE;
      let exists = false;
      try { exists = await a.fileExists(); } catch (e) {}
      if (exists) return { state: "file", attachmentID: a.id, kind, linked };
      const syncs = !linked && (() => { try { return Zotero.Sync.Storage.Local.getEnabledForLibrary(a.libraryID); } catch (e) { return false; } })();
      if (syncs && a.attachmentSyncedHash) pending ||= { state: "pending", attachmentID: a.id, kind, linked: false };
      else missing = true;
    }
    return pending || { state: "none", missing };
  })();
  availabilityCache.set(itemID, promise);
  return promise;
}

// ───────────────────────────────────────────────────────────── decisions

function hash(text) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}
/** A reference's stable fingerprint: its words, wherever it is cited. */
export function fingerprint(text) { return hash(normWords(text).slice(0, 400)); }

async function loadDecisions() {
  if (decisions) return decisions;
  decisionsPath = PathUtils.join(Zotero.DataDirectory.dir, DECISIONS_FILE);
  try { decisions = JSON.parse(await IOUtils.readUTF8(decisionsPath)); } catch (e) { decisions = null; }
  if (!decisions || decisions.version !== 1) decisions = { version: 1, confirmed: {}, unlinked: {}, dismissed: {} };
  return decisions;
}
function saveDecisions() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    IOUtils.writeUTF8(decisionsPath, JSON.stringify(decisions), { tmpPath: decisionsPath + ".tmp" }).catch(Zotero.logError);
  }, 300);
}
export async function confirmMatch(fp, itemID) {
  await loadDecisions();
  const item = Zotero.Items.get(itemID);
  if (!item) return;
  decisions.confirmed[fp] = { libraryID: item.libraryID, key: item.key, at: Date.now() };
  delete decisions.unlinked[fp];
  saveDecisions(); matchCache.delete(fp); emit("decisions");
}
export async function unlinkMatch(fp) {
  await loadDecisions();
  decisions.unlinked[fp] = Date.now();
  delete decisions.confirmed[fp];
  saveDecisions(); matchCache.delete(fp); emit("decisions");
}
export async function dismiss(docKey, fp) {
  await loadDecisions();
  (decisions.dismissed[docKey] ||= []).includes(fp) || decisions.dismissed[docKey].push(fp);
  saveDecisions(); emit("decisions");
}
export async function restoreDismissed(docKey) {
  await loadDecisions();
  delete decisions.dismissed[docKey];
  saveDecisions(); emit("decisions");
}
export async function forgetConfirmed() {
  await loadDecisions();
  decisions.confirmed = {}; decisions.unlinked = {};
  saveDecisions(); matchCache.clear(); emit("decisions");
}

// ───────────────────────────────────────────────────────────── analysis cache

function docKeyOf(attachment) { return attachment.libraryID + "_" + attachment.key; }
function detectOptions() {
  return { body: !!pref("body"), notes: !!pref("notes"), endnotes: !!pref("endnotes"), bibliography: !!pref("bibliography"), abbreviated: !!pref("abbreviated") };
}
async function fileStamp(attachment) {
  try {
    const path = await attachment.getFilePathAsync();
    if (!path) return null;
    const st = await IOUtils.stat(path);
    return st.lastModified + ":" + st.size;
  } catch (e) { return null; }
}
function cachePath(attachment) { return PathUtils.join(cacheDir, docKeyOf(attachment) + ".json"); }
const stampOf = (stamp) => [ENGINE_VERSION, stamp, JSON.stringify(detectOptions())].join("|");

export async function cachedAnalysis(attachment) {
  const stamp = await fileStamp(attachment);
  if (!stamp) return null;
  try {
    const data = JSON.parse(await IOUtils.readUTF8(cachePath(attachment)));
    if (data && data.stamp === stampOf(stamp) && data.result) return data.result;
  } catch (e) {}
  return null;
}
export async function storeAnalysis(attachment, result) {
  const stamp = await fileStamp(attachment);
  if (!stamp || !result) return;
  try {
    await IOUtils.makeDirectory(cacheDir, { ignoreExisting: true });
    await IOUtils.writeUTF8(cachePath(attachment), JSON.stringify({ stamp: stampOf(stamp), result }), { tmpPath: cachePath(attachment) + ".tmp" });
    const children = await IOUtils.getChildren(cacheDir);
    if (children.length > MAX_CACHE_FILES) {
      const stats = await Promise.all(children.map(async (p) => ({ p, s: await IOUtils.stat(p).catch(() => null) })));
      stats.filter((x) => x.s).sort((a, b) => a.s.lastModified - b.s.lastModified).slice(0, children.length - MAX_CACHE_FILES).forEach((x) => IOUtils.remove(x.p).catch(() => {}));
    }
  } catch (e) { Zotero.logError(e); }
}
export async function clearCache() {
  try { await IOUtils.remove(cacheDir, { recursive: true, ignoreAbsent: true }); } catch (e) { Zotero.logError(e); }
  index = null; indexPromise = null; indexedLibraries = null;
  availabilityCache.clear(); matchCache.clear();
  emit("reset");
  await ensureIndex();
}

// ───────────────────────────────────────────────────────────── worker

/** Analyses pages off the main thread; falls back to this thread only for short documents. */
let workerProven = false;
function dropWorker(reason) {
  Zotero.debug("[Smart Citations] worker unavailable: " + reason);
  for (const job of workerJobs.values()) job.reject(new Error(reason));
  workerJobs.clear();
  try { worker && worker.terminate(); } catch (x) {}
  worker = null; workerURL = "";
}
function onThisThread(pages, detect) {
  return import("./citations-doc.sys.mjs").then((m) => {
    if (pages.length > 80) throw new Error("no worker for a long document");
    return m.analyzeDocument(pages, { detect });
  });
}
export function analyze(pages, detect = detectOptions()) {
  if (!worker && workerURL) {
    try {
      worker = new ChromeWorker(workerURL, { type: "module" });
      worker.onmessage = (e) => {
        const job = workerJobs.get(e.data.id);
        if (!job) return;
        workerProven = true;
        workerJobs.delete(e.data.id);
        clearTimeout(job.timer);
        if (e.data.error) job.reject(new Error(e.data.error)); else job.resolve(e.data.result);
      };
      worker.onerror = (e) => { try { e.preventDefault(); } catch (x) {} dropWorker((e && e.message) || "worker error"); };
      worker.onmessageerror = () => dropWorker("message error");
    } catch (e) { dropWorker(String(e && e.message || e)); }
  }
  if (!worker) return onThisThread(pages, detect);
  const id = ++workerSeq;
  const job = new Promise((resolve, reject) => {
    // A worker that never answered gets ten seconds to show it runs at all.
    const timer = workerProven ? null : setTimeout(() => dropWorker("no answer"), 10000);
    workerJobs.set(id, { resolve, reject, timer });
    worker.postMessage({ id, pages: JSON.stringify(pages), detect });
  });
  return job.catch((error) => (worker ? Promise.reject(error) : onThisThread(pages, detect)));
}

// ───────────────────────────────────────────────────────────── resolution

function recordFor(libraryID, key) {
  const item = Zotero.Items.getByLibraryAndKey(libraryID, key);
  if (!item || item.deleted) return null;
  return (index && index.get(item.id)) || (indexable(item) ? makeRecord(fieldsOf(item)) : null);
}

function matchRef(ref) {
  const fp = ref.fp;
  if (matchCache.has(fp)) return matchCache.get(fp);
  let out;
  const confirmed = pref("remember") ? decisions?.confirmed?.[fp] : null;
  if (confirmed) {
    const rec = recordFor(confirmed.libraryID, confirmed.key);
    out = rec ? { level: LEVEL.CONFIRMED, record: rec, evidence: { manual: true, why: ["manual"] }, candidates: [], duplicates: [], manual: true } : null;
  }
  if (!out && decisions?.unlinked?.[fp]) out = { level: LEVEL.NONE, candidates: [], duplicates: [], manualNone: true };
  if (!out) out = index ? matchReference(index, ref.parsed) : { level: LEVEL.NONE, candidates: [], duplicates: [] };
  matchCache.set(fp, out);
  return out;
}

const STATE_ORDER = { green: 0, orange: 1, red: 2, gray: 3 };

/** One reference's state: green/orange (in the library), red (identified, absent) or gray. */
async function refState(ref) {
  const m = matchRef(ref);
  if (m.level === LEVEL.CONFIRMED) {
    const av = await availability(m.record.id);
    const state = av.state === "file" || av.state === "pending" ? "green" : "orange";
    const pageSafe = !!(m.manual || m.evidence?.doi || m.evidence?.isbn || m.evidence?.year === "same");
    return { state, level: m.level, record: m.record, availability: av, evidence: m.evidence, duplicates: m.duplicates, manual: !!m.manual, pageSafe, candidates: [] };
  }
  if (m.level === LEVEL.CANDIDATE || m.level === LEVEL.AMBIGUOUS) {
    return { state: "gray", level: m.level, candidates: m.candidates.map((c) => ({ record: c.record, evidence: c.evidence })), edition: m.candidates.some((c) => c.evidence?.year === "differs") };
  }
  const identified = !m.manualNone && (ref.strength === "identifier" || ref.strength === "full");
  return { state: identified ? "red" : m.manualNone ? "red" : "gray", level: LEVEL.NONE, incomplete: !identified, candidates: [], manualNone: !!m.manualNone };
}

/**
 * The marks of an analysed document with their states. Hidden marks (dismissed, or of a
 * kind the settings hide) are left out. The analysis itself is not repeated.
 */
export async function resolveDocument(result, docKey) {
  await loadDecisions();
  await ensureIndex().catch(() => null);
  const refs = new Map();
  for (const ref of result.refs || []) {
    ref.fp ||= fingerprint(ref.text);
    refs.set(ref.id, ref);
  }
  const states = new Map();
  for (const ref of refs.values()) states.set(ref.id, await refState(ref));
  const dismissed = new Set(decisions.dismissed?.[docKey] || []);
  // The document's own DOI or ISBN (on its first page, in its running heads) is not a citation.
  let selfID = null;
  try {
    const cut = String(docKey || "").indexOf("_");
    const att = cut > 0 ? Zotero.Items.getByLibraryAndKey(Number(docKey.slice(0, cut)), docKey.slice(cut + 1)) : null;
    if (att) selfID = att.parentItemID || att.id;
  } catch (e) {}
  const showMissing = !!pref("missing"), showGray = !!pref("ambiguous");
  const out = [];
  let linked = 0;
  const counted = new Set();
  for (const mark of result.marks || []) {
    const items = [];
    if (mark.unresolved && mark.cite) {
      if (!index) continue;
      const fp = fingerprint("cite " + mark.cite.names.join(" ") + " " + mark.cite.year);
      if (dismissed.has(fp)) continue;
      const confirmed = pref("remember") ? decisions.confirmed[fp] : null;
      const rec = confirmed && recordFor(confirmed.libraryID, confirmed.key);
      if (rec) {
        const av = await availability(rec.id);
        items.push({ fp, ref: null, cite: mark.cite, state: av.state === "none" ? "orange" : "green", level: LEVEL.CONFIRMED, record: rec, availability: av, manual: true, pageSafe: true, candidates: [] });
      } else {
        if (decisions.unlinked[fp]) continue;
        const m = matchAuthorYear(index, mark.cite);
        if (m.level === LEVEL.NONE) continue;
        items.push({ fp, ref: null, cite: mark.cite, state: "gray", level: m.level, incomplete: true, candidates: m.candidates.map((c) => ({ record: c.record, evidence: c.evidence })) });
      }
    } else {
      for (const id of mark.refs) {
        const ref = refs.get(id);
        if (!ref) continue;
        items.push({ fp: ref.fp, ref, ...states.get(id) });
      }
      if (!items.length) continue;
      if (selfID != null && (mark.kind === "doi" || mark.kind === "isbn") && items.every((it) => it.record && it.record.id === selfID)) continue;
      if (mark.ambiguous) {
        // Several entries of the reference list fit the citation: the reader chooses.
        const cands = [];
        for (const it of items) if (it.record) cands.push({ record: it.record, evidence: it.evidence });
        items.splice(0, items.length, { fp: fingerprint("cite " + (mark.cite?.names || []).join(" ") + " " + (mark.cite?.year || "")), ref: null, cite: mark.cite, state: "gray", level: LEVEL.AMBIGUOUS, refsAmbiguous: mark.refs.map((id) => refs.get(id)).filter(Boolean), candidates: cands });
      }
    }
    const visible = items.filter((it) => !dismissed.has(it.fp) && (it.state !== "red" || showMissing) && (it.state !== "gray" || showGray));
    if (!visible.length) continue;
    visible.sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]);
    for (const it of visible) if (it.record && !counted.has(it.record.id)) { counted.add(it.record.id); linked++; }
    out.push({ id: mark.id, kind: mark.kind, places: mark.places, pages: mark.pages || "", via: mark.via || "", note: mark.note, self: !!mark.self, state: visible[0].state, items: visible });
  }
  const total = (result.refs || []).length;
  return { marks: out, total, linked };
}

// ───────────────────────────────────────────────────────────── actions

function mainWindow() { return Zotero.getMainWindow(); }

export async function openItem(itemID, { page = "", pageSafe = false } = {}) {
  const av = await availability(itemID);
  if (!av.attachmentID) throw new Error(t("detail.noFile"));
  const reader = await Zotero.Reader.open(av.attachmentID, null, { openInBackground: false });
  if (!page || !reader) return { opened: true };
  if (!pageSafe) return { opened: true, notice: t("toast.pageEdition") };
  const first = String(page).split(/[-–]/)[0].trim();
  try {
    await reader._waitForReader?.();
    const pv = reader._internalReader?._primaryView;
    await pv?.initializedPromise;
    await pv?._pageLabelsPromise;
    const labels = Array.from(pv?._pageLabels || []).map(String);
    const pageIndex = labels.findIndex((l) => l === first);
    if (pageIndex < 0) return { opened: true, notice: t("toast.pageNotFound", { page: first }) };
    // Labels equal to the physical numbering may just be the default: then the number must
    // be printed at the top or bottom of that page.
    if (labels.every((l, i) => l === String(i + 1)) && !(await folioPrinted(pv, pageIndex, first))) {
      return { opened: true, notice: t("toast.pageNotFound", { page: first }) };
    }
    await reader.navigate({ pageIndex });
    return { opened: true, page: first };
  } catch (e) {
    Zotero.logError(e);
    return { opened: true, notice: t("toast.pageNotFound", { page: first }) };
  }
}

async function folioPrinted(pv, pageIndex, label) {
  try {
    if (typeof pv._ensureBasicPageData === "function") await pv._ensureBasicPageData(pageIndex);
    const page = Cu.waiveXrays(pv)._pdfPages[pageIndex];
    if (!page || !page.chars) return false;
    const lines = pageLines({ pageIndex, chars: JSON.parse(JSON.stringify(page.chars)) }).filter((l) => l.text.trim());
    const byTop = [...lines].sort((a, b) => b.y1 - a.y1);
    const edge = byTop.slice(0, 2).concat(byTop.slice(-2));
    const re = new RegExp("(^|\\s)" + label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\s|$)");
    return edge.some((l) => re.test(l.text.trim()));
  } catch (e) { return false; }
}

export async function locate(itemID) {
  const win = mainWindow();
  if (!win) return;
  try { win.Zotero_Tabs.select("zotero-pane"); } catch (e) {}
  await win.ZoteroPane.selectItem(itemID);
  win.focus();
}

export async function copyReference(itemID, rawText) {
  if (!itemID) { Zotero.Utilities.Internal.copyTextToClipboard(rawText || ""); return; }
  const item = Zotero.Items.get(itemID);
  const format = Zotero.QuickCopy.unserializeSetting(Zotero.Prefs.get("export.quickCopy.setting"));
  if (format.mode === "bibliography") {
    const out = Zotero.QuickCopy.getContentFromItems([item], format, null, false);
    if (out && out.html) { Zotero.Utilities.Internal.copyHTMLToClipboard(out.html, out.text); return; }
    if (out && out.text) { Zotero.Utilities.Internal.copyTextToClipboard(out.text); return; }
  }
  const html = Zotero.Cite.makeFormattedBibliographyOrCitationList(Zotero.Styles.get("http://www.zotero.org/styles/chicago-author-date").getCiteProc("en-US", "html"), [item], "html");
  const text = Zotero.Cite.makeFormattedBibliographyOrCitationList(Zotero.Styles.get("http://www.zotero.org/styles/chicago-author-date").getCiteProc("en-US", "text"), [item], "text");
  Zotero.Utilities.Internal.copyHTMLToClipboard(html, text);
}

export async function findPdf(itemID) {
  const item = Zotero.Items.get(itemID);
  const att = await Zotero.Attachments.addAvailableFile(item);
  availabilityCache.delete(itemID);
  emitSoon("library");
  return !!att;
}

/** A new regular item from reviewed fields; the reference is then linked to it. */
export async function createItem(fields, { libraryID, fp } = {}) {
  const lib = libraryID && Zotero.Libraries.get(libraryID)?.editable ? libraryID : Zotero.Libraries.userLibraryID;
  const type = Zotero.ItemTypes.getID(fields.itemType) ? fields.itemType : "document";
  const item = new Zotero.Item(type);
  item.libraryID = lib;
  const set = (field, value) => {
    if (!value) return;
    const id = Zotero.ItemFields.getFieldIDFromTypeAndBase(item.itemTypeID, field) || Zotero.ItemFields.getID(field);
    if (id && Zotero.ItemFields.isValidForType(id, item.itemTypeID)) item.setField(id, value);
  };
  set("title", fields.title);
  set("date", fields.year);
  set("publicationTitle", fields.container);
  set("bookTitle", fields.container);
  set("proceedingsTitle", fields.container);
  set("publisher", fields.publisher);
  set("volume", fields.volume);
  set("issue", fields.issue);
  set("pages", fields.pages);
  set("DOI", fields.doi);
  set("ISBN", fields.isbn);
  const creators = String(fields.creators || "").split(/\n+/).map((l) => l.trim()).filter(Boolean).map((line) => {
    const [last, first] = line.split(/\s*,\s*/);
    return first ? { lastName: last, firstName: first, creatorType: "author" } : { lastName: line, firstName: "", fieldMode: 1, creatorType: "author" };
  });
  if (creators.length) item.setCreators(creators);
  await item.saveTx();
  if (fp) await confirmMatch(fp, item.id);
  return item.id;
}

export function searchOnline(parsed) {
  if (parsed.doi) { Zotero.launchURL("https://doi.org/" + parsed.doi); return; }
  const q = [parsed.authorText || "", parsed.title || "", parsed.year || ""].join(" ").replace(/\s+/g, " ").trim() || parsed.raw;
  Zotero.launchURL("https://scholar.google.com/scholar?q=" + encodeURIComponent(q.slice(0, 250)));
}

export async function addToCanvas(itemID) {
  const { CanvasService } = await import("./canvas-store.sys.mjs");
  await CanvasService.addToCanvas([{ kind: "item", id: itemID }], { parent: mainWindow() });
}

export function searchLibrary(query) { return index ? searchIndex(index, query) : []; }

export function describe(record) {
  const item = record && Zotero.Items.get(record.id);
  if (!item) return null;
  const creators = item.getCreators();
  const names = creators.slice(0, 3).map((c) => c.lastName || "").filter(Boolean);
  const authors = names.join(", ") + (creators.length > 3 ? " et al." : "");
  const container = item.getField("publicationTitle", false, true) || item.getField("bookTitle", false, true) || item.getField("proceedingsTitle", false, true) || item.getField("publisher", false, true) || "";
  let typeLabel = item.itemType;
  try { typeLabel = Zotero.ItemTypes.getLocalizedString(item.itemType); } catch (e) {}
  return {
    id: item.id, title: item.getDisplayTitle(), authors, year: record.year || "", typeLabel, container,
    doi: item.getField("DOI", false, true) || "", isbn: item.getField("ISBN", false, true) || "", libraryID: item.libraryID,
  };
}

// ───────────────────────────────────────────────────────────── lifecycle

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export async function start({ version } = {}) {
  if (started) return;
  started = true;
  cacheDir = PathUtils.join(PathUtils.profileDir, CACHE_DIR);
  const pkg = version ? "nodus-" + String(version).toLowerCase().replace(/[^0-9a-z]+/g, "-") : "nodus";
  workerURL = "chrome://" + pkg + "/content/citations-worker.mjs";
  for (const key of Object.keys(DEFAULTS)) {
    observers.push(Zotero.Prefs.registerObserver(PREFIX + key, () => {
      if (key === "libraries") { index = null; indexPromise = null; indexedLibraries = null; }
      if (key === "remember") matchCache.clear();
      emitSoon(["body", "notes", "endnotes", "bibliography", "abbreviated"].includes(key) ? "detection" : "settings");
    }));
  }
  observers.push(Zotero.Prefs.registerObserver("nodus.lang", () => emitSoon("settings")));
  notifierID = Zotero.Notifier.registerObserver({ notify: (event, type, ids) => { try { onNotify(event, type, ids); } catch (e) { Zotero.logError(e); } } }, ["item"], "nodusSmartCitations");
  await loadDecisions().catch(Zotero.logError);
}

export async function shutdown() {
  for (const o of observers.splice(0)) { try { Zotero.Prefs.unregisterObserver(o); } catch (e) {} }
  if (notifierID) { try { Zotero.Notifier.unregisterObserver(notifierID); } catch (e) {} notifierID = null; }
  clearTimeout(changeTimer); changeTimer = null;
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; try { await IOUtils.writeUTF8(decisionsPath, JSON.stringify(decisions), { tmpPath: decisionsPath + ".tmp" }); } catch (e) {} }
  if (worker) { try { worker.terminate(); } catch (e) {} worker = null; }
  for (const job of workerJobs.values()) job.reject(new Error("shutdown"));
  workerJobs.clear();
  listeners.clear();
  index = null; indexPromise = null; indexedLibraries = null; availabilityCache = new Map(); matchCache = new Map();
  decisions = null; started = false;
}

export const CitationService = {
  start, shutdown, onChange, pref, setPref, colors, t, availableLibraries, includedLibraries, ensureIndex, indexSize,
  availability, fingerprint, confirmMatch, unlinkMatch, dismiss, restoreDismissed, forgetConfirmed,
  cachedAnalysis, storeAnalysis, clearCache, analyze, resolveDocument, docKeyOf,
  openItem, locate, copyReference, findPdf, createItem, searchOnline, addToCanvas, searchLibrary, describe,
  rangeRects, DEFAULTS, DEFAULT_COLORS,
};
