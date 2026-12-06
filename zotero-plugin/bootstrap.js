/* Nodus for Zotero — bootstrap.
 *
 * Docks a full-height Nodus sidebar into the Zotero window (like Beaver): a
 * splitter + panel appended to #browser (outside the tab deck, so it persists
 * across the library and every reader tab). The panel is an iframe loading
 * chrome://nodus/content/sidebar.html. Toolbar buttons in the library AND the
 * reader toggle it; the PDF text-selection popup gets an "Ask Nodus" action.
 */
/* eslint-disable no-undef */

var chromeHandle;
var Nodus = { rootURI: null, readerToolbarListener: null, selectionListener: null, accentObserver: null };

const PLUGIN_ID = "nodus-zotero@nodus.app";
const BTN_ID = "nodus-tb-button";
const BTN_CLASS = "nodus-tb-button";
const READER_BTN_ID = "nodus-reader-btn";
const READ_BTN_ID = "nodus-read-btn";
const READER_GROUP_ID = "nodus-reader-group";
// Translation Center buttons: one per library view, one per PDF reader.
const TRANSLATE_BTN_CLASS = "nodus-translate-btn";
const READER_TRANSLATE_ID = "nodus-translate-btn";
// Research Canvas buttons: one per library view, one per reader.
const CANVAS_BTN_CLASS = "nodus-canvas-btn";
const READER_CANVAS_ID = "nodus-canvas-btn";
const READ_ICON =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/>' +
  '<path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/></svg>';
const SIDEBAR_ID = "nodus-sidebar";
const SPLITTER_ID = "nodus-splitter";
const SIDEBAR_LAYOUT_ID = "nodus-sidebar-layout";
const LIB_TOOLBAR_ID = "zotero-toolbar-item-tree";
const LIB_GROUP_ID = "zotero-items-toolbar";
const LIB_INSERT_AFTER = "zotero-tb-note-add";

// The Nodus mark in the accent colour: the original violet gradient or tints of any
// other accent (the sidebar's logoShades does the same for its header).
function markSvg(size) {
  const a = accentHex();
  const mix = (amount) => "#" + [0, 1, 2].map((i) => { const c = parseInt(a.substr(1 + i * 2, 2), 16); return Math.round(c + (255 - c) * amount).toString(16).padStart(2, "0"); }).join("");
  const [l1, l2, l3] = a === "#7c3aed" ? ["#ddd6fe", "#a78bfa", "#8b5cf6"] : [mix(0.78), mix(0.45), mix(0.18)];
  const px = Number(size) > 0 ? Math.round(Number(size)) : 16;
  return '<svg width="' + px + '" height="' + px + '" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">' +
    '<defs><linearGradient id="ng" x1="14" y1="10" x2="50" y2="54" gradientUnits="userSpaceOnUse">' +
    '<stop offset="0" stop-color="' + l1 + '"/><stop offset="0.45" stop-color="' + l2 + '"/><stop offset="1" stop-color="' + a + '"/>' +
    '</linearGradient></defs>' +
    '<path d="M18 48V16L46 48V16" fill="none" stroke="url(#ng)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<circle cx="18" cy="16" r="6.5" fill="' + l1 + '"/><circle cx="18" cy="48" r="6.5" fill="' + l2 + '"/>' +
    '<circle cx="46" cy="48" r="6.5" fill="' + l3 + '"/><circle cx="46" cy="16" r="6.5" fill="' + a + '"/></svg>';
}
// Zotero's toolbar buttons take their icon through list-style-image.
function markDataUri(size) { return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(markSvg(size)); }

function log(m) { try { Zotero.debug("[Nodus] " + m); } catch (e) {} }

// ---------------------------------------------------------------- lifecycle

/* exported install, uninstall, startup, shutdown, onMainWindowLoad, onMainWindowUnload, onLibraryViewLoad, onLibraryViewUnload */
function install() {}
function uninstall() {}

async function disableBackgroundUpdates() {
  try {
    const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
    const addon = await AddonManager.getAddonByID(PLUGIN_ID);
    if (addon && addon.applyBackgroundUpdates !== AddonManager.AUTOUPDATE_DISABLE) {
      // Zotero 9 and 10 reject a plugin whose manifest omits update_url. Keep the
      // mandatory feed, but opt only Nodus out of background updates so the
      // documented manual install/update flow remains truthful.
      addon.applyBackgroundUpdates = AddonManager.AUTOUPDATE_DISABLE;
    }
  } catch (e) {
    log("could not disable background updates: " + e);
  }
}

// Session modules (.sys.mjs) stay cached until Zotero quits, keyed by URL, and a module's
// relative imports resolve against its own URL. Each plugin version therefore loads its
// modules from a chrome package of its own (chrome://nodus-5-21-0-5/content/): after an
// in-place update the whole module graph is the new version's. A version query
// (?v=<version>) only renewed the module named here, while its dependencies
// (./annotation-data.sys.mjs) still came from the previous version, so Reading Notes
// failed to load until Zotero restarted. The sidebar and store.js build the same URL
// (NodusStore.importModule), so they share the instance.
function modulePackage(version) {
  return version ? "nodus-" + String(version).toLowerCase().replace(/[^0-9a-z]+/g, "-") : "";
}
function importNodusModule(name) {
  const pkg = modulePackage(Nodus.version);
  if (pkg) { try { return ChromeUtils.importESModule("chrome://" + pkg + "/content/" + name); } catch (e) { Zotero.logError(e); } }
  const base = "chrome://nodus/content/" + name;
  if (Nodus.version) { try { return ChromeUtils.importESModule(base + "?v=" + encodeURIComponent(Nodus.version)); } catch (e) {} }
  return ChromeUtils.importESModule(base);
}
// The accent colour chosen in Settings → General (Nodus violet by default).
function accentHex() {
  try { const m = /^#?([0-9a-f]{6})$/i.exec(String(Zotero.Prefs.get("nodus.accent") || "")); if (m) return "#" + m[1].toLowerCase(); } catch (e) {}
  return "#cc2936";
}
// Accent for text and icons: in a dark Zotero, lightened until it reads (4.5:1 on #1c1c22).
function accentText(win) {
  const hex = accentHex();
  let dark = false; try { dark = !!(win && win.matchMedia && win.matchMedia("(prefers-color-scheme: dark)").matches); } catch (e) {}
  if (!dark) return hex;
  const rgb = (h) => [0, 1, 2].map((i) => parseInt(h.substr(1 + i * 2, 2), 16));
  const lum = (c) => c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const bg = lum([28, 28, 34]);
  for (let amount = 0; amount <= 0.85; amount += 0.05) {
    const c = rgb(hex).map((v) => Math.round(v + (255 - v) * amount));
    if ((lum(c) + 0.05) / (bg + 0.05) >= 4.5) return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  }
  return hex;
}
function accentRgba(alpha) { const n = parseInt(accentHex().slice(1), 16); return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + alpha + ")"; }
// Text that stays readable on an arbitrary accent (the same rule the sidebar uses).
function onAccent(hex) {
  const channels = [1, 3, 5].map((i) => parseInt(String(hex).substr(i, 2), 16) / 255)
    .map((v) => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance > 0.45 ? "#111827" : "#ffffff";
}
async function startup({ version, rootURI, resourceURI }) {
  await Zotero.initializationPromise;
  if (!rootURI) rootURI = resourceURI.spec;
  Nodus.rootURI = rootURI;
  Nodus.version = version || "";

  // Expose chrome://nodus/content/ so the sidebar iframe + its assets load with
  // chrome privileges (can import Zotero, read the bridge file, fetch localhost).
  const aomStartup = Components.classes["@mozilla.org/addons/addon-manager-startup;1"]
    .getService(Components.interfaces.amIAddonManagerStartup);
  const manifestURI = Services.io.newURI(rootURI + "manifest.json");
  const packages = [["content", "nodus", rootURI + "content/"]];
  if (modulePackage(Nodus.version)) packages.push(["content", modulePackage(Nodus.version), rootURI + "content/"]);
  chromeHandle = aomStartup.registerChrome(manifestURI, packages);
  // A backup staged for import (Settings → Backup) goes in place first, before any part
  // of the plugin opens the files it replaces.
  try {
    Nodus.backup = importNodusModule("backup-service.sys.mjs").BackupService;
    Nodus.backup.pluginVersion = Nodus.version;
    await Nodus.backup.applyPending();
  } catch (e) { Zotero.logError(e); }
  Nodus.databases = importNodusModule("evidence-db.sys.mjs").EvidenceDatabases;
  Nodus.databases.start();
  // Standalone voices (Kokoro, Phonon, Pocket) run in this session-long module, so a
  // download or a narration survives the sidebar; shutdown stops the sidecar.
  try {
    Nodus.localTTS = importNodusModule("local-tts.sys.mjs").LocalTTS;
    Nodus.localTTS.start(version);
  } catch (e) { Zotero.logError(e); }

  await disableBackgroundUpdates();

  try {
    Nodus.readingManager = importNodusModule("reading-manager.sys.mjs").ReadingManager;
    await Nodus.readingManager.start({ pluginID: PLUGIN_ID });
  } catch (e) { Zotero.logError(e); }
  try {
    const { createPropertyAI } = importNodusModule("custom-properties-ai.sys.mjs");
    Nodus.customProperties = importNodusModule("custom-properties.sys.mjs").CustomProperties;
    await Nodus.customProperties.start({
      pluginID: PLUGIN_ID, ai: createPropertyAI(popupModules, () => Zotero.getMainWindow()),
    });
  } catch (e) { Zotero.logError(e); }
  // Translation Center: its queue lives for the whole session, apart from any window.
  try {
    Nodus.translation = importNodusModule("translation-service.sys.mjs").TranslationService;
    await Nodus.translation.start({ version, pluginID: PLUGIN_ID, modules: popupModules });
    Nodus.translationOff = Nodus.translation.onChange((ev) => {
      if (ev.kind === "jobs" || ev.kind === "settings") refreshTranslateButtons();
    });
  } catch (e) { Zotero.logError(e); Nodus.translation = null; }
  // Research Canvas: local canvases, its window and the "Add to Research Canvas" menus.
  try {
    Nodus.canvas = importNodusModule("canvas-store.sys.mjs").CanvasService;
    await Nodus.canvas.start({ version, pluginID: PLUGIN_ID });
  } catch (e) { Zotero.logError(e); Nodus.canvas = null; }
  // Notepad: notes and documents, the views that edit them, its window and the
  // "Add to Notepad" menus. The sidebar section and the window are its views.
  try {
    Nodus.notepad = importNodusModule("notepad-service.sys.mjs").NotepadService;
    await Nodus.notepad.start({ version, pluginID: PLUGIN_ID });
    Nodus.notepad.setSidebarOpener(() => openNotepadInSidebar(Zotero.getMainWindow()));
  } catch (e) { Zotero.logError(e); Nodus.notepad = null; }

  // Smart Citations: off until the user turns it on; the reader button is there either way.
  try {
    Nodus.citations = importNodusModule("citations-service.sys.mjs").CitationService;
    await Nodus.citations.start({ version });
    Nodus.citationsReader = importNodusModule("citations-reader.sys.mjs").createCitationsReader({
      theme: () => readerTheme(Zotero.getMainWindow()),
      openSettings: () => openSettingsCard(Zotero.getMainWindow(), "citations"),
    });
  } catch (e) { Zotero.logError(e); Nodus.citations = null; Nodus.citationsReader = null; }
  registerReaderToolbarButton();
  registerSelectionPopup();
  try {
    Nodus.annotationCenter = importNodusModule("annotation-center.sys.mjs").AnnotationCenter;
    await Nodus.annotationCenter.start({ pluginID: PLUGIN_ID });
  } catch (e) { Zotero.logError(e); }
  try {
    Nodus.annotationShared = importNodusModule("annotation-shared.sys.mjs").AnnotationShared;
  } catch (e) { Zotero.logError(e); }
  eachMainWindow(loadMainWindow);
  try {
    Nodus.accentObserver = Zotero.Prefs.registerObserver("nodus.accent", refreshLibraryButtonIcons);
    Nodus.langObserver = Zotero.Prefs.registerObserver("nodus.lang", refreshToolButtons);
    Nodus.readerToolbarObserver = Zotero.Prefs.registerObserver("nodus.readerToolbar", relayoutReaderGroups);
    refreshLibraryButtonIcons();
  } catch (e) { log("accent observer: " + e); }
  log("startup complete v" + version);
}

// Zotero 11 builds the library (its toolbar and item tree) inside <library-view>
// elements, one per library tab, which finish loading after onMainWindowLoad and are
// reached through libraryView.getElement(). Zotero 9 and 10 have one library in the
// window document, ready when the window loads.
function libraryViewsOf(window) {
  const views = window && window.ZoteroPane && window.ZoteroPane.libraryViews;
  return Array.isArray(views) ? views : null;
}
// The window-level library features. Each attach is idempotent.
function attachLibraryFeatures(window) {
  Nodus.readingManager?.attachWindow(window);
  Nodus.customProperties?.attachWindow(window);
  Nodus.annotationCenter?.attachWindow(window);
}
function loadMainWindow(window) {
  injectSidebar(window);
  const views = libraryViewsOf(window);
  if (!views) {
    addLibraryButton(window, null);
    attachLibraryFeatures(window);
    return;
  }
  // Started while Zotero 11 is open (install, update): the views already loaded never
  // call onLibraryViewLoad for this plugin, so they are attached here.
  for (const libraryView of views) if (libraryView && libraryView.loaded) loadLibraryView(window, libraryView);
}
function loadLibraryView(window, libraryView) {
  addLibraryButton(window, libraryView);
  attachLibraryFeatures(window);
}
function onMainWindowLoad({ window }) {
  try { loadMainWindow(window); } catch (e) { Zotero.logError(e); }
}
// Zotero 11: a library view (the first one, or a new library tab) finished loading.
function onLibraryViewLoad({ window, libraryView }) {
  try { if (window && window.document.getElementById(SIDEBAR_ID)) loadLibraryView(window, libraryView); } catch (e) { Zotero.logError(e); }
}
function onLibraryViewUnload() {
  // The view's toolbar, and the Nodus button in it, leave with the view.
}
function onMainWindowUnload({ window }) {
  Nodus.annotationCenter?.detachWindow(window);
  Nodus.customProperties?.detachWindow(window);
  Nodus.readingManager?.detachWindow(window);
  try { removeLibraryButton(window); removeSidebar(window); } catch (e) {}
}

// bootstrap reason codes (Firefox AddonManager): disable = 4, uninstall = 6.
const ADDON_DISABLE = 4, ADDON_UNINSTALL = 6;
async function shutdown(data, reason) {
  // Notepad's views save what they hold, then its window closes.
  try { await Nodus.notepad?.shutdown(); } catch (e) { Zotero.logError(e); }
  Nodus.notepad = null;

  // Smart Citations leaves every open reader as it found it.
  try { Nodus.citationsReader?.stop(); } catch (e) { Zotero.logError(e); }
  Nodus.citationsReader = null;
  try { await Nodus.citations?.shutdown(); } catch (e) { Zotero.logError(e); }
  Nodus.citations = null;
  // The canvas window saves pending changes before it closes.
  try { await Nodus.canvas?.shutdown(); } catch (e) { Zotero.logError(e); }
  Nodus.canvas = null;
  try { Nodus.translationOff?.(); } catch (e) {}
  Nodus.translationOff = null;
  // Running translations stop here and resume first in the next session.
  try { await Nodus.translation?.shutdown(); } catch (e) { Zotero.logError(e); }
  Nodus.translation = null;
  try { Nodus.annotationCenter?.shutdown(); } catch (e) { Zotero.logError(e); }
  Nodus.annotationCenter = null;
  Nodus.annotationShared = null;
  // Main windows may already be gone. The module still owns their connections,
  // and Zotero awaits this promise before finishing application shutdown.
  try { await Nodus.customProperties?.shutdown(); } catch (e) { Zotero.logError(e); }
  Nodus.customProperties = null;
  try { await Nodus.readingManager?.shutdown(); } catch (e) { Zotero.logError(e); }
  Nodus.readingManager = null;
  if (Nodus.databases) await Nodus.databases.shutdown();
  if (Nodus.localTTS) { try { await Nodus.localTTS.shutdown(); } catch (e) {} Nodus.localTTS = null; }
  try { eachMainWindow((w) => { removeLibraryButton(w); removeSidebar(w); }); } catch (e) {}
  if (Nodus.accentObserver) {
    try { Zotero.Prefs.unregisterObserver(Nodus.accentObserver); } catch (e) {}
    Nodus.accentObserver = null;
  }
  if (Nodus.langObserver) {
    try { Zotero.Prefs.unregisterObserver(Nodus.langObserver); } catch (e) {}
    Nodus.langObserver = null;
  }
  if (Nodus.readerToolbarObserver) {
    try { Zotero.Prefs.unregisterObserver(Nodus.readerToolbarObserver); } catch (e) {}
    Nodus.readerToolbarObserver = null;
  }
  if (Nodus.readerToolbarListener) {
    try { Zotero.Reader.unregisterEventListener("renderToolbar", Nodus.readerToolbarListener); } catch (e) {}
    Nodus.readerToolbarListener = null;
  }
  // Disabled or removed: take the button out of open readers. On an update the
  // new version's startup replaces it instead (it cannot re-add one).
  if (reason === ADDON_DISABLE || reason === ADDON_UNINSTALL) {
    try { eachReaderButton((old, doc) => { const group = doc.getElementById(READER_GROUP_ID); if (group) removeWithSection(group); else { removeWithSection(doc.getElementById(READ_BTN_ID)); removeWithSection(old); } }); } catch (e) {}
  }
  if (Nodus.selectionListener) {
    try { Zotero.Reader.unregisterEventListener("renderTextSelectionPopup", Nodus.selectionListener); } catch (e) {}
    Nodus.selectionListener = null;
  }
  try {
    if (_popupMods && _popupMods.NS && _popupMods.NS.closeEvidenceDb) await _popupMods.NS.closeEvidenceDb();
  } catch (e) {}
  _popupMods = null;
  if (chromeHandle) { try { chromeHandle.destruct(); } catch (e) {} chromeHandle = null; }
  Nodus.rootURI = null;
}

function eachMainWindow(fn) {
  const wins = Zotero.getMainWindows ? Zotero.getMainWindows() : [Zotero.getMainWindow()];
  for (const w of wins) if (w && w.document) fn(w);
}

// ---------------------------------------------------------------- sidebar

function injectSidebar(window) {
  const doc = window.document;
  if (doc.getElementById(SIDEBAR_ID)) {
    // An in-place XPI update keeps the existing frame, and with it the previous
    // version's reader scripts. Point it at the installed version once, so the
    // speakers, menus and services are the new ones without a full restart.
    try {
      const frame = doc.getElementById("nodus-sidebar-frame");
      const version = Nodus.version || "";
      const wanted = "chrome://" + (modulePackage(version) || "nodus") + "/content/sidebar.html";
      const src = frame && String(frame.getAttribute("src") || "");
      if (frame && src && src.split("?")[0] !== wanted) {
        frame.setAttribute("src", wanted + (version ? "?v=" + encodeURIComponent(version) : ""));
      }
    } catch (error) { log(error); }
    return;
  }
  const browser = doc.getElementById("browser");
  if (!browser) { log("#browser not found"); return; }

  // No `collapse` attribute: the splitter is a plain resizer. Collapsing is done
  // by our own toggle (toolbar/reader buttons + the panel's ✕), so there is no
  // separate XUL "collapsed" state that the toggle could get out of sync with.
  const splitter = doc.createXULElement("splitter");
  splitter.id = SPLITTER_ID;
  splitter.setAttribute("hidden", "true");
  // 3px like the message-box handle. At rest it takes the panel's own colour
  // (white in light mode, the dark background in dark mode) with a hairline;
  // it turns violet only under the pointer.
  splitter.style.cssText = "border:0;min-width:3px;width:3px;max-width:3px;cursor:col-resize;";
  const darkQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  let hovering = false;
  const paintSplitter = () => {
    const dark = !!(darkQuery && darkQuery.matches);
    splitter.style.background = hovering ? accentRgba(0.65) : (dark ? "#1c1c22" : "#ffffff");
    splitter.style.boxShadow = hovering ? "none" : (dark ? "inset 1px 0 0 rgba(255,255,255,0.10)" : "inset 1px 0 0 rgba(0,0,0,0.10)");
  };
  paintSplitter();
  if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener("change", paintSplitter);

  splitter.addEventListener("mouseenter", () => { hovering = true; paintSplitter(); });
  splitter.addEventListener("mouseleave", () => { hovering = false; paintSplitter(); });

  const sidebar = doc.createXULElement("vbox");
  sidebar.id = SIDEBAR_ID;
  sidebar.setAttribute("hidden", "true");
  sidebar.setAttribute("zotero-persist", "width");
  sidebar.style.cssText = "width:400px;min-width:320px;max-width:760px;";

  // A XUL <browser> with no type attribute loads the chrome:// page in-process
  // with chrome privileges (needed for ChromeUtils/Zotero/localhost fetch). A
  // type="content" browser would refuse the chrome:// URL.
  const iframe = doc.createXULElement("browser");
  iframe.setAttribute("id", "nodus-sidebar-frame");
  iframe.setAttribute("flex", "1");
  iframe.setAttribute("disableglobalhistory", "true");
  // Give the sidebar the manager that loaded this profile's queues in startup().
  iframe.nodusReadingManager = Nodus.readingManager;
  // The sidebar and its relative style loader come from this version's chrome package.
  const sidebarPackage = modulePackage(Nodus.version) || "nodus";
  iframe.setAttribute("src", "chrome://" + sidebarPackage + "/content/sidebar.html" + (Nodus.version ? "?v=" + encodeURIComponent(Nodus.version) : ""));
  sidebar.appendChild(iframe);

  browser.appendChild(splitter);
  browser.appendChild(sidebar);
  // Zotero measures its library layout against the window width. Let the
  // items table shrink into the space left by the attached Nodus panel.
  const layout = doc.createElementNS("http://www.w3.org/1999/xhtml", "style");
  layout.id = SIDEBAR_LAYOUT_ID;
  layout.textContent = `
    #browser:has(> #nodus-sidebar:not([hidden="true"])) > #appcontent {
      min-width: 0; overflow: clip;
    }
    #browser:has(> #nodus-sidebar:not([hidden="true"])) :is(#zotero-items-pane-container, #zotero-items-pane) {
      min-width: 0;
    }
  `;
  doc.documentElement.append(layout);
  log("sidebar injected");
}

function removeSidebar(window) {
  const doc = window.document;
  const s = doc.getElementById(SIDEBAR_ID);
  const sp = doc.getElementById(SPLITTER_ID);
  if (s) s.remove();
  if (sp) sp.remove();
  doc.getElementById(SIDEBAR_LAYOUT_ID)?.remove();
}

function toggleSidebar(window, forceOpen) {
  const doc = window.document;
  const sidebar = doc.getElementById(SIDEBAR_ID);
  const splitter = doc.getElementById(SPLITTER_ID);
  if (!sidebar) { injectSidebar(window); return toggleSidebar(window, true); }
  // Robust "is it closed?": hidden, XUL-collapsed, or resized to ~0 width.
  let width = 0;
  try { width = sidebar.getBoundingClientRect().width; } catch (e) {}
  const isClosed = sidebar.hidden || sidebar.getAttribute("collapsed") === "true" || width < 5;
  const willShow = forceOpen === true ? true : forceOpen === false ? false : isClosed;
  sidebar.hidden = !willShow;
  if (splitter) splitter.hidden = !willShow;
  if (willShow) {
    sidebar.removeAttribute("collapsed");
    const w = parseInt(sidebar.style.width || "0", 10);
    if (!w || w < 120) sidebar.style.width = "400px";
  }
  return willShow;
}

function sidebarFrameWindow(window) {
  const f = window.document.getElementById("nodus-sidebar-frame");
  return f && f.contentWindow ? f.contentWindow : null;
}

function sendSelectionToSidebar(window, message) {
  // The panel is a chrome <browser>. If it has never been shown its page is not
  // loaded yet, so a postMessage would be lost; wait for the same API the listen
  // button uses and hand over the selection directly. bootstrap.js and the page
  // run in the same process, so window.NodusSidebar is reachable.
  const deliver = () => {
    const api = sidebarApi(window);
    if (!api || typeof api.receiveSelection !== "function") return false;
    try { api.receiveSelection(message); } catch (e) { try { Zotero.logError(e); } catch (x) {} }
    return true;
  };
  if (deliver()) return;
  let tries = 0;
  const timer = window.setInterval(() => {
    if (deliver()) { window.clearInterval(timer); return; }
    if (++tries < 100) return;
    window.clearInterval(timer);
    log("selection: the sidebar page did not load");
  }, 100);
}

// ---------------------------------------------------------- library toolbar

function addLibraryButton(window, libraryView) {
  const doc = window.document;
  const find = (id) => (libraryView && typeof libraryView.getElement === "function" ? libraryView.getElement(id) : doc.getElementById(id));
  // Inside #zotero-items-toolbar, not the surrounding toolbar: the native
  // sizing/hover rules target `#zotero-items-toolbar toolbarbutton` (28×28,
  // 4px gaps). Outside it the button fell back to a 24px-wide, 40px-tall box.
  const group = find(LIB_GROUP_ID) || find(LIB_TOOLBAR_ID);
  if (!group) { log("library toolbar not found"); return; }
  if (group.querySelector("." + BTN_CLASS + ", #" + BTN_ID)) return;
  const btn = doc.createXULElement("toolbarbutton");
  // One button per library view (Zotero 11 library tabs). The first keeps the id the
  // other toolbar buttons are placed against; every one carries the class.
  if (!doc.getElementById(BTN_ID)) btn.id = BTN_ID;
  btn.setAttribute("tooltiptext", "Nodus");
  btn.setAttribute("aria-label", "Nodus");
  btn.setAttribute("tabindex", "-1");
  btn.classList.add("zotero-tb-button", BTN_CLASS);
  // Same 40×28 footprint, 4px gap and hover square as the new-item buttons
  // beside it (Zotero's icon-only width is 28; the extra room is padding, so the
  // mark stays centred). Height and margins stay native.
  btn.style.width = "40px";
  btn.style.paddingInline = "10px";
  btn.style.listStyleImage = 'url("' + markDataUri(20) + '")';
  btn.addEventListener("command", () => toggleSidebar(window));
  // Last of the new-item group (new item, lookup, attachment, note), before the
  // flexible spacer and the search box.
  const after = find(LIB_INSERT_AFTER);
  if (after && after.parentNode === group) group.insertBefore(btn, after.nextSibling);
  else group.appendChild(btn);
  if (Nodus.translation) {
    const tbtn = doc.createXULElement("toolbarbutton");
    tbtn.classList.add("zotero-tb-button", TRANSLATE_BTN_CLASS);
    tbtn.setAttribute("tabindex", "-1");
    tbtn.style.width = "40px";
    tbtn.style.paddingInline = "10px";
    tbtn.addEventListener("command", () => {
      let ids = [];
      try { ids = window.ZoteroPane.getSelectedItems().map((item) => item.id); } catch (e) {}
      Nodus.translation?.openCenter({ itemIDs: ids, tab: ids.length ? "translate" : "" });
    });
    group.insertBefore(tbtn, btn.nextSibling);
    paintTranslateButton(tbtn, window);
  }
  if (Nodus.canvas) {
    const cbtn = doc.createXULElement("toolbarbutton");
    cbtn.classList.add("zotero-tb-button", CANVAS_BTN_CLASS);
    cbtn.setAttribute("tabindex", "-1");
    cbtn.style.width = "40px";
    cbtn.style.paddingInline = "10px";
    cbtn.addEventListener("command", () => Nodus.canvas?.openWindow({}));
    const last = group.querySelector("." + TRANSLATE_BTN_CLASS) || btn;
    group.insertBefore(cbtn, last.nextSibling);
    paintCanvasButton(cbtn, window);
  }
}
function libraryButtons(window) {
  return [...window.document.querySelectorAll("." + BTN_CLASS + ", #" + BTN_ID)];
}

// The mark follows Settings → General while Zotero is open.
function refreshLibraryButtonIcons() {
  const icon = 'url("' + markDataUri(20) + '")';
  eachMainWindow((w) => {
    for (const b of libraryButtons(w)) b.style.listStyleImage = icon;
  });
  refreshToolButtons();
}
function refreshToolButtons() { refreshTranslateButtons(); refreshCanvasButtons(); relayoutReaderGroups(); try { Nodus.citationsReader?.repaint(); } catch (e) {} }

function removeLibraryButton(window) {
  for (const b of libraryButtons(window)) b.remove();
  for (const b of window.document.querySelectorAll("." + TRANSLATE_BTN_CLASS)) b.remove();
  for (const b of window.document.querySelectorAll("." + CANVAS_BTN_CLASS)) b.remove();
}

// ---------------------------------------------------- Research Canvas buttons

// The Lucide "workflow" glyph: two cards and the line between them.
function canvasIconSvg(color, size) {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect width="8" height="8" x="3" y="3" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/><rect width="8" height="8" x="13" y="13" rx="2"/></svg>';
}
function canvasTip() { try { return Nodus.canvas.strings()("btn.tip"); } catch (e) { return "Research Canvas"; } }
function paintCanvasButton(btn, win) {
  if (!btn || !Nodus.canvas) return;
  const tip = canvasTip();
  btn.setAttribute("tooltiptext", tip);
  btn.setAttribute("aria-label", tip);
  btn.style.listStyleImage = 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(canvasIconSvg(accentText(win), 20)) + '")';
}
function paintReaderCanvasButton(btn, doc) {
  if (!btn || !Nodus.canvas) return;
  const tip = canvasTip();
  btn.title = tip;
  btn.setAttribute("aria-label", tip);
  btn.style.color = accentText(doc.defaultView);
  btn.innerHTML = canvasIconSvg("currentColor", 18);
}
function makeReaderCanvasButton(doc, reader) {
  const btn = doc.createElement("button");
  btn.id = READER_CANVAS_ID;
  btn.className = "toolbar-button";
  btn.tabIndex = -1;
  btn.style.display = "inline-flex";
  btn.style.alignItems = "center";
  btn.style.justifyContent = "center";
  btn.addEventListener("click", () => Nodus.canvas?.openWindow({ focus: reader && reader.itemID ? { kind: "document", attachmentID: reader.itemID } : null }));
  paintReaderCanvasButton(btn, doc);
  return btn;
}
function refreshCanvasButtons() {
  if (!Nodus.canvas) return;
  try {
    eachMainWindow((w) => { for (const b of w.document.querySelectorAll("." + CANVAS_BTN_CLASS)) paintCanvasButton(b, w); });
  } catch (e) {}
  for (const reader of (Zotero.Reader && Zotero.Reader._readers) || []) {
    try {
      const doc = reader && reader._iframeWindow && reader._iframeWindow.document;
      const btn = doc && doc.getElementById(READER_CANVAS_ID);
      if (btn) paintReaderCanvasButton(btn, doc);
    } catch (e) {}
  }
}

// ------------------------------------------------- Translation Center buttons

// The Lucide "languages" glyph, with the number of queued translations in a pill.
function translateIconSvg(color, count) {
  const glyph = '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>';
  if (!count) {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + glyph + "</svg>";
  }
  const label = count > 9 ? "9+" : String(count);
  const accent = accentHex();
  return '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24">' +
    '<g fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 2) scale(0.88)">' + glyph + "</g>" +
    '<rect x="' + (label.length > 1 ? 10 : 13) + '" y="0" width="' + (label.length > 1 ? 14 : 11) + '" height="11" rx="5.5" fill="' + accent + '"/>' +
    '<text x="' + (label.length > 1 ? 17 : 18.5) + '" y="8.6" text-anchor="middle" font-family="system-ui, sans-serif" font-size="8.5" font-weight="700" fill="' + onAccent(accent) + '">' + label + "</text></svg>";
}
function translateTip() {
  try {
    const t = Nodus.translation.strings();
    const n = Nodus.translation.activeCount();
    return n ? t("btn.tipActive", { n }) : t("btn.tip");
  } catch (e) { return "Translation Center"; }
}
function paintTranslateButton(btn, win) {
  if (!btn || !Nodus.translation) return;
  const n = Nodus.translation.activeCount();
  const tip = translateTip();
  btn.setAttribute("tooltiptext", tip);
  btn.setAttribute("aria-label", tip);
  btn.style.listStyleImage = 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(translateIconSvg(accentText(win), n)) + '")';
}
// The reader's button: Zotero's toolbar-button box, with the count as a small grey pill
// beside the glyph while translations wait or run.
function paintReaderTranslateButton(btn, doc) {
  if (!btn || !Nodus.translation) return;
  const n = Nodus.translation.activeCount();
  const tip = translateTip();
  btn.title = tip;
  btn.setAttribute("aria-label", tip);
  btn.style.color = accentText(doc.defaultView);
  btn.style.width = n ? "auto" : "";
  btn.style.paddingInline = n ? "4px 5px" : "";
  btn.style.gap = n ? "3px" : "";
  btn.innerHTML = translateIconSvg("currentColor", 0).replace('width="20" height="20"', 'width="18" height="18"') +
    (n ? '<span style="font:600 10.5px/16px system-ui,sans-serif;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:rgba(128,128,128,.22);color:inherit;text-align:center">' + (n > 99 ? "99+" : n) + "</span>" : "");
}
function makeReaderTranslateButton(doc, reader) {
  const btn = doc.createElement("button");
  btn.id = READER_TRANSLATE_ID;
  btn.className = "toolbar-button";
  btn.tabIndex = -1;
  btn.style.display = "inline-flex";
  btn.style.alignItems = "center";
  btn.style.justifyContent = "center";
  btn.addEventListener("click", () => {
    Nodus.translation?.openCenter({ itemIDs: reader && reader.itemID ? [reader.itemID] : [], tab: "translate" });
  });
  paintReaderTranslateButton(btn, doc);
  return btn;
}
function refreshTranslateButtons() {
  if (!Nodus.translation) return;
  try {
    eachMainWindow((w) => { for (const b of w.document.querySelectorAll("." + TRANSLATE_BTN_CLASS)) paintTranslateButton(b, w); });
  } catch (e) {}
  for (const reader of (Zotero.Reader && Zotero.Reader._readers) || []) {
    try {
      const doc = reader && reader._iframeWindow && reader._iframeWindow.document;
      const btn = doc && doc.getElementById(READER_TRANSLATE_ID);
      if (btn) paintReaderTranslateButton(btn, doc);
    } catch (e) {}
  }
}

// ----------------------------------------------------------- reader toolbar

function makeReaderButton(doc) {
  const btn = doc.createElement("button");
  btn.id = READER_BTN_ID;
  btn.title = "Nodus";
  btn.setAttribute("aria-label", "Nodus");
  // Zotero's own class: same 28×28 box, hover square and focus ring as the
  // reader's native buttons (reader.css .toolbar-button).
  btn.className = "toolbar-button";
  // No inline background/padding: an inline background would beat :hover.
  btn.tabIndex = -1;
  btn.innerHTML = markSvg();
  btn.addEventListener("click", () => toggleSidebar(Zotero.getMainWindow(), true));
  return btn;
}

// "Read aloud with Nodus": the sidebar (always injected, maybe hidden) owns the
// voice link and the player, so the button only asks it to start or stop.
function makeReadButton(doc) {
  let es = false;
  try { es = Zotero.Prefs.get("nodus.lang") === "es"; } catch (e) {}
  const label = es ? "Modo escucha de Nodus" : "Nodus listen mode";
  const btn = doc.createElement("button");
  btn.id = READ_BTN_ID;
  btn.title = label;
  btn.setAttribute("aria-label", label);
  btn.className = "toolbar-button";
  btn.tabIndex = -1;
  btn.innerHTML = READ_ICON;
  // Same accent as the Nodus mark beside it; the hover square stays Zotero's.
  btn.style.color = accentText(doc.defaultView);
  btn.addEventListener("click", () => {
    try { openListenBalloon(Zotero.getMainWindow()); } catch (e) { Zotero.logError(e); }
  });
  return btn;
}

// The sidebar page's API once it has loaded (it may be hidden; that is fine).
/** Open the panel on the Notepad section (a document coming back from the window). */
function openNotepadInSidebar(win) {
  if (!win) return;
  toggleSidebar(win, true);
  let tries = 0;
  const timer = win.setInterval(() => {
    const api = sidebarApi(win);
    if (api && typeof api.showNotepad === "function") {
      win.clearInterval(timer);
      try { api.showNotepad(); } catch (e) { Zotero.logError(e); }
    } else if (++tries > 100) win.clearInterval(timer);
  }, 100);
}
function sidebarApi(win) {
  try {
    const fw = sidebarFrameWindow(win);
    const w = fw && (fw.wrappedJSObject || fw);
    return w && w.document && w.document.readyState === "complete" && w.NodusSidebar ? w.NodusSidebar : null;
  } catch (e) { return null; }
}
// Open the listen balloon in the active reader. The sidebar owns the voice link
// and the player, so its page must be loaded. A XUL <browser> under a hidden box
// never loads its page, so a sidebar that was not opened in this session is shown
// once; the balloon opens in the reader as soon as the page is ready.
function openListenBalloon(win) {
  if (!win.document.getElementById(SIDEBAR_ID)) injectSidebar(win);
  let api = sidebarApi(win);
  if (api) { api.toggleReaderPanel(); return; }
  toggleSidebar(win, true);
  let tries = 0;
  const timer = win.setInterval(() => {
    api = sidebarApi(win);
    if (!api && ++tries < 100) return;
    win.clearInterval(timer);
    if (api) api.toggleReaderPanel();
    else log("listen: the sidebar page did not load");
  }, 100);
}

// Reader tabs that were already open keep the button an earlier version made
// (renderToolbar only fires when a reader is created). Swap it for a fresh one
// so it gets the current style and a click handler from this scope.
function eachReaderButton(fn) {
  for (const reader of (Zotero.Reader && Zotero.Reader._readers) || []) {
    try {
      const doc = reader && reader._iframeWindow && reader._iframeWindow.document;
      const old = doc && doc.getElementById(READER_BTN_ID);
      if (old) fn(old, doc, reader);
    } catch (e) {}
  }
}
// Keep the reader tools in one row. Zotero wraps every append() in its own block
// section, so appending them separately (or inserting one next to the other)
// can stack them vertically.
function makeReaderGroup(doc, reader) {
  const group = doc.createElement("div");
  group.id = READER_GROUP_ID;
  group.style.cssText = "display:flex;flex-direction:row;align-items:center;gap:3px;";
  group.append(makeReaderButton(doc), makeReadButton(doc));
  Nodus.readingManager?.attachReader(reader, doc, group, () => readerTheme(doc.defaultView));
  if (Nodus.translation && [reader?.type, reader?._type].some((type) => type === "pdf" || type === "epub")) group.append(makeReaderTranslateButton(doc, reader));
  if (Nodus.canvas) group.append(makeReaderCanvasButton(doc, reader));
  try { Nodus.citationsReader?.attach(reader, doc, group); } catch (e) { Zotero.logError(e); }
  layoutReaderGroup(doc, group, reader);
  return group;
}
// ------------------------------------------ reader toolbar: order, hidden, More
// Settings → General → Reader buttons chooses the order of the tools beside the Nodus
// mark and which ones wait under "⋯". The mark itself is always first and always shown.
const READER_TOOLS = { listen: READ_BTN_ID, bookmarks: "nodus-bookmarks-btn", translate: READER_TRANSLATE_ID, canvas: READER_CANVAS_ID, citations: "nodus-citations-btn" };
const READER_MORE_ID = "nodus-reader-more";
const READER_MORE_MENU_ID = "nodus-reader-more-menu";
const READER_OVERFLOW_ID = "nodus-reader-overflow";
function readerToolbarLayout() {
  let v = {};
  try { v = JSON.parse(Zotero.Prefs.get("nodus.readerToolbar") || "{}") || {}; } catch (e) {}
  const ids = Object.keys(READER_TOOLS);
  const order = (Array.isArray(v.order) ? v.order : []).filter((id, i, a) => ids.includes(id) && a.indexOf(id) === i);
  for (const id of ids) if (!order.includes(id)) order.push(id);
  const hidden = (Array.isArray(v.hidden) ? v.hidden : []).filter((id) => ids.includes(id));
  return { order, hidden };
}
const READER_MORE_CSS = `
#${READER_MORE_MENU_ID} { --bg: #fff; --fg: #1f2430; --border: rgba(0,0,0,.12); --hover: rgba(0,0,0,.06);
  position: fixed; z-index: 10001; min-width: 190px; max-width: calc(100vw - 16px); box-sizing: border-box; padding: 4px;
  border: 1px solid var(--border); border-radius: 9px; background: var(--bg); color: var(--fg);
  box-shadow: 0 8px 24px rgba(0,0,0,.2); font: 13px/1.3 -apple-system, "Segoe UI", system-ui, sans-serif;
  display: flex; flex-direction: column; gap: 1px; }
@media (prefers-color-scheme: dark) { #${READER_MORE_MENU_ID} { --bg: #1c1c22; --fg: #e7e6ee; --border: rgba(255,255,255,.14); --hover: rgba(255,255,255,.08); } }
#${READER_MORE_MENU_ID} button { display: flex; align-items: center; gap: 9px; width: 100%; padding: 6px 9px; border: 0; border-radius: 6px;
  background: transparent; color: inherit; font: inherit; text-align: start; cursor: pointer; white-space: nowrap; }
#${READER_MORE_MENU_ID} button:hover, #${READER_MORE_MENU_ID} button:focus-visible { background: var(--hover); outline: none; }
#${READER_MORE_MENU_ID} .nodus-more-ico { flex: 0 0 18px; display: inline-flex; align-items: center; justify-content: center; }
#${READER_MORE_MENU_ID} .nodus-more-ico svg { width: 16px; height: 16px; }
`;
function readerMoreLabel() {
  let es = false;
  try { es = Zotero.Prefs.get("nodus.lang") === "es"; } catch (e) {}
  return es ? "Más herramientas de Nodus" : "More Nodus tools";
}
function closeReaderMoreMenu(doc, focus) {
  const menu = doc && doc.getElementById(READER_MORE_MENU_ID);
  if (!menu) return;
  try { menu._unlisten && menu._unlisten(); } catch (e) {}
  menu.remove();
  const more = doc.getElementById(READER_MORE_ID);
  if (more) { more.setAttribute("aria-expanded", "false"); if (focus) { try { more.focus(); } catch (e) {} } }
}
// The hidden tools, as menu rows: their own icon and name. Choosing one clicks the
// real button (kept in a hidden box in the group), so it behaves as it does in the bar;
// its balloon anchors under "⋯" while the button itself is out of sight.
function openReaderMoreMenu(doc, reader) {
  const more = doc.getElementById(READER_MORE_ID);
  const overflow = doc.getElementById(READER_OVERFLOW_ID);
  if (!more || !overflow) return;
  if (doc.getElementById(READER_MORE_MENU_ID)) { closeReaderMoreMenu(doc, true); return; }
  const tools = Array.from(overflow.children).filter((btn) => !btn.hidden);
  if (!tools.length) return;
  if (!doc.getElementById(READER_MORE_MENU_ID + "-style")) {
    const style = doc.createElement("style");
    style.id = READER_MORE_MENU_ID + "-style";
    style.textContent = READER_MORE_CSS;
    (doc.head || doc.documentElement).appendChild(style);
  }
  const menu = doc.createElement("div");
  menu.id = READER_MORE_MENU_ID;
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", readerMoreLabel());
  const accent = accentText(doc.defaultView);
  for (const tool of tools) {
    const row = doc.createElement("button");
    row.type = "button";
    row.setAttribute("role", "menuitem");
    const icon = doc.createElement("span");
    icon.className = "nodus-more-ico";
    icon.style.color = accent;
    const svg = tool.querySelector("svg");
    if (svg) icon.appendChild(svg.cloneNode(true));
    const name = doc.createElement("span");
    name.textContent = tool.getAttribute("aria-label") || tool.title || tool.id;
    row.append(icon, name);
    row.addEventListener("click", () => { closeReaderMoreMenu(doc, false); tool.click(); });
    menu.appendChild(row);
  }
  doc.body.appendChild(menu);
  const r = more.getBoundingClientRect();
  const win = doc.defaultView;
  menu.style.top = Math.round(r.bottom + 6) + "px";
  menu.style.left = Math.round(Math.max(8, Math.min(r.right - menu.offsetWidth, win.innerWidth - menu.offsetWidth - 8))) + "px";
  more.setAttribute("aria-expanded", "true");
  const items = () => Array.from(menu.querySelectorAll("button"));
  menu.addEventListener("keydown", (event) => {
    const list = items(); const at = list.indexOf(doc.activeElement);
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeReaderMoreMenu(doc, true); }
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      list[(at + (event.key === "ArrowDown" ? 1 : -1) + list.length) % list.length].focus();
    } else if (event.key === "Tab") closeReaderMoreMenu(doc, false);
  });
  const docs = new Set([doc]);
  try { if (reader && reader._window) docs.add(reader._window.document); } catch (e) {}
  for (const view of [reader && reader._internalReader && reader._internalReader._primaryView, reader && reader._internalReader && reader._internalReader._secondaryView]) {
    try { const inner = view && view._iframeWindow && view._iframeWindow.document; if (inner) docs.add(inner); } catch (e) {}
  }
  const outside = (event) => {
    const t = event.target;
    if (t && t.ownerDocument === doc && (menu.contains(t) || more.contains(t))) return;
    closeReaderMoreMenu(doc, false);
  };
  for (const d of docs) { try { d.addEventListener("mousedown", outside, true); } catch (e) {} }
  menu._unlisten = () => { for (const d of docs) { try { d.removeEventListener("mousedown", outside, true); } catch (e) {} } };
  try { items()[0].focus(); } catch (e) {}
}
function makeReaderMoreButton(doc, reader) {
  const btn = doc.createElement("button");
  btn.id = READER_MORE_ID;
  btn.className = "toolbar-button";
  btn.type = "button";
  btn.tabIndex = -1;
  btn.setAttribute("aria-haspopup", "menu");
  btn.setAttribute("aria-expanded", "false");
  btn.style.alignItems = "center";
  btn.style.justifyContent = "center";
  btn.style.color = accentText(doc.defaultView);
  btn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>';
  btn.addEventListener("click", () => openReaderMoreMenu(doc, reader));
  return btn;
}
// Put the group in the chosen order; hidden tools go to a box that is never shown, and
// "⋯" appears only when that box holds something.
function layoutReaderGroup(doc, group, reader) {
  if (!doc || !group) return;
  const { order, hidden } = readerToolbarLayout();
  // The group may not be in the document yet (a toolbar being built): look inside it.
  const inGroup = (id) => group.querySelector("#" + id);
  let overflow = inGroup(READER_OVERFLOW_ID);
  if (!overflow) {
    overflow = doc.createElement("div");
    overflow.id = READER_OVERFLOW_ID;
    overflow.style.display = "none";
  }
  let more = inGroup(READER_MORE_ID);
  if (!more) more = makeReaderMoreButton(doc, reader);
  more.title = readerMoreLabel();
  more.setAttribute("aria-label", more.title);
  const mark = inGroup(READER_BTN_ID);
  if (mark) group.prepend(mark);
  for (const id of order) {
    const btn = inGroup(READER_TOOLS[id]);
    if (!btn) continue;
    (hidden.includes(id) ? overflow : group).appendChild(btn);
  }
  group.append(more, overflow);
  more.style.display = overflow.children.length ? "inline-flex" : "none";
  closeReaderMoreMenu(doc, false);
}
function relayoutReaderGroups() {
  for (const reader of (Zotero.Reader && Zotero.Reader._readers) || []) {
    try {
      const doc = reader && reader._iframeWindow && reader._iframeWindow.document;
      const group = doc && doc.getElementById(READER_GROUP_ID);
      if (group) layoutReaderGroup(doc, group, reader);
    } catch (e) {}
  }
}
// Accent, accent for text and the colour that reads on the accent, for reader balloons.
function readerTheme(win) {
  const accent = accentHex();
  const luminance = [1, 3, 5].map(i => parseInt(accent.slice(i, i + 2), 16) / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
    .reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
  return { accent, text: accentText(win), on: luminance > .18 ? "#111" : "#fff" };
}
// Show the sidebar's Settings on one card (data-set), loading the page first if needed.
function openSettingsCard(win, card) {
  if (!win) return;
  if (!win.document.getElementById(SIDEBAR_ID)) injectSidebar(win);
  toggleSidebar(win, true);
  win.focus();
  let tries = 0;
  const go = () => {
    const api = sidebarApi(win);
    if (api && typeof api.openSettings === "function") { try { api.openSettings(card); } catch (e) { Zotero.logError(e); } return; }
    if (++tries < 100) win.setTimeout(go, 100);
  };
  go();
}
// Drop a button left by an earlier version, and its section if that empties it.
function removeWithSection(node) {
  if (!node) return;
  const section = node.parentElement;
  node.remove();
  if (section && section.classList.contains("section") && !section.children.length) section.remove();
}
function refreshOpenReaderButtons() {
  eachReaderButton((old, doc, reader) => {
    const group = doc.getElementById(READER_GROUP_ID);
    const fresh = makeReaderGroup(doc, reader);
    if (group) { group.replaceWith(fresh); return; }
    const oldRead = doc.getElementById(READ_BTN_ID);
    old.replaceWith(fresh);
    removeWithSection(oldRead);
  });
}

function registerReaderToolbarButton() {
  Nodus.readerToolbarListener = (event) => {
    try {
      const doc = event.doc;
      if (!doc || doc.getElementById(READER_BTN_ID)) return;
      event.append(makeReaderGroup(doc, event.reader));
    } catch (e) { Zotero.logError(e); }
  };
  Zotero.Reader.registerEventListener("renderToolbar", Nodus.readerToolbarListener, PLUGIN_ID);
  refreshOpenReaderButtons();
}

// -------------------------------------------------- reader selection → chat

// Reader text-selection popup i18n + the small inline icons it uses.
const POPUP_I18N = {
  en: {
    cite: "Cite", explain: "Explain", translate: "Translate", comment: "Comment",
    searchLang: "Search language…", pickModel: "Pick a model in Nodus first.", noResp: "(no response)",
    addComment: "Add comment", commentPlaceholder: "Write your comment…", saveComment: "Highlight & comment",
    cancel: "Cancel", highlight: "Highlight", underline: "Underline", color: "Color",
    bold: "Bold", italic: "Italic", subscript: "Subscript", superscript: "Superscript", removeFormat: "Remove formatting",
    underlineComment: "Underline & comment",
    colorNames: { "#ffd400": "Yellow", "#ff6666": "Red", "#5fb236": "Green", "#2ea8e5": "Blue", "#a28ae5": "Purple", "#e56eee": "Magenta", "#f19837": "Orange", "#aaaaaa": "Gray" },
    commentFailed: "Could not create the annotation.", commentNoDraft: "This selection cannot be annotated from here.",
    addNotepad: "Add to Notepad", addDictionary: "Add to the pronunciation dictionary",
  },
  es: {
    cite: "Citar", explain: "Explicar", translate: "Traducir", comment: "Comentar",
    searchLang: "Buscar idioma…", pickModel: "Elige un modelo en Nodus primero.", noResp: "(sin respuesta)",
    addComment: "Añadir comentario", commentPlaceholder: "Escribe tu comentario…", saveComment: "Resaltar y comentar",
    cancel: "Cancelar", highlight: "Resaltar", underline: "Subrayar", color: "Color",
    bold: "Negrita", italic: "Cursiva", subscript: "Subíndice", superscript: "Superíndice", removeFormat: "Quitar formato",
    underlineComment: "Subrayar y comentar",
    colorNames: { "#ffd400": "Amarillo", "#ff6666": "Rojo", "#5fb236": "Verde", "#2ea8e5": "Azul", "#a28ae5": "Morado", "#e56eee": "Magenta", "#f19837": "Naranja", "#aaaaaa": "Gris" },
    commentFailed: "No se pudo crear la anotación.", commentNoDraft: "Esta selección no se puede anotar desde aquí.",
    addNotepad: "Añadir al Cuaderno", addDictionary: "Añadir al diccionario de pronunciación",
  },
};
const POPUP_ICO = {
  quote: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h3a1 1 0 0 1 1 1v1a2 2 0 0 1-2 2h-1a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1h1a4 4 0 0 0 4-4V5a2 2 0 0 0-2-2z"/><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h3a1 1 0 0 1 1 1v1a2 2 0 0 1-2 2H6a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1h1a4 4 0 0 0 4-4V5a2 2 0 0 0-2-2z"/></svg>',
  book: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/></svg>',
  lang: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/></svg>',
  comment: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6"/><path d="M9 10h6"/></svg>',
  dictionary: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/><path d="m8 13 4-7 4 7"/><path d="M9.1 11h5.7"/></svg>',
  pencil: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.38 3.62a2.12 2.12 0 1 1 3 3L7.37 18.64a2 2 0 0 1-.86.5l-2.87.84.84-2.87a2 2 0 0 1 .5-.86z"/></svg>',
};
const POPUP_LANGS = ["English", "Spanish", "French", "German", "Italian", "Portuguese", "Dutch", "Catalan", "Galician", "Basque", "Russian", "Ukrainian", "Polish", "Czech", "Greek", "Turkish", "Arabic", "Hebrew", "Persian", "Hindi", "Bengali", "Urdu", "Chinese (Simplified)", "Chinese (Traditional)", "Japanese", "Korean", "Vietnamese", "Thai", "Indonesian", "Malay", "Filipino", "Swedish", "Norwegian", "Danish", "Finnish", "Icelandic", "Romanian", "Hungarian", "Bulgarian", "Croatian", "Serbian", "Slovak", "Slovenian", "Latin", "Swahili"];

var _popupMods = null;
function popupModules() {
  if (_popupMods) return _popupMods;
  const mw = Zotero.getMainWindow();
  const scope = { window: {}, ChromeUtils: ChromeUtils, Components: Components, Services: Services, fetch: mw.fetch.bind(mw), TextDecoder: mw.TextDecoder, AbortController: mw.AbortController, NODUS_VERSION: Nodus.version || "" };
  // ignoreCache: the startup cache would otherwise hand back the previous version's
  // copy after an in-place update.
  Services.scriptloader.loadSubScriptWithOptions("chrome://nodus/content/providers.js", { target: scope, ignoreCache: true });
  Services.scriptloader.loadSubScriptWithOptions("chrome://nodus/content/store.js", { target: scope, ignoreCache: true });
  _popupMods = { NP: scope.window.NodusProviders, NS: scope.window.NodusStore };
  return _popupMods;
}

async function translateInPopup(text, langName, resultEl, L) {
  try {
    const { NS, NP } = popupModules();
    const mode = NS.getMode();
    const model = NS.getModel(mode);
    if (!model) { resultEl.textContent = L.pickModel; return; }
    const system = "Translate the text the user provides into " + langName + ". Output ONLY the translation — no explanations, no notes, no quotation marks. Preserve meaning and tone.";
    resultEl.textContent = "";
    let acc = "";
    const onDelta = (d) => { acc += d; resultEl.textContent = acc; resultEl.scrollTop = resultEl.scrollHeight; };
    if (mode === "standalone") {
      const key = await NS.getKey(model.provider);
      const localBase = NS.getLocalBase(model.provider);
      await NP.chatStream(model, { system, key, localBase, messages: [{ role: "user", content: text }] }, onDelta, undefined);
    } else {
      await translateViaServer(model, langName, text, onDelta);
    }
    if (!acc) resultEl.textContent = L.noResp;
  } catch (e) { resultEl.textContent = "⚠ " + (e && e.message ? e.message : e); }
}

// Connected mode: stream a translation from the Nodus local server.
async function translateViaServer(model, langName, text, onDelta) {
  const mw = Zotero.getMainWindow();
  const dir = Services.dirsvc.get("Home", Components.interfaces.nsIFile);
  const f = dir.clone(); f.append(".nodus"); f.append("zotero-bridge.json");
  const cfg = JSON.parse(await Zotero.File.getContentsAsync(f.path));
  const res = await mw.fetch("http://127.0.0.1:" + cfg.port + "/api/z/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.token },
    body: JSON.stringify({ model, text, language: langName }),
  });
  if (!res.ok || !res.body) throw new Error("HTTP " + res.status);
  const reader = res.body.getReader(); const dec = new mw.TextDecoder(); let buf = "";
  for (;;) {
    const r = await reader.read(); if (r.done) break;
    buf += dec.decode(r.value, { stream: true }); let idx;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim(); buf = buf.slice(idx + 1); if (!line) continue;
      let o; try { o = JSON.parse(line); } catch (e) { continue; }
      if (o.type === "delta") onDelta(o.text);
    }
  }
}

function buildTranslateUI(doc, area, text, L) {
  area.style.display = "flex"; area.textContent = "";
  const input = doc.createElement("input");
  input.placeholder = L.searchLang;
  input.style.cssText = "width:100%;box-sizing:border-box;padding:5px 7px;border:1px solid " + accentRgba(.3) + ";border-radius:6px;font-size:11px;outline:none;";
  const list = doc.createElement("div");
  list.setAttribute("role", "listbox");
  list.style.cssText = "width:100%;box-sizing:border-box;max-height:132px;overflow-y:auto;border:1px solid rgba(0,0,0,.12);border-radius:6px;";
  const result = doc.createElement("div");
  result.style.cssText = "display:none;box-sizing:border-box;width:100%;font-size:12px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;max-height:190px;overflow-y:auto;padding:6px 8px;border-radius:6px;background:" + accentRgba(.07) + ";color:#1f2430;";
  const render = (filter) => {
    list.textContent = "";
    const q = (filter || "").toLowerCase();
    for (const name of POPUP_LANGS) {
      if (q && name.toLowerCase().indexOf(q) < 0) continue;
      const it = doc.createElement("button");
      it.type = "button"; it.setAttribute("role", "option");
      it.textContent = name;
      it.style.cssText = "box-sizing:border-box;width:100%;padding:5px 9px;cursor:pointer;font-size:11px;color:#1f2430;background:transparent;border:0;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
      it.addEventListener("mouseenter", () => { it.style.background = accentRgba(.1); });
      it.addEventListener("mouseleave", () => { it.style.background = ""; });
      it.addEventListener("click", () => {
        input.style.display = "none"; list.style.display = "none";
        result.style.display = "block"; result.textContent = "…";
        translateInPopup(text, name, result, L);
      });
      list.appendChild(it);
    }
  };
  input.addEventListener("input", () => render(input.value));
  render("");
  area.appendChild(input); area.appendChild(list); area.appendChild(result);
  try { input.focus(); } catch (e) {}
}

// One native annotation from the selection popup. The manager is the same one Zotero's
// own colour buttons use, so the annotation is saved, synchronized and rendered exactly
// like any annotation made in Zotero; the plugin stores nothing itself.
async function addReaderAnnotation(reader, annotation) {
  const ir = reader && reader._internalReader;
  const manager = ir && ir._annotationManager;
  if (!manager) throw new Error("This document cannot take annotations from here.");
  const Cu = Components.utils;
  const target = Cu.getGlobalForObject(manager);
  const created = await manager.addAnnotation(Cu.cloneInto(JSON.parse(JSON.stringify(annotation)), target));
  if (!created) throw new Error("This document is read-only.");
  // The selection popup is React state in the reader view. Clearing the view's popup
  // leaves the annotation in place and avoids a second, empty editor on screen.
  try {
    const primary = ir._primaryView;
    const view = primary && (primary._pdfView || primary);
    if (view && typeof view._onSetSelectionPopup === "function") view._onSetSelectionPopup(null);
  } catch (e) { /* older reader */ }
  return created;
}

const COMMENT_COLORS = ["#ffd400", "#ff6666", "#5fb236", "#2ea8e5", "#a28ae5", "#e56eee", "#f19837", "#aaaaaa"];

// The fourth Nodus action: the selected excerpt, a colour/type choice and a rich
// comment, in the popup itself. Confirming makes ONE native annotation with both the
// excerpt and the comment; Zotero's own editor then owns it.
function buildCommentUI(doc, wrap, reader, draft, text, L, onClose) {
  const panel = doc.createElement("div");
  panel.style.cssText = "display:flex;flex-direction:column;gap:6px;padding:7px 0 0;border-top:1px solid " + accentRgba(.2) + ";margin-top:1px;max-height:min(430px, 60vh);overflow-y:auto;";
  const shared = Nodus.annotationShared;
  const color = draft.color && /^#[0-9a-f]{6}$/i.test(draft.color) ? draft.color : COMMENT_COLORS[0];
  let chosenColor = color;
  let chosenType = draft.type === "underline" ? "underline" : "highlight";

  const head = doc.createElement("div");
  head.style.cssText = "display:flex;align-items:center;gap:5px;font-size:11px;font-weight:700;color:" + accentText(Zotero.getMainWindow()) + ";";
  const headText = doc.createElement("span");
  headText.textContent = L.addComment;
  head.appendChild(headText);
  const close = doc.createElement("button");
  close.type = "button";
  close.textContent = "×";
  close.title = L.cancel;
  close.setAttribute("aria-label", L.cancel);
  close.style.cssText = "margin-inline-start:auto;width:20px;height:20px;padding:0;border:0;border-radius:5px;background:transparent;color:inherit;font:inherit;font-size:15px;line-height:1;cursor:pointer;";
  close.addEventListener("click", () => { panel.remove(); onClose?.(); });
  head.appendChild(close);

  const quote = doc.createElement("blockquote");
  quote.textContent = String(text || "");
  quote.style.cssText = "margin:0;padding:5px 7px;max-height:58px;overflow:auto;border-inline-start:2px solid " + accentRgba(.55) + ";border-radius:0 5px 5px 0;background:" + accentRgba(.07) + ";font-size:11px;font-style:italic;line-height:1.4;white-space:pre-wrap;overflow-wrap:anywhere;";

  const colorRow = doc.createElement("div");
  colorRow.style.cssText = "display:flex;align-items:center;gap:5px;";
  const colorLabel = doc.createElement("span");
  colorLabel.textContent = L.color;
  colorLabel.style.cssText = "font-size:10px;font-weight:600;opacity:.7;";
  colorRow.appendChild(colorLabel);
  const colorButtons = [];
  const chooseColor = (value) => {
    chosenColor = value;
    for (const [button, itsColor] of colorButtons) button.style.boxShadow = itsColor === value ? "0 0 0 2px " + accentRgba(.85) : "none";
  };
  for (const value of COMMENT_COLORS) {
    const button = doc.createElement("button");
    button.type = "button";
    const colorName = (L.colorNames && L.colorNames[value]) || value;
    button.dataset.color = value;
    button.title = colorName;
    button.setAttribute("aria-label", colorName);
    button.style.cssText = "width:16px;height:16px;padding:0;border:0;border-radius:50%;background:" + value + ";cursor:pointer;box-shadow:none;";
    button.addEventListener("click", () => chooseColor(value));
    colorButtons.push([button, value]);
    colorRow.appendChild(button);
  }

  const typeRow = doc.createElement("div");
  typeRow.style.cssText = "display:flex;gap:4px;";
  const typeButtons = [];
  let saveButton = null;
  const chooseType = (value) => {
    chosenType = value;
    for (const [button, itsType] of typeButtons) {
      const active = itsType === value;
      button.style.borderColor = active ? accentRgba(.8) : "rgba(128,128,128,.32)";
      button.style.color = active ? accentHex() : "inherit";
      button.style.background = active ? accentRgba(.09) : "transparent";
    }
    if (saveButton) saveButton.textContent = value === "underline" ? L.underlineComment : L.saveComment;
  };
  for (const [value, label] of [["highlight", L.highlight], ["underline", L.underline]]) {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.style.cssText = "flex:1 1 0;min-width:0;padding:3px 5px;border:1px solid rgba(128,128,128,.32);border-radius:5px;background:transparent;color:inherit;font:inherit;font-size:10.5px;cursor:pointer;";
    button.addEventListener("click", () => chooseType(value));
    typeButtons.push([button, value]);
    typeRow.appendChild(button);
  }

  const editor = shared ? shared.createRichEditor(doc, {
    value: "", placeholder: L.commentPlaceholder, ariaLabel: L.addComment,
    labels: { bold: L.bold, italic: L.italic, subscript: L.subscript, superscript: L.superscript, removeFormat: L.removeFormat },
  }) : null;

  const error = doc.createElement("p");
  error.style.cssText = "margin:0;font-size:10.5px;line-height:1.35;color:#b91c1c;";
  error.hidden = true;

  const actions = doc.createElement("div");
  actions.style.cssText = "display:flex;align-items:center;justify-content:flex-end;gap:5px;";
  const cancel = doc.createElement("button");
  cancel.type = "button";
  cancel.textContent = L.cancel;
  cancel.style.cssText = "padding:3px 7px;border:1px solid rgba(128,128,128,.32);border-radius:5px;background:transparent;color:inherit;font:inherit;font-size:10.5px;cursor:pointer;";
  cancel.addEventListener("click", () => { panel.remove(); onClose?.(); });
  const save = doc.createElement("button");
  save.type = "button";
  save.dataset.action = "save-comment";
  save.textContent = L.saveComment;
  save.style.cssText = "padding:4px 9px;border:1px solid " + accentHex() + ";border-radius:5px;background:" + accentHex() + ";color:" + onAccent(accentHex()) + ";font:inherit;font-size:10.5px;font-weight:650;cursor:pointer;";
  saveButton = save;
  save.textContent = chosenType === "underline" ? L.underlineComment : L.saveComment;
  save.disabled = true;
  save.style.opacity = ".55";
  const update = () => {
    const empty = !editor || editor.isEmpty();
    save.disabled = empty;
    save.style.opacity = empty ? ".55" : "1";
  };
  if (editor) { editor.input.addEventListener("input", update); update(); }
  save.addEventListener("click", async () => {
    if (!editor || !draft) { error.hidden = false; error.textContent = L.commentNoDraft; return; }
    const comment = editor.getValue();
    if (!comment.trim()) { update(); return; }
    save.disabled = true;
    error.hidden = true;
    try {
      await addReaderAnnotation(reader, { ...draft, type: chosenType, color: chosenColor, comment, tags: [] });
      panel.remove();
      onClose?.();
    } catch (e) {
      try { Zotero.logError(e); } catch (x) {}
      error.hidden = false;
      error.textContent = L.commentFailed;
      save.disabled = false;
      save.style.opacity = "1";
    }
  });
  actions.append(cancel, save);
  panel.append(head, quote, colorRow, typeRow);
  if (editor) panel.append(editor.element);
  panel.append(error, actions);
  chooseColor(chosenColor);
  chooseType(chosenType);
  wrap.appendChild(panel);
  try { (editor ? editor.focus : close.focus)(); } catch (e) {}
  return panel;
}

function registerSelectionPopup() {
  Nodus.selectionListener = (event) => {
    try {
      const doc = event.doc;
      const params = event.params || {};
      const text = (params.annotation && params.annotation.text) || params.text || "";
      let draft = null;
      try { draft = params.annotation ? JSON.parse(JSON.stringify(params.annotation)) : null; } catch (e) {}
      let lang = "en";
      try { lang = Zotero.Prefs.get("nodus.lang") === "es" ? "es" : "en"; } catch (e) {}
      const L = POPUP_I18N[lang];

      const wrap = doc.createElement("div");
      wrap.style.cssText = "display:flex;flex-direction:column;gap:6px;padding:5px 4px;width:238px;max-width:100%;min-width:0;box-sizing:border-box;overflow:hidden;";
      const head = doc.createElement("div");
      head.style.cssText = "display:flex;align-items:center;gap:5px;font-size:11px;font-weight:700;color:" + accentText(Zotero.getMainWindow()) + ";";
      head.innerHTML = markSvg() + "<span>Nodus</span>";
      wrap.appendChild(head);

      const row = doc.createElement("div");
      // Zotero owns the popup and may make it narrower than our preferred
      // width. A grid of equal columns keeps every action the same size, also
      // on the second row (a wrapping flex row stretched the last button), and
      // lets them shrink inside that width instead of escaping it.
      row.style.cssText = "display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;width:100%;max-width:100%;min-width:0;box-sizing:border-box;overflow:hidden;";
      const mkBtn = (label, iconSvg) => {
        const b = doc.createElement("button");
        b.type = "button";
        b.title = label;
        b.setAttribute("aria-label", label);
        b.style.cssText = "width:100%;min-width:0;max-width:100%;height:32px;box-sizing:border-box;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;padding:5px;border:1px solid " + accentRgba(.35) + ";border-radius:6px;background:#fff;color:" + accentHex() + ";cursor:pointer;";
        b.innerHTML = iconSvg;
        return b;
      };
      const citeBtn = mkBtn(L.cite, POPUP_ICO.quote);
      const explainBtn = mkBtn(L.explain, POPUP_ICO.book);
      const translateBtn = mkBtn(L.translate, POPUP_ICO.lang);
      const commentBtn = mkBtn(L.comment, POPUP_ICO.comment);
      const notepadBtn = mkBtn(L.addNotepad, POPUP_ICO.pencil);
      const dictionaryBtn = mkBtn(L.addDictionary, POPUP_ICO.dictionary);
      row.appendChild(citeBtn); row.appendChild(explainBtn); row.appendChild(translateBtn); row.appendChild(commentBtn); row.appendChild(notepadBtn); row.appendChild(dictionaryBtn);
      wrap.appendChild(row);

      const trArea = doc.createElement("div");
      trArea.style.cssText = "display:none;flex-direction:column;gap:4px;";
      wrap.appendChild(trArea);

      citeBtn.addEventListener("click", () => {
        const win = Zotero.getMainWindow(); toggleSidebar(win, true);
        sendSelectionToSidebar(win, { type: "nodus-selection", text: String(text || ""), draft: draft });
      });
      explainBtn.addEventListener("click", () => {
        const win = Zotero.getMainWindow(); toggleSidebar(win, true);
        sendSelectionToSidebar(win, { type: "nodus-selection", text: String(text || ""), draft: draft, action: "explain" });
      });
      translateBtn.addEventListener("click", () => { buildTranslateUI(doc, trArea, String(text || ""), L); });
      notepadBtn.addEventListener("click", () => {
        const reader = event.reader;
        const payload = {
          kind: "selection", attachmentID: reader && reader.itemID ? reader.itemID : null, text: String(text || ""),
          position: draft ? draft.position : null, pageLabel: draft ? draft.pageLabel : "", color: draft ? draft.color : "",
        };
        Promise.resolve(Nodus.notepad && Nodus.notepad.add([payload], { parent: Zotero.getMainWindow() })).catch((e) => Zotero.logError(e));
      });
      // The pronunciation dictionary lives in the sidebar: it opens there, with the
      // selection as the word and the open document as the default scope.
      dictionaryBtn.addEventListener("click", () => {
        const reader = event.reader;
        const win = Zotero.getMainWindow(); toggleSidebar(win, true);
        sendSelectionToSidebar(win, { type: "nodus-selection", text: String(text || ""), action: "dictionary", attachmentID: reader && reader.itemID ? reader.itemID : null });
      });
      let commentPanel = null;
      commentBtn.addEventListener("click", () => {
        const open = !!commentPanel && commentPanel.isConnected;
        if (commentPanel) { commentPanel.remove(); commentPanel = null; }
        commentBtn.style.borderColor = accentRgba(.35);
        commentBtn.setAttribute("aria-pressed", "false");
        if (open) return;
        if (!draft) { commentBtn.title = L.commentNoDraft; return; }
        commentPanel = buildCommentUI(doc, wrap, event.reader, draft, String(text || ""), L, () => {
          commentPanel = null;
          commentBtn.style.borderColor = accentRgba(.35);
          commentBtn.setAttribute("aria-pressed", "false");
        });
        commentBtn.style.borderColor = accentRgba(.85);
        commentBtn.setAttribute("aria-pressed", "true");
      });

      event.append(wrap);
    } catch (e) { Zotero.logError(e); }
  };
  Zotero.Reader.registerEventListener("renderTextSelectionPopup", Nodus.selectionListener, PLUGIN_ID);
}

