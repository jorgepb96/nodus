// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only

/* Nodus for Zotero — Research Canvas sources.
 *
 * Reads Zotero itself (libraries, collections, references, notes, attachments and
 * annotations) for the source explorer and for cards linked to Zotero. Nothing is copied
 * into a database of our own: rows are built from Zotero's items on demand, kept in
 * memory per scope and dropped as soon as Zotero reports a change. Cards store
 * {libraryID, key} and a small display cache refreshed from the item.
 */
/* eslint-disable no-undef */
import { annotationRow, referenceFor, colorValue } from "./annotation-data.sys.mjs";
import { commentPlainText, openAnnotation } from "./annotation-shared.sys.mjs";
import { createElement, cardColorForZotero, fold, refKey } from "./canvas-core.sys.mjs";

const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");

export const KINDS = ["item", "note", "attachment", "highlight", "underline", "annotation-note", "image", "ink"];
const NOTE_CACHE = 6000;

const usable = (item) => !!item && !item.deleted && !item.isFeedItem;
const yieldUI = () => new Promise((r) => Zotero.setTimeout ? Zotero.setTimeout(r, 0) : setTimeout(r, 0));

export function itemByRef(ref) {
  if (!ref || ref.libraryID == null || !ref.key) return null;
  try { const item = Zotero.Items.getByLibraryAndKey(Number(ref.libraryID), String(ref.key)); return usable(item) ? item : null; } catch (e) { return null; }
}
export function refOf(item) { return { libraryID: item.libraryID, key: item.key }; }

// ───────────────────────────── libraries and collections

/** Libraries with their collection trees, as Zotero shows them. */
export function libraryTree() {
  const out = [];
  for (const lib of Zotero.Libraries.getAll()) {
    if (!["user", "group"].includes(lib.libraryType)) continue;
    const walk = (cols) => cols.filter((c) => !c.deleted)
      .sort((a, b) => Zotero.localeCompare ? Zotero.localeCompare(a.name, b.name) : a.name.localeCompare(b.name))
      .map((c) => ({ id: c.id, key: c.key, name: c.name, children: walk(c.getChildCollections(false)) }));
    let top = [];
    try { top = Zotero.Collections.getByLibrary(lib.libraryID).filter((c) => !c.parentID); } catch (e) {}
    out.push({ libraryID: lib.libraryID, name: lib.name, type: lib.libraryType, collections: walk(top) });
  }
  return out;
}

// ───────────────────────────── rows

function creatorsOf(item) {
  try {
    const primary = Zotero.CreatorTypes.getPrimaryIDForType(item.itemTypeID);
    return item.getCreators().filter((c) => c.creatorTypeID === primary)
      .map((c) => c.lastName || c.firstName || "").filter(Boolean);
  } catch (e) { return []; }
}
function workInfo(item) {
  const authors = creatorsOf(item);
  return {
    title: item.getDisplayTitle() || "", authors, year: item.getField("year") || "",
    itemType: Zotero.ItemTypes.getLocalizedString(item.itemTypeID) || Zotero.ItemTypes.getName(item.itemTypeID), publication: item.getField("publicationTitle", false, true) || "",
    tags: item.getTags().map((t) => t.tag),
  };
}
const day = (s) => String(s || "").slice(0, 10);

function itemRow(item) {
  const w = workInfo(item);
  return {
    id: item.libraryID + ":" + item.key, kind: "item", libraryID: item.libraryID, key: item.key, itemID: item.id,
    title: w.title, authors: w.authors, year: w.year, itemType: w.itemType, publication: w.publication,
    date: day(item.dateAdded), tags: w.tags, docKey: item.libraryID + ":" + item.key, docTitle: w.title,
    search: fold([w.title, ...w.authors, w.year, w.publication, ...w.tags].join("\n")),
  };
}
function noteRow(note, parent) {
  const html = note.getNote() || "";
  const text = commentPlainText(html.replace(/<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, "").replace(/<\/(p|h\d|li|div)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "));
  const w = parent ? workInfo(parent) : null;
  return {
    id: note.libraryID + ":" + note.key, kind: "note", libraryID: note.libraryID, key: note.key, itemID: note.id,
    title: note.getNoteTitle() || "", text: text.slice(0, 1200), authors: w ? w.authors : [], year: w ? w.year : "",
    date: day(note.dateAdded), tags: note.getTags().map((t) => t.tag),
    docKey: parent ? parent.libraryID + ":" + parent.key : "", docTitle: w ? w.title : "",
    search: fold([note.getNoteTitle(), text, w && w.title, ...(w ? w.authors : []), ...note.getTags().map((t) => t.tag)].filter(Boolean).join("\n")),
  };
}
function attachmentRow(att, parent) {
  const w = parent ? workInfo(parent) : null;
  return {
    id: att.libraryID + ":" + att.key, kind: "attachment", libraryID: att.libraryID, key: att.key, itemID: att.id,
    title: att.getDisplayTitle() || att.attachmentFilename || "", mime: att.attachmentContentType || "",
    authors: w ? w.authors : [], year: w ? w.year : "", date: day(att.dateAdded), tags: att.getTags().map((t) => t.tag),
    docKey: parent ? parent.libraryID + ":" + parent.key : att.libraryID + ":" + att.key, docTitle: w ? w.title : att.getDisplayTitle(),
    search: fold([att.getDisplayTitle(), att.attachmentFilename, w && w.title, ...(w ? w.authors : [])].filter(Boolean).join("\n")),
  };
}
function annotationRowFor(ann, att, work) {
  const r = annotationRow(Zotero, ann, { work, attachment: att, attachmentTitle: "" });
  const kind = r.type === "highlight" ? "highlight" : r.type === "underline" ? "underline" : r.type === "image" ? "image" : r.type === "ink" ? "ink" : "annotation-note";
  const parent = referenceFor(att);
  return {
    id: r.id, kind, libraryID: ann.libraryID, key: ann.key, itemID: ann.id,
    title: r.reference.title, authors: r.reference.authors, year: r.reference.year,
    color: r.color, page: r.page, pageIndex: r.pageIndex, text: r.text, comment: r.comment, annType: r.type,
    date: r.date, tags: r.tags, attachmentID: att.id, attachmentKey: att.key,
    docKey: parent ? parent.libraryID + ":" + parent.key : "", docTitle: r.reference.title, sortIndex: r.sortIndex,
    search: r.search,
  };
}

function bibliographyFor(item) {
  // annotationRow needs the same work shape the Annotation Manager uses.
  const w = workInfo(item);
  const contributors = [];
  return { id: item.libraryID + ":" + item.key, title: w.title, authors: w.authors, contributors, metadata: {}, year: w.year, tags: w.tags };
}

/** Every row of a set of top-level items: the reference, its notes, attachments and annotations. */
async function rowsForItems(items, rows, { signal } = {}) {
  let n = 0;
  const seen = new Set();
  for (const raw of items) {
    if (signal && signal.aborted) throw new Error("aborted");
    if (++n % 150 === 0) await yieldUI();
    let item = raw;
    if (!usable(item)) continue;
    if (item.isAnnotation && item.isAnnotation()) item = item.parentItem;
    if (item && item.parentItemID && !item.isAnnotation()) item = item.parentItem || item;
    if (!usable(item) || seen.has(item.id)) continue;
    seen.add(item.id);
    if (item.isNote()) { rows.set(item.libraryID + ":" + item.key, noteRow(item, null)); continue; }
    if (item.isRegularItem()) {
      rows.set(item.libraryID + ":" + item.key, itemRow(item));
      for (const nid of item.getNotes()) { const note = Zotero.Items.get(nid); if (usable(note)) rows.set(note.libraryID + ":" + note.key, noteRow(note, item)); }
    }
    const attachments = item.isAttachment() ? [item] : Zotero.Items.get(item.getAttachments()).filter(usable);
    for (const att of attachments) {
      if (!usable(att)) continue;
      if (att.isFileAttachment && att.isFileAttachment()) rows.set(att.libraryID + ":" + att.key, attachmentRow(att, item.isRegularItem() ? item : null));
      if (!att.attachmentReaderType) continue;
      let work = null;
      for (const ann of att.getAnnotations()) {
        if (!usable(ann)) continue;
        work = work || bibliographyFor(item.isRegularItem() ? item : att);
        rows.set(ann.libraryID + ":" + ann.key, annotationRowFor(ann, att, work));
      }
    }
  }
}

const cache = new Map();
let notifierID = null;
const listeners = new Set();
function startNotifier() {
  if (notifierID) return;
  notifierID = Zotero.Notifier.registerObserver({
    notify(action, type, ids) {
      cache.clear();
      for (const fn of listeners) { try { fn({ action, type, ids }); } catch (e) { Zotero.logError(e); } }
    },
  }, ["item", "collection", "collection-item", "item-tag"], "nodus-canvas-sources", 95);
}
export function onZoteroChange(fn) { startNotifier(); listeners.add(fn); return () => listeners.delete(fn); }
export function stopSources() {
  if (notifierID) { try { Zotero.Notifier.unregisterObserver(notifierID); } catch (e) {} notifierID = null; }
  listeners.clear();
  cache.clear();
}

/** Rows of a scope. {kind:"library", libraryID} | {kind:"collection", id, recursive} |
 *  {kind:"items", ids} | {kind:"document", attachmentID}. Cached until Zotero changes. */
export async function rowsForScope(scope, { signal } = {}) {
  startNotifier();
  const key = JSON.stringify(scope);
  if (cache.has(key)) return cache.get(key);
  const rows = new Map();
  if (scope.kind === "library") {
    const items = await Zotero.Items.getAll(Number(scope.libraryID), true, false);
    await rowsForItems(items, rows, { signal });
  } else if (scope.kind === "collection") {
    const pending = [Zotero.Collections.get(scope.id)];
    const seen = new Set();
    const items = [];
    while (pending.length) {
      const col = pending.pop();
      if (!col || col.deleted || seen.has(col.id)) continue;
      seen.add(col.id);
      items.push(...col.getChildItems(false, false));
      if (scope.recursive) pending.push(...col.getChildCollections(false));
    }
    await rowsForItems(items, rows, { signal });
  } else if (scope.kind === "items") {
    await rowsForItems(Zotero.Items.get(scope.ids || []).filter(Boolean), rows, { signal });
  } else if (scope.kind === "document") {
    const att = Zotero.Items.get(scope.attachmentID);
    if (usable(att)) {
      const parent = att.parentItemID ? att.parentItem : null;
      if (parent && usable(parent)) {
        rows.set(parent.libraryID + ":" + parent.key, itemRow(parent));
        for (const nid of parent.getNotes()) { const note = Zotero.Items.get(nid); if (usable(note)) rows.set(note.libraryID + ":" + note.key, noteRow(note, parent)); }
      }
      rows.set(att.libraryID + ":" + att.key, attachmentRow(att, parent));
      const work = bibliographyFor(parent || att);
      for (const ann of att.getAnnotations()) if (usable(ann)) rows.set(ann.libraryID + ":" + ann.key, annotationRowFor(ann, att, work));
    }
  }
  const list = [...rows.values()];
  cache.set(key, list);
  if (cache.size > 12) cache.delete(cache.keys().next().value);
  return list;
}

/** Facet values present in rows, for the filter menus. */
export function facets(rows) {
  const tags = new Map(), authors = new Map(), docs = new Map(), colors = new Set();
  for (const r of rows) {
    for (const t of r.tags || []) tags.set(t, (tags.get(t) || 0) + 1);
    for (const a of r.authors || []) authors.set(a, (authors.get(a) || 0) + 1);
    if (r.docKey) docs.set(r.docKey, r.docTitle || r.docKey);
    if (r.color) colors.add(r.color);
  }
  const byCount = (m) => [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).map(([v, n]) => ({ value: v, count: n }));
  return { tags: byCount(tags), authors: byCount(authors), documents: [...docs.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)), colors: [...colors] };
}

/** The value of a plugin custom property for the reference a row belongs to. */
function propertyValue(props, fieldID, row) {
  if (!props || !props.ready) return null;
  const field = props.getField(fieldID);
  if (!field) return null;
  const [lib, key] = String(row.docKey || "").split(":");
  const item = lib && key ? Zotero.Items.getByLibraryAndKey(Number(lib), key) : null;
  return item ? { field, value: props.valueFor(field, item) } : null;
}

/** Rows matching the explorer's search and filters. */
export function filterRows(rows, f = {}, { props } = {}) {
  const terms = fold(f.query || "").trim().split(/\s+/).filter(Boolean);
  const has = (s) => s && s.size;
  return rows.filter((r) => {
    if (has(f.kinds) && !f.kinds.has(r.kind)) return false;
    if (has(f.colors) && !f.colors.has(r.color)) return false;
    if (has(f.tags) && !(r.tags || []).some((t) => f.tags.has(t))) return false;
    if (has(f.authors) && !(r.authors || []).some((a) => f.authors.has(a))) return false;
    if (has(f.documents) && !f.documents.has(r.docKey)) return false;
    if (f.from && (!r.date || r.date < f.from)) return false;
    if (f.to && (!r.date || r.date > f.to)) return false;
    if (f.comment && f.comment !== "any") {
      const hasComment = !!commentPlainText(r.comment || "").trim();
      if (f.comment === "with" && !hasComment) return false;
      if (f.comment === "without" && hasComment) return false;
    }
    if (f.property && f.property.field) {
      const pv = propertyValue(props, f.property.field, r);
      if (!pv) return false;
      const v = pv.value;
      const want = f.property.value;
      if (want === "__set") { if (v == null || v === "" || (Array.isArray(v) && !v.length)) return false; }
      else if (want === "__empty") { if (!(v == null || v === "" || (Array.isArray(v) && !v.length))) return false; }
      else if (want != null && want !== "") {
        const values = Array.isArray(v) ? v.map(String) : v == null ? [] : [String(v)];
        if (pv.field.type === "text" || pv.field.type === "url") { if (!values.some((x) => fold(x).includes(fold(want)))) return false; }
        else if (!values.includes(String(want))) return false;
      }
    }
    if (!terms.length) return true;
    return terms.every((t) => r.search.includes(t));
  });
}

/** Custom property fields of the plugin, for the explorer's property filter. */
export function propertyFields(props) {
  if (!props || !props.ready) return [];
  return (props.definitions || []).map((f) => ({ id: f.id, name: f.name, type: f.type, options: f.options || [] }));
}

// ───────────────────────────── cards

/** The display cache of a card linked to a Zotero item, read from the item now. */
export function cacheFor(item) {
  if (!usable(item)) return null;
  if (item.isAnnotation()) {
    const att = item.parentItem;
    const parent = att ? referenceFor(att) : null;
    const w = parent ? workInfo(parent) : { title: "", authors: [], year: "", tags: [] };
    let pageIndex;
    try { pageIndex = JSON.parse(item.annotationPosition || "{}").pageIndex; } catch (e) {}
    const type = item.annotationType;
    return {
      title: w.title, authors: w.authors, year: w.year, itemType: w.itemType || "",
      text: type === "highlight" || type === "underline" ? item.annotationText || "" : "",
      comment: item.annotationComment || "", color: colorValue(item.annotationColor), annType: type,
      page: item.annotationPageLabel || (Number.isInteger(pageIndex) ? String(pageIndex + 1) : ""), pageIndex: Number.isInteger(pageIndex) ? pageIndex : null,
      tags: item.getTags().map((t) => t.tag), attachmentKey: att ? att.key : "", attachmentID: att ? att.id : null,
      parentKey: parent ? parent.key : "", parentLibraryID: parent ? parent.libraryID : null,
    };
  }
  if (item.isNote()) {
    const parent = item.parentItemID ? item.parentItem : null;
    const html = item.getNote() || "";
    return {
      title: item.getNoteTitle() || "", html: html.length > NOTE_CACHE ? html.slice(0, NOTE_CACHE) : html, truncated: html.length > NOTE_CACHE,
      parentTitle: parent ? parent.getDisplayTitle() : "", parentKey: parent ? parent.key : "", parentLibraryID: parent ? parent.libraryID : null,
      tags: item.getTags().map((t) => t.tag),
    };
  }
  if (item.isAttachment()) {
    const parent = item.parentItemID ? item.parentItem : null;
    return {
      title: item.getDisplayTitle() || "", name: item.attachmentFilename || "", mime: item.attachmentContentType || "",
      parentTitle: parent ? parent.getDisplayTitle() : "", parentKey: parent ? parent.key : "", parentLibraryID: parent ? parent.libraryID : null,
      authors: parent ? creatorsOf(parent) : [], year: parent ? parent.getField("year") : "",
    };
  }
  const w = workInfo(item);
  return { ...w, parentKey: item.key, parentLibraryID: item.libraryID, date: item.getField("date", true, true) || "" };
}

/** A canvas element for a Zotero item (reference, note, attachment or annotation). */
export function elementForItem(item, props = {}) {
  if (!usable(item)) return null;
  const ref = refOf(item);
  const cache = cacheFor(item);
  if (item.isAnnotation()) {
    const big = cache.annType === "image" || cache.annType === "ink";
    return createElement("zotero-annotation", { ...props, h: props.h || (big ? 300 : undefined), data: { ref, cache, display: props.display || (cache.comment && cache.text ? "both" : cache.text ? "text" : "comment") }, style: { color: cardColorForZotero(cache.color) } });
  }
  if (item.isNote()) return createElement("zotero-note", { ...props, data: { ref, cache } });
  if (item.isAttachment()) return createElement("file", { ...props, data: { ref, cache, name: cache.title || cache.name, mime: cache.mime } });
  return createElement("zotero-item", { ...props, data: { ref, cache } });
}
export function elementForRow(row, props = {}) {
  const item = itemByRef(row);
  return item ? elementForItem(item, props) : null;
}

/** Fresh data for a card linked to Zotero: {cache} or {missing:true}. */
export function refresh(el) {
  const ref = el && el.data && el.data.ref;
  if (!ref) return null;
  const item = itemByRef(ref);
  if (!item) return { missing: true };
  return { cache: cacheFor(item) };
}
export { refKey };

// ───────────────────────────── navigation

function mainWindow() { return Zotero.getMainWindow(); }
/** Show the item in the library, switching to the library tab. */
export async function locate(ref) {
  const item = itemByRef(ref);
  if (!item) throw new Error("CANVAS_SOURCE_MISSING");
  const win = mainWindow();
  if (!win) return;
  try { if (win.Zotero_Tabs) win.Zotero_Tabs.select("zotero-pane"); } catch (e) {}
  await win.ZoteroPane.selectItem(item.isAnnotation() ? item.parentItem.parentItemID || item.parentItemID : item.id);
  win.focus();
}
/** Open the source: annotations at their exact position, attachments in the reader, notes in a window. */
export async function openSource(ref) {
  const item = itemByRef(ref);
  if (!item) throw new Error("CANVAS_SOURCE_MISSING");
  const win = mainWindow();
  if (item.isAnnotation()) {
    await openAnnotation(Zotero, win, { attachmentID: item.parentItemID, annotationKey: item.key });
    win && win.focus();
    return;
  }
  if (item.isNote()) {
    try { win.ZoteroPane.openNoteWindow(item.id); } catch (e) { await locate(ref); }
    return;
  }
  if (item.isAttachment()) {
    if (await item.fileExists()) await Zotero.Reader.open(item.id);
    else await win.ZoteroPane.viewAttachment(item.id);
    win && win.focus();
    return;
  }
  const best = await item.getBestAttachment();
  if (best) { await Zotero.Reader.open(best.id); win && win.focus(); } else await locate(ref);
}

/** What the user is looking at in Zotero: the item(s) selected or open, and the document. */
export function currentContext() {
  const win = mainWindow();
  const out = { itemIDs: [], attachmentID: null, collectionID: null, libraryID: Zotero.Libraries.userLibraryID };
  if (!win) return out;
  try {
    const tabs = win.Zotero_Tabs;
    const reader = tabs && tabs.selectedType === "reader" ? Zotero.Reader.getByTabID(tabs.selectedID) : null;
    if (reader && reader.itemID) {
      const att = Zotero.Items.get(reader.itemID);
      out.attachmentID = reader.itemID;
      out.itemIDs = [att && att.parentItemID ? att.parentItemID : reader.itemID];
    }
  } catch (e) {}
  try {
    const pane = win.ZoteroPane;
    if (!out.itemIDs.length) out.itemIDs = pane.getSelectedItems().map((i) => i.id);
    const col = pane.getSelectedCollection && pane.getSelectedCollection();
    if (col) out.collectionID = col.id;
    out.libraryID = pane.getSelectedLibraryID ? pane.getSelectedLibraryID() || out.libraryID : out.libraryID;
    if (!out.attachmentID && out.itemIDs.length === 1) {
      const it = Zotero.Items.get(out.itemIDs[0]);
      if (it && it.isAttachment && it.isAttachment() && it.attachmentReaderType) out.attachmentID = it.id;
    }
  } catch (e) {}
  return out;
}

/** The image of an image or ink annotation, as a data URI (Zotero renders and caches it). */
export async function annotationImage(ref) {
  const item = itemByRef(ref);
  if (!item || !item.isAnnotation()) return "";
  try {
    if (!(await Zotero.Annotations.hasCacheImage(item))) {
      await Zotero.PDFWorker.renderAttachmentAnnotations(item.parentItemID);
    }
    if (!(await Zotero.Annotations.hasCacheImage(item))) return "";
    return await Zotero.File.generateDataURI(Zotero.Annotations.getCacheImagePath(item), "image/png");
  } catch (e) { Zotero.logError(e); return ""; }
}

/** zotero:// links that open the source from outside (JSON Canvas export, copied text). */
export function zoteroLink(el) {
  const ref = el.data && el.data.ref;
  if (!ref) return "";
  const lib = Number(ref.libraryID);
  let prefix = "library";
  try { const L = Zotero.Libraries.get(lib); if (L && L.libraryType === "group") prefix = "groups/" + L.groupID; } catch (e) {}
  const c = el.data.cache || {};
  if (el.type === "zotero-annotation" && c.attachmentKey) {
    return "zotero://open-pdf/" + prefix + "/items/" + c.attachmentKey + "?" + (c.page ? "page=" + encodeURIComponent(c.page) + "&" : "") + "annotation=" + ref.key;
  }
  return "zotero://select/" + prefix + "/items/" + ref.key;
}
