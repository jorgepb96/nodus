/* eslint-disable no-undef */
import { colorValue, referenceFor } from "./annotation-data.sys.mjs";
import { annotationStrings } from "./annotation-strings.sys.mjs";
import { MARKER, mountAnnotationCenter } from "./annotation-center-ui.sys.mjs";

const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");
const MEANINGS_PREF = "nodus.annotationColorMeanings";
const BUTTON_ID = "nodus-annotation-center";
const windows = new Map();
const menus = [];
let style, reportStyle, languageObserver;

const language = () => Zotero.Prefs.get("nodus.lang") === "es" ? "es" : "en";
const strings = () => annotationStrings(language());

function readMeanings() {
  try {
    const raw = JSON.parse(Zotero.Prefs.get(MEANINGS_PREF) || "{}");
    return Object.fromEntries(Object.entries(raw).filter(([key, value]) => colorValue(key) === key && key && typeof value === "string"));
  } catch {
    return {};
  }
}

function scopesFor(pane, mode, context) {
  const tr = strings();
  const items = mode === "item" ? context.items : pane.getSelectedItems();
  const references = [...new Map((items || []).map(referenceFor).filter(Boolean).map(item => [item.id, item])).values()];
  const rows = context?.collectionTreeRows ?? pane.itemsView?.collectionTreeRows;
  const collections = rows
    ? rows.filter(row => row.isCollection?.() && !row.ref.deleted).map(row => row.ref)
    : (pane.getSelectedCollections?.() || [pane.getSelectedCollection?.()]).filter(Boolean);
  const scopes = [];
  if (references.length) {
    const name = references.length === 1 ? references[0].getDisplayTitle() || tr("untitled")
      : tr("selectionCount", { n: references.length });
    scopes.push({ kind: "selection", ids: references.map(item => item.id), name, label: tr("selection") + " · " + name });
  }
  if (collections.length) {
    const name = collections.map(collection => collection.name).join(" · ");
    scopes.push({ kind: "collection", ids: collections.map(collection => collection.id), name,
      label: tr(collections.length === 1 ? "collection" : "collections") + " · " + name });
  }
  const ids = [...new Set([...(rows || []).filter(row => !row.isFeedsOrFeed?.()).map(row => row.ref?.libraryID),
    ...(pane.getSelectedLibraryIDs?.() || [pane.getSelectedLibraryID?.()])])]
    .filter(id => id && Zotero.Libraries.get(id)?.libraryType !== "feed");
  if (!ids.length) ids.push(Zotero.Libraries.userLibraryID);
  const name = ids.length === 1 && ids[0] === Zotero.Libraries.userLibraryID
    ? tr("library") : ids.map(id => Zotero.Libraries.get(id)?.name).filter(Boolean).join(" · ") || tr("library");
  scopes.push({ kind: "library", ids, name, label: name === tr("library") ? name : tr("library") + " · " + name });
  const primary = mode === "collection" ? scopes.findIndex(scope => scope.kind === "collection") : 0;
  return { scopes, initial: primary >= 0 ? primary : scopes.length - 1 };
}

function open(win, mode, context) {
  try {
    const state = windows.get(win);
    if (!state || state.center && !state.center.closed) return;
    state.center = mountAnnotationCenter(win, { Zotero, ...scopesFor(win.ZoteroPane, mode, context),
      language: language(), tr: strings(), style, reportStyle, readMeanings,
      writeMeanings: value => Zotero.Prefs.set(MEANINGS_PREF, JSON.stringify(value)),
      // Same chrome package as this module, so the same CanvasService instance.
      addToCanvas: payloads => ChromeUtils.importESModule(new URL("./canvas-store.sys.mjs", import.meta.url).href)
        .CanvasService.addToCanvas(payloads, { parent: win }),
      addToNotepad: payloads => ChromeUtils.importESModule(new URL("./notepad-service.sys.mjs", import.meta.url).href)
        .NotepadService.add(payloads, { parent: win }) });
  } catch (error) {
    Zotero.logError(error);
    Services.prompt.alert(win, strings()("title"), strings()("loadError"));
  }
}

function relabel(button) {
  const label = strings()("menu");
  button?.setAttribute("tooltiptext", label);
  button?.setAttribute("aria-label", label);
}

export const AnnotationCenter = {
  async start({ pluginID }) {
    [style, reportStyle] = await Promise.all(["annotation-center.css", "annotation-report.css"]
      .map(file => Zotero.File.getContentsFromURLAsync("chrome://nodus/content/" + file)));
    languageObserver = Zotero.Prefs.registerObserver("nodus.lang", () => {
      for (const { button } of windows.values()) relabel(button);
    });
    for (const [mode, target] of [
      ["tools", "main/menubar/tools"],
      ["collection", "main/library/collection"],
      ["item", "main/library/item"],
    ]) {
      const key = Zotero.MenuManager.registerMenu({ menuID: "annotation-center-" + mode, pluginID, target, menus: [{
        menuType: "menuitem",
        onShowing(_event, ctx) {
          ctx.menuElem.setAttribute("label", strings()("menu"));
          if (mode === "item") ctx.setVisible(ctx.items.some(item => !!referenceFor(item)));
          if (mode === "collection") {
            const rows = ctx.collectionTreeRows ?? [ctx.collectionTreeRow];
            ctx.setVisible(rows.some(row => row?.isCollection?.() || row?.isLibrary?.(true) && !row?.isFeedsOrFeed?.()));
          }
        },
        onCommand(_event, ctx) { open(ctx.menuElem.ownerDocument.defaultView, mode, ctx); },
      }] });
      if (key) menus.push(key);
    }
  },
  attachWindow(win) {
    if (!style || windows.has(win)) return;
    const doc = win.document;
    const group = doc.getElementById("zotero-items-toolbar") || doc.getElementById("zotero-toolbar-item-tree");
    let button;
    if (group) {
      button = doc.createXULElement("toolbarbutton");
      button.id = BUTTON_ID;
      button.classList.add("zotero-tb-button");
      button.style.width = "36px";
      button.style.paddingInline = "8px";
      button.style.listStyleImage = 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(MARKER) + '")';
      relabel(button);
      button.addEventListener("command", () => open(win, "tools"));
      const previous = doc.getElementById("nodus-tb-button");
      if (previous?.parentNode === group) previous.after(button);
      else group.append(button);
    }
    windows.set(win, { button });
  },
  detachWindow(win) {
    const state = windows.get(win);
    state?.center?.close();
    state?.button?.remove();
    windows.delete(win);
  },
  shutdown() {
    for (const win of windows.keys()) this.detachWindow(win);
    if (languageObserver) Zotero.Prefs.unregisterObserver(languageObserver);
    languageObserver = null;
    for (const id of menus.splice(0)) Zotero.MenuManager.unregisterMenu(id);
    style = reportStyle = null;
  },
};
