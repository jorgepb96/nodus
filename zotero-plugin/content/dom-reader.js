/* Nodus for Zotero — read EPUB and HTML snapshots aloud.
 *
 * window.NodusDomReader. The PDF reader works on pdf.js characters
 * (paper-reader.js); EPUB and snapshot views are DOM documents, so this module
 * builds the same kind of reading plan from their text:
 *  - paragraphs are the text of each block element (p, li, headings…), in order;
 *  - sentences come from NodusPaperReader.splitSentences, mapped back to DOM
 *    ranges (start/end text node and offset);
 *  - notes, page breaks and asides are skipped, also notes left inline without
 *    markup by converted books (inlineNotes); reading stops at a references or
 *    bibliography heading.
 * In the reader it highlights the sentence and its paragraph (CSS Custom
 * Highlights when the engine has them, otherwise a fixed overlay), keeps the
 * sentence in view through the view's own navigation, draws a speaker next to
 * visible paragraphs, and turns a sentence into a Zotero highlight with the
 * view's getAnnotationFromRange. Nothing is inserted into the book's DOM.
 */
(function () {
  "use strict";

  // Accent colour of the plugin ("r,g,b"), set by the sidebar from Settings → General.
  let ACCENT = "204,41,54";
  function setAccent(rgb) { if (/^\d{1,3},\d{1,3},\d{1,3}$/.test(String(rgb))) ACCENT = String(rgb); }
  const accentA = (alpha) => "rgba(" + ACCENT + "," + alpha + ")";
  const accentHex = () => "#" + ACCENT.split(",").map((n) => Number(n).toString(16).padStart(2, "0")).join("");

  const BLOCK_TAGS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "BLOCKQUOTE", "DD", "DT", "FIGCAPTION", "PRE", "TD", "TH", "CAPTION"]);
  const CONTAINER_TAGS = new Set(["DIV", "SECTION", "ARTICLE", "MAIN", "BODY", "HEADER", "FOOTER"]);
  const WRAPPER_TAGS = new Set(["BODY", "REPLACED-BODY", "SECTION", "ARTICLE", "MAIN"]);
  const INLINE_TAGS = new Set(["A", "ABBR", "B", "BDI", "BDO", "CITE", "CODE", "DATA", "DFN", "EM", "I", "KBD", "MARK", "Q", "S", "SAMP", "SMALL", "STRONG", "SUB", "SUP", "TIME", "U", "VAR", "WBR", "BR", "IMG", "FONT"]);
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "NAV", "ASIDE", "SUP", "RT", "RP", "TEMPLATE", "SVG", "MATH", "BUTTON", "SELECT", "TEXTAREA"]);
  const SKIP_TYPES = /\b(footnote|endnote|endnotes|rearnote|rearnotes|noteref|pagebreak|annoref|toc|landmarks|page-list)\b/i;
  const SKIP_ROLES = /\bdoc-(footnote|endnote|endnotes|noteref|pagebreak|toc|pagelist)\b/i;

  // The element's own name: EPUB sections are XHTML, where tagName can carry a prefix
  // or keep its case; localName is the plain element name.
  const nameOf = (e) => String((e && (e.localName || e.tagName)) || "").replace(/^.*:/, "").toUpperCase();
  function isSkipped(el, extra, notes) {
    for (let e = el; e && e.nodeType === 1; e = e.parentNode) {
      if (notes && notes.elements.has(e)) return true;
      if (extra && e.matches) { try { if (e.matches(extra)) return true; } catch (x) {} }
      if (SKIP_TAGS.has(nameOf(e))) return true;
      const type = (e.getAttribute && (e.getAttribute("epub:type") || e.getAttributeNS && e.getAttributeNS("http://www.idpf.org/2007/ops", "type"))) || "";
      const role = (e.getAttribute && e.getAttribute("role")) || "";
      if (type && SKIP_TYPES.test(type)) return true;
      if (role && SKIP_ROLES.test(role)) return true;
      if (e.hidden || (e.getAttribute && e.getAttribute("aria-hidden") === "true")) return true;
      if (e.classList && (e.classList.contains("nodus-read-layer") || e.classList.contains("footnote") || e.classList.contains("footnotes"))) return true;
    }
    return false;
  }
  // ───────────── notes without markup
  // Converted books (Calibre and the like) often keep the printed page's notes
  // inline, between the paragraphs, with no epub:type or class saying so:
  //   <p><span class="c8"><span class="c9"><sup>66</sup> Tras la toma…<br/><sup>67</sup> …</span></span></p>
  // A note starts with its marker (a superscript number or symbol, or a short link
  // back to its call) before any other text of its block, and has text after it.
  // The wrappers of those starts give the notes' styling away: when most elements
  // with a class are note starts, the rest of them are the continuations of notes
  // cut by a page break of the printed edition, and they are skipped too.
  const NOTE_MARK = /^\s*[([]?\s*(\d{1,4}|[*\u2020\u2021\u00a7\u00b6]{1,3}|[ivxlc]{1,6})(?![\p{L}])\s*[)\].]?/iu;
  const NOTE_CLASS = /(^|[\s_-])(foot-?notes?|end-?notes?|notas?|notas?-?(al-?)?pie|notapie|fn|ftn|rearnotes?)($|[\s_-]|\d)/i;
  const NOTE_ID = /^(fn|ftn|footnote|endnote|nota|note)[-_.]?\d+$/i;
  const textOf = (n) => String((n && n.textContent) || "");
  const letters = (t) => String(t).replace(/[^\p{L}\p{N}]/gu, "").length;
  function isNoteMarker(el) {
    const tag = nameOf(el);
    const text = textOf(el).trim();
    if (!text) return false;
    // "11.- …" is a numbered list item, not a note.
    if (tag === "SUP") return NOTE_MARK.test(text) && !/^\s*\d+\s*[.)]\s*[-\u2013\u2014]/.test(text);
    // <a href="#ref3">3</a>. text — a short link back to the call.
    const href = (el.getAttribute && el.getAttribute("href")) || "";
    return tag === "A" && /#/.test(href) && text.length <= 5 && NOTE_MARK.test(text) && !text.replace(NOTE_MARK, "").trim();
  }
  // Whether nothing but whitespace comes before `node` inside `container`.
  function startsWith(container, node) {
    const doc = container.ownerDocument;
    const walker = doc.createTreeWalker(container, 4 /* SHOW_TEXT */);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      if (node === t || node.contains(t)) return true;
      if ((t.nodeValue || "").replace(/[\s\u200b\u00a0]/g, "")) return false;
    }
    return false;
  }
  const signature = (e) => {
    const cls = String((e.getAttribute && e.getAttribute("class")) || "").trim().split(/\s+/).filter(Boolean).sort().join(".");
    return cls ? nameOf(e) + "." + cls : "";
  };
  const isWrapper = (e) => !e || e.nodeType !== 1 || WRAPPER_TAGS.has(nameOf(e)) || (e.classList && e.classList.contains("section-container"));
  const isBlockish = (e) => !!e && e.nodeType === 1 && (BLOCK_TAGS.has(nameOf(e)) || CONTAINER_TAGS.has(nameOf(e)));
  // The nearest block-like ancestor of `node` inside `top` (or `top` itself).
  function blockIn(top, node) {
    for (let e = node.nodeType === 1 ? node : node.parentNode; e && e !== top; e = e.parentNode) if (isBlockish(e)) return e;
    return top;
  }
  // Whether `marker` opens a line of `top`: nothing but whitespace between it and
  // a <br> ("br") or the end of an earlier block ("block"). Null when text precedes it.
  function lineOpening(top, marker) {
    const doc = top.ownerDocument;
    const walker = doc.createTreeWalker(top, 1 | 4);
    let seen = false, how = "start", last = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const blk = blockIn(top, n);
      if (last && blk !== last) { seen = false; how = "block"; }
      if (n === marker) return seen ? null : how;
      if (n.nodeType === 1) { if (nameOf(n) === "BR") { seen = false; how = "br"; } continue; }
      last = blk;
      if (!isSkipped(n.parentNode) && (n.nodeValue || "").replace(/[\s\u200b\u00a0]/g, "")) seen = true;
    }
    return null;
  }
  // Text nodes of `container` from `start` (included) to its end.
  function nodesFrom(container, start) {
    const out = [];
    const walker = container.ownerDocument.createTreeWalker(container, 4);
    let on = false;
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      if (!on && (start === t || start.contains(t) || (start.compareDocumentPosition(t) & 4))) on = true;
      if (on) out.push(t);
    }
    return out;
  }
  // Whether `el` starts a line: nothing but whitespace between it and the start
  // of its block, a <br> or an earlier block.
  function opensLine(el) {
    for (let e = el; e && !isWrapper(e); e = e.parentNode) {
      for (let prev = e.previousSibling; prev; prev = prev.previousSibling) {
        if (prev.nodeType === 3) { if ((prev.nodeValue || "").replace(/[\s\u200b\u00a0]/g, "")) return false; continue; }
        if (prev.nodeType !== 1) continue;
        if (nameOf(prev) === "BR" || isBlockish(prev)) return true;
        if (textOf(prev).replace(/[\s\u200b\u00a0]/g, "")) return false;
      }
      if (isBlockish(e.parentNode)) return true;
    }
    return true;
  }
  function inlineNotes(root) {
    const notes = { elements: new Set(), nodes: new Set() };
    if (!root || !root.querySelectorAll) return notes;
    const starts = new Map(); // signature → note starts wearing it
    const learn = (marker, top) => {
      for (let e = marker.parentNode; e && e.nodeType === 1; e = e.parentNode) {
        const sig = signature(e);
        if (sig) starts.set(sig, (starts.get(sig) || 0) + 1);
        if (e === top) break;
      }
    };
    const markLetters = (marker) => letters((textOf(marker).match(NOTE_MARK) || [""])[0]);
    const isEdge = (e) => !e || e === root || isWrapper(e);
    for (const marker of root.querySelectorAll("sup, a[href*='#']")) {
      if (!isNoteMarker(marker)) continue;
      // In a paragraph: a note when the marker opens it, or opens a line after a
      // <br> (the next note of a block of notes, whose first line may be the end
      // of a note cut by a page break of the printed edition).
      let para = null;
      for (let e = marker.parentNode; !isEdge(e); e = e.parentNode) { if (BLOCK_TAGS.has(nameOf(e))) { para = e; break; } if (isBlockish(e)) break; }
      if (para) {
        const how = startsWith(para, marker) ? "start" : lineOpening(para, marker);
        if (how !== "start" && how !== "br") continue;
        if (letters(textOf(para)) - markLetters(marker) < 4) continue;
        notes.elements.add(para);
        if (how === "start") learn(marker, para);
        continue;
      }
      // Loose in a container (converted books wrap notes and text alike in divs):
      // only the inline run the marker opens, up to the next block, is the note.
      let run = marker;
      while (run.parentNode && !isEdge(run.parentNode) && !isBlockish(run.parentNode)) run = run.parentNode;
      const how = startsWith(run, marker) ? "start" : lineOpening(run, marker);
      if (how !== "start" && how !== "br") continue;
      if (how === "start") {
        let prev = run.previousSibling;
        while (prev && (prev.nodeType === 8 || (prev.nodeType === 3 && !(prev.nodeValue || "").trim()))) prev = prev.previousSibling;
        if (prev && !(prev.nodeType === 1 && (isBlockish(prev) || nameOf(prev) === "BR"))) continue;
      }
      const texts = nodesFrom(run, marker);
      for (let sib = run.nextSibling; sib && !(sib.nodeType === 1 && isBlockish(sib)); sib = sib.nextSibling) {
        if (sib.nodeType === 3) texts.push(sib);
        else if (sib.nodeType === 1) texts.push(...nodesFrom(sib, sib));
      }
      if (letters(texts.map((t) => t.nodeValue || "").join("")) - markLetters(marker) < 4) continue;
      for (const t of texts) notes.nodes.add(t);
      if (how === "start" && run !== marker) learn(marker, run);
    }
    // Explicit names that say "note" (class or id), without epub:type.
    for (const el of root.querySelectorAll("[class], [id]")) {
      const cls = (el.getAttribute("class") || ""), id = (el.getAttribute("id") || "");
      if ((cls && NOTE_CLASS.test(cls)) || (id && NOTE_ID.test(id) && !INLINE_TAGS.has(nameOf(el)))) {
        if (letters(textOf(el)) >= 4) notes.elements.add(el);
      }
    }
    if (!starts.size) return notes;
    // Styling learned from the starts: most elements wearing it open a note.
    const totals = new Map();
    for (const el of root.querySelectorAll("[class]")) {
      const sig = signature(el);
      if (starts.has(sig) && letters(textOf(el))) totals.set(sig, (totals.get(sig) || 0) + 1);
    }
    const learned = new Set();
    for (const [sig, n] of starts) {
      const total = totals.get(sig) || n;
      if (n >= 2 && n / total >= 0.6) learned.add(sig);
    }
    if (learned.size) {
      // Only where a note could resume: at the start of a line (the same class in
      // the middle of a sentence is the book's text: converters reuse classes), and
      // after the page's text, not after its notes (there the text resumes).
      const inNote = (node) => {
        if (notes.nodes.has(node)) return true;
        for (let e = node.parentNode; e && e !== root; e = e.parentNode) if (notes.elements.has(e)) return true;
        return false;
      };
      const afterNotes = (el) => {
        for (let e = el; e && e !== root && !isWrapper(e); e = e.parentNode) {
          for (let prev = e.previousSibling; prev; prev = prev.previousSibling) {
            if (prev.nodeType === 3 && (prev.nodeValue || "").replace(/[\s\u200b\u00a0]/g, "")) return inNote(prev);
            if (prev.nodeType !== 1 || !textOf(prev).replace(/[\s\u200b\u00a0]/g, "")) continue;
            const walker = prev.ownerDocument.createTreeWalker(prev, 4);
            let last = null;
            for (let t = walker.nextNode(); t; t = walker.nextNode()) if ((t.nodeValue || "").replace(/[\s\u200b\u00a0]/g, "")) last = t;
            return !!last && (notes.elements.has(prev) || inNote(last));
          }
        }
        return false;
      };
      for (const el of root.querySelectorAll("[class]")) {
        if (CONTAINER_TAGS.has(nameOf(el)) || !learned.has(signature(el)) || !opensLine(el) || afterNotes(el)) continue;
        notes.elements.add(el);
      }
    }
    return notes;
  }

  // The block a text node belongs to: the nearest paragraph-like element, else its
  // nearest container (a div of loose text is one paragraph).
  // On screen, the browser knows what is a block: a heading styled as a <span> or a
  // paragraph in a custom element still has display:block. Cached per element.
  let displayCache = new WeakMap();
  function displayOf(e) {
    if (displayCache.has(e)) return displayCache.get(e);
    let d = "";
    try { if (e.isConnected) d = String(e.ownerDocument.defaultView.getComputedStyle(e).display || ""); } catch (x) {}
    displayCache.set(e, d);
    return d;
  }
  function blockOf(node) {
    let fallback = null;
    for (let e = node.parentNode; e && e.nodeType === 1; e = e.parentNode) {
      if (e.classList && e.classList.contains("section-container")) break;
      const tag = nameOf(e);
      if (BLOCK_TAGS.has(tag)) return e;
      const d = displayOf(e);
      if (d && !/^(inline|contents|ruby|none)/.test(d)) return e;
      // Off screen there are no computed styles: a direct child of the chapter's body
      // (or of a plain wrapper) is a paragraph, unless it is inline formatting.
      if (!d && !INLINE_TAGS.has(tag)) {
        const parent = e.parentNode;
        const pname = parent && parent.nodeType === 1 ? nameOf(parent) : "";
        if (parent && (WRAPPER_TAGS.has(pname) || (parent.classList && parent.classList.contains("section-container")))) return e;
      }
      if (!fallback && CONTAINER_TAGS.has(tag)) fallback = e;
    }
    return fallback || node.parentNode;
  }

  // Paragraphs of one root: [{ block, text, map }] where map[i] = [textNode, offset]
  // for each character of text (spaces collapsed, text trimmed).
  function rootParagraphs(root, extraSkip, includesNode, skipNotes) {
    const doc = root.ownerDocument;
    const notes = skipNotes ? inlineNotes(root) : null;
    const out = [];
    const walker = doc.createTreeWalker(root, 4 /* SHOW_TEXT */);
    let cur = null;
    const flush = () => {
      if (!cur) return;
      // Trim the end.
      while (cur.text.length && /\s/.test(cur.text[cur.text.length - 1])) { cur.text = cur.text.slice(0, -1); cur.map.pop(); }
      if (cur.text.replace(/[\s\u200b]/g, "").length) out.push(cur);
      cur = null;
    };
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const value = n.nodeValue || "";
      if (!value.trim() && (!cur || /\s$/.test(cur.text) || !cur.text)) continue;
      if ((includesNode && !includesNode(n)) || (notes && notes.nodes.has(n)) || isSkipped(n.parentNode, extraSkip, notes)) continue;
      const block = blockOf(n);
      if (!cur || cur.block !== block) { flush(); cur = { block, text: "", map: [] }; }
      for (let i = 0; i < value.length; i++) {
        const ch = value[i];
        if (/\s/.test(ch)) {
          if (!cur.text.length || /\s$/.test(cur.text)) continue;
          cur.text += " "; cur.map.push([n, i]);
        } else {
          // A skipped element (a citation chip, a note mark) leaves "word ." behind.
          if (/[.,;:!?)\]»”]/.test(ch) && / $/.test(cur.text)) { cur.text = cur.text.slice(0, -1); cur.map.pop(); }
          cur.text += ch; cur.map.push([n, i]);
        }
      }
    }
    flush();
    return out;
  }

  // The reading plan: same shape as paper-reader.js (paragraphs with sentence
  // ranges), with DOM positions instead of pdf.js character spans.
  function buildDomPlan(roots, helpers, opts) {
    const extraSkip = opts && opts.skip ? String(opts.skip) : "";
    const R = helpers || globalThis.NodusPaperReader || {};
    displayCache = new WeakMap();
    const split = R.splitSentences || ((t) => [{ start: 0, end: t.length, text: t }]);
    const isRefs = R.isReferencesHeading || (() => false);
    const paragraphs = [], sentences = [];
    outer:
    for (let r = 0; r < roots.length; r++) {
      for (const p of rootParagraphs(roots[r], extraSkip, null, !(opts && opts.keepNotes))) {
        const tag = nameOf(p.block);
        if (/^H[1-6]$/.test(tag) && isRefs(p.text)) break outer;
        const index = paragraphs.length;
        const para = { index, text: p.text, block: p.block, root: r, firstSentence: sentences.length, lastSentence: -1 };
        for (const s of split(p.text)) {
          const a = p.map[s.start], b = p.map[Math.max(s.start, s.end - 1)];
          if (!a || !b) continue;
          sentences.push({ text: s.text, paragraph: index, range: { sn: a[0], so: a[1], en: b[0], eo: b[1] + 1 } });
        }
        para.lastSentence = sentences.length - 1;
        if (para.lastSentence >= para.firstSentence) paragraphs.push(para);
      }
    }
    // Re-index after dropping empty paragraphs.
    paragraphs.forEach((p, i) => { if (p.index !== i) { for (let s = p.firstSentence; s <= p.lastSentence; s++) sentences[s].paragraph = i; p.index = i; } });
    return { paragraphs, sentences };
  }

  // ───────────────────────────── reader side
  function domView(reader) {
    try {
      const ir = reader._internalReader;
      const pv = ir && ir._primaryView;
      if (!pv || !pv._iframeDocument || pv._pdfPages) return null;
      const doc = pv._iframeDocument;
      // EPUB: every section (mounted or not); snapshot: the body.
      const roots = Array.isArray(pv._sectionRenderers) || (pv._sectionRenderers && pv._sectionRenderers.length != null)
        ? Array.from(pv._sectionRenderers).map((r) => r && r.container).filter(Boolean)
        : [doc.body];
      return { ir, pv, doc, roots, kind: pv._sectionRenderers ? "epub" : "html" };
    } catch (e) { return null; }
  }
  function makeRange(doc, s) {
    const range = doc.createRange();
    range.setStart(s.range.sn, s.range.so);
    range.setEnd(s.range.en, Math.min(s.range.eo, (s.range.en.nodeValue || "").length));
    return range;
  }
  function paragraphRange(doc, plan, pi) {
    const p = plan.paragraphs[pi]; if (!p) return null;
    const a = plan.sentences[p.firstSentence], b = plan.sentences[p.lastSentence];
    const range = doc.createRange();
    range.setStart(a.range.sn, a.range.so);
    range.setEnd(b.range.en, Math.min(b.range.eo, (b.range.en.nodeValue || "").length));
    return range;
  }
  function viewport(doc) { const w = doc.defaultView; return { w: w.innerWidth, h: w.innerHeight }; }
  function isVisible(rect, vp) { return rect && rect.width + rect.height > 0 && rect.bottom > 0 && rect.right > 0 && rect.top < vp.h && rect.left < vp.w; }

  // First paragraph on screen (reading starts there), else the first one.
  function firstVisibleParagraph(session) {
    const vp = viewport(session.doc);
    for (const p of session.plan.paragraphs) {
      try { if (p.block.isConnected && isVisible(p.block.getBoundingClientRect(), vp)) return p.index; } catch (e) {}
    }
    return 0;
  }

  const LAYER = "nodus-read-layer";
  function layer(doc) {
    let el = doc.getElementById(LAYER);
    if (!el) {
      el = doc.createElement("div"); el.id = LAYER; el.className = LAYER;
      el.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483000;";
      (doc.body || doc.documentElement).appendChild(el);
    }
    return el;
  }
  function supportsHighlights(win) { try { return !!(win.CSS && win.CSS.highlights && typeof win.Highlight === "function"); } catch (e) { return false; } }
  function ensureHighlightStyle(doc, colors) {
    let st = doc.getElementById("nodus-read-style");
    if (!st) { st = doc.createElement("style"); st.id = "nodus-read-style"; (doc.head || doc.documentElement).appendChild(st); }
    const css = "::highlight(nodus-read-para){background-color:" + colors.paragraph + "}::highlight(nodus-read-sent){background-color:" + colors.sentence + "}";
    if (st.textContent !== css) st.textContent = css;
  }
  // Sentence and paragraph highlight.
  function highlight(session, idx, colors) {
    const { doc, plan } = session;
    const s = plan.sentences[idx]; if (!s) return;
    const win = doc.defaultView;
    let sent, para;
    try { sent = makeRange(doc, s); para = paragraphRange(doc, plan, s.paragraph); } catch (e) { return; }
    if (supportsHighlights(win)) {
      ensureHighlightStyle(doc, colors);
      try {
        win.CSS.highlights.set("nodus-read-para", new win.Highlight(para));
        win.CSS.highlights.set("nodus-read-sent", new win.Highlight(sent));
        return;
      } catch (e) { /* fall back to the overlay */ }
    }
    const root = layer(doc);
    root.querySelectorAll(".nodus-read-hl").forEach((n) => n.remove());
    const paint = (range, color) => {
      for (const r of Array.from(range.getClientRects())) {
        const box = doc.createElement("div"); box.className = "nodus-read-hl";
        box.style.cssText = "position:fixed;pointer-events:none;border-radius:2px;mix-blend-mode:" + (colors.blend || "multiply") + ";background:" + color + ";left:" + r.left + "px;top:" + r.top + "px;width:" + r.width + "px;height:" + r.height + "px;";
        root.appendChild(box);
      }
    };
    paint(para, colors.paragraph); paint(sent, colors.sentence);
  }
  // Keep the sentence in view, through the view's own navigation (EPUB pages,
  // scrolled flow) when it has one; only scrolls when it is out of view.
  function reveal(session, idx) {
    const { doc, plan, pv } = session;
    const s = plan.sentences[idx]; if (!s) return;
    let range; try { range = makeRange(doc, s); } catch (e) { return; }
    try {
      const mounted = s.range.sn.isConnected;
      if (mounted && isVisible(range.getBoundingClientRect(), viewport(doc))) return;
    } catch (e) {}
    try {
      const Cu = Components.utils, g = Cu.getGlobalForObject(pv);
      if (pv.flow && typeof pv.flow.scrollIntoView === "function") { pv.flow.scrollIntoView(range, Cu.cloneInto({ block: "center", behavior: "smooth" }, g)); return; }
    } catch (e) {}
    try { const el = s.range.sn.parentElement; if (el) el.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) {}
  }
  const SPEAKER = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="pointer-events:none"><path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/></svg>';
  const SPEAKER_SIZE = 22, SPEAKER_MIN = 16, SPEAKER_GAP = 6, SPEAKER_STEP = 24;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  // The lines of a paragraph actually on screen. A block's box can be much wider
  // than its text (padding, a float, a drop cap) and span several columns when it
  // is split across pages, so the text's own rects are the only reliable anchor.
  function paragraphLines(doc, plan, index, vp) {
    let range; try { range = paragraphRange(doc, plan, index); } catch (e) { return []; }
    if (!range) return [];
    let rects; try { rects = Array.from(range.getClientRects()); } catch (e) { return []; }
    return rects.filter((r) => r && r.width > 1 && r.height > 1 && isVisible(r, vp));
  }
  function isRendered(el) {
    try { if (typeof el.checkVisibility === "function") return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); } catch (e) {}
    try {
      const style = el.ownerDocument.defaultView.getComputedStyle(el);
      return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
    } catch (e) { return true; }
  }
  // A speaker just outside the paragraph's text, on the side of the reader that
  // has room for it: it never covers the text when a margin is wide enough and
  // shrinks in a narrow reader. Close paragraphs take turns between margins
  // before one drops below its line, and no two speakers ever overlap.
  function speakerSpot(rects, vp, placed, rtl) {
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const r of rects) {
      left = Math.min(left, r.left); right = Math.max(right, r.right);
      top = Math.min(top, r.top); bottom = Math.max(bottom, Math.min(vp.h, r.bottom));
    }
    const leftRoom = Math.max(0, left), rightRoom = Math.max(0, vp.w - right);
    const fitsLeft = leftRoom >= SPEAKER_SIZE + SPEAKER_GAP, fitsRight = rightRoom >= SPEAKER_SIZE + SPEAKER_GAP;
    let sides;
    if (fitsLeft && fitsRight) sides = rtl ? ["right", "left"] : ["left", "right"];
    else if (fitsLeft) sides = ["left", "right"];
    else if (fitsRight) sides = ["right", "left"];
    else sides = rightRoom > leftRoom ? ["right", "left"] : ["left", "right"];
    const room = sides[0] === "left" ? leftRoom : rightRoom;
    const size = Math.max(SPEAKER_MIN, Math.min(SPEAKER_SIZE, Math.floor(room - SPEAKER_GAP)));
    const xOf = (side) => clamp(side === "left" ? left - size - SPEAKER_GAP : right + SPEAKER_GAP, 4, Math.max(4, vp.w - size - 4));
    const maxY = Math.max(4, vp.h - size - 4);
    const y0 = clamp(top - 1, 4, maxY);
    const free = (side, y) => {
      const x = xOf(side), box = { left: x, top: y, right: x + size, bottom: y + size };
      return !placed.some((other) => intersects(box, other));
    };
    // Beside the first line, then anywhere within the paragraph, then below it.
    for (let y = y0; y <= Math.min(bottom - size, maxY); y += SPEAKER_STEP) {
      for (const side of sides) if (free(side, y)) return { left: xOf(side), top: y, size };
    }
    for (let y = y0; y <= maxY; y += SPEAKER_STEP) {
      for (const side of sides) if (free(side, y)) return { left: xOf(side), top: y, size };
    }
    return null;
  }
  // A lilac speaker beside each paragraph on screen (redrawn as the view moves).
  function drawParagraphButtons(session, label, onClick, activeParagraph) {
    const { doc, plan } = session;
    const root = layer(doc);
    root.querySelectorAll(".nodus-read-btn").forEach((n) => n.remove());
    const vp = viewport(doc);
    const placed = [], seen = new Set();
    let rtl = false; try { rtl = doc.defaultView.getComputedStyle(doc.body).direction === "rtl"; } catch (e) {}
    for (const p of plan.paragraphs) {
      if (!p.block.isConnected || seen.has(p.block)) continue;
      seen.add(p.block);
      let rect; try { rect = p.block.getBoundingClientRect(); } catch (e) { continue; }
      if (!isVisible(rect, vp) || !isRendered(p.block)) continue;
      const lines = paragraphLines(doc, plan, p.index, vp);
      if (!lines.length) continue;
      const spot = speakerSpot(lines, vp, placed, rtl);
      if (!spot) continue;
      placed.push({ left: spot.left, top: spot.top, right: spot.left + spot.size, bottom: spot.top + spot.size });
      const btn = doc.createElement("button");
      btn.type = "button"; btn.className = "nodus-read-btn"; btn.title = label; btn.setAttribute("aria-label", label);
      btn.innerHTML = SPEAKER;
      const active = p.index === activeParagraph;
      btn.style.cssText = "position:fixed;pointer-events:auto;cursor:pointer;width:" + spot.size + "px;height:" + spot.size + "px;padding:0;border:0;border-radius:6px;display:flex;align-items:center;justify-content:center;"
        + "color:" + accentHex() + ";background:" + (active ? accentA(0.28) : accentA(0.10)) + ";left:" + spot.left + "px;top:" + spot.top + "px;";
      btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); onClick(p.index); });
      root.appendChild(btn);
    }
  }
  // The speakers are fixed to the viewport, so they must follow the view while it
  // reflows: the reader or the sidebar resizing, a scroll, a page turn, a font or
  // zoom change. The reading timer alone left them at their old coordinates for up
  // to a second, over a different part of the text.
  function watchLayout(session, onChange) {
    const doc = session && session.doc, win = doc && doc.defaultView;
    if (!win) return function () {};
    let timer = 0;
    const schedule = () => {
      if (timer) return;
      timer = win.setTimeout(() => { timer = 0; try { onChange(); } catch (e) {} }, 80);
    };
    win.addEventListener("resize", schedule, { passive: true });
    win.addEventListener("scroll", schedule, { passive: true, capture: true });
    const observers = [];
    const observe = (target, options, Ctor) => {
      try { if (target && Ctor) { const observer = new Ctor(schedule); observer.observe(target, options); observers.push(observer); } } catch (e) {}
    };
    observe(doc.querySelector(".sections"), { attributes: true, attributeFilter: ["style", "class"], childList: true }, win.MutationObserver);
    observe(doc.body, { attributes: true, attributeFilter: ["class", "style", "dir"] }, win.MutationObserver);
    observe(doc.querySelector(".sections") || doc.body, { childList: true, subtree: true }, win.MutationObserver);
    observe(doc.querySelector(".sections") || doc.body, {}, win.ResizeObserver);
    observe(doc.body, {}, win.ResizeObserver);
    return function () {
      try { win.clearTimeout(timer); } catch (e) {}
      try { win.removeEventListener("resize", schedule); } catch (e) {}
      try { win.removeEventListener("scroll", schedule, true); } catch (e) {}
      for (const observer of observers) { try { observer.disconnect(); } catch (e) {} }
    };
  }
  function clear(session) {
    const doc = session && session.doc; if (!doc) return;
    try { const win = doc.defaultView; if (supportsHighlights(win)) { win.CSS.highlights.delete("nodus-read-para"); win.CSS.highlights.delete("nodus-read-sent"); } } catch (e) {}
    try { const el = doc.getElementById(LAYER); if (el) el.remove(); } catch (e) {}
  }
  // A real Zotero highlight on the sentence, built by the view itself.
  function mark(session, idx, color) {
    const { doc, plan, pv, ir } = session;
    const s = plan.sentences[idx]; if (!s) return 0;
    try {
      const annotation = pv.getAnnotationFromRange(makeRange(doc, s), "highlight", color);
      if (!annotation) return 0;
      const Cu = Components.utils, g = Cu.getGlobalForObject(ir._annotationManager);
      ir._annotationManager.addAnnotation(Cu.cloneInto(JSON.parse(JSON.stringify(annotation)), g));
      return 1;
    } catch (e) { try { Zotero.logError(e); } catch (x) {} return 0; }
  }

  // ───────────────────────────── citations: find a passage and flash it
  // Letters and digits only, lowercase, without accents: the cited text comes from
  // Zotero's extracted text, whose spaces, quotes and hyphens differ from the DOM.
  function foldChar(ch) { return String(ch).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""); }
  function passageIndex(root, includesNode) {
    let norm = "";
    const map = [];
    for (const p of rootParagraphs(root, "", includesNode)) {
      for (let i = 0; i < p.text.length; i++) {
        const folded = foldChar(p.text[i]);
        norm += folded;
        for (let j = 0; j < folded.length; j++) map.push(p.map[i]);
      }
    }
    return { norm, map };
  }
  function indexedRange(root, map, start, length) {
    const a = map[start], b = map[Math.min(map.length - 1, start + length - 1)];
    if (!a || !b) return null;
    const range = root.ownerDocument.createRange();
    range.setStart(a[0], a[1]);
    range.setEnd(b[0], b[1] + 1);
    return range;
  }
  const normalizedQuote = (quote) => Array.from(String(quote || ""), foldChar).join("");
  // The DOM range of `quote` in the view's text (whole book for EPUB), or null.
  function findPassage(roots, quote) {
    const target = normalizedQuote(quote);
    if (target.length < 8) return null;
    // The start of the passage, else a piece from its middle (its edges may be cut).
    const probes = [[0, Math.min(90, target.length)], [Math.floor(target.length / 3), Math.min(70, target.length - Math.floor(target.length / 3))]];
    for (const root of roots) {
      const { norm, map } = passageIndex(root);
      for (const [from, len] of probes) {
        if (len < 12) continue;
        const at = norm.indexOf(target.slice(from, from + len));
        if (at < 0) continue;
        const range = indexedRange(root, map, Math.max(0, at - from), target.length);
        if (range) return range;
      }
    }
    return null;
  }
  // Persistent EPUB highlights require a complete match within the chosen epigraph.
  async function highlightEpubPassages(reader, view, passages, colors, bounds, signal) {
    const roots = bounds?.containers || view.roots;
    const pending = new Map(passages.map((passage) => [normalizedQuote(passage.text), passage]));
    const applied = [];
    const Cu = Components.utils;
    const manager = view.ir._annotationManager;
    const global = Cu.getGlobalForObject(manager);
    for (const [i, root] of roots.entries()) {
      if (!pending.size) break;
      if (i % 8 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
      if (!root) continue;
      const start = i === 0 ? bounds?.start : null;
      const end = i === roots.length - 1 ? bounds?.end : null;
      const include = (node) => (!start || start.contains(node) || (start.compareDocumentPosition(node) & 4))
        && (!end || (!end.contains(node) && !(end.compareDocumentPosition(node) & 4)));
      const { norm, map } = passageIndex(root, include);
      for (const [quote, passage] of pending) {
        if (quote.length < 8) continue;
        const at = norm.indexOf(quote);
        if (at < 0) continue;
        try {
          const range = indexedRange(root, map, at, quote.length);
          const annotation = range && view.pv.getAnnotationFromRange(range, "highlight", colors[passage.level] || colors.medium);
          if (!annotation) continue;
          const data = JSON.parse(JSON.stringify(annotation));
          const saved = manager.addAnnotation(Cu.cloneInto(data, global));
          if (!saved) continue;
          applied.push({ key: saved.id || saved.key, level: passage.level, annotation: data });
          pending.delete(quote);
        } catch (e) { try { Zotero.logError(e); } catch (x) {} }
      }
    }
    return { applied, missed: Array.from(pending.values(), (passage) => passage.text), reader };
  }
  // Show the range (the view's own navigation) and highlight it for `seconds`.
  function showRange(view, range, seconds, color) {
    const doc = view.doc, win = doc.defaultView;
    try {
      const Cu = Components.utils, g = Cu.getGlobalForObject(view.pv);
      if (view.pv.flow && typeof view.pv.flow.scrollIntoView === "function") view.pv.flow.scrollIntoView(range, Cu.cloneInto({ block: "center", behavior: "smooth" }, g));
      else { const el = range.startContainer.parentElement; if (el) el.scrollIntoView({ block: "center", behavior: "smooth" }); }
    } catch (e) { try { const el = range.startContainer.parentElement; if (el) el.scrollIntoView({ block: "center" }); } catch (x) {} }
    if (!(seconds > 0)) return;
    const fill = color || accentA(0.32);
    if (supportsHighlights(win)) {
      let st = doc.getElementById("nodus-cite-style");
      if (!st) { st = doc.createElement("style"); st.id = "nodus-cite-style"; (doc.head || doc.documentElement).appendChild(st); }
      st.textContent = "::highlight(nodus-cite-flash){background-color:" + fill + "}";
      try {
        win.CSS.highlights.set("nodus-cite-flash", new win.Highlight(range));
        clearTimeout(doc.__ndCiteTimer);
        doc.__ndCiteTimer = setTimeout(() => { try { win.CSS.highlights.delete("nodus-cite-flash"); } catch (e) {} }, seconds * 1000);
        return;
      } catch (e) {}
    }
    // Overlay fallback, painted once the scroll has settled.
    setTimeout(() => {
      const root = layer(doc);
      root.querySelectorAll(".nodus-cite-hl").forEach((n) => n.remove());
      for (const r of Array.from(range.getClientRects())) {
        const box = doc.createElement("div"); box.className = "nodus-cite-hl";
        box.style.cssText = "position:fixed;pointer-events:none;border-radius:2px;mix-blend-mode:multiply;background:" + fill + ";left:" + r.left + "px;top:" + r.top + "px;width:" + r.width + "px;height:" + r.height + "px;";
        root.appendChild(box);
      }
      setTimeout(() => root.querySelectorAll(".nodus-cite-hl").forEach((n) => n.remove()), seconds * 1000);
    }, 450);
  }

  window.NodusDomReader = {
    setAccent,
    // pure (tested)
    buildDomPlan, rootParagraphs, inlineNotes, findPassage, speakerSpot,
    // reader
    domView, firstVisibleParagraph, highlight, reveal, drawParagraphButtons, watchLayout, clear, mark, showRange, highlightEpubPassages,
  };
})();
