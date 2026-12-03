/* Nodus for Zotero — posters of the open document. window.NodusPosters.
 *
 * A poster is made in two steps so the image model never has to read a book:
 *  1. a text model writes a "poster brief" (title, key points, figures, a quote, a
 *     visual idea) from the document. Short documents go in whole; long ones are read
 *     in parts (map), whose notes are merged into one brief (reduce);
 *     The same reply carries imagePrompt: the text model, which understood the document,
 *     writes the full instructions for the image model (layout, style, format, every
 *     word to letter, the illustrations and diagrams that explain the content);
 *  2. an image model draws the complete poster from that prompt: layout, infographic,
 *     illustrations and all its text. Nothing is added to the image afterwards.
 * Posters are image files plus one index.json under <profile>/nodus-zotero-posters/.
 *
 * Everything here is pure or takes its dependencies (IOUtils) as arguments, so the
 * unit tests run it in Node.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";

  // What the poster shows. `brief` tells the text model what to extract; `design` tells
  // the image model how to lay it out.
  const PRESETS = [
    { id: "summary", brief: "A one-glance summary: the question or topic, the main argument and the conclusions. Points are the 4 to 5 most important ideas.",
      design: "a one-page infographic summary: a bold title banner, then one clearly separated section per key point, each with a small icon and a short heading, figures highlighted as large numbers, the quote in a call-out box" },
    { id: "findings", brief: "The key findings or results, each a concrete claim with its evidence. Stats carry the most telling numbers from the text.",
      design: "a key-findings infographic: numbered finding cards with icons, the most telling figures shown big as data callouts or simple charts" },
    { id: "method", brief: "Exactly four points in this order: Question, Method (data, sources or approach), Results, Implications.",
      design: "a research flow infographic: four connected stages (Question → Method → Results → Implications) joined by arrows, each stage with an icon and its text" },
    { id: "concepts", brief: "The 4 to 6 key concepts or terms of the work, each with a short definition in the author's sense.",
      design: "a concept map: the title in the centre and the key concepts around it as labelled nodes or cards with their definitions, linked by lines" },
    { id: "timeline", brief: "A chronology of 4 to 6 steps (events, periods or stages of the argument). Each heading is a date, period or stage name.",
      design: "a timeline infographic: a clear line with each step as a dated milestone marker, its heading and short text beside it, small illustrative icons" },
    { id: "quote", brief: "One memorable, representative sentence quoted exactly from the text, plus 2 to 3 points that give its context.",
      design: "a quote poster: the quotation large and central in elegant typography, with its context points smaller underneath" },
  ];
  // How it looks: the visual language given to the image model.
  const STYLES = [
    { id: "academic", look: "clean academic conference-poster design, white background, flat vector icons, one accent colour, crisp sans-serif typography, generous margins" },
    { id: "infographic", look: "bold modern infographic design, vibrant saturated colour blocks, simple flat icons, strong visual hierarchy, high contrast" },
    { id: "minimal", look: "minimalist Swiss design, lots of white space, a strict grid, restrained palette of one or two colours, elegant sans-serif type" },
    { id: "sketchnote", look: "hand-drawn sketchnote style on cream paper, ink line drawings, light watercolour accents, hand-lettered headings, doodled arrows and icons" },
    { id: "vintage", look: "vintage risograph print poster, warm limited ink palette, paper grain texture, retro serif typography" },
    { id: "dark", look: "dark cinematic poster design, deep navy background, glowing accent highlights, luminous icons, clean light typography" },
  ];
  // Poster formats: the aspect ratio asked of the image model.
  const ORIENTATIONS = {
    portrait: { aspect: "3:4", words: "vertical (portrait, 3:4)" },
    landscape: { aspect: "4:3", words: "horizontal (landscape, 4:3)" },
    square: { aspect: "1:1", words: "square (1:1)" },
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
  const BRIEF_SHAPE = '{"title":"≤70 characters","subtitle":"≤110 characters, what the work is about","points":[{"heading":"≤32 characters","text":"≤110 characters"}],"stats":[{"value":"≤12 characters","label":"≤40 characters"}],"quote":{"text":"≤220 characters, copied exactly","page":""},"visual":"one sentence describing a central illustration or visual metaphor, with no text in it","imagePrompt":"the complete prompt for the image model, 800 to 3500 characters"}';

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
        "The image model will letter every word on the poster, so keep the text short: few words, no long sentences.",
        "Then write imagePrompt: the complete instructions an image-generation model needs to draw the finished poster in one go, without seeing the document. It must describe:",
        "- the format: a " + orientation(opts.orientation).words + " poster, ready to print;",
        "- the layout: " + preset(p).design + ";",
        "- the visual style: " + style(opts.style).look + ";",
        "- every text that must appear on it (the title, subtitle, points, figures and quote above), each quoted exactly between double quotes and marked as text to letter" + (opts.source ? ", plus a small source line at the bottom: \"" + String(opts.source).slice(0, 200) + "\"" : "") + ";",
        "- the icons, illustrations and simple diagrams that explain the content, each placed next to the idea it explains.",
        "imagePrompt must end by saying: spell every quoted text exactly as written, add no other words, no lorem ipsum, no logos and no watermarks. Write imagePrompt in English, except the quoted poster text, which stays in the poster's language.",
        "Return ONLY JSON with this shape (3 to 5 points, 0 to 3 stats, quote null if none fits): " + BRIEF_SHAPE,
      ].filter(Boolean).join("\n"),
      user: (header ? header + "\n\n" : "") + (opts.fromNotes ? "Notes taken from every part of the document, in order:\n" : "Document text:\n") + source,
    };
  }

  // Lenient JSON: the first {...} block of a reply, with fences and trailing commas tolerated.
  function parseJson(text) {
    const s = String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```(?:json)?/gi, "");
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
      .filter((p) => p && (p.text || p.heading)).slice(0, 5).map((p) => ({ heading: clip(p.heading, 40), text: clip(p.text, 130) }));
    const stats = (Array.isArray(o.stats) ? o.stats : []).filter((s) => s && s.value && s.label).slice(0, 3).map((s) => ({ value: clip(s.value, 14), label: clip(s.label, 48) }));
    const quote = o.quote && o.quote.text ? { text: clip(o.quote.text, 240), page: clip(o.quote.page, 12) } : null;
    return {
      title: clip(o.title || (meta && meta.title) || "", 80),
      subtitle: clip(o.subtitle, 130),
      points, stats, quote,
      visual: clip(o.visual, 300),
      imagePrompt: String(o.imagePrompt == null ? "" : o.imagePrompt).replace(/[ \t]+/g, " ").trim().slice(0, 4000),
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

  // ── The image prompt: the complete poster, text included ──
  const LANG_WORDS = { en: "English", es: "Spanish", fr: "French", de: "German", it: "Italian", pt: "Portuguese" };
  function posterPrompt(brief, presetId, styleId, orientationId, meta, opts) {
    opts = opts || {};
    const o = orientation(orientationId);
    const lines = [
      "Create a complete, finished " + o.words + " poster about a research work, ready to print.",
      "Layout: " + preset(presetId).design + ".",
      "Visual style: " + style(styleId).look + ".",
      "All the text below must appear on the poster, spelled exactly as written, in a clear readable hierarchy" + (opts.lang && LANG_WORDS[opts.lang] ? " (the text is in " + LANG_WORDS[opts.lang] + ")" : "") + ":",
      "Title: \"" + brief.title + "\"",
      brief.subtitle ? "Subtitle: \"" + brief.subtitle + "\"" : "",
      ...brief.points.map((p, i) => "Point " + (i + 1) + (p.heading ? " — heading: \"" + p.heading + "\", text: \"" + p.text + "\"" : ": \"" + p.text + "\"")),
      ...brief.stats.map((st) => "Figure: \"" + st.value + "\" with the label \"" + st.label + "\""),
      brief.quote ? "Quote: \"" + brief.quote.text + "\"" + (brief.quote.page ? " (p. " + brief.quote.page + ")" : "") : "",
      meta && meta.source ? "Small source line at the bottom: \"" + meta.source + "\"" : "",
      brief.visual ? "Main illustration: " + brief.visual + "." : "",
      "Use icons, illustrations and simple diagrams that fit the content. Add no other words, no lorem ipsum, no logos and no watermarks.",
    ];
    return lines.filter(Boolean).join("\n");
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
    PRESETS, STYLES, ORIENTATIONS, preset, style, orientation,
    SINGLE_PASS, PART_MIN, PART_MAX, MAX_PARTS, planChunks, notesMessages, briefMessages, parseJson, normalizeBrief, mergeNotes,
    posterPrompt, searchPosters, store,
  };
})();
