/* Zotero reader positions and the native bookmarks balloon. */
import { itemKey, percentage, bookmarkKey } from "./reading-state.sys.mjs";

const BUTTON_ID = "nodus-bookmarks-btn";
const PANEL_ID = "nodus-bookmarks";
const icons = {
  bookmark: '<path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4z"/>',
  plus: '<path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4zM9 10h6m-3-3v6"/>',
  clock: '<path d="M3 11a9 9 0 1 1 2.5 7M3 4v7h7m2-4v5l3 2"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  go: '<path d="M7 17 17 7M7 7h10v10"/>',
  edit: '<path d="m4 20 4-1 12-12-3-3L5 16zm11-14 3 3"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  volume: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
};

function icon(name, size, filled = false) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${filled ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}

function sample(reader, state) {
  const internal = reader._internalReader;
  const stats = internal?._state?.primaryViewStats;
  const view = internal?._primaryView;
  state ||= internal?._state?.primaryViewState;
  if (reader.type === "pdf") {
    const viewer = view?._iframeWindow?.PDFViewerApplication?.pdfViewer;
    const native = viewer?._location;
    const pageIndex = state?.pageIndex ?? (native?.pageNumber ? native.pageNumber - 1 : stats?.pageIndex);
    if (!Number.isInteger(pageIndex) || pageIndex < 0) return null;
    const total = viewer?.pagesCount || stats?.pagesCount;
    const left = state?.left ?? (native?.pageNumber === pageIndex + 1 ? native.left : null);
    const top = state?.top ?? (native?.pageNumber === pageIndex + 1 ? native.top : null);
    return {
      point: { type: "pdf", pageIndex, total, left, top },
      progress: total ? percentage(100 * (pageIndex + 1) / total) : undefined,
    };
  }
  if (reader.type === "epub") {
    const cfi = state?.cfi;
    if (!cfi) return null;
    const range = view?.flow?.startRange;
    const pageIndex = cfi === "_start" ? 0 : (range && view.pageMapping?.getPageIndex(range)) ?? stats?.pageIndex;
    const total = view?.pageMapping?.length || stats?.pagesCount;
    return {
      point: { type: "epub", cfi, offset: state.cfiElementOffset, pageIndex, total },
      progress: cfi === "_start" ? 0
        : Number.isInteger(pageIndex) && total ? percentage(100 * (pageIndex + 1) / total) : undefined,
    };
  }
  if (reader.type === "snapshot") {
    const win = view?._iframeWindow;
    const extent = win?.document.body?.scrollHeight - win?.document.documentElement?.clientHeight;
    const ratio = extent > 0 ? 100 * win.scrollY / extent : state?.scrollYPercent;
    if (!Number.isFinite(ratio)) return null;
    return {
      point: { type: "snapshot", progress: Math.max(0, Math.min(100, ratio)), x: win?.scrollX || 0 },
      progress: percentage(ratio),
    };
  }
  return null;
}

function nativeLocation(point) {
  if (point?.type === "pdf") {
    if (Number.isFinite(point.left) && Number.isFinite(point.top)) {
      return { dest: [point.pageIndex, { name: "XYZ" }, point.left, point.top, null] };
    }
    return { pageIndex: point.pageIndex };
  }
  if (point?.type === "epub") {
    if (point.cfi === "_start") return { pageIndex: 0 };
    return { pageNumber: point.cfi.startsWith("epubcfi(") ? point.cfi : `epubcfi(${point.cfi})` };
  }
  return undefined;
}

async function navigate(reader, point) {
  if (!point) return;
  await reader._waitForReader?.();
  const view = reader._internalReader?._primaryView;
  if (!view) return;
  await view.initializedPromise;
  if (point.type === "snapshot") {
    const win = view._iframeWindow;
    const extent = win.document.body.scrollHeight - win.document.documentElement.clientHeight;
    win.scrollTo(point.x || 0, Math.max(0, extent) * point.progress / 100);
    return;
  }
  const location = nativeLocation(point);
  if (!location) return;
  const Cu = Components.utils;
  const realm = Cu.getGlobalForObject(view);
  await view.navigate(Cu.cloneInto(location, realm),
    Cu.cloneInto({ behavior: "instant", offsetBlock: point.offset }, realm));
}

export function createReaderIntegration(Zotero, manager, css) {
  const { tr } = manager;
  const readers = new Map();

  function paneFor(reader) {
    return reader._window?.ZoteroPane || Zotero.getMainWindow()?.ZoteroPane;
  }

  function objects(reader) {
    const attachment = Zotero.Items.get(reader.itemID);
    return { attachment, item: manager.reference(attachment, true) };
  }

  function positionLabel(point, short = false) {
    if (!point) return tr("loadingPosition");
    if (point.type === "snapshot") return tr("snapshotPosition", { n: percentage(point.progress) });
    const kind = point.type === "pdf" ? "page" : "epubPosition";
    if (!Number.isInteger(point.pageIndex)) return tr("loadingPosition");
    return tr(short || !point.total ? kind : kind + "Of", { page: point.pageIndex + 1, total: point.total });
  }

  function track(state, nativeState, fromReader = false) {
    try {
      const current = sample(state.reader, nativeState);
      if (!current) return;
      state.current = current;
      if (fromReader && manager.enabled && !state.reader._isTransient?.()
        && (!state.reader.tabID || state.reader._window?.Zotero_Tabs?.selectedID === state.reader.tabID)) {
        const { item, attachment } = objects(state.reader);
        if (item) manager.updatePosition(item, attachment, current.point, current.progress);
      }
      paint(state);
    } catch (error) { Zotero.logError(error); }
  }

  function nextInQueue(state, item) {
    if (!item) return null;
    const selected = manager.scope(paneFor(state.reader));
    const scope = selected?.libraryID === item.libraryID ? selected : manager.globalScope(item.libraryID);
    const { order, positions } = manager.getQueue(scope);
    const rank = positions.get(itemKey(item));
    if (rank) state.cursor = { id: scope.id, successors: order.slice(rank) };
    if (rank || state.cursor?.id !== scope.id) return manager.nextReading(scope, item);
    const next = state.cursor.successors.find(key => positions.has(key) && manager.getRecord(key).status !== "read");
    return next ? manager.itemFor(next) : null;
  }

  function paint(state) {
    const { button, current, reader } = state;
    const { item, attachment } = objects(reader);
    button.hidden = !manager.enabled || !item;
    if (button.hidden) { close(state); return; }
    const record = manager.getRecord(itemKey(item));
    const bookmarks = (record.bookmarks || []).filter(bookmark => bookmark.attachment === itemKey(attachment));
    const listen = record.listen && record.listen.attachment === itemKey(attachment) ? record.listen : null;
    const marked = !!current && bookmarks.some(bookmark => bookmarkKey(bookmark.point) === bookmarkKey(current.point));
    const buttonLabel = tr("bookmarks");
    button.title = buttonLabel;
    button.setAttribute("aria-label", buttonLabel);
    if (button.dataset.filled !== String(marked)) {
      button.innerHTML = icon("bookmark", 18, marked);
      button.dataset.filled = String(marked);
    }
    button.style.color = state.theme().text;
    const next = nextInQueue(state, item);
    if (!state.panel) return;
    const ui = state.ui;
    state.panel.setAttribute("aria-label", buttonLabel);
    const colors = state.theme();
    state.panel.style.setProperty("--a", colors.accent);
    state.panel.style.setProperty("--a-text", colors.text);
    state.panel.style.setProperty("--a-on", colors.on);
    const progress = record.status === "read" || record.manualProgress || manager.prefs("automatic")
      ? record.progress : current?.progress ?? record.progress;
    ui.title.textContent = buttonLabel;
    ui.close.title = tr("close");
    ui.close.setAttribute("aria-label", ui.close.title);
    ui.progressLabel.textContent = tr("progress");
    ui.percent.textContent = tr("percent", { n: progress });
    ui.bar.setAttribute("aria-label", tr("progress"));
    ui.bar.setAttribute("aria-valuenow", progress);
    ui.fill.style.width = progress + "%";
    ui.location.textContent = positionLabel(current?.point);
    ui.status.textContent = tr(record.status);
    ui.add.label.textContent = tr(marked ? "bookmarked" : reader.type === "pdf" ? "bookmarkPage" : "bookmarkHere");
    ui.add.button.disabled = !current || marked;
    ui.last.label.textContent = tr("bookmarkLast");
    ui.last.button.disabled = !bookmarks.length;
    ui.listTitle.textContent = tr("bookmarkList");
    ui.count.textContent = tr("bookmarkCount", { n: bookmarks.length });
    ui.read.label.textContent = tr(record.status === "read" ? "markedRead" : "markRead");
    ui.read.button.disabled = record.status === "read";
    ui.next.label.textContent = tr("next");
    ui.next.button.disabled = !next;
    ui.next.button.title = next?.getDisplayTitle() || tr("empty");
    state.next = next;
    const fingerprint = JSON.stringify([bookmarks, listen, tr("rename")]);
    if (fingerprint !== state.fingerprint) {
      state.fingerprint = fingerprint;
      renderBookmarks(state, item, bookmarks, listen);
    }
  }

  function make(doc, tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function renderBookmarks(state, item, bookmarks, listen) {
    const { doc, ui, reader } = state;
    ui.list.replaceChildren();
    if (listen) {
      const row = make(doc, "li", "nd-rm-bookmark nd-rm-bookmark--listen");
      const badge = make(doc, "span", "nd-rm-bookmark-icon");
      badge.innerHTML = icon("volume", 15);
      const text = make(doc, "div", "nd-rm-bookmark-text");
      text.append(make(doc, "strong", "", tr("pausedHere")));
      const where = [
        listen.point ? positionLabel(listen.point, true) : "",
        Number.isInteger(listen.sentence) ? tr("sentenceN", { n: listen.sentence + 1 }) : "",
      ].filter(Boolean).join(" · ");
      if (where) text.append(make(doc, "span", "", where));
      row.append(badge, text);
      ui.list.append(row);
    }
    if (!bookmarks.length) {
      if (!listen) ui.list.append(make(doc, "li", "nd-rm-empty", tr("noBookmarks")));
      return;
    }
    const action = (symbol, key, fn) => {
      const button = make(doc, "button", "nd-rm-icon-button");
      button.type = "button";
      button.innerHTML = icon(symbol, 14);
      button.title = tr(key);
      button.setAttribute("aria-label", button.title);
      button.onclick = fn;
      return button;
    };
    for (const [index, bookmark] of bookmarks.entries()) {
      const row = make(doc, "li", "nd-rm-bookmark");
      const badge = make(doc, "span", "nd-rm-bookmark-icon");
      badge.innerHTML = icon("bookmark", 15);
      const text = make(doc, "div", "nd-rm-bookmark-text");
      const title = make(doc, "strong", "", bookmark.name || positionLabel(bookmark.point, true));
      const position = positionLabel(bookmark.point, true);
      const sub = [bookmark.name ? position : "", index === 0 ? tr("lastSaved") : ""].filter(Boolean).join(" · ");
      text.append(title);
      if (sub) text.append(make(doc, "span", "", sub));
      const go = action("go", "goBookmark", () => manager.run(() => navigate(reader, bookmark.point), "openError"));
      const rename = action("edit", "rename", () => {
        if (text.querySelector("form")) return;
        const form = make(doc, "form", "nd-rm-rename");
        const input = make(doc, "input");
        input.type = "text";
        input.value = bookmark.name;
        input.placeholder = position;
        input.maxLength = 180;
        input.setAttribute("aria-label", tr("bookmarkName"));
        const save = action("check", "save");
        save.type = "submit";
        form.append(input, save);
        text.replaceChildren(form);
        form.onsubmit = (event) => {
          event.preventDefault();
          if (bookmark.name === input.value.trim()) { renderBookmarks(state, item, bookmarks, listen); return; }
          manager.run(() => manager.editBookmark(item, bookmark.id, input.value.trim()));
        };
        form.onkeydown = (event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          renderBookmarks(state, item, bookmarks, listen);
          ui.list.querySelectorAll(".nd-rm-bookmark:not(.nd-rm-bookmark--listen)")[index]?.querySelectorAll("button")[1]?.focus();
        };
        input.focus();
        input.select();
      });
      const remove = action("trash", "delete", () => manager.run(() => manager.editBookmark(item, bookmark.id, null)));
      row.append(badge, text, go, rename, remove);
      ui.list.append(row);
    }
  }

  function close(state, refocus = false) {
    if (!state.panel) return;
    state.unlisten?.();
    state.panel.remove();
    state.panel = state.ui = null;
    state.fingerprint = null;
    state.button.setAttribute("aria-expanded", "false");
    if (refocus) state.button.focus();
  }

  function open(state) {
    const { doc, reader, button } = state;
    if (state.panel) { close(state, true); return; }
    if (!manager.enabled) return;
    const panel = make(doc, "div", "nd-rm-reader");
    panel.id = PANEL_ID;
    panel.setAttribute("role", "dialog");
    // A button hidden under the toolbar's "⋯" has no box: the balloon hangs from "⋯".
    const anchor = button.getClientRects().length ? button : doc.getElementById("nodus-reader-more") || button;
    panel.style.top = Math.max(8, anchor.getBoundingClientRect().bottom + 7) + "px";
    const head = make(doc, "header", "nd-rm-head");
    const logo = make(doc, "span", "nd-rm-logo");
    logo.innerHTML = icon("bookmark", 15);
    const title = make(doc, "strong");
    const dismiss = make(doc, "button", "nd-rm-icon-button");
    dismiss.type = "button";
    dismiss.innerHTML = icon("close", 16);
    dismiss.onclick = () => close(state, true);
    head.append(logo, title, dismiss);
    const progress = make(doc, "section", "nd-rm-progress");
    const progressHead = make(doc, "div", "nd-rm-spread");
    const progressLabel = make(doc, "strong");
    const percent = make(doc, "strong", "nd-rm-percent");
    progressHead.append(progressLabel, percent);
    const bar = make(doc, "div", "nd-rm-bar");
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", "100");
    const fill = make(doc, "span");
    bar.append(fill);
    const detail = make(doc, "div", "nd-rm-spread nd-rm-detail");
    const location = make(doc, "span"), status = make(doc, "span");
    detail.append(location, status);
    progress.append(progressHead, bar, detail);
    const rowButton = (symbol, className, fn) => {
      const button = make(doc, "button", "nd-rm-action " + className);
      button.type = "button";
      const asset = make(doc, "span", "nd-rm-action-icon");
      asset.innerHTML = icon(symbol, 16);
      const label = make(doc, "span");
      if (className === "nd-rm-next") button.append(label, asset);
      else button.append(asset, label);
      button.onclick = () => manager.run(fn);
      return { button, label };
    };
    const add = rowButton("plus", "nd-rm-primary", () => {
      track(state);
      const { item, attachment } = objects(reader);
      if (state.current && item) return manager.saveBookmark(item, attachment, state.current.point);
    });
    const last = rowButton("clock", "", () => {
      const { item, attachment } = objects(reader);
      const bookmark = manager.getRecord(itemKey(item)).bookmarks?.find(entry => entry.attachment === itemKey(attachment));
      return manager.run(() => navigate(reader, bookmark?.point), "openError");
    });
    const saved = make(doc, "section", "nd-rm-saved");
    const savedHead = make(doc, "div", "nd-rm-spread");
    const listTitle = make(doc, "strong"), count = make(doc, "span", "nd-rm-detail");
    const list = make(doc, "ul", "nd-rm-bookmarks");
    savedHead.append(listTitle, count);
    saved.append(savedHead, list);
    const read = rowButton("check", "nd-rm-mark-read", () => {
      const { item } = objects(reader);
      if (item) return manager.setStatus([item], "read");
    });
    const next = rowButton("arrow", "nd-rm-next", () => {
      if (!state.next) return;
      const item = state.next;
      close(state);
      return manager.run(() => manager.openReading(paneFor(reader), item), "openError");
    });
    panel.append(head, progress, add.button, last.button, saved, read.button, next.button);
    doc.body.append(panel);
    state.panel = panel;
    state.ui = { title, close: dismiss, progressLabel, bar, percent, fill, location, status, add, last, listTitle, count, list, read, next };
    button.setAttribute("aria-expanded", "true");
    panel.onkeydown = (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close(state, true);
    };
    const clickDocs = new Set([doc, reader._window?.document, Zotero.getMainWindow()?.document]);
    for (const view of [reader._internalReader?._primaryView, reader._internalReader?._secondaryView]) {
      const inner = view?._iframeWindow?.document;
      if (inner) clickDocs.add(inner);
    }
    const outside = (event) => {
      const fromMenu = event.target?.closest?.("#nodus-reader-more-menu");
      if (event.target !== button && !button.contains(event.target) && !panel.contains(event.target) && !fromMenu) close(state);
    };
    for (const clickDoc of clickDocs) clickDoc?.addEventListener("mousedown", outside, true);
    state.unlisten = () => { for (const clickDoc of clickDocs) clickDoc?.removeEventListener("mousedown", outside, true); };
    track(state, undefined, true);
    paint(state);
    dismiss.focus();
  }

  function detach(state) {
    close(state);
    state.button.remove();
    state.style.remove();
    state.doc.defaultView?.removeEventListener("pagehide", state.onClose);
    state.scheme.removeEventListener("change", state.onTheme);
    if (state.original && state.reader._setState === state.wrap) state.reader._setState = state.original;
    readers.delete(state.doc);
  }

  const unsubscribe = manager.subscribe(() => {
    for (const state of readers.values()) paint(state);
  });
  return {
    attach(reader, doc, group, theme) {
      if (!["pdf", "epub", "snapshot"].includes(reader?.type) || reader._isTransient?.()) return;
      let state = readers.get(doc);
      if (!state) {
        const style = make(doc, "style");
        style.textContent = css;
        doc.head.append(style);
        const button = make(doc, "button", "toolbar-button");
        button.id = BUTTON_ID;
        button.type = "button";
        button.setAttribute("aria-haspopup", "dialog");
        button.setAttribute("aria-controls", PANEL_ID);
        button.setAttribute("aria-expanded", "false");
        state = { reader, doc, theme, style, button };
        readers.set(doc, state);
        state.scheme = doc.defaultView.matchMedia("(prefers-color-scheme: dark)");
        state.onTheme = () => paint(state);
        state.scheme.addEventListener("change", state.onTheme);
        button.onclick = () => open(state);
        // No public reader-position event includes PDF coordinates/EPUB offsets.
        // Observe the existing state callback on this reader instance only.
        if (typeof reader._setState === "function") {
          const original = reader._setState;
          state.original = original;
          state.wrap = function (nativeState, ...args) {
            track(state, nativeState, true);
            return original.apply(this, [nativeState, ...args]);
          };
          reader._setState = state.wrap;
        }
        state.onClose = () => detach(state);
        doc.defaultView.addEventListener("pagehide", state.onClose, { once: true });
      }
      group.append(state.button);
      track(state);
      paint(state);
    },
    async openAt(pane, attachment, point) {
      await pane.viewAttachment(attachment.id, null, false, { location: nativeLocation(point) });
      if (point?.type === "snapshot" || point?.type === "epub" && point.offset) {
        const reader = Zotero.Reader._readers.find(reader => reader.itemID === attachment.id && !reader._isTabClosed);
        if (reader) await navigate(reader, point);
      }
    },
    stop() {
      unsubscribe();
      for (const state of readers.values()) detach(state);
    },
  };
}
