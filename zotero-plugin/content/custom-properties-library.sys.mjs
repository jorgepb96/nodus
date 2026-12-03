/* Native Zotero columns, menus, and the active item tree's filtered result set. */
import { CHOICE_TYPES, choicesFor, emptyValue, objectKey, sortKey } from "./custom-properties-model.sys.mjs";

const HTML = "http://www.w3.org/1999/xhtml";
const propertyIcon = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="context-fill" stroke-width="1.7" stroke-linecap="round"><path d="M5 6h14M5 12h14M5 18h14"/><path d="M9 4v4m6 2v4m-5 2v4" /></svg>';
const columnName = field => "property-" + field.id;
const rowsFor = view => view?.collectionTreeRows ?? (view?.collectionTreeRow ? [view.collectionTreeRow] : []);
const showProperties = rows => rows.some(row => !row.isFeedsOrFeed?.() && !row.isTrash?.());
const makeNode = (doc, kind, className) => {
  const node = doc.createElementNS(HTML, kind);
  if (className) node.className = className;
  return node;
};

export function createPropertyLibrary(Zotero, model, ui, pluginID, css) {
  const { tr } = model;
  const windows = new Map(), columns = new Map(), menus = [];

  function renderCell(fieldID, index, col, doc) {
    const cell = makeNode(doc, "span", "cell " + col.className + " nd-cp-cell");
    const win = doc.defaultView;
    const field = model.getField(fieldID);
    const item = model.reference(win.ZoteroPane?.itemsView?.getRow(index)?.ref);
    if (!field || !item || !model.validFor(field, item)) return cell;
    const value = model.valueFor(field, item);
    cell.title = tr("editOne", { name: field.name });
    if (emptyValue(value)) {
      const blank = makeNode(doc, "span", "nd-cp-empty-cell");
      blank.textContent = "–";
      blank.setAttribute("aria-label", tr("blank"));
      cell.append(blank);
    } else if (CHOICE_TYPES.includes(field.type)) {
      for (const option of choicesFor(field, value)) {
        const tag = makeNode(doc, "span", "nd-cp-tag");
        tag.dataset.color = option.color;
        tag.textContent = option.label;
        cell.append(tag);
      }
      cell.title = choicesFor(field, value).map(option => option.label).join(", ");
    } else if (field.type === "checkbox") {
      const indicator = makeNode(doc, "span", "nd-cp-check-cell");
      indicator.textContent = value ? "✓" : "";
      indicator.classList.toggle("nd-cp-is-checked", value);
      indicator.setAttribute("role", "checkbox");
      indicator.setAttribute("aria-checked", String(value));
      indicator.setAttribute("aria-readonly", "true");
      indicator.setAttribute("aria-label", field.name);
      cell.append(indicator);
    } else if (field.type === "rating") {
      const stars = makeNode(doc, "span", "nd-cp-stars-cell");
      stars.textContent = "★".repeat(value) + "☆".repeat(5 - value);
      stars.setAttribute("aria-label", tr("stars", { n: value }));
      cell.append(stars);
    } else {
      const text = makeNode(doc, "span", "cell-text" + (field.type === "url" ? " nd-cp-url" : ""));
      text.textContent = ui.formatValue(field, value);
      cell.title = text.textContent;
      cell.append(text);
    }
    cell.addEventListener("dblclick", event => {
      event.preventDefault();
      event.stopPropagation();
      ui.values(win, [field], [item]);
    });
    return cell;
  }

  function registerColumns() {
    const currentIDs = new Set(model.definitions.map(field => field.id));
    for (const [id, info] of columns) {
      const field = model.getField(id);
      if (!currentIDs.has(id) || info.label !== field.name || info.visible !== field.visible) {
        Zotero.ItemTreeManager.unregisterColumn(info.key);
        columns.delete(id);
      }
    }
    for (const field of model.definitions) {
      if (columns.has(field.id)) continue;
      const fieldID = field.id;
      const key = Zotero.ItemTreeManager.registerColumn({
        dataKey: columnName(field), pluginID, label: field.name, enabledTreeIDs: ["main"],
        hidden: !field.visible, width: "138", minWidth: 48, showInColumnPicker: true,
        zoteroPersist: ["width", "hidden", "sortDirection"],
        dataProvider(item) {
          const field = model.getField(fieldID);
          return field && model.validFor(field, item) ? sortKey(field, model.valueFor(field, item)) : "";
        },
        renderCell(index, _value, column, _first, doc) { return renderCell(fieldID, index, column, doc); },
      });
      if (key) columns.set(fieldID, { key, label: field.name, visible: field.visible });
    }
  }

  function syncRows(state) {
    const rows = rowsFor(state.view);
    const available = showProperties(rows);
    const active = available && model.filtersFor(rows).length > 0;
    for (const [row, restore] of state.wrapRows) {
      if (active && rows.includes(row)) continue;
      restore();
      state.wrapRows.delete(row);
    }
    if (!active) return rows;
    for (const row of rows) {
      if (state.wrapRows.has(row) || typeof row.getItems !== "function") continue;
      const original = row.getItems;
      const own = Object.hasOwn(row, "getItems");
      const scoped = function (...args) {
        const clauses = model.filtersFor(rowsFor(state.view));
        const result = original.apply(this, args);
        if (!clauses.length) return result;
        return Promise.resolve(result).then(items => {
          const matching = new Map();
          return items.filter(candidate => {
            const item = model.reference(candidate, true);
            if (!item) return false;
            if (!matching.has(item.id)) matching.set(item.id, clauses.every(clause =>
              model.match(model.getField(clause.field), item, clause)));
            return matching.get(item.id);
          });
        });
      };
      row.getItems = scoped;
      state.wrapRows.set(row, () => {
        if (row.getItems !== scoped) return;
        if (own) row.getItems = original;
        else delete row.getItems;
      });
    }
    return rows;
  }

  const context = (win, rows) => ({
    win, rows: rows || rowsFor(win.ZoteroPane?.itemsView),
    columnVisible(id) {
      const key = columns.get(id)?.key;
      const column = win.ZoteroPane?.itemsView?._getColumns()?.find(col => col.dataKey === key);
      return column ? !column.hidden : model.getField(id)?.visible;
    },
  });

  function updateButton(win, state) {
    const rows = rowsFor(state.view);
    const count = showProperties(rows) ? model.filtersFor(rows).length : 0;
    const label = count ? tr("filterCount", { n: count }) : tr("title");
    state.button.setAttribute("tooltiptext", label);
    state.button.setAttribute("aria-label", label);
    state.button.classList.toggle("nd-cp-filter-active", count > 0);
  }

  function wrapView(win, state) {
    const view = win.ZoteroPane?.itemsView;
    if (!view || state.view === view) return;
    state.restore?.();
    state.view = view;
    const originalColumns = view.getColumns, originalOptions = view._getColumns;
    const provider = view.rowProvider;
    const originalRefresh = provider?._refresh;
    // The column API has no collection scope. Restrict its registered columns
    // to the current view before Zotero builds its header and column picker.
    const options = function (...args) {
      const rows = syncRows(state);
      const identity = model.viewIdentity(rows);
      if (identity !== state.identity) {
        state.identity = identity;
        view._columnsId = null;
        view._sortedColumn = null;
        win.setTimeout(() => { if (windows.get(win) === state) updateButton(win, state); }, 0);
      }
      return originalOptions.apply(this, args);
    };
    const getColumns = function (...args) {
      const cols = originalColumns.apply(this, args);
      const rows = rowsFor(view);
      const owned = new Set([...columns.values()].map(col => col.key));
      const ordered = showProperties(rows) ? model.fieldsFor(rows).map(field => cols.find(col => col.dataKey === columns.get(field.id)?.key)).filter(Boolean) : [];
      return [...cols.filter(col => !owned.has(col.dataKey)), ...ordered];
    };
    // Zotero 10 rebuilds rows in a separate provider. Zotero 9 rebuilds the
    // column model before calling its serialized refresh.
    const refresh = originalRefresh && function (...args) {
      syncRows(state);
      return originalRefresh.apply(this, args);
    };
    view.getColumns = getColumns;
    view._getColumns = options;
    if (refresh) provider._refresh = refresh;
    state.restore = () => {
      if (view.getColumns === getColumns) view.getColumns = originalColumns;
      if (view._getColumns === options) view._getColumns = originalOptions;
      if (refresh && provider._refresh === refresh) provider._refresh = originalRefresh;
      for (const restore of state.wrapRows.values()) restore();
      state.wrapRows.clear();
      view._columnsId = null;
    };
    syncRows(state);
  }

  function updateView(win, state, change = {}) {
    wrapView(win, state);
    const view = state.view;
    if (!view?.tree || !rowsFor(view).length) return;
    const rows = syncRows(state);
    updateButton(win, state);
    if (view.invalidateRowCache) view.invalidateRowCache(true);
    else view._rowCache = {};
    if (change.order || change.visibility) {
      const current = view._getColumns();
      if (change.visibility) {
        const key = columns.get(change.visibility)?.key;
        const index = current.findIndex(col => col.dataKey === key);
        if (index >= 0 && current[index].hidden === model.getField(change.visibility).visible
          && view.tree._columns._columns[index]?.dataKey === key) view.tree._columns.toggleHidden(index);
      }
      if (change.order) {
        const [from, to] = change.order.map(id => current.findIndex(col => col.dataKey === columns.get(id)?.key));
        if (from >= 0 && to >= 0) view.tree._columns.setOrder(from, to + (from < to ? 1 : 0));
      }
    }
    if (change.schema || change.filters || model.filtersFor(rows).length) {
      Promise.resolve(view.refreshAndMaintainSelection()).catch(Zotero.logError);
    } else if (change.values && [...columns.values()].some(col => col.key === view.getSortField?.())) {
      Promise.resolve(view.sort()).catch(Zotero.logError);
    } else {
      view.tree.invalidate();
    }
  }

  function requestRefresh(win, state, change) {
    state.change = { ...state.change, ...change };
    if (!state.timer) state.timer = win.setTimeout(() => {
      state.timer = null;
      const update = state.change;
      state.change = {};
      try { updateView(win, state, update); } catch (error) { Zotero.logError(error); }
    }, 40);
  }

  function registerMenus() {
    function info(ctx) {
      const win = ctx.menuElem.ownerDocument.defaultView;
      const rows = ctx.collectionTreeRows ?? (ctx.collectionTreeRow ? [ctx.collectionTreeRow] : rowsFor(win.ZoteroPane?.itemsView));
      const items = [...new Map((ctx.items || []).map(item => model.reference(item)).filter(Boolean)
        .map(item => [objectKey(item), item])).values()];
      const fields = model.fieldsFor(rows).filter(field => items.some(item => model.validFor(field, item)));
      return { win, rows, items, fields, context: context(win, rows) };
    }
    const label = (ctx, key) => ctx.menuElem.setAttribute("label", tr(key));
    const action = (key, fn, enabled = () => true) => ({
      menuType: "menuitem",
      onShowing(_event, ctx) { label(ctx, key); ctx.setEnabled(enabled(info(ctx))); },
      onCommand(_event, ctx) {
        try { fn(info(ctx)); } catch (error) { model.showError(error); }
      },
    });
    const add = (name, target, definitions) => {
      const key = Zotero.MenuManager.registerMenu({ menuID: "custom-properties-" + name, pluginID, target, menus: definitions });
      if (key) menus.push(key);
    };
    const manage = () => action("manage", ({ context }) => ui.manager(context));
    const filters = () => action("filters", ({ context }) => ui.filters(context), ({ rows }) => showProperties(rows));
    add("tools", "main/menubar/tools", [manage(), filters()]);
    add("collection", "main/library/collection", [manage()]);
    add("item", "main/library/item", [{
      menuType: "submenu",
      onShowing(_event, ctx) {
        label(ctx, "title");
        const { rows, items } = info(ctx);
        ctx.setVisible(items.length > 0 && showProperties(rows));
      },
      menus: [
        action("editValues", ({ win, fields, items }) => ui.values(win, fields, items), ({ fields }) => fields.length > 0),
        action("aiMenu", ({ win, fields, items }) => ui.suggest(win, fields, items[0]), ({ fields, items }) => fields.length > 0 && items.length === 1),
        { menuType: "separator" }, manage(), filters(),
      ],
    }]);
  }

  return {
    attach(win) {
      if (windows.has(win)) return;
      const doc = win.document;
      const style = makeNode(doc, "style");
      style.textContent = css;
      doc.documentElement.append(style);
      const button = doc.createXULElement("toolbarbutton");
      button.id = "nodus-custom-properties-button";
      button.classList.add("zotero-tb-button");
      button.style.listStyleImage = 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(propertyIcon) + '")';
      button.addEventListener("command", () => {
        const ctx = context(win);
        if (model.filtersFor(ctx.rows).length) ui.filters(ctx);
        else ui.manager(ctx);
      });
      const nodus = doc.getElementById("nodus-tb-button");
      nodus?.before(button);
      const state = { style, button, timer: null, change: {}, wrapRows: new Map() };
      windows.set(win, state);
      wrapView(win, state);
      updateButton(win, state);
      Zotero.uiReadyPromise.then(() => {
        if (windows.get(win) === state) requestRefresh(win, state, { schema: model.definitions.length > 0 });
      }).catch(Zotero.logError);
    },
    detach(win) {
      const state = windows.get(win);
      if (!state) return;
      win.clearTimeout(state.timer);
      state.restore?.();
      ui.close(win);
      state.button.remove();
      state.style.remove();
      windows.delete(win);
    },
    start() { registerColumns(); registerMenus(); },
    changed(change) {
      if (change.schema) registerColumns();
      for (const [win, state] of windows) requestRefresh(win, state, change);
    },
    membershipChanged() {
      for (const [win, state] of windows) {
        if (model.filtersFor(rowsFor(state.view)).length) requestRefresh(win, state, { filters: true });
      }
    },
    languageChanged() {
      for (const [win, state] of windows) {
        ui.close(win);
        requestRefresh(win, state, {});
      }
    },
    stop() {
      for (const win of windows.keys()) this.detach(win);
      for (const menu of menus) Zotero.MenuManager.unregisterMenu(menu);
      for (const column of columns.values()) Zotero.ItemTreeManager.unregisterColumn(column.key);
    },
  };
}
