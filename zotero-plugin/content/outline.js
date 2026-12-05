/* Nodus for Zotero — Smart Outline of the document open in the reader. window.NodusOutline.
 *
 * An outline (índice) is a compact, navigable tree of a document, kept apart from the
 * file itself. It is proposed automatically, without AI, from the document's own PDF
 * outline or from local typographic detection; the model writes one only when the user
 * explicitly asks for it:
 *
 *  - structural: the original headings, reproduced verbatim. A native PDF outline is
 *    used as it is; otherwise printed contents, font size, weight, numbering, spacing
 *    and position are analysed locally. Headings survive validation only when they
 *    appear in the text (or in the document's own outline/contents), so no model can
 *    invent a chapter.
 *  - thematic: sections and subsections written by the model when the document has no
 *    usable headings. They are marked as generated and never presented as the author's.
 *
 * Long documents are read in page groups under a character budget, keeping every page
 * start in view: coverage is complete and the request count stays bounded. Every position
 * is stored twice — the physical 0-based PDF page (for navigation) and the printed page
 * label (for display) — because a book's "page 12" is rarely the 12th PDF page.
 *
 * Outlines and detection proposals live under <profile>/nodus-zotero-outlines/, one
 * user file and one cache file per attachment. Reading, detecting, editing and
 * navigating an outline never calls the model.
 *
 * Everything here is pure or takes its dependencies (IOUtils, PathUtils) as arguments,
 * so the unit tests run it in Node.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";

  const MODES = ["structural", "thematic"];
  const MAX_LEVEL = 6;
  const MAX_TITLE = 160;
  // Pages are grouped so that one request carries at most this much text. Themed
  // reading uses the whole page within the group budget; structural reading also
  // keeps each page's opening (where headings start) even in very long books.
  const GROUP_BUDGET = 48000;
  const TARGET_GROUP_CHARS = 18000;
  const MAX_GROUPS = 10;
  const STRUCTURAL_PAGE_WINDOW = 1100;
  const THEMATIC_PAGE_WINDOW = 5000;
  const TOC_MAX_PAGES = 6;

  const LANG_NAMES = { en: "English", es: "Spanish" };

  // JSON schema for the providers that support structured output. The prompt asks
  // for the same shape, so a provider without it still answers usefully.
  const SCHEMA = {
    name: "document_outline",
    strict: true,
    schema: {
      type: "object", additionalProperties: false, required: ["entries"],
      properties: {
        entries: {
          type: "array",
          items: {
            type: "object", additionalProperties: false, required: ["title", "level", "page"],
            properties: {
              title: { type: "string" },
              level: { type: "integer" },
              page: { type: "string" },
            },
          },
        },
      },
    },
  };

  // ── text and page helpers ────────────────────────────────────────────────────
  function clipTitle(value) {
    const s = String(value == null ? "" : value).replace(/\s+/g, " ").trim().replace(/^["'«“”]+|["'»“”]+$/g, "").trim();
    if (s.length <= MAX_TITLE) return s;
    return s.slice(0, MAX_TITLE - 1).replace(/\s+\S*$/, "") + "…";
  }
  // Comparison form: no case, accents, punctuation or spacing differences. Used to
  // check that a heading the model returned is really printed in the document.
  function matchKey(value) {
    return String(value || "")
      .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/[^a-z0-9]/g, "");
  }
  function words(value) {
    return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }
  function romanToInt(value) {
    const s = String(value || "").trim().toLowerCase();
    if (!/^[ivxlcdm]+$/.test(s)) return NaN;
    const values = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
    let total = 0;
    for (let i = 0; i < s.length; i++) {
      const n = values[s[i]], next = values[s[i + 1]] || 0;
      total += n < next ? -n : n;
    }
    return total;
  }
  function isPageLabel(value) {
    const s = String(value == null ? "" : value).trim();
    return /^\d{1,5}$/.test(s) || /^[ivxlcdm]{1,8}$/i.test(s);
  }
  // The printed label shown for a physical page (0-based). When the PDF carries no
  // labels, the physical page number is the honest fallback.
  function pageLabelAt(labels, pageIndex, totalPages) {
    const i = Number(pageIndex);
    if (!Number.isFinite(i) || i < 0) return "";
    const label = Array.isArray(labels) && labels[i] != null ? String(labels[i]).trim() : "";
    if (label) return label;
    return i < (Number(totalPages) || Infinity) ? String(i + 1) : "";
  }
  // Printed label (what the page itself says) → physical 0-based page. Numeric
  // labels win over the physical fallback: a book whose first PDF page is printed
  // "16" stores that page as index 15 when the label list confirms it.
  function resolvePage(raw, labels, totalPages) {
    const total = Number(totalPages) || (Array.isArray(labels) ? labels.length : 0);
    if (raw == null) return -1;
    const text = String(raw).trim();
    if (!text) return -1;
    const list = Array.isArray(labels) ? labels.map((l) => String(l == null ? "" : l).trim()) : [];
    let at = list.findIndex((label) => label && label.toLowerCase() === text.toLowerCase());
    if (at >= 0 && at < total) return at;
    if (/^\d+$/.test(text)) {
      const n = Number(text);
      at = list.findIndex((label) => /^\d+$/.test(label) && Number(label) === n);
      if (at >= 0 && at < total) return at;
      if (n >= 1 && n <= total) return n - 1;
      return -1;
    }
    const roman = romanToInt(text);
    if (Number.isFinite(roman) && roman > 0) {
      at = list.findIndex((label) => romanToInt(label) === roman);
      if (at >= 0 && at < total) return at;
      // Roman front matter before an Arabic body: count from the first page when the
      // list has no labels at all.
      if (!list.some(Boolean) && roman <= total) return roman - 1;
    }
    return -1;
  }
  // A physical 1-based page number, as asked from the model for the body text. This
  // is NOT a printed label: a book whose page 1 is printed "16" must still resolve the
  // model's "physical page 1" to index 0.
  function physicalPage(value, totalPages) {
    const text = String(value == null ? "" : value).trim();
    if (!/^\d{1,5}$/.test(text)) return -1;
    const n = Number(text);
    if (!Number.isFinite(n) || n < 1) return -1;
    const total = Number(totalPages) || 0;
    if (total > 0 && n > total) return -1;
    return n - 1;
  }
  // Pages whose opening looks like a table of contents, with their local estimate of
  // entries. Detection is deliberately conservative: a false positive would ask the
  // model to transcribe ordinary prose.
  function detectTocPages(pages) {
    const list = Array.isArray(pages) ? pages : [];
    const found = [];
    for (const page of list) {
      const text = String((page && page.text) || "");
      const head = text.slice(0, 2500);
      const heading = /(^|\n)\s*(?:table of contents|contents|contenido|índice|indice|sumario|índice general)\s*(?:\n|$)/i.test(head);
      const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      let leaderLines = 0;
      for (const line of lines) {
        if (/\S.{2,}(?:\.{3,}|…{2,}|·{2,}|\s{3,})\s*(?:\d{1,4}|[ivxlcdm]{1,7})\s*$/i.test(line)) leaderLines++;
      }
      if (heading || leaderLines >= 4) found.push({ pageIndex: Number(page.pageIndex) || 0, pageLabel: page.pageLabel || "", text, strength: heading ? 2 : 1 });
    }
    return found.slice(0, TOC_MAX_PAGES);
  }
  // A conservative printed label list inferred from the page text (a standalone number
  // or roman numeral in the first/last lines). PDF.js labels, when available, are used
  // instead; this only fills the gap for files without them.
  function inferPageLabels(pageTexts, totalPages) {
    const texts = Array.isArray(pageTexts) ? pageTexts : [];
    const total = Number(totalPages) || texts.length;
    if (!texts.length) return [];
    const candidates = texts.map((text, i) => {
      const lines = String(text || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const ends = [lines[0], lines[1], lines[lines.length - 1], lines[lines.length - 2]].filter(Boolean);
      for (const line of ends) if (isPageLabel(line) && /\d/.test(line) && String(line).length <= 4) return { index: i, value: String(line) };
      return null;
    });
    const numeric = candidates.filter((c) => c && /^\d+$/.test(c.value));
    if (numeric.length < Math.max(5, Math.ceil(total * 0.4))) return [];
    const offsets = new Map();
    for (const c of numeric) {
      const delta = Number(c.value) - (c.index + 1);
      offsets.set(delta, (offsets.get(delta) || 0) + 1);
    }
    let best = 0, count = 0;
    for (const [delta, n] of offsets) if (n > count) { best = delta; count = n; }
    if (count < Math.max(4, Math.ceil(numeric.length * 0.7))) return [];
    const labels = new Array(total).fill("");
    for (let i = 0; i < total; i++) labels[i] = String(i + 1 + best);
    return labels;
  }

  // ── grouping pages into bounded requests ────────────────────────────────────
  // Every page appears in exactly one group; the groups are balanced by page count and
  // each page is cut to a window that fits the group budget. Nothing is dropped, and the
  // number of requests stays at or below MAX_GROUPS.
  function pageGroups(pages, opts) {
    opts = opts || {};
    const list = (Array.isArray(pages) ? pages : []).filter((p) => p && String(p.text || "").trim());
    if (!list.length) return [];
    const budget = Math.max(4000, Number(opts.budget) || GROUP_BUDGET);
    const windowChars = Math.max(300, Number(opts.pageWindow) || (opts.mode === "structural" ? STRUCTURAL_PAGE_WINDOW : THEMATIC_PAGE_WINDOW));
    const estimatedChars = list.reduce((chars, page) => chars + Math.min(String(page.text).length, windowChars) + 60, 0);
    const targetPages = opts.mode === "structural" ? 16 : 8;
    const requestedGroups = Math.max(Math.ceil(list.length / targetPages),
      Math.ceil(estimatedChars / Math.min(TARGET_GROUP_CHARS, budget)));
    const groups = Math.max(1, Math.min(MAX_GROUPS, Number(opts.maxGroups) || MAX_GROUPS, list.length, requestedGroups));
    const out = [];
    for (let g = 0; g < groups; g++) {
      const from = Math.floor((g * list.length) / groups);
      const to = Math.floor(((g + 1) * list.length) / groups);
      const slice = list.slice(from, to);
      if (!slice.length) continue;
      // Keeping at least the opening of every page matters for headings; for thematic
      // reading the budget is shared so that each page shows as much prose as fits.
      const perPage = Math.max(280, Math.min(windowChars, Math.floor(budget / slice.length)));
      const text = slice.map((page) => {
        const body = String(page.text || "").replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").trim();
        const cut = body.length > perPage ? body.slice(0, perPage).replace(/\s+\S*$/, "") + " […]" : body;
        const label = page.pageLabel ? " · printed \"" + page.pageLabel + "\"" : "";
        return "=== physical page " + (Number(page.pageIndex) + 1) + label + " ===\n" + cut;
      }).join("\n\n");
      out.push({
        index: g, total: groups,
        fromPage: Number(slice[0].pageIndex), toPage: Number(slice[slice.length - 1].pageIndex),
        fromLabel: slice[0].pageLabel || "", toLabel: slice[slice.length - 1].pageLabel || "",
        pages: slice, text,
      });
    }
    // A tiny tail group is merged into its predecessor: fewer requests, same coverage.
    if (out.length > 1 && out[out.length - 1].text.length < 1200) {
      const last = out.pop(); const prev = out[out.length - 1];
      prev.toPage = last.toPage; prev.toLabel = last.toLabel;
      prev.pages = prev.pages.concat(last.pages);
      prev.text += "\n\n" + last.text;
    }
    out.forEach((group, i) => { group.index = i; group.total = out.length; });
    return out;
  }

  // ── prompts ─────────────────────────────────────────────────────────────────
  function pageRangeWords(group) {
    return "physical pages " + (group.fromPage + 1) + "–" + (group.toPage + 1);
  }
  function structuralPrompt(group) {
    const system = [
      "You build the STRUCTURAL outline of a document: the headings its author actually printed.",
      "Reproduce ONLY headings that appear literally in the supplied text. Never invent, translate, paraphrase, shorten, split or merge a heading. Keep its own numbering, capitalisation and spelling, in the document's original language.",
      "Use level 0 for chapters or main headings, 1 for sections and 2 for subsections. Infer the level from numbering and typography.",
      "Ignore running headers and footers, page numbers, table and figure captions, reference entries and anything that is not a heading.",
      "For each heading give the PHYSICAL page number where it starts (the number shown after \"physical page \").",
      "Return JSON only, exactly: {\"entries\":[{\"title\":\"…\",\"level\":0,\"page\":\"12\"}]}. If there are no headings, return {\"entries\":[]}.",
    ].join("\n");
    const user = "Document excerpt: " + pageRangeWords(group) + ".\n\n" + group.text;
    return { system, user };
  }
  function tocPrompt(pages, opts) {
    opts = opts || {};
    const system = [
      "You transcribe the printed table of contents of a document into a hierarchical outline.",
      "Use ONLY headings that appear in the supplied contents text. Do not invent entries, add sections that are not listed, paraphrase titles or translate them: copy each title exactly.",
      "`page` is the printed page number exactly as written in the contents (it may be a roman numeral). `level` is 0 for a chapter or main entry, 1 for a section and 2 for a subsection.",
      "Ignore the contents heading itself and any copyright, blank or advertisement entries.",
      "Return JSON only, exactly: {\"entries\":[{\"title\":\"…\",\"level\":0,\"page\":\"12\"}]}. If the text is not a table of contents, return {\"entries\":[]}.",
    ].join("\n");
    const user = "Printed table of contents" + (opts.title ? " of \"" + opts.title + "\"" : "") + ":\n\n" + pages.map((page) => page.text.slice(0, 12000)).join("\n\n");
    return { system, user };
  }
  function thematicPrompt(group, opts) {
    opts = opts || {};
    const lang = LANG_NAMES[opts.lang] || "English";
    const system = [
      "You design a THEMATIC outline of a document: sections and subsections that describe what the text covers, for a reader navigating it.",
      "Base every section only on the supplied text. A section starts where its topic starts on the page shown; its page must be between the first and last physical page of the excerpt.",
      "Write titles in " + lang + ", even when the document is in another language. Make them short (2–8 words), informative and different from one another. Do not number them.",
      "Use level 0 for the main parts, 1 for sections and 2 for subsections. Between 2 and 6 entries per excerpt, enough to be useful and never one per page. Do not include a title for the excerpt itself.",
      "Return JSON only, exactly: {\"entries\":[{\"title\":\"…\",\"level\":0,\"page\":\"12\"}]}.",
    ].join("\n");
    const user = "Document excerpt: " + pageRangeWords(group) + ".\n\n" + group.text;
    return { system, user };
  }
  function parseJson(text) {
    const s = String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```(?:json)?/gi, "");
    const start = s.indexOf("{"), end = s.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    const body = s.slice(start, end + 1);
    try { return JSON.parse(body); } catch (e) {}
    try { return JSON.parse(body.replace(/,\s*([}\]])/g, "$1")); } catch (e) { return null; }
  }
  // The model's reply, whatever wrapper it used, as flat entries.
  function readEntries(raw) {
    const data = Array.isArray(raw) ? raw : (raw && (raw.entries || raw.sections || raw.items)) || [];
    return (Array.isArray(data) ? data : []).map((item) => {
      if (!item || typeof item !== "object") return null;
      const title = clipTitle(item.title || item.heading || item.name || "");
      if (!title) return null;
      return {
        title,
        level: Math.max(0, Math.min(MAX_LEVEL, Math.round(Number(item.level))) || 0),
        page: item.page != null ? item.page : (item.pageLabel != null ? item.pageLabel : item.pageIndex != null ? Number(item.pageIndex) + 1 : null),
        quote: String(item.quote || item.exact || "").replace(/\s+/g, " ").trim().slice(0, 240),
      };
    }).filter(Boolean);
  }

  // ── validation ──────────────────────────────────────────────────────────────
  function normalizedPages(pages) {
    return (Array.isArray(pages) ? pages : []).map((page) => ({
      pageIndex: Number(page.pageIndex) || 0,
      pageLabel: page.pageLabel || "",
      key: matchKey(page.text || ""),
      text: String(page.text || ""),
    }));
  }
  // Does this heading appear on the given physical page (or immediately before/after,
  // when the heading fell across a page break)? Only used in structural mode.
  function titleOnPage(title, pages, pageIndex) {
    const key = matchKey(title);
    if (key.length < 3) return -1;
    const order = [0, -1, 1];
    for (const delta of order) {
      const page = pages.find((p) => p.pageIndex === pageIndex + delta);
      if (!page) continue;
      if (page.key.includes(key)) return page.pageIndex;
      // "1. Introduction" matches the printed "Introduction" only when the number is
      // part of the stored title; comparing the numbered form covers both cases.
      const stripped = key.replace(/^\d+/, "");
      if (stripped.length >= 4 && page.key.includes(stripped)) return page.pageIndex;
    }
    return -1;
  }
  // Locate a heading anywhere (and correct a wrong model page) without inventing it.
  function findTitlePage(title, pages) {
    const key = matchKey(title);
    if (key.length < 4) return -1;
    for (const page of pages) if (page.key.includes(key)) return page.pageIndex;
    return -1;
  }
  function nextEntryId(entries) {
    let n = 1;
    const used = new Set((entries || []).map((entry) => entry && entry.id));
    while (used.has("s" + n)) n++;
    return "s" + n;
  }
  function entryId(seed) {
    const n = Number(seed) || 0;
    return "s" + (n > 0 ? n : 1);
  }
  function validPageIndex(index, totalPages) {
    const n = Number(index);
    if (!Number.isFinite(n) || n < 0) return -1;
    if (Number(totalPages) > 0 && n >= Number(totalPages)) return -1;
    return Math.floor(n);
  }
  // Keep the tree legal: starts at level 0 and never descends more than one level in
  // one step (a reader can only understand a subsection after its section).
  function normalizeLevels(entries) {
    let previous = -1;
    return (entries || []).map((entry, i) => {
      let level = Math.max(0, Math.min(MAX_LEVEL, Math.round(Number(entry.level)) || 0));
      if (i === 0) level = 0;
      else if (level > previous + 1) level = previous + 1;
      previous = level;
      return Object.assign({}, entry, { level });
    });
  }
  function structuralEntries(items, meta) {
    const totalPages = Number(meta.totalPages) || 0;
    const labels = meta.pageLabels || [];
    const pages = normalizedPages(meta.pages || []);
    const trusted = !!meta.trusted;
    const out = [];
    const seen = new Set();
    for (const item of items) {
      const title = clipTitle(item.title);
      if (!title) continue;
      const key = matchKey(title) + ":" + String(item.page);
      if (seen.has(key)) continue;
      let pageIndex = physicalPage(item.page, totalPages);
      if (pageIndex < 0) pageIndex = findTitlePage(title, pages);
      if (pageIndex < 0) continue;
      // A body heading must be printed somewhere: the claimed page when it is right,
      // another page when the model miscounted. A title found nowhere is discarded,
      // so structural mode never invents a heading. Contents entries and embedded
      // bookmarks are trusted sources and are not checked again.
      if (!trusted) {
        let at = titleOnPage(title, pages, pageIndex);
        if (at < 0) at = findTitlePage(title, pages);
        if (at < 0) continue;
        pageIndex = at;
      }
      if (totalPages > 0 && pageIndex >= totalPages) continue;
      seen.add(key);
      out.push({
        title, level: item.level, pageIndex,
        pageLabel: pageLabelAt(labels, pageIndex, totalPages),
        quote: item.quote || "", generated: false,
      });
    }
    return normalizeLevels(out);
  }
  function thematicEntries(items, meta) {
    const totalPages = Number(meta.totalPages) || 0;
    const labels = meta.pageLabels || [];
    const seen = new Set();
    let previousPage = -1;
    const out = [];
    for (const item of items) {
      const title = clipTitle(item.title);
      if (!title) continue;
      let pageIndex = physicalPage(item.page, totalPages);
      // A generated section beyond the last page belongs to the closing pages of the
      // document, not to whatever section came before it.
      if (pageIndex < 0 && totalPages > 0 && /^\d+$/.test(String(item.page == null ? "" : item.page)) && Number(item.page) > totalPages) pageIndex = totalPages - 1;
      if (pageIndex < 0) pageIndex = previousPage >= 0 ? previousPage : 0;
      if (totalPages > 0) pageIndex = Math.max(0, Math.min(totalPages - 1, pageIndex));
      const key = matchKey(title) + ":" + pageIndex;
      if (seen.has(key)) continue;
      seen.add(key);
      previousPage = Math.max(previousPage, pageIndex);
      out.push({
        title, level: item.level, pageIndex,
        pageLabel: pageLabelAt(labels, pageIndex, totalPages),
        quote: "", generated: true,
      });
    }
    return normalizeLevels(out);
  }
  // Printed contents → physical pages, keeping the author's order. A contents entry
  // survives when its printed page can be resolved; its title is never changed.
  function tocEntries(items, meta) {
    const totalPages = Number(meta.totalPages) || 0;
    const labels = meta.pageLabels || [];
    const pages = normalizedPages(meta.pages || []);
    // A contents entry that does not appear in the contents text was invented by the
    // model, not printed by the author: structural mode drops it.
    const printed = meta.tocText ? matchKey(meta.tocText) : "";
    const out = [];
    const seen = new Set();
    for (const item of items) {
      const title = clipTitle(item.title);
      if (!title) continue;
      if (printed && !printed.includes(matchKey(title))) continue;
      let pageIndex = resolvePage(item.page, labels, totalPages);
      if (pageIndex < 0) pageIndex = findTitlePage(title, pages);
      if (pageIndex < 0) continue;
      if (totalPages > 0 && pageIndex >= totalPages) continue;
      const key = matchKey(title) + ":" + pageIndex;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        title, level: item.level, pageIndex,
        // Keep the number the author printed in the contents, even when it differs
        // from the physical PDF page used for navigation.
        pageLabel: isPageLabel(item.page) ? String(item.page).trim() : pageLabelAt(labels, pageIndex, totalPages),
        quote: "", generated: false,
      });
    }
    return normalizeLevels(out);
  }
  // Embedded PDF bookmarks are the document's own outline: exact titles and exact
  // destinations, no model involved.
  function bookmarkEntries(items, meta) {
    const totalPages = Number(meta.totalPages) || 0;
    const labels = meta.pageLabels || [];
    const out = [];
    const seen = new Set();
    for (const item of items || []) {
      const title = clipTitle(item.title);
      const pageIndex = validPageIndex(item.pageIndex, totalPages);
      if (!title || pageIndex < 0) continue;
      const key = matchKey(title) + ":" + pageIndex;
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = { title, level: Math.max(0, Math.min(MAX_LEVEL, Number(item.level) || 0)), pageIndex, pageLabel: (item.pageLabel && String(item.pageLabel)) || pageLabelAt(labels, pageIndex, totalPages), quote: "", generated: false };
      // EPUB contents: the book's own link to the heading, more exact than a page.
      if (typeof item.href === "string" && item.href) entry.href = item.href;
      out.push(entry);
    }
    return normalizeLevels(out);
  }
  // Entries from several excerpts share no ids yet: assign the stable ids the editor
  // uses and make the final shape a store can persist.
  function finalizeEntries(entries, meta) {
    const totalPages = Number(meta && meta.totalPages) || 0;
    const labels = (meta && meta.pageLabels) || [];
    const seen = new Set();
    const out = [];
    for (const entry of entries || []) {
      if (!entry || !entry.title) continue;
      const pageIndex = validPageIndex(entry.pageIndex, totalPages);
      if (pageIndex < 0) continue;
      const key = matchKey(entry.title) + ":" + pageIndex;
      if (seen.has(key)) continue;
      seen.add(key);
      const row = {
        id: entry.id || "s" + (out.length + 1),
        title: clipTitle(entry.title),
        level: Math.max(0, Math.min(MAX_LEVEL, Number(entry.level) || 0)),
        pageIndex,
        pageLabel: entry.pageLabel || pageLabelAt(labels, pageIndex, totalPages),
        quote: entry.quote || "",
        generated: !!entry.generated,
      };
      if (typeof entry.href === "string" && entry.href) row.href = entry.href;
      out.push(row);
    }
    return normalizeLevels(out);
  }

  // ── the tree ────────────────────────────────────────────────────────────────
  // Rows visible with the current collapsed set. A collapsed row hides every
  // following deeper row, and the parent marks that it has children.
  function rows(entries, collapsed) {
    const list = Array.isArray(entries) ? entries : [];
    const hidden = collapsed instanceof Set ? collapsed : new Set(collapsed || []);
    const out = [];
    let hideBelow = Infinity;
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      const level = Number(entry.level) || 0;
      if (level > hideBelow) continue;
      hideBelow = Infinity;
      const child = list[i + 1] && Number(list[i + 1].level) === level + 1;
      const open = !hidden.has(entry.id);
      out.push({ entry, index: i, depth: level, hasChildren: !!child, expanded: child ? open : false });
      if (child && !open) hideBelow = level;
    }
    return out;
  }
  // A row's own extent: until the next entry at the same or a higher level.
  function entryRange(entries, index, totalPages) {
    const list = Array.isArray(entries) ? entries : [];
    const entry = list[index];
    if (!entry) return { startPage: 0, endPage: 0 };
    const level = Number(entry.level) || 0;
    let end = Number(totalPages) > 0 ? Number(totalPages) - 1 : entry.pageIndex;
    for (let i = index + 1; i < list.length; i++) {
      if ((Number(list[i].level) || 0) <= level) { end = Math.max(entry.pageIndex, Number(list[i].pageIndex) - 1); break; }
    }
    return { startPage: Number(entry.pageIndex), endPage: Math.max(Number(entry.pageIndex), end) };
  }
  // The heading that owns the reader's current page: the last one that starts at or
  // before it. The tree order is authoritative, not the page numbers alone.
  function activeIndex(entries, pageIndex) {
    const list = Array.isArray(entries) ? entries : [];
    const page = Number(pageIndex);
    let found = -1;
    for (let i = 0; i < list.length; i++) if (Number(list[i].pageIndex) <= page) found = i;
    return found;
  }
  // Move an entry (with its subsections) before `toIndex` in display order.
  function moveEntry(entries, id, toIndex) {
    const list = (entries || []).slice();
    const from = list.findIndex((entry) => entry.id === id);
    if (from < 0) return list;
    const level = Number(list[from].level) || 0;
    let end = from + 1;
    while (end < list.length && (Number(list[end].level) || 0) > level) end++;
    // Never drop the block inside itself.
    if (toIndex > from && toIndex < end) return entries;
    const block = list.splice(from, end - from);
    // toIndex is an index in the original list; removing the block shifts everything
    // after it to the left.
    let target = Math.max(0, Math.min(list.length + block.length, Number(toIndex) || 0));
    if (target > from) target -= block.length;
    target = Math.max(0, Math.min(list.length, target));
    list.splice(target, 0, ...block);
    return normalizeLevels(list);
  }
  function removeEntry(entries, id) {
    const list = (entries || []).slice();
    const at = list.findIndex((entry) => entry.id === id);
    if (at < 0) return list;
    const level = Number(list[at].level) || 0;
    let end = at + 1;
    while (end < list.length && (Number(list[end].level) || 0) > level) end++;
    list.splice(at, end - at);
    return normalizeLevels(list);
  }
  function renameEntry(entries, id, title) {
    const clean = clipTitle(title);
    if (!clean) return entries;
    return (entries || []).map((entry) => entry.id === id ? Object.assign({}, entry, { title: clean }) : entry);
  }
  // Level changes only affect the entry itself; its subsections follow the new depth
  // by the same amount, so a promoted section keeps its family together.
  function setLevel(entries, id, level) {
    const list = (entries || []).slice();
    const at = list.findIndex((entry) => entry.id === id);
    if (at < 0) return list;
    const current = Number(list[at].level) || 0;
    const next = Math.max(0, Math.min(MAX_LEVEL, Math.round(Number(level))));
    const delta = next - current;
    if (!delta) return list;
    const oldLevel = current;
    list[at] = Object.assign({}, list[at], { level: next });
    for (let i = at + 1; i < list.length && (Number(list[i].level) || 0) > oldLevel; i++) {
      list[i] = Object.assign({}, list[i], { level: Math.max(0, Math.min(MAX_LEVEL, (Number(list[i].level) || 0) + delta)) });
    }
    return normalizeLevels(list);
  }
  function setPage(entries, id, pageIndex, pageLabel) {
    return (entries || []).map((entry) => entry.id === id
      ? (({ href, ...rest }) => Object.assign(rest, { pageIndex, pageLabel: pageLabel || entry.pageLabel }))(entry) // a page set by hand replaces the book's link
      : entry);
  }
  // Add a section after the subtree of `afterId` (or at the end). Adding at a page
  // inserts it before the first heading that starts later, keeping the tree ordered.
  function addEntry(entries, opts) {
    const list = (entries || []).slice();
    const spec = opts || {};
    const title = clipTitle(spec.title || "New section");
    const level = Math.max(0, Math.min(MAX_LEVEL, Number(spec.level) || 0));
    const id = spec.id || nextEntryId(list);
    const entry = { id, title, level, pageIndex: validPageIndex(spec.pageIndex, spec.totalPages) < 0 ? 0 : Math.floor(Number(spec.pageIndex)), pageLabel: spec.pageLabel || "", quote: "", generated: !!spec.generated };
    let at = list.length;
    if (spec.afterId) {
      const from = list.findIndex((row) => row.id === spec.afterId);
      if (from >= 0) {
        const parentLevel = Number(list[from].level) || 0;
        at = from + 1;
        while (at < list.length && (Number(list[at].level) || 0) > parentLevel) at++;
      }
    } else if (spec.pageIndex != null) {
      const later = list.findIndex((row) => Number(row.pageIndex) > Number(spec.pageIndex));
      at = later < 0 ? list.length : later;
    }
    list.splice(at, 0, entry);
    return { entries: normalizeLevels(list), id };
  }

  // ── local, model-free detection ─────────────────────────────────────────────
  // The reader can usually tell us where headings are without sending a single
  // character to a model: a printed contents page, or typography (size, weight,
  // numbering, spacing, position). The result is a proposal, never a silent call.
  const DETECT_MIN_CONFIDENCE = 0.55;
  const DETECT_MIN_ENTRIES = 3;
  const DETECT_MAX_ENTRIES = 400;
  const BOLD_FONT = /bold|black|heavy|semibold|demi|extrabold|ultrabold|fat/i;
  const HEADING_WORD = /^(?:abstract|resumen|introduction|introducción|conclusions?|conclusiones|references|bibliografía|bibliography|acknowledg(?:e)?ments?|agradecimientos|appendix|anexo|index|índice|contents|table of contents|preface|foreword|prólogo|prologue|methodology|metodología|results|resultados|discussion|discusión|background|marco teórico)\b/i;
  const clampUnit = (value) => Math.max(0, Math.min(1, Number(value) || 0));
  function weightedMedian(values) {
    const list = (values || []).filter((item) => item && Number.isFinite(item.value) && item.weight > 0);
    if (!list.length) return 0;
    list.sort((a, b) => a.value - b.value);
    const total = list.reduce((sum, item) => sum + item.weight, 0);
    let seen = 0;
    for (const item of list) {
      seen += item.weight;
      if (seen >= total / 2) return item.value;
    }
    return list[list.length - 1].value;
  }
  // Items → visual lines with the measurements a typographic detector needs.
  function layoutLines(page) {
    const items = (page && Array.isArray(page.items) ? page.items : [])
      .map((item) => ({
        str: String(item && item.str || "").trim(),
        x: Number(item && item.x) || 0,
        y: Number(item && item.y) || 0,
        width: Math.max(0, Number(item && item.width) || 0),
        height: Math.max(1, Number(item && item.height) || 10),
        fontName: String(item && item.fontName || ""),
      }))
      .filter((item) => item.str && /\S/.test(item.str));
    if (!items.length) return [];
    items.sort((a, b) => a.y - b.y || a.x - b.x);
    const groups = [];
    for (const item of items) {
      const last = groups[groups.length - 1];
      const tolerance = Math.max(1.6, Math.min(item.height, (last && last.height) || item.height) * 0.5);
      if (!last || Math.abs(item.y - last.y) > tolerance) {
        groups.push({ items: [item], y: item.y, height: item.height, x: item.x, right: item.x + item.width });
      } else {
        last.items.push(item);
        last.y = Math.min(last.y, item.y);
        last.height = Math.max(last.height, item.height);
        last.x = Math.min(last.x, item.x);
        last.right = Math.max(last.right, item.x + item.width);
      }
    }
    const pageHeight = Math.max(1, Number(page && page.height) || Math.max(...groups.map((group) => group.y + group.height), 1));
    const pageWidth = Math.max(1, Number(page && page.width) || Math.max(...groups.map((group) => group.right), 1));
    const lines = groups.map((group, index) => {
      // Join the fragments the way they are printed: a real gap becomes a space, but
      // adjacent glyph runs (a dotted leader, a word split by the PDF) stay together.
      let joined = "";
      let previousItem = null;
      for (const item of group.items) {
        if (!previousItem) joined = item.str;
        else {
          const gap = item.x - (previousItem.x + previousItem.width);
          const space = gap > Math.max(1.5, item.height * 0.2) && !/\s$/.test(joined) && !/^\s/.test(item.str);
          joined += (space ? " " : "") + item.str;
        }
        previousItem = item;
      }
      const text = joined.replace(/\s+/g, " ").trim();
      const chars = Math.max(1, text.length);
      let boldChars = 0;
      let fontChars = new Map();
      for (const item of group.items) {
        const weight = Math.max(1, item.str.length);
        if (BOLD_FONT.test(item.fontName)) boldChars += weight;
        if (item.fontName) fontChars.set(item.fontName, (fontChars.get(item.fontName) || 0) + weight);
      }
      const letters = text.replace(/[^\p{L}]/gu, "");
      const upper = text.replace(/[^\p{Lu}]/gu, "").length;
      const previous = groups[index - 1];
      return {
        text,
        pageIndex: Number(page && page.pageIndex) || 0,
        pageWidth,
        pageHeight,
        x: group.x,
        y: group.y,
        right: group.right,
        width: Math.max(1, group.right - group.x),
        height: group.height,
        size: weightedMedian(group.items.map((item) => ({ value: item.height, weight: Math.max(1, item.str.length) }))) || group.height,
        boldRatio: boldChars / chars,
        capsRatio: letters ? upper / letters.length : 0,
        fonts: fontChars,
        gapBefore: previous ? Math.max(0, group.y - (previous.y + previous.height)) : 0,
      };
    }).filter((line) => line.text);
    return lines;
  }
  function textPagesFromLayout(pages, lineSets) {
    return (Array.isArray(pages) ? pages : []).map((page, i) => ({
      pageIndex: Number(page.pageIndex) || 0,
      pageLabel: page.pageLabel || "",
      text: (lineSets ? lineSets[i] : layoutLines(page)).map((line) => line.text).join("\n"),
    }));
  }
  function lineMetrics(pages, lineSets) {
    const lines = (lineSets || (pages || []).map(layoutLines)).flat();
    const sizeValues = [], boldValues = [], gaps = [];
    for (const line of lines) {
      if (line.text.length >= 12) {
        sizeValues.push({ value: line.size, weight: line.text.length });
        boldValues.push({ value: line.boldRatio, weight: line.text.length });
      }
      if (line.gapBefore > 0 && line.gapBefore < line.pageHeight * 0.2) gaps.push(line.gapBefore);
    }
    const bodySize = weightedMedian(sizeValues) || 10;
    const bodyBold = weightedMedian(boldValues) || 0;
    gaps.sort((a, b) => a - b);
    const medianGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : bodySize * 0.6;
    return { lines, bodySize, bodyBold, medianGap };
  }
  // Running heads and footers repeat across pages; a real heading almost never does.
  function repeatedLineKeys(lines, bodySize) {
    const seen = new Map();
    for (const line of lines) {
      const inMargin = line.y < line.pageHeight * 0.12 || line.y + line.height > line.pageHeight * 0.9;
      if (!inMargin && line.text.length > 90) continue;
      const key = matchKey(line.text).slice(0, 90);
      if (key.length < 3) continue;
      if (!seen.has(key)) seen.set(key, { count: 0, pages: new Set(), maxSize: 0 });
      const entry = seen.get(key);
      entry.count++;
      entry.pages.add(line.pageIndex);
      entry.maxSize = Math.max(entry.maxSize, line.size);
    }
    const repeated = new Set();
    for (const [key, entry] of seen) if (entry.pages.size >= 3 && entry.maxSize <= bodySize * 1.3) repeated.add(key);
    return repeated;
  }
  function headingNumber(text) {
    const s = String(text || "").trim();
    const numeric = /^(\d{1,3}(?:[.\-]\d{1,3}){0,5})\s*[.)]?\s+\S/.exec(s);
    if (numeric) return { depth: Math.min(MAX_LEVEL, numeric[1].split(/[.-]/).filter(Boolean).length - 1), kind: "number" };
    if (/^(?:part|chapter|section|capítulo|parte|sección|anexo|appendix)\b/i.test(s)) return { depth: 0, kind: "word" };
    if (/^(?:[IVXLCDM]{1,7}|[A-Z])[.)]\s+\S/.test(s)) return { depth: 0, kind: "letter" };
    return null;
  }
  function headingCandidate(line, ctx) {
    const text = line.text;
    if (!text || text.length < 2 || text.length > 180) return null;
    if (/^\d{1,5}$/.test(text) || /^[ivxlcdm]{1,8}$/i.test(text)) return null;
    if (/^(?:figure|fig\.?|table|tabla|chart|graph|map|source|fuente|note|nota)\s*\d/i.test(text)) return null;
    if (/^(?:https?:|doi:|www\.)|@/.test(text)) return null;
    if (/^[•·▪◦*-]\s/.test(text)) return null;
    const ratio = line.size / (ctx.bodySize || line.size || 1);
    const number = headingNumber(text);
    const keyword = HEADING_WORD.test(text);
    const repeated = ctx.repeated.has(matchKey(text).slice(0, 90));
    const relativeBold = line.boldRatio >= 0.6 && line.boldRatio > ctx.bodyBold + 0.15;
    const top = line.pageHeight > 0 && line.y < line.pageHeight * 0.3;
    const centered = line.x > line.pageWidth * 0.12 && line.right < line.pageWidth * 0.88 && line.width < line.pageWidth * 0.72;
    let score = 0;
    if (ratio >= 1.6) score += 0.32;
    else if (ratio >= 1.35) score += 0.26;
    else if (ratio >= 1.18) score += 0.16;
    else if (ratio >= 1.08) score += 0.08;
    else if (ratio <= 0.92) score -= 0.35;
    if (relativeBold) score += 0.14;
    if (number) score += 0.22;
    if (keyword) score += 0.12;
    if (line.capsRatio >= 0.7 && text.length <= 80) score += 0.05;
    if (top) score += 0.05;
    if (line.gapBefore > ctx.medianGap * 1.7) score += 0.08;
    if (centered && ratio > 1.05) score += 0.03;
    if (text.length <= 100) score += 0.04;
    if (repeated) score -= 0.4;
    if (!number && !keyword && !relativeBold && ratio < 1.1) score -= 0.3;
    if (!number && !keyword && line.boldRatio < 0.5 && ratio < 1.18) score -= 0.15;
    if (/^\p{Ll}/u.test(text)) score -= 0.12;
    if (text.split(/\s+/).length > 24) score -= 0.15;
    if (/[.;,]$/.test(text)) score -= 0.22;
    const strong = ratio >= 1.15 || !!number || keyword || relativeBold;
    if (!strong || score < 0.42) return null;
    return { title: text, score: clampUnit(score), number, keyword, ratio, level: 0, line };
  }
  function headingEntriesFromLayout(pages, opts) {
    opts = opts || {};
    const metrics = lineMetrics(pages, opts.lineSets);
    if (!metrics.lines.length) return { entries: [], confidence: 0, reliable: false };
    const repeated = repeatedLineKeys(metrics.lines, metrics.bodySize);
    const tocPages = new Set(opts.tocPages || []);
    const candidates = [];
    for (const line of metrics.lines) {
      if (tocPages.has(line.pageIndex)) continue;
      const candidate = headingCandidate(line, { bodySize: metrics.bodySize, bodyBold: metrics.bodyBold, medianGap: metrics.medianGap, repeated });
      if (candidate) candidates.push(candidate);
    }
    if (!candidates.length) return { entries: [], confidence: 0, reliable: false };
    // Unnumbered headings use their type size as the hierarchy signal; numbered ones
    // carry their own depth (1 → 0, 1.1 → 1, …).
    const ratios = [...new Set(candidates.map((candidate) => Math.round(candidate.ratio * 20) / 20))].sort((a, b) => b - a);
    for (const candidate of candidates) {
      if (candidate.number) candidate.level = candidate.number.depth;
      else if (candidate.keyword) candidate.level = 0;
      else {
        const rank = ratios.findIndex((ratio) => Math.abs(ratio - candidate.ratio) < 0.11);
        candidate.level = rank < 0 ? 1 : Math.min(MAX_LEVEL, rank);
      }
    }
    candidates.sort((a, b) => a.line.pageIndex - b.line.pageIndex || a.line.y - b.line.y || a.line.x - b.line.x);
    const seen = new Set();
    const entries = [];
    for (const candidate of candidates) {
      if (entries.length >= DETECT_MAX_ENTRIES) break;
      const title = clipTitle(candidate.title);
      const key = matchKey(title) + ":" + candidate.line.pageIndex;
      if (!title || seen.has(key)) continue;
      seen.add(key);
      entries.push({
        title,
        level: Math.max(0, Math.min(MAX_LEVEL, candidate.level)),
        pageIndex: candidate.line.pageIndex,
        pageLabel: pageLabelAt(opts.pageLabels || [], candidate.line.pageIndex, opts.totalPages),
        quote: "", generated: false,
      });
    }
    const normalized = normalizeLevels(entries);
    if (!normalized.length) return { entries: [], confidence: 0, reliable: false };
    const average = candidates.reduce((sum, candidate) => sum + candidate.score, 0) / candidates.length;
    const strong = candidates.filter((candidate) => candidate.score >= 0.68).length;
    const level0 = normalized.filter((entry) => entry.level === 0).length;
    const confidence = clampUnit(average * 0.5 + Math.min(1, normalized.length / 10) * 0.2 + Math.min(1, strong / 5) * 0.2 + (level0 ? 0.1 : 0));
    const reliable = normalized.length >= DETECT_MIN_ENTRIES && level0 >= 1 && confidence >= DETECT_MIN_CONFIDENCE;
    return { entries: normalized, confidence, reliable, candidates: candidates.length };
  }
  // A locally parsed printed contents page: titles, printed page numbers and the
  // indentation/numbering the typesetter used, all without a model.
  function printedTocEntries(tocPages, opts) {
    opts = opts || {};
    const pages = normalizedPages(opts.pages || []);
    const labels = opts.pageLabels || [];
    const totalPages = Number(opts.totalPages) || pages.length;
    const entries = [];
    const tocIndexes = new Set((tocPages || []).map((page) => Number(page.pageIndex) || 0));
    const bodyPages = pages.filter((page) => !tocIndexes.has(page.pageIndex));
    let candidates = 0, resolved = 0;
    for (const tocPage of tocPages || []) {
      const rawLines = String(tocPage && tocPage.text || "").replace(/\r/g, "").split("\n");
      for (const rawLine of rawLines) {
        const raw = rawLine.replace(/\t/g, "    ");
        const line = raw.trim();
        if (!line || /^(?:contents|table of contents|contenido|índice|indice|sumario|índice general)\s*$/i.test(line)) continue;
        const match = /^(.{2,180}?)(?:\.{2,}|…{2,}|·{2,}|\s{3,})\s*(\d{1,5}|[ivxlcdm]{1,8})\s*$/i.exec(line);
        if (!match) continue;
        candidates++;
        const title = match[1].replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");
        if (!title || title.length < 2) continue;
        // The title's actual occurrence in the body is stronger than a printed
        // number (front matter often offsets it); use the printed page as fallback.
        let pageIndex = findTitlePage(title, bodyPages);
        if (pageIndex < 0) pageIndex = resolvePage(match[2], labels, totalPages);
        if (pageIndex < 0) continue;
        const indent = (raw.match(/^\s*/) || [""])[0].replace(/\t/g, "    ").length;
        const number = headingNumber(title);
        const level = number ? number.depth : indent >= 8 ? 2 : indent >= 3 ? 1 : 0;
        resolved++;
        entries.push({ title, level, pageIndex, pageLabel: String(match[2]).trim(), quote: "", generated: false });
      }
    }
    const normalized = normalizeLevels(finalizeEntries(entries, { totalPages, pageLabels: labels }));
    const ratio = candidates ? resolved / candidates : 0;
    const confidence = clampUnit(ratio * 0.65 + Math.min(1, normalized.length / 10) * 0.25 + (tocPages && tocPages.length ? 0.1 : 0));
    const reliable = normalized.length >= DETECT_MIN_ENTRIES && ratio >= 0.6 && confidence >= DETECT_MIN_CONFIDENCE;
    return { entries: normalized, confidence, reliable, candidates };
  }
  // The single entry point used by the sidebar: printed contents first (the author's
  // own structure), then typographic heading detection. Nothing here calls a model.
  function detectLocalOutline(layoutPages, textPages, opts) {
    opts = opts || {};
    const hasText = Array.isArray(textPages) && textPages.length;
    const lineSets = hasText ? null : (layoutPages || []).map(layoutLines);
    const pages = (hasText ? textPages : textPagesFromLayout(layoutPages, lineSets)).map((page) => ({
      pageIndex: Number(page.pageIndex) || 0,
      pageLabel: page.pageLabel || "",
      text: String(page.text || ""),
    }));
    const totalPages = Number(opts.totalPages) || pages.length;
    const pageLabels = (opts.pageLabels || []).some(Boolean)
      ? opts.pageLabels : inferPageLabels(pages.map((page) => page.text), totalPages);
    const tocPages = detectTocPages(pages);
    const printed = tocPages.length ? printedTocEntries(tocPages, { pages, pageLabels, totalPages }) : { entries: [], confidence: 0, reliable: false };
    const layout = printed.reliable ? { entries: [], confidence: 0, reliable: false }
      : headingEntriesFromLayout(layoutPages, { lineSets, pageLabels, totalPages, tocPages: tocPages.map((page) => page.pageIndex) });
    let source, result;
    if (printed.reliable) { source = "contents"; result = printed; }
    else if (layout.reliable) { source = "layout"; result = layout; }
    else if (printed.entries.length && printed.confidence > layout.confidence) { source = "contents"; result = printed; }
    else { source = "layout"; result = layout; }
    return {
      origin: "detected", source,
      entries: result.entries || [],
      confidence: clampUnit(result.confidence),
      reliable: !!result.reliable,
      tocPages: tocPages.map((page) => page.pageIndex),
      totalPages, pageLabels,
    };
  }

  // ── outline documents ──────────────────────────────────────────────────────
  // Where an outline comes from. `native` is the document's own PDF outline,
  // `detected` is the local, model-free analysis, `ai` an explicit generation and
  // `edited` any proposal the user has changed by hand.
  const ORIGINS = ["native", "detected", "ai", "edited"];
  function originFor(source, model) {
    if (ORIGINS.includes(source && source.origin)) return source.origin;
    const kind = String(source && source.source || "");
    if (kind === "bookmarks") return "native";
    if (kind === "thematic") return "ai";
    if (kind === "edited") return "edited";
    if (model && model.provider && model.model) return "ai";
    return "detected";
  }
  function normalizeOutline(raw, meta) {
    const source = raw && typeof raw === "object" ? raw : {};
    const ref = meta || {};
    const totalPages = Number(source.totalPages) || Number(ref.totalPages) || 0;
    const labels = Array.isArray(source.pageLabels) ? source.pageLabels.map((label) => String(label == null ? "" : label)) : (ref.pageLabels || []);
    const entries = finalizeEntries(source.entries || [], { totalPages, pageLabels: labels });
    return {
      version: 1,
      id: String(source.id || ref.attachmentKey || ""),
      libraryID: Number(source.libraryID != null ? source.libraryID : ref.libraryID) || 0,
      attachmentKey: String(source.attachmentKey || ref.attachmentKey || ""),
      itemKey: String(source.itemKey || ref.itemKey || ""),
      title: String(source.title || ref.title || ""),
      mode: MODES.includes(source.mode) ? source.mode : "structural",
      lang: source.lang === "es" ? "es" : "en",
      model: source.model && source.model.provider && source.model.model ? { provider: String(source.model.provider), model: String(source.model.model) } : null,
      source: ["bookmarks", "contents", "layout", "text", "headings", "thematic", "mixed", "edited"].includes(source.source) ? source.source : "edited",
      origin: originFor(source, source.model),
      confidence: Math.max(0, Math.min(1, Number(source.confidence) || 0)),
      totalPages,
      pageLabels: labels,
      entries,
      createdAt: Number(source.createdAt) || Date.now(),
      updatedAt: Number(source.updatedAt) || Date.now(),
    };
  }

  // A detection result is a proposal, not the user's saved index: same entries and
  // provenance plus the confidence and the file signature that produced them.
  function normalizeDetection(raw, meta) {
    const source = raw && typeof raw === "object" ? raw : {};
    const outline = normalizeOutline(Object.assign({}, source, { mode: "structural" }), meta);
    return {
      version: 1,
      origin: source.origin === "native" ? "native" : "detected",
      source: outline.source === "edited" ? "layout" : outline.source,
      confidence: clampUnit(source.confidence),
      reliable: source.reliable === true,
      engine: String(source.engine || "local-v1"),
      signature: String(source.signature || ""),
      detectedAt: Number(source.detectedAt) || Date.now(),
      libraryID: outline.libraryID,
      attachmentKey: outline.attachmentKey,
      itemKey: outline.itemKey,
      title: outline.title,
      totalPages: outline.totalPages,
      pageLabels: outline.pageLabels,
      entries: outline.entries,
    };
  }

  // ── storage ────────────────────────────────────────────────────────────────
  // One file per attachment, under the Zotero profile. Atomic writes; a corrupt or
  // missing file reads as "no outline". Detection has its own file so accepting or
  // editing the proposal cannot make the detector run again.
  function store(io) {
    const IO = io.IOUtils, PU = io.PathUtils;
    const dir = () => PU.join(io.profileDir || PU.profileDir, "nodus-zotero-outlines");
    const safe = (value) => String(value == null ? "" : value).replace(/[^a-z0-9_-]/gi, "");
    const name = (ref) => safe(Number(ref && ref.libraryID) || 0) + "-" + safe(ref && ref.attachmentKey);
    const path = (ref) => PU.join(dir(), name(ref) + ".json");
    const detectionPath = (ref) => PU.join(dir(), name(ref) + ".detected.json");
    async function load(ref) {
      try {
        const parsed = JSON.parse(await IO.readUTF8(path(ref)));
        const outline = normalizeOutline(parsed, ref);
        return outline.entries.length ? outline : null;
      } catch (e) { return null; }
    }
    // A cached detection is reused only while the file has the same signature, so
    // replacing or editing the PDF invalidates it.
    async function loadDetection(ref, signature) {
      try {
        const parsed = JSON.parse(await IO.readUTF8(detectionPath(ref)));
        if (signature && parsed && parsed.signature && String(parsed.signature) !== String(signature)) return null;
        const detection = normalizeDetection(parsed, ref);
        // An empty detection is still a result: it says "nothing reliable found",
        // and keeps the next open from repeating the same local scan.
        return parsed && (parsed.version === 1 || parsed.detectedAt || parsed.engine) ? detection : null;
      } catch (e) { return null; }
    }
    async function saveDetection(detection) {
      const normalized = normalizeDetection(detection, detection);
      normalized.detectedAt = Number(detection && detection.detectedAt) || Date.now();
      await IO.makeDirectory(dir(), { createAncestors: true, ignoreExisting: true });
      await IO.writeUTF8(detectionPath(normalized), JSON.stringify(normalized), { tmpPath: detectionPath(normalized) + ".tmp" });
      return normalized;
    }
    async function clearDetection(ref) {
      try { await IO.remove(detectionPath(ref)); return true; } catch (e) { return false; }
    }
    async function save(outline) {
      const normalized = normalizeOutline(outline, outline);
      normalized.updatedAt = Date.now();
      await IO.makeDirectory(dir(), { createAncestors: true, ignoreExisting: true });
      await IO.writeUTF8(path(normalized), JSON.stringify(normalized), { tmpPath: path(normalized) + ".tmp" });
      return normalized;
    }
    async function clear(ref) {
      try { await IO.remove(path(ref)); return true; } catch (e) { return false; }
    }
    return { dir, path, detectionPath, load, save, clear, loadDetection, saveDetection, clearDetection };
  }

  window.NodusOutline = {
    MODES, MAX_LEVEL, SCHEMA, LANG_NAMES,
    clipTitle, matchKey, words, romanToInt, isPageLabel, pageLabelAt, physicalPage, resolvePage,
    detectTocPages, inferPageLabels, pageGroups,
    structuralPrompt, tocPrompt, thematicPrompt, parseJson, readEntries,
    layoutLines, textPagesFromLayout, lineMetrics, repeatedLineKeys, headingNumber,
    headingEntriesFromLayout, printedTocEntries, detectLocalOutline,
    normalizedPages, titleOnPage, findTitlePage, normalizeLevels,
    structuralEntries, thematicEntries, tocEntries, bookmarkEntries, finalizeEntries,
    rows, entryRange, activeIndex, moveEntry, removeEntry, renameEntry, setLevel, setPage, addEntry,
    normalizeOutline, normalizeDetection, originFor, ORIGINS, store,
  };
})();
