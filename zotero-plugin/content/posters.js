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

  // What the poster shows. `brief` tells the text model what to extract; `design` is the
  // layout technique the image prompt should follow (or start from).
  //
  // The prompt craft below adapts patterns from three openly licensed prompt libraries
  // (see THIRD_PARTY_NOTICES.md): naming one visual technique and numbering its regions
  // in reading order, closing with a list of labels "each written once, spelled exactly
  // as given" (Yila-AI, awesome-scientific-figure-prompts, CC BY 4.0); inferring the
  // subject's visual "DNA" before choosing an art direction, and container concepts such
  // as the museum installation, the evidence board, the patent plate or the study-notes
  // page (YouMind OpenLab, ai-image-prompts-skill, MIT, and awesome-nano-banana-pro-prompts,
  // CC BY 4.0). Wording, structure and combinations here are our own.
  const PRESETS = [
    { id: "summary", brief: "A one-glance summary: the question or topic, the main argument and the conclusions. Points are the 4 to 5 most important ideas.",
      design: "one clearly separated region per key idea, read in order, each with a concrete drawing of what the idea is about, the most telling figure set large" },
    { id: "findings", brief: "The key findings or results, each a concrete claim with its evidence. Stats carry the most telling numbers from the text.",
      design: "numbered findings, each with its evidence drawn concretely beside it; the most telling numbers as large data callouts or one simple, honest chart" },
    { id: "method", brief: "Exactly four points in this order: Question, Method (data, sources or approach), Results, Implications.",
      design: "a research flow of four connected stages (Question → Method → Results → Implications), read left to right or top to bottom, joined by arrows, each stage showing its real sources, materials or data" },
    { id: "argument", brief: "The structure of the argument: the thesis, 2 to 3 supporting pieces of evidence, the main objection or counterpoint the author answers, and the conclusion.",
      design: "the argument as a built structure: the thesis on top, supported by its evidence as pillars or foundations, the counterpoint pushing against it, the conclusion as the keystone" },
    { id: "comparison", brief: "A comparison of the 2 to 4 positions, cases, periods, groups or models the document sets side by side, each with what distinguishes it, plus the verdict or insight that comes from the comparison.",
      design: "a side-by-side comparison: one column or panel per case with the same visual treatment, matching rows for each criterion, and a closing band with the insight" },
    { id: "causes", brief: "Causes and consequences: the central event, process or problem, 2 to 3 causes and 2 to 3 consequences as the document explains them.",
      design: "a cause-and-effect composition: the central event in the middle, its causes flowing into it from one side and its consequences flowing out of it on the other, each drawn concretely" },
    { id: "concepts", brief: "The 4 to 6 key concepts or terms of the work, each with a short definition in the author's sense, and how they relate.",
      design: "a concept map: the core idea at the centre, the key concepts around it as labelled nodes or cards with their short definitions, the relations drawn as labelled links" },
    { id: "timeline", brief: "A chronology of 4 to 6 steps (events, periods or stages of the argument). Each heading is a date, period or stage name.",
      design: "a chronology along one clear path (a line, a road, a river, a spiral or ascending levels), each step a dated milestone with its scene drawn in period-accurate detail" },
    { id: "actors", brief: "The 3 to 5 key people, groups or institutions in the document, each with their role, what they did or held, and how they relate to one another.",
      design: "a who's-who: each actor as a portrait card, emblem or silhouette (never invented likenesses of real people; use roles, attributes and period dress), with their role and links between them" },
    { id: "quote", brief: "One memorable, representative sentence quoted exactly from the text, plus 2 to 3 points that give its context.",
      design: "the quotation large and central in elegant typography, set in a scene or object that evokes the document, with its context points smaller underneath" },
  ];
  // How it looks: the art direction given to the image model. "auto" lets the text model
  // choose the visual concept and art direction that fit the document.
  const STYLES = [
    { id: "auto", look: "chosen by you to fit this document's DNA: pick the visual concept and art direction that best explain this content and suit its field and period" },
    { id: "graphical-abstract", look: "journal graphical-abstract style: clean flat vector illustration on a white background, light pastel rounded panels to separate regions, only 3 to 4 muted colours each with one fixed meaning, thin uniform lines, solid arrows for causes and dashed arrows for indirect links, crisp sans-serif labels; no 3D, no shadows, no glow, no photorealism" },
    { id: "conference", look: "polished academic conference poster: white or very light background, a strong title band, a clear multi-column grid, a serif title over sans-serif body text, one accent colour, flat vector diagrams and small data charts, generous margins and alignment" },
    { id: "editorial", look: "high-end magazine editorial spread: a bold serif headline, refined layout with a large hero illustration or documentary photograph, pull quote in large italic type, captions in small caps, cream paper tones with one rich accent colour" },
    { id: "museum", look: "museum exhibition: the poster as an exhibition wall or installation in a softly lit gallery, artefacts and replicas on plinths and in vitrines, engraved brass or printed label plaques for each text, warm spotlights, deep wall colour" },
    { id: "archive", look: "archival dossier: aged ivory paper, typewritten notes, period photographs and maps clipped together, rubber stamps, folder tabs and handwritten fountain-pen annotations in the margins, faded inks; authoritative and historic, not grungy" },
    { id: "evidence", look: "investigator's evidence board: a cork board with pinned photographs, maps with circled places, clippings with highlighted lines and index cards, red string connecting related items, coloured thumbtacks, warm desk-lamp light" },
    { id: "plate", look: "antique encyclopedia or patent plate: precise engraved line drawings with hatching, numbered figure callouts (Fig. 1, Fig. 2), a serif caption block, a thin ruled border, sepia ink on aged paper" },
    { id: "blueprint", look: "technical blueprint: crisp white and light-cyan line drawings on deep blueprint blue, dimension lines, exploded and cutaway views, a title block in the corner, monospaced annotation lettering" },
    { id: "notes", look: "handwritten study notes: a lined notebook page, neat student handwriting, key terms marked with a yellow highlighter, dates circled in red, small explanatory doodles and arrows, sticky notes for the key figures" },
    { id: "chalkboard", look: "teacher's chalkboard lesson: a dark green slate with chalk lettering and diagrams, coloured chalk for emphasis, boxed definitions and underlined headings, faint eraser smudges" },
    { id: "diorama", look: "isometric miniature diorama: a detailed 3D scale model of the subject's world on a platform with tiny period-accurate figures and objects, each region a scene, soft studio lighting, label flags on pins" },
    { id: "atlas", look: "illustrated atlas: a hand-painted watercolour map of the places involved as the main canvas, routes and regions marked, inset vignettes and labelled locations, a compass rose and cartouche title" },
    { id: "zine", look: "risograph zine: limited palette of two or three bright inks with visible grain and slight misregistration, collage of cut-out shapes and halftone images, bold condensed type" },
    { id: "swiss", look: "Swiss International Style: a strict modular grid, bold sans-serif typography as the main visual element, generous white space, one or two flat colours, simple geometric diagrams" },
    { id: "warm", look: "warm humanistic academic design: cream paper background with a subtle texture, an elegant serif for titles and a clean sans-serif for text, terracotta, mustard and deep navy as the palette, sparse organic hand-drawn line art on solid colour blocks" },
    { id: "dark", look: "dark cinematic data poster: deep navy or charcoal background, luminous accent colours for the data and key ideas, glowing lines and icons, clean light typography, subtle depth" },
  ];
  // Visual concepts the text model can choose from (or improve on) when the style is auto.
  const CONCEPTS = [
    "a left-to-right narrative in panels", "concentric rings around the core idea", "one path (road, river, line or spiral) carrying the chronology",
    "a split into two routes or outcomes", "successive zoom-ins from the large scale to the small detail", "a 2×2 or 3-column comparison grid",
    "a museum installation with plinths and plaques", "an archival dossier spread on a desk", "an evidence board with red string",
    "an encyclopedia plate with numbered figures", "a map-based atlas of the places involved", "an isometric diorama with tiny figures",
    "a magazine cover and spread", "a study-notes page with doodles", "an exploded view of one central object",
    "a branching tree or family of ideas", "a balance scale weighing two positions", "a staircase or ladder of stages",
    "a layered cross-section, like geological strata", "a single striking central metaphor with the points arranged around it",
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
  const BRIEF_SHAPE = '{"dna":"≤400 characters","title":"≤70 characters","subtitle":"≤110 characters, what the work is about","points":[{"heading":"≤32 characters","text":"≤110 characters"}],"stats":[{"value":"≤12 characters","label":"≤40 characters"}],"quote":{"text":"≤220 characters, copied exactly","page":""},"concept":"≤160 characters, the visual concept chosen","visual":"one sentence describing the central image","imagePrompt":"the complete prompt for the image model, 900 to 3500 characters"}';

  function notesMessages(part, index, total, p, meta) {
    return {
      system: [
        "You read part " + (index + 1) + " of " + total + " of a document and take notes for a poster.",
        "Poster goal: " + preset(p).brief,
        "Use only what this part says. Keep exact wording for quotes.",
        "Also note what could be drawn: the concrete places, objects, documents, instruments, data and people's roles this part mentions, and its period.",
        'Return ONLY JSON: {"summary":"≤600 characters","points":["≤200 characters"],"stats":[{"value":"","label":""}],"quotes":["exact sentence ≤220 characters"],"terms":["term: definition"],"events":["date or stage: what happened"],"visuals":["a concrete thing to draw"]}. At most 8 points, 4 stats, 3 quotes, 8 terms, 8 events, 8 visuals.',
      ].join("\n"),
      user: (meta && meta.title ? "Document: " + meta.title + "\n\n" : "") + part,
    };
  }
  function briefMessages(source, p, meta, opts) {
    opts = opts || {};
    const header = [meta && meta.title ? "Title: " + meta.title : "", meta && meta.authors ? "Authors: " + meta.authors : "", meta && meta.year ? "Year: " + meta.year : ""].filter(Boolean).join("\n");
    const auto = !opts.style || opts.style === "auto";
    const avoid = (opts.previousConcepts || []).filter(Boolean).slice(-8);
    const textList = "the title, subtitle, every heading and point text, every figure and label, the quote" + (opts.source ? " and the source line \"" + String(opts.source).slice(0, 200) + "\"" : "");
    return {
      system: [
        "You are an information designer and art director. You turn one document into a striking, faithful poster for researchers and students. Work in four steps and return them as JSON.",
        "1. DOCUMENT DNA (field \"dna\"): the field, the period, the places, the people or groups, the objects, sources and data it deals with, the visual culture of its subject (iconography, materials, period graphics) and its tone. Only what the document says or clearly implies.",
        "2. CONTENT (title, subtitle, points, stats, quote): " + preset(p).brief + " Be faithful: no facts, numbers or quotes that the document does not contain. An image model will letter every word, so keep the whole poster under about 90 words: short headings, short phrases.",
        "3. VISUAL CONCEPT (field \"concept\", one phrase): " + (auto
          ? "choose the visual concept and art direction that best explain this content and suit its DNA. Start from the layout technique \"" + preset(p).design + "\", and pick or adapt a container such as: " + CONCEPTS.join("; ") + ". Prefer a concept specific to this document over a generic infographic."
          : "the style is fixed: " + style(opts.style).look + ". Adapt it to this document's DNA, with the layout technique \"" + preset(p).design + "\".")
          + (avoid.length ? " Earlier posters of this document used these concepts; choose a clearly different one: " + avoid.join("; ") + "." : ""),
        "4. IMAGE PROMPT (field \"imagePrompt\", in English, 900 to 3500 characters) for an image model that never sees the document. Write it as an art director's brief, in this order:",
        "- Opening: a finished, print-ready " + orientation(opts.orientation).words + " poster about the subject, in the chosen concept.",
        "- Composition: the concept and the reading order, then numbered regions (1, 2, 3…), each saying what is drawn there and which text it carries. Draw the document's own world concretely: its real places, objects, documents, instruments, data and people's roles, in period-accurate detail.",
        "- Art direction" + (auto ? "" : " (" + style(opts.style).look + ")") + ": name the palette (3 to 5 colours, each with a meaning), the type pairing, the materials or textures and the lighting, all fitting the DNA. Clear hierarchy, legible type, generous margins.",
        "- Text: end with the line 'Text on the poster, each written exactly once, spelled exactly as given, nothing else:' followed by every poster text in double quotes: " + textList + ".",
        "- Constraints: no other words, no lorem ipsum, no logos, no watermarks, no clutter; no invented likenesses of real people.",
        "Avoid clichés unless the document is about them: light bulbs, gears, puzzle pieces, handshakes, rockets, generic globes, glowing brains, people pointing at charts.",
        langLine(opts.lang) + " Keep the poster text in that language inside imagePrompt too.",
        opts.extra ? "The user also asks: " + String(opts.extra).slice(0, 600) : "",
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
      dna: clip(o.dna, 450),
      concept: clip(o.concept, 180),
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
        visuals: (o.visuals || []).slice(0, 8).map((x) => clip(x, 120)),
      });
    }).join("\n\n");
  }

  // ── The image prompt: the complete poster, text included ──
  const LANG_WORDS = { en: "English", es: "Spanish", fr: "French", de: "German", it: "Italian", pt: "Portuguese" };
  function posterPrompt(brief, presetId, styleId, orientationId, meta, opts) {
    opts = opts || {};
    const o = orientation(orientationId);
    const auto = !styleId || styleId === "auto";
    const texts = [brief.title, brief.subtitle, ...brief.points.flatMap((p) => [p.heading, p.text]), ...brief.stats.flatMap((st) => [st.value, st.label]),
      brief.quote ? brief.quote.text : "", meta && meta.source ? meta.source : ""].filter(Boolean);
    const lines = [
      "Create a finished, print-ready " + o.words + " poster about: " + brief.title + (brief.subtitle ? " (" + brief.subtitle + ")" : "") + ".",
      "Composition: " + (brief.concept ? brief.concept + "; " : "") + preset(presetId).design + ". Number the regions in reading order and give each one a concrete drawing of what its text is about.",
      ...brief.points.map((p, i) => "Region " + (i + 1) + ": " + (p.heading ? "\"" + p.heading + "\" — " : "") + "\"" + p.text + "\"."),
      brief.visual ? "Central image: " + brief.visual + "." : "",
      "Art direction: " + (auto ? "an art direction that fits the subject's field and period" : style(styleId).look) + ". Clear hierarchy, legible type, generous margins.",
      "Text on the poster, each written exactly once, spelled exactly as given, nothing else" + (opts.lang && LANG_WORDS[opts.lang] ? " (in " + LANG_WORDS[opts.lang] + ")" : "") + ": " + texts.map((x) => "\"" + x + "\"").join(", ") + ".",
      "No other words, no lorem ipsum, no logos, no watermarks, no clutter; avoid clichés such as light bulbs, gears and puzzle pieces.",
    ];
    return lines.filter(Boolean).join("\n");
  }

  // ── Gallery ──
  const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  // Every word of the query must appear in the poster's title, document, style, preset
  // or text. The open document's posters come first, then the newest.
  function searchPosters(list, query, currentKey) {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const hay = (p) => fold([p.title, p.docTitle, p.style, p.preset, p.model && p.model.model, p.brief && p.brief.subtitle, p.brief && p.brief.concept,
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
      const e = /^(png|jpg|webp|svg)$/.test(ext) ? ext : "png";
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
    PRESETS, STYLES, CONCEPTS, ORIENTATIONS, preset, style, orientation,
    SINGLE_PASS, PART_MIN, PART_MAX, MAX_PARTS, planChunks, notesMessages, briefMessages, parseJson, normalizeBrief, mergeNotes,
    posterPrompt, searchPosters, store,
  };
})();
