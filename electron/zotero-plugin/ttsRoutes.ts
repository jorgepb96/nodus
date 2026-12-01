// SPDX-License-Identifier: AGPL-3.0-only
// Voice routes for Nodus for Zotero. The plugin reads answers and papers aloud with the
// narration models already installed in Nodus (Settings → Narration); nothing is
// downloaded from here. GET /api/z/tts/status lists what can be used now; POST
// /api/z/tts/stream speaks one text and streams each generated fragment as NDJSON
// (16-bit PCM WAV, base64), so playback starts with the first sentence. Closing the
// connection cancels the job.
import fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { TTS_LANGUAGES, isTtsLanguage, ttsModelsForPlatform } from '@shared/ttsModels';
import { getSettings } from '../db/settingsRepo';
import { ttsService } from '../tts/service';
import { buildZoteroTtsCatalog, wavToPcm16, zoteroSpeechText, type ZoteroTtsCatalog, type ZoteroTtsSettings } from './ttsCore';

type SendJson = (res: ServerResponse, statusCode: number, body: unknown) => void;

export async function zoteroTtsCatalog(): Promise<ZoteroTtsCatalog> {
  const service = ttsService();
  const [status, voices] = await Promise.all([service.status(), service.voices.list()]);
  return buildZoteroTtsCatalog({
    status,
    platformModels: ttsModelsForPlatform(process.platform, process.arch),
    voices,
    languages: TTS_LANGUAGES,
    settings: getSettings() as unknown as ZoteroTtsSettings,
  });
}

export async function handleZoteroTtsStatus(res: ServerResponse, sendJson: SendJson): Promise<void> {
  sendJson(res, 200, await zoteroTtsCatalog());
}

export async function handleZoteroTtsStream(req: IncomingMessage, res: ServerResponse, body: Record<string, unknown>, sendJson: SendJson): Promise<void> {
  const text = zoteroSpeechText(String(body.text ?? ''), body.kind === 'plain' ? 'plain' : 'markdown');
  if (!text) { sendJson(res, 400, { error: 'TTS_EMPTY_TEXT' }); return; }
  const catalog = await zoteroTtsCatalog();
  if (!catalog.available) { sendJson(res, 409, { error: catalog.reason === 'platform' ? 'TTS_PLATFORM_UNSUPPORTED' : 'TTS_NO_MODEL' }); return; }
  const requestedModel = typeof body.modelId === 'string' ? catalog.models.find((model) => model.id === body.modelId) : undefined;
  const model = requestedModel ?? catalog.models.find((entry) => entry.id === catalog.defaults.modelId) ?? catalog.models[0];
  // A voice from another engine is refused by the service; fall back to the engine's saved one.
  const requestedVoice = typeof body.voiceId === 'string' ? catalog.voices.find((voice) => voice.id === body.voiceId && voice.engines.includes(model.engine)) : undefined;
  const savedVoice = catalog.defaults.voices[model.engine];
  const voiceId = requestedVoice?.id ?? (savedVoice && catalog.voices.some((voice) => voice.id === savedVoice && voice.engines.includes(model.engine)) ? savedVoice : undefined)
    ?? catalog.voices.find((voice) => voice.engines.includes(model.engine))?.id;
  const language = typeof body.language === 'string' && (body.language === 'auto' || isTtsLanguage(body.language)) ? body.language : undefined;

  const controller = new AbortController();
  // The client stopped listening (closed the stream): cancel the generation in Nodus.
  res.on('close', () => { if (!res.writableFinished) controller.abort(); });
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  const write = (event: Record<string, unknown>) => { if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify(event) + '\n'); };
  // Fragments are read and sent strictly in order.
  let sent: Promise<void> = Promise.resolve();
  try {
    const result = await ttsService().synthesizeStream(
      { text, modelId: model.id, ...(voiceId ? { voiceId } : {}), ...(language ? { language: language as never } : {}), priority: 5 },
      (fragment) => {
        sent = sent.then(async () => {
          if (controller.signal.aborted) return;
          const wav = wavToPcm16(await fs.readFile(fragment.path));
          write({ type: 'fragment', index: fragment.index, total: fragment.total, durationS: fragment.durationS, text: fragment.text, audio: Buffer.from(wav).toString('base64') });
        }).catch((error) => write({ type: 'error', error: error instanceof Error ? error.message : String(error) }));
      },
      controller.signal,
      (info) => write({ type: 'start', jobId: info.jobId, modelId: info.modelId, voiceId: info.voiceId, language: info.language, chars: text.length }),
    );
    await sent;
    write(result.cancelled ? { type: 'cancelled' } : { type: 'done' });
  } catch (error) {
    await sent;
    write({ type: 'error', error: error instanceof Error ? error.message : String(error) });
  } finally {
    if (!res.writableEnded) res.end();
  }
}
