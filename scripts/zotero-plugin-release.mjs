// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only

// Version rules for Nodus for Zotero, shared by the plugin-only release
// workflow (.github/workflows/release-zotero.yml), the Nodus release build and
// the release tests.
//
// - A Nodus release ships the plugin with exactly the Nodus version (X.Y.Z).
// - A plugin-only release uses X.Y.Z.N: X.Y.Z is the Nodus version it sits on
//   and N (1, 2, …) counts plugin-only releases on top of it. Zotero orders
//   5.19.1 < 5.19.1.1 < 5.19.1.2 < 5.20.0, so each one installs as an update.
//   Its tag is zotero-vX.Y.Z.N and its English notes live in
//   docs/zotero-plugin-releases/X.Y.Z.N.md.
//
//   node scripts/zotero-plugin-release.mjs --tag zotero-v5.19.1.1
//     → checks tag, manifest, package.json and notes; prints version=… and
//       notes=… lines for $GITHUB_OUTPUT.
//   node scripts/zotero-plugin-release.mjs --nodus-tag v5.20.0
//     → checks that a Nodus release carries the plugin at exactly 5.20.0.
//   node scripts/zotero-plugin-release.mjs --merge-updates <nodus.json> <plugin.json> <out.json>
//     → the Latest Nodus release's updates.json with the plugin-only entry
//       added. Installed plugins read their update feed from /releases/latest,
//       so this is how Zotero's "Check for Updates" finds a plugin-only release.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const PLUGIN_TAG_PREFIX = 'zotero-v';
export const notesPathFor = (version) => path.join('docs', 'zotero-plugin-releases', `${version}.md`);

// {appVersion, n} for a plugin-only version on top of `appVersion`, else null.
export function parsePluginOnlyVersion(version, appVersion) {
  const match = /^(\d+\.\d+\.\d+)\.([1-9]\d*)$/.exec(String(version || ''));
  if (!match || match[1] !== String(appVersion)) return null;
  return { appVersion: match[1], n: Number(match[2]) };
}

// The plugin version a release tree may carry: the Nodus version itself, or a
// plugin-only version on top of it that has its release notes committed.
export function pluginVersionAllowed(version, appVersion, root = repoRoot) {
  if (version === appVersion) return true;
  return !!parsePluginOnlyVersion(version, appVersion) && existsSync(path.join(root, notesPathFor(version)));
}

// Plugin release notes are published as-is on GitHub: English, nothing about
// the tools used to write them.
export function notesProblems(text) {
  const problems = [];
  const body = String(text || '').trim();
  if (body.length < 40) problems.push('the notes are empty or too short');
  if (/claude|anthropic|co-authored-by/i.test(body)) problems.push('the notes mention Claude/Anthropic or a co-author trailer');
  if (/[áéíóúñ¿¡]/i.test(body.replace(/`[^`]*`/g, ''))) problems.push('the notes look Spanish; release notes are written in English');
  return problems;
}

export const PLUGIN_ID = 'nodus-zotero@nodus.app';

// Compare dotted numeric versions (5.19.1 < 5.19.1.1 < 5.20.0), as Zotero does.
export function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

// Add the plugin release's entries to the Nodus updates.json. Entries are
// keyed by version (the newer file wins on a repeat) and sorted newest first;
// Zotero installs the highest compatible one. Throws on a malformed feed.
export function mergeUpdates(nodusFeed, pluginFeed, id = PLUGIN_ID) {
  const entries = (feed, label) => {
    const list = feed && feed.addons && feed.addons[id] && feed.addons[id].updates;
    if (!Array.isArray(list) || !list.length) throw new Error(`${label} updates.json has no entries for ${id}`);
    for (const e of list) {
      if (!e || !e.version || !/^https:\/\//.test(e.update_link || '') || !/^sha256:[0-9a-f]{64}$/.test(e.update_hash || '')) {
        throw new Error(`${label} updates.json has an incomplete entry (${e && e.version})`);
      }
    }
    return list;
  };
  const byVersion = new Map();
  for (const e of entries(nodusFeed, 'Nodus')) byVersion.set(e.version, e);
  for (const e of entries(pluginFeed, 'Plugin')) byVersion.set(e.version, e);
  const updates = [...byVersion.values()].sort((a, b) => compareVersions(b.version, a.version));
  return { ...nodusFeed, addons: { ...nodusFeed.addons, [id]: { ...nodusFeed.addons[id], updates } } };
}

export function checkPluginTag(tag, { manifestVersion, appVersion, root = repoRoot }) {
  const errors = [];
  if (!String(tag).startsWith(PLUGIN_TAG_PREFIX)) errors.push(`tag ${tag} does not start with ${PLUGIN_TAG_PREFIX}`);
  const version = String(tag).slice(PLUGIN_TAG_PREFIX.length);
  if (version !== manifestVersion) errors.push(`tag ${tag} does not match zotero-plugin/manifest.json version ${manifestVersion}`);
  if (!parsePluginOnlyVersion(manifestVersion, appVersion)) {
    errors.push(`plugin-only versions are ${appVersion}.N (N ≥ 1) on top of the current Nodus version ${appVersion}; got ${manifestVersion}`);
  }
  const notes = notesPathFor(manifestVersion);
  const notesAbs = path.join(root, notes);
  if (!existsSync(notesAbs)) errors.push(`missing release notes ${notes}`);
  else errors.push(...notesProblems(readFileSync(notesAbs, 'utf8')).map((p) => `${notes}: ${p}`));
  return { ok: !errors.length, errors, version: manifestVersion, notes };
}

function readVersions(root = repoRoot) {
  const manifest = JSON.parse(readFileSync(path.join(root, 'zotero-plugin', 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  return { manifestVersion: manifest.version, appVersion: pkg.version };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; };
  const { manifestVersion, appVersion } = readVersions();
  const mergeAt = process.argv.indexOf('--merge-updates');
  if (mergeAt >= 0) {
    const [nodusPath, pluginPath, outPath] = process.argv.slice(mergeAt + 1, mergeAt + 4);
    if (!nodusPath || !pluginPath || !outPath) { console.error('usage: --merge-updates <nodus.json> <plugin.json> <out.json>'); process.exit(2); }
    const merged = mergeUpdates(JSON.parse(readFileSync(nodusPath, 'utf8')), JSON.parse(readFileSync(pluginPath, 'utf8')));
    writeFileSync(outPath, JSON.stringify(merged, null, 2) + '\n');
    console.log(`✔ ${outPath}: ${merged.addons[PLUGIN_ID].updates.map((e) => e.version).join(', ')}`);
    process.exit(0);
  }
  const pluginTag = arg('--tag');
  const nodusTag = arg('--nodus-tag');
  if (pluginTag) {
    const result = checkPluginTag(pluginTag, { manifestVersion, appVersion });
    if (!result.ok) { for (const e of result.errors) console.error(`✖ ${e}`); process.exit(1); }
    console.log(`version=${result.version}`);
    console.log(`notes=${result.notes}`);
    console.log(`nodus_tag=v${appVersion}`);
  } else if (nodusTag) {
    const expected = String(nodusTag).replace(/^v/, '');
    if (manifestVersion !== expected) {
      console.error(`✖ A Nodus release ships the Zotero plugin at exactly ${expected}; zotero-plugin/manifest.json says ${manifestVersion}. Set it to ${expected} when preparing the release.`);
      process.exit(1);
    }
    console.log(`✔ Zotero plugin ${manifestVersion} matches ${nodusTag}`);
  } else {
    console.error('usage: zotero-plugin-release.mjs --tag zotero-vX.Y.Z.N | --nodus-tag vX.Y.Z');
    process.exit(2);
  }
}
