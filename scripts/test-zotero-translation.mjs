// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only

// Nodus for Zotero — Translation Center. The pure core and the strings run here for real;
// the Zotero wiring (service, window, buttons, build) is checked in the source.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');
const core = await import(pathToFileURL(path.join(repoRoot, 'zotero-plugin/content/translation-core.sys.mjs')).href);
const strings = await import(pathToFileURL(path.join(repoRoot, 'zotero-plugin/content/translation-strings.sys.mjs')).href);

test('page ranges: BabelDOC syntax, sorted pages, clear errors', () => {
  assert.deepEqual(core.parsePageRange('1-3, 5, 8-', 10), { ok: true, pages: [1, 2, 3, 5, 8, 9, 10], count: 7, spec: '1-3,5,8-10' });
  assert.deepEqual(core.parsePageRange('5,1–2', 9).pages, [1, 2, 5], 'en dash and any order');
  assert.equal(core.parsePageRange('', 9).error, 'empty');
  assert.equal(core.parsePageRange('a-b', 9).error, 'syntax');
  assert.equal(core.parsePageRange('7-3', 9).error, 'order');
  assert.deepEqual(core.parsePageRange('2-12', 9), { ok: false, error: 'out-of-range', max: 9 });
  assert.equal(core.parsePageRange('4-', 0).error, 'open-end', 'without a page count an open range has no end');
  assert.equal(core.sectionPages(0, 0), '1');
  assert.equal(core.sectionPages(3, 7), '4-8', 'outline pages are 0-based, BabelDOC pages 1-based');
});

test('language detection: scripts and stop words, nothing on too little text', () => {
  const en = 'The results of this study show that the population of the region grew in the period and that the state was not able to control the movement of people.';
  const es = 'Los resultados de este estudio muestran que la población de la región creció en el periodo y que el Estado no pudo controlar el movimiento de las personas.';
  assert.equal(core.detectLanguage(en).code, 'en');
  assert.equal(core.detectLanguage(es).code, 'es');
  assert.equal(core.detectLanguage('Привет мир, это пример текста на русском языке для проверки определения').code, 'ru');
  assert.equal(core.detectLanguage('これは日本語の文章です。ひらがなとカタカナと漢字が含まれています。もう少し長くします。').code, 'ja');
  assert.equal(core.detectLanguage('short').code, '');
  assert.equal(core.normalizeLanguage('English'), 'en');
  assert.equal(core.normalizeLanguage('es-ES'), 'es');
  for (const l of core.LANGUAGES) assert.ok(l.en && l.es, l.code + ' has both names');
  // BabelDOC picks its CJK fonts from these exact codes (lang_out substrings KR, JP/JA, CN, TW).
  for (const code of ['ko-KR', 'ja', 'zh-CN', 'zh-TW']) assert.ok(core.isLanguage(code), code);
});

test('progress: phases from BabelDOC stages, overall never goes back, ETA only when meaningful', () => {
  let p = core.applyProgress(null, { stage: 'Parse Page Layout', current: 2, total: 10, overall: 12, elapsed: 8 });
  assert.equal(p.phase, 'analysis');
  assert.equal(p.unit, 'pages');
  p = core.applyProgress(p, { stage: 'Translate Paragraphs', current: 3, total: 40, overall: 40, elapsed: 30 });
  assert.equal(p.phase, 'translation');
  assert.equal(p.unit, 'blocks');
  p = core.applyProgress(p, { stage: 'Parse Page Layout', current: 1, total: 10, overall: 20, part: 2, parts: 2, elapsed: 35 });
  assert.equal(p.overall, 40, 'a split document restarts its counters, the overall bar does not');
  p = core.applyProgress(p, { stage: 'Save PDF', overall: 99, elapsed: 60 });
  assert.equal(p.phase, 'reconstruction');
  assert.equal(core.remainingSeconds({ overall: 50, elapsed: 60 }), 60);
  assert.equal(core.remainingSeconds({ overall: 1, elapsed: 60 }), null);
  assert.equal(core.remainingSeconds({ overall: 100, elapsed: 60 }), null);
  for (const phase of core.PHASES) assert.ok(core.PHASES.includes(phase));
});

test('providers: the OpenAI-compatible endpoint, no hidden reasoning, OpenRouter identification', () => {
  assert.equal(core.endpointFor('anthropic', () => 'x'), 'https://api.anthropic.com/v1/');
  assert.equal(core.endpointFor('codex', () => 'x'), '', 'subscription runtimes cannot be used');
  assert.equal(core.endpointFor('openrouter', () => 'https://openrouter.ai/api/v1'), 'https://openrouter.ai/api/v1');
  assert.deepEqual(core.noReasoningBody('openrouter', 'meta/muse-spark-1.3'), { reasoning: { enabled: false } });
  assert.deepEqual(core.noReasoningBody('deepseek', 'deepseek-chat'), { thinking: { type: 'disabled' } });
  assert.deepEqual(core.noReasoningBody('openai', 'gpt-4o-mini'), {}, 'a model without reasoning gets no unknown option');
  assert.deepEqual(core.noReasoningBody('ollama', 'qwen3'), {});
  assert.equal(core.providerHeaders('openrouter')['X-Title'], 'Nodus for Zotero');
  assert.deepEqual(core.providerHeaders('openai'), {});
  assert.ok(core.isLocalProvider('ollama') && core.isLocalProvider('lmstudio') && !core.isLocalProvider('openai'));
  assert.equal(core.academicPrompt(false, 'Spanish'), '');
  assert.match(core.academicPrompt(true, 'Spanish'), /Spanish/);
});

test('estimates: BabelDOC usage measured on real papers, reproduced within a few percent', () => {
  // Real runs (OpenRouter, es → en, no cache, each request counted once): characters and
  // text blocks per page of two papers, whole and in page ranges.
  const A = { chars: [1937, 3689, 1820, 4296, 2000, 3969, 4260, 4088, 1730, 4173, 3074, 2247, 2514, 1895, 2303, 2415, 2098, 2660, 3564, 2725], blocks: [12, 9, 8, 8, 6, 11, 5, 7, 29, 6, 4, 27, 19, 28, 24, 19, 7, 18, 14, 17] };
  const B = { chars: [533, 171, 600, 906, 192, 470, 479, 481, 508, 129, 237, 656, 619, 212, 859, 458, 244, 337, 261, 263, 287, 459, 334, 534], blocks: [7, 2, 3, 4, 2, 3, 5, 4, 4, 2, 3, 4, 4, 4, 4, 3, 3, 3, 2, 3, 3, 3, 3, 7] };
  const part = (doc, from, to) => ({ chars: doc.chars.slice(from - 1, to), blocks: doc.blocks.slice(from - 1, to) });
  const runs = [
    { ...A, terminology: true, requests: 192, prompt: 136258, visible: 33557 },
    { ...A, terminology: false, requests: 134, prompt: 81782, visible: 20605 },
    { ...B, terminology: true, requests: 61, prompt: 34091, visible: 5867 },
    { ...B, terminology: false, requests: 37, prompt: 18704, visible: 3507 },
    { ...part(B, 1, 12), terminology: true, requests: 31, prompt: 17553, visible: 3104 },
    { ...part(A, 5, 14), terminology: true, requests: 113, prompt: 78296, visible: 17677 },
  ];
  const near = (a, b, tol) => Math.abs(a - b) / b <= tol;
  for (const run of runs) {
    const tk = core.estimateTokens({ ...run, langIn: 'es', langOut: 'en' });
    assert.ok(near(tk.requests, run.requests, 0.07), `requests ${tk.requests} vs ${run.requests}`);
    assert.ok(near(tk.input, run.prompt, 0.08), `prompt ${tk.input} vs ${run.prompt}`);
    assert.ok(near(tk.output, run.visible, 0.06), `answer ${tk.output} vs ${run.visible}`);
  }
  // Totals alone (no per-page counts) still give a usable figure.
  assert.ok(near(core.estimateTokens({ chars: 57457, blocks: 278, pages: 20, terminology: true, langIn: 'es', langOut: 'en' }).input, 136258, 0.2));
  assert.deepEqual(core.pageValues([5, 6, 7], [3, 1]), [7, 5]);
  assert.deepEqual(core.pageValues([5, 6, 7], null), [5, 6, 7]);
  assert.deepEqual(core.estimateTokens({ chars: 0, langIn: 'en', langOut: 'es' }), { input: 0, output: 0, requests: 0, textTokens: 0 });
  // Without a block count (Zotero's index), blocks come from the characters.
  assert.ok(core.estimateTokens({ chars: 9000, pages: 4, langIn: 'en', langOut: 'es', terminology: false }).requests > 0);
  assert.ok(core.estimateTokens({ chars: 9000, blocks: 40, pages: 4, langIn: 'zh', langOut: 'en' }).input > core.estimateTokens({ chars: 9000, blocks: 40, pages: 4, langIn: 'en', langOut: 'es' }).input, 'dense scripts need more tokens');
  assert.equal(core.blocksForPages([3, 4, 5], [1, 3]), 8);
  assert.equal(core.blocksForPages(null, [1]), null);
  // Prices: every published part counts — input, cached input, output, per request.
  const cost = core.estimateCost({ input: 1e6, output: 1e6 }, { inputPerMillion: 1.25, outputPerMillion: 4.25 });
  assert.equal(cost.usd, 5.5);
  assert.equal(core.estimateCost({ input: 1e6, output: 0, requests: 100 }, { inputPerMillion: 1, outputPerMillion: 1, requestUsd: 0.001 }).usd, 1.1);
  assert.equal(core.estimateCost({ input: 1e6, cachedInput: 5e5, output: 0 }, { inputPerMillion: 1, cachedInputPerMillion: 0.1, outputPerMillion: 1 }).usd, 0.55);
  assert.equal(core.estimateCost({ input: 1e6, output: 0, billRatio: 0.8 }, { inputPerMillion: 1, outputPerMillion: 1 }).usd, 0.8, 'what the provider really bills');
  assert.deepEqual(core.estimateCost({ input: 1, output: 1 }, { local: true }), { usd: 0, local: true });
  assert.equal(core.estimateCost({ input: 1, output: 1 }, null), null, 'no published price, no invented figure');
  // The real cost: the provider's own bill when it reports one for every response.
  assert.equal(core.usageCost({ prompt: 1e6, cachedPrompt: 5e5, completion: 0 }, { inputPerMillion: 1, cachedInputPerMillion: 0.1 }), 0.55);
  assert.equal(core.usageCost({ prompt: 1e6, completion: 0, responses: 10, billed: 0.42, billedCalls: 10 }, { inputPerMillion: 1 }), 0.42);
  assert.equal(core.usageCost({ prompt: 1e6, completion: 0, responses: 10, billed: 0.42, billedCalls: 9 }, { inputPerMillion: 1 }), 1, 'a partial bill is not the cost');
  assert.equal(core.usageCost({ prompt: 0, completion: 0, responses: 3, billed: 0.01, billedCalls: 3 }, null), 0.01, 'a bill needs no price list');
  assert.equal(core.usageCost({ prompt: 1e6, completion: 0, responses: 100 }, { inputPerMillion: 1, requestUsd: 0.001 }), 1.1);
  assert.equal(core.usageCost({ prompt: 1e6, completion: 0 }, null), null);
  assert.equal(core.charsForPages([100, 200, 300], [1, 3]), 400);
  assert.equal(core.charsForPages([100, 200, 300], null), 600);
});

test('estimates: each finished job teaches the next estimate (reasoning, prompt, bill)', () => {
  const A = { chars: [1937, 3689, 1820, 4296, 2000, 3969, 4260, 4088, 1730, 4173, 3074, 2247, 2514, 1895, 2303, 2415, 2098, 2660, 3564, 2725], blocks: [12, 9, 8, 8, 6, 11, 5, 7, 29, 6, 4, 27, 19, 28, 24, 19, 7, 18, 14, 17] };
  const B = { chars: [533, 171, 600, 906, 192, 470, 479, 481, 508, 129, 237, 656, 619, 212, 859, 458, 244, 337, 261, 263, 287, 459, 334, 534], blocks: [7, 2, 3, 4, 2, 3, 5, 4, 4, 2, 3, 4, 4, 4, 4, 3, 3, 3, 2, 3, 3, 3, 3, 7] };
  const inputs = { ...A, langIn: 'es', langOut: 'en', terminology: true };
  const base = core.estimateTokens(inputs);
  // Muse Ember on paper 1: 28 592 reasoning tokens in 192 responses, billed $0.03832.
  const usage = { prompt: 136258, completion: 62149, reasoning: 28592, cachedPrompt: 0, responses: 192, requests: 192, cacheHits: 0, billed: 0.03832014, billedCalls: 192 };
  const pricing = { inputPerMillion: 0.1, outputPerMillion: 0.5 };
  const listed = core.usageCost({ ...usage, billed: null, billedCalls: 0 }, pricing);
  const learned = core.learnCalibration(null, base, usage, listed);
  assert.equal(learned.n, 1);
  assert.ok(Math.abs(learned.reasoningPerRequest - 148.9) < 0.1);
  assert.ok(Math.abs(learned.billRatio - 0.03832014 / listed) < 1e-9);
  // Next estimate for paper 2 with the same model: reasoning included, bill-adjusted.
  const p2 = core.estimateTokens({ ...B, langIn: 'es', langOut: 'en', terminology: true });
  const tuned = core.calibrate(p2, { model: learned, global: null });
  assert.ok(tuned.reasoning > 8000 && tuned.reasoning < 10000, 'measured 8 465: ' + tuned.reasoning);
  const real = 0.00841721;
  const predicted = core.estimateCost(tuned, pricing).usd;
  // OpenRouter routes each request to providers with different prices: the bill was 0.86×
  // the list price on paper 1 and 0.80× on paper 2. That spread bounds any estimate.
  assert.ok(Math.abs(predicted - real) / real < 0.12, `paper 2 predicted ${predicted} vs billed ${real}`);
  // Unknown model: no reasoning invented, BabelDOC-level corrections only.
  const cold = core.calibrate(p2, { model: null, global: { v: core.ESTIMATE_VERSION, n: 1, input: 1.1, requests: 1 } });
  assert.equal(cold.reasoning, 0);
  assert.equal(cold.reasoningKnown, false);
  assert.equal(cold.input, Math.round(p2.input * 1.1));
  // Jobs answered from the cache, or too small, teach nothing.
  assert.equal(core.learnCalibration(learned, base, { ...usage, cacheHits: 50 }, listed), learned);
  assert.equal(core.learnCalibration(null, base, { ...usage, responses: 3 }, listed), null);
  // A job weighs by its requests; what came before fades to 70 %.
  const again = core.learnCalibration(learned, base, { ...usage, reasoning: 0, completion: 33557 }, listed);
  const w0 = 192 * 0.7;
  assert.ok(Math.abs(again.reasoningPerRequest - (learned.reasoningPerRequest * w0) / (w0 + 192)) < 0.01);
  const small = core.learnCalibration(learned, base, { ...usage, reasoning: 0, completion: 33557, responses: 20, requests: 20 }, listed);
  assert.ok(small.reasoningPerRequest > again.reasoningPerRequest, 'a short job moves the estimate less');
  // Learned against another formula: ignored.
  assert.equal(core.calibrate(p2, { model: { ...learned, v: 1 }, global: null }).reasoning, 0);
});

test('settings: bounds and defaults (one document at a time, balanced, target = interface language)', () => {
  const d = core.normalizeSettings({}, 'es');
  assert.equal(d.concurrency, 1);
  assert.equal(d.profile, 'balanced');
  assert.equal(d.sourceLang, 'auto');
  assert.equal(d.targetLang, 'es');
  assert.equal(d.reuse, true);
  assert.equal(d.autoAttach, false);
  assert.equal(core.normalizeSettings({ concurrency: 9 }, 'en').concurrency, 1);
  assert.equal(core.normalizeSettings({ concurrency: 5 }, 'en').concurrency, 5);
  assert.equal(core.normalizeSettings({ profile: 'turbo' }, 'en').profile, 'balanced');
  assert.equal(core.normalizeSettings({ model: { provider: 'openrouter', model: 'meta/muse-spark-1.3', junk: 1 } }, 'en').model.model, 'meta/muse-spark-1.3');
  for (const p of Object.values(core.PROFILES)) assert.ok(p.qps >= 1 && p.workers >= 1);
});

test('queue: slots, reordering among pending jobs only, recovery after a restart', () => {
  const jobs = [
    { id: 'a', status: 'running' }, { id: 'b', status: 'queued' }, { id: 'c', status: 'done' },
    { id: 'd', status: 'queued' }, { id: 'e', status: 'queued' },
  ];
  assert.deepEqual(core.runnable(jobs, 1).map((j) => j.id), []);
  assert.deepEqual(core.runnable(jobs, 3).map((j) => j.id), ['b', 'd']);
  assert.deepEqual(core.runnable(jobs, 99).map((j) => j.id), ['b', 'd', 'e'], 'never more than five at once');
  assert.deepEqual(core.moveJob(jobs, 'e', 'top').map((j) => j.id), ['a', 'e', 'b', 'c', 'd']);
  assert.deepEqual(core.moveJob(jobs, 'b', 'down').map((j) => j.id), ['a', 'c', 'd', 'b', 'e']);
  assert.deepEqual(core.moveJob(jobs, 'a', 'bottom'), jobs, 'a running job keeps its place');
  assert.equal(core.activeCount(jobs), 4);
  const recovered = core.recoverJobs([{ id: 'x', status: 'done' }, { id: 'y', status: 'running', progress: { overall: 40, phase: 'translation' } }, null]);
  assert.deepEqual(recovered.map((j) => j.id + ':' + j.status), ['y:queued', 'x:done']);
  assert.equal(recovered[0].recovered, true);
  assert.equal(recovered[0].progress.phase, 'waiting');
});

test('documents: duplicates by source, language and pages; safe names; filters', () => {
  const docs = [
    { id: '1', libraryID: 1, attachmentKey: 'K', langOut: 'en', format: 'mono', pages: '', title: 'Alpha', model: 'm', createdAt: 2 },
    { id: '2', libraryID: 1, attachmentKey: 'K', langOut: 'en', format: 'bilingual', pages: '', title: 'Alpha', model: 'm', createdAt: 3, attachmentItemKey: 'Z' },
    { id: '3', libraryID: 1, attachmentKey: 'K', langOut: 'fr', format: 'mono', pages: '', title: 'Alpha', model: 'm', createdAt: 1 },
  ];
  const found = core.findExisting(docs, { libraryID: 1, attachmentKey: 'K', langOut: 'en', format: 'mono', pages: '' });
  assert.deepEqual(found.sameFormat.map((d) => d.id), ['1']);
  assert.deepEqual(found.otherFormat.map((d) => d.id), ['2']);
  assert.equal(core.findExisting(docs, { libraryID: 1, attachmentKey: 'K', langOut: 'en', format: 'mono', pages: '1-3' }).sameFormat.length, 0);
  assert.equal(core.findPendingDuplicate([{ status: 'queued', libraryID: 1, attachmentKey: 'K', langOut: 'en', format: 'mono', pages: '' }], { libraryID: 1, attachmentKey: 'K', langOut: 'en', format: 'mono', pages: '' }).status, 'queued');
  assert.equal(core.safeFileName('A/B: "c"?', 'es', 'mono'), 'A B c (es).pdf');
  assert.equal(core.safeFileName('con', 'en', 'bilingual'), '_con (en bilingual).pdf');
  assert.deepEqual(core.filterDocuments(docs, { lang: 'en' }).map((d) => d.id), ['2', '1']);
  assert.deepEqual(core.filterDocuments(docs, { link: 'attached' }).map((d) => d.id), ['2']);
  assert.deepEqual(core.filterDocuments(docs, { query: 'alp', format: 'mono' }).map((d) => d.id), ['1', '3']);
  assert.equal(core.formatBytes(1536, 'en'), '1.5 KB');
  assert.equal(core.formatUsd(0.0042, 'en'), '$0.0042');
  assert.equal(core.formatDuration(125), '2 min 5 s');
});

// ── strings ─────────────────────────────────────────────────────────────────
const { en: EN, es: ES } = strings.TRANSLATION_STRINGS;
const centerJs = read('zotero-plugin/content/translation-center.js');
const serviceJs = read('zotero-plugin/content/translation-service.sys.mjs');
const bootstrapJs = read('zotero-plugin/bootstrap.js');

test('strings: English and Spanish have the same keys and the same placeholders', () => {
  assert.deepEqual(Object.keys(ES).sort(), Object.keys(EN).sort());
  for (const key of Object.keys(EN)) {
    const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
    assert.equal(vars(ES[key]), vars(EN[key]), key);
    assert.ok(ES[key].trim() && EN[key].trim(), key);
  }
  const t = strings.translationStrings('es');
  assert.equal(t('tr.pages', { n: 3 }), '3 páginas');
  assert.equal(strings.errorText(t, new Error('TR_NO_API_KEY: x')), ES['err.TR_NO_API_KEY']);
  assert.equal(strings.errorText(t, 'TR_SOMETHING_NEW'), 'Algo ha fallado (TR_SOMETHING_NEW).');
});

test('strings: every key the window, the service and the buttons ask for exists', () => {
  const used = new Set();
  for (const src of [centerJs, serviceJs, bootstrapJs]) {
    // A key ending in "." is the prefix of a built key: the families below cover it.
    for (const m of src.matchAll(/\bt(?:r\(\))?\("([a-zA-Z0-9_.-]+)"/g)) if (!m[1].endsWith('.')) used.add(m[1]);
  }
  // Keys built from a value: every value the code can produce.
  const families = {
    'format.': core.FORMATS, 'ph.': core.PHASES, 'st.': ['queued', 'running', 'done', 'failed', 'cancelled', 'translations', 'engine', 'models', 'fonts', 'cache', 'temp'],
    'step.': ['analysis', 'translation', 'reconstruction'], 'unit.': ['pages', 'blocks'], 'profile.': Object.keys(core.PROFILES),
    'ocr.': core.OCR_MODES, 'range.': ['empty', 'syntax', 'order', 'out-of-range', 'open-end'], 'tab.': ['translate', 'queue', 'documents', 'settings'],
    'inst.': ['checking', 'python', 'environment', 'dependencies', 'verifying', 'assets', 'ready'], 's.unsupported.': ['platform', 'os-version'],
  };
  for (const [prefix, values] of Object.entries(families)) for (const v of values) used.add(prefix + v);
  for (const f of core.FORMATS) used.add('format.' + f + '.d');
  for (const p of Object.keys(core.PROFILES)) used.add('profile.' + p + '.d');
  const missing = [...used].filter((k) => !(k in EN));
  assert.deepEqual(missing, []);
  // Every error code the service and the driver can raise has a sentence.
  const codes = new Set();
  for (const m of serviceJs.matchAll(/"(TR_[A-Z_]+)"/g)) codes.add(m[1]);
  for (const m of read('runtime/babeldoc/nodus_babeldoc.py').matchAll(/["']([A-Z][A-Z_]{4,})["']/g)) if (/^(PROVIDER_|PDF_|SCANNED|BABELDOC_|BAD_JOB|DRIVER_|PAGE_)/.test(m[1])) codes.add('TR_' + m[1]);
  assert.deepEqual([...codes].filter((c) => !(('err.' + c) in EN)), []);
});

test('strings: the interface follows the Nodus language, never Zotero\'s', () => {
  assert.match(serviceJs, /Zotero\.Prefs\.get\("nodus\.lang"\) === "es"/);
  assert.doesNotMatch(centerJs + serviceJs, /Zotero\.locale|intl\.locale|getResolvedLocale/);
  assert.match(centerJs, /registerObserver\("nodus\.lang"/, 'the open window follows a language change');
  // One observer repaints every tool button (Translate and Research Canvas).
  assert.match(bootstrapJs, /registerObserver\("nodus\.lang", refreshToolButtons\)/);
  assert.match(bootstrapJs, /function refreshToolButtons\(\) \{ refreshTranslateButtons\(\);/);
});

// ── wiring ──────────────────────────────────────────────────────────────────
test('service: a private copy of the original, the key on stdin, the queue outlives the window', () => {
  assert.match(serviceJs, /await IOUtils\.copy\(path, input\)/, 'BabelDOC reads a copy');
  assert.doesNotMatch(serviceJs, /IOUtils\.(write|writeUTF8|move|remove)\(path\b/, 'the original path is never written, moved or removed');
  assert.match(serviceJs, /stdin: JSON\.stringify\(payload\) \+ "\\n"/, 'the job, with the key, goes through stdin');
  assert.doesNotMatch(serviceJs, /args[^\n]*apiKey|"--api-key"/, 'never on the command line');
  assert.match(serviceJs, /HOME: P\.home\(\), USERPROFILE: P\.home\(\)/, 'BabelDOC\'s cache stays in the plugin folder');
  assert.match(serviceJs, /"--require-hashes", "--no-deps"/);
  assert.match(serviceJs, /"--only-binary=:all:"/);
  assert.match(serviceJs, /TR_INTEGRITY_FAILED/);
  assert.match(serviceJs, /core\.recoverJobs/);
  assert.match(serviceJs, /Running jobs stay "running" in queue\.json/);
  assert.doesNotMatch(centerJs, /\.enqueue\([^)]*\bwindow\b/);
  assert.match(centerJs, /TS\.onChange\(/);
  assert.match(centerJs, /window\.addEventListener\("unload"/);
});

test('window and buttons: versioned modules, a library button, a reader button after the bookmarks', () => {
  assert.match(centerJs, /NS\.importModule\("translation-service\.sys\.mjs"\)/, 'the session module through the versioned package');
  assert.doesNotMatch(centerJs + bootstrapJs, /importESModule\("chrome:\/\/nodus\/content\/translation/);
  assert.match(serviceJs, /translation-center\.html" \+ \(pluginVersion \? "\?v="/);
  assert.match(bootstrapJs, /importNodusModule\("translation-service\.sys\.mjs"\)/);
  assert.match(bootstrapJs, /group\.insertBefore\(tbtn, btn\.nextSibling\)/);
  const group = bootstrapJs.slice(bootstrapJs.indexOf('function makeReaderGroup'), bootstrapJs.indexOf('function removeWithSection'));
  assert.ok(group.indexOf('attachReader') < group.indexOf('makeReaderTranslateButton'), 'the translate button comes after the bookmarks button');
  assert.match(group, /type === "pdf" \|\| type === "epub"/);
  assert.match(bootstrapJs, /await Nodus\.translation\?\.shutdown\(\)/);
  assert.match(serviceJs, /registerMenu\(\{ menuID, pluginID, target/);
  assert.match(serviceJs, /"main\/library\/item"/);
  assert.doesNotMatch(read('zotero-plugin/content/sidebar.js'), /translation-center/, 'no sidebar section');
});

test('build: the driver, the lock and the pinned Python travel in the XPI', async () => {
  const build = read('scripts/build-zotero-xpi.mjs');
  assert.match(build, /content\/runtime\/translate\/\$\{name\}/);
  assert.match(build, /'content\/runtime\/translate\/python\.json'/);
  const { translatePythonManifest, TRANSLATE_FILES } = await import(pathToFileURL(path.join(repoRoot, 'scripts/build-zotero-xpi.mjs')).href + '?test');
  assert.deepEqual(TRANSLATE_FILES, ['nodus_babeldoc.py', 'requirements-babeldoc.lock']);
  const m = translatePythonManifest();
  assert.match(m.version, /^3\.12\./);
  for (const key of ['darwin-arm64', 'darwin-x64', 'win32-x64', 'linux-x64']) {
    assert.match(m.platforms[key].sha256, /^[0-9a-f]{64}$/, key);
    assert.ok(m.platforms[key].triple, key);
  }
  const lock = read('runtime/babeldoc/requirements-babeldoc.lock');
  assert.match(lock, /^babeldoc==0\.8\.1 \\$/m);
  const pins = lock.match(/^[a-z0-9][^\s]*==[^\s]+/gim) || [];
  assert.ok(pins.length > 50, 'every dependency pinned');
  for (const block of lock.split(/\n(?=[a-z0-9])/i).filter((b) => /==/.test(b))) assert.match(block, /--hash=sha256:[0-9a-f]{64}/, block.split('\n')[0]);
  assert.match(read('runtime/babeldoc/nodus_babeldoc.py'), /def restrict_asset_sources/);
});

test('driver: a provider error that no retry fixes stops the job instead of writing an untranslated PDF', async (t) => {
  const driver = read('runtime/babeldoc/nodus_babeldoc.py');
  // BabelDOC keeps the original text of every paragraph whose request failed, so the
  // driver has to stop the run itself.
  assert.match(driver, /if fatal and self\.nodus_fatal is None:\s*self\.nodus_fatal = ProviderFatal\(code, detail\)/);
  assert.match(driver, /elif self\.nodus_failures_in_a_row >= MAX_FAILURES_IN_A_ROW and self\.nodus_fatal is None:/);
  assert.match(driver, /async for event in high_level\.async_translate\(config\):\s*stop_if_fatal\(\)/);
  assert.match(driver, /threading\.Thread\(target=watchdog, name="nodus-fatal-watchdog", daemon=True\)\.start\(\)/, 'also between events');
  assert.match(driver, /fail\(fatal\.code, str\(fatal\)\)[\s\S]{0,200}os\._exit\(3\)/, 'BabelDOC worker threads cannot keep it alive');
  // A model that cannot turn reasoning off (OpenRouter's Muse Spark) gets the lowest level,
  // and requests already in flight with the old body are sent again, not counted as fatal.
  assert.match(driver, /sent_with_fallback = self\.nodus_reasoning_fallback/);
  assert.match(driver, /if not sent_with_fallback and "reasoning" in self\.extra_body and _REASONING_REQUIRED\.search\(detail\):/);
  assert.match(driver, /self\.extra_body\["reasoning"\] = \{"effort": "minimal", "exclude": True\}/);
  assert.match(driver, /self\.add_cache_impact_parameters\("nodus-reasoning"/, 'a different body is a different cache entry');
  // The classification and the message match run for real when Python is there.
  const { spawnSync } = await import('node:child_process');
  const probe = spawnSync('python3', ['--version']);
  if (probe.status !== 0) { t.diagnostic('python3 not available: skipped the live check'); return; }
  const script = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("d", sys.argv[1]); d = importlib.util.module_from_spec(spec); spec.loader.exec_module(d)
class E(Exception):
    def __init__(self, status, name="APIStatusError"):
        super().__init__("x"); self.status_code = status
out = {str(s): list(d.classify_provider_error(E(s))) for s in (400, 401, 402, 403, 404, 429, 500)}
out["timeout"] = list(d.classify_provider_error(type("APITimeoutError", (Exception,), {})("t")))
out["muse"] = bool(d._REASONING_REQUIRED.search("Reasoning is mandatory for this endpoint and cannot be disabled."))
out["other"] = bool(d._REASONING_REQUIRED.search("Invalid model id"))
class B(Exception):
    body = {"message": "Reasoning is mandatory for this endpoint and cannot be disabled.", "code": 400}
out["detail"] = d.error_detail(B("raw"))
print(json.dumps(out))`;
  const run = spawnSync('python3', ['-I', '-B', '-c', script, path.join(repoRoot, 'runtime/babeldoc/nodus_babeldoc.py')], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.deepEqual(out['400'], ['PROVIDER_REJECTED', true]);
  assert.deepEqual(out['401'], ['PROVIDER_AUTH', true]);
  assert.deepEqual(out['402'], ['PROVIDER_CREDITS', true]);
  assert.deepEqual(out['403'], ['PROVIDER_AUTH', true]);
  assert.deepEqual(out['404'], ['PROVIDER_MODEL_NOT_FOUND', true]);
  assert.deepEqual(out['429'], ['PROVIDER_RATE_LIMIT', false], 'rate limits are retried');
  assert.deepEqual(out['500'], ['PROVIDER_ERROR', false], 'a server hiccup is retried; a run of them stops the job');
  assert.deepEqual(out.timeout, ['PROVIDER_UNREACHABLE', false]);
  assert.equal(out.muse, true);
  assert.equal(out.other, false);
  assert.equal(out.detail, 'Reasoning is mandatory for this endpoint and cannot be disabled.');
});

test('alignment: translated paragraphs take the original alignment (justified with TJ, never the glyphs)', async (t) => {
  const driver = read('runtime/babeldoc/nodus_babeldoc.py');
  // Runs before BabelDOC saves any output, and can be turned off per job.
  assert.match(driver, /if job\.get\("alignLikeSource", True\):\s*install_alignment_hook\(\)/);
  assert.match(driver, /opened\(self, path\)[\s\S]{0,200}pymupdf\.open\(self\.creator\.original_pdf_path\)/, 'aligns against the original PDF');
  assert.match(driver, /except Exception: {2}# noqa: BLE001 — alignment is cosmetic; never lose a translation over it/);
  const { spawnSync } = await import('node:child_process');
  if (spawnSync('python3', ['--version']).status !== 0) { t.diagnostic('python3 not available: skipped the live check'); return; }
  // A whole-line run (2-byte codes, as BabelDOC writes CID fonts) and a one-glyph-per-run
  // line, with the glyph positions MuPDF would report. Neutral text: "ab cd ef" / "gh ij".
  const script = String.raw`
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("d", sys.argv[1]); d = importlib.util.module_from_spec(spec); spec.loader.exec_module(d)
out = {}
out["lit"] = [d._literal_length(b"(abc)"), d._literal_length(b"(a\\(b)"), d._literal_length(b"(\\101\\12x)"), d._literal_length(b"()")]
def glyphs(text, x0, y, adv=5.0):
    return [(c, x0 + i * adv, adv, y) for i, c in enumerate(text)]
line1 = glyphs("ab cd ef", 100.0, 700.0)
line2 = glyphs("gh ij", 100.0, 688.0)
spans = [line1, line2]
where = {}
for si, chars in enumerate(spans):
    for ci, c in enumerate(chars):
        where.setdefault((round(c[1], 1), round(c[3], 1)), (si, ci))
codes = "".join("%04X" % (i + 1) for i in range(8))
data = (b"BT /F1 10 Tf 1 0 0 1 100 700 Tm <" + codes.encode() + b"> Tj ET\n"
        + b"".join(b"BT /F2 10 Tf 1 0 0 1 %s 688 Tm <%02X> Tj ET\n" % (("%g" % c[1]).encode(), i + 1) for i, c in enumerate(line2)))
runs = d._runs(data, (spans, where))
out["runs"] = [[r["bpc"], len(r["chars"])] for r in runs]
lines = d._lines_of(runs)
out["lines"] = [len(l) for l in lines]
paras = d._paragraphs_of(lines)
out["paras"] = len(paras)
edits = {}
out["justified"] = d._justify_line(lines[0], 150.0, edits)
out["short"] = d._justify_line(lines[1], 400.0, {})
out["stream"] = d._rewrite(data, runs, edits).decode()
# One glyph per run: the words after each space move, nothing is split.
edits2 = {}
out["single"] = d._justify_line(lines[1], 133.0, edits2)
out["moved"] = sorted(round(e["dx"], 3) for e in edits2.values())
# Reading the original: edges of the visible glyphs, so a hyphenated line still reaches the margin.
L = lambda x0, x1: {"x0": x0, "x1": x1, "size": 11}
blocks = [
    {"bbox": (56, 80, 542, 110), "lines": [L(56.7, 539.2), L(56.7, 481)]},                 # carried over: 2 lines
    {"bbox": (56, 110, 542, 240), "lines": [L(92, 538.6), L(56.7, 539.2), L(56.7, 538.6), L(56.7, 539.1), L(56.7, 538.6), L(56.7, 138)]},
    {"bbox": (56, 250, 542, 280), "lines": [L(92, 539.2), L(56.7, 538.6), L(56.7, 410)]},   # half its lines hyphenated
    {"bbox": (56, 300, 542, 330), "lines": [L(56.7, 300), L(56.7, 280), L(56.7, 120)]},    # ragged: stays left
    {"bbox": (56, 340, 542, 360), "lines": [L(56.7, 539.2), L(56.7, 300)]},                # 2 lines in the justified column
    {"bbox": (200, 400, 400, 430), "lines": [L(220, 380), L(250, 350)]},                    # centred
    {"bbox": (300, 450, 542, 480), "lines": [L(400, 539.2), L(450, 539.2)]},                # right-aligned
    {"bbox": (56, 500, 300, 530), "lines": [L(56.7, 280), L(56.7, 120)]},                   # 2 lines, narrower column: left
]
out["classes"] = [p["align"] for p in d._classify_paragraphs(blocks)]
out["box"] = list(d._classify_paragraphs(blocks)[1]["bbox"])
print(json.dumps(out))`;
  const run = spawnSync('python3', ['-I', '-B', '-c', script, path.join(repoRoot, 'runtime/babeldoc/nodus_babeldoc.py')], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.deepEqual(out.lit, [3, 3, 3, 0], 'literal strings: escapes and octal codes are one byte each');
  assert.deepEqual(out.runs[0], [2, 8], 'a whole line in one run, 2 bytes per glyph');
  assert.equal(out.runs.length, 6);
  assert.deepEqual(out.lines, [1, 5]);
  assert.equal(out.paras, 1);
  assert.equal(out.justified, true);
  assert.equal(out.short, false, 'a line far too short ends a paragraph: left ragged');
  // 10 pt of slack over two spaces: 5 pt after each = -500 thousandths of the 10 pt font.
  assert.match(out.stream, /1 0 0 1 100\.000000 700 Tm \[<000100020003> -500\.0000 <000400050006> -500\.0000 <00070008>\] TJ ET/);
  assert.match(out.stream, /1 0 0 1 100 688 Tm <01> Tj/, 'runs without an edit are left byte for byte');
  assert.equal(out.single, true);
  assert.deepEqual(out.moved, [8, 8], "both glyphs of the word after the space move by the whole slack");
  assert.deepEqual(out.classes, ['justify', 'justify', 'justify', 'left', 'justify', 'center', 'right', 'left']);
  assert.deepEqual(out.box, [56, 110, 542, 240], 'the target is the box BabelDOC typesets into, not the ink');
});

test('window: no <select> relies on a native popup (a top-level chrome window has none)', () => {
  const center = read('zotero-plugin/content/translation-center.js');
  const css = read('zotero-plugin/content/translation-center.css');
  // Every <select> added to the page, now or later, opens the window's own list.
  assert.match(center, /new MutationObserver\(\(records\) => \{[\s\S]{0,400}if \(n\.tagName === "SELECT"\) enhanceSelect\(n\);\s*else for \(const s of n\.querySelectorAll\("select"\)\) enhanceSelect\(s\);/);
  assert.match(center, /\}\)\.observe\(document\.body, \{ childList: true, subtree: true \}\);\s*for \(const s of document\.querySelectorAll\("select"\)\) enhanceSelect\(s\);/);
  assert.match(center, /Object\.getOwnPropertyDescriptor\(HTMLSelectElement\.prototype, "value"\)/);
  assert.match(center, /Object\.getOwnPropertyDescriptor\(HTMLSelectElement\.prototype, "selectedIndex"\)/);
  // The <select> stays the source of truth: change events, and .value set from code.
  assert.match(center, /sel\.dispatchEvent\(new Event\("change", \{ bubbles: true \}\)\);/);
  assert.match(center, /Object\.defineProperty\(sel, "value", \{ configurable: true, get\(\) \{ return selectValue\.get\.call\(sel\); \}, set\(v\) \{ selectValue\.set\.call\(sel, v\); sel\._ndSync\(\); \} \}\);/);
  assert.match(center, /if \(child\.tagName === "OPTGROUP"\)/, 'provider groups keep their headings');
  assert.match(css, /\.tc-dd-native \{[\s\S]{0,200}pointer-events: none;/);
  // The sidebar lives in Zotero's main window, whose popup draws its <select>s: untouched.
  assert.ok(!/enhanceSelect/.test(read('zotero-plugin/content/sidebar.js')));
});

test('service: logs are really written, assets come from this version, costs are compared with the estimate', () => {
  const service = read('zotero-plugin/content/translation-service.sys.mjs');
  const center = read('zotero-plugin/content/translation-center.js');
  // IOUtils "append" fails on a file that does not exist yet: no log was ever written.
  assert.ok(!/mode: "append" \}/.test(service), 'append fails on a new file');
  assert.match(service, /\{ mode: "appendOrCreate" \}/);
  assert.ok(!/mode: "append" \}/.test(read('zotero-plugin/content/local-tts.sys.mjs')), 'same bug in the local TTS log');
  // After an in-place update chrome://nodus/ can still serve the previous version's driver.
  assert.ok(!service.includes('chrome://nodus/content/runtime'), 'no bare package for the runtime files');
  assert.match(service, /return "chrome:\/\/" \+ pkg \+ "\/content\/runtime\/translate\/" \+ name;/);
  // The estimate travels with the job; the real cost is shown next to it and remembered per model.
  assert.match(center, /terminology: state\.terminology, autoAttach: state\.autoAttach, pricing, estimate,/);
  assert.match(center, /t\("q\.costVs", \{ cost: usd\(job\.cost\), estimate: usd\(planned\) \}\)/);
  assert.match(service, /ev\.type === "notice" && ev\.code === "REASONING_REQUIRED"[\s\S]{0,80}update\(id, \{ reasoning: true \}/);
  assert.match(service, /seconds: outcome\.seconds \|\| 0 \}, \{ saveNow: true \}\);\s*if \(!epub\) learnFrom\(job\);/);
  assert.match(service, /if \(!job \|\| job\.regenerateOf \|\| !job\.estimateInputs \|\| !job\.usage\) return;/, 'a format rebuilt from the cache says nothing about the model');
  assert.match(center, /estimate, estimateInputs: inputs,/, 'the job keeps what its estimate was computed from');
  assert.match(center, /const calibration = inputs\.sourceType !== "epub" && ref && TS\.calibrationFor \? TS\.calibrationFor\(ref\.provider, ref\.model\) : null;/);
  // Terminology runs on the same translator: its tokens are already in the totals.
  const driver = read('runtime/babeldoc/nodus_babeldoc.py');
  assert.ok(!/getattr\(config, "term_extraction_token_usage"/.test(driver), 'term extraction is not counted twice');
  assert.match(driver, /"billed": round\(translator\.nodus_billed, 8\),/);
  assert.match(driver, /"blocks": blocks,/, '--info counts the paragraphs');
  // Nothing to translate when the document is already in the target language.
  assert.match(center, /const translatable = usable\.filter\(\(d\) => effectiveLangIn\(d\) !== state\.langOut\);/);
  assert.match(center, /if \(langIn === state\.langOut\) continue;/);
  // Prices per million tokens with two decimals, written as in the sidebar's model picker.
  assert.match(center, /usdRate\(price\.inputPerMillion\) \+ " → " \+ usdRate\(price\.outputPerMillion\) \+ " \/M"/);
  assert.match(center, /"data-sub": sub, "data-price": o\.subscription \? null : modelPriceShort\(pricingFor\(o\)\) \|\| null/, 'provider and price on the second line');
});
