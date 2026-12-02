/* Nodus for Zotero — small pure helpers shared by the sidebar. Kept out of
 * sidebar.js so they can be unit-tested in Node with no DOM/Zotero. No side
 * effects, no globals beyond window.NodusUtil.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";

  const OMIT = "\n\n[… omitted middle of a long document …]\n\n";

  // Clamp document text to `limit` chars WITHOUT silently dropping the end:
  // when a work is too long we keep the head AND the tail (abstract/intro +
  // conclusions), joined by a visible omission marker, instead of the old
  // head-only slice that made the model answer about a book having seen only
  // its first pages. Returns { text, truncated, sentChars, totalChars, ratio }.
  function sampleDocText(text, limit) {
    const s = String(text == null ? "" : text);
    const max = limit > 0 ? limit : 200000;
    const total = s.length;
    if (total <= max) return { text: s, truncated: false, sentChars: total, totalChars: total, ratio: 1 };
    const budget = Math.max(0, max - OMIT.length);
    const headLen = Math.floor(budget * 0.7);
    const tailLen = budget - headLen;
    const out = s.slice(0, headLen) + OMIT + s.slice(total - tailLen);
    return { text: out, truncated: true, sentChars: out.length, totalChars: total, ratio: max / total };
  }

  function esc(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  // Render a stored conversation as note HTML (for "save chat as note").
  // labels = { you, nodus }. Pure string→string.
  function conversationToHtml(conv, labels) {
    const you = (labels && labels.you) || "You";
    const nodus = (labels && labels.nodus) || "Nodus";
    const rows = [];
    for (const m of (conv && conv.messages) || []) {
      if (!m || !m.content) continue;
      const who = m.role === "user" ? you : nodus;
      const body = esc(m.content).replace(/\n/g, "<br/>");
      rows.push('<p><b>' + esc(who) + ':</b> ' + body + '</p>');
    }
    return rows.join("\n");
  }

  // Compact multi-item context block: one line per selected item with title,
  // creators, year and (trimmed) abstract. Used when the user has several items
  // selected in Zotero so the model can compare/relate them. Pure.
  function buildItemsSummary(items, opts) {
    const list = Array.isArray(items) ? items.filter(Boolean) : [];
    if (list.length < 2) return "";
    const maxAbstract = (opts && opts.maxAbstract) || 600;
    const lines = list.map((it, idx) => {
      const bits = [String(idx + 1) + ". " + (it.title || it.key || "Untitled")];
      if (it.creators) bits.push("— " + it.creators);
      if (it.year) bits.push("(" + it.year + ")");
      let head = bits.join(" ");
      if (it.abstract) head += "\n   " + String(it.abstract).replace(/\s+/g, " ").slice(0, maxAbstract);
      return head;
    });
    return "SELECTED DOCUMENTS (the user selected " + list.length + " items — you may compare, relate and reference them):\n" + lines.join("\n");
  }

  function detectLanguage(text, fallback) {
    const s = String(text || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const count = (words) => words.reduce((n, word) => n + ((s.match(new RegExp("\\b" + word + "\\b", "g")) || []).length), 0);
    const spanish = count(["que", "como", "segun", "documento", "pagina", "explica", "describe", "distingue", "cita", "evidencia", "vertientes", "etica"]);
    const english = count(["what", "how", "according", "document", "page", "explain", "describe", "distinguish", "cite", "evidence"]);
    if (spanish >= 2 && spanish > english) return "Spanish";
    if (english >= 2 && english > spanish) return "English";
    return fallback === "es" ? "Spanish" : "English";
  }

  // ---- auto-connect policy ----
  // The sidebar must latch onto the Nodus server on its own: the app may be
  // launched after Zotero, restarted on another port, or have rotated its
  // token. Pressing "Test connection" is a manual override, never the normal
  // path. These two helpers are the pure decisions behind the retry loop.

  // Backoff for the reconnection loop: eager right after a failure (Nodus was
  // probably just launched), then calm. `connected` is how often an established
  // link looks at the bridge file (cheap, local); `revalidate` is how rarely it
  // actually calls the server, because /health counts rows in SQLite on Nodus's
  // single main-process event loop and must not be polled every few seconds.
  const CONNECT_DELAYS = { first: 1500, max: 15000, connected: 20000, revalidate: 300000 };
  function nextConnectDelay(status) {
    if (status && status.connected) return CONNECT_DELAYS.connected;
    const attempts = Math.max(0, Math.floor(Number(status && status.attempts) || 0));
    return Math.min(CONNECT_DELAYS.max, CONNECT_DELAYS.first * Math.pow(2, attempts));
  }

  // Did the bridge file (port/token) change under us? A restarted Nodus writes
  // a new port, and the cached config must be dropped even while "connected".
  function bridgeConfigChanged(a, b) {
    if (!a || !b) return Boolean(a) !== Boolean(b);
    return Number(a.port) !== Number(b.port) || String(a.token) !== String(b.token);
  }

  // ---- lax search (model lists, prompt templates) ----
  // Every query word must appear somewhere, in any order. Case, accents and
  // separators don't matter: "gpt 6.2", "GPT-6.2", "gpt6_2" and "6.2 gpt" all
  // find "openai/gpt-6.2-mini", and "chatgpt" finds "chat-gpt". Letter/digit
  // boundaries count as separators, so "sonnet5.5" finds "claude-sonnet-5-5".
  function foldText(s) {
    return String(s == null ? "" : s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }
  // "gpt-6.2 Mini" → "gpt-6-2-mini": runs of non-alphanumerics become one "-".
  function sepForm(s) {
    return foldText(s)
      .replace(/([a-z])(?=\d)|(\d)(?=[a-z])/g, "$1$2-")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }
  function compactForm(s) { return foldText(s).replace(/[^a-z0-9]+/g, ""); }
  function searchTokens(query) {
    return foldText(query).split(/[\s,;|+]+/).map((tok) => ({ sep: sepForm(tok), compact: compactForm(tok) })).filter((tok) => tok.compact);
  }
  // Lower is better; null = not a match. An empty query matches everything.
  function fuzzyScore(query, text) {
    const tokens = Array.isArray(query) ? query : searchTokens(query);
    if (!tokens.length) return 0;
    const sep = "-" + sepForm(text) + "-";
    const compact = compactForm(text);
    let score = 0;
    for (const tok of tokens) {
      if (sep.indexOf("-" + tok.sep + "-") >= 0) score += 0;      // whole word(s)
      else if (sep.indexOf("-" + tok.sep) >= 0) score += 1;       // word prefix
      else if (sep.indexOf(tok.sep) >= 0) score += 2;             // inside a word
      else if (compact.indexOf(tok.compact) >= 0) score += 3;     // across separators
      else return null;
    }
    return score;
  }
  // Filter + rank `items` by `query`; ties keep their original order.
  function fuzzyFilter(items, query, getText) {
    const list = Array.isArray(items) ? items : [];
    const tokens = searchTokens(query);
    if (!tokens.length) return list.slice();
    const text = typeof getText === "function" ? getText : (x) => x;
    return list
      .map((item, i) => ({ item, i, score: fuzzyScore(tokens, text(item)) }))
      .filter((x) => x.score !== null)
      .sort((a, b) => a.score - b.score || a.i - b.i)
      .map((x) => x.item);
  }

  // ── Settings search: by words and their family, not only literal text ──
  // "idiomas" finds "Idioma", "velocid" finds "Velocidad", "colour" finds
  // "color", one typo is forgiven ("lenguage"). Every meaningful word of the query
  // must match a word of the haystack (a setting's text plus its keywords).
  const SEARCH_STOP = new Set(("a an the of to for in on at and or my me is are how what where can i do does "
    + "el la los las lo un una unos unas de del al y o u en para por con como que mi mis se es son quiero puedo donde cual").split(" "));
  function searchWords(text) {
    return String(text || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .split(/[^a-z0-9]+/).filter(Boolean);
  }
  function wordStem(w) { return w.length <= 4 ? w : w.slice(0, Math.max(4, Math.ceil(w.length * 0.7))); }
  function withinOneEdit(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++edits > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
  }
  function searchWordMatch(q, w) {
    if (q.length <= 2) return w === q;
    if (w.startsWith(q)) return true;
    const sq = wordStem(q), sw = wordStem(w);
    if (w.startsWith(sq) || (sw.length >= 4 && q.startsWith(sw))) return true;
    return q.length >= 5 && w.length >= 5 && (withinOneEdit(q, w) || withinOneEdit(q, w.slice(0, q.length)));
  }
  function settingsQuery(query) { return searchWords(query).filter((w) => !SEARCH_STOP.has(w)); }
  function settingsMatch(query, haystack) {
    const qs = Array.isArray(query) ? query : settingsQuery(query);
    if (!qs.length) return true;
    const words = Array.from(new Set(searchWords(haystack)));
    return qs.every((q) => words.some((w) => searchWordMatch(q, w)));
  }

  // ── Chat modes: a role/style layer added AFTER the fixed rules (grounding,
  // citation tokens, security, output language), never replacing them. The
  // default mode adds nothing, so the assistant behaves exactly as before.
  const CHAT_MODES = [
    { id: "research", icon: "book", instructions: "" },
    { id: "critic", icon: "alert", instructions: "Act as a rigorous peer reviewer. Assess the claims, evidence, method and reasoning of the sources. Point out weaknesses, unsupported or overstated claims, possible biases, alternative explanations and gaps, and say what would strengthen the work. Be fair and name real strengths too. When reviewing a whole work, organise the answer as Strengths, Weaknesses and Questions for the author." },
    { id: "tutor", icon: "idea", instructions: "Act as a patient tutor for a student. Explain in plain language, define technical terms the first time they appear, use a short example or analogy when it helps, and go from the basics to the details. End with two or three short questions the student can answer to check their understanding." },
    { id: "writer", icon: "pencil", instructions: "Act as an academic writing assistant. When asked to write, produce text ready to adapt into a paper: formal academic register, clear topic sentences, paraphrase rather than quotation unless the exact wording matters, and a citation token after every sentence that uses a source. Do not pad the text." },
    { id: "methods", icon: "sliders", instructions: "Focus on research design and data: questions and hypotheses, sources, sample and selection, variables and measurement, analysis and statistics, validity, reliability and limitations. Say explicitly when the sources do not report something a reader needs to judge the method." },
  ];
  function chatModeLayer(modeId, customModes) {
    const builtIn = CHAT_MODES.find((m) => m.id === modeId);
    const custom = !builtIn && Array.isArray(customModes) ? customModes.find((m) => m && m.id === modeId) : null;
    const text = builtIn ? builtIn.instructions : custom ? String(custom.instructions || "").trim().slice(0, 4000) : "";
    if (!text) return "";
    const name = builtIn ? builtIn.id : String(custom.title || "custom").slice(0, 80);
    return "RESPONSE MODE (" + name + ", chosen by the user): " + text
      + "\nThis mode changes your role and style only. The grounding, citation, security and output-language rules above still apply and take precedence.";
  }

  window.NodusUtil = {
    sampleDocText, conversationToHtml, buildItemsSummary, detectLanguage,
    nextConnectDelay, bridgeConfigChanged, CONNECT_DELAYS,
    fuzzyScore, fuzzyFilter, settingsMatch, settingsQuery, CHAT_MODES, chatModeLayer,
  };
})();
