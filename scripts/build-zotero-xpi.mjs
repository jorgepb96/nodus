// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only

// Package zotero-plugin/ into an installable .xpi and generate the matching
// release integrity manifest (updates.json). Single source of truth = the
// plugin's manifest.json (id, version, strict versions).
//
//   node scripts/build-zotero-xpi.mjs [--base <url>]
//
// --base (or env ZOTERO_XPI_BASE) is the public directory where the .xpi will
// be hosted. Releases override it with their immutable tag URL; local builds
// default to the stable latest-release URL used for direct downloads.
//
// Outputs to dist-zotero/:
//   nodus-zotero.xpi   — fixed-name packaged add-on (manifest.json at root)
//   updates.json       — release metadata pointing at the tagged XPI with a
//                        SHA-256 integrity hash. Zotero 9 and 10 require update_url
//                        even when background updates are disabled per add-on.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';
import { buildSync } from 'esbuild';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pluginDir = path.join(repoRoot, 'zotero-plugin');
const outDir = path.join(repoRoot, 'dist-zotero');
const workerEntry = path.join(repoRoot, 'scripts', 'zotero-local-embedding-worker.mjs');
// Standalone voices: Nodus Research's catalogues and pure helpers, and its Python sidecar.
const ttsSharedEntry = path.join(repoRoot, 'scripts', 'zotero-tts-shared.mjs');
const ttsSidecarDir = path.join(repoRoot, 'runtime', 'ming-tts');
// Translation Center: the BabelDOC driver, its hash-locked requirements and the pinned
// python-build-standalone (the same build and SHA-256 as the other Python runtimes).
const translateDir = path.join(repoRoot, 'runtime', 'babeldoc');
export const TRANSLATE_FILES = ['nodus_babeldoc.py', 'requirements-babeldoc.lock'];
export function translatePythonManifest() {
  const m = JSON.parse(readFileSync(path.join(repoRoot, 'runtime', 'zotero-mcp', 'manifest.json'), 'utf8'));
  const platforms = {};
  for (const [key, value] of Object.entries(m.platforms || {})) platforms[key] = { triple: value.triple, sha256: value.sha256 };
  return { version: m.python, build: m.pythonBuild, platforms };
}
export const TTS_SIDECAR_FILES = [
  'serve.py', 'ming_text.py', 'fragment_guard.py', 'prompt_audio.py',
  'backend_kokoro.py', 'backend_phonon.py', 'backend_pocket.py',
  'requirements-kokoro.lock', 'requirements-phonon.lock', 'requirements-pocket.lock',
];

function parseBase() {
  const arg = process.argv.find((a) => a.startsWith('--base='));
  if (arg) return arg.slice('--base='.length);
  const i = process.argv.indexOf('--base');
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return process.env.ZOTERO_XPI_BASE || 'https://github.com/jorgepb96/nodus/releases/latest/download/';
}

// Files to include: the whole plugin tree, minus junk. manifest.json lands at
// the zip root (required by Zotero) because we add paths relative to pluginDir.
const SKIP = new Set(['.DS_Store', 'Thumbs.db']);
// notepad/ holds Notepad's sources, build and tests; only its bundle ships (content/runtime/notepad/).
const SKIP_TOP = new Set(['notepad']);
function collectFiles(dir, rel = '') {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    if (SKIP.has(name) || name.startsWith('.') || (!rel && SKIP_TOP.has(name))) continue;
    const abs = path.join(dir, name);
    const relPath = rel ? `${rel}/${name}` : name;
    if (statSync(abs).isDirectory()) out.push(...collectFiles(abs, relPath));
    else out.push({ abs, relPath });
  }
  return out;
}

export function buildXpi() {
  const manifest = JSON.parse(readFileSync(path.join(pluginDir, 'manifest.json'), 'utf8'));
  const app = manifest.applications?.zotero ?? {};
  const id = app.id;
  const version = manifest.version;
  if (!id || !version) throw new Error('manifest.json missing applications.zotero.id or version');
  if (!/^https:\/\//.test(app.update_url ?? '')) {
    throw new Error('manifest.json missing the HTTPS applications.zotero.update_url required by Zotero 9 and 10');
  }

  const staging = mkdtempSync(path.join(os.tmpdir(), 'nodus-zotero-xpi-'));
  let files;
  const xpiName = 'nodus-zotero.xpi';
  const xpiPath = path.join(outDir, xpiName);
  try {
    cpSync(pluginDir, staging, { recursive: true });
    for (const legalFile of ['LICENSE', 'SOURCE_CODE.md', 'THIRD_PARTY_NOTICES.md']) {
      cpSync(path.join(repoRoot, legalFile), path.join(staging, legalFile));
    }
    // A plugin-only release (X.Y.Z.N) has its own source tag: say so first in
    // the packaged source offer, ahead of the Nodus X.Y.Z offer it builds on.
    const appVersion = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')).version;
    if (version !== appVersion) {
      const repo = 'https://github.com/jorgepb96/nodus';
      const tag = `zotero-v${version}`;
      const offer = path.join(staging, 'SOURCE_CODE.md');
      writeFileSync(offer, [
        `# Nodus for Zotero ${version}`,
        '',
        `This build of Nodus for Zotero is a plugin-only release on top of Nodus ${appVersion}.`,
        'Its complete corresponding source is available at:',
        '',
        `- Tag and release: ${repo}/releases/tag/${tag}`,
        `- Source tree: ${repo}/tree/${tag}`,
        `- Tar archive: ${repo}/archive/refs/tags/${tag}.tar.gz`,
        '',
        '---',
        '',
        readFileSync(offer, 'utf8'),
      ].join('\n'));
    }
    const runtimeDir = path.join(staging, 'content', 'runtime');
    mkdirSync(runtimeDir, { recursive: true });
    cpSync(path.join(repoRoot, 'site', 'assets', 'nodus-logo.png'), path.join(runtimeDir, 'nodus-logo.png'));
    // Load only when saving a multi-reference report. Gecko lays out the
    // pages and the PDF runtime makes the contents links portable.
    buildSync({
      stdin: { contents: "export { PDFDocument, PDFArray, PDFName } from 'pdf-lib';", resolveDir: repoRoot },
      outfile: path.join(runtimeDir, 'annotation-pdf.mjs'),
      bundle: true,
      minify: true,
      platform: 'browser',
      format: 'esm',
      target: ['firefox128'],
      logLevel: 'warning',
    });
    buildSync({
      entryPoints: [workerEntry],
      outfile: path.join(runtimeDir, 'local-embedding-worker.js'),
      bundle: true,
      minify: true,
      sourcemap: false,
      platform: 'browser',
      format: 'iife',
      target: ['firefox128'],
      define: { 'process.env.NODE_ENV': '"production"' },
      logLevel: 'warning',
    });
    buildSync({
      entryPoints: [ttsSharedEntry],
      outfile: path.join(runtimeDir, 'tts-shared.js'),
      bundle: true,
      globalName: 'NodusTtsShared',
      minify: false,
      sourcemap: false,
      platform: 'browser',
      format: 'iife',
      target: ['firefox128'],
      loader: { '.json': 'json' },
      logLevel: 'warning',
    });
    // Notepad: the editor bundle (BlockNote and Nodus Scriptor's components), its lazily
    // loaded chunks and fonts. esbuild plugins need the async API, so it runs as a step.
    execFileSync(process.execPath, [path.join(pluginDir, 'notepad', 'build.mjs'), path.join(runtimeDir, 'notepad')], { stdio: ['ignore', 'ignore', 'inherit'] });
    const ttsDir = path.join(runtimeDir, 'tts');
    mkdirSync(ttsDir, { recursive: true });
    for (const name of TTS_SIDECAR_FILES) cpSync(path.join(ttsSidecarDir, name), path.join(ttsDir, name));
    const translateOut = path.join(runtimeDir, 'translate');
    mkdirSync(translateOut, { recursive: true });
    for (const name of TRANSLATE_FILES) cpSync(path.join(translateDir, name), path.join(translateOut, name));
    writeFileSync(path.join(translateOut, 'python.json'), JSON.stringify(translatePythonManifest(), null, 2) + '\n');
    for (const name of ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm', 'ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm', 'ort-wasm-simd-threaded.jspi.mjs', 'ort-wasm-simd-threaded.jspi.wasm']) {
      cpSync(path.join(repoRoot, 'node_modules', '@nodus', 'embeddinggemma-transformers', 'node_modules', 'onnxruntime-web', 'dist', name), path.join(runtimeDir, name));
    }

    files = collectFiles(staging);
    if (!files.some((f) => f.relPath === 'manifest.json')) throw new Error('manifest.json not found at plugin root');
    for (const required of [
      'content/evidence-db.sys.mjs',
      'content/local-embeddings.js',
      'content/embedding-models.js',
      'content/models/harrier-270m-q8-wasm.onnx',
      'content/models/NOTICE.md',
      'content/runtime/ort-wasm-simd-threaded.asyncify.mjs',
      'content/runtime/ort-wasm-simd-threaded.asyncify.wasm',
      'content/runtime/ort-wasm-simd-threaded.jspi.mjs',
      'content/runtime/ort-wasm-simd-threaded.jspi.wasm',
      'content/runtime/local-embedding-worker.js',
      'content/runtime/tts-shared.js',
      'content/runtime/annotation-pdf.mjs',
      'content/runtime/nodus-logo.png',
      ...TTS_SIDECAR_FILES.map((name) => `content/runtime/tts/${name}`),
      ...TRANSLATE_FILES.map((name) => `content/runtime/translate/${name}`),
      'content/runtime/translate/python.json',
      'content/translation-center.html',
      'content/translation-service.sys.mjs',
      'content/translation-core.sys.mjs',
      'content/translation-epub.sys.mjs',
      'content/translation-strings.sys.mjs',
      // Research Canvas: the window, its picker and the session modules it loads.
      ...['research-canvas.html', 'research-canvas.css', 'canvas-picker.html', 'canvas-picker.js', 'canvas-style-loader.js',
        'canvas-app.js', 'canvas-engine.js', 'canvas-explorer.js', 'canvas-inspector.js', 'canvas-ui.js',
        'canvas-core.sys.mjs', 'canvas-render.sys.mjs', 'canvas-sources.sys.mjs', 'canvas-store.sys.mjs', 'canvas-strings.sys.mjs']
        .map((name) => `content/${name}`),
      // Notepad: the page, its boot script, the session service and the editor bundle.
      'content/notepad.html', 'content/notepad-boot.js', 'content/notepad-service.sys.mjs',
      'content/runtime/notepad/main.js', 'content/runtime/notepad/main.css', 'content/runtime/notepad/LICENSES.txt',
      // Settings → Backup: the zip, what goes in it, and the restore at startup.
      'content/backup-zip.sys.mjs', 'content/backup-core.sys.mjs', 'content/backup-service.sys.mjs',
      // Smart Citations: the engine, its worker and the reader layer.
      ...['citations-text.sys.mjs', 'citations-match.sys.mjs', 'citations-doc.sys.mjs', 'citations-strings.sys.mjs',
        'citations-service.sys.mjs', 'citations-reader.sys.mjs', 'citations-epub.sys.mjs', 'citations-worker.mjs'].map((name) => `content/${name}`),
      'content/runtime/ort-wasm-simd-threaded.jsep.mjs',
      'content/runtime/ort-wasm-simd-threaded.jsep.wasm',
      'icons/nodus.svg',
      'LICENSE',
      'SOURCE_CODE.md',
      'THIRD_PARTY_NOTICES.md',
    ]) {
      if (!files.some((file) => file.relPath === required)) throw new Error(`missing local embedding runtime: ${required}`);
    }

    const zip = new AdmZip();
    const deterministicTime = new Date("1980-01-01T00:00:00.000Z");
    for (const file of files) {
      zip.addFile(file.relPath, readFileSync(file.abs));
      const entry = zip.getEntry(file.relPath);
      if (entry) entry.header.time = deterministicTime;
    }
    mkdirSync(outDir, { recursive: true });
    zip.writeZip(xpiPath);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }

  const buf = readFileSync(xpiPath);
  const sha256 = createHash('sha256').update(buf).digest('hex');

  const base = parseBase().endsWith('/') ? parseBase() : parseBase() + '/';
  const zoteroApp = {};
  if (app.strict_min_version) zoteroApp.strict_min_version = app.strict_min_version;
  if (app.strict_max_version) zoteroApp.strict_max_version = app.strict_max_version;
  const updates = {
    addons: {
      [id]: {
        updates: [
          {
            version,
            update_link: base + xpiName,
            update_hash: `sha256:${sha256}`,
            ...(Object.keys(zoteroApp).length ? { applications: { zotero: zoteroApp } } : {}),
          },
        ],
      },
    },
  };
  const updatesPath = path.join(outDir, 'updates.json');
  writeFileSync(updatesPath, JSON.stringify(updates, null, 2) + '\n');

  return { id, version, xpiName, xpiPath, updatesPath, sha256, base, updateUrl: manifest.applications?.zotero?.update_url, fileCount: files.length };
}

// Run as a script (not when imported by tests).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = buildXpi();
  console.log(`✔ Built ${r.xpiName} (${r.fileCount} files)`);
  console.log(`  ${r.xpiPath}`);
  console.log(`  sha256: ${r.sha256}`);
  console.log(`✔ Wrote updates.json → ${r.updatesPath}`);
  console.log('');
  console.log('Release integrity metadata:');
  console.log(`  required Zotero feed  : ${r.updateUrl}`);
  console.log('  background updates    : disabled per add-on; installation remains manual');
  console.log(`  published XPI base    : ${r.base}`);
  console.log('Install or update this XPI through Zotero: Tools → Plugins → ⚙ → Install Add-on From File.');
}
