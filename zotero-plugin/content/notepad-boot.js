/* Nodus for Zotero — starts Notepad (notepad.html) in the sidebar section, its own window
 * or the "Add to Notepad" picker. The editor is a separate bundle (runtime/notepad/), built
 * from the Nodus Scriptor components, loaded from this plugin version's chrome package so an
 * in-place update never mixes files of two versions. The service that owns documents, views
 * and menus lives for the whole Zotero session (notepad-service.sys.mjs).
 */
/* eslint-disable no-undef */
(function () {
  "use strict";
  // Floating UI (BlockNote's menus, toolbars and side menu) walks overflow
  // ancestors and can hand a Range or a Window to getComputedStyle while the
  // editor is inside this iframe. Gecko throws "Argument 1 is not an object"
  // and React unmounts the whole Notepad; answer with the root element instead.
  try {
    const nativeGetComputedStyle = window.getComputedStyle;
    window.getComputedStyle = function (element, pseudo) {
      let target = element;
      try {
        if (target && target.nodeType === 9) target = target.documentElement;
        else if (target && target.nodeType === 11) target = target.host || (target.ownerDocument && target.ownerDocument.documentElement);
        else if (target && target.startContainer) {
          const start = target.startContainer;
          target = start.nodeType === 1 ? start : start.parentElement;
        } else if (target && target.window === target) target = target.document && target.document.documentElement;
        if (!target || target.nodeType !== 1 || (target.ownerDocument && target.ownerDocument !== document)) target = document.documentElement;
      } catch (e) { target = document.documentElement; }
      return nativeGetComputedStyle.call(window, target, pseudo);
    };
  } catch (e) {}
  const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");
  window.Zotero = Zotero;
  let version = "";
  try { version = new URLSearchParams(location.search).get("v") || ""; } catch (e) {}
  window.NODUS_NOTEPAD_VERSION = version;
  const pkg = version ? "nodus-" + version.toLowerCase().replace(/[^0-9a-z]+/g, "-") : "";
  const fail = (error) => {
    try { Zotero.logError(error); } catch (e) {}
    const root = document.getElementById("zs-root");
    if (root) root.textContent = "Nodus for Zotero: Notepad could not load (" + (error && error.message || error) + ").";
  };
  try {
    window.NodusNotepadService = window.NodusStore.importModule("notepad-service.sys.mjs").NotepadService;
  } catch (e) { fail(e); return; }
  // The accent chosen in Settings → General, as the sidebar applies it.
  try {
    const hex = (window.NodusStore.normalizeHex && window.NodusStore.normalizeHex(window.NodusStore.getAccent())) || "#cc2936";
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const lum = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    const luminance = (v) => v.map(lum).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
    const mix = (amount) => rgb.map((c) => Math.round(c + (255 - c) * amount));
    const contrast = (v, bg) => { const [x, y] = [luminance(v), luminance(bg)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    let dark = mix(0.85);
    for (let a = 0; a <= 0.85; a += 0.05) { const c = mix(a); if (contrast(c, [28, 28, 34]) >= 4.5) { dark = c; break; } }
    const root = document.documentElement.style;
    root.setProperty("--nd-accent", hex);
    root.setProperty("--nd-accent-rgb", rgb.join(", "));
    root.setProperty("--nd-on-accent", luminance(rgb) > 0.45 ? "#111111" : "#ffffff");
    root.setProperty("--nd-accent-dark-text", "rgb(" + dark.join(",") + ")");
  } catch (e) {}
  const bases = (pkg ? ["chrome://" + pkg + "/content/runtime/notepad/"] : []).concat(["chrome://nodus/content/runtime/notepad/"]);
  const query = version ? "?v=" + encodeURIComponent(version) : "";
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = bases[0] + "main.css" + (pkg ? "" : query);
  if (bases.length > 1) link.addEventListener("error", () => { link.href = bases[1] + "main.css" + query; }, { once: true });
  document.head.appendChild(link);
  (async () => {
    let lastError = null;
    for (const base of bases) {
      try { await import(base + "main.js" + (base.includes("/nodus-") ? "" : query)); return; } catch (e) { lastError = e; }
    }
    fail(lastError);
  })();
})();
