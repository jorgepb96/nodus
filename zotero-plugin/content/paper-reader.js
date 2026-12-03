/* Nodus for Zotero — read the open PDF aloud with a Nodus voice. window.NodusPaperReader.
 *
 * Pure part (unit-tested): from the reader's structured chars (fontSize, rects,
 * line/paragraph breaks, ignorable line-end hyphens) build a reading plan of
 * body paragraphs and their sentences, each mapped back to char ranges:
 *  - body text = the document's dominant font size; smaller text (footnotes,
 *    captions) is skipped, and so are running heads, page numbers and
 *    superscript note markers;
 *  - reading stops at a References / Bibliography heading;
 *  - a paragraph cut by a page break is joined to its continuation.
 *
 * Reader part: purple sentence + paragraph highlight drawn as divs inside
 * pdf.js page elements (nothing is written to the library), lilac speaker
 * buttons in the right margin of each paragraph while reading, and the state
 * of the reader toolbar button.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";

  // Accent colour of the plugin ("r,g,b"), set by the sidebar from Settings → General.
  let ACCENT = "124,58,237", ACCENT_DARK_TEXT = "#9d6bf2";
  // rgb "r,g,b"; darkText: the accent lightened for text in a dark reader (sidebar.js).
  function setAccent(rgb, darkText) {
    if (/^\d{1,3},\d{1,3},\d{1,3}$/.test(String(rgb))) ACCENT = String(rgb);
    if (/^#[0-9a-f]{6}$/i.test(String(darkText || ""))) ACCENT_DARK_TEXT = String(darkText);
  }
  const accentA = (alpha) => "rgba(" + ACCENT + "," + alpha + ")";
  const accentHex = () => "#" + ACCENT.split(",").map((n) => Number(n).toString(16).padStart(2, "0")).join("");

  // ───────────────────────────── pure: plan ─────────────────────────────
  const REFERENCES_RE = /^\s*(?:\d+[.)]?\s*)?(references|reference list|bibliography|works cited|literature cited|referencias|referencias bibliográficas|bibliografía|bibliografia|obras citadas|fuentes y bibliografía|fuentes y bibliografia|références|bibliographie|literaturverzeichnis|literatur|riferimenti bibliografici|bibliografia citata|referências)\s*[.:]?\s*$/i;
  const round = (n) => Math.round(Number(n || 0) * 2) / 2;
  const norm4 = (r) => [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];

  // Dominant font size across pages, weighted by characters.
  function bodyFontSize(pages) {
    const counts = new Map();
    for (const page of pages || []) for (const ch of page.chars || []) {
      if (!ch || !ch.fontSize || !ch.c || /\s/.test(ch.c)) continue;
      const k = round(ch.fontSize); counts.set(k, (counts.get(k) || 0) + 1);
    }
    let best = 0, bestN = -1;
    for (const [k, n] of counts) if (n > bestN || (n === bestN && k > best)) { best = k; bestN = n; }
    return best;
  }
  function modeSize(sizes) {
    const counts = new Map(); let best = 0, bestN = -1;
    for (const s of sizes) { const k = round(s); counts.set(k, (counts.get(k) || 0) + 1); }
    for (const [k, n] of counts) if (n > bestN) { best = k; bestN = n; }
    return best;
  }
  function isReferencesHeading(text) {
    const t = String(text || "").trim();
    return t.length <= 48 && REFERENCES_RE.test(t);
  }

  // One page → paragraphs with their text and a per-text-char map back to chars.
  function pageParagraphs(page, body) {
    const chars = page.chars || [];
    const out = [];
    let cur = null;
    const start = () => ({ pageIndex: page.pageIndex, text: "", locs: [], sizes: [], top: -Infinity, bottom: Infinity, left: Infinity, right: -Infinity, first: -1, last: -1, leadMarker: false });
    const flush = () => {
      if (cur && cur.text.trim()) {
        cur.text = cur.text.replace(/\s+$/, "");
        cur.locs.length = cur.text.length;
        cur.size = modeSize(cur.sizes);
        delete cur.sizes;
        out.push(cur);
      }
      cur = null;
    };
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (!ch) continue;
      if (!cur) cur = start();
      const size = Number(ch.fontSize) || 0;
      // Line-end hyphen of a split word: drop it and join the halves.
      const marker = body && size && size < body * 0.75 && /^[0-9*†‡§¹²³⁴⁵⁶⁷⁸⁹⁰]+$/.test(ch.c || "");
      // Superscript note markers: much smaller than the body text. One that opens
      // a paragraph marks it as a footnote ("¹ Alfaya, Javier, …").
      if (marker && !cur.text.trim()) cur.leadMarker = true;
      const skip = ch.ignorable || marker;
      if (!skip) {
        const c = String(ch.c != null ? ch.c : ch.u || "");
        for (let k = 0; k < c.length; k++) { cur.text += c[k]; cur.locs.push(i); }
        if (size) cur.sizes.push(size);
        if (ch.rect) {
          const r = norm4(ch.rect);
          cur.top = Math.max(cur.top, r[3]); cur.bottom = Math.min(cur.bottom, r[1]);
          cur.left = Math.min(cur.left, r[0]); cur.right = Math.max(cur.right, r[2]);
        }
        if (cur.first < 0) cur.first = i;
        cur.last = i;
      }
      if (ch.paragraphBreakAfter) { flush(); continue; }
      // A dropped note marker still ends its word ("diaria.¹ Las"); a dropped
      // line-end hyphen joins the two halves, so it adds no space.
      if (!ch.ignorable && (ch.spaceAfter || ch.lineBreakAfter) && cur.text && !/\s$/.test(cur.text)) { cur.text += " "; cur.locs.push(null); }
    }
    flush();
    return out;
  }

  // Keep body paragraphs: drop small text, running heads/page numbers in the
  // top/bottom bands, bare numbers; stop at the references heading.
  // Running heads and footers repeat from page to page ("26 STÉPHANE MICHONNEAU",
  // "RUINAS DE GUERRA … 27"): the same short text, digits aside, in the top or
  // bottom zone of two or more pages.
  function headKey(text) { return String(text || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\b[ivxlc]+\b/g, " ").replace(/\d+/g, " ").replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim(); }
  function inHeadZone(p, vb) {
    const height = (vb[3] - vb[1]) || 792;
    return p.bottom > vb[1] + height * 0.85 || p.top < vb[1] + height * 0.12;
  }
  function repeatedHeads(perPage) {
    const seen = new Map();
    for (const { page, paras } of perPage) {
      const vb = page.viewBox || [0, 0, 612, 792];
      for (const p of paras) {
        const text = p.text.trim();
        if (text.length > 140 || !inHeadZone(p, vb)) continue;
        const key = headKey(text); if (key.length < 3) continue;
        if (!seen.has(key)) seen.set(key, new Set());
        seen.get(key).add(page.pageIndex);
      }
    }
    const out = new Set();
    for (const [key, set] of seen) if (set.size >= 2) out.add(key);
    return out;
  }
  function bodyParagraphs(pages, body) {
    const kept = [];
    const perPage = pages.map((page) => ({ page, paras: pageParagraphs(page, body) }));
    const heads = perPage.length > 1 ? repeatedHeads(perPage) : new Set();
    for (const { page, paras } of perPage) {
      const vb = page.viewBox || [0, 0, 612, 792];
      const height = (vb[3] - vb[1]) || 792;
      for (const p of paras) {
        const text = p.text.trim();
        if (isReferencesHeading(text)) return kept;
        if (/^[\divxlcIVXLC.\s–-]+$/.test(text)) continue;
        if (body && p.size && p.size < body * 0.9) continue;
        // Footnotes: in the lower half of the page and either a little smaller than
        // the body (some journals set them only ~5% smaller) or opening with a note
        // marker ("¹ …", or "1 …" in a smaller size).
        const lowerHalf = p.top < vb[1] + height * 0.5;
        const slightlySmaller = body && p.size && p.size < body * 0.97;
        const opensWithNote = p.leadMarker || (/^(\d{1,3}|[*†‡§])[\s.)]/.test(text) && slightlySmaller);
        if (lowerHalf && (slightlySmaller || opensWithNote)) continue;
        // Running heads and footers: short or in another type size, in the top/bottom
        // bands. A long line of body text there (a tight margin, a paragraph that
        // continues from the previous page) is kept.
        const inTopBand = p.bottom > vb[1] + height * 0.91;
        const inBottomBand = p.top < vb[1] + height * 0.07;
        const otherSize = body && p.size && Math.abs(p.size - body) > body * 0.03;
        const prev = kept[kept.length - 1];
        const continues = prev && prev.pageIndex !== p.pageIndex && !/[.!?:»”"')\]]$/.test(prev.text) && /^[a-záéíóúüñàèìòùçäöß(«“"]/.test(text);
        if ((inTopBand || inBottomBand) && !continues && text.length < 160 && (otherSize || text.length < 70)) continue;
        // A head or footer repeated on other pages, or a short line in the top zone
        // that starts or ends with the page number.
        if (!continues && inHeadZone(p, vb) && text.length <= 140 && heads.has(headKey(text))) continue;
        const topZone = p.bottom > vb[1] + height * 0.85;
        if (!continues && topZone && text.length < 100 && /^\d{1,4}\s+\S|\S\s+\d{1,4}$/.test(text) && !/[.!?:]$/.test(text)) continue;
        kept.push(p);
      }
    }
    return kept;
  }

  // A drop cap ("D" set large before "ecía Javier…") is its own paragraph in the
  // structured text: join it to the paragraph it opens, without a space.
  function mergeDropCaps(paragraphs, body) {
    const out = [];
    for (let i = 0; i < paragraphs.length; i++) {
      const p = paragraphs[i], next = paragraphs[i + 1];
      if (next && next.pageIndex === p.pageIndex && /^\p{L}$/u.test(p.text.trim()) && body && p.size > body * 1.6 && /^\p{Ll}/u.test(next.text)) {
        const letter = p.text.trim();
        out.push(Object.assign({}, next, {
          text: letter + next.text,
          locs: [p.locs[p.text.indexOf(letter)]].concat(next.locs),
          first: Math.min(p.first, next.first), top: Math.max(p.top, next.top), left: Math.min(p.left, next.left),
        }));
        i++;
        continue;
      }
      out.push(p);
    }
    return out;
  }

  // Zotero's structured text sometimes ends a paragraph in the middle of a line
  // run ("… del Estado. Por" | "ello, este artículo…"), often around italics. A
  // piece that starts in lowercase, right below the previous one, in the same
  // column, after a piece with no closing punctuation, is the same paragraph.
  function joinContinuations(paragraphs, body) {
    const out = [];
    for (const p of paragraphs) {
      const prev = out[out.length - 1];
      if (prev && prev.pageIndex === p.pageIndex && !/[.!?:»”"')\]]$/.test(prev.text) && /^[a-záéíóúüñàèìòùçäöß]/.test(p.text)) {
        const size = prev.size || body || 10;
        const gap = prev.bottom - p.top;
        const sameColumn = p.left < prev.right && p.right > prev.left;
        if (sameColumn && gap > -size && gap < size * 2.5) {
          out[out.length - 1] = Object.assign({}, prev, {
            text: prev.text + " " + p.text, locs: prev.locs.concat([null], p.locs),
            top: Math.max(prev.top, p.top), bottom: Math.min(prev.bottom, p.bottom),
            left: Math.min(prev.left, p.left), right: Math.max(prev.right, p.right),
            first: Math.min(prev.first, p.first), last: Math.max(prev.last, p.last),
          });
          continue;
        }
      }
      out.push(p);
    }
    return out;
  }

  // A paragraph cut by a page break continues on the next page in lowercase.
  function joinAcrossPages(paragraphs) {
    const out = [];
    for (const p of paragraphs) {
      const prev = out[out.length - 1];
      if (prev && prev.pageIndex !== p.pageIndex && prev.lastPage !== p.pageIndex
        && !/[.!?:»”"')\]]$/.test(prev.text) && /^[a-záéíóúüñàèìòùçäöß(«“"]/.test(p.text)) {
        prev.parts.push({ pageIndex: p.pageIndex, offset: prev.text.length + 1, locs: p.locs, first: p.first, last: p.last });
        prev.text += " " + p.text;
        prev.lastPage = p.pageIndex;
        continue;
      }
      out.push({ pageIndex: p.pageIndex, lastPage: p.pageIndex, text: p.text, top: p.top, left: p.left, right: p.right, size: p.size, parts: [{ pageIndex: p.pageIndex, offset: 0, locs: p.locs, first: p.first, last: p.last }] });
    }
    return out;
  }

  // Sentence boundaries in a paragraph, skipping common abbreviations.
  // Preceded by a space or "(" (not \b: JavaScript's \b treats accented letters as
  // non-letters, so "aquí." would look like an initial).
  const ABBREV = /(?:^|[\s(])(?:p|pp|vol|vols|no|nº|núm|ed|eds|cf|cap|caps|fig|figs|ca|aprox|etc|vid|op|cit|ibid|id|vs|dr|dra|sr|sra|st|mr|mrs|ms|prof|e\.g|i\.e|et al)\.$/i;
  const INITIAL = /(?:^|[\s(])[A-ZÁÉÍÓÚÑ]\.$/;
  function splitSentences(text) {
    const out = [];
    const s = String(text || "");
    let start = 0;
    const re = /[.!?…]+[»”"')\]]*(?=\s+[«“"(¿¡]?[A-ZÁÉÍÓÚÑÜ0-9])/g;
    let m;
    while ((m = re.exec(s))) {
      const end = m.index + m[0].length;
      const piece = s.slice(start, end);
      const before = s.slice(Math.max(0, m.index - 9), m.index + 1);
      if (m[0] === "." && (ABBREV.test(before) || INITIAL.test(before))) continue;
      if (piece.trim().length < 2) continue;
      out.push({ start, end });
      start = end;
      while (start < s.length && /\s/.test(s[start])) start++;
    }
    if (start < s.length && s.slice(start).trim()) out.push({ start, end: s.length });
    // Very long "sentences" (lists, run-ons) are cut at a comma/semicolon near 400 chars.
    const final = [];
    for (const r of out) {
      let a = r.start;
      while (r.end - a > 480) {
        const window = s.slice(a + 250, a + 450);
        const cut = Math.max(window.lastIndexOf("; "), window.lastIndexOf(", "));
        const at = cut >= 0 ? a + 250 + cut + 1 : a + 450;
        final.push({ start: a, end: at });
        a = at; while (a < r.end && /\s/.test(s[a])) a++;
      }
      final.push({ start: a, end: r.end });
    }
    return final.map((r) => ({ start: r.start, end: r.end, text: s.slice(r.start, r.end).trim() })).filter((r) => r.text);
  }

  // Char spans [{pageIndex,start,end}] covered by text offsets [a,b) of a paragraph.
  function spansFor(paragraph, a, b) {
    const spans = [];
    for (const part of paragraph.parts) {
      const from = Math.max(a, part.offset), to = Math.min(b, part.offset + part.locs.length);
      let lo = Infinity, hi = -Infinity;
      for (let o = from; o < to; o++) { const ci = part.locs[o - part.offset]; if (ci != null) { lo = Math.min(lo, ci); hi = Math.max(hi, ci); } }
      if (hi >= lo) spans.push({ pageIndex: part.pageIndex, start: lo, end: hi });
    }
    return spans;
  }

  function buildReadingPlan(pages) {
    const sorted = (pages || []).filter((p) => p && p.chars && p.chars.length).sort((a, b) => a.pageIndex - b.pageIndex);
    const body = bodyFontSize(sorted);
    const paragraphs = joinAcrossPages(joinContinuations(mergeDropCaps(bodyParagraphs(sorted, body), body), body));
    const sentences = [];
    paragraphs.forEach((p, pi) => {
      p.index = pi;
      p.firstSentence = sentences.length;
      p.spans = spansFor(p, 0, p.text.length);
      for (const s of splitSentences(p.text)) sentences.push({ text: s.text, paragraph: pi, spans: spansFor(p, s.start, s.end) });
      p.lastSentence = sentences.length - 1;
    });
    return { body, paragraphs: paragraphs.filter((p) => p.lastSentence >= p.firstSentence), sentences };
  }
  // First paragraph that starts on or after a page (where reading begins).
  function firstParagraphFrom(plan, pageIndex) {
    const p = plan.paragraphs.find((x) => x.lastPage >= pageIndex);
    return p ? p.index : 0;
  }

  // ───────────────────────────── reader overlays ─────────────────────────────
  const LAYER = "nodus-read-layer";
  function readerDoc(reader) {
    try { const w = reader._internalReader._primaryView._iframeWindow; return (w.wrappedJSObject || w).document; } catch (e) { return null; }
  }
  function pageEl(doc, pageIndex) { return doc ? doc.querySelector('.page[data-page-number="' + (pageIndex + 1) + '"]') : null; }
  function layerFor(doc, pageIndex) {
    const page = pageEl(doc, pageIndex); if (!page) return null;
    let layer = page.querySelector(":scope > ." + LAYER);
    if (!layer) {
      layer = doc.createElement("div"); layer.className = LAYER;
      layer.style.cssText = "position:absolute;inset:0;z-index:7;pointer-events:none;";
      page.appendChild(layer);
    }
    return layer;
  }
  function pct(r, vb) {
    const W = (vb[2] - vb[0]) || 1, H = (vb[3] - vb[1]) || 1;
    return { left: (r[0] - vb[0]) / W * 100, top: (vb[3] - r[3]) / H * 100, width: (r[2] - r[0]) / W * 100, height: (r[3] - r[1]) / H * 100 };
  }
  // Highlight colours for the reader theme. Light themes (Original, Snow, Sepia)
  // use multiply like Zotero's own highlights; dark ones (Dark, Black) a light
  // lavender without blending. `custom` (#rrggbb from Settings) overrides the hue.
  function readingColors(scheme, custom) {
    const dark = scheme === "dark";
    const m = /^#?([0-9a-f]{6})$/i.exec(String(custom || ""));
    if (m) {
      const n = parseInt(m[1], 16), rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(",");
      return { sentence: "rgba(" + rgb + "," + (dark ? 0.5 : 0.38) + ")", paragraph: "rgba(" + rgb + "," + (dark ? 0.16 : 0.14) + ")", blend: dark ? "normal" : "multiply" };
    }
    // Without a custom colour the highlight follows the accent: the exact Nodus lavenders
    // for the default violet, the same treatment for any other accent.
    if (ACCENT === "124,58,237") {
      return dark
        ? { sentence: "rgba(196,181,253,0.42)", paragraph: "rgba(196,181,253,0.13)", blend: "normal" }
        : { sentence: "rgba(139,92,246,0.34)", paragraph: "rgba(167,139,250,0.16)", blend: "multiply" };
    }
    const light = ACCENT.split(",").map((c) => Math.round(Number(c) + (255 - Number(c)) * 0.55)).join(",");
    return dark
      ? { sentence: "rgba(" + light + ",0.42)", paragraph: "rgba(" + light + ",0.13)", blend: "normal" }
      : { sentence: "rgba(" + ACCENT + ",0.32)", paragraph: "rgba(" + ACCENT + ",0.13)", blend: "multiply" };
  }
  // Light or dark: the reader's own theme flag, else the page background.
  function readerScheme(pv) {
    try {
      if (pv && (pv._themeColorScheme === "dark" || pv._themeColorScheme === "light")) return pv._themeColorScheme;
      const bg = pv && pv._theme && pv._theme.background;
      const m = /^#?([0-9a-f]{6})$/i.exec(String(bg || ""));
      if (m) { const n = parseInt(m[1], 16); const l = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255); return l < 110 ? "dark" : "light"; }
    } catch (e) {}
    return "light";
  }
  // rangeRects / page data come from NodusHighlighter (shared reader math).
  function drawSpans(doc, pages, spans, cls, color, blend) {
    const NH = window.NodusHighlighter;
    for (const span of spans) {
      const page = pages[span.pageIndex]; const layer = layerFor(doc, span.pageIndex);
      if (!page || !layer) continue;
      for (const r of NH.rangeRects(page.chars, span.start, span.end)) {
        const p = pct(r, page.viewBox || [0, 0, 1, 1]);
        const d = doc.createElement("div"); d.className = cls;
        d.style.cssText = "position:absolute;border-radius:2px;mix-blend-mode:" + (blend || "multiply") + ";pointer-events:none;background:" + color + ";left:" + p.left + "%;top:" + p.top + "%;width:" + p.width + "%;height:" + p.height + "%;";
        layer.appendChild(d);
      }
    }
  }
  function clearClass(doc, cls) { if (doc) for (const n of Array.from(doc.querySelectorAll("." + cls))) n.remove(); }
  function highlight(doc, pages, plan, sentenceIndex, colors) {
    clearClass(doc, "nodus-read-para"); clearClass(doc, "nodus-read-sent");
    const s = plan.sentences[sentenceIndex]; if (!s) return;
    const c = colors || readingColors("light");
    drawSpans(doc, pages, plan.paragraphs.find((p) => p.index === s.paragraph).spans, "nodus-read-para", c.paragraph, c.blend);
    drawSpans(doc, pages, s.spans, "nodus-read-sent", c.sentence, c.blend);
  }
  // Whether a page is set in two columns: some paragraph starts in the left part
  // and another starts past the middle.
  function twoColumnPage(paragraphs, vb) {
    const W = (vb[2] - vb[0]) || 1;
    const lefts = paragraphs.map((p) => (p.left - vb[0]) / W).filter(Number.isFinite);
    return lefts.some((x) => x < 0.3) && lefts.some((x) => x > 0.48);
  }
  // Where a paragraph's speaker goes, in % of the page plus a px nudge. On a
  // two-column page every paragraph of the left column puts its speaker in the
  // left margin (never over the next column); everything else, right of the text.
  // The side is decided by the column, so the pieces of one column all line up.
  function speakerPosition(p, vb, twoColumns) {
    const W = (vb[2] - vb[0]) || 1, H = (vb[3] - vb[1]) || 1;
    const top = (vb[3] - p.top) / H * 100;
    const leftColumn = twoColumns === undefined
      ? Number.isFinite(p.right) && (p.right - vb[0]) < W * 0.55 && Number.isFinite(p.left)
      : !!twoColumns && Number.isFinite(p.left) && (p.left - vb[0]) < W * 0.45 && (p.right - vb[0]) < W * 0.62;
    if (leftColumn) return { left: Math.max(0, (p.left - vb[0]) / W * 100), top, dx: -30, side: "left" };
    return { left: Math.min(97, (p.right - vb[0]) / W * 100), top, dx: 8, side: "right" };
  }
  const SPEAKER = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/></svg>';
  // Lilac speaker in the right margin of each paragraph (on pages pdf.js has laid out).
  // Speakers closer than this (px) on the same side are pushed down.
  const SPEAKER_GAP = 26;
  function drawParagraphButtons(doc, pages, plan, label, onClick, activeParagraph) {
    const columns = new Map();
    const isTwoColumns = (pageIndex, vb) => {
      if (!columns.has(pageIndex)) columns.set(pageIndex, twoColumnPage(plan.paragraphs.filter((x) => x.pageIndex === pageIndex), vb));
      return columns.get(pageIndex);
    };
    for (const p of plan.paragraphs) {
      const first = p.spans[0]; if (!first) continue;
      const layer = layerFor(doc, first.pageIndex); const page = pages[first.pageIndex];
      if (!layer || !page) continue;
      const id = "nodus-read-btn-" + p.index;
      let btn = layer.querySelector('[data-nodus-para="' + p.index + '"]');
      if (!btn) {
        const vb = page.viewBox || [0, 0, 1, 1];
        btn = doc.createElement("button"); btn.id = id; btn.dataset.nodusPara = String(p.index);
        btn.type = "button"; btn.title = label; btn.setAttribute("aria-label", label);
        btn.innerHTML = SPEAKER;
        const pos = speakerPosition(p, vb, isTwoColumns(first.pageIndex, vb));
        const spots = layer._nodusSpots || (layer._nodusSpots = []);
        const pxPerPct = ((layer.getBoundingClientRect && layer.getBoundingClientRect().height) || 1000) / 100;
        for (let moved = true, guard = 0; moved && guard < 20; guard++) {
          moved = false;
          for (const s of spots) {
            if (s.side === pos.side && Math.abs(s.top - pos.top) * pxPerPct < SPEAKER_GAP) { pos.top = s.top + SPEAKER_GAP / pxPerPct; moved = true; }
          }
        }
        spots.push({ side: pos.side, top: pos.top });
        btn.style.cssText = "position:absolute;pointer-events:auto;cursor:pointer;width:22px;height:22px;padding:0;border:0;border-radius:6px;display:flex;align-items:center;justify-content:center;"
          + "background:" + accentA(0.10) + ";color:" + accentHex() + ";transform:translate(" + pos.dx + "px,-2px);left:" + pos.left + "%;top:" + pos.top + "%;";
        btn.addEventListener("mouseenter", () => { btn.style.background = accentA(0.22); });
        btn.addEventListener("mouseleave", () => { btn.style.background = p.index === btn._active ? accentA(0.28) : accentA(0.10); });
        btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); onClick(p.index); });
        layer.appendChild(btn);
      }
      btn._active = activeParagraph;
      btn.style.background = p.index === activeParagraph ? accentA(0.28) : accentA(0.10);
      btn.style.color = accentHex();
    }
  }
  function clearAll(doc) { if (doc) for (const n of Array.from(doc.querySelectorAll("." + LAYER))) n.remove(); }
  // Reader toolbar button state (created by bootstrap.js).
  function setToolbarState(reader, active, label) {
    const doc = (() => { try { return reader._iframeWindow.document; } catch (e) { return null; } })();
    const btn = doc && doc.getElementById("nodus-read-btn");
    if (!btn) return;
    btn.classList.toggle("active", !!active);
    const dark = (() => { try { return doc.defaultView.matchMedia("(prefers-color-scheme: dark)").matches; } catch (e) { return false; } })();
    btn.style.color = dark ? ACCENT_DARK_TEXT : accentHex();
    if (label) { btn.title = label; btn.setAttribute("aria-label", label); }
  }
  // Short notice inside the reader (the sidebar may be closed).
  function readerNotice(reader, text) {
    try {
      const doc = reader._iframeWindow.document;
      let box = doc.getElementById("nodus-read-notice");
      if (!box) {
        box = doc.createElement("div"); box.id = "nodus-read-notice";
        box.style.cssText = "position:fixed;top:44px;right:16px;z-index:9999;max-width:320px;padding:9px 12px;border-radius:8px;background:#1f2430;color:#fff;font:12px/1.4 -apple-system,system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.28);";
        doc.body.appendChild(box);
      }
      box.textContent = text; box.hidden = false; box.style.display = "block";
      clearTimeout(box._t); box._t = setTimeout(() => { box.style.display = "none"; }, 5000);
    } catch (e) {}
  }

  window.NodusPaperReader = {
    setAccent,
    // pure (tested)
    bodyFontSize, pageParagraphs, bodyParagraphs, joinAcrossPages, splitSentences, spansFor, buildReadingPlan, firstParagraphFrom, isReferencesHeading, readingColors, readerScheme, mergeDropCaps, speakerPosition, joinContinuations, twoColumnPage, headKey,
    // reader
    readerDoc, highlight, drawParagraphButtons, clearAll, setToolbarState, readerNotice,
  };
})();
