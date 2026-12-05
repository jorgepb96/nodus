#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Builds Notepad for Nodus for Zotero (zotero-plugin/notepad/src) into
// <out>/main.js + main.css and their lazily loaded chunks (KaTeX, Word export).
// It reuses Nodus Scriptor's editor components; their imports of the desktop
// app's icon set and translations are answered by the plugin's own (shim/).
//
//   node zotero-plugin/notepad/build.mjs <out-dir> [--dev]
//
// scripts/build-zotero-xpi.mjs runs it; the sources stay out of the XPI.
import { build } from 'esbuild';
import { rmSync, mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const source = path.join(here, 'src');
const editorDir = path.join(repoRoot, 'src', 'components', 'editor');

/** The reused editor components ask for '../ui' and '../../i18n' of the desktop app. */
const shims = {
  name: 'zotero-notepad-shims',
  setup(builder) {
    builder.onResolve({ filter: /^@floating-ui\/utils\/dom$/ }, () => ({ path: path.join(source, 'shim', 'floating-ui-utils-dom.ts') }));
  builder.onResolve({ filter: /^\.\.\/ui$/ }, (args) => args.importer.startsWith(editorDir) ? { path: path.join(source, 'shim', 'ui.tsx') } : undefined);
    builder.onResolve({ filter: /^\.\.\/\.\.\/i18n$/ }, (args) => args.importer.startsWith(editorDir) ? { path: path.join(source, 'shim', 'i18n.ts') } : undefined);
    // Anything else of the desktop app must not end up in the plugin.
    builder.onResolve({ filter: /.*/ }, (args) => {
      if (!args.importer.startsWith(editorDir) || !args.path.startsWith('.')) return undefined;
      const target = path.resolve(path.dirname(args.importer), args.path);
      if (target.startsWith(editorDir)) return undefined;
      return { errors: [{ text: `Notepad for Zotero cannot use ${path.relative(repoRoot, target)} from ${path.relative(repoRoot, args.importer)}` }] };
    });
  },
};

/**
 * LICENSES.txt next to the bundle: name, version, license and the full license
 * file of every npm package that ended up in it (MIT and MPL-2.0 ask for the text
 * to travel with the code).
 */
function writeLicenses(outdir, metafile) {
  const packages = new Map();
  for (const input of Object.keys(metafile.inputs)) {
    const match = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input.replace(/\\/g, '/'));
    if (!match) continue;
    const at = input.replace(/\\/g, '/').lastIndexOf('node_modules/' + match[1] + '/');
    const dir = path.resolve(repoRoot, input.slice(0, at + 'node_modules/'.length + match[1].length));
    if (!packages.has(dir)) packages.set(dir, match[1]);
  }
  const sections = [];
  for (const [dir, name] of [...packages].sort((a, b) => a[1].localeCompare(b[1]))) {
    let pkg = {};
    try { pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { /* no manifest */ }
    const licenseFile = existsSync(dir) ? readdirSync(dir).find(file => /^(licen[sc]e|copying)(\.|$)/i.test(file)) : null;
    const text = licenseFile ? readFileSync(path.join(dir, licenseFile), 'utf8').trim() : `License: ${pkg.license ?? 'see the package'}`;
    sections.push(`${'='.repeat(78)}\n${name}@${pkg.version ?? '?'} — ${pkg.license ?? 'unknown'}\n${'='.repeat(78)}\n\n${text}\n`);
  }
  writeFileSync(path.join(outdir, 'LICENSES.txt'), `Notepad in Nodus for Zotero bundles these packages, unmodified.\nNodus itself is AGPL-3.0-only; see LICENSE and THIRD_PARTY_NOTICES.md in the Nodus repository.\n\n${sections.join('\n')}`);
}

export async function buildZoteroNotepad(outdir, { dev = false } = {}) {
  rmSync(outdir, { recursive: true, force: true });
  mkdirSync(outdir, { recursive: true });
  const result = await build({
    entryPoints: { main: path.join(source, 'main.tsx') },
    outdir,
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'browser',
    target: ['firefox128'],
    minify: !dev,
    sourcemap: dev ? 'inline' : false,
    jsx: 'automatic',
    chunkNames: 'chunks/[name]-[hash]',
    assetNames: 'assets/[name]-[hash]',
    loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'dataurl', '.png': 'dataurl' },
    alias: { '@shared': path.join(repoRoot, 'shared') },
    define: { 'process.env.NODE_ENV': dev ? '"development"' : '"production"', global: 'globalThis' },
    legalComments: 'linked',
    metafile: true,
    logLevel: 'warning',
    plugins: [shims],
  });
  writeLicenses(outdir, result.metafile);
  const files = readdirSync(outdir, { recursive: true }).map(String);
  if (!files.includes('main.js') || !files.includes('main.css')) throw new Error('Notepad bundle incomplete');
  return { files, metafile: result.metafile };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  if (!out) { console.error('usage: build-zotero-notepad.mjs <out-dir> [--dev]'); process.exit(2); }
  buildZoteroNotepad(path.resolve(out), { dev: process.argv.includes('--dev') })
    .then(({ files, metafile }) => {
      const bytes = Object.values(metafile.outputs).reduce((sum, output) => sum + output.bytes, 0);
      console.log(`Notepad bundle: ${files.length} files, ${(bytes / 1048576).toFixed(2)} MB`);
    })
    .catch((error) => { console.error(error); process.exit(1); });
}
