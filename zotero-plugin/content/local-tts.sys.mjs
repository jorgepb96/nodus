// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Standalone voices for Nodus for Zotero: Kokoro, Phonon (English, Spanish) and Pocket TTS,
// run on this computer without Nodus Research. See docs/zotero-standalone-tts.md.
//
// This module lives for the whole Zotero session (like evidence-db.sys.mjs), not in the
// sidebar page, so closing the sidebar or reopening Settings never stops a download, an
// install or a narration. The sidebar only observes it (LocalTTS.onChange).
//
// It follows Nodus Research step by step and reuses its parts:
//  - catalogues, voices, language rules and Hugging Face OAuth helpers come from
//    content/runtime/tts-shared.js, bundled from Nodus's shared/ modules at build time;
//  - inference runs in Nodus's own Python sidecar (content/runtime/tts/serve.py and its
//    backends), installed like electron/tts/install.ts does: pinned python-build-standalone,
//    one virtual environment per engine, hash-locked wheels, then the sidecar's --self-check;
//  - the JSON-lines protocol (ready, load/warm, synth/fragment/done, cancel) is the one
//    electron/tts/host.ts speaks.
// Everything lives under <profile>/nodus-zotero-tts/, never in Nodus Research's folder.

const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");
const { Subprocess } = ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs");
const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
const { setTimeout, clearTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");

const SIDECAR_FILES = ["serve.py", "ming_text.py", "fragment_guard.py", "prompt_audio.py", "backend_kokoro.py", "backend_phonon.py", "backend_pocket.py"];
const ENGINES = ["kokoro", "phonon", "pocket"];
const PIP_TIMEOUT_MS = { kokoro: 600_000, phonon: 300_000, pocket: 1_200_000 };
const EXTRA_INDEX = { pocket: "https://download.pytorch.org/whl/cpu" };
const IDLE_STOP_MS = 5 * 60_000;
const HF_SESSION_REALM = "Nodus for Zotero Hugging Face";

// ───────────────────────────── shared catalogue (bundled from Nodus)
let shared = null;
function S() {
  if (!shared) {
    const scope = {};
    // Never the script cache: after an update it could still hold the previous catalogue.
    Services.scriptloader.loadSubScriptWithOptions("chrome://nodus/content/runtime/tts-shared.js", { target: scope, ignoreCache: true });
    shared = scope.NodusTtsShared;
  }
  return shared;
}

// ───────────────────────────── platform and paths
export function platformKey() {
  const os = Services.appinfo.OS === "Darwin" ? "darwin" : Services.appinfo.OS === "WINNT" ? "win32" : "linux";
  const abi = String(Services.appinfo.XPCOMABI || "");
  const arch = /^(aarch64|arm64)/i.test(abi) ? "arm64" : /^(x86_64|x64|amd64)/i.test(abi) ? "x64" : abi.split("-")[0] || "unknown";
  return { os, arch, key: os + "-" + arch };
}
const P = {
  root: () => PathUtils.join(PathUtils.profileDir, "nodus-zotero-tts"),
  interpreter: () => PathUtils.join(P.root(), "interpreter"),
  runtime: (engine) => PathUtils.join(P.root(), "runtime", engine),
  models: (id) => PathUtils.join(P.root(), "models", id),
  voices: (engine) => PathUtils.join(P.root(), "voices", engine),
  live: () => PathUtils.join(P.root(), "live"),
  sidecar: () => PathUtils.join(P.root(), "sidecar"),
  log: () => PathUtils.join(P.root(), "logs", "sidecar.log"),
};
const isWin = () => platformKey().os === "win32";
const pythonIn = (envRoot) => PathUtils.join(envRoot, ...(isWin() ? ["Scripts", "python.exe"] : ["bin", "python"]));
const basePythonIn = (root) => PathUtils.join(root, "python", ...(isWin() ? ["python.exe"] : ["bin", "python3"]));

// Darwin kernel major version (23 = macOS 14).
function darwinMajor() { try { return parseInt(Services.sysinfo.getProperty("version"), 10) || 0; } catch (e) { return 0; } }
// Why a model cannot run on this computer ("" when it can). Checked against the wheels
// the hash locks pin (PyPI, 2026-12): the pinned Python exists for macOS arm64/x64,
// Windows x64 and Linux x64; Kokoro's onnxruntime 1.31 has no Intel-Mac wheel and needs
// macOS 14 on Apple silicon; Phonon (ptts) runs everywhere Python does; Pocket follows
// pocketSupportsPlatform.
export function unsupportedReason(model) {
  const { os, arch, key } = platformKey();
  if (!S().python.platforms[key]) return "platform";
  if (model.engine === "pocket" && !S().pocket.supportsPlatform(os, arch)) return "platform";
  if (model.engine === "kokoro" && os === "darwin" && arch !== "arm64") return "platform";
  if (model.engine === "kokoro" && os === "darwin" && darwinMajor() && darwinMajor() < 23) return "os-version";
  return "";
}

// ───────────────────────────── small helpers
// A catalogue file name can have folders ("languages/spanish/model.safetensors", Pocket TTS).
// Gecko's PathUtils.join accepts one component per argument and throws on a "/", so the
// relative name is split; ".." or an absolute name never leaves the base folder.
function assetPath(base, file) {
  const parts = String(file || "").split(/[\\/]+/).filter(Boolean);
  if (!parts.length || parts.some((part) => part === "." || part === "..")) throw new Error("TTS_INTEGRITY_FAILED");
  return PathUtils.join(base, ...parts);
}
function uid() { return Services.uuid.generateUUID().toString().replace(/[{}]/g, ""); }
async function exists(path) { try { return await IOUtils.exists(path); } catch (e) { return false; } }
async function fileSize(path) { try { return (await IOUtils.stat(path)).size; } catch (e) { return -1; } }
async function dirSize(path) {
  let total = 0;
  try {
    for (const child of await IOUtils.getChildren(path)) {
      const st = await IOUtils.stat(child).catch(() => null);
      if (!st) continue;
      total += st.type === "directory" ? await dirSize(child) : st.size;
    }
  } catch (e) {}
  return total;
}
function hex(binary) { let out = ""; for (let i = 0; i < binary.length; i++) out += binary.charCodeAt(i).toString(16).padStart(2, "0"); return out; }
// SHA-256 of a file, read in 8 MB chunks so a large model never blocks Zotero.
async function sha256File(path, signal) {
  const hash = Cc["@mozilla.org/security/hash;1"].createInstance(Ci.nsICryptoHash);
  hash.init(Ci.nsICryptoHash.SHA256);
  const size = await fileSize(path);
  const CHUNK = 8 * 1024 * 1024;
  for (let offset = 0; offset < size; offset += CHUNK) {
    if (signal && signal.aborted) throw new Error("TTS_CANCELLED");
    const bytes = await IOUtils.read(path, { offset, maxBytes: Math.min(CHUNK, size - offset) });
    hash.update(bytes, bytes.length);
  }
  return hex(hash.finish(false));
}
function sha256Text(text) {
  const hash = Cc["@mozilla.org/security/hash;1"].createInstance(Ci.nsICryptoHash);
  hash.init(Ci.nsICryptoHash.SHA256);
  const bytes = new TextEncoder().encode(text);
  hash.update(bytes, bytes.length);
  return hex(hash.finish(false));
}

// A minimal environment: no user PYTHON* variables can redirect imports into the sidecar.
function scrubbedEnv() {
  const env = {};
  for (const name of ["PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "SystemRoot", "WINDIR", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "COMSPEC", "PATHEXT", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE"]) {
    try { if (Services.env.exists(name)) env[name] = Services.env.get(name); } catch (e) {}
  }
  Object.assign(env, { PYTHONNOUSERSITE: "1", PYTHONDONTWRITEBYTECODE: "1", PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8", PIP_DISABLE_PIP_VERSION_CHECK: "1", PIP_NO_INPUT: "1" });
  return env;
}
// Run a command to completion. Rejects with TTS_PROCESS_FAILED (stderr tail) on a non-zero exit.
async function run(command, args, { timeoutMs = 300_000, signal, workdir } = {}) {
  const proc = await Subprocess.call({ command, arguments: args, environment: scrubbedEnv(), environmentAppend: false, workdir, stderr: "pipe" });
  let out = "", err = "", killed = false;
  const kill = () => { killed = true; try { proc.kill(); } catch (e) {} };
  const timer = setTimeout(kill, timeoutMs);
  if (signal) signal.addEventListener("abort", kill, { once: true });
  const pump = async (pipe, add) => { for (;;) { const chunk = await pipe.readString().catch(() => ""); if (!chunk) break; add(chunk); } };
  await Promise.all([pump(proc.stdout, (c) => { out += c; if (out.length > 4e6) out = out.slice(-2e6); }), pump(proc.stderr, (c) => { err += c; if (err.length > 2e5) err = err.slice(-1e5); })]);
  const { exitCode } = await proc.wait();
  clearTimeout(timer);
  if (signal) signal.removeEventListener("abort", kill);
  if (signal && signal.aborted) throw new Error("TTS_CANCELLED");
  if (killed) throw new Error("TTS_PROCESS_TIMEOUT");
  if (exitCode !== 0) throw new Error("TTS_PROCESS_FAILED: " + (err || out).trim().split(/\r?\n/).slice(-6).join(" | ").slice(0, 600));
  return out;
}
async function logLine(text) {
  try {
    await IOUtils.makeDirectory(PathUtils.parent(P.log()), { createAncestors: true, ignoreExisting: true });
    await IOUtils.writeUTF8(P.log(), new Date().toISOString() + " " + String(text).replace(/\s+$/, "") + "\n", { mode: "appendOrCreate" });
  } catch (e) {}
}

// ───────────────────────────── events
const listeners = new Set();
const state = { downloads: new Map(), installs: new Map(), engine: { state: "idle", modelId: null, error: "" } };
function emit(event) { for (const fn of listeners) { try { fn(event); } catch (e) {} } }

// ───────────────────────────── downloads (Firefox's download service: resumable, window-independent)
// One verified file: kept when its size (and SHA-256, if pinned) already match; otherwise
// downloaded to <file>.part, resumed after a network error, then verified.
async function downloadFile(asset, target, { token, signal, onBytes }) {
  if ((await fileSize(target)) === asset.bytes && (!asset.sha256 || (await sha256File(target, signal)) === asset.sha256)) { onBytes(asset.bytes, true); return; }
  await IOUtils.makeDirectory(PathUtils.parent(target), { createAncestors: true, ignoreExisting: true });
  const download = await Downloads.createDownload({
    source: {
      url: asset.url,
      adjustChannel: token ? async (channel) => { try { channel.QueryInterface(Ci.nsIHttpChannel).setRequestHeader("Authorization", "Bearer " + token, false); } catch (e) {} } : undefined,
    },
    target: { path: target, partFilePath: target + ".part" },
  });
  download.tryToKeepPartialData = true;
  const abort = () => { download.cancel().catch(() => {}); };
  if (signal) signal.addEventListener("abort", abort, { once: true });
  download.onchange = () => onBytes(Number(download.currentBytes) || 0, false);
  let attempts = 0;
  try {
    for (;;) {
      try { await download.start(); break; }
      catch (error) {
        if (signal && signal.aborted) throw new Error("TTS_CANCELLED");
        // A dropped connection resumes from the partial file, up to three times.
        if (++attempts > 3 || !(error && error.becauseSourceFailed)) throw new Error("TTS_DOWNLOAD_FAILED");
        await new Promise((r) => setTimeout(r, 1500 * attempts));
      }
    }
  } finally {
    if (signal) signal.removeEventListener("abort", abort);
    if (signal && signal.aborted) { try { await download.removePartialData(); } catch (e) {} }
    try { await download.finalize(false); } catch (e) {}
  }
  const size = await fileSize(target);
  if (size !== asset.bytes) { await IOUtils.remove(target).catch(() => {}); throw new Error("TTS_INTEGRITY_FAILED"); }
  if (asset.sha256 && (await sha256File(target, signal)) !== asset.sha256) { await IOUtils.remove(target).catch(() => {}); throw new Error("TTS_INTEGRITY_FAILED"); }
}
// Hugging Face answers 401 to a token it rejects and 403 to an account without access to a
// gated repository (its terms not accepted yet): checked before any byte is downloaded.
async function checkAccess(url, token) {
  try {
    const xhr = await Zotero.HTTP.request("HEAD", url, { headers: token ? { Authorization: "Bearer " + token } : {}, successCodes: false, timeout: 20_000 });
    if (xhr.status === 401) throw new Error(token ? "TTS_HF_TOKEN_INVALID" : "TTS_HF_TOKEN_REQUIRED");
    if (xhr.status === 403) throw new Error("TTS_HF_ACCESS_DENIED");
  } catch (error) {
    if (/^TTS_HF_/.test(error && error.message)) throw error;
  }
}

// ───────────────────────────── models
function model(id) { const m = S().models.find((entry) => entry.id === id); if (!m) throw new Error("TTS_MODEL_UNAVAILABLE"); return m; }
const modelBytes = (m) => m.assets.reduce((n, a) => n + (Number(a.bytes) || 0), 0);
const readyEntry = (asset) => asset.file + ":" + (asset.sha256 || asset.bytes);
async function modelReady(m) {
  try {
    const marker = JSON.parse(await IOUtils.readUTF8(PathUtils.join(P.models(m.id), "ready.json")));
    return m.assets.every((a) => Array.isArray(marker.files) && marker.files.includes(readyEntry(a)));
  } catch (e) { return false; }
}
async function modelStatus(m) {
  const reason = unsupportedReason(m);
  const job = state.downloads.get(m.id);
  const total = modelBytes(m);
  const installed = !job && (await modelReady(m));
  const engineReady = !!(await engineInstalled(m.engine));
  const install = state.installs.get(m.engine) || null;
  const partial = !installed && !job && (await hasPartial(m));
  return {
    id: m.id, label: m.label, engine: m.engine, languages: [...m.languages], gated: !!m.gated, nonCommercial: !!m.nonCommercial,
    description: m.description || "", sourceUrl: m.sourceUrl || "", licenseLabel: m.licenseLabel || "", licenseUrl: m.licenseUrl || "",
    supported: !reason, reason, installed, partial, engineReady,
    downloading: !!job, phase: job ? job.phase : install ? "engine" : "", installPhase: install ? install.phase : "",
    downloadedBytes: job ? job.done : installed ? total : 0, totalBytes: total,
    progress: job ? (total ? Math.min(1, job.done / total) : 0) : installed ? 1 : 0,
    installProgress: install ? install.fraction : 0,
    diskBytes: await dirSize(P.models(m.id)),
    error: (job && job.error) || "",
  };
}
async function hasPartial(m) {
  for (const a of m.assets) if (await exists(assetPath(P.models(m.id), a.file + ".part"))) return true;
  return (await dirSize(P.models(m.id))) > 0;
}

// Download a model, then install its engine if needed. Runs in this module: closing the
// sidebar or Settings never stops it.
async function downloadModel(id) {
  const m = model(id);
  if (unsupportedReason(m)) throw new Error("TTS_PLATFORM_UNSUPPORTED");
  if (state.downloads.has(id)) return state.downloads.get(id).promise;
  const job = { controller: new AbortController(), done: 0, phase: "download", error: "", promise: null };
  state.downloads.set(id, job);
  const total = modelBytes(m);
  let last = 0;
  const notify = (force) => { const now = Date.now(); if (force || now - last > 250) { last = now; emit({ kind: "model", id, phase: job.phase, done: job.done, total }); } };
  job.promise = (async () => {
    try {
      const token = m.gated ? await HF.token() : null;
      if (m.gated && !token) throw new Error("TTS_HF_TOKEN_REQUIRED");
      if (m.gated) await checkAccess(m.assets[0].url, token);
      const dir = P.models(id);
      await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });
      let before = 0;
      for (const asset of m.assets) {
        await downloadFile(asset, assetPath(dir, asset.file), {
          token, signal: job.controller.signal,
          onBytes: (bytes) => { job.done = before + Math.min(bytes, asset.bytes); notify(false); },
        });
        before += asset.bytes; job.done = before; notify(true);
      }
      await IOUtils.writeUTF8(PathUtils.join(dir, "ready.json"), JSON.stringify({ files: m.assets.map(readyEntry), at: Date.now() }));
      job.phase = "engine"; notify(true);
      await installEngine(m.engine);
      job.phase = "ready"; notify(true);
    } catch (error) {
      job.error = String((error && error.message) || error);
      throw error;
    } finally {
      state.downloads.delete(id);
      emit({ kind: "model", id, phase: job.error ? "error" : "ready", error: job.error });
    }
  })();
  return job.promise;
}
function cancelModel(id) {
  const job = state.downloads.get(id);
  if (job) job.controller.abort();
  const install = state.installs.get(model(id).engine);
  if (install) install.controller.abort();
}
// Re-hash every file; a file that no longer matches is removed and ready.json withdrawn, so
// Repair (downloadModel) fetches only what is missing.
async function verifyModel(id) {
  const m = model(id);
  const dir = P.models(id);
  const bad = [];
  for (const a of m.assets) {
    const file = assetPath(dir, a.file);
    const ok = (await fileSize(file)) === a.bytes && (!a.sha256 || (await sha256File(file)) === a.sha256);
    if (!ok) { bad.push(a.file); await IOUtils.remove(file).catch(() => {}); }
  }
  if (bad.length) await IOUtils.remove(PathUtils.join(dir, "ready.json")).catch(() => {});
  const engineOk = await engineSelfCheck(m.engine).catch(() => false);
  emit({ kind: "model", id, phase: "verified" });
  return { ok: !bad.length && engineOk, badFiles: bad, engineOk };
}
async function removeModel(id) {
  cancelModel(id);
  if (host.modelId === id) await host.stop();
  await IOUtils.remove(P.models(id), { recursive: true, ignoreAbsent: true });
  emit({ kind: "model", id, phase: "removed" });
}

// ───────────────────────────── engines (Python environments)
async function engineInstalled(engine) {
  try {
    const value = JSON.parse(await IOUtils.readUTF8(PathUtils.join(P.runtime(engine), "installed.json")));
    if (!value.python || !(await exists(value.python))) return null;
    return value;
  } catch (e) { return null; }
}
// The sidecar files of this plugin version, copied out of the XPI so Python can run them.
let pluginVersion = "";
async function sidecarDir() {
  const version = pluginVersion;
  const dir = P.sidecar();
  const stamp = PathUtils.join(dir, "files.json");
  const wanted = [];
  for (const name of [...SIDECAR_FILES, ...ENGINES.map((e) => "requirements-" + e + ".lock")]) {
    const text = await Zotero.File.getContentsFromURLAsync("chrome://nodus/content/runtime/tts/" + name);
    wanted.push([name, text]);
  }
  const digest = sha256Text(wanted.map(([n, t]) => n + "\0" + t).join("\0") + version);
  try { if (JSON.parse(await IOUtils.readUTF8(stamp)).digest === digest) return dir; } catch (e) {}
  await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });
  for (const [name, text] of wanted) await IOUtils.writeUTF8(PathUtils.join(dir, name), text);
  await IOUtils.writeUTF8(stamp, JSON.stringify({ digest }));
  return dir;
}
function systemTar() {
  if (isWin()) return PathUtils.join(Services.env.get("SystemRoot") || "C:\\Windows", "System32", "tar.exe");
  return null;
}
// Downloads the pinned python-build-standalone 3.12 (SHA-256 from the shared manifest).
async function basePython(signal, progress) {
  const root = P.interpreter();
  if (await exists(basePythonIn(root))) return basePythonIn(root);
  const { key } = platformKey();
  const target = S().python.platforms[key];
  if (!target) throw new Error("TTS_PLATFORM_UNSUPPORTED");
  const staging = PathUtils.join(P.root(), "python-" + uid());
  await IOUtils.makeDirectory(staging, { createAncestors: true });
  try {
    const name = "cpython-" + S().python.version + "+" + S().python.build + "-" + target.triple + "-install_only_stripped.tar.gz";
    const archive = PathUtils.join(staging, "python.tar.gz");
    // Size is not in the manifest: the SHA-256 alone proves the archive.
    const asset = { url: "https://github.com/astral-sh/python-build-standalone/releases/download/" + S().python.build + "/" + encodeURIComponent(name), bytes: -1, sha256: target.sha256 };
    const download = await Downloads.createDownload({ source: { url: asset.url }, target: { path: archive, partFilePath: archive + ".part" } });
    download.tryToKeepPartialData = true;
    download.onchange = () => progress({ phase: "python", fraction: download.totalBytes ? Math.min(0.29, (download.currentBytes / download.totalBytes) * 0.29) : 0.1 });
    const abort = () => { download.cancel().catch(() => {}); };
    if (signal) signal.addEventListener("abort", abort, { once: true });
    try { await download.start(); } finally { if (signal) signal.removeEventListener("abort", abort); try { await download.finalize(true); } catch (e) {} }
    if (signal && signal.aborted) throw new Error("TTS_CANCELLED");
    if ((await sha256File(archive, signal)) !== target.sha256) throw new Error("TTS_INTEGRITY_FAILED");
    const tar = systemTar() || (await Subprocess.pathSearch("tar").catch(() => null)) || "/usr/bin/tar";
    await run(tar, ["-xzf", archive, "-C", staging], { timeoutMs: 300_000, signal });
    await IOUtils.remove(archive).catch(() => {});
    await IOUtils.remove(root, { recursive: true, ignoreAbsent: true });
    await IOUtils.move(staging, root);
    return basePythonIn(root);
  } finally {
    await IOUtils.remove(staging, { recursive: true, ignoreAbsent: true }).catch(() => {});
  }
}
async function engineSelfCheck(engine, python) {
  const rt = python ? { python } : await engineInstalled(engine);
  if (!rt) return false;
  const dir = await sidecarDir();
  const out = await run(rt.python, ["-I", "-B", PathUtils.join(dir, "serve.py"), "--self-check", "--backend", engine], { timeoutMs: 180_000 });
  const line = out.trim().split(/\r?\n/).filter(Boolean).pop() || "";
  const parsed = JSON.parse(line);
  if (!parsed.ok || parsed.backend !== engine) throw new Error("TTS_INSTALL_VERIFY_FAILED");
  return true;
}
// Builds the engine's private environment and publishes it only after the self-check passes.
async function installEngine(engine) {
  const running = state.installs.get(engine);
  if (running) return running.promise;
  const job = { controller: new AbortController(), phase: "checking", fraction: 0, promise: null };
  state.installs.set(engine, job);
  const progress = (ev) => { job.phase = ev.phase; job.fraction = ev.fraction; emit({ kind: "engine", engine, phase: ev.phase, fraction: ev.fraction }); };
  job.promise = (async () => {
    const signal = job.controller.signal;
    const dir = await sidecarDir();
    const lockPath = PathUtils.join(dir, "requirements-" + engine + ".lock");
    const lock = await IOUtils.readUTF8(lockPath);
    const digest = sha256Text(engine + "\0" + lock);
    const previous = await engineInstalled(engine);
    if (previous && previous.digest === digest) {
      try { await engineSelfCheck(engine, previous.python); progress({ phase: "ready", fraction: 1 }); return previous; } catch (e) { /* repair below */ }
    }
    progress({ phase: "python", fraction: 0.02 });
    const base = await basePython(signal, progress);
    progress({ phase: "environment", fraction: 0.3 });
    const root = P.runtime(engine);
    await IOUtils.makeDirectory(root, { createAncestors: true, ignoreExisting: true });
    let staging = PathUtils.join(root, "env-" + uid());
    try {
      await run(base, ["-I", "-m", "venv", staging], { timeoutMs: 300_000, signal });
      const python = pythonIn(staging);
      progress({ phase: "dependencies", fraction: 0.4 });
      const extra = EXTRA_INDEX[engine];
      await run(python, ["-I", "-m", "pip", "--isolated", "install", "--index-url", "https://pypi.org/simple",
        ...(extra ? ["--extra-index-url", extra] : []),
        "--disable-pip-version-check", "--no-input", "--no-cache-dir", "--only-binary=:all:", "--require-hashes", "--no-deps",
        "--timeout", "60", "--retries", "2", "-r", lockPath], { timeoutMs: PIP_TIMEOUT_MS[engine], signal });
      progress({ phase: "verifying", fraction: 0.92 });
      await run(python, ["-I", "-m", "pip", "--isolated", "check"], { timeoutMs: 60_000, signal });
      await engineSelfCheck(engine, python);
      const runtime = { python, digest, engine, at: Date.now() };
      await IOUtils.writeUTF8(PathUtils.join(root, "installed.json"), JSON.stringify(runtime));
      staging = "";
      if (previous && previous.python !== python) await IOUtils.remove(PathUtils.parent(PathUtils.parent(previous.python)), { recursive: true, ignoreAbsent: true }).catch(() => {});
      progress({ phase: "ready", fraction: 1 });
      return runtime;
    } finally {
      if (staging) await IOUtils.remove(staging, { recursive: true, ignoreAbsent: true }).catch(() => {});
    }
  })().catch((error) => {
    const code = String((error && error.message) || error);
    throw new Error(job.controller.signal.aborted ? "TTS_CANCELLED" : code.startsWith("TTS_") ? code : "TTS_INSTALL_FAILED");
  }).finally(() => { state.installs.delete(engine); emit({ kind: "engine", engine, phase: "done" }); });
  return job.promise;
}

// ───────────────────────────── voices
function standaloneVoices() {
  const out = [];
  for (const v of S().kokoro.voices) out.push({ id: S().kokoro.voiceId(v.id), name: v.name || v.id, language: v.language, engines: ["kokoro"], gender: v.gender || "", origin: "kokoro" });
  for (const v of S().phonon.voices) out.push({ id: "phonon:" + v.id, name: v.name || v.id, language: v.language, engines: ["phonon"], gender: v.gender || "", origin: "phonon" });
  for (const v of S().pocket.voices) out.push({ id: S().pocket.voiceId(v.id), name: v.name || v.id, language: v.language, engines: ["pocket"], gender: v.gender || "", origin: "pocket" });
  return out;
}
async function voiceRef(m, voiceId, language) {
  if (m.engine === "kokoro") {
    const id = voiceId.replace(/^kokoro:/, "");
    if (!S().kokoro.voices.some((v) => v.id === id)) throw new Error("TTS_VOICE_NOT_FOUND");
    return { kind: "kokoro", name: id };
  }
  if (m.engine === "phonon") {
    const v = S().phonon.voices.find((entry) => "phonon:" + entry.id === voiceId);
    if (!v) throw new Error("TTS_VOICE_NOT_FOUND");
    const file = PathUtils.join(P.voices("phonon"), v.id + ".safetensors");
    await downloadFile({ url: S().phonon.voiceUrl(v), bytes: v.bytes, sha256: v.sha256 }, file, { onBytes: () => {} });
    return { kind: "embedding", name: v.id, path: file };
  }
  const name = voiceId.replace(/^pocket:/, "");
  const asset = S().pocket.voiceAsset(name, language);
  if (!asset) throw new Error("TTS_VOICE_NOT_FOUND");
  const bundled = assetPath(P.models(m.id), asset.file);
  if ((await fileSize(bundled)) === asset.bytes) return { kind: "embedding", name, path: bundled };
  const file = assetPath(P.voices("pocket"), asset.file);
  await downloadFile(asset, file, { token: await HF.token(), onBytes: () => {} });
  return { kind: "embedding", name, path: file };
}
// Engine-specific language rules, as electron/tts/service.ts.
function pickLanguage(m, voice, setting, text) {
  const detected = S().language.resolve(setting || "auto", text, voice ? voice.language : null);
  if (m.engine === "kokoro") return m.languages.includes(voice && voice.language) ? voice.language : m.languages[0];
  return m.languages.includes(detected) ? detected : m.languages[0];
}

// ───────────────────────────── the sidecar (electron/tts/host.ts protocol)
const host = {
  proc: null, engine: null, modelId: null, buffer: "", waiters: new Map(), job: null, queue: Promise.resolve(), idleTimer: null,
  send(message) { try { this.proc.stdin.write(JSON.stringify(message) + "\n"); } catch (e) {} },
  expect(key, type, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiters.delete(key); reject(new Error("TTS_ENGINE_TIMEOUT")); }, timeoutMs);
      this.waiters.set(key, { type, resolve: (m) => { clearTimeout(timer); resolve(m); }, reject: (e) => { clearTimeout(timer); reject(e); } });
    });
  },
  onLine(line) {
    let message; try { message = JSON.parse(line); } catch (e) { logLine("[stdout] " + line); return; }
    if (!message || typeof message.type !== "string") return;
    if (this.job && this.job.onMessage(message)) return;
    const key = message.type === "ready" ? "__ready__" : String(message.id || "");
    const waiter = this.waiters.get(key);
    if (!waiter) return;
    if (message.type === "error" || message.type === "fatal") { this.waiters.delete(key); waiter.reject(new Error(String(message.message || "TTS_ENGINE_ERROR"))); }
    else if (message.type === waiter.type) { this.waiters.delete(key); waiter.resolve(message); }
  },
  async start(engine) {
    const rt = await engineInstalled(engine);
    if (!rt) throw new Error("TTS_RUNTIME_NOT_INSTALLED");
    const dir = await sidecarDir();
    const nice = !isWin() ? await Subprocess.pathSearch("nice").catch(() => null) : null;
    const command = nice || rt.python;
    const args = [...(nice ? ["-n", "10", rt.python] : []), "-I", "-B", PathUtils.join(dir, "serve.py"), "--backend", engine];
    state.engine = { state: "starting", modelId: null, error: "" }; emit({ kind: "host", ...state.engine });
    const proc = await Subprocess.call({ command, arguments: args, environment: scrubbedEnv(), environmentAppend: false, workdir: dir, stderr: "pipe" });
    this.proc = proc; this.engine = engine; this.modelId = null; this.buffer = "";
    const ready = this.expect("__ready__", "ready", 60_000);
    (async () => {
      for (;;) {
        const chunk = await proc.stdout.readString().catch(() => "");
        if (!chunk) break;
        this.buffer += chunk;
        let nl;
        while ((nl = this.buffer.indexOf("\n")) >= 0) { const line = this.buffer.slice(0, nl).trim(); this.buffer = this.buffer.slice(nl + 1); if (line) this.onLine(line); }
      }
      this.onExit(proc);
    })();
    (async () => { for (;;) { const chunk = await proc.stderr.readString().catch(() => ""); if (!chunk) break; logLine(chunk); } })();
    try { await ready; } catch (error) { await this.stop(); throw error; }
    state.engine = { state: "ready", modelId: null, error: "" }; emit({ kind: "host", ...state.engine });
  },
  onExit(proc) {
    if (this.proc !== proc) return;
    this.proc = null; this.engine = null; this.modelId = null;
    for (const [, w] of this.waiters) w.reject(new Error("TTS_ENGINE_EXITED"));
    this.waiters.clear();
    if (this.job) { this.job.fail(new Error("TTS_ENGINE_EXITED")); this.job = null; }
    state.engine = { state: "idle", modelId: null, error: "" }; emit({ kind: "host", ...state.engine });
  },
  async stop() {
    const proc = this.proc; if (!proc) return;
    // serve.py answers "exit" with "bye" and leaves at once; a hung process is killed.
    this.send({ type: "exit", id: "bye" });
    const killer = setTimeout(() => { try { proc.kill(); } catch (e) {} }, 3000);
    try { await proc.wait(); } catch (e) {}
    clearTimeout(killer);
    this.onExit(proc);
  },
  async ensureModel(m) {
    if (this.proc && this.engine !== m.engine) await this.stop();
    if (!this.proc) await this.start(m.engine);
    if (this.modelId === m.id) return;
    state.engine = { state: "loading", modelId: m.id, error: "" }; emit({ kind: "host", ...state.engine });
    const id = uid();
    const warm = this.expect(id, "warm", 300_000);
    this.send({ type: "load", id, model_path: P.models(m.id), model_id: m.id });
    await warm;
    this.modelId = m.id;
    state.engine = { state: "ready", modelId: m.id, error: "" }; emit({ kind: "host", ...state.engine });
  },
  touch() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => { if (!this.job) this.stop(); }, IDLE_STOP_MS);
  },
  // One job at a time, in order. onFragment gets each WAV as it is written.
  synth(m, request, onFragment, signal) {
    const run = async () => {
      if (signal && signal.aborted) throw new Error("TTS_CANCELLED");
      await this.ensureModel(m);
      const jobId = uid();
      const outDir = PathUtils.join(P.live(), jobId);
      await IOUtils.makeDirectory(outDir, { createAncestors: true, ignoreExisting: true });
      try {
        await new Promise((resolve, reject) => {
          const job = {
            onMessage: (message) => {
              if (message.job_id !== jobId) return false;
              if (message.type === "fragment") {
                const path = String(message.path || "");
                if (!path.startsWith(outDir)) return true;
                job.pending = job.pending.then(async () => {
                  const bytes = await IOUtils.read(path);
                  onFragment({ index: Number(message.n), total: Number(message.total), durationS: Number(message.duration_s) || 0, text: typeof message.text === "string" ? message.text : "", bytes });
                  IOUtils.remove(path).catch(() => {});
                });
                return true;
              }
              if (message.type === "done" || message.type === "cancelled") { job.pending.then(resolve, reject); return true; }
              if (message.type === "error") { reject(new Error(String(message.message || "TTS_SYNTH_FAILED"))); return true; }
              return false;
            },
            fail: reject,
            pending: Promise.resolve(),
          };
          this.job = job;
          const cancel = () => this.send({ type: "cancel", job_id: jobId });
          if (signal) signal.addEventListener("abort", cancel, { once: true });
          this.send({ type: "synth", job_id: jobId, text: request.text, voice: request.voice, lang: request.language, out_dir: outDir });
        });
      } finally {
        this.job = null;
        IOUtils.remove(outDir, { recursive: true, ignoreAbsent: true }).catch(() => {});
        this.touch();
      }
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  },
};

// ───────────────────────────── Hugging Face sign-in (OAuth with PKCE, no token field)
const HF = {
  clientId: "https://cdn.jsdelivr.net/gh/jorgepb96/nodus@hf-oauth-zotero-v1/oauth/huggingface-zotero-client.json",
  redirectUri() { const port = Number(Zotero.Prefs.get("httpServer.port")) || 23119; return "http://127.0.0.1:" + port + "/nodus/hf-oauth"; },
  client() { return { clientId: this.clientId, redirectUri: this.redirectUri() }; },
  pending: null,
  // Firefox 153 (Zotero 11) made Login Manager access asynchronous (findLogins() throws;
  // addLogin, modifyLogin and removeLogin are gone). The session is read with
  // searchLoginsAsync and kept in memory for status(), which the panel calls without
  // awaiting; the synchronous calls remain only as a fallback for an older platform.
  session: null,
  sessionLoaded: null,
  async logins() {
    const L = Services.logins;
    const found = typeof L.searchLoginsAsync === "function"
      ? await L.searchLoginsAsync({ origin: "chrome://nodus", httpRealm: HF_SESSION_REALM })
      : L.findLogins("chrome://nodus", null, HF_SESSION_REALM);
    return Array.from(found || []).filter((login) => login && (login.httpRealm == null || login.httpRealm === HF_SESSION_REALM));
  },
  async removeLogins() {
    const L = Services.logins;
    for (const old of await this.logins()) {
      if (typeof L.removeLoginAsync === "function") await L.removeLoginAsync(old);
      else L.removeLogin(old);
    }
  },
  async readSession() {
    try {
      const logins = await this.logins();
      this.session = logins.length ? JSON.parse(logins[0].password) : null;
    } catch (e) { this.session = null; }
    return this.session;
  },
  loadSession() {
    if (!this.sessionLoaded) this.sessionLoaded = this.readSession().then(() => emit({ kind: "hf" }), () => {});
    return this.sessionLoaded;
  },
  async writeSession(session) {
    const info = Cc["@mozilla.org/login-manager/loginInfo;1"].createInstance(Ci.nsILoginInfo);
    info.init("chrome://nodus", null, HF_SESSION_REALM, "huggingface", JSON.stringify(session), "", "");
    await this.removeLogins();
    await Services.logins.addLoginAsync(info);
    this.session = session;
  },
  async clearSession() {
    this.session = null;
    try { await this.removeLogins(); } catch (e) {}
  },
  status() { const s = this.session; return { signedIn: !!(s && s.accessToken), account: (s && s.account) || null }; },
  async post(fields) {
    const xhr = await Zotero.HTTP.request("POST", S().oauth.HF_OAUTH_TOKEN, {
      body: S().oauth.tokenRequestBody(fields), headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, responseType: "json", successCodes: false, timeout: 20_000,
    });
    if (xhr.status === 400 || xhr.status === 401) throw new Error("HF_OAUTH_EXPIRED");
    if (xhr.status < 200 || xhr.status >= 300) throw new Error("HF_OAUTH_HTTP_" + xhr.status);
    return xhr.response;
  },
  async signIn(openUrl) {
    if (this.pending) { this.pending.reject(new Error("HF_OAUTH_SUPERSEDED")); this.pending = null; }
    const rnd = (n) => Cc["@mozilla.org/security/random-generator;1"].getService(Ci.nsIRandomGenerator).generateRandomBytes(n);
    const verifier = ChromeUtils.base64URLEncode(new Uint8Array(rnd(32)), { pad: false });
    const state = ChromeUtils.base64URLEncode(new Uint8Array(rnd(16)), { pad: false });
    const hash = Cc["@mozilla.org/security/hash;1"].createInstance(Ci.nsICryptoHash);
    hash.init(Ci.nsICryptoHash.SHA256);
    const vb = new TextEncoder().encode(verifier); hash.update(vb, vb.length);
    const digest = hash.finish(false);
    const challenge = ChromeUtils.base64URLEncode(Uint8Array.from(digest, (c) => c.charCodeAt(0)), { pad: false });
    const callback = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending = null; reject(new Error("HF_OAUTH_TIMEOUT")); }, 10 * 60_000);
      this.pending = { state, resolve: (url) => { clearTimeout(timer); resolve(url); }, reject: (e) => { clearTimeout(timer); reject(e); } };
    });
    openUrl(S().oauth.authorizeUrl({ state, challenge }, this.client()));
    let url;
    try { url = await callback; } finally { this.pending = null; }
    const code = S().oauth.codeFromCallback(url, state);
    const session = S().oauth.sessionFromTokenResponse(await this.post(S().oauth.exchangeFields(code, verifier, this.client())), null, Date.now());
    try {
      const info = await Zotero.HTTP.request("GET", S().oauth.HF_OAUTH_USERINFO, { headers: { Authorization: "Bearer " + session.accessToken }, responseType: "json", successCodes: false, timeout: 15_000 });
      if (info.status === 200) session.account = S().oauth.accountFromUserInfo(info.response);
    } catch (e) {}
    await this.writeSession(session);
    emit({ kind: "hf" });
    return this.status();
  },
  async signOut() { await this.clearSession(); emit({ kind: "hf" }); return this.status(); },
  // Sign out and delete everything kept for Hugging Face: the session (access and refresh
  // tokens, account name) in Zotero's login manager, any sign-in in progress, the downloads
  // that were using the token and, if asked, the gated models and voices downloaded with
  // it. Checks the login store is empty before reporting success.
  async purge({ removeModels } = {}) {
    if (this.pending) { try { this.pending.reject(new Error("HF_OAUTH_CANCELLED")); } catch (e) {} this.pending = null; }
    const gated = S().models.filter((m) => m.gated);
    for (const m of gated) { const job = state.downloads.get(m.id); if (job) job.controller.abort(); }
    await this.clearSession();
    if (removeModels) {
      for (const m of gated) { if (host.modelId === m.id) await host.stop(); await IOUtils.remove(P.models(m.id), { recursive: true, ignoreAbsent: true }).catch(() => {}); }
      await IOUtils.remove(P.voices("pocket"), { recursive: true, ignoreAbsent: true }).catch(() => {});
    }
    let left = 0;
    try { left = (await this.logins()).length; } catch (e) {}
    emit({ kind: "hf" }); emit({ kind: "model", id: "*", phase: "removed" });
    if (left) throw new Error("HF_PURGE_INCOMPLETE");
    return this.status();
  },
  // A fresh access token, refreshed when it expired.
  async token() {
    const session = await this.readSession();
    if (!session || !session.accessToken) return null;
    if (!S().oauth.sessionExpired(session, Date.now())) return session.accessToken;
    if (!session.refreshToken) return null;
    try {
      const next = S().oauth.sessionFromTokenResponse(await this.post(S().oauth.refreshFields(session.refreshToken, this.client())), session, Date.now());
      await this.writeSession(next);
      return next.accessToken;
    } catch (error) {
      if (error && error.message === "HF_OAUTH_EXPIRED") { await this.clearSession(); emit({ kind: "hf" }); }
      return null;
    }
  },
  // Zotero's local server receives the browser redirect.
  register() {
    const self = this;
    const Endpoint = function () {};
    Endpoint.prototype = {
      supportedMethods: ["GET"],
      permitBookmarklet: false,
      // The browser brings the user back here after Hugging Face, and Zotero's server
      // refuses browser requests unless the endpoint opts in. Safe: GET only, it acts only
      // while a sign-in started in Zotero is pending, and the PKCE state must match.
      allowRequestsFromUnsafeWebContent: true,
      init: async function (request) {
        const params = request && (request.searchParams || (request.query ? new URLSearchParams(request.query) : null));
        const query = params ? params.toString() : "";
        if (!self.pending) return [400, "text/plain; charset=utf-8", "No sign-in is in progress in Nodus for Zotero."];
        self.pending.resolve(self.redirectUri() + (query ? "?" + query : ""));
        const page = "<!doctype html><meta charset='utf-8'><title>Nodus for Zotero</title><body style='font:15px -apple-system,Segoe UI,sans-serif;display:grid;place-items:center;height:90vh;color:#1f2430'><div style='text-align:center'><div style='font-size:40px'>✓</div><p><b>Nodus for Zotero</b></p><p>You can close this tab and go back to Zotero.</p></div>";
        return [200, "text/html; charset=utf-8", page];
      },
    };
    try { Zotero.Server.Endpoints["/nodus/hf-oauth"] = Endpoint; } catch (e) {}
  },
  unregister() { try { delete Zotero.Server.Endpoints["/nodus/hf-oauth"]; } catch (e) {} },
};

// ───────────────────────────── public API
export const LocalTTS = {
  platform: platformKey,
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  // The catalogue the voice pickers use (same shape as Nodus's /api/z/tts/status): only
  // models that are downloaded and whose engine is installed.
  async catalog() {
    const ready = [];
    for (const m of S().models) if (!unsupportedReason(m) && (await modelReady(m)) && (await engineInstalled(m.engine))) ready.push(m);
    const engines = new Set(ready.map((m) => m.engine));
    const voices = standaloneVoices().filter((v) => engines.has(v.engines[0]));
    const langs = new Set();
    for (const m of ready) m.languages.forEach((l) => langs.add(l));
    return {
      available: ready.length > 0, reason: ready.length ? "" : "noModel", local: true,
      models: ready.map((m) => ({ id: m.id, label: m.label, engine: m.engine, languages: [...m.languages], cloning: false, description: m.description || "" })),
      voices,
      languages: [...langs].map((code) => ({ code, label: code })),
      defaults: { modelId: ready[0] ? ready[0].id : null, language: "auto", voices: { kokoro: S().kokoro.voiceId(S().kokoro.defaultVoiceId), pocket: S().pocket.voiceId(S().pocket.defaultVoices.es || S().pocket.defaultVoices.en), phonon: voices.find((v) => v.engines[0] === "phonon") ? voices.find((v) => v.engines[0] === "phonon").id : "" } },
    };
  },
  // Every standalone model with its state, for Settings.
  // One model whose state cannot be read never empties the list: it is shown with the error.
  async models() {
    return Promise.all(S().models.map(async (m) => {
      try { return await modelStatus(m); }
      catch (error) {
        logLine("model status " + m.id + ": " + ((error && error.message) || error));
        return {
          id: m.id, label: m.label, engine: m.engine, languages: [...m.languages], gated: !!m.gated, nonCommercial: !!m.nonCommercial,
          description: m.description || "", sourceUrl: m.sourceUrl || "", licenseLabel: m.licenseLabel || "", licenseUrl: m.licenseUrl || "",
          supported: false, reason: "error", installed: false, partial: false, engineReady: false, downloading: false, phase: "", installPhase: "",
          downloadedBytes: 0, totalBytes: modelBytes(m), progress: 0, installProgress: 0, diskBytes: 0, error: String((error && error.message) || error),
        };
      }
    }));
  },
  download: downloadModel,
  cancel: cancelModel,
  verify: verifyModel,
  repair: downloadModel,
  remove: removeModel,
  async removeAll() {
    for (const m of S().models) cancelModel(m.id);
    await host.stop();
    await IOUtils.remove(P.root(), { recursive: true, ignoreAbsent: true });
    emit({ kind: "model", id: "*", phase: "removed" });
  },
  async storage() {
    return { models: await dirSize(PathUtils.join(P.root(), "models")), runtimes: (await dirSize(PathUtils.join(P.root(), "runtime"))) + (await dirSize(P.interpreter())), voices: await dirSize(PathUtils.join(P.root(), "voices")) };
  },
  engineState() { return { ...state.engine }; },
  hf: { status: () => HF.status(), signIn: (openUrl) => HF.signIn(openUrl), signOut: () => HF.signOut(), purge: (opts) => HF.purge(opts) },

  // The player's stream function: the same events as Nodus's /api/z/tts/stream (start,
  // fragment with the WAV, done, error), so playback, cache and highlights work unchanged.
  async stream(request, { signal, onEvent }) {
    try {
      const text = String((request && request.text) || "").trim();
      if (!text) throw new Error("TTS_EMPTY_TEXT");
      const all = S().models;
      const m = all.find((x) => x.id === request.modelId) || null;
      if (!m || unsupportedReason(m)) throw new Error("TTS_MODEL_UNAVAILABLE");
      if (!(await modelReady(m))) throw new Error("TTS_MODEL_NOT_DOWNLOADED");
      if (!(await engineInstalled(m.engine))) await installEngine(m.engine);
      const voices = standaloneVoices().filter((v) => v.engines[0] === m.engine);
      const voice = voices.find((v) => v.id === request.voiceId) || voices[0];
      if (!voice) throw new Error("TTS_VOICE_NOT_FOUND");
      const language = pickLanguage(m, voice, request.language, text);
      const ref = await voiceRef(m, voice.id, language);
      onEvent({ type: "start", modelId: m.id, voiceId: voice.id, language, chars: text.length });
      await host.synth(m, { text, voice: ref, language }, (fragment) => onEvent({ type: "fragment", index: fragment.index, total: fragment.total, durationS: fragment.durationS, text: fragment.text, bytes: fragment.bytes }), signal);
      onEvent(signal && signal.aborted ? { type: "cancelled" } : { type: "done" });
    } catch (error) {
      if (signal && signal.aborted) { onEvent({ type: "cancelled" }); return; }
      onEvent({ type: "error", error: String((error && error.message) || error) });
    }
  },

  start(version) { pluginVersion = String(version || ""); HF.register(); void HF.loadSession(); },
  async shutdown() {
    HF.unregister();
    for (const [, job] of state.downloads) job.controller.abort();
    for (const [, job] of state.installs) job.controller.abort();
    await host.stop();
  },
};
