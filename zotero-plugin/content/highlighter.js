/* Nodus for Zotero — auto-highlighter engine. Turns AI-chosen passages (exact
 * quotes + importance level) into REAL, rendered Zotero highlight annotations on
 * the open PDF, by replicating Zotero's own reader math (getRangeRects /
 * getSortIndex) and creating them through the reader's annotationManager (the
 * only path that both persists AND renders). window.NodusHighlighter.
 *
 * The reader recipe (verified in Zotero 9 and 10):
 *  - reader._internalReader._primaryView._pdfPages is a DICT keyed by pageIndex
 *    (NOT an array); each page has `.chars` (structured chars) + `.viewBox`.
 *    It only holds the pages in the render buffer: _ensureBasicPageData(i)
 *    loads any other page (Zotero 10.0.9 reader.js).
 *  - each char: {c, u, rect:[x1,y1,x2,y2], inlineRect, rotation, lineBreakAfter}.
 *  - build rects from a char range like Zotero's getRangeRects; sortIndex like
 *    getSortIndex; then annotationManager.addAnnotation(cloneInto(annotation)).
 */
/* eslint-disable no-undef */
(function () {
  "use strict";
  const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");

  // ─────────────────────────────── pure helpers (unit-tested, no Zotero) ──
  function norm4(r) { return [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])]; }

  // Replica of Zotero reader's getRangeRects: one rect per line-run, split at
  // char.lineBreakAfter. Horizontal runs take left/right from the first/last
  // char and top/bottom from the line's inlineRect.
  function rangeRects(chars, offsetStart, offsetEnd) {
    const rects = []; let start = offsetStart;
    for (let i = start; i <= offsetEnd; i++) {
      const ch = chars[i]; if (!ch) break;
      if (!(ch.lineBreakAfter || i === offsetEnd)) continue;
      const fc = chars[start], lc = ch;
      const fr = norm4(fc.rect), lr = norm4(lc.rect), fi = norm4(fc.inlineRect || fc.rect);
      const rot = fc.rotation || 0, vert = rot === 90 || rot === 270;
      rects.push(vert ? [fi[0], fr[1], fi[2], lr[3]] : [fr[0], fi[1], lr[2], fi[3]]);
      start = i + 1;
    }
    return rects;
  }

  // Replica of Zotero reader's getSortIndex string (page|offset|top), padded.
  function sortIndexStr(pageIndex, viewBox, firstRectTop, offsetStart) {
    let top = 0;
    if (viewBox && typeof firstRectTop === "number") top = Math.max(0, (viewBox[3] - viewBox[1]) - firstRectTop);
    const pad = (n, l) => String(n).slice(0, l).padStart(l, "0");
    return [pad(pageIndex, 5), pad(offsetStart || 0, 6), pad(Math.floor(top), 5)].join("|");
  }

  // Per-char normalization for matching: NFKD (splits ligatures ﬁ→fi and
  // accents é→e+◌́), then keep ONLY letters and digits, lowercased. Quotes,
  // dashes, punctuation and whitespace are where the model's copy and the PDF's
  // glyphs disagree most (curly vs straight, "—" vs "-", a comma it dropped),
  // and none of it carries the identity of a passage. Returns '' to drop the
  // char; a source glyph can expand to >1 char.
  function normChar(ch) {
    return String(ch).normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
  }
  // The quote text, normalized the same way the page text is (so matches align).
  function normalizeText(s) {
    const str = String(s == null ? "" : s); let out = "";
    for (const ch of str) out += normChar(ch);
    return out;
  }
  // Per-page normalized string + a map from norm-index → char index. A ligature
  // maps several norm positions to one char, so a matched range still covers it.
  function buildPageNorm(chars) {
    let norm = ""; const map = [];
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i]; const raw = c && (c.c != null ? c.c : c.u);
      if (raw == null) continue;
      const ns = normChar(raw);
      for (let k = 0; k < ns.length; k++) { norm += ns[k]; map.push(i); }
    }
    return { norm, map };
  }
  // Locate a normalized quote across pages. Exact first; then shrinking
  // prefixes, suffixes and a middle window, so a quote that drifts at one end
  // (a word the model changed, an ellipsis, a page break, a ligature the text
  // layer spelled differently) still lands on the part that does match.
  // Returns {pg,start,end} in char indexes of that page.
  function findQuote(pages, qnorm) {
    if (!qnorm || qnorm.length < 8) return null;
    const L = qnorm.length;
    const tryPiece = (q) => {
      for (let pi = 0; pi < pages.length; pi++) {
        const pg = pages[pi]; const at = pg.norm.indexOf(q);
        if (at >= 0) return { pg, start: pg.map[at], end: pg.map[at + q.length - 1] };
      }
      return null;
    };
    const exact = tryPiece(qnorm);
    if (exact) return exact;
    const ratios = [0.85, 0.7, 0.55, 0.4];
    for (let r = 0; r < ratios.length; r++) {
      const l = Math.floor(L * ratios[r]);
      if (l < 12 || l >= L) continue;
      const hit = tryPiece(qnorm.slice(0, l)) || tryPiece(qnorm.slice(L - l)) || tryPiece(qnorm.slice(Math.floor((L - l) / 2), Math.floor((L - l) / 2) + l));
      if (hit) return hit;
    }
    return null;
  }

  // Locate a cited passage (an evidence chunk, often a whole paragraph) on its
  // page and, when it runs over, the next one. Exact first; otherwise the
  // longest prefix found on the first page plus the longest suffix on the next.
  // pages: [{pageIndex, norm, map}] for those (at most two) pages, in order.
  // Returns [{pg, start, end}] (char indexes per page), possibly empty.
  function locateSpans(pages, qnorm) {
    if (!qnorm || qnorm.length < 8 || !pages || !pages.length) return [];
    for (const pg of pages) {
      const at = pg.norm.indexOf(qnorm);
      if (at >= 0) return [{ pg, start: pg.map[at], end: pg.map[at + qnorm.length - 1] }];
    }
    const MIN = Math.min(20, qnorm.length);
    // Longest prefix of q present in `norm` (binary search on the length).
    const longest = (norm, piece) => {
      let lo = MIN, hi = qnorm.length, best = null;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const at = norm.indexOf(piece(mid));
        if (at >= 0) { best = { at, len: mid }; lo = mid + 1; } else hi = mid - 1;
      }
      return best;
    };
    const out = [];
    const first = pages[0];
    const head = longest(first.norm, (n) => qnorm.slice(0, n));
    if (head) out.push({ pg: first, start: first.map[head.at], end: first.map[head.at + head.len - 1] });
    const next = pages[1];
    if (next) {
      const tail = longest(next.norm, (n) => qnorm.slice(qnorm.length - n));
      if (tail) out.push({ pg: next, start: next.map[tail.at], end: next.map[tail.at + tail.len - 1] });
    }
    if (!out.length) { const hit = findQuote(pages, qnorm); if (hit) out.push(hit); }
    return out;
  }

  // Robustly parse the model's passage list: [{text, level}] (or bare strings).
  function parsePassages(text) {
    if (!text) return [];
    let s = String(text).replace(/```(?:json)?/gi, "");
    const a = s.indexOf("["), b = s.lastIndexOf("]");
    if (a < 0 || b <= a) return [];
    let arr; try { arr = JSON.parse(s.slice(a, b + 1)); } catch (e) { return []; }
    if (!Array.isArray(arr)) return [];
    const out = [], seen = new Set();
    for (const it of arr) {
      if (!it) continue;
      const t = typeof it === "string" ? it : it.text;
      if (typeof t !== "string" || !t.trim()) continue;
      const clean = t.trim().replace(/\s+/g, " ").slice(0, 500);
      const dedupe = normalizeText(clean);
      if (!dedupe || seen.has(dedupe)) continue;
      seen.add(dedupe);
      const raw = String((typeof it === "object" && (it.level || it.importance)) || "medium").toLowerCase();
      const level = /(high|very|muy|crit|red|rojo|1)/.test(raw) ? "high" : "medium";
      out.push({ text: clean, level });
      if (out.length >= 25) break;
    }
    return out;
  }

  const DEFAULT_COLORS = { high: "#ff6666", medium: "#ffd400" };

  // ─────────────────────────────── reader access (needs Zotero) ──────────
  // The PDF reader to work on: the one the user is looking at when given,
  // otherwise the first open PDF reader. The old "first reader with extracted
  // chars" rule picked whichever tab happened to be first, so with two PDFs
  // open every quote of the active one was searched in the other.
  function readerPdfOf(r) {
    try {
      const ir = r && r._internalReader; const primary = ir && ir._primaryView;
      const pv = primary && (primary._pdfPages ? primary : primary._pdfView);
      const dict = pv && pv._pdfPages;
      if (dict && ir._annotationManager) return { reader: r, ir, pv, dict };
    } catch (e) {}
    return null;
  }
  function getReaderPdf(preferred) {
    const own = preferred ? readerPdfOf(preferred) : null;
    if (own || preferred) return own;
    const readers = (Zotero.Reader && Zotero.Reader._readers) || [];
    for (let k = 0; k < readers.length; k++) { const rp = readerPdfOf(readers[k]); if (rp) return rp; }
    return null;
  }

  function pageCount(pv) {
    try {
      const w = pv._iframeWindow; const app = w && (w.wrappedJSObject || w).PDFViewerApplication;
      const doc = app && app.pdfDocument; const n = Number(doc && doc.numPages);
      if (Number.isFinite(n) && n > 0) return n;
    } catch (e) {}
    return 0;
  }

  // The reader only keeps structured chars for the pages it has rendered (a
  // small buffer around the viewport) and DROPS them when a page leaves that
  // buffer. Matching against `_pdfPages` alone therefore missed every quote
  // outside the few pages on screen — "0 highlighted, 18 couldn't be located".
  // Ask the reader for each page's data the same way its own find bar does
  // (_ensureBasicPageData) and snapshot it, so later evictions don't matter.
  async function collectPageData(rp, signal) {
    const out = {};
    const n = pageCount(rp.pv);
    const canLoad = typeof rp.pv._ensureBasicPageData === "function";
    for (let i = 0; i < n; i++) {
      if (signal && signal.aborted) throw new DOMException("Aborted", "AbortError");
      let page = rp.dict[i];
      if ((!page || !page.chars) && canLoad) {
        try { await rp.pv._ensureBasicPageData(i); } catch (e) {}
        page = rp.dict[i];
      }
      if (page && page.chars && page.chars.length) out[i] = page;
    }
    // Unknown page count (older reader): fall back to whatever is loaded.
    if (!n) { const keys = Object.keys(rp.dict); for (let j = 0; j < keys.length; j++) out[keys[j]] = rp.dict[keys[j]]; }
    return out;
  }

  function buildPages(dict) {
    const pages = [];
    const keys = Object.keys(dict);
    for (let j = 0; j < keys.length; j++) {
      const page = dict[keys[j]];
      if (!page || !page.chars || !page.chars.length) continue;
      const { norm, map } = buildPageNorm(page.chars);
      if (!norm) continue;
      pages.push({ pageIndex: page.pageIndex != null ? page.pageIndex : Number(keys[j]), page, chars: page.chars, norm, map });
    }
    pages.sort((a, b) => a.pageIndex - b.pageIndex);
    return pages;
  }

  // Apply highlights for `passages` (each {text, level}). colors maps level→hex.
  // opts: { reader, signal, pageData } — pageData is collectPageData's result
  // when the caller already loaded it (in parallel with the model). Resolves to
  // { applied:[{key,level,pageIndex,text}], missed:[text], reader, error? }.
  async function highlightPassages(passages, colors, opts) {
    opts = opts || {};
    const rp = getReaderPdf(opts.reader);
    if (!rp) return { error: "no-reader", applied: [], missed: [] };
    const colorMap = colors || DEFAULT_COLORS;
    const pages = buildPages(opts.pageData || await collectPageData(rp, opts.signal));
    if (!pages.length) return { error: "no-text", applied: [], missed: [], reader: rp.reader };
    const Cu = Components.utils;
    const am = rp.ir._annotationManager;
    const g = Cu.getGlobalForObject(am);
    const applied = [], missed = [];
    for (const p of passages || []) {
      const qnorm = normalizeText(p.text);
      const hit = findQuote(pages, qnorm);
      if (!hit) { missed.push(p.text); continue; }
      const rects = rangeRects(hit.pg.chars, hit.start, hit.end);
      if (!rects.length) { missed.push(p.text); continue; }
      const position = { pageIndex: hit.pg.pageIndex, rects };
      const si = sortIndexStr(hit.pg.pageIndex, hit.pg.page.viewBox, rects[0][3], hit.start);
      const color = colorMap[p.level] || colorMap.medium || DEFAULT_COLORS.medium;
      const annotation = { type: "highlight", color, sortIndex: si, pageLabel: String(hit.pg.pageIndex + 1), position, text: String(p.text).slice(0, 500), tags: [], comment: "" };
      try {
        const r = am.addAnnotation(Cu.cloneInto(annotation, g));
        applied.push({ key: r ? (r.id || r.key) : null, level: p.level, pageIndex: hit.pg.pageIndex, text: p.text, annotation: JSON.parse(JSON.stringify(annotation)) });
      } catch (e) { missed.push(p.text); }
    }
    return { applied, missed, reader: rp.reader };
  }

  // ── temporary "you are here" highlight for a cited passage ──────────────
  // Drawn as plain divs inside pdf.js's page element (percent coordinates, so
  // zoom keeps them aligned) — nothing is written to the library, nothing to
  // undo. Fades out after `seconds`. Returns true when something was drawn.
  const FLASH_CLASS = "nodus-cite-flash";
  function pageElement(rp, pageIndex) {
    try {
      const w = rp.pv._iframeWindow; const doc = w && (w.wrappedJSObject || w).document;
      return doc ? doc.querySelector('.page[data-page-number="' + (Number(pageIndex) + 1) + '"]') : null;
    } catch (e) { return null; }
  }
  function clearFlash(rp) {
    try {
      const w = rp.pv._iframeWindow; const doc = w && (w.wrappedJSObject || w).document;
      if (doc) for (const n of Array.from(doc.querySelectorAll("." + FLASH_CLASS))) n.remove();
    } catch (e) {}
  }
  async function loadPage(rp, i) {
    let page = rp.dict[i];
    if ((!page || !page.chars) && typeof rp.pv._ensureBasicPageData === "function") {
      try { await rp.pv._ensureBasicPageData(i); } catch (e) {}
      page = rp.dict[i];
    }
    return page && page.chars && page.chars.length ? page : null;
  }
  // passage: { pageIndex, text }. Navigates to it (exact spot when found) and
  // flashes it in the Nodus accent. seconds <= 0 only navigates.
  async function flashPassage(reader, passage, seconds) {
    const rp = getReaderPdf(reader);
    if (!rp || !passage) return false;
    const pageIndex = Math.max(0, Number(passage.pageIndex) || 0);
    const pages = [];
    for (const i of [pageIndex, pageIndex + 1]) {
      const page = await loadPage(rp, i);
      if (!page) continue;
      const { norm, map } = buildPageNorm(page.chars);
      if (norm) pages.push({ pageIndex: page.pageIndex != null ? page.pageIndex : i, page, chars: page.chars, norm, map });
    }
    const spans = locateSpans(pages, normalizeText(passage.text));
    const parts = spans.map((sp) => ({ pageIndex: sp.pg.pageIndex, viewBox: sp.pg.page.viewBox, rects: rangeRects(sp.pg.chars, sp.start, sp.end) })).filter((p) => p.rects.length);
    // Scroll to the passage itself (not just the top of its page).
    try {
      if (parts.length && typeof rp.pv.navigateToPosition === "function") {
        // Both arguments cross into the reader's compartment: clone them there.
        const Cu = Components.utils, g = Cu.getGlobalForObject(rp.pv);
        rp.pv.navigateToPosition(Cu.cloneInto({ pageIndex: parts[0].pageIndex, rects: parts[0].rects }, g), Cu.cloneInto({ block: "center" }, g));
      }
      else reader.navigate({ pageIndex });
    } catch (e) { try { reader.navigate({ pageIndex }); } catch (x) {} }
    if (!(seconds > 0) || !parts.length) return false;
    clearFlash(rp);
    let drawn = 0;
    // Dark reader themes (Dark, Black): a light lavender without multiply, which
    // would vanish on a dark page.
    const dark = (() => { try { return rp.pv._themeColorScheme === "dark"; } catch (e) { return false; } })();
    // The page element may only exist once the scroll brings it into the buffer.
    const draw = () => {
      for (const part of parts) {
        const el = pageElement(rp, part.pageIndex);
        const vb = part.viewBox || [0, 0, 1, 1];
        const W = (vb[2] - vb[0]) || 1, H = (vb[3] - vb[1]) || 1;
        if (!el) continue;
        const doc = el.ownerDocument;
        for (const r of part.rects) {
          const d = doc.createElement("div");
          d.className = FLASH_CLASS;
          d.style.cssText = "position:absolute;z-index:6;pointer-events:none;border-radius:2px;" +
            (dark ? "background:rgba(196,181,253,0.42);box-shadow:0 0 0 1px rgba(196,181,253,0.45);mix-blend-mode:normal;" : "background:rgba(139,92,246,0.38);box-shadow:0 0 0 1px rgba(124,58,237,0.35);mix-blend-mode:multiply;") + "transition:opacity .6s ease;" +
            "left:" + ((r[0] - vb[0]) / W * 100) + "%;top:" + ((vb[3] - r[3]) / H * 100) + "%;" +
            "width:" + ((r[2] - r[0]) / W * 100) + "%;height:" + ((r[3] - r[1]) / H * 100) + "%;";
          el.appendChild(d); drawn++;
        }
      }
    };
    const win = (() => { try { const w = rp.pv._iframeWindow; return w && (w.wrappedJSObject || w); } catch (e) { return null; } })();
    const later = (fn, ms) => (win && win.setTimeout ? win.setTimeout(fn, ms) : setTimeout(fn, ms));
    draw();
    if (!drawn) await new Promise((res) => later(() => { draw(); res(); }, 350));
    if (!drawn) return false;
    later(() => {
      try {
        const doc = win && win.document;
        if (doc) for (const n of Array.from(doc.querySelectorAll("." + FLASH_CLASS))) n.style.opacity = "0";
      } catch (e) {}
      later(() => clearFlash(rp), 700);
    }, Math.min(10, seconds) * 1000);
    return true;
  }

  // Create real highlight annotations for char spans [{pageIndex,start,end}] of
  // already-loaded pages (the listen balloon's "highlight this sentence").
  function annotateSpans(reader, pages, spans, text, color) {
    const rp = getReaderPdf(reader);
    if (!rp) return [];
    const Cu = Components.utils;
    const am = rp.ir._annotationManager;
    const g = Cu.getGlobalForObject(am);
    const keys = [];
    for (const sp of spans || []) {
      const page = pages[sp.pageIndex];
      if (!page || !page.chars) continue;
      const rects = rangeRects(page.chars, sp.start, sp.end);
      if (!rects.length) continue;
      const annotation = { type: "highlight", color: color || DEFAULT_COLORS.medium, sortIndex: sortIndexStr(sp.pageIndex, page.viewBox, rects[0][3], sp.start), pageLabel: String(sp.pageIndex + 1), position: { pageIndex: sp.pageIndex, rects }, text: String(text || "").slice(0, 500), tags: [], comment: "" };
      try { const r = am.addAnnotation(Cu.cloneInto(annotation, g)); keys.push(r ? (r.id || r.key) : null); } catch (e) {}
    }
    return keys;
  }

  // Remove highlights previously created (revert). keys = annotation ids/keys.
  function revert(keys, reader) {
    if (!keys || !keys.length) return 0;
    const am = (reader || getReaderPdf()?.reader)?._internalReader?._annotationManager;
    if (!am) return 0;
    const Cu = Components.utils;
    try {
      const g = Cu.getGlobalForObject(am);
      am.deleteAnnotations(Cu.cloneInto(keys.slice(), g));
      return keys.length;
    } catch (e) { try { Zotero.logError(e); } catch (x) {} return 0; }
  }

  // Create highlights again from their saved data (Redo after Undo). Returns the new keys.
  function reapply(annotations, reader) {
    const am = (reader || getReaderPdf()?.reader)?._internalReader?._annotationManager;
    if (!am || !annotations || !annotations.length) return [];
    const Cu = Components.utils;
    const g = Cu.getGlobalForObject(am);
    const keys = [];
    for (const a of annotations) {
      try { const r = am.addAnnotation(Cu.cloneInto(JSON.parse(JSON.stringify(a)), g)); if (r) keys.push(r.id || r.key); } catch (e) { try { Zotero.logError(e); } catch (x) {} }
    }
    return keys;
  }

  window.NodusHighlighter = {
    // pure (tested)
    norm4, rangeRects, sortIndexStr, normChar, normalizeText, buildPageNorm, findQuote, locateSpans, parsePassages, DEFAULT_COLORS,
    // reader
    getReaderPdf, collectPageData, buildPages, highlightPassages, revert, reapply, flashPassage, annotateSpans,
  };
})();
