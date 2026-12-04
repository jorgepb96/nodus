/* Zotero item columns, item context menu, and queue editing. */
import { STATUSES, itemKey, moveInQueue } from "./reading-state.sys.mjs";

const HTML = "http://www.w3.org/1999/xhtml";
const STATUS_ICON = { unstarted: "○", pending: "◷", reading: "▶", paused: "Ⅱ", read: "✓" };
const DRAG_TYPE = "application/x-nodus-reading-queue";
const width = 10;
const sortNumber = (n) => n == null ? "" : String(n).padStart(width, "0");
const labelFor = (item) => item?.getDisplayTitle() || "";

export function createLibraryIntegration(Zotero, manager, pluginID, css) {
  const { tr } = manager;
  const windows = new Map();
  let statusColumn, queueColumn, progressColumn, menu, unsubscribe, drag, sortingView;

  const make = (doc, tag, className, text) => {
    const node = doc.createElementNS(HTML, tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const rowsFor = (view) => view?.collectionTreeRows ?? (view?.collectionTreeRow ? [view.collectionTreeRow] : []);
  const scope = (view) => manager.scopeFor(rowsFor(view));
  const position = (item, view) => manager.allowed(scope(view), item)
    ? manager.getQueue(scope(view)).positions.get(itemKey(item)) : undefined;
  const viewFor = (doc) => doc.defaultView.ZoteroPane?.itemsView;
  const itemAt = (doc, index) => manager.reference(viewFor(doc)?.getRow(index)?.ref);
  const expanded = (record) => record.status === "reading" || record.status === "paused";

  function statusCell(index, data, column, _first, doc) {
    const cell = make(doc, "span", "cell " + column.className + " nd-rm-cell");
    const item = itemAt(doc, index);
    if (!item) return cell;
    const record = manager.getRecord(itemKey(item));
    const label = tr(record.status);
    cell.classList.add("nd-rm-" + record.status);
    cell.title = label;
    cell.setAttribute("aria-label", label);
    const icon = make(doc, "span", "nd-rm-icon", STATUS_ICON[record.status]);
    icon.setAttribute("aria-hidden", "true");
    cell.append(icon, make(doc, "span", "cell-text nd-rm-status-label", label));
    return cell;
  }

  // The meter has a column of its own: Status stays short and the bar has room for
  // its percentage at any tree width.
  function progressCell(index, data, column, _first, doc) {
    const cell = make(doc, "span", "cell " + column.className + " nd-rm-cell nd-rm-progress-cell");
    const item = itemAt(doc, index);
    if (!item) return cell;
    const record = manager.getRecord(itemKey(item));
    const value = tr("percent", { n: record.progress });
    const empty = !record.progress && !expanded(record) && record.status !== "read";
    cell.classList.add("nd-rm-" + record.status);
    cell.title = empty ? tr("progressColumn") : tr("progress") + " · " + value;
    cell.setAttribute("aria-label", cell.title);
    const meter = make(doc, "span", "nd-rm-meter");
    const fill = make(doc, "span");
    fill.style.width = record.progress + "%";
    meter.append(fill);
    cell.append(meter, make(doc, "span", "nd-rm-percentage", empty ? "—" : value));
    return cell;
  }

  function queueCell(index, data, column, _first, doc) {
    const cell = make(doc, "span", "cell " + column.className + " nd-rm-number");
    const view = viewFor(doc);
    const item = itemAt(doc, index), current = scope(view);
    const rank = item && position(item, view);
    if (!rank) return cell;
    const number = make(doc, "span", "cell-text", rank);
    const sorted = view.getSortField?.() === queueColumn;
    number.title = tr(sorted ? "dragHint" : "positionHint", { n: rank });
    cell.append(number);
    cell.addEventListener("dblclick", (event) => {
      event.stopPropagation();
      event.preventDefault();
      editPosition(doc, current, [item], rank);
    });
    if (sorted) {
      number.draggable = true;
      number.addEventListener("dragstart", (event) => {
        if (!event.dataTransfer) return;
        event.stopPropagation();
        drag = { view, id: current.id, item };
        event.dataTransfer.setData(DRAG_TYPE, itemKey(item));
        event.dataTransfer.effectAllowed = "move";
      });
      number.addEventListener("dragend", () => { drag = null; });
      const accepts = (event) => drag?.view === view && drag.id === current.id
        && itemKey(drag.item) !== itemKey(item) && event.dataTransfer?.types.includes(DRAG_TYPE);
      cell.addEventListener("dragover", (event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        cell.classList.add("nd-rm-drop");
      });
      cell.addEventListener("dragleave", () => cell.classList.remove("nd-rm-drop"));
      cell.addEventListener("drop", (event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.stopPropagation();
        cell.classList.remove("nd-rm-drop");
        const from = drag.item;
        drag = null;
        editPosition(doc, current, [from], rank);
      });
    }
    return cell;
  }

  function registerColumns() {
    if (statusColumn) Zotero.ItemTreeManager.unregisterColumn(statusColumn);
    if (queueColumn) Zotero.ItemTreeManager.unregisterColumn(queueColumn);
    if (progressColumn) Zotero.ItemTreeManager.unregisterColumn(progressColumn);
    statusColumn = queueColumn = progressColumn = null;
    if (!manager.enabled) return;
    const options = { pluginID, hidden: true, enabledTreeIDs: ["main"], zoteroPersist: ["width", "hidden", "sortDirection"] };
    statusColumn = Zotero.ItemTreeManager.registerColumn({
      ...options, dataKey: "reading-status", label: tr("status"), width: "118", minWidth: 64,
      dataProvider(item) {
        const ref = manager.reference(item);
        if (!ref) return "";
        const record = manager.getRecord(itemKey(ref));
        return sortNumber(STATUSES.indexOf(record.status) * 101 + record.progress);
      },
      renderCell: statusCell,
    });
    queueColumn = Zotero.ItemTreeManager.registerColumn({
      ...options, dataKey: "reading-queue", label: tr("queue"), width: "92", minWidth: 46,
      dataProvider(item) {
        return sortingView ? sortNumber(position(item, sortingView)) : "";
      },
      renderCell: queueCell,
    });
    // Progress is the reason this release adds a column; show it alongside the two
    // existing reading columns instead of making everyone hunt for it in the picker.
    progressColumn = Zotero.ItemTreeManager.registerColumn({
      ...options, hidden: false, dataKey: "reading-progress", label: tr("progressColumn"), width: "118", minWidth: 70,
      dataProvider(item) {
        const ref = manager.reference(item);
        if (!ref) return "";
        return sortNumber(manager.getRecord(itemKey(ref)).progress);
      },
      renderCell: progressCell,
    });
  }

  function wireView(win, state) {
    const view = win.ZoteroPane?.itemsView;
    if (!view || state.view === view) return;
    state.restore?.();
    state.view = view;
    // The provider receives only an item. Supply its tree for the synchronous
    // comparison pass (the tree itself in 9, its row provider in 10).
    const sorter = view.rowProvider || view;
    const method = view.rowProvider ? "_sort" : "sort";
    const original = sorter[method];
    if (typeof original !== "function") return;
    const wrapped = function (...args) {
      const previous = sortingView;
      sortingView = view;
      try { return original.apply(this, args); }
      finally { sortingView = previous; }
    };
    sorter[method] = wrapped;
    state.restore = () => {
      if (sorter[method] === wrapped) sorter[method] = original;
    };
  }

  function refreshView(win, state, reSort = false) {
    wireView(win, state);
    const view = state.view;
    if (!view?.tree || !rowsFor(view).length) return;
    if (view.invalidateRowCache) view.invalidateRowCache(true);
    else view._rowCache = {}; // Zotero 9
    if (reSort && [statusColumn, queueColumn, progressColumn].includes(view.getSortField?.())) {
      Promise.resolve(view.sort()).catch(Zotero.logError);
    } else {
      view.tree.invalidate();
    }
  }

  function dialog(doc, title) {
    const active = doc.activeElement;
    const modal = make(doc, "dialog", "nd-rm-dialog");
    modal.setAttribute("aria-label", title);
    const form = make(doc, "form", "nd-rm-form");
    const heading = make(doc, "h2", "", title);
    const fields = make(doc, "div", "nd-rm-fields");
    const buttons = make(doc, "div", "nd-rm-dialog-buttons");
    const cancel = make(doc, "button", "", tr("cancel"));
    cancel.type = "button";
    cancel.onclick = () => modal.close();
    const save = make(doc, "button", "", tr("save"));
    save.type = "submit";
    buttons.append(cancel, save);
    form.append(heading, fields, buttons);
    modal.append(form);
    doc.documentElement.append(modal);
    modal.addEventListener("close", () => {
      modal.remove();
      active?.focus();
    }, { once: true });
    const onSubmit = (fn) => form.addEventListener("submit", (event) => {
      event.preventDefault();
      modal.close();
      manager.run(fn);
    });
    return { modal, fields, save, onSubmit };
  }

  function editProgress(doc, items) {
    const { modal, fields, onSubmit } = dialog(doc, tr("editProgress"));
    const label = make(doc, "label", "", tr("progress"));
    const input = make(doc, "input");
    Object.assign(input, { type: "number", min: 0, max: 100, step: 1, required: true,
      value: items.length === 1 ? manager.getRecord(itemKey(items[0])).progress : "" });
    label.append(input);
    fields.append(label);
    onSubmit(() => manager.setProgress(items, input.valueAsNumber));
    modal.showModal();
    input.select();
  }

  function editPosition(doc, current, items, target) {
    if (!manager.enabled || !current) return;
    const { order, positions } = manager.getQueue(current);
    const keys = items.map(itemKey).filter(key => positions.has(key));
    if (!keys.length) return;
    const max = order.length - keys.length + 1;
    const { modal, fields, save, onSubmit } = dialog(doc, tr("position"));
    const label = make(doc, "label", "", tr("positionNumber", { max }));
    const input = make(doc, "input");
    Object.assign(input, { type: "number", min: 1, max, step: 1, required: true,
      value: Math.min(max, target || positions.get(keys[0])) });
    label.append(input);
    const choices = make(doc, "fieldset", "nd-rm-modes");
    const radio = (key) => {
      const option = make(doc, "label");
      const control = make(doc, "input");
      Object.assign(control, { type: "radio", name: "move", value: key });
      option.append(control, tr(key));
      choices.append(option);
      return control;
    };
    const swap = radio("swap"), insert = radio("insert");
    insert.checked = true;
    const preview = make(doc, "ol", "nd-rm-preview");
    preview.setAttribute("aria-label", tr("preview"));
    preview.setAttribute("aria-live", "polite");
    let next;
    const paint = () => {
      const valid = input.validity.valid;
      const to = input.valueAsNumber;
      const canSwap = valid && keys.length === 1 && order[to - 1] !== keys[0];
      choices.hidden = !canSwap;
      if (!canSwap) insert.checked = true;
      next = valid ? moveInQueue(order, keys, to, swap.checked ? "swap" : "insert") : order;
      save.disabled = !valid || next.every((key, index) => key === order[index]);
      preview.replaceChildren();
      if (!valid) return;
      const from = positions.get(keys[0]) - 1;
      const indices = new Set([from, to - 1]);
      for (let i = Math.max(0, to - 3); i < Math.min(next.length, to + 3); i++) indices.add(i);
      for (const index of [...indices].sort((a, b) => a - b)) {
        const key = next[index];
        const entry = make(doc, "li", keys.includes(key) ? "nd-rm-moving" : "", labelFor(manager.itemFor(key)));
        entry.value = index + 1;
        preview.append(entry);
      }
    };
    fields.append(label, choices, make(doc, "strong", "", tr("preview")), preview);
    input.addEventListener("input", paint);
    choices.addEventListener("change", paint);
    onSubmit(async () => {
      if (save.disabled) return;
      if (!await manager.replaceQueue(current, next, order)) manager.notice(tr("queueChanged"));
    });
    paint();
    modal.showModal();
    input.select();
  }

  function context(ctx) {
    const doc = ctx.menuElem.ownerDocument;
    const current = manager.scopeFor(ctx.collectionTreeRows ?? (ctx.collectionTreeRow ? [ctx.collectionTreeRow] : []));
    const items = (ctx.items || []).map(item => manager.reference(item)).filter(Boolean);
    const libraryID = items[0]?.libraryID;
    const global = libraryID != null && items.every(item => item.libraryID === libraryID)
      ? manager.globalScope(libraryID) : null;
    return { doc, current, global, items };
  }

  function editQueue(ctx, target, action) {
    const { items, doc } = context(ctx);
    const { order, positions } = manager.getQueue(target);
    const keys = [...new Set(items.filter(item => manager.allowed(target, item)).map(itemKey))];
    if (!keys.length) return;
    if (action === "position") return editPosition(doc, target, items);
    if (action === "add") return manager.replaceQueue(target, [...order, ...keys.filter(key => !positions.has(key))]);
    if (action === "remove") return manager.replaceQueue(target, order.filter(key => !keys.includes(key)));
    return manager.replaceQueue(target, moveInQueue(order, keys, action === "toStart" ? 1 : order.length));
  }

  function registerMenu() {
    const label = (ctx, key) => ctx.menuElem.setAttribute("label", tr(key));
    const action = (key, handler, enabled = () => true, visible = () => true) => ({
      menuType: "menuitem",
      onShowing(_event, ctx) {
        label(ctx, key);
        const info = context(ctx);
        ctx.setVisible(visible(info));
        ctx.setEnabled(enabled(info));
      },
      onCommand(_event, ctx) { return manager.run(() => handler(ctx, context(ctx))); },
    });
    const entries = (scopeName, global = false) => {
      const has = (info, shouldBeQueued) => {
        const target = info[scopeName];
        return info.items.some(item => manager.allowed(target, item)
          && manager.getQueue(target).positions.has(itemKey(item)) === shouldBeQueued);
      };
      const visible = (info) => !!info[scopeName] && (!global || info.global.id !== info.current?.id);
      const entry = (key, operation, queued) => action(key,
        (ctx, info) => editQueue(ctx, info[scopeName], operation), info => has(info, queued), visible);
      return global ? [entry("addGlobal", "add", false), entry("removeGlobal", "remove", true)]
        : [entry("add", "add", false), entry("remove", "remove", true), entry("toStart", "toStart", true),
          entry("toEnd", "toEnd", true), entry("position", "position", true)];
    };
    menu = Zotero.MenuManager.registerMenu({
      menuID: "reading-manager", pluginID, target: "main/library/item",
      menus: [{
        menuType: "submenu",
        onShowing(_event, ctx) {
          label(ctx, "title");
          ctx.setVisible(manager.enabled && context(ctx).items.length > 0);
        },
        menus: [
          { menuType: "submenu", onShowing: (_event, ctx) => label(ctx, "status"),
            menus: STATUSES.map(status => action(status, (_ctx, info) => manager.setStatus(info.items, status))) },
          action("editProgress", (_ctx, info) => editProgress(info.doc,
            info.items.filter(item => manager.getRecord(itemKey(item)).status !== "read")),
          info => info.items.some(item => manager.getRecord(itemKey(item)).status !== "read")),
          action("resume", (_ctx, info) => manager.run(
            () => manager.openReading(info.doc.defaultView.ZoteroPane, info.items[0]), "openError"),
          info => info.items.length === 1),
          { menuType: "separator" },
          ...entries("current"), ...entries("global", true),
          { menuType: "separator" },
          action("undo", () => manager.undo(), () => manager.canUndo),
        ],
      }],
    });
  }

  return {
    scope,
    attach(win) {
      if (windows.has(win)) return;
      const style = make(win.document, "style");
      style.textContent = css;
      win.document.documentElement.append(style);
      const state = { style, timer: null, sort: false };
      windows.set(win, state);
      // The tree is constructed asynchronously on main-window load.
      Zotero.uiReadyPromise.then(() => {
        if (windows.has(win)) refreshView(win, state, true);
      }).catch(Zotero.logError);
      wireView(win, state);
    },
    detach(win) {
      const state = windows.get(win);
      if (!state) return;
      win.clearTimeout(state.timer);
      state.restore?.();
      for (const modal of win.document.querySelectorAll(".nd-rm-dialog[open]")) modal.close();
      state.style.remove();
      windows.delete(win);
    },
    start() {
      registerColumns();
      registerMenu();
      unsubscribe = manager.subscribe(change => {
        if (change.language || change.preference === "enabled") registerColumns();
        if (!(change.queues || change.status || change.progress || change.membership || change.language || change.preference === "enabled")) return;
        for (const [win, state] of windows) {
          state.sort ||= !!(change.queues || change.status || change.progress || change.membership || change.language);
          if (!state.timer) state.timer = win.setTimeout(() => {
            state.timer = null;
            refreshView(win, state, state.sort);
            state.sort = false;
          }, 30);
        }
      });
    },
    stop() {
      unsubscribe?.();
      if (menu) Zotero.MenuManager.unregisterMenu(menu);
      if (statusColumn) Zotero.ItemTreeManager.unregisterColumn(statusColumn);
      if (queueColumn) Zotero.ItemTreeManager.unregisterColumn(queueColumn);
      if (progressColumn) Zotero.ItemTreeManager.unregisterColumn(progressColumn);
      for (const win of windows.keys()) this.detach(win);
    },
  };
}
