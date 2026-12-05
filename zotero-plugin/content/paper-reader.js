/* Nodus for Zotero — read the open PDF aloud with a Nodus voice. window.NodusPaperReader.
 *
 * Pure part (unit-tested): from the reader's structured chars (fontSize, rects,
 * line/paragraph breaks, ignorable line-end hyphens) build a reading plan of
 * body paragraphs and their sentences, each mapped back to char ranges:
 *  - body text = the document's dominant font size; smaller text (footnotes,
 *    captions) is skipped, and so are running heads, page numbers, superscript
 *    note markers and rotated margin stamps ("Downloaded by … at 05:33");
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
  let ACCENT = "204,41,54", ACCENT_DARK_TEXT = "#e37982";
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
  // Vertical text (rotation 90/270) is never body prose: journal stamps ("Downloaded
  // by [University] at 05:33 24 June 2016"), rotated margin notes and sideways labels
  // are drawn as text objects of their own. Zotero keeps the rotation on every char.
  const isVerticalChar = (ch) => {
    const rotation = Number(ch && ch.rotation) || 0;
    return rotation === 90 || rotation === 270;
  };

  // Dominant font size across pages, weighted by characters.
  function bodyFontSize(pages) {
    const counts = new Map();
    for (const page of pages || []) for (const ch of page.chars || []) {
      if (!ch || isVerticalChar(ch) || !ch.fontSize || !ch.c || /\s/.test(ch.c)) continue;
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
  // One-word headings misread by OCR ("BIBLIOCRAFÍA") still count: one letter off.
  const REFERENCE_WORDS = ["references", "bibliography", "referencias", "bibliografia", "bibliographie", "literaturverzeichnis"];
  function oneEditApart(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++edits > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
  }
  function isReferencesHeading(text) {
    const t = String(text || "").trim();
    if (t.length > 48) return false;
    if (REFERENCES_RE.test(t)) return true;
    const word = t.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/^\d+[.)]?\s*/, "").replace(/[.:]$/, "");
    return /^[a-z]{9,}$/.test(word) && REFERENCE_WORDS.some((w) => oneEditApart(word, w));
  }

  // ── Reading order inside a page ──
  // OCR sometimes cuts a line at a blank stretch and files the right-hand piece in
  // a block of its own, read after the whole column ("el agua parecía aparente-
  // / mente tranquil" … later "a, aunque la corriente…"). A line piece
  // that sits on the same baseline right after another one, in a column whose
  // neighbouring lines run across that gap, is the rest of that line: it is read
  // right after it. Two real columns never have a neighbouring line crossing the
  // gutter, so they are left alone.
  const HYPHEN_RE = /^[-‐‑¬\u00ad]$/;
  function charFlags(ch) { return { space: !!ch.spaceAfter, line: !!ch.lineBreakAfter, para: !!ch.paragraphBreakAfter, glue: false }; }
  function readingOrder(chars) {
    const lines = [];
    let cur = null;
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (!ch || isVerticalChar(ch)) continue;
      if (!cur) cur = { idx: [], left: Infinity, right: -Infinity, top: -Infinity, bottom: Infinity };
      cur.idx.push(i);
      if (ch.rect && ch.c && !/\s/.test(ch.c)) {
        const r = norm4(ch.rect);
        cur.left = Math.min(cur.left, r[0]); cur.right = Math.max(cur.right, r[2]);
        cur.top = Math.max(cur.top, r[3]); cur.bottom = Math.min(cur.bottom, r[1]);
      }
      if (ch.lineBreakAfter || ch.paragraphBreakAfter) { lines.push(cur); cur = null; }
    }
    if (cur) lines.push(cur);
    const plain = { order: null, flags: null };
    if (lines.length < 3) return plain;
    const ok = (l) => Number.isFinite(l.left) && l.top > l.bottom;
    const height = (l) => l.top - l.bottom;
    // Does a line near `a` in the sequence run across the gap between a and b,
    // covering most of both pieces? (OCR lines of one column can poke a little
    // into the next one; that is not a bridge.)
    const bridged = (ai, a, b, h) => {
      for (let k = Math.max(0, ai - 3); k <= Math.min(lines.length - 1, ai + 3); k++) {
        const n = lines[k];
        if (k === ai || n === b || !ok(n) || Math.abs(height(n) - h) > h * 0.4) continue;
        const dy = Math.abs((n.top + n.bottom) / 2 - (a.top + a.bottom) / 2);
        if (dy < h * 0.6 || dy > h * 2.8) continue;
        if (n.left <= (a.left + a.right) / 2 && n.right >= (b.left + b.right) / 2) return true;
      }
      return false;
    };
    // A piece with a wide line right above or below it in the sequence, starting
    // where it starts (not reaching back across the gap), is part of a column of
    // its own, not a stray piece of someone else's line.
    const inColumn = (bi, b, h) => {
      for (const k of [bi - 1, bi + 1]) {
        const n = lines[k];
        if (!n || !ok(n)) continue;
        const dy = Math.abs((n.top + n.bottom) / 2 - (b.top + b.bottom) / 2);
        const overlap = Math.min(n.right, b.right) - Math.max(n.left, b.left);
        if (dy >= h * 0.6 && dy <= h * 1.8 && n.left > b.left - h * 2 && overlap > (b.right - b.left) * 0.5 && (n.right - n.left) > (b.right - b.left) * 0.6) return true;
      }
      return false;
    };
    const tail = new Map(), host = new Map();
    lines.forEach((a, ai) => {
      if (!ok(a)) return;
      let best = null, bestGap = Infinity;
      for (let bi = 0; bi < lines.length; bi++) {
        const b = lines[bi];
        if (b === a || !ok(b) || host.has(b)) continue;
        const h = Math.min(height(a), height(b));
        if (Math.abs(height(a) - height(b)) > Math.max(height(a), height(b)) * 0.35) continue;
        const overlap = Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom);
        if (overlap < h * 0.6) continue;
        const gap = b.left - a.right;
        if (gap < -h * 0.3 || gap >= bestGap) continue;
        if (!bridged(ai, a, b, h) || inColumn(bi, b, h)) continue;
        best = b; bestGap = gap;
      }
      if (best) { tail.set(a, best); host.set(best, a); }
    });
    if (!tail.size) return plain;
    const order = [], flags = new Map(), done = new Set();
    const last = (l) => l.idx[l.idx.length - 1];
    lines.forEach((l, li) => {
      if (host.has(l)) {
        // The piece leaves its block: if it closed a paragraph, the line before it does now.
        const before = lines[li - 1];
        if (chars[last(l)].paragraphBreakAfter && before && !host.has(before) && !tail.has(before)) flags.set(last(before), Object.assign(flags.get(last(before)) || charFlags(chars[last(before)]), { para: true }));
        return;
      }
      const end = charFlags(chars[last(l)]);
      for (let x = l; x && !done.has(x); x = tail.get(x)) {
        done.add(x);
        for (const i of x.idx) order.push(i);
        const next = tail.get(x);
        if (next && !done.has(next)) {
          const h = Math.min(height(x), height(next));
          flags.set(last(x), { space: next.left - x.right > h * 0.2, line: false, para: false, glue: next.left - x.right <= h * 0.2 });
        } else {
          flags.set(last(x), end);
        }
      }
    });
    // Pieces no chain reached (a cycle guard) are read at the end, as before.
    for (const l of lines) if (!done.has(l) && host.has(l)) for (const i of l.idx) order.push(i);
    return { order, flags };
  }

  // One page → paragraphs with their text and a per-text-char map back to chars.
  function pageParagraphs(page, body) {
    const chars = page.chars || [];
    const out = [];
    const { order, flags } = readingOrder(chars);
    // With a plain reading order (few lines, no line pieces to re-chain) the vertical
    // chars are already skipped by readingOrder; keep them out of the fallback too.
    const seq = order || chars.map((_, i) => i).filter((i) => !isVerticalChar(chars[i]));
    const flagsOf = (i) => (flags && flags.get(i)) || charFlags(chars[i]);
    let cur = null;
    // lineLeft/lineRight: extent of the paragraph's last line (joinContinuations).
    // firstLineEnd/firstLineBottom/restTop: where the first line ends, so a running
    // head that OCR put in the same block as the text below can be cut off.
    const start = () => ({ pageIndex: page.pageIndex, text: "", locs: [], sizes: [], top: -Infinity, bottom: Infinity, left: Infinity, right: -Infinity, first: -1, last: -1, leadMarker: false, lineLeft: Infinity, lineRight: -Infinity, newLine: true, hyphenEnd: false, firstLineEnd: -1, firstLineBottom: Infinity, restTop: -Infinity });
    // An ignorable line-end hyphen was the last thing read: the word goes on in
    // whatever paragraph comes next.
    let hyphenPending = false;
    const flush = () => {
      if (cur && hyphenPending) cur.hyphenEnd = true;
      hyphenPending = false;
      if (cur && cur.text.trim()) {
        cur.text = cur.text.replace(/\s+$/, "");
        cur.locs.length = cur.text.length;
        cur.size = modeSize(cur.sizes);
        delete cur.sizes; delete cur.newLine;
        out.push(cur);
      }
      cur = null;
    };
    // The next character read after position `pos` is a lowercase letter.
    const nextIsLower = (pos) => {
      for (let k = pos + 1; k < seq.length; k++) {
        const c = chars[seq[k]] && String(chars[seq[k]].c != null ? chars[seq[k]].c : chars[seq[k]].u || "");
        if (!c || /^\s+$/.test(c)) continue;
        return /^\p{Ll}/u.test(c);
      }
      return false;
    };
    // Each line's type size (the commonest size of its letters) and vertical
    // extent, keyed by the position of its first char. Footnotes that OCR filed in
    // the same block as the text above them start a paragraph of their own: the
    // size changes between body and small text AND there is a clear vertical gap.
    // OCR sizes wobble from line to line, so the size alone proves nothing.
    const lineInfo = new Map();
    for (let pos = 0, from = 0, sizes = [], top = -Infinity, bottom = Infinity; pos < seq.length; pos++) {
      const ch = chars[seq[pos]];
      if (!ch) continue;
      if (ch.fontSize && /\p{L}/u.test(ch.c || "")) sizes.push(Number(ch.fontSize));
      if (ch.rect && (ch.c || "").trim()) { const r = norm4(ch.rect); top = Math.max(top, r[3]); bottom = Math.min(bottom, r[1]); }
      const f = flagsOf(seq[pos]);
      if (f.line || f.para || pos === seq.length - 1) {
        if (sizes.length && top > bottom) lineInfo.set(from, { size: modeSize(sizes), top, bottom });
        from = pos + 1; sizes = []; top = -Infinity; bottom = Infinity;
      }
    }
    const small = (size) => !!(body && size && size < body * 0.85);
    let prevLine = null;
    for (let pos = 0; pos < seq.length; pos++) {
      const i = seq[pos];
      const ch = chars[i];
      if (!ch) continue;
      const line = lineInfo.get(pos);
      if (line) {
        if (cur && cur.text.trim() && prevLine && small(line.size) !== small(prevLine.size) && prevLine.bottom - line.top > body * 0.8) flush();
        prevLine = line;
      }
      if (!cur) cur = start();
      const f = flagsOf(i);
      const size = Number(ch.fontSize) || 0;
      const c = String(ch.c != null ? ch.c : ch.u || "");
      // Superscript note markers: much smaller than the body text. One that opens
      // a paragraph marks it as a footnote ("¹ Alfaya, Javier, …").
      const marker = body && size && size < body * 0.75 && /^[0-9*†‡§¹²³⁴⁵⁶⁷⁸⁹⁰]+$/.test(ch.c || "");
      if (marker && !cur.text.trim()) cur.leadMarker = true;
      // Line-end hyphen of a split word ("Mun-" | "dial"): Zotero marks it ignorable,
      // but not always (OCR text); one before a lowercase letter on the next line
      // is dropped too, and the halves are joined. At a paragraph break it stays,
      // and the joins below glue the halves.
      const splitHyphen = !ch.ignorable && f.line && !f.para && HYPHEN_RE.test(c) && /\p{L}$/u.test(cur.text) && nextIsLower(pos);
      const skip = ch.ignorable || marker || splitHyphen;
      if (ch.ignorable && HYPHEN_RE.test(c)) hyphenPending = true;
      else if (!skip && c.trim()) hyphenPending = false;
      if (!skip) {
        for (let k = 0; k < c.length; k++) { cur.text += c[k]; cur.locs.push(i); }
        if (size) cur.sizes.push(size);
        if (ch.rect) {
          const r = norm4(ch.rect);
          cur.top = Math.max(cur.top, r[3]); cur.bottom = Math.min(cur.bottom, r[1]);
          cur.left = Math.min(cur.left, r[0]); cur.right = Math.max(cur.right, r[2]);
          if (cur.firstLineEnd >= 0) cur.restTop = Math.max(cur.restTop, r[3]);
          if (c.trim()) {
            if (cur.newLine) { cur.lineLeft = r[0]; cur.lineRight = r[2]; cur.newLine = false; }
            else { cur.lineLeft = Math.min(cur.lineLeft, r[0]); cur.lineRight = Math.max(cur.lineRight, r[2]); }
          }
        }
        if (cur.first < 0) cur.first = i;
        cur.last = i;
      }
      if (f.para) { flush(); continue; }
      if (f.line) {
        cur.newLine = true;
        if (cur.firstLineEnd < 0 && cur.text.trim()) { cur.firstLineEnd = cur.text.length; cur.firstLineBottom = cur.bottom; }
      }
      // A dropped note marker still ends its word ("diaria.¹ Las"); a dropped
      // line-end hyphen joins the two halves, so it adds no space.
      if (!ch.ignorable && !splitHyphen && !f.glue && (f.space || f.line) && cur.text && !/\s$/.test(cur.text)) { cur.text += " "; cur.locs.push(null); }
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
  // The first line of a paragraph, when it sits in the top band of the page.
  function topFirstLine(p, vb) {
    if (!(p.firstLineEnd > 0) || p.firstLineEnd >= p.text.length) return "";
    const height = (vb[3] - vb[1]) || 792;
    return p.firstLineBottom > vb[1] + height * 0.88 ? p.text.slice(0, p.firstLineEnd).trim() : "";
  }
  function repeatedHeads(perPage) {
    const seen = new Map();
    const note = (text, pageIndex) => {
      const key = headKey(text); if (key.length < 3) return;
      if (!seen.has(key)) seen.set(key, new Set());
      seen.get(key).add(pageIndex);
    };
    for (const { page, paras } of perPage) {
      const vb = page.viewBox || [0, 0, 612, 792];
      for (const p of paras) {
        const text = p.text.trim();
        if (text.length <= 140 && inHeadZone(p, vb)) note(text, page.pageIndex);
        const line = topFirstLine(p, vb);
        if (line && line.length <= 140) note(line, page.pageIndex);
      }
    }
    const out = new Set();
    for (const [key, set] of seen) if (set.size >= 2) out.add(key);
    return out;
  }
  // A running head OCR filed in the same block as the first lines of the page
  // ("REVISTA DE BOTÁNICA APLICADA 31 la floración del almendro…"): the first line goes
  // when it repeats on other pages, or is a short line in capitals with the page
  // number at one end.
  function withoutHeadLine(p, vb, heads) {
    const line = topFirstLine(p, vb);
    if (!line || line.length > 140) return p;
    const letters = line.replace(/[^\p{L}]/gu, "");
    const capitals = letters && letters.replace(/[^\p{Lu}]/gu, "").length / letters.length >= 0.7;
    const isHead = heads.has(headKey(line)) || (capitals && /^\d{1,4}\s+\S|\S\s+\d{1,4}$/.test(line) && !/[.!?:]$/.test(line));
    if (!isHead) return p;
    let cut = p.firstLineEnd;
    while (cut < p.text.length && /\s/.test(p.text[cut])) cut++;
    const locs = p.locs.slice(cut);
    const kept = locs.filter((x) => x != null);
    return Object.assign({}, p, {
      text: p.text.slice(cut), locs,
      top: Number.isFinite(p.restTop) ? p.restTop : p.top,
      first: kept.length ? kept.reduce((a, b) => Math.min(a, b), Infinity) : p.first,
      leadMarker: false, firstLineEnd: -1,
    });
  }
  // The text column(s) of each page: the extent of its full-size, multi-line body
  // paragraphs. Odd and even pages often have different margins, so a page with no
  // body paragraph of its own (a page of quotes) borrows from a page of the same parity.
  function bodyColumns(perPage, body) {
    const own = new Map();
    for (const { page, paras } of perPage) {
      own.set(page.pageIndex, paras.filter((p) => body && p.size >= body * 0.95 && p.size <= body * 1.25 && p.text.length >= 150 && p.right > p.left)
        .map((p) => ({ left: p.left, right: p.right })));
    }
    return (pageIndex) => {
      for (const d of [0, -2, 2, -4, 4]) { const c = own.get(pageIndex + d); if (c && c.length) return c; }
      return [];
    };
  }
  // A block quote: set a little smaller than the body, inset from the column on both
  // sides, two lines or more. Footnotes are just as small, but run the full width of
  // the column (at most their first line is indented); photo captions are one
  // centred line, or open with "Figure", "Table"…
  const CAPTION_RE = /^(fig(ure|ura)?|fig\.|tab(le|la)|imagen|image|l[áa]mina|plate|gr[áa]fico|chart|mapa|map|fuente|source)\b/i;
  function isBlockQuote(p, columns, body) {
    if (!body || !p.size || p.size < body * 0.75 || p.size >= body * 1.05) return false;
    if (!(p.right > p.left) || p.text.trim().length < 40 || CAPTION_RE.test(p.text.trim())) return false;
    const multiLine = (p.firstLineEnd > 0 && p.firstLineEnd < p.text.length) || p.top - p.bottom > p.size * 1.8;
    if (!multiLine) return false;
    const col = columns.filter((c) => p.left < c.right && p.right > c.left);
    if (!col.length) return false;
    const left = Math.min(...col.map((c) => c.left)), right = Math.max(...col.map((c) => c.right));
    const width = right - left;
    return p.left - left >= body * 1.8 && right - p.right >= body * 1.2 && p.right - p.left >= width * 0.5;
  }
  function bodyParagraphs(pages, body) {
    const kept = [];
    let keptChars = 0;
    const perPage = pages.map((page) => ({ page, paras: pageParagraphs(page, body) }));
    const heads = perPage.length > 1 ? repeatedHeads(perPage) : new Set();
    const columnsOf = bodyColumns(perPage, body);
    for (const { page, paras } of perPage) {
      const vb = page.viewBox || [0, 0, 612, 792];
      const height = (vb[3] - vb[1]) || 792;
      const columns = columnsOf(page.pageIndex);
      for (const raw of paras) {
        const p = withoutHeadLine(raw, vb, heads);
        const text = p.text.trim();
        // Vertical text an OCR text layer lost the rotation for, split into one-character
        // lines ("D / o / w / n…"): a block six times taller than wide is a margin stamp,
        // never body prose.
        const width = p.right - p.left;
        const tall = p.top - p.bottom;
        if (Number.isFinite(width) && width > 0 && tall > width * 6 && tall > height * 0.2) continue;
        // The heading alone, or, once body text has been read (not on a cover page
        // such as JSTOR's "REFERENCES / Linked references are available…"), as the
        // first line of a block OCR merged with the first entries ("BIBLIOGRAFÍA" +
        // "ALBURQUERQUE, L. (2006)…").
        if (isReferencesHeading(text)) return kept;
        if (p.firstLineEnd > 0 && keptChars > 2000 && isReferencesHeading(p.text.slice(0, p.firstLineEnd))) return kept;
        if (/^[\divxlcIVXLC.\s–-]+$/.test(text)) continue;
        // Indented quotations are read, though set smaller than the body.
        const quote = !p.leadMarker && isBlockQuote(p, columns, body);
        if (!quote && body && p.size && p.size < body * 0.9) continue;
        // Footnotes: in the lower half of the page and either a little smaller than
        // the body (some journals set them only ~5% smaller) or opening with a note
        // marker ("¹ …", or "1 …" in a smaller size).
        const lowerHalf = p.top < vb[1] + height * 0.5;
        const slightlySmaller = body && p.size && p.size < body * 0.97;
        const opensWithNote = p.leadMarker || (/^(\d{1,3}|[*†‡§])[\s.)]/.test(text) && slightlySmaller);
        if (!quote && lowerHalf && (slightlySmaller || opensWithNote)) continue;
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
        keptChars += p.text.length;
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

  // A word split at the end of a piece ("Mun-" | "dial…") whose hyphen survived,
  // or was dropped right at the break: the halves join with no space or hyphen.
  const OPEN_END = /[.!?:»”"')\]]$/;
  function splitWordEnd(prev, p) {
    return (prev.hyphenEnd || /\p{L}[-‐‑¬\u00ad]$/u.test(prev.text)) && /^\p{Ll}/u.test(p.text);
  }
  // prev's text and locs without a trailing hyphen.
  function dropTrailingHyphen(text, locs) {
    if (!/[-‐‑¬\u00ad]$/.test(text)) return { text, locs };
    return { text: text.slice(0, -1), locs: locs.slice(0, -1) };
  }

  // Zotero's structured text sometimes ends a paragraph in the middle of a line
  // run ("… del Estado. Por" | "ello, este artículo…"), often around italics. A
  // piece that starts in lowercase, right below the previous one, in the same
  // column, after a piece with no closing punctuation, is the same paragraph.
  // So is one that starts in capitals or digits ("… pintado por Elena" | "Varga
  // Soto en 1871") when the previous piece ends on a full line (its last line
  // reaches the column's right edge, so the text wrapped) and the next line sits
  // at the usual line spacing: a heading never fills its line.
  function joinContinuations(paragraphs, body) {
    const out = [];
    for (const p of paragraphs) {
      const prev = out[out.length - 1];
      if (prev && prev.pageIndex === p.pageIndex && !OPEN_END.test(prev.text)) {
        const size = prev.size || body || 10;
        const gap = prev.bottom - p.top;
        const sameColumn = p.left < prev.right && p.right > prev.left;
        const lower = /^[a-záéíóúüñàèìòùçäöß]/.test(p.text);
        const wrapped = !lower && prev.text.length >= 40 && Number.isFinite(prev.lineRight)
          && prev.lineRight >= Math.max(prev.right, p.right) - size * 1.5
          && (!p.size || Math.abs(p.size - size) <= size * 0.15)
          && /^[\p{Lu}\p{N}(«“"¿¡—–]/u.test(p.text);
        if (sameColumn && gap > -size && (lower ? gap < size * 2.5 : wrapped && gap < size * 0.9)) {
          const glue = splitWordEnd(prev, p);
          const head = glue ? dropTrailingHyphen(prev.text, prev.locs) : { text: prev.text + " ", locs: prev.locs.concat([null]) };
          out[out.length - 1] = Object.assign({}, prev, {
            text: head.text + p.text, locs: head.locs.concat(p.locs),
            top: Math.max(prev.top, p.top), bottom: Math.min(prev.bottom, p.bottom),
            left: Math.min(prev.left, p.left), right: Math.max(prev.right, p.right),
            first: Math.min(prev.first, p.first), last: Math.max(prev.last, p.last),
            lineLeft: p.lineLeft, lineRight: p.lineRight, hyphenEnd: !!p.hyphenEnd,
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
        && !OPEN_END.test(prev.text) && /^[a-záéíóúüñàèìòùçäöß(«“"]/.test(p.text)) {
        if (splitWordEnd(prev, p)) {
          const tailPart = prev.parts[prev.parts.length - 1];
          if (/[-‐‑¬\u00ad]$/.test(prev.text) && tailPart.locs.length && tailPart.offset + tailPart.locs.length === prev.text.length) {
            tailPart.locs = tailPart.locs.slice(0, -1);
            prev.text = prev.text.slice(0, -1);
          }
          prev.parts.push({ pageIndex: p.pageIndex, offset: prev.text.length, locs: p.locs, first: p.first, last: p.last });
          prev.text += p.text;
        } else {
          prev.parts.push({ pageIndex: p.pageIndex, offset: prev.text.length + 1, locs: p.locs, first: p.first, last: p.last });
          prev.text += " " + p.text;
        }
        prev.lastPage = p.pageIndex;
        prev.hyphenEnd = !!p.hyphenEnd;
        continue;
      }
      out.push({ pageIndex: p.pageIndex, lastPage: p.pageIndex, text: p.text, top: p.top, left: p.left, right: p.right, size: p.size, hyphenEnd: !!p.hyphenEnd, parts: [{ pageIndex: p.pageIndex, offset: 0, locs: p.locs, first: p.first, last: p.last }] });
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
  // A run of chars is cut where the reading jumps (a line piece read out of the
  // PDF's order, a dropped running head), so the highlight never covers the chars
  // in between; a few skipped chars (note markers, line-end hyphens) do not cut it.
  const SPAN_SKIP = 6;
  function spansFor(paragraph, a, b) {
    const spans = [];
    for (const part of paragraph.parts) {
      const from = Math.max(a, part.offset), to = Math.min(b, part.offset + part.locs.length);
      let lo = Infinity, hi = -Infinity;
      for (let o = from; o < to; o++) {
        const ci = part.locs[o - part.offset];
        if (ci == null) continue;
        if (hi >= lo && (ci < lo || ci > hi + SPAN_SKIP)) { spans.push({ pageIndex: part.pageIndex, start: lo, end: hi }); lo = Infinity; hi = -Infinity; }
        lo = Math.min(lo, ci); hi = Math.max(hi, ci);
      }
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

  // ───────────────────────────── pure: speech text ─────────────────────────────
  // What the voice is sent; the highlight keeps the page's own text.
  //  - Roman numerals of centuries and millennia are read as numbers in Spanish:
  //    "siglo XIX" → "siglo diecinueve", "s. xvii" (small caps) → "siglo
  //    diecisiete", "siglos XVI-XVIII" → "siglos dieciséis al dieciocho",
  //    "finales del XIX", "III milenio" → "tercer milenio". Engines otherwise spell
  //    them as letters or as a word ("six"). OCR often misreads small-caps
  //    numerals ("xıx", "xIx", "xrK", "xXx"): after "siglo" they are read as the
  //    century they can only be.
  //  - A few OCR misreadings that can only be one thing: "cl" for "el", "l859"
  //    for "1859", "lnés" for "Inés", a dotless "ı", "vecinos,se".
  const ROMAN_FORM = /^M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/;
  const ROMAN_DIGIT = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  function romanValue(token) {
    const tok = String(token || "");
    if (!tok || (tok !== tok.toUpperCase() && tok !== tok.toLowerCase())) return 0;
    const t = tok.toUpperCase();
    if (!ROMAN_FORM.test(t)) return 0;
    let n = 0;
    for (let i = 0; i < t.length; i++) { const a = ROMAN_DIGIT[t[i]], b = ROMAN_DIGIT[t[i + 1]] || 0; n += a < b ? -a : a; }
    return n;
  }
  const ES_UNITS = ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte", "veintiuno", "veintidós", "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve"];
  const ES_ORDINALS = ["", "primero", "segundo", "tercero", "cuarto", "quinto", "sexto", "séptimo", "octavo", "noveno", "décimo"];
  // Centuries up to the tenth are said as ordinals ("siglo quinto"), later ones as cardinals.
  const spanishCentury = (n) => (n <= 10 ? ES_ORDINALS[n] : ES_UNITS[n]);
  const MAX_CENTURY = 21;
  // A numeral after "siglo", "s.", "finales del"…, read through OCR slips: ı, í, l,
  // 1, |, ! and r stand for i, k for x, and case is mixed. Only i, v and x can be
  // left, the value must be a century (I–XXI), and a numeral that is one stray
  // letter too long ("xxx" for small-caps "xx") loses it. A lone small letter, or
  // a token with no letter at all ("siglo 11"), is not a numeral.
  function centuryValue(token) {
    const tok = String(token || "");
    if (!/\p{L}/u.test(tok)) return 0;
    if (tok.length === 1 && !/^[IVX]$/.test(tok)) return 0;
    const t = tok.replace(/[ıíìlL1|!rR]/g, "i").replace(/[kK]/g, "x").toLowerCase();
    if (!/^[ivx]+$/.test(t)) return 0;
    const ok = (x) => { const n = romanValue(x); return n >= 1 && n <= MAX_CENTURY ? n : 0; };
    const direct = ok(t);
    if (direct) return direct;
    if (t.length < 3) return 0;
    for (let i = 0; i < t.length; i++) { const n = ok(t.slice(0, i) + t.slice(i + 1)); if (n) return n; }
    return 0;
  }
  function centuryWord(token) { const n = centuryValue(token); return n ? spanishCentury(n) : null; }
  const CENTURY_TOKEN = "[IVXivxıíìlL1|!rRkK]+";
  const ROMAN_TOKEN = "(?:[IVXLCDM]+|[ivxlcdm]+)";
  const CENTURY_SEP = "(?:\\s*[,/\\-–—]\\s*|\\s+(?:y|e|o|u|al|a)\\s+)";
  const CENTURY_LIST_RE = new RegExp("(?<![\\p{L}\\p{N}])(siglos?|centurias?|ss?\\.)(\\s+)(" + CENTURY_TOKEN + "(?:" + CENTURY_SEP + CENTURY_TOKEN + ")*)(?![\\p{L}\\p{N}_])", "giu");
  const CENTURY_PHRASE_RE = new RegExp("(?<![\\p{L}\\p{N}])((?:finales|principios|mediados|comienzos|fines|inicios)\\s+del?\\s+)(" + CENTURY_TOKEN + ")(?![\\p{L}\\p{N}])", "giu");
  const MILLENNIUM_RE = new RegExp("(?<![\\p{L}\\p{N}])(" + ROMAN_TOKEN + ")(\\s+milenios?)(?![\\p{L}\\p{N}])", "gu");
  const MILLENNIUM_ORDINALS = ["", "primer", "segundo", "tercer", "cuarto", "quinto", "sexto", "séptimo", "octavo", "noveno", "décimo"];
  function speakCenturies(text) {
    let out = String(text || "");
    out = out.replace(CENTURY_LIST_RE, (whole, word, space, list) => {
      const pieces = list.split(new RegExp("(" + CENTURY_SEP + ")", "i"));
      // Numerals are said one by one; at the first that is not a century ("siglo
      // XX a mi juicio") the rest stays as written.
      let spoken = "";
      for (let i = 0; i < pieces.length; i += 2) {
        const said = centuryWord(pieces[i]);
        if (!said) {
          if (i === 0) return whole;
          spoken += pieces.slice(i - 1).join("");
          break;
        }
        if (i) spoken += /[-–—/]/.test(pieces[i - 1]) ? " al " : pieces[i - 1];
        spoken += said;
      }
      const noun = /^ss\./i.test(word) ? "siglos" : /^s\./i.test(word) ? "siglo" : word;
      return noun + space + spoken;
    });
    out = out.replace(CENTURY_PHRASE_RE, (whole, lead, token) => { const said = centuryWord(token); return said ? lead + said : whole; });
    out = out.replace(MILLENNIUM_RE, (whole, token, rest) => {
      const n = romanValue(token);
      return n && n <= 10 && token === token.toUpperCase() ? MILLENNIUM_ORDINALS[n] + rest : whole;
    });
    return out;
  }
  // OCR misreadings with a single possible reading. Turkish text keeps its "ı".
  function fixOcrSlips(text) {
    let out = String(text || "");
    if (!/[ğşĞŞİ]/.test(out)) out = out.replace(/ı/g, "i");
    return out
      // "cl" is no word; after a number it is centilitres ("Cl", chlorine, stays).
      .replace(/(?<![\p{L}\p{N}])(?<!\p{N}\s{0,2})cl(?=\s+\p{L})/gu, "el")
      // A year or number with l or I for 1: "l859", "19l3".
      .replace(/(?<![\p{L}\p{N}])(?=[\dlI]*\d)(?=[\dlI]*[lI])[\dlI]{3,4}(?![\p{L}\p{N}])/gu, (m) => m.replace(/[lI]/g, "1"))
      // No word starts with l and a consonant other than l: "lnés", "ltinerario".
      .replace(/(?<![\p{L}\p{M}\p{N}])l(?=[bcdfghjkmnpqrstvwxzñ]\p{Ll}{2})/gu, "I")
      // A comma glued to the next word: "vecinos,se", "Arroyo,Molino".
      .replace(/(\p{L}),(?=\p{L})/gu, "$1, ");
  }
  function speechText(text) {
    return speakCenturies(fixOcrSlips(text));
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
    bodyFontSize, pageParagraphs, bodyParagraphs, joinAcrossPages, splitSentences, spansFor, buildReadingPlan, firstParagraphFrom, isReferencesHeading, readingColors, readerScheme, mergeDropCaps, speakerPosition, joinContinuations, twoColumnPage, headKey, speechText, romanValue, centuryValue,
    // reader
    readerDoc, highlight, drawParagraphButtons, clearAll, setToolbarState, readerNotice,
  };
})();
