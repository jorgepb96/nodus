// An archive document is shown from the vault's own protocol, never from a copy in memory.
//
// ArchiveItemDetail used to fetch the image bytes and create an object URL when they arrived; if
// the detail closed first, that URL (and the bytes behind it) stayed alive for the rest of the
// session. The protocol streams the stored attachment, so there is nothing to release.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire, Module } from 'node:module';

const root = process.cwd();
const require = createRequire(path.join(root, 'package.json'));
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
  try { Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true, writable: true }); } catch { /* read-only global */ }
}
globalThis.localStorage = dom.window.localStorage;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver = class { observe() {} disconnect() {} };

const live = new Set();
let created = 0;
URL.createObjectURL = () => { const url = `blob:test/${++created}`; live.add(url); return url; };
URL.revokeObjectURL = (url) => { live.delete(url); };
const calls = [];
dom.window.nodus = new Proxy({
  getArchiveItemBlob: async () => { calls.push(['blob']); return null; },
  openArchiveItemFile: async (id) => { calls.push(['open', id]); },
  saveArchiveItemFile: async (id) => { calls.push(['save', id]); return null; },
}, {
  get(target, key) { if (key in target) return target[key]; if (typeof key === 'string' && /^on[A-Z]/.test(key)) return () => () => {}; if (typeof key === 'string' && (key.startsWith('list') || key.startsWith('suggest'))) return async () => []; return async () => null; },
});

const bundle = build({
  stdin: { contents: "export { ArchiveItemDetail } from './src/components/ArchiveItemDetail';", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty', '.svg': 'empty', '.png': 'empty', '.webp': 'empty', '.woff2': 'empty' }, logLevel: 'silent',
}).then(result => {
  const module = new Module(path.join(root, 'scripts', 'archive-image-object-url.cjs'));
  module.paths = Module._nodeModulePaths(root);
  module._compile(result.outputFiles[0].text, module.id);
  return module.exports;
});

const item = { itemId: 'i1', folderId: null, title: 'Parish record', kind: 'image', fileName: 'r.png', mimeType: 'image/png', bytes: 4, hasBlob: true,
  extractedText: null, description: null, source: null, contentHash: null, docType: null, metadata: null, year: null, linkedPersons: [], tags: [], folderIds: [] };

async function withDetail(over, check) {
  const { ArchiveItemDetail } = await bundle;
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const rootNode = createRoot(container);
  await React.act(async () => { rootNode.render(React.createElement(ArchiveItemDetail, { item: { ...item, ...over }, isGenealogy: true, onClose: () => {}, onChanged: async () => {} })); });
  try { await check(React); } finally { await React.act(async () => { rootNode.unmount(); }); container.remove(); }
}

test('an image and a PDF are shown from the vault protocol, with no copy in memory', async () => {
  await withDetail({}, () => {
    assert.match(document.body.querySelector('img[alt="Parish record"]')?.getAttribute('src') ?? '', /^nodus-archive:\/\/item\/i1\/r\.png\?v=/);
  });
  await withDetail({ kind: 'pdf', fileName: 'acta 1.pdf', mimeType: 'application/pdf' }, () => {
    assert.match(document.body.querySelector('[data-testid="archive-preview-pdf"]')?.getAttribute('src') ?? '', /^nodus-archive:\/\/item\/i1\/acta%201\.pdf\?v=/);
  });
  assert.equal(live.size, 0);
  assert.equal(calls.filter(([name]) => name === 'blob').length, 0);
});

test('a document can be opened and downloaded, unless it has no file', async () => {
  await withDetail({}, async (React) => {
    for (const id of ['archive-open-file', 'archive-save-file']) {
      await React.act(async () => { document.body.querySelector(`[data-testid="${id}"]`).click(); });
    }
  });
  assert.deepEqual(calls, [['open', 'i1'], ['save', 'i1']]);
  await withDetail({ hasBlob: false, fileName: null }, () => {
    assert.equal(document.body.querySelector('[data-testid="archive-open-file"]'), null);
    assert.equal(document.body.querySelector('[data-testid="archive-save-file"]'), null);
  });
});
