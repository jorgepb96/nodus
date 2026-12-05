// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Smart Citations in Zotero's PDF and EPUB reader: toolbar, markers and reference popovers.
//
// The layer never takes the pointer (pointer-events: none), so selecting, annotating and
// following links work as before. Hover and click are read from ordinary, passive
// listeners: nothing is prevented or stopped. Where the reader shows its own citation or
// link popup, Smart Citations adds one line to it instead of opening a second popup.

/* eslint-disable no-undef */
import { CitationService as S } from "./citations-service.sys.mjs";
import { percentRect } from "./citations-doc.sys.mjs";
import { analyzeEpub, epubRange, epubView } from "./citations-epub.sys.mjs";

const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");
const { setTimeout, clearTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");

const BUTTON_ID = "nodus-citations-btn";
const SETTINGS_ID = "nodus-citations-settings";
const POPOVER_ID = "nodus-citations-pop";
const LAYER = "nodus-sc-layer";
const HOVER_DELAY = 320, HIDE_DELAY = 260;

const ICONS = {
  citations: '<path d="M3 5.5C3 4.7 3.7 4 4.5 4H10a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H3z"/><path d="M21 9V5.5c0-.8-.7-1.5-1.5-1.5H14a2 2 0 0 0-2 2v12"/><path d="M15.5 15.5 17 14a1.8 1.8 0 0 1 2.5 2.5L18 18"/><path d="M19.5 18.5 18 20a1.8 1.8 0 0 1-2.5-2.5L17 16"/>',
  book: '<path d="M12 7c-3-3-6-3-9-2v14c3-1 6-1 9 2 3-3 6-3 9-2V5c-3-1-6-1-9 2v14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
};
const trace = (message) => { try { Zotero.debug("[Smart Citations] " + message); } catch (e) {} };
const svg = (name, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

// Styles for the drawing layer, inside the PDF view's own document.
const LAYER_CSS = `
.${LAYER}{position:absolute;inset:0;pointer-events:none;z-index:6}
.${LAYER} .nsc-r{position:absolute;box-sizing:border-box;border-radius:1px;border:0 solid var(--c)}
.${LAYER}[data-style=underline] .nsc-r{border-bottom-width:1.5px}
.${LAYER}[data-style=underline][data-rot="90"] .nsc-r{border-bottom-width:0;border-left-width:1.5px}
.${LAYER}[data-style=underline][data-rot="180"] .nsc-r{border-bottom-width:0;border-top-width:1.5px}
.${LAYER}[data-style=underline][data-rot="270"] .nsc-r{border-bottom-width:0;border-right-width:1.5px}
.${LAYER}[data-style=underline] .nsc-r.nsc-gray{border-style:dotted}
.${LAYER}[data-style=highlight] .nsc-r{background:var(--bg);mix-blend-mode:var(--blend,multiply)}
.${LAYER}[data-style=underline] .nsc-r.nsc-hover,.${LAYER}[data-style=icon] .nsc-r.nsc-hover{background:var(--bg)}
.${LAYER}[data-style=highlight] .nsc-r.nsc-hover{background:var(--bg2)}
.${LAYER} .nsc-dot{position:absolute;width:12px;height:12px;margin:-6px 0 0 1px;border-radius:50%;pointer-events:auto;cursor:pointer;display:flex;align-items:center;justify-content:center;background:var(--c);box-shadow:0 0 0 1.5px var(--ring,#fff);padding:0;border:0}
.${LAYER} .nsc-dot svg{width:8px;height:8px;stroke:var(--ring,#fff);stroke-width:3}
.${LAYER} .nsc-dot:focus-visible{outline:2px solid var(--c);outline-offset:2px}`;

// Styles for the toolbar balloon and the popover, in the reader's document.
const UI_CSS = `
#${SETTINGS_ID},#${POPOVER_ID}{--nsc-bg:#fff;--nsc-fg:#28282d;--nsc-muted:#6f6f78;--nsc-line:#dedee1;--nsc-chip:#f4f4f6;position:fixed;z-index:1000;box-sizing:border-box;background:var(--nsc-bg);color:var(--nsc-fg);border:1px solid var(--nsc-line);border-radius:9px;box-shadow:0 12px 35px #25252f24,0 2px 6px #25252f12;font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;padding:12px 14px}
@media (prefers-color-scheme:dark){#${SETTINGS_ID},#${POPOVER_ID}{--nsc-bg:#2c2c31;--nsc-fg:#ededf0;--nsc-muted:#a9a9b0;--nsc-line:#46464c;--nsc-chip:#36363c;box-shadow:0 12px 35px #0006}}
#${SETTINGS_ID}{width:290px}
#${POPOVER_ID}{width:330px;max-height:min(520px,calc(100vh - 24px));overflow:auto}
#${SETTINGS_ID} *,#${POPOVER_ID} *{box-sizing:border-box}
.nsc-head{display:flex;align-items:center;gap:7px;font-size:11.5px;font-weight:600;margin-bottom:2px}
.nsc-head h3{margin:0;font-size:13.5px;font-weight:650;color:var(--nsc-fg)}
.nsc-x{margin-left:auto;border:0;background:none;color:var(--nsc-muted);padding:3px;border-radius:5px;display:flex;cursor:pointer}
.nsc-x:hover{background:var(--nsc-chip)}
.nsc-dotc{width:8px;height:8px;border-radius:50%;background:currentColor;flex:none}
.nsc-book{display:flex;gap:11px;margin:10px 0 8px}
.nsc-cover{width:38px;height:50px;border:1px solid var(--nsc-line);border-radius:4px;background:var(--nsc-chip);display:grid;place-items:center;color:var(--nsc-muted);flex:none}
.nsc-title{font-size:14px;font-weight:650;line-height:1.3;margin-bottom:3px;overflow-wrap:anywhere}
.nsc-muted{color:var(--nsc-muted);font-size:12px;overflow-wrap:anywhere}
.nsc-info{font-size:12px;border-top:1px solid var(--nsc-line);padding-top:8px;margin:6px 0 9px;display:grid;gap:2px}
.nsc-raw{font-size:11.5px;color:var(--nsc-muted);background:var(--nsc-chip);border-radius:6px;padding:6px 8px;margin:6px 0;max-height:96px;overflow:auto;overflow-wrap:anywhere}
.nsc-actions{display:flex;gap:6px;flex-wrap:wrap}
.nsc-btn{font:inherit;font-size:12px;font-weight:550;padding:6px 10px;border-radius:6px;border:1px solid var(--nsc-line);background:var(--nsc-bg);color:var(--nsc-fg);cursor:pointer}
.nsc-btn:hover{background:var(--nsc-chip)}
.nsc-btn.nsc-primary{background:var(--nsc-accent,#cc2936);border-color:var(--nsc-accent,#cc2936);color:var(--nsc-on,#fff)}
.nsc-btn:disabled{opacity:.5;cursor:default}
.nsc-actions--pair{flex-wrap:nowrap;align-items:stretch}
.nsc-actions--pair>.nsc-btn{flex:1 1 auto;min-width:0;padding-inline:8px;line-height:1.35;white-space:normal;overflow-wrap:anywhere}
.nsc-sub{border-top:1px solid var(--nsc-line);margin-top:10px;padding-top:4px;display:flex;gap:4px 8px;flex-wrap:wrap}
.nsc-link{font:inherit;border:0;background:none;color:var(--nsc-muted);font-size:11.5px;padding:4px 2px;cursor:pointer;text-decoration:none}
.nsc-link:hover{color:var(--nsc-fg);text-decoration:underline}
.nsc-row{display:flex;align-items:center;gap:8px;margin:9px 0;font-size:12px}
.nsc-row select{margin-left:auto;max-width:140px;font:inherit;font-size:12px;background:var(--nsc-bg);color:var(--nsc-fg);border:1px solid var(--nsc-line);border-radius:5px;padding:3px 4px}
.nsc-row input[type=checkbox]{accent-color:var(--nsc-accent,#cc2936);margin:0}
.nsc-legend{display:grid;gap:6px;padding:10px 0 4px;border-top:1px solid var(--nsc-line);margin-top:4px}
.nsc-legend div{display:flex;gap:7px;align-items:center;font-size:11.5px}
.nsc-status{font-size:11.5px;color:var(--nsc-muted);margin:6px 0 2px}
.nsc-foot{font-size:11px;color:var(--nsc-muted);margin-top:8px}
.nsc-list{list-style:none;margin:8px 0;padding:0;display:grid;gap:4px}
.nsc-list li{display:flex;gap:8px;align-items:flex-start;padding:6px 7px;border-radius:6px;background:var(--nsc-chip)}
.nsc-list li .nsc-dotc{margin-top:5px}
.nsc-list .nsc-grow{flex:1;min-width:0}
.nsc-list strong{display:block;font-size:12px;font-weight:600;overflow-wrap:anywhere}
.nsc-list button.nsc-open{all:unset;cursor:pointer;flex:1;min-width:0}
.nsc-search{display:flex;gap:6px;margin:8px 0}
.nsc-search input,.nsc-form input,.nsc-form select,.nsc-form textarea{flex:1;width:100%;font:inherit;font-size:12px;background:var(--nsc-bg);color:var(--nsc-fg);border:1px solid var(--nsc-line);border-radius:5px;padding:5px 7px}
.nsc-form{display:grid;gap:6px;margin:8px 0}
.nsc-form label{display:grid;gap:2px;font-size:11px;color:var(--nsc-muted)}
.nsc-form .nsc-pair{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.nsc-native{display:flex;align-items:center;gap:7px;margin-top:8px;padding-top:7px;border-top:1px solid rgba(128,128,128,.3);font:12px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
.nsc-native .nsc-grow{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nsc-native button{font:inherit;font-size:11.5px;border:1px solid rgba(128,128,128,.4);background:none;color:inherit;border-radius:5px;padding:2px 7px;cursor:pointer}
.nsc-toast{position:fixed;right:14px;bottom:14px;z-index:1001;padding:9px 13px;border-radius:7px;background:#28282d;color:#fff;font:12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;box-shadow:0 6px 20px #0004;max-width:340px}
[hidden]{display:none!important}`;

function hexA(hex, a) {
  const n = parseInt(String(hex).slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

const CHAR_KEYS = ["c", "rect", "inlineRect", "fontSize", "fontName", "italic", "bold", "rotation", "spaceAfter", "lineBreakAfter", "paragraphBreakAfter", "ignorable"];
const OVERLAY_KEYS = ["type", "position", "pageIndex", "rects", "references", "text", "destinationPosition", "source"];

export function createCitationsReader({ theme, openSettings } = {}) {
  const readers = new Map(); // doc → state
  let toastTimer = null;

  const tr = (k, v) => S.t(k, v);
  const make = (doc, tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  // ───────────────────────────────────────── reader access

  function primaryView(reader) { return reader?._internalReader?._primaryView || null; }
  function rawPV(reader) { const pv = primaryView(reader); return pv ? Cu.waiveXrays(pv) : null; }
  // DOM work goes through Xrays (standard DOM, chrome objects understood); only pdf.js's
  // own structures (PDFViewerApplication, page data) are read without them.
  function pdfWin(reader) { try { const w = rawPV(reader)?._iframeWindow; return w ? Cu.unwaiveXrays(w) : null; } catch (e) { return null; } }
  function pdfApp(reader) { try { return Cu.waiveXrays(pdfWin(reader))?.PDFViewerApplication || null; } catch (e) { return null; } }
  function scheme(reader) {
    try { const pv = rawPV(reader); if (pv && (pv._themeColorScheme === "dark" || pv._themeColorScheme === "light")) return pv._themeColorScheme; } catch (e) {}
    return "light";
  }
  function rotationOf(reader, pageIndex) {
    try {
      const view = pdfApp(reader).pdfViewer.getPageView(pageIndex);
      const r = Number(view?.viewport?.rotation);
      if (Number.isFinite(r)) return r;
      return Number(pdfApp(reader).pdfViewer.pagesRotation) || 0;
    } catch (e) { return 0; }
  }

  /** Zotero's own overlays for one page (citations, references, internal links), copied out. */
  function pageOverlays(pv, pageIndex) {
    const processed = pv._processedPageOverlays?.[pageIndex] || pv._pdfPages?.[pageIndex]?.overlays || [];
    try {
      const g = Cu.waiveXrays(Cu.getGlobalForObject(pv));
      return JSON.parse(g.JSON.stringify(processed, Cu.cloneInto(OVERLAY_KEYS, g))) || [];
    } catch (e) { trace("overlays " + pageIndex + ": " + e); return []; }
  }

  /** One page's characters and overlays, copied out of the reader (it drops them later). */
  async function snapshotPage(reader, pageIndex) {
    const pv = rawPV(reader);
    if (!pv) return null;
    let page = pv._pdfPages?.[pageIndex];
    if ((!page || !page.chars) && typeof pv._ensureBasicPageData === "function") {
      // Bounded: a page the reader cannot load must not hold the whole analysis.
      try { await Promise.race([pv._ensureBasicPageData(pageIndex), new Promise((r) => setTimeout(r, 5000))]); } catch (e) { trace("page " + pageIndex + ": " + e); }
      page = pv._pdfPages?.[pageIndex];
    }
    if (!page || !page.chars) return null;
    // Serialised by the reader's own JSON, keeping only the fields the engine reads: one
    // string crosses over instead of thousands of wrapped objects.
    const g = Cu.waiveXrays(Cu.getGlobalForObject(pv));
    const chars = JSON.parse(g.JSON.stringify(page.chars, Cu.cloneInto(CHAR_KEYS, g)));
    const overlays = pageOverlays(pv, pageIndex);
    const viewBox = page.viewBox ? Array.from(page.viewBox) : null;
    return { pageIndex, chars, viewBox, overlays };
  }

  // ───────────────────────────────────────── analysis

  async function waitReady(state) {
    const { reader } = state;
    await reader._waitForReader?.();
    const pv = primaryView(reader);
    if (!pv) throw new Error("no view");
    await pv.initializedPromise;
    for (let i = 0; i < 100; i++) {
      if (state.epub ? epubView(reader) : pdfApp(reader)?.pdfDocument) return;
      if (state.detached || !S.pref("enabled")) return;
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  const hasNative = (reader) => { try { return Object.keys(rawPV(reader)?._processedPageOverlays || {}).length > 0; } catch (e) { return false; } };

  /** Waits a few seconds for Zotero's own citation detection, which arrives after the document opens. */
  async function nativeArrives(state, job) {
    for (let i = 0; i < 30; i++) {
      if (job.cancelled) return false;
      if (hasNative(state.reader)) return true;
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  }

  async function run(state, { force = false } = {}) {
    cancel(state);
    const job = { cancelled: false };
    state.job = job;
    state.cancelled = false;
    const { reader } = state;
    const attachment = Zotero.Items.get(reader.itemID);
    if (!attachment) return;
    state.docKey = S.docKeyOf(attachment);
    try {
      setStatus(state, "waiting");
      await waitReady(state);
      if (job.cancelled) return;
      if (state.epub) {
        const book = epubView(reader);
        if (!book) throw new Error("EPUB view unavailable");
        setStatus(state, "readingEpub");
        const detect = Object.fromEntries(["body", "notes", "endnotes", "bibliography", "abbreviated"].map((key) => [key, !!S.pref(key)]));
        const snapshot = await analyzeEpub(book, {
          detect, cancelled: () => job.cancelled,
          pause: () => new Promise((resolve) => setTimeout(resolve, 0)),
        });
        if (!snapshot || job.cancelled) return;
        state.epubSnapshot = { book, blocks: snapshot.blocks };
        state.result = snapshot.result;
        setStatus(state, "matching");
        await refresh(state);
        return;
      }
      if (!force) {
        const cached = await S.cachedAnalysis(attachment);
        if (cached && !job.cancelled) { trace("cached " + state.docKey); state.result = cached; await refresh(state); return; }
      }
      const total = Number(pdfApp(reader)?.pagesCount || pdfApp(reader)?.pdfDocument?.numPages) || 0;
      trace("analysing " + state.docKey + ": " + total + " pages");
      if (!total) return;
      const current = Math.max(0, Number(pdfApp(reader)?.page || 1) - 1);
      // Pages near the reading position first, then the end of the document (where the
      // reference list usually is), then everything.
      const order = [];
      const seen = new Set();
      const push = (i) => { if (i >= 0 && i < total && !seen.has(i)) { seen.add(i); order.push(i); } };
      for (let d = 0; d <= 2; d++) { push(current + d); push(current - d); }
      const tail = Math.min(12, Math.ceil(total * 0.25));
      for (let i = total - tail; i < total; i++) push(i);
      const firstStage = order.length;
      for (let i = 0; i < total; i++) push(i);
      // Zotero's own citation detection (documents of up to 100 pages) may not be there yet:
      // the analysis does not wait for it; it is folded in afterwards if it arrives.
      const nativeAtStart = hasNative(reader);
      const pages = [];
      const viewBoxes = {};
      let done = 0;
      for (let k = 0; k < order.length; k++) {
        if (job.cancelled) return;
        let snap = null;
        try { snap = await snapshotPage(reader, order[k]); } catch (e) { trace("snapshot " + order[k] + " failed: " + e); }
        if (k < 3) trace("page " + order[k] + ": " + (snap ? snap.chars.length + " chars, " + snap.overlays.length + " overlays" : "no data"));
        if (snap) { pages.push(snap); viewBoxes[snap.pageIndex] = snap.viewBox; }
        done++;
        if (done % 8 === 0) { setStatus(state, "analyzing", { done, total }); await new Promise((r) => setTimeout(r, 0)); }
        if (k === firstStage - 1 && total > firstStage) {
          const partial = await S.analyze([...pages].sort((a, b) => a.pageIndex - b.pageIndex));
          if (job.cancelled) return;
          if (partial.analyzable) { state.result = { ...partial, viewBoxes: { ...viewBoxes }, partial: true }; await refresh(state); }
        }
      }
      setStatus(state, "matching");
      trace("snapshots done: " + pages.length);
      pages.sort((a, b) => a.pageIndex - b.pageIndex);
      const finish = async () => {
        const result = await S.analyze(pages);
        if (job.cancelled) return null;
        result.viewBoxes = viewBoxes;
        result.nativeRects = nativeRects(pages);
        state.result = result;
        trace("analysed " + state.docKey + " " + JSON.stringify(result.stats || {}));
        await refresh(state);
        return result;
      };
      let result = await finish();
      if (!result) return;
      if (!nativeAtStart && total <= 100 && await nativeArrives(state, job)) {
        const pv = rawPV(reader);
        for (const p of pages) p.overlays = pageOverlays(pv, p.pageIndex);
        trace("native data arrived");
        result = await finish();
        if (!result) return;
      }
      S.storeAnalysis(attachment, result);
    } catch (e) {
      if (!job.cancelled) { Zotero.logError(e); state.failed = true; setStatus(state, "failed"); }
    }
  }

  function nativeRects(pages) {
    const out = {};
    for (const p of pages) {
      const list = (p.overlays || []).filter((o) => (o.type === "citation" || o.type === "internal-link") && o.position?.rects?.length).map((o) => o.position.rects);
      if (list.length) out[p.pageIndex] = list.flat();
    }
    return out;
  }

  function cancel(state) {
    if (state.job) state.job.cancelled = true;
    state.cancelled = true;
  }

  async function refresh(state) {
    if (!state.result) return;
    if (!state.result.analyzable) { state.resolved = { marks: [], total: 0, linked: 0 }; setStatus(state, state.epub ? "noEpubText" : "scanned"); clearLayers(state); return; }
    const result = state.result;
    const resolved = await S.resolveDocument(result, state.docKey);
    if (state.detached || state.result !== result || !S.pref("enabled")) return;
    state.resolved = resolved;
    state.version = (state.version || 0) + 1;
    state.byPage = new Map();
    if (!state.epub) for (const m of resolved.marks) for (const pl of m.places) {
      const list = state.byPage.get(pl.pageIndex) || [];
      list.push({ mark: m, rects: pl.rects });
      state.byPage.set(pl.pageIndex, list);
    }
    trace("resolved " + state.docKey + ": " + resolved.marks.length + " marks");
    setStatus(state, state.result.partial ? "analyzing" : resolved.marks.length ? "done" : "none", { n: resolved.total, linked: resolved.linked, done: state.result.stats?.pages || 0, total: Number(pdfApp(state.reader)?.pagesCount) || 0 });
    drawAll(state, true);
    if (state.pop && state.pop.mark) {
      const fresh = resolved.marks.find((m) => m.id === state.pop.mark.id);
      if (fresh) { state.pop.mark = fresh; renderPopover(state); } else closePopover(state);
    }
  }

  // ───────────────────────────────────────── drawing

  function pdfDoc(state) { try { return pdfWin(state.reader)?.document || null; } catch (e) { return null; } }

  function ensureStyle(doc, id, css) {
    if (!doc || doc.getElementById(id)) return;
    const st = doc.createElement("style");
    st.id = id; st.textContent = css;
    (doc.head || doc.documentElement).append(st);
  }

  function viewDoc(state) { return state.epub ? epubView(state.reader)?.doc || null : pdfDoc(state); }

  function clearLayers(state) {
    const doc = state.pdfDocRef || viewDoc(state);
    if (doc) for (const n of Array.from(doc.querySelectorAll("." + LAYER))) n.remove();
  }

  function drawEpub(state) {
    const snapshot = state.epubSnapshot;
    if (!snapshot || !state.resolved) return;
    const { book, blocks } = snapshot;
    const doc = book.doc;
    const win = doc.defaultView;
    if (!win) return;
    clearLayers(state);
    ensureStyle(doc, "nodus-sc-style", LAYER_CSS);
    const layer = make(doc, "div", LAYER);
    layer.style.position = "fixed";
    const style = S.pref("style") === "highlight" ? "highlight" : S.pref("style") === "icon" ? "icon" : "underline";
    layer.dataset.style = style;
    const dark = scheme(state.reader) === "dark";
    const colors = S.colors(dark ? "dark" : "light");
    const visible = new Set();
    for (const [index, root] of book.roots.entries()) {
      if (!root.isConnected) continue;
      const rect = root.getBoundingClientRect();
      if (rect.right > 0 && rect.left < win.innerWidth && rect.bottom > 0 && rect.top < win.innerHeight) visible.add(index);
    }
    const hits = [];
    for (const mark of state.resolved.marks) {
      const color = colors[mark.state];
      for (const place of mark.places) {
        const block = blocks[place.block];
        if (!block || !visible.has(block.rootIndex)) continue;
        const range = epubRange(block, place.from, place.to);
        if (!range) continue;
        let last = null;
        for (const rect of range.getClientRects()) {
          if (!rect.width || !rect.height || rect.right <= 0 || rect.left >= win.innerWidth || rect.bottom <= 0 || rect.top >= win.innerHeight) continue;
          const item = make(doc, "div", "nsc-r nsc-" + mark.state);
          item.dataset.mark = mark.id;
          item.style.left = rect.left + "px";
          item.style.top = rect.top + "px";
          item.style.width = rect.width + "px";
          item.style.height = rect.height + "px";
          item.style.setProperty("--c", color);
          item.style.setProperty("--bg", hexA(color, dark ? 0.30 : 0.16));
          item.style.setProperty("--bg2", hexA(color, dark ? 0.42 : 0.26));
          layer.append(item);
          last = { mark, viewportRect: rect };
          hits.push(last);
        }
        if (style === "icon" && last) {
          const button = make(doc, "button", "nsc-dot", "·");
          button.type = "button";
          button.title = statusLabel(mark.items[0]);
          button.setAttribute("aria-label", button.title);
          button.style.left = Math.min(last.viewportRect.right, win.innerWidth - 14) + "px";
          button.style.top = last.viewportRect.top + "px";
          button.style.setProperty("--c", color);
          const anchor = last;
          button.addEventListener("click", () => openPopover(state, mark, true, anchor));
          layer.append(button);
        }
      }
    }
    state.epubHits = hits;
    if (hits.length) doc.documentElement.append(layer);
    if (state.hover) setHover(state, state.hover, true);
  }

  function drawAll(state, force = false) {
    if (state.epub) { drawEpub(state); return; }
    const doc = pdfDoc(state);
    if (!doc || !state.byPage) return;
    // The reader can replace the view's document (a tab loaded in the background, a reload):
    // the listeners follow it.
    if (state.listening && state.pdfDocRef !== doc) { trace("view document replaced"); unlisten(state); listen(state); }
    ensureStyle(doc, "nodus-sc-style", LAYER_CSS);
    const style = S.pref("style") === "highlight" ? "highlight" : S.pref("style") === "icon" ? "icon" : "underline";
    const dark = scheme(state.reader) === "dark";
    const colors = S.colors(dark ? "dark" : "light");
    const root = doc.documentElement;
    for (const k of Object.keys(colors)) {
      root.style.setProperty("--nsc-" + k, colors[k]);
      root.style.setProperty("--nsc-" + k + "-bg", hexA(colors[k], dark ? 0.3 : 0.16));
      root.style.setProperty("--nsc-" + k + "-bg2", hexA(colors[k], dark ? 0.42 : 0.26));
    }
    for (const pageEl of Array.from(doc.querySelectorAll(".page[data-page-number]"))) {
      const pageIndex = Number(pageEl.getAttribute("data-page-number")) - 1;
      const marks = state.byPage.get(pageIndex);
      let layer = pageEl.querySelector(":scope > ." + LAYER);
      if (!marks || !marks.length) { if (layer) layer.remove(); continue; }
      const rot = rotationOf(state.reader, pageIndex);
      const key = state.version + ":" + rot + ":" + style + ":" + (dark ? 1 : 0);
      if (layer && layer.dataset.key === key && !force) continue;
      if (!layer) { layer = doc.createElement("div"); layer.className = LAYER; pageEl.append(layer); }
      layer.dataset.key = key;
      layer.dataset.style = style;
      layer.dataset.rot = String(rot);
      layer.style.setProperty("--blend", dark ? "screen" : "multiply");
      layer.style.setProperty("--ring", dark ? "#222226" : "#ffffff");
      layer.replaceChildren();
      const vb = state.result.viewBoxes?.[pageIndex];
      for (const { mark, rects } of marks) {
        const st = mark.state;
        let last = null;
        for (const r of rects) {
          const p = percentRect(r, vb, rot);
          const el = doc.createElement("div");
          el.className = "nsc-r nsc-" + st;
          el.dataset.mark = mark.id;
          el.style.cssText = `left:${(p.left * 100).toFixed(3)}%;top:${(p.top * 100).toFixed(3)}%;width:${(p.width * 100).toFixed(3)}%;height:${(p.height * 100).toFixed(3)}%;--c:var(--nsc-${st});--bg:var(--nsc-${st}-bg);--bg2:var(--nsc-${st}-bg2)`;
          layer.append(el);
          last = p;
        }
        if (style === "icon" && last) {
          const dot = doc.createElement("button");
          dot.type = "button";
          dot.className = "nsc-dot";
          dot.tabIndex = -1;
          dot.dataset.mark = mark.id;
          dot.title = statusLabel(mark.items[0]);
          dot.setAttribute("aria-label", dot.title);
          dot.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M9 7h8v8"/></svg>';
          const horizontal = rot === 0 || rot === 180;
          dot.style.cssText = horizontal
            ? `left:${((last.left + last.width) * 100).toFixed(3)}%;top:${((last.top + last.height * 0.25) * 100).toFixed(3)}%;--c:var(--nsc-${st})`
            : `left:${((last.left + last.width * 0.5) * 100).toFixed(3)}%;top:${((last.top + last.height) * 100).toFixed(3)}%;--c:var(--nsc-${st})`;
          dot.addEventListener("click", () => { const m = findMark(state, mark.id); if (m) openPopover(state, m, true); });
          layer.append(dot);
        }
      }
    }
    if (state.hover) setHover(state, state.hover, true);
  }

  function findMark(state, id) { return state.resolved?.marks.find((m) => m.id === id) || null; }

  // ───────────────────────────────────────── pointer

  function markAtPoint(state, event) {
    if (state.epub) return state.epubHits?.find(({ viewportRect: r }) =>
      event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) || null;
    const doc = pdfDoc(state);
    const target = event.target;
    const pageEl = target && target.closest ? target.closest(".page[data-page-number]") : null;
    if (!pageEl || !state.byPage) return null;
    const pageIndex = Number(pageEl.getAttribute("data-page-number")) - 1;
    const marks = state.byPage.get(pageIndex);
    if (!marks) return null;
    const box = pageEl.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
    const rot = rotationOf(state.reader, pageIndex);
    const vb = state.result.viewBoxes?.[pageIndex];
    const padX = 1.5 / box.width, padY = 2 / box.height;
    for (const { mark, rects } of marks) {
      for (const r of rects) {
        const p = percentRect(r, vb, rot);
        if (x >= p.left - padX && x <= p.left + p.width + padX && y >= p.top - padY && y <= p.top + p.height + padY) {
          return { mark, pageIndex, pageEl, rect: p, box, native: nativeAt(state, pageIndex, r), doc };
        }
      }
    }
    return null;
  }

  function nativeAt(state, pageIndex, rect) {
    const list = state.result?.nativeRects?.[pageIndex];
    if (!list) return false;
    const [a, b, c, d] = [Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])];
    return list.some((r) => Math.min(r[0], r[2]) < c && a < Math.max(r[0], r[2]) && Math.min(r[1], r[3]) < d && b < Math.max(r[1], r[3]));
  }

  function setHover(state, hit, on) {
    const doc = viewDoc(state);
    if (!doc) return;
    for (const n of Array.from(doc.querySelectorAll(".nsc-r.nsc-hover"))) n.classList.remove("nsc-hover");
    if (on && hit) for (const n of Array.from(doc.querySelectorAll(`.nsc-r[data-mark="${hit.mark.id}"]`))) n.classList.add("nsc-hover");
  }

  function onMove(state, event) {
    if (event.buttons) return; // selecting text or dragging
    const hit = markAtPoint(state, event);
    const same = hit && state.hover && hit.mark.id === state.hover.mark.id;
    if (same) return;
    clearTimeout(state.hoverTimer);
    setHover(state, state.hover, false);
    state.hover = hit;
    if (!hit) {
      if (state.pop && !state.pop.pinned) state.hideTimer = setTimeout(() => { if (!state.pop?.pinned && !state.pop?.inside) closePopover(state); }, HIDE_DELAY);
      return;
    }
    setHover(state, hit, true);
    clearTimeout(state.hideTimer);
    if (state.pop?.pinned) return;
    // The reader opens its own popup over citations and links it recognises: add a line
    // to it rather than a second popup.
    if (hit.native) { state.nativeHover = hit; return; }
    state.hoverTimer = setTimeout(() => { if (state.hover === hit) openPopover(state, hit.mark, false, hit); }, HOVER_DELAY);
  }

  function onClick(state, event) {
    if (event.button !== 0 || event.detail > 1) return;
    if (state.epub && event.target?.closest?.("a[href], a[data-href], .nsc-dot")) return;
    const win = state.epub ? viewDoc(state)?.defaultView : pdfWin(state.reader);
    const sel = win && win.getSelection ? win.getSelection() : null;
    if (sel && !sel.isCollapsed) return;
    const hit = markAtPoint(state, event);
    if (!hit) return;
    // A citation or link the reader handles itself keeps its native click (it jumps to the
    // reference or the link target).
    if (hit.native) return;
    clearTimeout(state.hoverTimer);
    openPopover(state, hit.mark, true, hit);
  }

  function watchNativePopups(state) {
    const outer = state.doc;
    const Obs = outer.defaultView.MutationObserver;
    const obs = new Obs((records) => {
      if (!state.nativeHover) return;
      for (const rec of records) for (const node of rec.addedNodes || []) {
        if (node.nodeType !== 1) continue;
        const popup = node.matches?.(".view-popup, .citation-popup, .preview-popup") ? node : node.querySelector?.(".citation-popup, .preview-popup, .view-popup");
        if (popup && !popup.querySelector(".nsc-native")) addNativeLine(state, popup, state.nativeHover.mark);
      }
    });
    obs.observe(outer.body || outer.documentElement, { childList: true, subtree: true });
    state.nativeObserver = obs;
  }

  function addNativeLine(state, popup, mark) {
    const doc = state.doc;
    const item = mark.items[0];
    const line = make(doc, "div", "nsc-native");
    const colors = S.colors(matchMedia(doc) ? "dark" : "light");
    const dot = make(doc, "span", "nsc-dotc"); dot.style.color = colors[mark.state];
    const label = make(doc, "span", "nsc-grow", statusLabel(item) + (item.record ? " · " + (S.describe(item.record)?.title || "") : ""));
    const more = make(doc, "button", "", "Nodus ›");
    more.type = "button";
    more.title = tr("name");
    more.addEventListener("click", (e) => { e.stopPropagation(); openPopover(state, mark, true, state.nativeHover); });
    line.append(dot, label, more);
    const inner = popup.querySelector(".inner") || popup;
    inner.append(line);
  }

  function matchMedia(doc) { try { return doc.defaultView.matchMedia("(prefers-color-scheme: dark)").matches; } catch (e) { return false; } }

  // ───────────────────────────────────────── popover

  function statusLabel(item) {
    if (!item) return "";
    if (item.state === "green") return tr(item.availability?.state === "pending" ? "status.greenPending" : "status.green");
    if (item.state === "orange") return tr("status.orange");
    if (item.state === "red") return tr("status.red");
    if (item.level === "ambiguous") return tr("status.ambiguous");
    if (item.incomplete && !item.candidates?.length) return tr("status.incomplete");
    return tr("status.gray");
  }

  function anchorBox(state, hit, mark) {
    const win = state.epub ? viewDoc(state)?.defaultView : pdfWin(state.reader);
    const frame = win?.frameElement;
    const fr = frame ? frame.getBoundingClientRect() : { left: 0, top: 0 };
    if (hit?.viewportRect) {
      const r = hit.viewportRect;
      return { left: fr.left + r.left, top: fr.top + r.top, bottom: fr.top + r.bottom };
    }
    if (hit && hit.box) {
      return { left: fr.left + hit.box.left + hit.rect.left * hit.box.width, top: fr.top + hit.box.top + hit.rect.top * hit.box.height, bottom: fr.top + hit.box.top + (hit.rect.top + hit.rect.height) * hit.box.height };
    }
    // From the mark's first rect on a page that is laid out.
    const doc = pdfDoc(state);
    for (const pl of mark.places) {
      const pageEl = doc?.querySelector(`.page[data-page-number="${pl.pageIndex + 1}"]`);
      if (!pageEl) continue;
      const box = pageEl.getBoundingClientRect();
      const p = percentRect(pl.rects[0], state.result.viewBoxes?.[pl.pageIndex], rotationOf(state.reader, pl.pageIndex));
      return { left: fr.left + box.left + p.left * box.width, top: fr.top + box.top + p.top * box.height, bottom: fr.top + box.top + (p.top + p.height) * box.height };
    }
    return { left: 40, top: 60, bottom: 60 };
  }

  function place(el, anchor) {
    const win = el.ownerDocument.defaultView;
    const w = el.offsetWidth, h = el.offsetHeight;
    const x = Math.min(Math.max(10, anchor.left), win.innerWidth - w - 10);
    let y = anchor.bottom + 8;
    if (y + h > win.innerHeight - 10) y = Math.max(10, anchor.top - h - 8);
    el.style.left = x + "px";
    el.style.top = y + "px";
  }

  function openPopover(state, mark, pinned, hit) {
    closeSettings(state);
    const doc = state.doc;
    ensureStyle(doc, "nodus-sc-ui-style", UI_CSS);
    let el = state.pop?.el;
    if (!el) {
      el = make(doc, "div");
      el.id = POPOVER_ID;
      el.setAttribute("role", "dialog");
      el.addEventListener("mouseenter", () => { if (state.pop) state.pop.inside = true; clearTimeout(state.hideTimer); });
      el.addEventListener("mouseleave", () => { if (state.pop) { state.pop.inside = false; if (!state.pop.pinned) state.hideTimer = setTimeout(() => { if (!state.pop?.pinned && !state.pop?.inside) closePopover(state); }, HIDE_DELAY); } });
      el.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); closePopover(state); } });
      // Any click inside pins it (the reader is choosing an action).
      el.addEventListener("mousedown", () => { if (state.pop) state.pop.pinned = true; });
      doc.body.append(el);
    }
    const t = theme ? theme() : null;
    if (t) { el.style.setProperty("--nsc-accent", t.accent); el.style.setProperty("--nsc-on", t.on); }
    state.pop = { el, mark, pinned: !!pinned, inside: false, view: mark.items.length > 1 ? "list" : "main", itemIndex: 0, anchor: anchorBox(state, hit, mark) };
    renderPopover(state);
    if (pinned) el.querySelector("button")?.focus({ preventScroll: true });
  }

  function closePopover(state) {
    clearTimeout(state.hideTimer);
    if (state.pop?.el) state.pop.el.remove();
    state.pop = null;
  }

  function toast(state, text) {
    const doc = state.doc;
    let el = doc.getElementById("nodus-sc-toast");
    if (!el) { el = make(doc, "div", "nsc-toast"); el.id = "nodus-sc-toast"; el.setAttribute("role", "status"); doc.body.append(el); }
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  async function act(state, fn, okText) {
    try { const r = await fn(); if (okText) toast(state, okText); return r; }
    catch (e) { Zotero.logError(e); toast(state, tr("toast.error", { message: e.message || String(e) })); return null; }
  }

  function renderPopover(state) {
    const pop = state.pop;
    if (!pop) return;
    const { el, mark } = pop;
    const doc = state.doc;
    el.replaceChildren();
    const colors = S.colors(matchMedia(doc) ? "dark" : "light");
    const item = mark.items[pop.itemIndex] || mark.items[0];
    const head = make(doc, "div", "nsc-head");
    const shown = pop.view === "list" ? { state: mark.state } : item;
    head.style.color = colors[shown.state];
    const back = pop.view !== "list" && pop.view !== "main" || (pop.view === "main" && mark.items.length > 1);
    if (back) {
      const b = make(doc, "button", "nsc-x"); b.type = "button"; b.style.marginLeft = "-4px"; b.innerHTML = svg("back", 15); b.title = tr("act.back"); b.setAttribute("aria-label", b.title);
      b.addEventListener("click", () => { pop.view = pop.view === "main" ? "list" : "main"; renderPopover(state); });
      head.append(b);
    }
    head.append(make(doc, "i", "nsc-dotc"), make(doc, "span", "", pop.view === "list" ? tr("status.several", { n: mark.items.length }) : statusLabel(item)));
    const x = make(doc, "button", "nsc-x"); x.type = "button"; x.innerHTML = svg("close", 16); x.title = tr("act.close"); x.setAttribute("aria-label", x.title);
    x.addEventListener("click", () => closePopover(state));
    head.append(x);
    el.append(head);
    if (pop.view === "list") renderList(state, el, mark, colors);
    else if (pop.view === "choose") renderChoose(state, el, item);
    else if (pop.view === "form") renderForm(state, el, item);
    else renderMain(state, el, mark, item);
    el.setAttribute("aria-label", tr("name"));
    place(el, pop.anchor);
  }

  function renderList(state, el, mark, colors) {
    const doc = state.doc;
    const ul = make(doc, "ul", "nsc-list");
    mark.items.forEach((it, i) => {
      const li = make(doc, "li");
      const dot = make(doc, "i", "nsc-dotc"); dot.style.color = colors[it.state];
      const btn = make(doc, "button", "nsc-open");
      btn.type = "button";
      const d = it.record ? S.describe(it.record) : null;
      btn.append(make(doc, "strong", "", d ? d.title : (it.ref?.parsed?.title || it.ref?.text || "").slice(0, 140)), make(doc, "span", "nsc-muted", d ? [d.authors, d.year].filter(Boolean).join(" · ") : statusLabel(it)));
      btn.addEventListener("click", () => { state.pop.view = "main"; state.pop.itemIndex = i; renderPopover(state); });
      li.append(dot, btn);
      ul.append(li);
    });
    el.append(ul);
  }

  function bookBlock(doc, title, lines) {
    const row = make(doc, "div", "nsc-book");
    const cover = make(doc, "div", "nsc-cover"); cover.innerHTML = svg("book", 22);
    const text = make(doc, "div");
    text.append(make(doc, "div", "nsc-title", title));
    for (const l of lines) if (l) text.append(make(doc, "div", "nsc-muted", l));
    row.append(cover, text);
    return row;
  }

  function renderMain(state, el, mark, item) {
    const doc = state.doc;
    const parsed = item.ref?.parsed || null;
    const d = item.record ? S.describe(item.record) : null;
    if (d) {
      el.append(bookBlock(doc, d.title, [[d.authors, d.year].filter(Boolean).join(" · "), [d.typeLabel, d.container].filter(Boolean).join(" · "), d.doi ? "DOI " + d.doi : d.isbn ? "ISBN " + d.isbn : ""]));
    } else if (parsed && (parsed.title || parsed.authorText)) {
      const typ = parsed.container ? "" : "";
      el.append(bookBlock(doc, parsed.title || parsed.raw.slice(0, 120), [[parsed.authorText, parsed.year || ""].filter(Boolean).join(" · "), [parsed.container, typ].filter(Boolean).join(" · "), parsed.doi ? "DOI " + parsed.doi : parsed.isbns?.[0] ? "ISBN " + parsed.isbns[0] : ""]));
    } else if (item.cite) {
      el.append(bookBlock(doc, item.cite.names.map((n) => n[0].toUpperCase() + n.slice(1)).join(", ") + ", " + item.cite.year, [tr("status.incomplete")]));
    }
    const info = make(doc, "div", "nsc-info");
    if (item.state === "green") {
      const av = item.availability;
      info.append(make(doc, "div", "", tr("detail.attachment", { type: av.kind }) + (av.linked ? " · " + tr("detail.linked") : "")));
    } else if (item.state === "orange") {
      info.append(make(doc, "div", "", tr(item.availability?.missing ? "detail.missingFile" : "detail.noFile")));
    } else if (item.state === "red") {
      info.append(make(doc, "div", "", tr("detail.detected")));
    } else if (item.state === "gray") {
      info.append(make(doc, "div", "", item.edition ? tr("detail.edition") : tr("detail.notIdentified")));
    }
    if (mark.pages) info.append(make(doc, "div", "", tr("detail.page", { page: mark.pages })));
    if (mark.via) info.append(make(doc, "div", "nsc-muted", tr(mark.via === "ibid" ? "detail.viaIbid" : mark.via === "opcit" ? "detail.viaOpcit" : "detail.viaShort")));
    if (item.manual) info.append(make(doc, "div", "nsc-muted", tr("detail.manual")));
    if (item.duplicates?.length) info.append(make(doc, "div", "nsc-muted", tr("detail.duplicates", { n: item.duplicates.length })));
    el.append(info);
    if ((item.state === "red" || item.state === "gray") && item.ref?.text) el.append(make(doc, "div", "nsc-raw", item.ref.text));

    const primary = [], secondary = [];
    const btn = (label, fn, cls = "nsc-btn") => { const b = make(doc, "button", cls, label); b.type = "button"; b.addEventListener("click", fn); return b; };
    const link = (label, fn) => btn(label, fn, "nsc-link");
    const id = item.record?.id;
    if (item.state === "green") {
      if (mark.pages && item.pageSafe) primary.push(btn(tr("act.openPage"), () => act(state, async () => { const r = await S.openItem(id, { page: mark.pages, pageSafe: item.pageSafe }); if (r?.notice) toast(state, r.notice); })));
      primary.push(btn(tr("act.openDoc"), () => act(state, () => S.openItem(id))));
      secondary.push(link(tr("act.locate"), () => act(state, () => S.locate(id))), link(tr("act.copy"), () => act(state, () => S.copyReference(id), tr("toast.copied"))), link(tr("act.canvas"), () => act(state, () => S.addToCanvas(id), tr("toast.canvas"))));
    } else if (item.state === "orange") {
      primary.push(btn(tr("act.locate"), () => act(state, () => S.locate(id))));
      primary.push(btn(tr("act.findPdf"), async (e) => {
        e.target.disabled = true; toast(state, tr("toast.findingPdf"));
        const ok = await act(state, () => S.findPdf(id));
        toast(state, tr(ok ? "toast.pdfFound" : "toast.pdfNone"));
      }));
      secondary.push(link(tr("act.copy"), () => act(state, () => S.copyReference(id), tr("toast.copied"))), link(tr("act.canvas"), () => act(state, () => S.addToCanvas(id), tr("toast.canvas"))));
    } else if (item.state === "red") {
      primary.push(btn(tr("act.review"), () => { state.pop.view = "form"; state.pop.pinned = true; renderPopover(state); }));
      if (parsed) primary.push(btn(parsed.doi ? tr("act.openDoi") : tr("act.searchOnline"), () => act(state, () => S.searchOnline(parsed))));
      secondary.push(link(tr("act.copy"), () => act(state, () => S.copyReference(null, item.ref?.text), tr("toast.copied"))));
    } else {
      primary.push(btn(tr("act.candidates"), () => { state.pop.view = "choose"; state.pop.pinned = true; renderPopover(state); }));
      if (parsed && (parsed.title || parsed.doi)) secondary.push(link(tr("act.searchOnline"), () => act(state, () => S.searchOnline(parsed))));
    }
    if (primary[0]) primary[0].classList.add("nsc-primary");
    const paired = item.state === "red" && primary.length === 2;
    const row = make(doc, "div", paired ? "nsc-actions nsc-actions--pair" : "nsc-actions");
    row.append(...primary);
    el.append(row);
    if (item.state !== "gray") secondary.push(link(tr("act.correct"), () => { state.pop.view = "choose"; state.pop.pinned = true; renderPopover(state); }));
    secondary.push(link(tr("act.dismiss"), () => act(state, async () => { await S.dismiss(state.docKey, item.fp); closePopover(state); }, tr("toast.dismissed"))));
    const sub = make(doc, "div", "nsc-sub"); sub.append(...secondary); el.append(sub);
  }

  function renderChoose(state, el, item) {
    const doc = state.doc;
    const colors = S.colors(matchMedia(doc) ? "dark" : "light");
    const list = make(doc, "ul", "nsc-list");
    const showRecords = (records, label) => {
      list.replaceChildren();
      caption.textContent = label;
      if (!records.length) { list.append(make(doc, "li", "nsc-muted", tr("search.none"))); return; }
      for (const rec of records) {
        const d = S.describe(rec);
        if (!d) continue;
        const li = make(doc, "li");
        const text = make(doc, "div", "nsc-grow");
        text.append(make(doc, "strong", "", d.title), make(doc, "span", "nsc-muted", [d.authors, d.year, d.container].filter(Boolean).join(" · ")));
        const ok = make(doc, "button", "nsc-btn", tr("act.confirm"));
        ok.type = "button";
        ok.addEventListener("click", () => act(state, async () => { await S.confirmMatch(item.fp, rec.id); state.pop.view = "main"; }, tr("toast.confirmed")));
        li.append(text, ok);
        list.append(li);
      }
    };
    if (item.ref?.text) el.append(make(doc, "div", "nsc-raw", item.ref.text));
    else if (item.cite) el.append(make(doc, "div", "nsc-raw", item.cite.names.join(", ") + " " + item.cite.year));
    const search = make(doc, "form", "nsc-search");
    const input = make(doc, "input");
    input.type = "search";
    input.placeholder = tr("search.placeholder");
    input.setAttribute("aria-label", tr("search.placeholder"));
    const go = make(doc, "button", "nsc-btn"); go.type = "submit"; go.innerHTML = svg("search", 14); go.title = tr("search.results"); go.setAttribute("aria-label", go.title);
    search.append(input, go);
    const caption = make(doc, "div", "nsc-status");
    search.addEventListener("submit", (e) => { e.preventDefault(); showRecords(S.searchLibrary(input.value), tr("search.results")); });
    // Typing in the box must not reach the reader's shortcuts.
    input.addEventListener("keydown", (e) => e.stopPropagation());
    el.append(search, caption, list);
    const cands = (item.candidates || []).map((c) => c.record);
    const seed = item.ref?.parsed ? [item.ref.parsed.authors?.[0] || "", item.ref.parsed.title || "", item.ref.parsed.year || ""].join(" ").trim() : item.cite ? item.cite.names[0] + " " + item.cite.year : "";
    input.value = seed;
    showRecords(cands.length ? cands : S.searchLibrary(seed), cands.length ? tr("search.candidates") : tr("search.results"));
    const sub = make(doc, "div", "nsc-sub");
    const none = make(doc, "button", "nsc-link", tr("act.unlink")); none.type = "button";
    none.addEventListener("click", () => act(state, async () => { await S.unlinkMatch(item.fp); state.pop.view = "main"; }, tr("toast.unlinked")));
    const dismissBtn = make(doc, "button", "nsc-link", tr("act.dismiss")); dismissBtn.type = "button";
    dismissBtn.addEventListener("click", () => act(state, async () => { await S.dismiss(state.docKey, item.fp); closePopover(state); }, tr("toast.dismissed")));
    sub.append(none, dismissBtn);
    el.append(sub);
    void colors;
  }

  function guessType(p) {
    if (!p) return "document";
    if (p.isbns?.length && !p.container) return "book";
    if (/\b(?:proc\.|proceedings|conference|congreso|actas)\b/i.test(p.container || p.raw)) return "conferencePaper";
    if (/\b(?:in|en):?\s/i.test(p.raw) && /\(eds?\.?\)|\(dirs?\.?\)|\(coords?\.?\)|\(hrsg\.?\)/i.test(p.raw)) return "bookSection";
    if (p.container && (p.volume || p.pages)) return "journalArticle";
    if (/\b(?:thesis|tesis|dissertation)\b/i.test(p.raw)) return "thesis";
    if (/\b(?:report|informe)\b/i.test(p.raw)) return "report";
    return p.container ? "journalArticle" : "book";
  }

  function renderForm(state, el, item) {
    const doc = state.doc;
    const p = item.ref?.parsed || {};
    el.append(make(doc, "div", "nsc-status", tr("form.hint")));
    const form = make(doc, "form", "nsc-form");
    const field = (key, value, tag = "input") => {
      const label = make(doc, "label", "", tr(key));
      const input = make(doc, tag);
      if (tag === "textarea") input.rows = 3;
      input.value = value || "";
      input.addEventListener("keydown", (e) => e.stopPropagation());
      label.append(input);
      return { label, input };
    };
    const typeLabel = make(doc, "label", "", tr("form.type"));
    const type = make(doc, "select");
    for (const tId of ["journalArticle", "book", "bookSection", "conferencePaper", "thesis", "report", "webpage", "document"]) {
      const o = make(doc, "option", "", tr("type." + tId)); o.value = tId; type.append(o);
    }
    type.value = guessType(p);
    typeLabel.append(type);
    const authorsGuess = String(p.authorText || "").replace(/^\[\d+\]\s*/, "").split(/\s*(?:;|&|\band\b|\by\b|,\s(?=[\p{Lu}][\p{L}'’-]+,))\s*/u).map((s) => s.trim()).filter((s) => s.length > 1).join("\n");
    const f = {
      title: field("form.titleField", p.title), creators: field("form.creators", authorsGuess, "textarea"),
      year: field("form.year", p.year ? String(p.year) : ""), container: field("form.container", p.container),
      publisher: field("form.publisher", ""), volume: field("form.volume", p.volume), issue: field("form.issue", p.issue),
      pages: field("form.pages", p.pages), doi: field("form.doi", p.doi), isbn: field("form.isbn", p.isbns?.[0] || ""),
    };
    const pair = (a, b) => { const d = make(doc, "div", "nsc-pair"); d.append(a.label, b.label); return d; };
    form.append(typeLabel, f.title.label, f.creators.label, pair(f.year, f.container), pair(f.publisher, f.volume), pair(f.issue, f.pages), pair(f.doi, f.isbn));
    const row = make(doc, "div", "nsc-actions");
    const create = make(doc, "button", "nsc-btn nsc-primary", tr("act.create")); create.type = "submit";
    const cancelBtn = make(doc, "button", "nsc-btn", tr("act.cancel")); cancelBtn.type = "button";
    cancelBtn.addEventListener("click", () => { state.pop.view = "main"; renderPopover(state); });
    row.append(create, cancelBtn);
    form.append(row);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!f.title.input.value.trim()) { f.title.input.focus(); return; }
      create.disabled = true;
      const attachment = Zotero.Items.get(state.reader.itemID);
      act(state, async () => {
        await S.createItem({ itemType: type.value, ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.input.value.trim()])) }, { libraryID: attachment?.libraryID, fp: item.fp });
        if (state.pop) state.pop.view = "main";
      }, tr("toast.created"));
    });
    el.append(form);
    f.title.input.focus();
  }

  // ───────────────────────────────────────── toolbar balloon

  function closeSettings(state) {
    if (!state.settings) return;
    state.settingsOff?.();
    state.settings.remove();
    state.settings = null;
    state.button.setAttribute("aria-expanded", "false");
  }

  function statusText(state) {
    if (!S.pref("enabled")) return tr("run.idle");
    const s = state.status || {};
    if (s.kind === "analyzing") return tr("run.analyzing", { done: s.done || 0, total: s.total || "…" });
    if (s.kind === "matching") return tr("run.matching");
    if (s.kind === "done") return tr("run.done", { n: s.n, linked: s.linked });
    if (s.kind === "none") return tr("run.none");
    if (s.kind === "scanned") return tr("run.scanned");
    if (s.kind === "noEpubText") return tr("run.noEpubText");
    if (s.kind === "readingEpub") return tr("run.readingEpub");
    if (s.kind === "failed") return tr("run.failed");
    if (s.kind === "manual") return tr("run.manual");
    return tr("run.waiting");
  }

  function setStatus(state, kind, values = {}) {
    state.status = { kind, ...values };
    if (state.settings) { const st = state.settings.querySelector(".nsc-status"); if (st) st.textContent = statusText(state); }
  }

  function openSettingsBalloon(state) {
    if (state.settings) { closeSettings(state); return; }
    closePopover(state);
    const doc = state.doc;
    ensureStyle(doc, "nodus-sc-ui-style", UI_CSS);
    const el = make(doc, "div");
    el.id = SETTINGS_ID;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", tr("name"));
    const t = theme ? theme() : null;
    if (t) { el.style.setProperty("--nsc-accent", t.accent); el.style.setProperty("--nsc-on", t.on); }
    const head = make(doc, "div", "nsc-head");
    head.append(make(doc, "h3", "", tr("name")));
    const x = make(doc, "button", "nsc-x"); x.type = "button"; x.innerHTML = svg("close", 16); x.title = tr("act.close"); x.setAttribute("aria-label", x.title);
    x.addEventListener("click", () => closeSettings(state));
    head.append(x);
    el.append(head);
    const check = (key, label) => {
      const row = make(doc, "label", "nsc-row");
      const input = make(doc, "input"); input.type = "checkbox"; input.checked = !!S.pref(key);
      input.addEventListener("change", () => S.setPref(key, input.checked));
      row.append(input, make(doc, "span", "", label));
      return row;
    };
    el.append(check("enabled", tr("pop.enable")));
    const styleRow = make(doc, "label", "nsc-row");
    styleRow.append(make(doc, "span", "", tr("pop.style")));
    const sel = make(doc, "select");
    for (const v of ["underline", "highlight", "icon"]) { const o = make(doc, "option", "", tr("style." + v)); o.value = v; sel.append(o); }
    sel.value = S.pref("style");
    sel.addEventListener("change", () => S.setPref("style", sel.value));
    styleRow.append(sel);
    el.append(styleRow, check("missing", tr("pop.showMissing")), check("ambiguous", tr("pop.showAmbiguous")));
    el.append(make(doc, "div", "nsc-status", statusText(state)));
    const actions = make(doc, "div", "nsc-actions");
    if (S.pref("enabled") && (!S.pref("auto") || state.status?.kind === "failed")) {
      const b = make(doc, "button", "nsc-btn nsc-primary", tr("run.start")); b.type = "button";
      b.addEventListener("click", () => { run(state, { force: true }); });
      actions.append(b);
    }
    if (actions.children.length) el.append(actions);
    const legend = make(doc, "div", "nsc-legend");
    const colors = S.colors(matchMedia(doc) ? "dark" : "light");
    for (const k of ["green", "orange", "red", "gray"]) {
      const row = make(doc, "div");
      const dot = make(doc, "i", "nsc-dotc"); dot.style.color = colors[k];
      row.append(dot, make(doc, "span", "", tr("legend." + k)));
      legend.append(row);
    }
    el.append(legend);
    const sub = make(doc, "div", "nsc-sub");
    const more = make(doc, "button", "nsc-link", tr("pop.more")); more.type = "button";
    more.addEventListener("click", () => { closeSettings(state); openSettings?.(); });
    const restore = make(doc, "button", "nsc-link", tr("act.restore")); restore.type = "button";
    restore.addEventListener("click", () => act(state, () => S.restoreDismissed(state.docKey), tr("toast.restored")));
    sub.append(more, restore);
    el.append(sub, make(doc, "div", "nsc-foot", tr("pop.footer")));
    doc.body.append(el);
    // A button hidden under the reader toolbar's ⋯ has no box: the balloon hangs from ⋯.
    const anchor = state.button.getClientRects().length ? state.button : doc.getElementById("nodus-reader-more") || state.button;
    const r = anchor.getBoundingClientRect();
    el.style.top = (r.bottom + 7) + "px";
    el.style.left = Math.max(8, Math.min(r.right - el.offsetWidth, doc.defaultView.innerWidth - el.offsetWidth - 8)) + "px";
    state.settings = el;
    state.button.setAttribute("aria-expanded", "true");
    el.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); closeSettings(state); state.button.focus(); } });
    const outside = (e) => { if (!el.contains(e.target) && !state.button.contains(e.target)) closeSettings(state); };
    const docs = new Set([doc, pdfDoc(state)].filter(Boolean));
    for (const d of docs) d.addEventListener("mousedown", outside, true);
    state.settingsOff = () => { for (const d of docs) d.removeEventListener("mousedown", outside, true); };
  }

  // ───────────────────────────────────────── per reader

  function paintButton(state) {
    const on = !!S.pref("enabled");
    const t = theme ? theme() : null;
    state.button.style.color = on && t ? t.text : "";
    state.button.style.opacity = on ? "1" : "0.65";
    state.button.title = tr("btn.tip");
    state.button.setAttribute("aria-label", tr("btn.tip"));
    state.button.setAttribute("aria-pressed", String(on));
  }

  function listen(state) {
    if (state.listening) return;
    const doc = viewDoc(state);
    if (!doc) return;
    state.onMove = (e) => onMove(state, e);
    state.onClick = (e) => onClick(state, e);
    state.onLeave = () => onMove(state, { target: null, buttons: 0 });
    state.onKey = (e) => { if (e.key === "Escape" && state.pop) closePopover(state); };
    // Capture phase, passive: the reader stops some pointer events at its own elements, and
    // listening on the way down sees them without changing what happens to them.
    doc.addEventListener("mousemove", state.onMove, { passive: true, capture: true });
    doc.addEventListener("click", state.onClick, { passive: true, capture: true });
    doc.addEventListener("mouseleave", state.onLeave, { passive: true });
    doc.addEventListener("keydown", state.onKey, { passive: true });
    const viewer = state.epub ? doc.body : doc.getElementById("viewer") || doc.body;
    const Obs = doc.defaultView.MutationObserver;
    let queued = false;
    state.scheduleDraw = () => {
      if (queued) return;
      queued = true;
      doc.defaultView.requestAnimationFrame(() => {
        queued = false;
        if (state.listening && state.pdfDocRef === doc) drawAll(state);
      });
    };
    if (state.epub) {
      doc.addEventListener("scroll", state.scheduleDraw, { capture: true, passive: true });
      doc.defaultView.addEventListener("resize", state.scheduleDraw);
    }
    state.mutation = new Obs(state.scheduleDraw);
    state.mutation.observe(viewer, { childList: true, subtree: true });
    state.pdfDocRef = doc;
    state.listening = true;
    if (!state.epub) try { watchNativePopups(state); } catch (e) { Zotero.logError(e); }
  }

  function unlisten(state) {
    if (!state.listening) return;
    const doc = state.pdfDocRef;
    try {
      doc.removeEventListener("mousemove", state.onMove, { capture: true });
      doc.removeEventListener("click", state.onClick, { capture: true });
      doc.removeEventListener("mouseleave", state.onLeave);
      doc.removeEventListener("keydown", state.onKey);
      if (state.epub) {
        doc.removeEventListener("scroll", state.scheduleDraw, { capture: true });
        doc.defaultView.removeEventListener("resize", state.scheduleDraw);
      }
    } catch (e) {}
    try { state.mutation?.disconnect(); } catch (e) {}
    try { state.nativeObserver?.disconnect(); } catch (e) {}
    state.mutation = state.nativeObserver = null;
    state.listening = false;
  }

  /** Everything Smart Citations put in this reader, gone: the reader is as it was. */
  function stopReader(state) {
    cancel(state);
    unlisten(state);
    clearTimeout(state.hoverTimer); clearTimeout(state.hideTimer);
    closePopover(state);
    clearLayers(state);
    state.result = null; state.resolved = null; state.byPage = null; state.hover = null; state.nativeHover = null;
    if (state.epub) state.pdfDocRef?.getElementById("nodus-sc-style")?.remove();
    state.epubSnapshot = null; state.epubHits = null;
    setStatus(state, "idle");
  }

  async function startReader(state) {
    if (!S.pref("enabled")) { stopReader(state); return; }
    try { await waitReady(state); } catch (e) { return; }
    if (!S.pref("enabled") || state.detached) return;
    try { listen(state); } catch (e) { Zotero.logError(e); return; }
    if (S.pref("auto")) run(state);
    else setStatus(state, "manual");
  }

  function onServiceChange(state, ev) {
    if (state.detached) return;
    paintButton(state);
    if (ev.kind === "settings") {
      if (!S.pref("enabled")) { stopReader(state); }
      else if (!state.listening) startReader(state);
      else if (state.result) refresh(state);
      if (state.settings) { closeSettings(state); openSettingsBalloon(state); }
      return;
    }
    if (!S.pref("enabled")) return;
    if (ev.kind === "detection" || ev.kind === "reset") { if (state.listening && S.pref("auto")) run(state, { force: true }); return; }
    if (state.result) refresh(state);
  }

  function detach(state) {
    state.detached = true;
    stopReader(state);
    closeSettings(state);
    state.unsubscribe?.();
    try { state.button.remove(); } catch (e) {}
    readers.delete(state.doc);
  }

  return {
    attach(reader, doc, group) {
      const type = [reader?.type, reader?._type].find((value) => value === "pdf" || value === "epub");
      if (!type || reader._isTransient?.()) return;
      // The reader hands its document over without Xrays; DOM calls need them (a waived
      // MutationObserver cannot read options built here).
      try { doc = Cu.unwaiveXrays(doc); } catch (e) {}
      let state = readers.get(doc);
      if (!state) {
        const button = make(doc, "button", "toolbar-button");
        button.id = BUTTON_ID;
        button.type = "button";
        button.tabIndex = -1;
        button.innerHTML = svg("citations", 18);
        button.style.display = "inline-flex";
        button.style.alignItems = "center";
        button.style.justifyContent = "center";
        button.setAttribute("aria-haspopup", "dialog");
        button.setAttribute("aria-controls", SETTINGS_ID);
        button.setAttribute("aria-expanded", "false");
        state = { reader, doc, button, epub: type === "epub" };
        readers.set(doc, state);
        button.addEventListener("click", () => openSettingsBalloon(state));
        state.unsubscribe = S.onChange((ev) => onServiceChange(state, ev));
        doc.defaultView.addEventListener("pagehide", () => detach(state), { once: true });
      }
      group.append(state.button);
      paintButton(state);
      startReader(state);
    },
    repaint() { for (const s of readers.values()) paintButton(s); },
    stop() { for (const s of [...readers.values()]) detach(s); },
  };
}
