// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Translation Center: the pure part. Languages, page ranges, BabelDOC stages and phases,
// estimates, the queue's ordering rules, duplicate detection and the settings model.
// Nothing here touches Zotero, the file system or a process, so Node runs it in the tests
// (scripts/test-zotero-translation.mjs) exactly as Zotero does.

// Target and source languages. `code` is what BabelDOC receives: it selects the fonts
// (ko-KR, ja, zh-CN and zh-TW pick the Korean, Japanese and Chinese families; every other
// code uses the Latin family with its Noto fallbacks) and it names the language in the
// model's prompt. `rtl` marks scripts whose page reconstruction BabelDOC handles only
// partially, so the interface can say so.
export const LANGUAGES = [
  { code: "en", en: "English", es: "Inglés" },
  { code: "es", en: "Spanish", es: "Español" },
  { code: "fr", en: "French", es: "Francés" },
  { code: "de", en: "German", es: "Alemán" },
  { code: "it", en: "Italian", es: "Italiano" },
  { code: "pt", en: "Portuguese", es: "Portugués" },
  { code: "ca", en: "Catalan", es: "Catalán" },
  { code: "gl", en: "Galician", es: "Gallego" },
  { code: "eu", en: "Basque", es: "Euskera" },
  { code: "nl", en: "Dutch", es: "Neerlandés" },
  { code: "sv", en: "Swedish", es: "Sueco" },
  { code: "da", en: "Danish", es: "Danés" },
  { code: "no", en: "Norwegian", es: "Noruego" },
  { code: "fi", en: "Finnish", es: "Finés" },
  { code: "pl", en: "Polish", es: "Polaco" },
  { code: "cs", en: "Czech", es: "Checo" },
  { code: "ro", en: "Romanian", es: "Rumano" },
  { code: "hu", en: "Hungarian", es: "Húngaro" },
  { code: "el", en: "Greek", es: "Griego" },
  { code: "ru", en: "Russian", es: "Ruso" },
  { code: "uk", en: "Ukrainian", es: "Ucraniano" },
  { code: "tr", en: "Turkish", es: "Turco" },
  { code: "ar", en: "Arabic", es: "Árabe", rtl: true },
  { code: "he", en: "Hebrew", es: "Hebreo", rtl: true },
  { code: "fa", en: "Persian", es: "Persa", rtl: true },
  { code: "hi", en: "Hindi", es: "Hindi" },
  { code: "id", en: "Indonesian", es: "Indonesio" },
  { code: "vi", en: "Vietnamese", es: "Vietnamita" },
  { code: "th", en: "Thai", es: "Tailandés" },
  { code: "ja", en: "Japanese", es: "Japonés" },
  { code: "ko-KR", en: "Korean", es: "Coreano" },
  { code: "zh-CN", en: "Chinese (Simplified)", es: "Chino (simplificado)" },
  { code: "zh-TW", en: "Chinese (Traditional)", es: "Chino (tradicional)" },
  { code: "la", en: "Latin", es: "Latín" },
];
const LANGUAGE_CODES = new Set(LANGUAGES.map((l) => l.code));
export const isLanguage = (code) => LANGUAGE_CODES.has(code);
export function languageName(code, ui) {
  const entry = LANGUAGES.find((l) => l.code === code);
  if (!entry) return String(code || "");
  return ui === "es" ? entry.es : entry.en;
}
// Languages sorted by their name in the interface language.
export function sortedLanguages(ui) {
  const collator = new Intl.Collator(ui === "es" ? "es" : "en", { sensitivity: "base" });
  return [...LANGUAGES].sort((a, b) => collator.compare(languageName(a.code, ui), languageName(b.code, ui)));
}
// A Zotero "language" field ("en", "en-US", "English", "Español") → a language code.
export function normalizeLanguage(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const lower = raw.toLowerCase();
  if (/^zh[-_](tw|hk|hant)/.test(lower)) return "zh-TW";
  if (/^zh/.test(lower)) return "zh-CN";
  if (/^ko/.test(lower)) return "ko-KR";
  const base = lower.split(/[-_\s]/)[0];
  if (LANGUAGE_CODES.has(base)) return base;
  if (base === "nb" || base === "nn") return "no";
  const byName = LANGUAGES.find((l) => l.en.toLowerCase() === lower || l.es.toLowerCase() === lower);
  return byName ? byName.code : "";
}

// Language detection for "Auto-detect": the script first (it settles CJK, Cyrillic, Greek,
// Arabic, Hebrew, Devanagari, Thai), then function words for Latin-script languages. It
// needs a few hundred characters and reports its confidence, so the interface can ask the
// user to choose when it is not sure.
const STOPWORDS = {
  en: "the of and to in is that for it as was with be by on not this are from or which an have has were their been".split(" "),
  es: "el la de que y en los del se las por un para con una su al lo como más pero sus le ya o este sí porque esta entre cuando muy sin sobre también".split(" "),
  fr: "le la les de des et en un une du est que pour qui dans par sur au pas plus ce sont avec ne se il elle aux".split(" "),
  de: "der die und in den von zu das mit sich des auf für ist im dem nicht ein eine als auch es an werden aus er hat dass sie nach wird bei".split(" "),
  it: "il di che e la per un in è non una sono del della le gli con si da al dei nel alla anche più come ma".split(" "),
  pt: "de que e o da do em um para é com não uma os no se na por mais as dos como mas foi ao ele das tem à".split(" "),
  ca: "el la de i que a en els les per un una del amb és no com però al més dels són hi aquesta seu".split(" "),
  nl: "de het een van en in is dat op te zijn voor met die niet aan er ook als bij door maar om dan".split(" "),
  pl: "i w nie na się z że do to jest jak o po ale co tak za od jego przez dla".split(" "),
  sv: "och i att det som en på är av för med till den har de inte om ett var men".split(" "),
  tr: "ve bir bu da de için ile olarak çok daha gibi olan ama ne kadar sonra ben".split(" "),
  ro: "și de la în a cu care un o pe din este ca pentru mai nu se sunt".split(" "),
  la: "et in est non ad cum quod qui quae sed ut ex enim esse per sunt etiam".split(" "),
};
export function detectLanguage(sample) {
  const text = String(sample || "").slice(0, 20000);
  const letters = text.replace(/[^\p{L}]/gu, "");
  if (letters.length < 40) return { code: "", confidence: 0 };
  const share = (re) => (letters.match(re) || []).length / letters.length;
  const scripts = [
    ["ja", /[\p{Script=Hiragana}\p{Script=Katakana}]/gu, 0.08],
    ["ko-KR", /\p{Script=Hangul}/gu, 0.3],
    ["zh-CN", /\p{Script=Han}/gu, 0.3],
    ["ru", /\p{Script=Cyrillic}/gu, 0.4],
    ["el", /\p{Script=Greek}/gu, 0.4],
    ["ar", /\p{Script=Arabic}/gu, 0.4],
    ["he", /\p{Script=Hebrew}/gu, 0.4],
    ["hi", /\p{Script=Devanagari}/gu, 0.4],
    ["th", /\p{Script=Thai}/gu, 0.4],
  ];
  for (const [code, re, min] of scripts) {
    const s = share(re);
    if (s >= min) {
      if (code === "ru" && /[іїєґ]/i.test(text)) return { code: "uk", confidence: 0.8 };
      if (code === "ar" && /[پچژگ]/.test(text)) return { code: "fa", confidence: 0.8 };
      if (code === "zh-CN" && /[們這個學會說體與為]/.test(text) && !/[们这个学会说体与为]/.test(text)) return { code: "zh-TW", confidence: 0.8 };
      return { code, confidence: Math.min(1, 0.6 + s) };
    }
  }
  const words = text.toLowerCase().match(/\p{L}+/gu) || [];
  if (words.length < 15) return { code: "", confidence: 0 };
  const scores = {};
  for (const [code, list] of Object.entries(STOPWORDS)) {
    const set = new Set(list);
    let n = 0;
    for (const w of words) if (set.has(w)) n++;
    scores[code] = n / words.length;
  }
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [best, second] = ranked;
  if (!best || best[1] < 0.05) return { code: "", confidence: 0 };
  const margin = best[1] - (second ? second[1] : 0);
  return { code: best[0], confidence: Math.max(0, Math.min(1, margin * 8 + best[1])) };
}

// ── page ranges ─────────────────────────────────────────────────────────────
// "1-3, 5, 8-" (1-based, "8-" = to the end) → BabelDOC's --pages syntax, the sorted page
// list and its count. Pages outside the document are an error, not silently dropped.
export function parsePageRange(input, totalPages) {
  const total = Number(totalPages) > 0 ? Math.floor(Number(totalPages)) : 0;
  const text = String(input || "").replace(/[–—]/g, "-").replace(/\s+/g, "");
  if (!text) return { ok: false, error: "empty" };
  const set = new Set();
  for (const part of text.split(/[,;]/)) {
    if (!part) continue;
    const m = /^(\d*)-(\d*)$/.exec(part) || /^(\d+)$/.exec(part);
    if (!m) return { ok: false, error: "syntax" };
    let from, to;
    if (m.length === 2) { from = to = Number(m[1]); }
    else {
      from = m[1] ? Number(m[1]) : 1;
      if (m[2]) to = Number(m[2]);
      else if (total) to = total;
      else return { ok: false, error: "open-end" };
    }
    if (!(from >= 1) || !(to >= from)) return { ok: false, error: "order" };
    if (total && to > total) return { ok: false, error: "out-of-range", max: total };
    if (to - from > 100000) return { ok: false, error: "syntax" };
    for (let p = from; p <= to; p++) set.add(p);
  }
  const pages = [...set].sort((a, b) => a - b);
  if (!pages.length) return { ok: false, error: "empty" };
  return { ok: true, pages, count: pages.length, spec: compressPages(pages) };
}
export function compressPages(pages) {
  const out = [];
  let start = null, prev = null;
  for (const p of pages) {
    if (start === null) { start = prev = p; continue; }
    if (p === prev + 1) { prev = p; continue; }
    out.push(start === prev ? String(start) : start + "-" + prev);
    start = prev = p;
  }
  if (start !== null) out.push(start === prev ? String(start) : start + "-" + prev);
  return out.join(",");
}
// A Smart Outline or PDF-outline section (0-based start/end pages) → a BabelDOC range.
export function sectionPages(startPage, endPage) {
  const a = Math.max(0, Math.floor(Number(startPage) || 0));
  const b = Math.max(a, Math.floor(Number(endPage) || a));
  return a === b ? String(a + 1) : (a + 1) + "-" + (b + 1);
}

// ── formats, stages and phases ──────────────────────────────────────────────
export const FORMATS = ["mono", "bilingual", "interleaved"];
export const PHASES = ["waiting", "preparing", "analysis", "translation", "reconstruction", "saving"];
// BabelDOC 0.8 pipeline stages (format/pdf/high_level.py, TRANSLATE_STAGES).
const STAGE_PHASE = {
  "Parse PDF and Create Intermediate Representation": "analysis",
  DetectScannedFile: "analysis",
  "Parse Page Layout": "analysis",
  "Parse Table": "analysis",
  "Parse Paragraphs": "analysis",
  "Parse Formulas and Styles": "analysis",
  "Load layout model": "analysis",
  "Automatic Term Extraction": "translation",
  "Translate Paragraphs": "translation",
  Typesetting: "reconstruction",
  "Add Fonts": "reconstruction",
  "Generate drawing instructions": "reconstruction",
  "Subset font": "reconstruction",
  "Save PDF": "reconstruction",
};
export function stagePhase(stage) {
  if (STAGE_PHASE[stage]) return STAGE_PHASE[stage];
  const s = String(stage || "").toLowerCase();
  if (/translat|term/.test(s)) return "translation";
  if (/font|typeset|draw|save|render|assembl/.test(s)) return "reconstruction";
  return "analysis";
}
// Stages whose counter is meaningful to a person: pages while parsing and drawing,
// paragraph batches while translating.
export function stageUnit(stage) {
  if (stage === "Translate Paragraphs" || stage === "Automatic Term Extraction") return "blocks";
  if (stage === "Add Fonts" || stage === "Subset font" || stage === "Save PDF") return "";
  return "pages";
}
// A driver progress line → the job's progress record. Overall progress never goes back
// (BabelDOC restarts its per-part counters on split documents).
export function applyProgress(previous, event) {
  const prev = previous || {};
  const overall = Number(event.overall);
  const next = {
    overall: Number.isFinite(overall) ? Math.max(Number(prev.overall) || 0, Math.min(100, overall)) : Number(prev.overall) || 0,
    stage: event.stage || prev.stage || "",
    phase: event.stage ? stagePhase(event.stage) : prev.phase || "preparing",
    current: Number.isFinite(Number(event.current)) ? Number(event.current) : prev.current || 0,
    total: Number.isFinite(Number(event.total)) ? Number(event.total) : prev.total || 0,
    unit: event.stage ? stageUnit(event.stage) : prev.unit || "",
    part: Number(event.part) || prev.part || 0,
    parts: Number(event.parts) || prev.parts || 0,
    elapsed: Number(event.elapsed) || prev.elapsed || 0,
  };
  return next;
}
// Seconds left, from the elapsed time and the overall progress (null until it means something).
export function remainingSeconds(progress) {
  const p = Number(progress && progress.overall);
  const elapsed = Number(progress && progress.elapsed);
  if (!(p >= 3) || !(elapsed >= 5) || p >= 100) return null;
  return Math.round(elapsed * (100 - p) / p);
}

// ── providers ───────────────────────────────────────────────────────────────
// BabelDOC speaks the OpenAI chat API. Every provider of the plugin offers it; Anthropic
// through its OpenAI SDK compatibility endpoint. Subscription runtimes cannot be used.
export function endpointFor(provider, chatBase) {
  if (provider === "anthropic") return "https://api.anthropic.com/v1/";
  if (provider === "codex" || provider === "github-copilot") return "";
  return typeof chatBase === "function" ? chatBase() : String(chatBase || "");
}
export const LOCAL_PROVIDERS = new Set(["ollama", "lmstudio"]);
export const isLocalProvider = (provider) => LOCAL_PROVIDERS.has(provider);
// The request options that keep a model from spending tokens on hidden reasoning. Only
// switches a provider documents are sent: an unknown option can make a request fail.
export function noReasoningBody(provider, model) {
  const m = String(model || "").toLowerCase();
  if (provider === "openrouter") return { reasoning: { enabled: false } };
  if (provider === "deepseek") return { thinking: { type: "disabled" } };
  if (provider === "openai" && /^(o\d|gpt-5)/.test(m)) return { reasoning_effort: "low" };
  if (provider === "gemini") {
    if (/2\.5-flash/.test(m)) return { reasoning_effort: "none" };
    if (/(gemini-2\.5-pro|gemini-3)/.test(m)) return { reasoning_effort: "low" };
  }
  if (provider === "groq" && /gpt-oss/.test(m)) return { reasoning_effort: "low" };
  if (provider === "cerebras" && /gpt-oss/.test(m)) return { reasoning_effort: "low" };
  return {};
}
// OpenRouter asks callers to identify the app; harmless elsewhere, so only sent there.
export function providerHeaders(provider) {
  return provider === "openrouter" ? { "HTTP-Referer": "https://nodus.app", "X-Title": "Nodus for Zotero" } : {};
}
// The instruction BabelDOC adds to its own prompt when academic terminology must stay
// consistent (its automatic glossary does the cross-document part).
export function academicPrompt(enabled, targetName) {
  if (!enabled) return "";
  return "You translate academic and scientific documents into " + targetName + ". Keep the academic register. " +
    "Translate each technical term the same way throughout the document; keep established terms, proper names, " +
    "citations, references, formulas, variables, units and abbreviations exactly as the field writes them.";
}

// ── estimates ───────────────────────────────────────────────────────────────
// Tokens before a job runs, modelled on BabelDOC 0.8.1's real usage (OpenRouter, each
// request counted once, no cache; six runs on two papers, whole and in page ranges).
// BabelDOC batches the paragraphs of each page: a translation request carries about
// 600 characters or 3 paragraphs, a term-extraction request about 1 300 characters or 8
// paragraphs, whichever runs out first. Every request repeats BabelDOC's instructions
// (~400 tokens). Leave-one-out error on those runs: requests ±6 %, prompt ±7.5 %, answer
// ±5 %. Reasoning depends on the model and is learned from the jobs that used it.
const ESTIMATE = {
  translation: { charsPerRequest: 600, blocksPerRequest: 3, inPerChar: 0.4883, inPerRequest: 397.2, outPerChar: 0.3581 },
  terminology: { charsPerRequest: 1300, blocksPerRequest: 8, inPerChar: 0.5094, inPerRequest: 421.5, outPerChar: 0.2269 },
};
// Characters per token: dense scripts (Chinese, Japanese, Korean) need ~3× the tokens.
const CHARS_PER_TOKEN = { cjk: 1.3, default: 4.1 };
const AVERAGE_BLOCK_CHARS = 180;
const isCjk = (code) => /^(ja|ko|zh)/.test(String(code || ""));
const asPages = (value) => (Array.isArray(value) ? value.map((n) => Math.max(0, Number(n) || 0)) : null);

export const EPUB_BATCH_CHARS = 3200;
export const EPUB_BATCH_FRAGMENTS = 40;

export function estimateEpubTokens({ chars, blocks, langIn, langOut, terminology }) {
  const chapters = asPages(chars) || [];
  const textBlocks = asPages(blocks) || [];
  const characters = chapters.reduce((sum, size) => sum + size, 0);
  const fragments = textBlocks.reduce((sum, size) => sum + size, 0);
  const requests = chapters.reduce((sum, size, i) => sum + Math.max(
    Math.ceil(size / EPUB_BATCH_CHARS), Math.ceil((textBlocks[i] || 0) / EPUB_BATCH_FRAGMENTS),
  ), 0);
  const textTokens = Math.ceil(characters / (isCjk(langIn) ? CHARS_PER_TOKEN.cjk : CHARS_PER_TOKEN.default));
  const answer = isCjk(langOut) && !isCjk(langIn) ? 1.3 : !isCjk(langOut) && isCjk(langIn) ? 0.7 : 1;
  return {
    input: textTokens + fragments * 4 + requests * (terminology ? 150 : 100),
    output: Math.ceil(textTokens * answer) + fragments * 4,
    requests, textTokens, reasoning: 0, cachedInput: 0, learned: 0, reasoningKnown: false,
  };
}

// chars / blocks: per page (preferred: BabelDOC works page by page) or totals.
export function estimateTokens({ chars, blocks, pages, langIn, langOut, terminology }) {
  let perPage = asPages(chars);
  if (!perPage) {
    const total = Math.max(0, Number(chars) || 0);
    const n = Math.max(1, Number(pages) || 1);
    perPage = Array.from({ length: n }, () => total / n);
  }
  const c = perPage.reduce((a, b) => a + b, 0);
  if (!c) return { input: 0, output: 0, requests: 0, textTokens: 0 };
  let blockPages = asPages(blocks);
  if (!blockPages || blockPages.length !== perPage.length) {
    const totalBlocks = Number(blocks);
    blockPages = Number.isFinite(totalBlocks) && totalBlocks > 0 && !Array.isArray(blocks)
      ? perPage.map((x) => (totalBlocks * x) / c)
      : perPage.map((x) => x / AVERAGE_BLOCK_CHARS);
  }
  // The figures are for a Latin source; a dense script packs more tokens per character,
  // in the prompt and (translated out of it) in the answer.
  const density = isCjk(langIn) ? CHARS_PER_TOKEN.default / CHARS_PER_TOKEN.cjk : 1;
  const answer = isCjk(langOut) && !isCjk(langIn) ? 1.3 : !isCjk(langOut) && isCjk(langIn) ? 0.7 : 1;
  let input = 0, output = 0, requests = 0;
  for (const phase of terminology ? ["translation", "terminology"] : ["translation"]) {
    const k = ESTIMATE[phase];
    let r = 0;
    perPage.forEach((x, i) => {
      if (x > 0) r += Math.max(Math.ceil((x * density) / k.charsPerRequest), Math.ceil((blockPages[i] || 0) / k.blocksPerRequest), 1);
    });
    requests += r;
    input += k.inPerChar * c * density + k.inPerRequest * r;
    output += k.outPerChar * c * density * (phase === "translation" ? answer : 1);
  }
  return { input: Math.round(input), output: Math.round(output), requests, textTokens: Math.ceil(c / (CHARS_PER_TOKEN.default / density)) };
}
// Learned from finished jobs, per model (and across models for the parts that belong to
// BabelDOC, not to the model): how the real prompt, answer and request count compare with
// estimateTokens, the reasoning tokens per request, the share of the prompt the provider
// served from its cache, and how the provider's bill compares with tokens × price.
// Bumped whenever estimateTokens changes: what was learned against another formula is void.
export const ESTIMATE_VERSION = 2;
const LEARN_KEYS = ["input", "output", "requests", "reasoningPerRequest", "cachedShare", "billRatio"];
const RATIO_BOUNDS = [0.25, 4];
export function learnCalibration(previous, base, usage, computedCost) {
  const responses = Number(usage && usage.responses) || 0;
  const requests = Number(usage && usage.requests) || 0;
  // Too small to say anything, or mostly answered from the cache (no tokens spent).
  if (!base || !usage || responses < 5 || (Number(usage.cacheHits) || 0) > 0.05 * Math.max(1, requests)) return previous || null;
  const clamp = (v) => Math.min(RATIO_BOUNDS[1], Math.max(RATIO_BOUNDS[0], v));
  const prompt = Number(usage.prompt) || 0;
  const reasoning = Math.max(0, Number(usage.reasoning) || 0);
  const visible = Math.max(0, (Number(usage.completion) || 0) - reasoning);
  const billed = billedCost(usage);
  const sample = {
    input: base.input ? clamp(prompt / base.input) : null,
    output: base.output ? clamp(visible / base.output) : null,
    requests: base.requests ? clamp(responses / base.requests) : null,
    reasoningPerRequest: reasoning / responses,
    cachedShare: prompt ? Math.min(1, Math.max(0, (Number(usage.cachedPrompt) || 0) / prompt)) : 0,
    billRatio: billed != null && computedCost > 0 ? clamp(billed / computedCost) : null,
  };
  const prev = previous && typeof previous === "object" && previous.v === ESTIMATE_VERSION ? previous : {};
  const n = Math.min(Number(prev.n) || 0, 99);
  // A job weighs by its requests (a long paper says more than three pages); what was
  // learned before fades to 70 % at each job, as documents differ and prices change.
  const oldWeight = n > 0 ? Math.min(2000, Number(prev.w) || 0) * 0.7 : 0;
  const weight = Math.min(2000, responses);
  const next = { v: ESTIMATE_VERSION, n: n + 1, w: oldWeight + weight, at: Date.now() };
  for (const key of LEARN_KEYS) {
    const old = Number(prev[key]);
    const now = sample[key];
    next[key] = now == null ? (Number.isFinite(old) ? old : null)
      : Number.isFinite(old) && oldWeight > 0 ? (old * oldWeight + now * weight) / (oldWeight + weight) : now;
  }
  return next;
}
// The estimate after calibration: the model's own figures when it has run here, else
// what all models taught (the BabelDOC part only). Reasoning is known only per model.
export function calibrate(base, calibration) {
  const current = (entry) => (entry && entry.v === ESTIMATE_VERSION ? entry : null);
  const model = current(calibration && calibration.model);
  const global = current(calibration && calibration.global);
  const pick = (key) => {
    const own = model && Number(model[key]);
    if (Number.isFinite(own) && own > 0) return own;
    const all = global && Number(global[key]);
    return key !== "output" && Number.isFinite(all) && all > 0 ? all : 1;
  };
  const requests = Math.max(1, Math.round(base.requests * pick("requests")));
  const reasoningPerRequest = model && Number.isFinite(Number(model.reasoningPerRequest)) ? Number(model.reasoningPerRequest) : 0;
  const reasoning = Math.round(requests * reasoningPerRequest);
  const input = Math.round(base.input * pick("input"));
  const cachedShare = model && Number.isFinite(Number(model.cachedShare)) ? Number(model.cachedShare) : 0;
  return {
    input, output: Math.round(base.output * pick("output")) + reasoning, requests, reasoning,
    cachedInput: Math.round(input * cachedShare),
    billRatio: model && Number(model.billRatio) > 0 ? Number(model.billRatio) : 1,
    learned: model ? Number(model.n) || 0 : 0,
    reasoningKnown: !!model,
  };
}
// pricing: the plugin's normalized model price ({inputPerMillion, outputPerMillion, free})
// or { local: true }; null when the provider publishes none.
export function estimateCost(tokens, pricing) {
  if (!tokens) return null;
  if (pricing && pricing.local) return { usd: 0, local: true };
  if (!pricing) return null;
  if (pricing.free) return { usd: 0, free: true };
  const inp = Number(pricing.inputPerMillion), out = Number(pricing.outputPerMillion);
  if (!Number.isFinite(inp) && !Number.isFinite(out)) return null;
  const perRequest = Number(pricing.requestUsd);
  const cachedRate = Number(pricing.cachedInputPerMillion);
  const cached = Number.isFinite(cachedRate) ? Math.min(Number(tokens.cachedInput) || 0, tokens.input) : 0;
  const listed = ((tokens.input - cached) * (Number.isFinite(inp) ? inp : 0) + cached * (Number.isFinite(cachedRate) ? cachedRate : 0) +
    tokens.output * (Number.isFinite(out) ? out : 0)) / 1e6 +
    (Number.isFinite(perRequest) && perRequest > 0 ? perRequest * (Number(tokens.requests) || 0) : 0);
  const usd = listed * (Number(tokens.billRatio) > 0 ? Number(tokens.billRatio) : 1);
  return { usd, max: pricing.maxMultiplier ? usd * pricing.maxMultiplier : null };
}
// The real cost of a job. When the provider bills every response itself (OpenRouter's
// usage.cost), that amount is the cost; otherwise the tokens it reported × its prices.
export function billedCost(usage) {
  const calls = Number(usage && usage.billedCalls) || 0;
  const responses = Number(usage && usage.responses) || 0;
  return calls > 0 && calls >= responses && Number.isFinite(Number(usage.billed)) ? Number(usage.billed) : null;
}
export function usageCost(usage, pricing) {
  const billed = billedCost(usage);
  if (billed != null) return billed;
  if (!usage || !pricing || pricing.local || pricing.free) return pricing && (pricing.local || pricing.free) ? 0 : null;
  const inp = Number(pricing.inputPerMillion) || 0, out = Number(pricing.outputPerMillion) || 0;
  const cachedRate = Number.isFinite(Number(pricing.cachedInputPerMillion)) ? Number(pricing.cachedInputPerMillion) : inp;
  const cached = Math.min(Number(usage.cachedPrompt) || 0, Number(usage.prompt) || 0);
  const perRequest = Number(pricing.requestUsd);
  const calls = Number(usage.responses) || Math.max(0, (Number(usage.requests) || 0) - (Number(usage.cacheHits) || 0));
  return (((Number(usage.prompt) || 0) - cached) * inp + cached * cachedRate + (Number(usage.completion) || 0) * out) / 1e6 +
    (Number.isFinite(perRequest) && perRequest > 0 ? perRequest * calls : 0);
}
// Characters of the pages a job covers (per-page counts from the driver's --info).
// Text blocks of the pages a job covers (null when the driver did not count them).
export function blocksForPages(blocksPerPage, pages) {
  if (!Array.isArray(blocksPerPage)) return null;
  return charsForPages(blocksPerPage, pages);
}
// The per-page values of the pages a job covers (all pages when none are chosen).
export function pageValues(perPage, pages) {
  if (!Array.isArray(perPage)) return null;
  if (!pages || !pages.length) return perPage.map((n) => Number(n) || 0);
  return pages.map((p) => Number(perPage[p - 1]) || 0);
}
export function charsForPages(charsPerPage, pages) {
  const list = Array.isArray(charsPerPage) ? charsPerPage : [];
  if (!pages || !pages.length) return list.reduce((s, n) => s + (Number(n) || 0), 0);
  return pages.reduce((s, p) => s + (Number(list[p - 1]) || 0), 0);
}

// ── settings ────────────────────────────────────────────────────────────────
export const PROFILES = {
  low: { qps: 2, workers: 2, threads: 2, nice: 15 },
  balanced: { qps: 4, workers: 4, threads: 4, nice: 10 },
  high: { qps: 8, workers: 8, threads: 0, nice: 0 },
};
export const OCR_MODES = ["auto", "on", "off"];
export function normalizeSettings(raw, ui) {
  const v = raw && typeof raw === "object" ? raw : {};
  const concurrency = Math.round(Number(v.concurrency));
  const ref = (r) => r && typeof r.provider === "string" && typeof r.model === "string" ? { provider: r.provider, model: r.model } : null;
  return {
    concurrency: concurrency >= 1 && concurrency <= 5 ? concurrency : 1,
    profile: Object.prototype.hasOwnProperty.call(PROFILES, v.profile) ? v.profile : "balanced",
    sourceLang: v.sourceLang === "auto" || isLanguage(v.sourceLang) ? v.sourceLang : "auto",
    targetLang: isLanguage(v.targetLang) ? v.targetLang : (ui === "es" ? "es" : "en"),
    model: ref(v.model),
    format: FORMATS.includes(v.format) ? v.format : "mono",
    terminology: v.terminology !== false,
    notifications: v.notifications !== false,
    autoAttach: v.autoAttach === true,
    reuse: v.reuse !== false,
    ocrMode: OCR_MODES.includes(v.ocrMode) ? v.ocrMode : "auto",
  };
}

// ── queue ───────────────────────────────────────────────────────────────────
export const ACTIVE = new Set(["queued", "running"]);
export const FINISHED = new Set(["done", "failed", "cancelled"]);
export const activeCount = (jobs) => (jobs || []).filter((j) => ACTIVE.has(j.status)).length;
// Jobs to start now: queued jobs in queue order, up to the free slots.
export function runnable(jobs, limit) {
  const list = jobs || [];
  const running = list.filter((j) => j.status === "running").length;
  const free = Math.max(0, Math.min(5, Number(limit) || 1) - running);
  return list.filter((j) => j.status === "queued").slice(0, free);
}
// Move a pending job among the pending jobs only; running and finished jobs keep their place.
export function moveJob(jobs, id, where) {
  const list = [...(jobs || [])];
  const from = list.findIndex((j) => j.id === id);
  if (from < 0 || list[from].status !== "queued") return list;
  const pending = list.map((j, i) => (j.status === "queued" ? i : -1)).filter((i) => i >= 0);
  const pos = pending.indexOf(from);
  let target;
  if (where === "top") target = pending[0];
  else if (where === "bottom") target = pending[pending.length - 1];
  else if (where === "up") target = pending[Math.max(0, pos - 1)];
  else if (where === "down") target = pending[Math.min(pending.length - 1, pos + 1)];
  else return list;
  if (target === undefined || target === from) return list;
  const [job] = list.splice(from, 1);
  list.splice(target, 0, job);
  return list;
}
// After a restart: a job that was running is queued again at the front (BabelDOC's cache
// keeps every paragraph already translated, so it resumes without paying for them again).
export function recoverJobs(jobs) {
  const list = Array.isArray(jobs) ? jobs.filter((j) => j && j.id && j.status) : [];
  const interrupted = list.filter((j) => j.status === "running").map((j) => ({ ...j, status: "queued", recovered: true, progress: { ...(j.progress || {}), phase: "waiting" } }));
  const rest = list.filter((j) => j.status !== "running");
  return [...interrupted, ...rest];
}

// ── documents ───────────────────────────────────────────────────────────────
// Same source attachment and target language: an existing translation. A different format
// of the same translation can be rebuilt from BabelDOC's cache without new tokens.
export function findExisting(documents, { libraryID, attachmentKey, langOut, format, pages }) {
  const same = (documents || []).filter((d) => d.libraryID === libraryID && d.attachmentKey === attachmentKey && d.langOut === langOut && (d.pages || "") === (pages || ""));
  return { sameFormat: same.filter((d) => d.format === format), otherFormat: same.filter((d) => d.format !== format) };
}
export function findPendingDuplicate(jobs, { libraryID, attachmentKey, langOut, format, pages }) {
  return (jobs || []).find((j) => ACTIVE.has(j.status) && j.libraryID === libraryID && j.attachmentKey === attachmentKey && j.langOut === langOut && j.format === format && (j.pages || "") === (pages || "")) || null;
}
// A file name that every file system accepts.
export function safeFileName(title, langOut, format, sourceType) {
  const base = String(title || "document").normalize("NFC").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 120) || "document";
  const suffix = format === "mono" ? "" : format === "bilingual" ? " bilingual" : " interleaved";
  const name = base + " (" + langOut + suffix + ")." + (sourceType === "epub" ? "epub" : "pdf");
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|\s|$)/i.test(name) ? "_" + name : name;
}
export function filterDocuments(documents, { query, lang, format, link } = {}) {
  const q = String(query || "").trim().toLowerCase();
  return (documents || []).filter((d) => {
    if (lang && d.langOut !== lang) return false;
    if (format && d.format !== format) return false;
    if (link === "attached" && !d.attachmentItemKey) return false;
    if (link === "detached" && d.attachmentItemKey) return false;
    if (!q) return true;
    return [d.title, d.originalTitle, d.model, d.langOut, d.langIn].some((v) => String(v || "").toLowerCase().includes(q));
  }).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
}

// ── formatting ──────────────────────────────────────────────────────────────
export function formatBytes(bytes, ui) {
  const n = Math.max(0, Number(bytes) || 0);
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0, v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  const digits = i === 0 ? 0 : v < 10 ? 1 : 0;
  return v.toLocaleString(ui === "es" ? "es-ES" : "en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits }) + " " + units[i];
}
export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return s + " s";
  const m = Math.floor(s / 60);
  if (m < 60) return m + " min" + (s % 60 && m < 10 ? " " + (s % 60) + " s" : "");
  return Math.floor(m / 60) + " h " + (m % 60) + " min";
}
export function formatUsd(usd, ui) {
  if (usd == null || !Number.isFinite(Number(usd))) return "";
  const n = Number(usd);
  const digits = n === 0 ? 2 : n < 0.01 ? 4 : n < 1 ? 3 : 2;
  return "$" + n.toLocaleString(ui === "es" ? "es-ES" : "en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
