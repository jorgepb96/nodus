// SPDX-License-Identifier: AGPL-3.0-only
// Pure helpers behind the Nodus for Zotero voice routes (/api/z/tts/*): what the plugin
// may offer (only models that are downloaded and whose engine is installed), which voices
// each engine can speak with, how chat answers become speakable prose, and a WAV
// normaliser. No Electron or database imports, so scripts/test-zotero-tts-core.mjs can
// bundle and test the real functions.
import type { TtsEngine, TtsLanguage, TtsModelDefinition, TtsStatus } from '@shared/ttsModels';
import type { TtsVoice } from '@shared/ttsVoices';
import { markdownToSpeech } from '../audio/speakable';

/** Longest text one request may speak (a chat answer or a stretch of a paper). */
export const ZOTERO_TTS_MAX_CHARS = 20_000;

export type ZoteroSpeechKind = 'markdown' | 'plain';

/**
 * Chat answers are Markdown with Nodus citation tokens ([[e:ID]], [[p:12|p. 12]]…): the
 * tokens are dropped entirely (never read aloud), figures and code are skipped, and the
 * Markdown is flattened to prose. Paper text arrives as plain prose and is only tidied.
 */
export function zoteroSpeechText(text: string, kind: ZoteroSpeechKind = 'markdown'): string {
  let value = String(text ?? '');
  value = value.replace(/\[\[(?:e|p|idea|zotero|gap):[^\]]*\]\]/g, '');
  if (kind === 'markdown') value = markdownToSpeech(value);
  value = value.replace(/­/g, '').replace(/[ \t\f\v]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n');
  value = value.replace(/ +([,.;:!?)\]])/g, '$1');
  return value.trim().slice(0, ZOTERO_TTS_MAX_CHARS);
}

/** Engines a voice can speak with: catalogue voices belong to one engine, clones to two. */
export function voiceEngines(voice: Pick<TtsVoice, 'origin'>): TtsEngine[] {
  switch (voice.origin) {
    case 'phonon': return ['phonon'];
    case 'kokoro': return ['kokoro'];
    case 'pocket': return ['pocket'];
    case 'builtin': return ['ming'];
    default: return ['ming', 'pocket']; // recorded, uploaded and bundled reference voices
  }
}

export interface ZoteroTtsSettings {
  ttsModelId?: string;
  ttsVoiceId?: string;
  ttsPhononVoiceId?: string;
  ttsKokoroVoiceId?: string;
  ttsPocketVoiceId?: string;
  ttsLanguage?: string;
}

export interface ZoteroTtsCatalog {
  available: boolean;
  /** Why nothing can be offered: the platform, or no downloaded model with its engine. */
  reason?: 'platform' | 'no-model';
  models: Array<{ id: string; label: string; engine: TtsEngine; languages: TtsLanguage[]; cloning: boolean; description: string }>;
  voices: Array<{ id: string; name: string; language: TtsLanguage; origin: string; engines: TtsEngine[]; gender?: string; locale?: string; description?: string }>;
  languages: Array<{ code: TtsLanguage; label: string }>;
  defaults: { modelId: string | null; language: string; voices: Partial<Record<TtsEngine, string>> };
}

const runtimeOf = (status: TtsStatus, engine: TtsEngine) =>
  engine === 'phonon' ? status.phononRuntime : engine === 'kokoro' ? status.kokoroRuntime : engine === 'pocket' ? status.pocketRuntime : status.runtime;

/** Models the plugin may use right now: published, on this platform, downloaded, engine installed. */
export function readyModels(status: TtsStatus, platformModels: readonly TtsModelDefinition[]): TtsModelDefinition[] {
  return platformModels.filter((model) => !model.unpublished
    && status.models.some((entry) => entry.id === model.id && entry.downloaded)
    && runtimeOf(status, model.engine)?.installed === true);
}

export function buildZoteroTtsCatalog(input: {
  status: TtsStatus;
  platformModels: readonly TtsModelDefinition[];
  voices: readonly TtsVoice[];
  languages: ReadonlyArray<{ code: TtsLanguage; label: string }>;
  settings: ZoteroTtsSettings;
}): ZoteroTtsCatalog {
  const { status, platformModels, voices, languages, settings } = input;
  const models = status.platformSupported ? readyModels(status, platformModels) : [];
  const engines = new Set(models.map((model) => model.engine));
  const offered = voices
    .map((voice) => ({ voice, engines: voiceEngines(voice).filter((engine) => engines.has(engine)) }))
    .filter(({ engines: usable }) => usable.length > 0);
  const savedModel = models.find((model) => model.id === settings.ttsModelId) ?? models[0] ?? null;
  return {
    available: models.length > 0,
    ...(status.platformSupported ? (models.length ? {} : { reason: 'no-model' as const }) : { reason: 'platform' as const }),
    models: models.map((model) => ({ id: model.id, label: model.label, engine: model.engine, languages: [...model.languages], cloning: model.cloning, description: model.description })),
    voices: offered.map(({ voice, engines: usable }) => ({
      id: voice.id, name: voice.name, language: voice.language, origin: voice.origin, engines: usable,
      ...(voice.gender ? { gender: voice.gender } : {}), ...(voice.locale ? { locale: voice.locale } : {}),
      ...(voice.description ? { description: voice.description } : {}),
    })),
    languages: languages.map(({ code, label }) => ({ code, label })),
    defaults: {
      modelId: savedModel ? savedModel.id : null,
      language: settings.ttsLanguage || 'auto',
      voices: {
        ...(settings.ttsVoiceId ? { ming: settings.ttsVoiceId } : {}),
        ...(settings.ttsPhononVoiceId ? { phonon: settings.ttsPhononVoiceId } : {}),
        ...(settings.ttsKokoroVoiceId ? { kokoro: settings.ttsKokoroVoiceId } : {}),
        ...(settings.ttsPocketVoiceId ? { pocket: settings.ttsPocketVoiceId } : {}),
      },
    },
  };
}

/**
 * Re-encode a WAV fragment as 16-bit PCM, the one format every Gecko build decodes.
 * Engines may write 32-bit float or 24/32-bit integer samples. Throws on input that is
 * not a WAV file.
 */
export function wavToPcm16(input: Uint8Array): Uint8Array {
  const buf = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('TTS_BAD_WAV');
  let format = 0, channels = 0, sampleRate = 0, bits = 0;
  let data: Buffer | null = null;
  for (let offset = 12; offset + 8 <= buf.length;) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ' && body + 16 <= buf.length) {
      format = buf.readUInt16LE(body);
      channels = buf.readUInt16LE(body + 2);
      sampleRate = buf.readUInt32LE(body + 4);
      bits = buf.readUInt16LE(body + 14);
      // WAVE_FORMAT_EXTENSIBLE: the real format is the first two bytes of the subformat GUID.
      if (format === 0xfffe && size >= 40 && body + 26 <= buf.length) format = buf.readUInt16LE(body + 24);
    } else if (id === 'data') {
      data = buf.subarray(body, Math.min(buf.length, body + size));
      break;
    }
    offset = body + size + (size % 2);
  }
  if (!data || !channels || !sampleRate || !bits) throw new Error('TTS_BAD_WAV');
  if (format === 1 && bits === 16) return input;
  const bytesPer = bits / 8;
  const frames = Math.floor(data.length / bytesPer);
  const out = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i++) {
    const at = i * bytesPer;
    let sample: number;
    if (format === 3 && bits === 32) sample = data.readFloatLE(at);
    else if (format === 3 && bits === 64) sample = data.readDoubleLE(at);
    else if (format === 1 && bits === 24) sample = data.readIntLE(at, 3) / 8388608;
    else if (format === 1 && bits === 32) sample = data.readInt32LE(at) / 2147483648;
    else if (format === 1 && bits === 8) sample = (data.readUInt8(at) - 128) / 128;
    else throw new Error('TTS_UNSUPPORTED_WAV');
    out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sample * 32767))), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii'); header.writeUInt32LE(36 + out.length, 4); header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii'); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * channels * 2, 28); header.writeUInt16LE(channels * 2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii'); header.writeUInt32LE(out.length, 40);
  return new Uint8Array(Buffer.concat([header, out]));
}
