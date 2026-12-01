// SPDX-License-Identifier: AGPL-3.0-only
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  TTS_MODELS, defaultTtsModelId, ttsBackendForModel, ttsBackendForPlatform, ttsModelsForPlatform,
  PHONON_LANGUAGES,
  type TtsBackend, type TtsEngine, type TtsFragmentEvent, type TtsJobProgress, type TtsLanguage, type TtsRuntimeStatus, type TtsStatus,
} from '@shared/ttsModels';
import { PHONON_VOICES, phononVoiceUrl } from '@shared/phononVoices';
import { POCKET_VOICES, isPocketLanguage, pocketVoiceAsset, pocketVoiceId, type PocketLanguage } from '@shared/pocketTts';
import { downloadVerifiedNodusAsset } from '../ai/nodusLocalAi';
import { clearAudioKey, hasAudioKey, setAudioKey } from '../secrets/secretStore';
import { resolveTtsLanguage } from '@shared/ttsLanguage';
import type { TtsEvent, TtsSpeakRequest, TtsSpeakStarted } from '@shared/api/tts';
import { minimumVoiceTranscriptChars, readWavInfo, type TtsVoiceSaveInput } from '@shared/ttsVoices';
import { getSettings } from '../db/settingsRepo';
import { probeNvidia } from '../ai/nodusLocalAi';
import { saveClipAsync, deleteClip, pruneOrphanScriptorNarration } from '../audio/audioService';
import { audioClipBytesByKind, listExpiredAudioClips, setAudioClipPinned } from '../db/audioClipsRepo';
import { TtsInstaller, type TtsInstalledRuntime } from './install';
import { huggingFaceToken } from './huggingFaceSignIn';
import { TtsModelStore } from './models';
import { TtsEngineHost, type TtsFragment, type TtsVoiceRef } from './host';
import { measurePerf } from '../perf';
import { TtsVoiceLibrary } from './voices';
import { concatWavFiles } from './wavConcat';
import { clipSyncFor, pausesOfWavFile } from './fragmentSync';
import type { Pause } from '@shared/narrationSync';
import { liveFragmentUrl } from './audioUrls';
import { sweepNarrationClips } from './retention';
import {
  directoryBytes, ttsAssetsDir, ttsBundledPythonRoot, ttsBundledVoicesDir, ttsLiveDir, ttsLogPath, ttsModelsDir, ttsRuntimeDir, ttsVoicesDir,
} from './paths';

/**
 * Ties the installer, the model store, the voice library and the sidecar host together for
 * IPC. Events go to every listener (the main window) as small objects; audio itself is served
 * by `nodus-audio://`, never sent over IPC.
 */
export class TtsService {
  readonly installer = new TtsInstaller(ttsRuntimeDir(), ttsAssetsDir(), ttsBundledPythonRoot(), {
    platform: process.platform,
    arch: process.arch,
    hasNvidia: async () => (await probeNvidia())?.detected === true,
  });
  readonly phononInstaller = new TtsInstaller(path.join(ttsRuntimeDir(), 'phonon'), ttsAssetsDir(), ttsBundledPythonRoot(), {
    platform: process.platform, arch: process.arch, hasNvidia: async () => false,
  }, undefined, 'phonon');
  readonly kokoroInstaller = new TtsInstaller(path.join(ttsRuntimeDir(), 'kokoro'), ttsAssetsDir(), ttsBundledPythonRoot(), {
    platform: process.platform, arch: process.arch, hasNvidia: async () => false,
  }, undefined, 'kokoro');
  readonly pocketInstaller = new TtsInstaller(path.join(ttsRuntimeDir(), 'pocket'), ttsAssetsDir(), ttsBundledPythonRoot(), {
    platform: process.platform, arch: process.arch, hasNvidia: async () => false,
  }, undefined, 'pocket');
  readonly voices = new TtsVoiceLibrary(ttsVoicesDir(), ttsBundledVoicesDir());
  readonly host: TtsEngineHost;
  readonly models: TtsModelStore;
  private listeners = new Set<(event: TtsEvent) => void>();
  private runtime: TtsInstalledRuntime | null = null;
  private phononRuntime: TtsInstalledRuntime | null = null;
  private kokoroRuntime: TtsInstalledRuntime | null = null;
  private pocketRuntime: TtsInstalledRuntime | null = null;
  private pocketDownloads = new Map<string, Promise<string>>();
  private install: { phase: string; fraction: number; engine: TtsEngine } | null = null;
  private installError: { engine: TtsEngine; message: string } | undefined;
  private jobs = new Map<string, { progress: TtsJobProgress; started: number }>();

  constructor() {
    this.host = new TtsEngineHost({
      python: async (backend: TtsBackend) => backend === 'phonon'
        ? (this.phononRuntime ??= await this.phononInstaller.installed())?.python ?? null
        : backend === 'kokoro'
          ? (this.kokoroRuntime ??= await this.kokoroInstaller.installed())?.python ?? null
          : backend === 'pocket'
            ? (this.pocketRuntime ??= await this.pocketInstaller.installed())?.python ?? null
            : (this.runtime ??= await this.installer.installed())?.python ?? null,
      backend: (modelId) => ttsBackendForModel(TTS_MODELS.find((model) => model.id === modelId), process.platform, process.arch),
      serveScript: path.join(ttsAssetsDir(), 'serve.py'),
      modelPath: (modelId) => this.models.dir(modelId),
      liveDir: ttsLiveDir(),
      logPath: ttsLogPath(),
      idleMs: () => getSettings().ttsIdleUnloadMin * 60_000,
      onState: () => { void this.emitStatus(); },
    });
    this.models = new TtsModelStore(ttsModelsDir(), (modelId) => this.host.isModelInUse(modelId));
    // Fragments of a previous session can never be resumed; clear them in the background.
    void fs.rm(ttsLiveDir(), { recursive: true, force: true }).catch(() => {});
  }

  onEvent(listener: (event: TtsEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: TtsEvent): void {
    for (const listener of this.listeners) { try { listener(event); } catch { /* a closed window */ } }
  }

  private async emitStatus(): Promise<void> {
    this.emit({ kind: 'status', status: await this.status() });
  }

  selectedModelId(): string {
    const saved = getSettings().ttsModelId;
    const available = ttsModelsForPlatform(process.platform, process.arch);
    return available.some((model) => model.id === saved) ? saved : defaultTtsModelId(process.platform, process.arch);
  }

  private runtimeStatus(engineName: TtsEngine): TtsRuntimeStatus {
    const runtime = engineName === 'phonon' ? this.phononRuntime : engineName === 'kokoro' ? this.kokoroRuntime : engineName === 'pocket' ? this.pocketRuntime : this.runtime;
    const installer = this.installerFor(engineName);
    const install = this.install?.engine === engineName ? this.install : null;
    const error = this.installError?.engine === engineName ? this.installError.message : undefined;
    return {
      engine: engineName,
      backend: engineName === 'ming' ? ttsBackendForPlatform(process.platform, process.arch) : engineName,
      installed: !!runtime,
      installing: installer.busy,
      ...(install ? { phase: install.phase, progress: install.fraction } : {}),
      ...(runtime ? { device: runtime.device, fallbackReason: runtime.fallbackReason } : {}),
      ...(error ? { error } : {}),
    };
  }

  async status(): Promise<TtsStatus> {
    this.runtime ??= await this.installer.installed();
    this.phononRuntime ??= await this.phononInstaller.installed();
    this.kokoroRuntime ??= await this.kokoroInstaller.installed();
    this.pocketRuntime ??= await this.pocketInstaller.installed();
    const engine = this.host.snapshot();
    const supported = ['darwin', 'win32', 'linux'].includes(process.platform) && ['arm64', 'x64'].includes(process.arch);
    return {
      platformSupported: supported,
      runtime: this.runtimeStatus('ming'),
      phononRuntime: this.runtimeStatus('phonon'),
      kokoroRuntime: this.runtimeStatus('kokoro'),
      pocketRuntime: this.runtimeStatus('pocket'),
      models: (await this.models.statuses()).filter((model) => ttsModelsForPlatform(process.platform, process.arch).some((entry) => entry.id === model.id)),
      unsupportedModels: await this.unsupportedModels(),
      engine: { state: engine.state, modelId: engine.modelId, idleUnloadAt: engine.idleUnloadAt, ...(engine.error ? { error: engine.error } : {}) },
    };
  }

  async installRuntime(engineName: TtsEngine = 'ming'): Promise<TtsStatus> {
    this.installError = undefined;
    const installer = this.installerFor(engineName);
    try {
      const runtime = await installer.install((progress) => {
        this.install = { ...progress, engine: engineName };
        this.emit({ kind: 'install', engine: engineName, phase: progress.phase, fraction: progress.fraction });
      });
      if (engineName === 'phonon') this.phononRuntime = runtime;
      else if (engineName === 'kokoro') this.kokoroRuntime = runtime;
      else if (engineName === 'pocket') this.pocketRuntime = runtime;
      else this.runtime = runtime;
    } catch (error) {
      this.installError = { engine: engineName, message: error instanceof Error ? error.message : String(error) };
      throw error;
    } finally {
      this.install = null;
      void this.emitStatus();
    }
    return this.status();
  }

  private installerFor(engine: TtsEngine): TtsInstaller {
    return engine === 'phonon' ? this.phononInstaller : engine === 'kokoro' ? this.kokoroInstaller : engine === 'pocket' ? this.pocketInstaller : this.installer;
  }

  async removeRuntime(engineName: TtsEngine = 'ming'): Promise<TtsStatus> {
    await this.host.unload();
    if (engineName === 'phonon') { await this.phononInstaller.remove(); this.phononRuntime = null; }
    else if (engineName === 'kokoro') { await this.kokoroInstaller.remove(); this.kokoroRuntime = null; }
    else if (engineName === 'pocket') { await this.pocketInstaller.remove(); this.pocketRuntime = null; }
    else { await this.installer.remove(); this.runtime = null; }
    void this.emitStatus();
    return this.status();
  }

  /** Off-platform checkpoints with files on disk (complete or partial), so they can be deleted. */
  private async unsupportedModels() {
    const offered = ttsModelsForPlatform(process.platform, process.arch);
    const found = await Promise.all(TTS_MODELS.filter((model) => !model.unpublished && !offered.some((entry) => entry.id === model.id)).map(async (model) => {
      const bytes = await directoryBytes(this.models.dir(model.id));
      return bytes > 0 ? { ...(await this.models.status(model)), downloadedBytes: bytes } : null;
    }));
    return found.filter((model) => model !== null);
  }

  /** A checkpoint this machine can run; anything else is refused before downloading or loading it. */
  private platformModel(modelId: string) {
    return ttsModelsForPlatform(process.platform, process.arch).find((entry) => entry.id === modelId);
  }

  async downloadModel(modelId: string): Promise<TtsStatus> {
    const model = this.platformModel(modelId);
    if (!model) throw new Error('TTS_MODEL_UNAVAILABLE');
    // CC BY-NC weights are never fetched until the user accepted their terms in Nodus.
    if (model.nonCommercial && !getSettings().ttsAcceptedLicenses.includes(model.id)) throw new Error('TTS_LICENSE_NOT_ACCEPTED');
    const token = model.gated ? await huggingFaceToken() : null;
    if (model.gated && !token) throw new Error('TTS_HF_TOKEN_REQUIRED');
    try {
      await this.models.download(model, (status) => this.emit({ kind: 'model', status }), token);
    } finally { void this.emitStatus(); }
    return this.status();
  }

  async deleteModel(modelId: string): Promise<TtsStatus> {
    const model = TTS_MODELS.find((entry) => entry.id === modelId);
    if (!model) throw new Error('TTS_MODEL_UNAVAILABLE');
    await this.models.remove(model);
    void this.emitStatus();
    return this.status();
  }

  async load(modelId = this.selectedModelId()): Promise<TtsStatus> {
    await this.assertModelReady(modelId);
    await this.host.load(modelId);
    return this.status();
  }

  async unload(): Promise<TtsStatus> {
    await this.host.unload();
    return this.status();
  }

  private async assertModelReady(modelId: string): Promise<void> {
    const model = this.platformModel(modelId);
    if (!model) throw new Error('TTS_MODEL_UNAVAILABLE');
    if (!(await this.models.isReady(model))) throw new Error('TTS_MODEL_NOT_DOWNLOADED');
    if (model.engine === 'phonon') {
      this.phononRuntime ??= await this.phononInstaller.installed();
      if (!this.phononRuntime) throw new Error('TTS_RUNTIME_NOT_INSTALLED');
      return;
    }
    if (model.engine === 'kokoro') {
      this.kokoroRuntime ??= await this.kokoroInstaller.installed();
      if (!this.kokoroRuntime) throw new Error('TTS_RUNTIME_NOT_INSTALLED');
      return;
    }
    if (model.engine === 'pocket') {
      this.pocketRuntime ??= await this.pocketInstaller.installed();
      if (!this.pocketRuntime) throw new Error('TTS_RUNTIME_NOT_INSTALLED');
      return;
    }
    this.runtime ??= await this.installer.installed();
    if (!this.runtime) throw new Error('TTS_RUNTIME_NOT_INSTALLED');
  }

  /**
   * Resolves the checkpoint, voice and language of a request. `request.modelId` lets a
   * background job (a podcast) pick its own engine without touching the user's saved
   * narration model; an unknown or unready model is refused rather than silently swapped.
   */
  private async prepareSynthesis(request: TtsSpeakRequest) {
    const text = String(request.text ?? '').trim();
    if (!text) throw new Error('TTS_EMPTY_TEXT');
    const settings = getSettings();
    if (request.modelId && !this.platformModel(request.modelId)) throw new Error('TTS_MODEL_UNAVAILABLE');
    const modelId = request.modelId || this.selectedModelId();
    await this.assertModelReady(modelId);
    const model = TTS_MODELS.find((entry) => entry.id === modelId)!;
    const phonon = model.engine === 'phonon';
    const kokoro = model.engine === 'kokoro';
    const pocket = model.engine === 'pocket';
    const voiceId = request.voiceId || (phonon ? settings.ttsPhononVoiceId : kokoro ? settings.ttsKokoroVoiceId : pocket ? settings.ttsPocketVoiceId : settings.ttsVoiceId);
    if (phonon !== voiceId.startsWith('phonon:') || kokoro !== voiceId.startsWith('kokoro:') || (!pocket && voiceId.startsWith('pocket:')) || (pocket && voiceId.startsWith('ming:'))) throw new Error('TTS_VOICE_ENGINE_MISMATCH');
    const official = pocket && voiceId.startsWith('pocket:') ? POCKET_VOICES.find((voice) => pocketVoiceId(voice.id) === voiceId) : undefined;
    if (pocket && voiceId.startsWith('pocket:') && !official) throw new Error('TTS_VOICE_NOT_FOUND');
    const resolved = official ? { ref: null, language: official.language } : phonon ? await this.phononVoice(voiceId) : await this.voices.resolve(voiceId);
    const voiceLanguage = resolved.language;
    const detected = resolveTtsLanguage(request.language ?? settings.ttsLanguage, text, voiceLanguage);
    // Phonon and Kokoro voices carry a language: the phonemizer and the embedding have to
    // agree with it, so the voice's language wins over text detection. Ming only speaks the
    // languages in its checkpoint.
    const language = phonon
      ? ((PHONON_LANGUAGES as readonly string[]).includes(detected) ? detected : model.languages[0])
      : kokoro
        ? (model.languages.includes(voiceLanguage) ? voiceLanguage : model.languages[0])
        : (model.languages.includes(detected) ? detected : model.languages[0]);
    const ref: TtsVoiceRef = official && isPocketLanguage(language)
      ? { kind: 'embedding', name: official.id, path: await this.pocketVoice(official.id, language) }
      : resolved.ref!;
    if (!pocket && ref.kind === 'clone') {
      const info = readWavInfo(await fs.readFile(ref.wavPath));
      if (ref.text.trim().length < minimumVoiceTranscriptChars(info?.durationS ?? 3)) throw new Error('TTS_VOICE_TRANSCRIPT_TOO_SHORT');
    }
    return { text, model, modelId, voiceId, language, ref };
  }

  /**
   * Synthesises one text and resolves with its fragments in order, without pushing fragment
   * or job events to the window: a background lane (the podcast) owns its own progress. The
   * fragment files live in the live directory for ten minutes, long enough to be joined.
   */
  async synthesize(request: TtsSpeakRequest, signal?: AbortSignal): Promise<{ fragments: TtsFragment[]; language: TtsLanguage; voiceId: string }> {
    signal?.throwIfAborted();
    const { text, modelId, voiceId, language, ref } = await this.prepareSynthesis(request);
    const { jobId, done } = this.host.synth(modelId, { text, voice: ref, language, priority: request.priority ?? 0 });
    const abort = () => this.host.cancel(jobId);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      const result = await done;
      if (result.cancelled || signal?.aborted) throw signal?.reason ?? new Error('TTS_CANCELLED');
      return { fragments: [...result.fragments].sort((a, b) => a.index - b.index), language, voiceId };
    } finally {
      signal?.removeEventListener('abort', abort);
      const dir = path.join(ttsLiveDir(), jobId);
      setTimeout(() => { void fs.rm(dir, { recursive: true, force: true }).catch(() => {}); }, 10 * 60_000).unref?.();
    }
  }

  /**
   * Like synthesize, but hands each fragment over as soon as the engine writes it, so a
   * client (Nodus for Zotero) can start playing the first sentence while the rest is still
   * being generated. Resolves when the job ends; `cancelled` is true when it was stopped.
   */
  async synthesizeStream(
    request: TtsSpeakRequest,
    onFragment: (fragment: TtsFragment) => void,
    signal?: AbortSignal,
    onStart?: (info: { jobId: string; language: TtsLanguage; voiceId: string; modelId: string }) => void,
  ): Promise<{ jobId: string; language: TtsLanguage; voiceId: string; modelId: string; cancelled: boolean }> {
    signal?.throwIfAborted();
    const { text, modelId, voiceId, language, ref } = await this.prepareSynthesis(request);
    const { jobId, done } = this.host.synth(modelId, { text, voice: ref, language, priority: request.priority ?? 0 }, { onFragment });
    onStart?.({ jobId, language, voiceId, modelId });
    const abort = () => this.host.cancel(jobId);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    try {
      const result = await done;
      return { jobId, language, voiceId, modelId, cancelled: result.cancelled || !!signal?.aborted };
    } finally {
      signal?.removeEventListener('abort', abort);
      const dir = path.join(ttsLiveDir(), jobId);
      setTimeout(() => { void fs.rm(dir, { recursive: true, force: true }).catch(() => {}); }, 10 * 60_000).unref?.();
    }
  }

  async speak(request: TtsSpeakRequest): Promise<TtsSpeakStarted> {
    const { text, model, modelId, voiceId, language, ref } = await this.prepareSynthesis(request);
    const started = Date.now();
    // Each fragment's silences are read from its WAV before it is announced, in order, so the
    // renderer gets text and pauses together and the clip saved at the end has every one.
    const pausesByPath = new Map<string, Pause[]>();
    let announced: Promise<void> = Promise.resolve();
    const { jobId, done } = this.host.synth(modelId, { text, voice: ref, language, priority: request.priority ?? 0 }, {
      onStart: (id) => this.progress(id, { state: 'generating' }),
      onFragment: (fragment) => {
        const pauses = pausesOfWavFile(fragment.path);
        announced = announced.then(async () => {
          const found = await pauses;
          pausesByPath.set(fragment.path, found);
          const event: TtsFragmentEvent = {
            jobId: fragment.jobId, index: fragment.index, total: fragment.total, url: liveFragmentUrl(fragment.jobId, fragment.path),
            durationS: fragment.durationS, genS: fragment.genS, text: fragment.text, pauses: found,
          };
          this.emit({ kind: 'fragment', fragment: event });
        }).catch(() => {});
        const job = this.jobs.get(fragment.jobId);
        const finished = fragment.index + 1;
        const audioS = (job?.progress.audioS ?? 0) + fragment.durationS;
        const genS = (job?.progress.genS ?? 0) + fragment.genS;
        const rtf = audioS > 0 ? genS / audioS : null;
        // Remaining time: fragments left × mean generation time per fragment so far.
        const etaS = ((fragment.total - finished) * genS) / finished;
        this.progress(fragment.jobId, { done: finished, total: fragment.total, audioS, genS, rtf, etaS, state: 'generating' });
      },
    });
    this.jobs.set(jobId, { started, progress: { jobId, done: 0, total: 0, audioS: 0, genS: 0, rtf: null, etaS: null, state: 'queued' } });
    void done.then(async (result) => {
      await announced;
      if (result.cancelled) { this.progress(jobId, { state: 'cancelled' }); return; }
      let clip;
      if (request.save && result.fragments.length) {
        const fragments = result.fragments.sort((a, b) => a.index - b.index);
        const paths = fragments.map((fragment) => fragment.path);
        const bytes = await measurePerf('tts-concat', { nodusId: request.save.id }, () => concatWavFiles(paths), { fragments: paths.length });
        const sync = clipSyncFor(fragments.map((fragment) => ({ durationS: fragment.durationS, text: fragment.text, pauses: pausesByPath.get(fragment.path) ?? [] })));
        clip = await measurePerf('tts-save-clip', { nodusId: request.save.id }, () => saveClipAsync(request.save!.kind, request.save!.id, {
          segmentIndex: request.save!.segmentIndex, segmentLabel: request.save!.segmentLabel,
          provider: model.engine, voice: voiceId, language, modelId, bytes, sync,
        }), { bytes: bytes.length });
      }
      this.progress(jobId, { state: 'done', etaS: 0 }, clip);
    }, (error) => {
      this.progress(jobId, { state: 'error', error: error instanceof Error ? error.message : String(error) });
    }).finally(() => {
      this.jobs.delete(jobId);
      // Live fragments outlive the job briefly so playback that is still reading them finishes.
      const dir = path.join(ttsLiveDir(), jobId);
      setTimeout(() => { void fs.rm(dir, { recursive: true, force: true }).catch(() => {}); }, 10 * 60_000).unref?.();
    });
    return { jobId, language, voiceId };
  }

  cancel(jobId: string): void {
    this.host.cancel(jobId);
  }

  private progress(jobId: string, patch: Partial<TtsJobProgress>, clip?: import('@shared/types').AudioClip): void {
    const job = this.jobs.get(jobId);
    const progress: TtsJobProgress = { ...(job?.progress ?? { jobId, done: 0, total: 0, audioS: 0, genS: 0, rtf: null, etaS: null, state: 'queued' }), ...patch };
    if (job) job.progress = progress;
    this.emit({ kind: 'job', progress, ...(clip ? { clip } : {}) });
  }

  async saveVoice(input: TtsVoiceSaveInput) { return this.voices.save(input); }

  async downloadVoice(voiceId: string): Promise<void> {
    const voice = POCKET_VOICES.find((entry) => pocketVoiceId(entry.id) === voiceId);
    if (!voice) throw new Error('TTS_VOICE_NOT_FOUND');
    await this.pocketVoice(voice.id, voice.language);
  }

  /** The downloader owns network access. Pocket only receives local, verified safetensors. */
  private async pocketVoice(name: string, language: PocketLanguage): Promise<string> {
    const asset = pocketVoiceAsset(name, language);
    if (!asset) throw new Error('TTS_VOICE_NOT_FOUND');
    const bundled = this.voices.pocketDefaultPath(name, language);
    if (await fs.stat(bundled).then((stat) => stat.size === asset.bytes).catch(() => false)) return bundled;
    const file = this.voices.pocketPath(name, language);
    const active = this.pocketDownloads.get(file);
    if (active) return active;
    const download = downloadVerifiedNodusAsset(asset.url, file, asset.bytes, asset.sha256, () => {}).then(() => file)
      .finally(() => { this.pocketDownloads.delete(file); });
    this.pocketDownloads.set(file, download);
    return download;
  }

  /** A Phonon catalogue voice, downloaded on first use (pinned revision, size and SHA-256). */
  private async phononVoice(voiceId: string): Promise<{ ref: TtsVoiceRef; language: import('@shared/ttsModels').TtsLanguage }> {
    const voice = PHONON_VOICES.find((entry) => `phonon:${entry.id}` === voiceId);
    if (!voice) throw new Error('TTS_VOICE_NOT_FOUND');
    const file = path.join(ttsVoicesDir(), 'phonon', `${voice.id}.safetensors`);
    await downloadVerifiedNodusAsset(phononVoiceUrl(voice), file, voice.bytes, voice.sha256, () => {});
    return { ref: { kind: 'embedding', name: voice.id, path: file }, language: voice.language };
  }

  setHuggingFaceToken(token: string): boolean {
    if (token.trim()) setAudioKey('huggingface', token.trim()); else clearAudioKey('huggingface');
    return hasAudioKey('huggingface');
  }

  hasHuggingFaceToken(): boolean { return hasAudioKey('huggingface'); }

  pinClip(clipId: string, pinned: boolean): void { setAudioClipPinned(clipId, pinned); }

  async sweepNow(): Promise<number> {
    const orphans = pruneOrphanScriptorNarration();
    return orphans + await sweepNarrationClips(getSettings().ttsRetention, {
      listExpired: (kind, cutoff, limit) => listExpiredAudioClips(kind, cutoff, limit),
      remove: (id) => deleteClip(id),
    });
  }

  async diskUsage() {
    const [voices, runtime, models] = await Promise.all([directoryBytes(ttsVoicesDir()), directoryBytes(ttsRuntimeDir()), directoryBytes(ttsModelsDir())]);
    return { clips: audioClipBytesByKind(), voices, runtime, models };
  }

  killSync(): void {
    this.host.killSync();
  }
}

let service: TtsService | null = null;
export function ttsService(): TtsService {
  return (service ??= new TtsService());
}
/** For quit paths: only kills a sidecar that was actually started. */
export function killTtsSync(): void {
  service?.killSync();
}
