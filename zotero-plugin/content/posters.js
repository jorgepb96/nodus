/* Nodus for Zotero — posters of the open document. window.NodusPosters.
 *
 * A poster is made in two steps so the image model never has to read a book:
 *  1. a text model writes a "poster brief" (title, key points, figures, a quote, a
 *     visual idea) from the document. Short documents go in whole; long ones are read
 *     in parts (map), whose notes are merged into one brief (reduce);
 *  2. an image model draws. In "layout" mode it draws only the illustration and the
 *     plugin sets the exact text over it on a canvas (no misspelt AI lettering); in
 *     "full" mode the model draws the whole poster from the brief.
 * Posters are PNG/JPEG files plus one index.json under <profile>/nodus-zotero-posters/.
 *
 * Everything here is pure or takes its dependencies (canvas context, IOUtils) as
 * arguments, so the unit tests run it in Node.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";

  // What the poster shows. `brief` tells the text model what to extract.
  const PRESETS = [
    { id: "summary", brief: "A one-glance summary: the question or topic, the main argument and the conclusions. Points are the 4 to 5 most important ideas." },
    { id: "findings", brief: "The key findings or results, each a concrete claim with its evidence. Stats carry the most telling numbers from the text." },
    { id: "method", brief: "Exactly four points in this order: Question, Method (data, sources or approach), Results, Implications." },
    { id: "concepts", brief: "The 4 to 6 key concepts or terms of the work, each with a short definition in the author's sense." },
    { id: "timeline", brief: "A chronology of 4 to 6 steps (events, periods or stages of the argument). Each heading is a date, period or stage name." },
    { id: "quote", brief: "One memorable, representative sentence quoted exactly from the text, plus 2 to 3 points that give its context." },
  ];
  // How it looks. `image` steers the illustration; the palette is used by the layout
  // (accent null = the plugin's accent colour).
  const STYLES = [
    { id: "academic", image: "clean scientific editorial illustration, flat vector shapes, soft gradients, calm and precise", palette: { bg: "#f8fafc", fg: "#0f172a", muted: "#475569", card: "#ffffff", line: "#e2e8f0", accent: null }, font: "sans" },
    { id: "infographic", image: "bold flat infographic illustration, simple iconic shapes, vibrant saturated colours, high contrast", palette: { bg: "#ffffff", fg: "#111827", muted: "#4b5563", card: "#f3f4f6", line: "#e5e7eb", accent: "#f97316" }, font: "sans" },
    { id: "minimal", image: "minimalist abstract composition, a few geometric forms, lots of negative space, muted tones", palette: { bg: "#fafaf9", fg: "#1c1917", muted: "#57534e", card: "#ffffff", line: "#e7e5e4", accent: null }, font: "sans" },
    { id: "sketchnote", image: "hand-drawn sketchnote illustration, ink lines and light watercolour washes on paper", palette: { bg: "#fbf7ef", fg: "#1f2937", muted: "#4b5563", card: "#fffdf8", line: "#e8dcc4", accent: "#e11d48" }, font: "hand" },
    { id: "vintage", image: "vintage risograph print poster illustration, grain texture, limited palette of warm inks", palette: { bg: "#f3ead7", fg: "#3b2f2a", muted: "#6b5a4e", card: "#f9f3e6", line: "#dccdb0", accent: "#b45309" }, font: "serif" },
    { id: "dark", image: "cinematic dark illustration, deep navy background, glowing light accents, atmospheric", palette: { bg: "#0b1020", fg: "#e5e7eb", muted: "#9ca3af", card: "#141b2f", line: "#26304a", accent: "#a78bfa" }, font: "sans" },
  ];
  // Poster sizes. `art` is the aspect asked for the illustration in layout mode.
  const ORIENTATIONS = {
    portrait: { w: 1080, h: 1440, aspect: "3:4", art: "16:9" },
    landscape: { w: 1440, h: 1080, aspect: "4:3", art: "9:16" },
    square: { w: 1200, h: 1200, aspect: "1:1", art: "16:9" },
  };
  const FONTS = {
    sans: '-apple-system, "Segoe UI", system-ui, "Helvetica Neue", Arial, sans-serif',
    serif: 'Georgia, "Times New Roman", serif',
    hand: '"Bradley Hand", "Segoe Print", "Comic Sans MS", -apple-system, sans-serif',
  };
  const preset = (id) => PRESETS.find((p) => p.id === id) || PRESETS[0];
  const style = (id) => STYLES.find((s) => s.id === id) || STYLES[0];
  const orientation = (id) => ORIENTATIONS[id] || ORIENTATIONS.portrait;

  // ── Long documents: how the text is read ──
  // Up to SINGLE_PASS characters go in one request. Longer texts are cut into at most
  // MAX_PARTS parts (never smaller than PART_MIN), on paragraph breaks when possible.
  const SINGLE_PASS = 90000, PART_MIN = 60000, PART_MAX = 220000, MAX_PARTS = 12;
  function planChunks(text) {
    const clean = String(text || "").replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").trim();
    if (!clean) return [];
    if (clean.length <= SINGLE_PASS) return [clean];
    // Even parts: as many as PART_MIN allows (up to MAX_PARTS), the text shared equally.
    const count = Math.min(MAX_PARTS, Math.ceil(clean.length / PART_MIN));
    const size = Math.min(PART_MAX, Math.ceil(clean.length / count));
    const parts = [];
    let at = 0;
    while (at < clean.length && parts.length < MAX_PARTS) {
      let end = Math.min(clean.length, at + size);
      if (end < clean.length) {
        const para = clean.lastIndexOf("\n\n", end);
        const sentence = clean.lastIndexOf(". ", end);
        if (para > at + size * 0.6) end = para; else if (sentence > at + size * 0.6) end = sentence + 1;
      }
      parts.push(clean.slice(at, end).trim());
      at = end;
    }
    // Text beyond MAX_PARTS × PART_MAX (very rare: > 2.6M characters) is left out.
    return parts.filter(Boolean);
  }

  const LANG_NAMES = { en: "English", es: "Spanish", fr: "French", de: "German", it: "Italian", pt: "Portuguese" };
  const langLine = (lang) => lang && LANG_NAMES[lang] ? "Write every text field in " + LANG_NAMES[lang] + "." : "Write every text field in the language the document is written in.";
  const BRIEF_SHAPE = '{"title":"≤70 characters","subtitle":"≤110 characters, what the work is about","points":[{"heading":"≤40 characters","text":"≤170 characters"}],"stats":[{"value":"≤12 characters","label":"≤40 characters"}],"quote":{"text":"≤220 characters, copied exactly","page":""},"visual":"one sentence describing a central illustration or visual metaphor, with no text in it"}';

  function notesMessages(part, index, total, p, meta) {
    return {
      system: [
        "You read part " + (index + 1) + " of " + total + " of a document and take notes for a poster.",
        "Poster goal: " + preset(p).brief,
        "Use only what this part says. Keep exact wording for quotes.",
        'Return ONLY JSON: {"summary":"≤600 characters","points":["≤200 characters"],"stats":[{"value":"","label":""}],"quotes":["exact sentence ≤220 characters"],"terms":["term: definition"],"events":["date or stage: what happened"]}. At most 8 points, 4 stats, 3 quotes, 8 terms, 8 events.',
      ].join("\n"),
      user: (meta && meta.title ? "Document: " + meta.title + "\n\n" : "") + part,
    };
  }
  function briefMessages(source, p, meta, opts) {
    opts = opts || {};
    const header = [meta && meta.title ? "Title: " + meta.title : "", meta && meta.authors ? "Authors: " + meta.authors : "", meta && meta.year ? "Year: " + meta.year : ""].filter(Boolean).join("\n");
    return {
      system: [
        "You design the content of a poster about one document for a researcher.",
        "Poster goal: " + preset(p).brief,
        "Be faithful to the document: no facts, numbers or quotes that it does not contain. Short, concrete wording.",
        langLine(opts.lang),
        opts.extra ? "The user also asks: " + String(opts.extra).slice(0, 600) : "",
        "Return ONLY JSON with this shape (3 to 6 points, 0 to 3 stats, quote null if none fits): " + BRIEF_SHAPE,
      ].filter(Boolean).join("\n"),
      user: (header ? header + "\n\n" : "") + (opts.fromNotes ? "Notes taken from every part of the document, in order:\n" : "Document text:\n") + source,
    };
  }

  // Lenient JSON: the first {...} block of a reply, with fences and trailing commas tolerated.
  function parseJson(text) {
    const s = String(text || "").replace(/```(?:json)?/gi, "");
    const start = s.indexOf("{"), end = s.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    const body = s.slice(start, end + 1);
    try { return JSON.parse(body); } catch (e) {}
    try { return JSON.parse(body.replace(/,\s*([}\]])/g, "$1")); } catch (e) { return null; }
  }
  const clip = (v, n) => { const s = String(v == null ? "" : v).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s; };
  function normalizeBrief(raw, meta) {
    const o = raw && typeof raw === "object" ? raw : {};
    const points = (Array.isArray(o.points) ? o.points : []).map((p) => typeof p === "string" ? { heading: "", text: p } : p)
      .filter((p) => p && (p.text || p.heading)).slice(0, 6).map((p) => ({ heading: clip(p.heading, 48), text: clip(p.text, 190) }));
    const stats = (Array.isArray(o.stats) ? o.stats : []).filter((s) => s && s.value && s.label).slice(0, 3).map((s) => ({ value: clip(s.value, 14), label: clip(s.label, 48) }));
    const quote = o.quote && o.quote.text ? { text: clip(o.quote.text, 240), page: clip(o.quote.page, 12) } : null;
    return {
      title: clip(o.title || (meta && meta.title) || "", 80),
      subtitle: clip(o.subtitle, 130),
      points, stats, quote,
      visual: clip(o.visual, 300),
    };
  }
  // Merged notes of every part, bounded so the final request stays small.
  function mergeNotes(notes) {
    return notes.map((n, i) => {
      const o = n || {};
      return "Part " + (i + 1) + ":\n" + JSON.stringify({
        summary: clip(o.summary, 700), points: (o.points || []).slice(0, 8).map((x) => clip(x, 220)), stats: (o.stats || []).slice(0, 4),
        quotes: (o.quotes || []).slice(0, 3).map((x) => clip(x, 240)), terms: (o.terms || []).slice(0, 8).map((x) => clip(x, 160)), events: (o.events || []).slice(0, 8).map((x) => clip(x, 160)),
      });
    }).join("\n\n");
  }

  // ── Image prompts ──
  function illustrationPrompt(brief, s, o) {
    return [
      "An illustration for the picture panel of a poster about: " + (brief.title || "a research work") + ".",
      brief.visual ? "Scene: " + brief.visual : "",
      "Style: " + style(s).image + ".",
      "Composition: " + (o === "landscape" ? "tall vertical panel" : "wide horizontal panel") + ", a clear focal subject, uncluttered edges.",
      "Absolutely no text, letters, words, numbers, captions, labels, logos or watermarks anywhere in the image.",
    ].filter(Boolean).join(" ");
  }
  function fullPosterPrompt(brief, s, o, meta) {
    const lines = [
      "Design a complete " + (o === "landscape" ? "horizontal" : o === "square" ? "square" : "vertical") + " poster about a research work. Style: " + style(s).image + ".",
      "Typeset clearly and spell every word exactly as given:",
      "TITLE: \"" + brief.title + "\"",
      brief.subtitle ? "SUBTITLE: \"" + brief.subtitle + "\"" : "",
      ...brief.points.map((p, i) => "POINT " + (i + 1) + ": \"" + (p.heading ? p.heading + " — " : "") + p.text + "\""),
      ...brief.stats.map((st) => "FIGURE: \"" + st.value + "\" — \"" + st.label + "\""),
      brief.quote ? "QUOTE: \"" + brief.quote.text + "\"" : "",
      meta && meta.source ? "FOOTER: \"" + meta.source + "\"" : "",
      brief.visual ? "Central illustration: " + brief.visual : "",
      "Readable hierarchy, generous margins, no extra text beyond the lines above.",
    ];
    return lines.filter(Boolean).join("\n");
  }

  // ── Layout: the exact text over the illustration, drawn on a 2D canvas ──
  function wrapLines(ctx, text, maxWidth, maxLines) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const lines = [];
    let line = "";
    for (const word of words) {
      const test = line ? line + " " + word : word;
      if (ctx.measureText(test).width <= maxWidth || !line) line = test;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
    if (maxLines && lines.length > maxLines) {
      const kept = lines.slice(0, maxLines);
      let last = kept[maxLines - 1];
      while (last && ctx.measureText(last + "…").width > maxWidth) last = last.replace(/\s*\S+$/, "");
      kept[maxLines - 1] = (last || kept[maxLines - 1]) + "…";
      return kept;
    }
    return lines;
  }
  function hexRgb(hex) { const n = parseInt(String(hex || "#7c3aed").slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  const rgba = (hex, a) => "rgba(" + hexRgb(hex).join(",") + "," + a + ")";
  // White or near-black text on a colour, whichever reads better (WCAG luminance).
  function onColor(hex) {
    const L = hexRgb(hex).map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
    return 1.05 / (L + 0.05) >= (L + 0.05) / 0.05 ? "#ffffff" : "#111827";
  }
  // Draws the whole poster. `image` is a drawable (HTMLImageElement/ImageBitmap) or null;
  // `meta.source` the footer line, `meta.accent` the plugin accent. Fonts shrink until
  // everything fits; returns the scale used.
  function renderLayout(ctx, opts) {
    const o = orientation(opts.orientation);
    const st = style(opts.style);
    const pal = { ...st.palette, accent: st.palette.accent || (opts.meta && opts.meta.accent) || "#7c3aed" };
    const brief = opts.brief, meta = opts.meta || {};
    const font = FONTS[st.font] || FONTS.sans;
    const W = o.w, H = o.h;
    const landscape = opts.orientation === "landscape";
    const art = landscape ? { x: 0, y: 0, w: Math.round(W * 0.42), h: H } : { x: 0, y: 0, w: W, h: Math.round(H * (opts.orientation === "square" ? 0.36 : 0.42)) };
    const panel = landscape ? { x: art.w, y: 0, w: W - art.w, h: H } : { x: 0, y: art.h, w: W, h: H - art.h };
    ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, W, H);
    // Illustration, cover-cropped, fading into the panel.
    if (opts.image && opts.image.width) {
      const iw = opts.image.width, ih = opts.image.height;
      const scale = Math.max(art.w / iw, art.h / ih);
      const sw = art.w / scale, sh = art.h / scale;
      ctx.drawImage(opts.image, (iw - sw) / 2, (ih - sh) / 2, sw, sh, art.x, art.y, art.w, art.h);
    } else {
      const g = ctx.createLinearGradient(art.x, art.y, art.x + art.w, art.y + art.h);
      g.addColorStop(0, rgba(pal.accent, 0.85)); g.addColorStop(1, rgba(pal.accent, 0.35));
      ctx.fillStyle = g; ctx.fillRect(art.x, art.y, art.w, art.h);
    }
    const fade = landscape ? ctx.createLinearGradient(art.w - 120, 0, art.w, 0) : ctx.createLinearGradient(0, art.h - 140, 0, art.h);
    fade.addColorStop(0, rgba(pal.bg, 0)); fade.addColorStop(1, rgba(pal.bg, 1));
    ctx.fillStyle = fade; ctx.fillRect(landscape ? art.w - 120 : 0, landscape ? 0 : art.h - 140, landscape ? 120 : W, landscape ? H : 140);

    const pad = Math.round(Math.min(W, H) * 0.06);
    const inner = { x: panel.x + pad, y: panel.y + Math.round(pad * (landscape ? 1 : 0.55)), w: panel.w - pad * 2, h: panel.h - pad * (landscape ? 2 : 1.55) };
    const footerH = 54;
    // The largest scale (up to 1.5×, down to 0.55×) at which the blocks fit above the
    // footer: short content grows to fill the panel, long content shrinks.
    let used = 1;
    for (let scale = 1.5; scale >= 0.55; scale -= 0.05) {
      const plan = planBlocks(ctx, brief, inner, scale, font);
      if (plan.height <= inner.h - footerH || scale <= 0.56) { drawBlocks(ctx, plan, inner, pal, font); used = scale; break; }
    }
    // Footer: source and credit.
    ctx.fillStyle = pal.line; ctx.fillRect(inner.x, panel.y + panel.h - pad * 0.55 - 40, inner.w, 2);
    ctx.fillStyle = pal.muted; ctx.font = "500 19px " + font; ctx.textBaseline = "alphabetic";
    const credit = "Nodus for Zotero";
    const creditW = ctx.measureText(credit).width;
    const src = wrapLines(ctx, meta.source || "", inner.w - creditW - 24, 1)[0] || "";
    ctx.fillText(src, inner.x, panel.y + panel.h - pad * 0.55);
    ctx.fillStyle = pal.accent; ctx.font = "700 19px " + font;
    ctx.fillText(credit, inner.x + inner.w - creditW, panel.y + panel.h - pad * 0.55);
    return used;
  }
  // Measures every block at a scale (no drawing).
  function planBlocks(ctx, brief, box, k, font) {
    const blocks = [];
    let h = 0;
    const add = (b) => { blocks.push(b); h += b.h; };
    ctx.font = "800 " + Math.round(56 * k) + "px " + font;
    const title = wrapLines(ctx, brief.title, box.w, 3);
    // Title lines, then the accent bar 16 px under the last baseline, then 26 px of air.
    add({ kind: "title", lines: title, size: Math.round(56 * k), lh: Math.round(64 * k), bar: Math.round(16 * k), h: Math.round(56 * k) + (title.length - 1) * Math.round(64 * k) + Math.round(16 * k) + 6 + Math.round(26 * k) });
    if (brief.subtitle) {
      ctx.font = "400 " + Math.round(27 * k) + "px " + font;
      const sub = wrapLines(ctx, brief.subtitle, box.w, 2);
      add({ kind: "subtitle", lines: sub, size: Math.round(27 * k), lh: Math.round(36 * k), h: sub.length * Math.round(36 * k) + Math.round(26 * k) });
    }
    if (brief.stats.length) add({ kind: "stats", items: brief.stats, size: Math.round(50 * k), h: Math.round(104 * k) });
    const cols = brief.points.length >= 4 && box.w > 700 ? 2 : 1;
    const gap = Math.round(18 * k);
    const cw = (box.w - gap * (cols - 1)) / cols;
    const cards = brief.points.map((p, i) => {
      ctx.font = "700 " + Math.round(25 * k) + "px " + font;
      const head = p.heading ? wrapLines(ctx, p.heading, cw - Math.round(76 * k), 2) : [];
      ctx.font = "400 " + Math.round(21 * k) + "px " + font;
      const body = wrapLines(ctx, p.text, cw - Math.round(76 * k), 5);
      const ch = Math.round(22 * k) * 2 + head.length * Math.round(31 * k) + body.length * Math.round(29 * k) + (head.length ? Math.round(6 * k) : 0);
      return { n: i + 1, head, body, h: Math.max(ch, Math.round(76 * k)) };
    });
    const rows = [];
    for (let i = 0; i < cards.length; i += cols) rows.push(cards.slice(i, i + cols));
    const gridH = rows.reduce((s, r) => s + Math.max(...r.map((c) => c.h)), 0) + gap * Math.max(0, rows.length - 1);
    if (cards.length) add({ kind: "grid", rows, cols, cw, gap, k, h: gridH + Math.round(24 * k) });
    if (brief.quote) {
      ctx.font = "italic 400 " + Math.round(24 * k) + "px " + font;
      const q = wrapLines(ctx, "“" + brief.quote.text + "”" + (brief.quote.page ? " (p. " + brief.quote.page + ")" : ""), box.w - Math.round(34 * k), 4);
      add({ kind: "quote", lines: q, size: Math.round(24 * k), lh: Math.round(33 * k), h: q.length * Math.round(33 * k) + Math.round(20 * k) });
    }
    return { blocks, height: h };
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function drawBlocks(ctx, plan, box, pal, font) {
    let y = box.y;
    ctx.textBaseline = "alphabetic";
    for (const b of plan.blocks) {
      if (b.kind === "title" || b.kind === "subtitle") {
        ctx.fillStyle = b.kind === "title" ? pal.fg : pal.muted;
        ctx.font = (b.kind === "title" ? "800 " : "400 ") + b.size + "px " + font;
        b.lines.forEach((line, i) => ctx.fillText(line, box.x, y + b.size + i * b.lh));
        if (b.kind === "title") { ctx.fillStyle = pal.accent; ctx.fillRect(box.x, y + b.size + (b.lines.length - 1) * b.lh + b.bar, 72, 6); }
      } else if (b.kind === "stats") {
        const w = box.w / b.items.length;
        b.items.forEach((s, i) => {
          ctx.fillStyle = pal.accent; ctx.font = "800 " + b.size + "px " + font;
          ctx.fillText(s.value, box.x + i * w, y + b.size);
          ctx.fillStyle = pal.muted; ctx.font = "500 " + Math.round(b.size * 0.4) + "px " + font;
          ctx.fillText(wrapLines(ctx, s.label, w - 16, 1)[0] || "", box.x + i * w, y + b.size + Math.round(b.size * 0.62));
        });
      } else if (b.kind === "grid") {
        const k = b.k;
        let ry = y;
        for (const row of b.rows) {
          const rh = Math.max(...row.map((c) => c.h));
          row.forEach((c, i) => {
            const x = box.x + i * (b.cw + b.gap);
            ctx.fillStyle = pal.card; roundRect(ctx, x, ry, b.cw, rh, Math.round(16 * k)); ctx.fill();
            ctx.strokeStyle = pal.line; ctx.lineWidth = 2; ctx.stroke();
            const r = Math.round(19 * k), cx = x + Math.round(22 * k) + r, cy = ry + Math.round(22 * k) + r;
            ctx.fillStyle = pal.accent; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = onColor(pal.accent); ctx.font = "800 " + Math.round(20 * k) + "px " + font; ctx.textAlign = "center";
            ctx.fillText(String(c.n), cx, cy + Math.round(7 * k)); ctx.textAlign = "left";
            const tx = x + Math.round(76 * k);
            let ty = ry + Math.round(22 * k);
            ctx.fillStyle = pal.fg; ctx.font = "700 " + Math.round(25 * k) + "px " + font;
            c.head.forEach((line) => { ty += Math.round(31 * k); ctx.fillText(line, tx, ty - Math.round(6 * k)); });
            if (c.head.length) ty += Math.round(6 * k);
            ctx.fillStyle = pal.muted; ctx.font = "400 " + Math.round(21 * k) + "px " + font;
            c.body.forEach((line) => { ty += Math.round(29 * k); ctx.fillText(line, tx, ty - Math.round(6 * k)); });
          });
          ry += rh + b.gap;
        }
      } else if (b.kind === "quote") {
        ctx.fillStyle = pal.accent; ctx.fillRect(box.x, y + 4, 6, b.lines.length * b.lh);
        ctx.fillStyle = pal.fg; ctx.font = "italic 400 " + b.size + "px " + font;
        b.lines.forEach((line, i) => ctx.fillText(line, box.x + 24, y + b.size + i * b.lh));
      }
      y += b.h;
    }
  }

  // ── Gallery ──
  const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  // Every word of the query must appear in the poster's title, document, style, preset
  // or text. The open document's posters come first, then the newest.
  function searchPosters(list, query, currentKey) {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const hay = (p) => fold([p.title, p.docTitle, p.style, p.preset, p.model && p.model.model, p.brief && p.brief.subtitle,
      ...((p.brief && p.brief.points) || []).map((x) => x.heading + " " + x.text)].join(" "));
    return (Array.isArray(list) ? list : [])
      .filter((p) => !words.length || words.every((w) => hay(p).includes(w)))
      .sort((a, b) => (b.docKey === currentKey) - (a.docKey === currentKey) || (b.createdAt || 0) - (a.createdAt || 0));
  }

  // ── Storage: <profile>/nodus-zotero-posters/{index.json, <id>.<ext>} ──
  function store(io) {
    const IO = io.IOUtils, PU = io.PathUtils;
    const dir = () => PU.join(io.profileDir || PU.profileDir, "nodus-zotero-posters");
    const indexPath = () => PU.join(dir(), "index.json");
    const safeId = (id) => /^[a-z0-9-]{8,64}$/i.test(String(id)) ? String(id) : null;
    async function list() {
      try { const d = JSON.parse(await IO.readUTF8(indexPath())); return Array.isArray(d) ? d.filter((p) => p && safeId(p.id) && p.file) : []; } catch (e) { return []; }
    }
    async function writeIndex(items) {
      await IO.makeDirectory(dir(), { createAncestors: true, ignoreExisting: true });
      await IO.writeUTF8(indexPath(), JSON.stringify(items), { tmpPath: indexPath() + ".tmp" });
    }
    async function save(meta, bytes, ext) {
      const id = safeId(meta.id); if (!id) throw new Error("Invalid poster id");
      const e = /^(png|jpg|webp)$/.test(ext) ? ext : "png";
      await IO.makeDirectory(dir(), { createAncestors: true, ignoreExisting: true });
      const file = id + "." + e;
      await IO.write(PU.join(dir(), file), bytes);
      const items = await list();
      const entry = { ...meta, id, file };
      await writeIndex([entry].concat(items.filter((p) => p.id !== id)));
      return entry;
    }
    async function remove(id) {
      const items = await list();
      const hit = items.find((p) => p.id === id);
      if (hit) { try { await IO.remove(PU.join(dir(), hit.file)); } catch (e) {} }
      await writeIndex(items.filter((p) => p.id !== id));
      return !!hit;
    }
    async function read(entry) { return IO.read(PU.join(dir(), entry.file)); }
    const path = (entry) => PU.join(dir(), entry.file);
    return { dir, list, save, remove, read, path };
  }

  window.NodusPosters = {
    PRESETS, STYLES, ORIENTATIONS, FONTS, preset, style, orientation,
    SINGLE_PASS, PART_MIN, PART_MAX, MAX_PARTS, planChunks, notesMessages, briefMessages, parseJson, normalizeBrief, mergeNotes,
    illustrationPrompt, fullPosterPrompt, wrapLines, renderLayout, planBlocks, searchPosters, store, onColor,
  };
})();
