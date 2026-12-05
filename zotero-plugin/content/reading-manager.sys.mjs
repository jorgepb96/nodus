/* Reading Manager. Independent of the sidebar and Zotero's bibliographic DB. */
/* eslint-disable no-undef */
import { STATUSES, EMPTY_READING, itemKey, libraryQueue, collectionQueue, sameOrder, changeStatus, changeProgress, recordPosition, bookmarkKey } from "./reading-state.sys.mjs";
import { readingText } from "./reading-strings.sys.mjs";
import { createLibraryIntegration } from "./reading-library.sys.mjs";
import { createReaderIntegration } from "./reading-reader.sys.mjs";

const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");
const { setTimeout, clearTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
const PREFIX = "nodus.reading.";
const defaults = { enabled: true, automatic: true, removeRead: true };
const prefs = (key) => Zotero.Prefs.get(PREFIX + key) ?? defaults[key];
const tr = (key, values) => readingText(Zotero.Prefs.get("nodus.lang"), key, values);
// Tags chosen in the sidebar's Reading tab and added when an item is marked as read.
function readTags() {
  try {
    const raw = Zotero.Prefs.get(PREFIX + "readTags");
    const list = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Array.isArray(list) ? [...new Set(list.map((tag) => tag == null ? "" : String(tag).trim()).filter(Boolean))] : [];
  } catch (error) {
    return [];
  }
}
const history = [];
const listeners = new Set();
const preferenceObservers = [];
const queueCache = new Map();
const recentKeys = new Map();
let documents, queues, path, saveTimer, pendingWrite, notifier, libraryUI, readerUI;
let revision = 0, savedRevision = 0, ready = false, stopping = false;

function itemFor(key) {
  const [libraryID, objectKey] = key.split(":");
  return Zotero.Items.getByLibraryAndKey(Number(libraryID), objectKey) || null;
}

function reference(item, includeChild = false) {
  if (!item || item.deleted || item.isFeedItem) return null;
  if (includeChild && item.isAttachment?.() && item.parentItemID) item = item.parentItem;
  if (!item || item.deleted) return null;
  if (item.isRegularItem?.() || (item.isFileAttachment?.() && !item.parentItemID)) return item;
  return null;
}

function scopeFor(rows) {
  if (rows?.length !== 1) return null;
  const row = rows[0], ref = row.ref;
  if (row.isCollection?.() && !ref.deleted) {
    return { id: collectionQueue(ref), libraryID: ref.libraryID, collection: ref, name: ref.name };
  }
  if (row.isLibrary?.(true) && !row.isFeedsOrFeed?.()) return globalScope(ref.libraryID);
  return null;
}

function globalScope(libraryID) {
  return { id: libraryQueue(libraryID), libraryID };
}

function allowed(scope, item) {
  return !!(scope && reference(item) && scope.libraryID === item.libraryID
    && (!scope.collection || (!scope.collection.deleted && item.inCollection(scope.collection.id))));
}

function getQueue(scope) {
  if (!scope) return { order: [], positions: new Map() };
  if (!queueCache.has(scope.id)) {
    const order = (queues?.[scope.id] || []).filter(key => allowed(scope, itemFor(key)));
    queueCache.set(scope.id, { order, positions: new Map(order.map((key, index) => [key, index + 1])) });
  }
  return queueCache.get(scope.id);
}

function getRecord(key) {
  return documents?.[key] || EMPTY_READING;
}

function emit(change) {
  for (const listener of listeners) {
    try { listener(change); } catch (error) { Zotero.logError(error); }
  }
}

function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!ready || revision === savedRevision) return pendingWrite;
  // Serialize atomic writes. An update that arrives during I/O gets a newer revision.
  if (!pendingWrite) {
    pendingWrite = (async () => {
      while (savedRevision !== revision) {
        const version = revision;
        const contents = JSON.stringify({ version: 1, documents, queues });
        await IOUtils.writeUTF8(path, contents, { tmpPath: path + ".tmp" });
        savedRevision = version;
      }
    })().finally(() => { pendingWrite = null; });
  }
  return pendingWrite;
}

function dirty(change, immediate = true) {
  revision++;
  emit(change);
  if (immediate) return flush();
  if (!saveTimer) saveTimer = setTimeout(() => {
    saveTimer = null;
    flush()?.catch(Zotero.logError);
  }, 650);
}

function remember(entry) {
  history.push(entry);
  if (history.length > 50) history.shift();
}

function setOrder(id, order) {
  if (order.length) queues[id] = order;
  else delete queues[id];
  queueCache.delete(id);
}

function replaceQueue(scope, next, expected = getQueue(scope).order) {
  if (!manager.enabled || !scope || !sameOrder(getQueue(scope).order, expected)) return false;
  next = [...new Set(next)].filter(key => allowed(scope, itemFor(key)));
  if (sameOrder(expected, next)) return true;
  remember({ orders: [[scope.id, [...(queues[scope.id] || [])]]] });
  setOrder(scope.id, next);
  return dirty({ queues: true }).then(() => true);
}

async function applyReadTags(items) {
  const tags = readTags();
  if (!tags.length) return;
  const list = [...new Map((items || []).filter((item) => reference(item)).map((item) => [item.id, item])).values()];
  if (!list.length) return;
  await Zotero.DB.executeTransaction(async () => {
    for (const item of list) {
      const have = new Set((item.getTags() || []).map((tag) => tag.tag));
      let changed = false;
      for (const tag of tags) {
        if (have.has(tag)) continue;
        item.addTag(tag); have.add(tag); changed = true;
      }
      if (changed) await item.save();
    }
  });
}

function editRecords(items, update, completing = false) {
  if (!manager.enabled) return;
  // Marking read applies the tags configured in the Reading tab, whatever the entry
  // point: the item context menu, the reader or the sidebar action.
  if (completing) applyReadTags(items).catch(Zotero.logError);
  const keys = [...new Set(items.map(itemKey))];
  const before = [];
  for (const key of keys) {
    const previous = getRecord(key);
    const next = update(previous);
    if (previous.status === next.status && previous.progress === next.progress
      && !!previous.manualProgress === !!next.manualProgress) continue;
    before.push([key, previous]);
    documents[key] = next;
  }
  const orders = [];
  if (completing && prefs("removeRead")) {
    const removed = new Set(keys);
    for (const [id, order] of Object.entries(queues)) {
      const remaining = order.filter(key => !removed.has(key));
      if (remaining.length === order.length) continue;
      orders.push([id, order]);
      setOrder(id, remaining);
    }
  }
  if (!before.length && !orders.length) return;
  remember({ records: before, orders });
  return dirty({ status: !!before.length, queues: !!orders.length });
}

function undo() {
  if (!manager.enabled || !history.length) return;
  const { records = [], orders = [] } = history.pop();
  // Retain bookmarks and the exact location recorded since the manual action.
  for (const [key, previous] of records) {
    documents[key] = { ...getRecord(key), status: previous.status, progress: previous.progress,
      manualProgress: previous.manualProgress };
  }
  for (const [id, order] of orders) setOrder(id, order);
  return dirty({ status: !!records.length, queues: !!orders.length });
}

function updatePosition(item, attachment, point, progress) {
  if (!manager.enabled || !prefs("automatic") || !item) return;
  const key = itemKey(item);
  const old = getRecord(key);
  const attachmentKey = itemKey(attachment);
  const next = recordPosition(old, attachmentKey, point, progress);
  if (old.attachment === attachmentKey && JSON.stringify(old.point) === JSON.stringify(point)) return;
  documents[key] = next;
  const last = recentKeys.get(item.libraryID) !== key;
  recentKeys.set(item.libraryID, key);
  dirty({ status: old.status !== next.status, progress: old.progress !== next.progress, last, position: key }, false);
}

function saveBookmark(item, attachment, point) {
  if (!manager.enabled) return;
  const key = itemKey(item);
  const record = getRecord(key);
  const bookmarks = record.bookmarks || [];
  const attachmentKey = itemKey(attachment);
  const id = attachmentKey + ":" + bookmarkKey(point);
  if (bookmarks.some(bookmark => bookmark.id === id)) return;
  documents[key] = { ...record, bookmarks: [{ id, attachment: attachmentKey, point, name: "" }, ...bookmarks] };
  return dirty({ bookmarks: key });
}

function editBookmark(item, id, name) {
  if (!manager.enabled) return;
  const key = itemKey(item), record = getRecord(key);
  const bookmarks = record.bookmarks || [];
  if (!bookmarks.some(bookmark => bookmark.id === id)) return;
  documents[key] = {
    ...record,
    bookmarks: name === null ? bookmarks.filter(bookmark => bookmark.id !== id)
      : bookmarks.map(bookmark => bookmark.id === id ? { ...bookmark, name } : bookmark),
  };
  return dirty({ bookmarks: key });
}

// The automatic bookmark the Listen mode leaves on pause: one per item, kept next
// to the manual bookmarks so playing back or finishing can remove only this one.
function setListenBookmark(item, attachment, point, sentence) {
  if (!manager.enabled || !item || !attachment) return;
  const key = itemKey(item);
  const record = getRecord(key);
  const next = {
    attachment: itemKey(attachment),
    point: point || null,
    sentence: Number.isInteger(sentence) ? sentence : null,
    at: Date.now(),
  };
  const old = record.listen;
  if (old && old.attachment === next.attachment && old.sentence === next.sentence && JSON.stringify(old.point) === JSON.stringify(next.point)) return;
  documents[key] = { ...record, listen: next };
  return dirty({ bookmarks: key });
}

function clearListenBookmark(item, attachment) {
  if (!manager.enabled || !item) return;
  const key = itemKey(item);
  const record = getRecord(key);
  if (!record.listen) return;
  if (attachment && record.listen.attachment !== itemKey(attachment)) return;
  const { listen, ...rest } = record;
  documents[key] = rest;
  return dirty({ bookmarks: key });
}

function getListenBookmark(item, attachment) {
  if (!item) return null;
  const listen = getRecord(itemKey(item)).listen;
  if (!listen) return null;
  if (attachment && listen.attachment !== itemKey(attachment)) return null;
  return listen;
}

function lastReading(libraryID) {
  let latest = 0, result = null;
  for (const [key, record] of Object.entries(documents || {})) {
    if (!key.startsWith(libraryID + ":") || !(record.lastOpened > latest)) continue;
    const item = reference(itemFor(key));
    if (item) { latest = record.lastOpened; result = item; }
  }
  return result;
}

function nextReading(scope, after) {
  const { order, positions } = getQueue(scope);
  const start = after ? positions.get(itemKey(after)) || 0 : 0;
  const key = order.slice(start).find(key => getRecord(key).status !== "read");
  return key ? itemFor(key) : null;
}

async function openReading(pane, item, bookmark) {
  const location = bookmark || getRecord(itemKey(item));
  const attachment = location.attachment && itemFor(location.attachment);
  if (reference(attachment, true)?.id !== item.id) {
    await pane.viewItems([item]);
    return;
  }
  await readerUI.openAt(pane, attachment, location.point);
  const key = itemKey(item);
  const record = getRecord(key);
  if (record.point && prefs("automatic") && manager.enabled) {
    documents[key] = { ...record, lastOpened: Date.now() };
    recentKeys.set(item.libraryID, key);
    dirty({ last: true }, false);
  }
}

async function overview(pane, global) {
  const current = libraryUI.scope(pane?.itemsView);
  const libraryID = current?.libraryID || Zotero.Libraries.userLibraryID;
  const scope = global ? globalScope(libraryID) : current;
  const statistics = Object.fromEntries(STATUSES.map(status => [status, 0]));
  const items = current?.collection ? current.collection.getChildItems()
    : current ? await Zotero.Items.getAll(libraryID, true) : [];
  for (const item of items) {
    if (reference(item)) statistics[getRecord(itemKey(item)).status]++;
  }
  return {
    scope, current, statistics, last: lastReading(libraryID), next: nextReading(scope),
    items: getQueue(scope).order.map(itemFor),
  };
}

function notice(message) {
  const box = new Zotero.ProgressWindow({ closeOnClick: true });
  box.changeHeadline(tr("title"));
  box.addDescription(message);
  box.show();
  box.startCloseTimer(4500);
}

function run(task, errorKey = "error") {
  return Promise.resolve().then(task).catch(error => {
    Zotero.logError(error);
    notice(tr(errorKey));
  });
}

const manager = {
  tr, prefs, reference, scopeFor, globalScope, allowed, getQueue, getRecord, replaceQueue,
  itemFor, updatePosition, saveBookmark, editBookmark, setListenBookmark, clearListenBookmark, getListenBookmark, nextReading, openReading, overview, undo, notice, run,
  get available() { return ready && !stopping; },
  get enabled() { return this.available && prefs("enabled"); },
  get canUndo() { return !!history.length; },
  setStatus(items, status) { return editRecords(items, record => changeStatus(record, status), status === "read"); },
  setProgress(items, progress) { return editRecords(items, record => changeProgress(record, progress)); },
  setPref(key, value) { if (Object.hasOwn(defaults, key)) Zotero.Prefs.set(PREFIX + key, !!value); },
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  scope(pane) { return libraryUI?.scope(pane?.itemsView); },
  attachWindow(win) { libraryUI?.attach(win); },
  detachWindow(win) { libraryUI?.detach(win); },
  attachReader(reader, doc, group, theme) { readerUI?.attach(reader, doc, group, theme); },
  async start({ pluginID }) {
    stopping = false;
    path = PathUtils.join(Zotero.DataDirectory.dir, "nodus-reading.json");
    documents = Object.create(null);
    queues = Object.create(null);
    try {
      if (await IOUtils.exists(path)) {
        const saved = await IOUtils.readJSON(path);
        if (saved?.version !== 1 || !saved.documents || !saved.queues) throw new Error("Unrecognized Nodus reading data");
        Object.assign(documents, saved.documents);
        Object.assign(queues, saved.queues);
      }
    } catch (error) {
      Zotero.logError(error);
      Zotero.uiReadyPromise.then(() => { if (!stopping) notice(tr("unavailable")); });
      return;
    }
    const [libraryCSS, readerCSS] = await Promise.all(["reading-library.css", "reading-reader.css"]
      .map(file => Zotero.File.getContentsFromURLAsync("chrome://nodus/content/" + file)));
    ready = true;
    libraryUI = createLibraryIntegration(Zotero, manager, pluginID, libraryCSS);
    readerUI = createReaderIntegration(Zotero, manager, readerCSS);
    libraryUI.start();
    for (const key of ["enabled", "automatic", "removeRead"]) {
      preferenceObservers.push(Zotero.Prefs.registerObserver(PREFIX + key, () => emit({ preference: key })));
    }
    preferenceObservers.push(Zotero.Prefs.registerObserver("nodus.lang", () => emit({ language: true })));
    preferenceObservers.push(Zotero.Prefs.registerObserver("nodus.accent", () => emit({ theme: true })));
    notifier = Zotero.Notifier.registerObserver({ notify(action, type) {
      if (type === "item" && !["trash", "delete", "modify", "add"].includes(action)) return;
      queueCache.clear();
      emit({ membership: true });
    } }, ["collection-item", "collection", "item", "group"], "nodus-reading");
    emit({ readiness: true });
  },
  async shutdown() {
    stopping = true;
    if (notifier) Zotero.Notifier.unregisterObserver(notifier);
    for (const id of preferenceObservers.splice(0)) Zotero.Prefs.unregisterObserver(id);
    libraryUI?.stop();
    readerUI?.stop();
    await flush();
    ready = false;
    revision = savedRevision = 0;
    queueCache.clear();
    recentKeys.clear();
    listeners.clear();
    history.length = 0;
  },
};

export { manager as ReadingManager };
