/*
 * Bundled into the Zotero XPI by build-zotero-xpi.mjs as content/runtime/tts-shared.js.
 *
 * The standalone voices of Nodus for Zotero reuse Nodus Research's own catalogues and pure
 * helpers instead of copying them: the model list (assets, sizes, SHA-256, gated flags), the
 * voice catalogues, language resolution, the Hugging Face OAuth helpers and the pinned Python
 * build. Only the four standalone models are exposed (no Ming, no cloning).
 */
import { TTS_MODELS } from '../shared/ttsModels.ts';
import { KOKORO_VOICES, KOKORO_DEFAULT_VOICE_ID, kokoroVoiceId } from '../shared/kokoroVoices.ts';
import { PHONON_VOICES, PHONON_VOICES_REVISION, phononVoiceUrl } from '../shared/phononVoices.ts';
import {
  POCKET_MODEL_ID, POCKET_LANGUAGES, POCKET_VOICES, POCKET_DEFAULT_VOICES, pocketVoiceAsset, pocketVoiceId, pocketSupportsPlatform, isPocketLanguage,
} from '../shared/pocketTts.ts';
import { resolveTtsLanguage, detectTtsLanguage } from '../shared/ttsLanguage.ts';
import * as oauth from '../shared/huggingFaceOAuth.ts';
import pythonManifest from '../runtime/zotero-mcp/manifest.json';

export const STANDALONE_MODEL_IDS = ['kokoro-82m-int8', 'phonon-31m-en', 'phonon-40m-es', POCKET_MODEL_ID];
const models = STANDALONE_MODEL_IDS.map((id) => TTS_MODELS.find((model) => model.id === id)).filter(Boolean);

// Built with esbuild's globalName "NodusTtsShared": a top-level var, so it lands on the
// window in a <script>, and on the target object of Services.scriptloader.loadSubScript.
export const kokoro = { voices: KOKORO_VOICES, defaultVoiceId: KOKORO_DEFAULT_VOICE_ID, voiceId: kokoroVoiceId };
export const phonon = { voices: PHONON_VOICES, revision: PHONON_VOICES_REVISION, voiceUrl: phononVoiceUrl };
export const pocket = {
  modelId: POCKET_MODEL_ID, languages: POCKET_LANGUAGES, voices: POCKET_VOICES, defaultVoices: POCKET_DEFAULT_VOICES,
  voiceAsset: pocketVoiceAsset, voiceId: pocketVoiceId, supportsPlatform: pocketSupportsPlatform, isLanguage: isPocketLanguage,
};
export const language = { resolve: resolveTtsLanguage, detect: detectTtsLanguage };
export { oauth, models };
export const python = { version: pythonManifest.python, build: pythonManifest.pythonBuild, platforms: pythonManifest.platforms };
