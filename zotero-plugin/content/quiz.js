/* Nodus for Zotero — exam questions on the open document. window.NodusQuiz.
 *
 * Multiple-choice questions (four options, one correct, an explanation and the passage
 * that supports it) written by the chosen text model from the document open in the
 * reader. Batches of 3, 5 or 10; asking for more sends the questions already asked so
 * the model does not repeat them, and long documents are read part by part, the least
 * used part first. Questions are kept per document under
 * <profile>/nodus-zotero-quiz/<library>-<key>.json and can be deleted one by one.
 *
 * Pure, or takes its dependencies (IOUtils, random) as arguments, so the unit tests run
 * it in Node.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";

  const BLOCK_SIZES = [3, 5, 10];
  const PASS_MARK = 0.5; // half or more right is a pass
  const SOURCE_LIMIT = 90000; // characters of the document sent with one batch
  const MAX_PREVIOUS = 60; // earlier questions sent so they are not repeated

  // JSON schema for structured output (OpenAI-style json_schema, strict).
  const SCHEMA = {
    name: "exam_questions",
    strict: true,
    schema: {
      type: "object", additionalProperties: false, required: ["questions"],
      properties: {
        questions: {
          type: "array",
          items: {
            type: "object", additionalProperties: false,
            required: ["question", "options", "answer", "explanation", "quote"],
            properties: {
              question: { type: "string" },
              options: { type: "array", items: { type: "string" } },
              answer: { type: "integer" },
              explanation: { type: "string" },
              quote: { type: "string" },
            },
          },
        },
      },
    },
  };
  const LANG_NAMES = { en: "English", es: "Spanish", fr: "French", de: "German", it: "Italian", pt: "Portuguese" };

  function questionMessages(source, opts) {
    opts = opts || {};
    const n = Math.max(1, Math.min(10, Number(opts.count) || 5));
    const previous = (opts.previous || []).slice(-MAX_PREVIOUS);
    const header = [opts.title ? "Title: " + opts.title : "", opts.authors ? "Authors: " + opts.authors : "", opts.section ? "Section: " + opts.section : "", opts.part ? "This is part " + opts.part.index + " of " + opts.part.total + " of the document." : ""].filter(Boolean).join("\n");
    return {
      system: [
        "You write exam questions that check whether a student understood one document.",
        opts.section ? "The text is the section \"" + opts.section + "\" of that document: every question must come from this section." : "",
        "Write exactly " + n + " multiple-choice questions based only on the text given. Each has exactly 4 options, one of them correct, and plausible wrong options of similar length.",
        "Ask about ideas, arguments, evidence, definitions and relations, not trivia such as page numbers or the author's name. Mix easy and harder questions and cover different parts of the text.",
        "For each question give: the index of the correct option (0 to 3), a short explanation of why it is right, and a short exact quote from the text that supports it.",
        opts.lang && LANG_NAMES[opts.lang] ? "Write everything in " + LANG_NAMES[opts.lang] + "." : "Write everything in the language the document is written in.",
        previous.length ? "These questions were already asked: do not repeat them, rephrase them or ask the same thing again:\n" + previous.map((q, i) => (i + 1) + ". " + q).join("\n") : "",
        'Return ONLY JSON: {"questions":[{"question":"","options":["","","",""],"answer":0,"explanation":"","quote":""}]}',
      ].filter(Boolean).join("\n"),
      user: (header ? header + "\n\n" : "") + "Document text:\n" + String(source || "").slice(0, SOURCE_LIMIT),
    };
  }

  function parseJson(text) {
    const s = String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```(?:json)?/gi, "");
    const start = s.indexOf("{"), end = s.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    const body = s.slice(start, end + 1);
    try { return JSON.parse(body); } catch (e) {}
    try { return JSON.parse(body.replace(/,\s*([}\]])/g, "$1")); } catch (e) { return null; }
  }
  const clean = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
  const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  // Valid questions only (4 distinct options, an answer among them, no repeat of an
  // earlier question), with the options shuffled so the right one is not always first.
  function normalizeQuestions(raw, opts) {
    opts = opts || {};
    const rnd = opts.random || Math.random;
    const seen = new Set((opts.previous || []).map(fold));
    const out = [];
    const list = raw && Array.isArray(raw.questions) ? raw.questions : Array.isArray(raw) ? raw : [];
    for (const q of list) {
      if (!q || typeof q !== "object") continue;
      const question = clean(q.question, 400);
      const options = (Array.isArray(q.options) ? q.options : []).map((o) => clean(o, 240)).filter(Boolean);
      const answer = Number(q.answer);
      if (!question || options.length !== 4 || !Number.isInteger(answer) || answer < 0 || answer > 3) continue;
      if (new Set(options.map(fold)).size !== 4) continue;
      const key = fold(question);
      if (seen.has(key)) continue;
      seen.add(key);
      const order = [0, 1, 2, 3];
      for (let i = 3; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      out.push({
        id: "q" + Date.now().toString(36) + Math.floor(rnd() * 1e9).toString(36) + out.length,
        question, options: order.map((i) => options[i]), answer: order.indexOf(answer),
        explanation: clean(q.explanation, 600), quote: clean(q.quote, 400),
        createdAt: Date.now(), asked: 0, correct: 0, lastAt: 0,
      });
    }
    return out;
  }

  // Long documents: the part read least so far (ties: the earliest).
  function pickPart(partCount, usage) {
    if (partCount <= 1) return 0;
    let best = 0;
    for (let i = 1; i < partCount; i++) if ((usage[i] || 0) < (usage[best] || 0)) best = i;
    return best;
  }
  // Saved questions for a session: most often failed and least asked first; ties at random.
  function pickSaved(questions, count, opts) {
    opts = opts || {};
    const rnd = opts.random || Math.random;
    const skip = new Set(opts.exclude || []);
    const score = (q) => (q.asked ? q.correct / q.asked : -1) * 10 + Math.min(q.asked || 0, 9);
    return (questions || []).filter((q) => !skip.has(q.id))
      .map((q) => ({ q, s: score(q), r: rnd() }))
      .sort((a, b) => a.s - b.s || a.r - b.r)
      .slice(0, Math.max(0, count))
      .map((x) => x.q);
  }
  // A question to review: its last answer was wrong (older files without lastRight:
  // failed at least once). Mastered: right last time and right at least twice.
  function needsReview(q) {
    if (!q || !(q.asked > 0)) return false;
    return q.lastRight === false || (q.lastRight == null && (q.correct || 0) < q.asked);
  }
  function isMastered(q) { return !!q && q.asked > 0 && !needsReview(q) && (q.correct || 0) >= 2; }
  function pickReview(questions, count, opts) { return pickSaved((questions || []).filter(needsReview), count, opts); }
  // The progress shown on the Study home screen, from what is already stored.
  function stats(data) {
    const qs = (data && data.questions) || [];
    let answers = 0, correct = 0, toReview = 0, mastered = 0, fresh = 0;
    for (const q of qs) {
      const asked = Math.max(0, q.asked || 0);
      answers += asked; correct += Math.min(Math.max(0, q.correct || 0), asked);
      if (!asked) fresh++; else if (needsReview(q)) toReview++; else if (isMastered(q)) mastered++;
    }
    const sessions = ((data && data.sessions) || []).filter((s) => s && s.total > 0).slice(-12)
      .map((s) => ({ at: s.at || 0, correct: s.correct || 0, total: s.total, percent: Math.round(((s.correct || 0) / s.total) * 100) }));
    return { questions: qs.length, answers, correct, accuracy: answers ? Math.round((correct / answers) * 100) : null, toReview, mastered, learning: qs.length - toReview - mastered - fresh, fresh, sessions };
  }
  function result(correct, total) {
    const ratio = total ? correct / total : 0;
    return { correct, total, ratio, percent: Math.round(ratio * 100), passed: total > 0 && ratio >= PASS_MARK };
  }

  // ── Storage: one file per document ──
  function store(io) {
    const IO = io.IOUtils, PU = io.PathUtils;
    const dir = () => PU.join(io.profileDir || PU.profileDir, "nodus-zotero-quiz");
    const fileOf = (docKey) => {
      const m = /^(\d+):([A-Z0-9]{8})$/i.exec(String(docKey || ""));
      if (!m) throw new Error("Invalid document");
      return PU.join(dir(), m[1] + "-" + m[2].toUpperCase() + ".json");
    };
    async function load(docKey) {
      try {
        const d = JSON.parse(await IO.readUTF8(fileOf(docKey)));
        return { docKey, docTitle: String(d.docTitle || ""), questions: Array.isArray(d.questions) ? d.questions : [], usage: d.usage && typeof d.usage === "object" ? d.usage : {}, sessions: Array.isArray(d.sessions) ? d.sessions.slice(-100) : [] };
      } catch (e) { return { docKey, docTitle: "", questions: [], usage: {}, sessions: [] }; }
    }
    async function save(data) {
      await IO.makeDirectory(dir(), { createAncestors: true, ignoreExisting: true });
      const path = fileOf(data.docKey);
      await IO.writeUTF8(path, JSON.stringify({ docKey: data.docKey, docTitle: data.docTitle || "", questions: data.questions || [], usage: data.usage || {}, sessions: (data.sessions || []).slice(-100) }), { tmpPath: path + ".tmp" });
      return data;
    }
    async function addQuestions(docKey, docTitle, questions, partIndex) {
      const d = await load(docKey);
      d.docTitle = docTitle || d.docTitle;
      d.questions = d.questions.concat(questions);
      if (partIndex != null) d.usage[partIndex] = (d.usage[partIndex] || 0) + 1;
      return save(d);
    }
    async function recordAnswer(docKey, id, right) {
      const d = await load(docKey);
      const q = d.questions.find((x) => x.id === id); if (!q) return d;
      q.asked = (q.asked || 0) + 1; if (right) q.correct = (q.correct || 0) + 1; q.lastAt = Date.now(); q.lastRight = !!right;
      return save(d);
    }
    async function recordSession(docKey, correct, total) {
      const d = await load(docKey);
      d.sessions.push({ at: Date.now(), correct, total });
      return save(d);
    }
    async function removeQuestion(docKey, id) {
      const d = await load(docKey);
      const before = d.questions.length;
      d.questions = d.questions.filter((q) => q.id !== id);
      await save(d);
      return d.questions.length !== before;
    }
    return { dir, load, save, addQuestions, recordAnswer, recordSession, removeQuestion };
  }

  window.NodusQuiz = {
    BLOCK_SIZES, PASS_MARK, SOURCE_LIMIT, MAX_PREVIOUS, SCHEMA,
    questionMessages, parseJson, normalizeQuestions, pickPart, pickSaved, pickReview, needsReview, isMastered, stats, result, store,
  };
})();
