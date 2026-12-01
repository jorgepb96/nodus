// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only

// Nodus for Zotero voice routes: the pure core (electron/zotero-plugin/ttsCore.ts) is
// bundled with esbuild and tested for real; the route wiring is checked in the source.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');
const tmp = await mkdtemp(path.join(os.tmpdir(), 'nodus-zotero-tts-'));
const outfile = path.join(tmp, 'ttsCore.mjs');
await build({
  entryPoints: [path.join(repoRoot, 'electron/zotero-plugin/ttsCore.ts')],
  outfile, bundle: true, format: 'esm', platform: 'node', external: ['@shared/*'], logLevel: 'silent',
});
const core = await import(pathToFileURL(outfile).href);
test.after(() => rm(tmp, { recursive: true, force: true }));

test('chat answers become prose: citation tokens, figures and Markdown are never read aloud', () => {
  const md = '## Idea fundamental\n\nEl Estado **presiona** [[e:abc123]], pero la gente se adapta [[p:145|p. 145]].\n\n```chart\n{"type":"bar"}\n```\n\n- Primero\n- Segundo [[idea:7|Eigen-Sinn]]';
  const speech = core.zoteroSpeechText(md, 'markdown');
  assert.doesNotMatch(speech, /\[\[|abc123|p\. 145|chart|\*\*|##/);
  assert.match(speech, /Idea fundamental/);
  assert.match(speech, /El Estado presiona, pero la gente se adapta\./, 'no stray space before punctuation');
  assert.match(speech, /Primero/);
  assert.equal(core.zoteroSpeechText('  Lüdtke   propuso­lo  [[e:x]] .  ', 'plain'), 'Lüdtke propusolo.');
  assert.equal(core.zoteroSpeechText('x'.repeat(30000), 'plain').length, core.ZOTERO_TTS_MAX_CHARS);
});

test('voices: catalogue voices belong to one engine, reference recordings to Ming and Pocket', () => {
  assert.deepEqual(core.voiceEngines({ origin: 'kokoro' }), ['kokoro']);
  assert.deepEqual(core.voiceEngines({ origin: 'phonon' }), ['phonon']);
  assert.deepEqual(core.voiceEngines({ origin: 'pocket' }), ['pocket']);
  assert.deepEqual(core.voiceEngines({ origin: 'builtin' }), ['ming']);
  assert.deepEqual(core.voiceEngines({ origin: 'recorded' }), ['ming', 'pocket']);
  assert.deepEqual(core.voiceEngines({ origin: 'bundled' }), ['ming', 'pocket']);
});

const MODELS = [
  { id: 'kokoro-82m-int8', label: 'Kokoro 82M', engine: 'kokoro', languages: ['en', 'es'], cloning: false, description: 'fast' },
  { id: 'phonon-40m-es', label: 'Phonon ES', engine: 'phonon', languages: ['es'], cloning: false, description: 'es' },
  { id: 'ming3-0.5b-mlx-8bit', label: 'Ming', engine: 'ming', languages: ['es', 'en'], cloning: true, description: 'ming' },
  { id: 'future', label: 'Future', engine: 'ming', languages: ['en'], cloning: true, description: '', unpublished: true },
];
const status = (overrides = {}) => ({
  platformSupported: true,
  runtime: { engine: 'ming', installed: false }, phononRuntime: { engine: 'phonon', installed: true },
  kokoroRuntime: { engine: 'kokoro', installed: true }, pocketRuntime: { engine: 'pocket', installed: false },
  models: [{ id: 'kokoro-82m-int8', downloaded: true }, { id: 'phonon-40m-es', downloaded: false }, { id: 'ming3-0.5b-mlx-8bit', downloaded: true }, { id: 'future', downloaded: true }],
  engine: { state: 'unloaded', modelId: null, idleUnloadAt: null },
  ...overrides,
});
const VOICES = [
  { id: 'kokoro:ef_dora', name: 'Dora', origin: 'kokoro', language: 'es', gender: 'female', locale: 'es-es', readOnly: true },
  { id: 'phonon:es_1', name: 'Lucía', origin: 'phonon', language: 'es', readOnly: true },
  { id: 'user:1', name: 'Mi voz', origin: 'recorded', language: 'es', readOnly: false },
];

test('catalog: only downloaded models whose engine is installed, and only voices they can use', () => {
  const catalog = core.buildZoteroTtsCatalog({ status: status(), platformModels: MODELS, voices: VOICES, languages: [{ code: 'es', label: 'Español', requiresLanguageLine: false }], settings: { ttsModelId: 'phonon-40m-es', ttsKokoroVoiceId: 'kokoro:ef_dora', ttsLanguage: 'es' } });
  assert.equal(catalog.available, true);
  assert.deepEqual(catalog.models.map((m) => m.id), ['kokoro-82m-int8'], 'Phonon not downloaded, Ming runtime missing, unpublished skipped');
  assert.deepEqual(catalog.voices.map((v) => v.id), ['kokoro:ef_dora'], 'voices of unusable engines are not offered');
  assert.equal(catalog.defaults.modelId, 'kokoro-82m-int8', 'a saved model that is not ready falls back to a ready one');
  assert.equal(catalog.defaults.voices.kokoro, 'kokoro:ef_dora');
  assert.equal(catalog.defaults.language, 'es');
  assert.deepEqual(catalog.languages, [{ code: 'es', label: 'Español' }]);

  const none = core.buildZoteroTtsCatalog({ status: status({ kokoroRuntime: { installed: false } }), platformModels: MODELS, voices: VOICES, languages: [], settings: {} });
  assert.equal(none.available, false);
  assert.equal(none.reason, 'no-model');
  assert.equal(core.buildZoteroTtsCatalog({ status: status({ platformSupported: false }), platformModels: MODELS, voices: VOICES, languages: [], settings: {} }).reason, 'platform');

  const withMing = core.buildZoteroTtsCatalog({ status: status({ runtime: { installed: true } }), platformModels: MODELS, voices: VOICES, languages: [], settings: { ttsModelId: 'ming3-0.5b-mlx-8bit' } });
  assert.equal(withMing.defaults.modelId, 'ming3-0.5b-mlx-8bit');
  assert.deepEqual(withMing.voices.find((v) => v.id === 'user:1').engines, ['ming'], 'a recording is offered for Ming (Pocket not installed)');
});

function wav({ format, bits, samples, channels = 1, rate = 24000, extensible = false }) {
  const bytes = bits / 8;
  const data = Buffer.alloc(samples.length * bytes);
  samples.forEach((s, i) => {
    if (format === 3 && bits === 32) data.writeFloatLE(s, i * 4);
    else if (bits === 16) data.writeInt16LE(s, i * 2);
    else if (bits === 24) data.writeIntLE(s, i * 3, 3);
  });
  const fmtSize = extensible ? 40 : 16;
  const fmt = Buffer.alloc(fmtSize);
  fmt.writeUInt16LE(extensible ? 0xfffe : format, 0); fmt.writeUInt16LE(channels, 2); fmt.writeUInt32LE(rate, 4);
  fmt.writeUInt32LE(rate * channels * bytes, 8); fmt.writeUInt16LE(channels * bytes, 12); fmt.writeUInt16LE(bits, 14);
  if (extensible) { fmt.writeUInt16LE(22, 16); fmt.writeUInt16LE(format, 24); }
  const chunk = (id, body) => { const h = Buffer.alloc(8); h.write(id, 0, 'ascii'); h.writeUInt32LE(body.length, 4); return Buffer.concat([h, body]); };
  const body = Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', fmt), chunk('LIST', Buffer.from('INFOxxxx')), chunk('data', data)]);
  const riff = Buffer.alloc(8); riff.write('RIFF', 0, 'ascii'); riff.writeUInt32LE(body.length, 4);
  return new Uint8Array(Buffer.concat([riff, body]));
}

test('WAV fragments are re-encoded as 16-bit PCM, the format Gecko always plays', () => {
  const pcm = wav({ format: 1, bits: 16, samples: [0, 1000, -1000] });
  assert.equal(core.wavToPcm16(pcm), pcm, '16-bit PCM passes through untouched');
  for (const input of [wav({ format: 3, bits: 32, samples: [0, 0.5, -1, 1.5] }), wav({ format: 3, bits: 32, samples: [0, 0.5, -1, 1.5], extensible: true })]) {
    const out = Buffer.from(core.wavToPcm16(input));
    assert.equal(out.toString('ascii', 0, 4), 'RIFF');
    assert.equal(out.readUInt16LE(20), 1, 'PCM');
    assert.equal(out.readUInt16LE(34), 16, '16 bits');
    assert.equal(out.readUInt32LE(24), 24000, 'sample rate kept');
    assert.equal(out.readUInt32LE(40), 8, 'four samples');
    assert.deepEqual([0, 1, 2, 3].map((i) => out.readInt16LE(44 + i * 2)), [0, 16384, -32767, 32767], 'scaled and clipped');
  }
  const from24 = Buffer.from(core.wavToPcm16(wav({ format: 1, bits: 24, samples: [8388607, -8388608] })));
  assert.deepEqual([from24.readInt16LE(44), from24.readInt16LE(46)], [32767, -32767]);
  assert.throws(() => core.wavToPcm16(new Uint8Array(Buffer.from('not a wav file at all'))), /TTS_BAD_WAV/);
});

test('server: voice routes are wired behind the plugin token and advertised as a capability', () => {
  const server = read('electron/zotero-plugin/server.ts');
  const routes = read('electron/zotero-plugin/ttsRoutes.ts');
  const service = read('electron/tts/service.ts');
  assert.match(server, /tts: true,/);
  assert.match(server, /urlPath === '\/api\/z\/tts\/status' && req\.method === 'GET'/);
  assert.match(server, /urlPath === '\/api\/z\/tts\/stream' && req\.method === 'POST'/);
  assert.ok(server.indexOf("'/api/z/tts/stream'") > server.indexOf('hasValidToken(req, token)'), 'voice routes sit after the bearer-token check');
  assert.match(routes, /res\.on\('close', \(\) => \{ if \(!res\.writableFinished\) controller\.abort\(\); \}\)/, 'closing the stream cancels the job');
  assert.match(routes, /wavToPcm16\(await fs\.readFile\(fragment\.path\)\)/);
  assert.match(routes, /priority: 5/, 'what the user is waiting for runs first');
  assert.match(service, /async synthesizeStream\(/);
  assert.match(service, /this\.host\.synth\(modelId, \{ text, voice: ref, language, priority: request\.priority \?\? 0 \}, \{ onFragment \}\)/);
});
