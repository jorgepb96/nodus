/* Local property data. Zotero item metadata and search definitions are untouched. */
/* eslint-disable no-undef */
import { PropertyError, cleanDefinition, normalizeValue, normalizeFilter, pruneValue, matchesFilter, objectKey, sameValue } from "./custom-properties-model.sys.mjs";
import { propertyText } from "./custom-properties-strings.sys.mjs";
import { createPropertyUI } from "./custom-properties-ui.sys.mjs";
import { createPropertyLibrary } from "./custom-properties-library.sys.mjs";

const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");
const newData = () => ({ version: 1, definitions: [], values: {}, filters: {} });
let data = newData();
let pending = Promise.resolve();
let path, library, ui, notifier, localeObserver, active = false;
const id = () => Zotero.Utilities.randomString(16).toLowerCase();
const tr = (key, values) => propertyText(Zotero.Prefs.get("nodus.lang"), key, values);
const duplicateKey = value => value.normalize("NFC").toLowerCase();

function collection(scope) {
  if (!scope) return null;
  const [libraryID, key] = scope.split(":");
  const result = Zotero.Collections.getByLibraryAndKey(Number(libraryID), key);
  return result && !result.deleted ? result : null;
}

function reference(item, withParent = false) {
  if (withParent && item?.parentItemID) item = item.parentItem;
  if (!item || item.deleted || item.isFeedItem) return null;
  return item.isRegularItem?.() || !item.parentItemID && item.isFileAttachment?.() ? item : null;
}

function validFor(field, item) {
  if (!reference(item)) return false;
  if (!field.scope) return true;
  const col = collection(field.scope);
  return col && col.libraryID === item.libraryID && item.inCollection(col.id);
}

function transact(action) {
  if (!active) return Promise.reject(new PropertyError("unavailable"));
  const write = pending.then(async () => {
    const next = structuredClone(data);
    const change = action(next);
    if (!change) return;
    await IOUtils.writeJSON(path, next, { tmpPath: path + ".tmp" });
    data = next;
    library?.changed(change);
  });
  pending = write.catch(() => {});
  return write;
}

function fieldIn(snapshot, fieldID) {
  return snapshot.definitions.find(definition => definition.id === fieldID);
}

function validateDefinition(draft) {
  const definition = cleanDefinition(draft);
  // A deleted scope is retained so users can reassign or delete its properties.
  if (definition.scope && !collection(definition.scope) && definition.scope !== fieldIn(data, definition.id)?.scope) {
    throw new PropertyError("selectionChanged");
  }
  return definition;
}

function removalCount(draft) {
  const next = validateDefinition(draft);
  const old = fieldIn(data, draft.id);
  if (!old) return 0;
  return Object.values(data.values[old.id] || {}).filter(value => !sameValue(value, pruneValue(old, next, value))).length;
}

function saveField(draft, expected, allowRemoval) {
  return transact(snapshot => {
    const field = validateDefinition(draft);
    const previous = fieldIn(snapshot, field.id);
    if (!sameValue(previous, expected)) throw new PropertyError("selectionChanged");
    if (snapshot.definitions.some(other => other.id !== field.id && other.scope === field.scope
      && duplicateKey(other.name) === duplicateKey(field.name))) throw new PropertyError("duplicateName");
    if (!previous) {
      snapshot.definitions.push(field);
    } else {
      const removed = removalCount(field);
      if (removed > allowRemoval) throw new PropertyError("selectionChanged");
      snapshot.definitions[snapshot.definitions.indexOf(previous)] = field;
      const values = snapshot.values[field.id] || {};
      for (const [key, value] of Object.entries(values)) {
        const keep = pruneValue(previous, field, value);
        if (keep === null) delete values[key];
        else values[key] = keep;
      }
      for (const key of Object.keys(snapshot.filters)) {
        snapshot.filters[key] = snapshot.filters[key].filter(clause => {
          if (clause.field !== field.id) return true;
          if (previous.type !== field.type || previous.scope !== field.scope) return false;
          try { normalizeFilter(field, clause.operator, clause.value); return true; }
          catch (_error) { return false; }
        });
        if (!snapshot.filters[key].length) delete snapshot.filters[key];
      }
    }
    const visibility = previous?.visible !== field.visible ? field.id : null;
    return { schema: true, visibility };
  });
}

function deleteField(field, confirmedCount) {
  return transact(snapshot => {
    const previous = fieldIn(snapshot, field.id);
    if (!sameValue(previous, field) || Object.keys(snapshot.values[field.id] || {}).length > confirmedCount) {
      throw new PropertyError("selectionChanged");
    }
    snapshot.definitions = snapshot.definitions.filter(other => other.id !== field.id);
    delete snapshot.values[field.id];
    for (const key of Object.keys(snapshot.filters)) {
      snapshot.filters[key] = snapshot.filters[key].filter(clause => clause.field !== field.id);
      if (!snapshot.filters[key].length) delete snapshot.filters[key];
    }
    return { schema: true };
  });
}

function moveField(sourceID, targetID) {
  return transact(snapshot => {
    const from = snapshot.definitions.findIndex(field => field.id === sourceID);
    const to = snapshot.definitions.findIndex(field => field.id === targetID);
    if (from < 0 || to < 0 || from === to) return;
    snapshot.definitions.splice(to, 0, snapshot.definitions.splice(from, 1)[0]);
    return { order: [sourceID, targetID] };
  });
}

function setValues(items, updates) {
  return transact(snapshot => {
    for (const { field, value } of updates) {
      const saved = fieldIn(snapshot, field.id);
      if (!sameValue(saved, field) || items.some(item => !validFor(saved, Zotero.Items.get(item.id)))) {
        throw new PropertyError("selectionChanged");
      }
      const next = normalizeValue(saved, value);
      const values = snapshot.values[saved.id] ||= {};
      for (const item of items) {
        const key = objectKey(item);
        if (next === null) delete values[key];
        else values[key] = next;
      }
    }
    return updates.length ? { values: true } : null;
  });
}

function valueFor(field, item) {
  return data.values[field.id]?.[objectKey(item)] ?? null;
}

function viewIdentity(rows) {
  return rows?.length ? rows.map(row => row.id).sort().join("|") : "";
}

function selectedScope(rows) {
  const row = rows?.length === 1 && rows[0];
  return row && row.isCollection?.() && !row.ref.deleted ? objectKey(row.ref) : "";
}

function fieldsFor(rows) {
  const scope = selectedScope(rows);
  return data.definitions.filter(field => !field.scope || field.scope === scope);
}

function filtersFor(rows) {
  const view = viewIdentity(rows);
  const allowed = new Set(fieldsFor(rows).map(field => field.id));
  return (data.filters[view] || []).filter(clause => allowed.has(clause.field));
}

function setFilters(rows, clauses) {
  const view = viewIdentity(rows);
  if (!view) return Promise.reject(new PropertyError("selectionChanged"));
  return transact(snapshot => {
    const allowed = new Set(fieldsFor(rows).map(field => field.id));
    const filters = clauses.map(clause => {
      if (!allowed.has(clause.field)) throw new PropertyError("selectionChanged");
      return normalizeFilter(fieldIn(snapshot, clause.field), clause.operator, clause.value);
    });
    if (filters.length) snapshot.filters[view] = filters;
    else delete snapshot.filters[view];
    return { filters: true };
  });
}

function match(field, item, clause) {
  return !field || validFor(field, item) && matchesFilter(field, valueFor(field, item), clause);
}

function scopeChoices() {
  const scopes = [];
  for (const lib of Zotero.Libraries.getAll()) {
    if (!["user", "group"].includes(lib.libraryType)) continue;
    for (const col of Zotero.Collections.getByLibrary(lib.libraryID, true)) {
      scopes.push({ value: objectKey(col), label: scopeLabel(objectKey(col)) });
    }
  }
  return scopes;
}

function scopeLabel(scope) {
  if (!scope) return tr("global");
  let col = collection(scope);
  if (!col) return tr("missingScope");
  const libraryName = Zotero.Libraries.get(col.libraryID)?.name;
  const names = [col.name];
  while (col.parentID) {
    col = Zotero.Collections.get(col.parentID);
    if (!col) break;
    names.unshift(col.name);
  }
  if (libraryName) names.unshift(libraryName);
  return names.join(" › ");
}

function notice(key) {
  const progress = new Zotero.ProgressWindow({ closeOnClick: true });
  progress.changeHeadline(tr("title"));
  progress.addDescription(tr(key));
  progress.show();
  progress.startCloseTimer(4500);
}

function showError(error) {
  if (!(error instanceof PropertyError)) Zotero.logError(error);
  notice(error instanceof PropertyError ? error.key : "error");
}

export const CustomProperties = {
  id, tr, reference, validFor, selectedScope, viewIdentity, fieldsFor, filtersFor, valueFor, match,
  scopeChoices, scopeLabel, saveField, deleteField, removalCount, moveField, setValues, setFilters, showError,
  get ready() { return active; },
  get language() { return Zotero.Prefs.get("nodus.lang") === "es" ? "es" : "en"; },
  get definitions() { return data.definitions; },
  getField(fieldID) { return fieldIn(data, fieldID); },
  count(field) { return Object.keys(data.values[field.id] || {}).length; },
  attachWindow(win) { library?.attach(win); },
  detachWindow(win) { library?.detach(win); },
  async start({ pluginID, ai }) {
    path = PathUtils.join(Zotero.DataDirectory.dir, "nodus-custom-properties.json");
    data = newData();
    try {
      if (await IOUtils.exists(path)) {
        const saved = await IOUtils.readJSON(path);
        if (saved?.version !== 1 || !Array.isArray(saved.definitions) || !saved.values || !saved.filters) {
          throw new Error("Unrecognized Nodus properties file");
        }
        data = saved;
      }
      const css = await Zotero.File.getContentsFromURLAsync("chrome://nodus/content/custom-properties.css");
      ui = createPropertyUI(Zotero, CustomProperties, ai);
      library = createPropertyLibrary(Zotero, CustomProperties, ui, pluginID, css);
      active = true;
      library.start();
      localeObserver = Zotero.Prefs.registerObserver("nodus.lang", () => library.languageChanged());
      notifier = Zotero.Notifier.registerObserver({ notify(action, type) {
        if (type !== "item" || ["add", "modify", "delete", "trash", "restore"].includes(action)) library.membershipChanged();
      } }, ["item", "collection-item", "collection"], "nodus-properties", 90);
    } catch (error) {
      Zotero.logError(error);
      Zotero.uiReadyPromise.then(() => notice("unavailable")).catch(Zotero.logError);
    }
  },
  async shutdown() {
    active = false;
    await pending;
    if (notifier) Zotero.Notifier.unregisterObserver(notifier);
    if (localeObserver) Zotero.Prefs.unregisterObserver(localeObserver);
    library?.stop();
    ui = library = null;
  },
};
