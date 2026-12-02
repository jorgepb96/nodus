# Standalone TTS in Nodus for Zotero

Nodus for Zotero can read answers, papers, EPUB books and snapshots aloud without Nodus
Research installed or running. This document describes how, and what is shared with Nodus.

## Scope

- Models: Kokoro 82M int8, Phonon S 31M (English), Phonon 40M (Spanish) and Pocket TTS 6L.
- Voices: the predefined voices of those models only. No voice cloning, no Ming TTS.
- Linked mode is unchanged: with "Linked with Nodus" the voices come from Nodus as before.

## What is shared with Nodus Research

Nothing is reimplemented that Nodus already has in a form the plugin can run:

| Piece | Source of truth | How the plugin gets it |
| --- | --- | --- |
| Model catalogue (assets, sizes, SHA-256, licences, gated flags) | `shared/ttsModels.ts`, `shared/pocketTts.ts` (+ `pocketTtsAssets.json`) | bundled by `scripts/build-zotero-xpi.mjs` into `content/runtime/tts-shared.js` |
| Voice catalogues | `shared/kokoroVoices.ts`, `shared/phononVoices.ts`, `shared/pocketTts.ts` | same bundle |
| Language resolution | `shared/ttsLanguage.ts` | same bundle |
| Hugging Face OAuth (PKCE, token exchange, refresh, callback parsing) | `shared/huggingFaceOAuth.ts` | same bundle, with the plugin's own client metadata and redirect |
| Inference sidecar and backends | `runtime/ming-tts/serve.py`, `backend_kokoro.py`, `backend_phonon.py`, `backend_pocket.py`, `fragment_guard.py` | copied into `content/runtime/tts/` at build time |
| Hash-locked dependencies | `runtime/ming-tts/requirements-{kokoro,phonon,pocket}.lock` | copied with the sidecar |
| Pinned Python | `runtime/zotero-mcp/manifest.json` (python-build-standalone 3.12, per-platform SHA-256) | read from the bundle |

The plugin implements only what is specific to Zotero (Gecko): file I/O (`IOUtils`), processes
(`Subprocess.sys.mjs`), downloads (`fetch` with `Range` resume) and the settings UI. Its logic
follows `electron/tts/install.ts`, `models.ts` and `host.ts` step by step.

## Where things live

Everything goes under the Zotero profile, `<profile>/nodus-zotero-tts/`, never in Nodus
Research's data folder, so neither app can change or delete the other's models:

```
nodus-zotero-tts/
  interpreter/            python-build-standalone 3.12 (downloaded once, verified)
  runtime/<engine>/       one virtual environment per engine (kokoro, phonon, pocket)
  models/<model-id>/      model files + ready.json (written only after every SHA-256 matched)
  voices/<engine>/        voice embeddings downloaded on first use (pinned size and SHA-256)
  live/<job-id>/          WAV fragments of the current narration (deleted after playback)
  logs/sidecar.log
```

## Lifecycle

- The engine service lives in the plugin's bootstrap scope (`Zotero.NodusLocalTTS`), not in the
  sidebar page: closing the sidebar, switching tabs or reopening Settings never stops a download
  or a narration. Settings only observes progress.
- Downloads resume with HTTP `Range` from the `.part` file after a network error or a Zotero
  restart, and a file counts only once its size and SHA-256 match.
- Engines install on first use: Python (if missing), a virtual environment and the locked
  dependencies (`pip --require-hashes --only-binary=:all: --no-deps`), then the sidecar's
  `--self-check`. Nothing touches a system Python.
- One sidecar runs at a time, at low priority, and stops after a few idle minutes and when
  Zotero quits or the plugin is disabled.

## Platforms

| Model | macOS arm64 | macOS x64 | Windows x64 | Linux x64 | Linux arm64, Windows arm64 |
| --- | --- | --- | --- | --- | --- |
| Kokoro 82M | macOS 14+ | no | yes | yes (glibc 2.28+) | no |
| Phonon (en, es) | yes | yes | yes | yes | no |
| Pocket TTS | yes | no | yes | yes | no |

Checked against the wheels the hash locks pin (PyPI, December 2026): the pinned Python
(python-build-standalone) exists for macOS arm64 and x64, Windows x64 and Linux x64 only;
Kokoro's `onnxruntime 1.31` has no Intel-Mac wheel and its Apple-silicon wheel needs macOS 14;
Phonon's `ptts` has wheels everywhere; Pocket follows `pocketSupportsPlatform`. A model the
computer cannot run is shown as unavailable, with the reason, instead of failing at install.

## Hugging Face

Phonon Spanish and Pocket TTS are gated. The user signs in with Hugging Face (no token field):
the plugin opens the authorization page in the browser and receives the code on Zotero's local
server (`http://127.0.0.1:23119/nodus/hf-oauth`). The client is a public PKCE client described
by `oauth/huggingface-zotero-client.json`, published at a fixed tag like Nodus's own client.
The session is stored in Zotero's login manager. A help button explains that each gated model's
terms must be accepted on its Hugging Face page with the same account.
