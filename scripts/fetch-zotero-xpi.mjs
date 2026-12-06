// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only

// Nodus for Zotero is developed and released in jorgepb96/nodus-for-zotero.
// Up to 5.21.0.17 it was built here; Nodus now ships the plugin of that
// repository's Latest release.
//
//   node scripts/fetch-zotero-xpi.mjs [--out dist-zotero]
//
// Downloads the Latest release's updates.json and the XPI its newest entry
// links, checks the SHA-256 and the XPI's manifest against the feed, and writes
// both to dist-zotero/. electron/zotero-plugin/install.ts checks them again
// before it hands the XPI to Zotero, and every stable Nodus release attaches
// the same two files, so copies older than 5.21.0.17 (which read their updates
// from this repository's Latest release) keep updating.
import AdmZip from 'adm-zip';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const PLUGIN_REPOSITORY = 'jorgepb96/nodus-for-zotero';
export const PLUGIN_ID = 'nodus-zotero@nodus.app';
export const PLUGIN_XPI_NAME = 'nodus-zotero.xpi';
export const LATEST_FEED_URL = `https://github.com/${PLUGIN_REPOSITORY}/releases/latest/download/updates.json`;
export const LATEST_XPI_URL = `https://github.com/${PLUGIN_REPOSITORY}/releases/latest/download/${PLUGIN_XPI_NAME}`;
const RELEASE_LINK = /^https:\/\/github\.com\/jorgepb96\/nodus-for-zotero\/releases\/download\/v(\d+(?:\.\d+){2,3})\/nodus-zotero\.xpi$/;
// The same entries install.ts requires before installing the plugin.
export const REQUIRED_XPI_ENTRIES = [
  'manifest.json',
  'content/local-embeddings.js',
  'content/runtime/local-embedding-worker.js',
  'content/runtime/ort-wasm-simd-threaded.jsep.mjs',
  'content/runtime/ort-wasm-simd-threaded.jsep.wasm',
  'icons/nodus.svg',
];

function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** The entry Zotero would install from this feed: the highest version, with a release link and a hash. */
export function newestEntry(feed) {
  const updates = feed?.addons?.[PLUGIN_ID]?.updates;
  if (!Array.isArray(updates) || !updates.length) throw new Error(`updates.json has no entries for ${PLUGIN_ID}`);
  const newest = [...updates].sort((a, b) => compareVersions(b?.version, a?.version))[0];
  const link = RELEASE_LINK.exec(newest?.update_link || '');
  if (!link) throw new Error(`updates.json links ${newest?.update_link}, not a ${PLUGIN_REPOSITORY} release`);
  if (link[1] !== newest.version) throw new Error(`updates.json offers ${newest.version} from the v${link[1]} release`);
  if (!/^sha256:[0-9a-f]{64}$/.test(newest.update_hash || '')) throw new Error(`updates.json has no SHA-256 for ${newest.version}`);
  return newest;
}

/** Throws unless the bytes are the XPI the entry describes. */
export function checkXpi(bytes, entry) {
  const actual = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
  if (actual !== entry.update_hash) throw new Error(`${PLUGIN_XPI_NAME} ${entry.version}: hash ${actual} does not match updates.json ${entry.update_hash}`);
  const zip = new AdmZip(Buffer.from(bytes));
  const entries = zip.getEntries();
  for (const e of entries) if (!e.isDirectory) e.getData();
  const names = new Set(entries.map((e) => e.entryName));
  for (const required of REQUIRED_XPI_ENTRIES) if (!names.has(required)) throw new Error(`${PLUGIN_XPI_NAME} has no ${required}`);
  const manifest = JSON.parse(zip.getEntry('manifest.json').getData().toString('utf8'));
  if (manifest.applications?.zotero?.id !== PLUGIN_ID) throw new Error(`${PLUGIN_XPI_NAME} is not ${PLUGIN_ID}`);
  if (manifest.version !== entry.version) throw new Error(`${PLUGIN_XPI_NAME} is ${manifest.version}, updates.json offers ${entry.version}`);
  return manifest;
}

async function download(url, fetchImpl) {
  const response = await fetchImpl(url, { redirect: 'follow', headers: { 'User-Agent': 'nodus-release-build' } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

export async function fetchZoteroPlugin({ outDir = path.join(repoRoot, 'dist-zotero'), feedUrl = LATEST_FEED_URL, fetchImpl = fetch } = {}) {
  const feedBytes = await download(feedUrl, fetchImpl);
  const feed = JSON.parse(feedBytes.toString('utf8'));
  const entry = newestEntry(feed);
  const xpiPath = path.join(outDir, PLUGIN_XPI_NAME);
  // beforePack runs once per architecture: keep an XPI that already matches.
  let bytes = null;
  if (existsSync(xpiPath)) {
    const local = readFileSync(xpiPath);
    try { checkXpi(local, entry); bytes = local; } catch { bytes = null; }
  }
  const reused = !!bytes;
  if (!bytes) {
    bytes = await download(entry.update_link, fetchImpl);
    checkXpi(bytes, entry);
  }
  mkdirSync(outDir, { recursive: true });
  if (!reused) {
    writeFileSync(`${xpiPath}.tmp`, bytes);
    renameSync(`${xpiPath}.tmp`, xpiPath);
  }
  writeFileSync(path.join(outDir, 'updates.json'), feedBytes);
  return { version: entry.version, link: entry.update_link, hash: entry.update_hash, reused, xpiPath };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--out');
  const outDir = at >= 0 ? path.resolve(process.argv[at + 1]) : undefined;
  try {
    const result = await fetchZoteroPlugin({ outDir });
    console.log(`✔ Nodus for Zotero ${result.version} ${result.reused ? '(already here)' : 'downloaded'} from ${result.link}`);
  } catch (error) {
    console.error(`✖ ${error.message}`);
    process.exit(1);
  }
}
