// Nodus for Zotero — Settings → Backup: the zip format, what goes in, and how a backup
// lands on another computer. The live round trip is `smoke-zotero-xpi.mjs --backup-smoke`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');
const content = (name) => pathToFileURL(path.join(repoRoot, 'zotero-plugin/content', name)).href;
const zipMod = await import(content('backup-zip.sys.mjs'));
const core = await import(content('backup-core.sys.mjs'));

async function writeZip(entries) {
  const chunks = [];
  const zip = new zipMod.ZipWriter(async (b) => { chunks.push(Buffer.from(b)); });
  for (const [name, data] of entries) await zip.add(name, data);
  await zip.finish();
  return Buffer.concat(chunks);
}
const reader = (buf) => (offset, length) => new Uint8Array(buf.buffer, buf.byteOffset + offset, length);
function hasUnzip() { try { execFileSync('unzip', ['-v'], { stdio: 'ignore' }); return true; } catch (e) { return false; } }

test('zip: a round trip keeps every byte, and unzip agrees', async () => {
  const big = new Uint8Array(300000).map((_, i) => (i * 31) % 251);
  const buf = await writeZip([
    ['manifest.json', JSON.stringify({ ok: true, text: 'ñandú · 中文' }).repeat(40)],
    ['chats/profile/nodus-zotero-conversations.json', '{"a":' + '1,'.repeat(5000) + '1}'],
    ['visuals/profile/nodus-zotero-posters/p1.jpg', big],
    ['empty/profile/x.txt', ''],
  ]);
  const zip = await zipMod.openZip(reader(buf), buf.length);
  assert.deepEqual(zip.entries.map((e) => e.name), ['manifest.json', 'chats/profile/nodus-zotero-conversations.json', 'visuals/profile/nodus-zotero-posters/p1.jpg', 'empty/profile/x.txt']);
  assert.equal(zip.find('visuals/profile/nodus-zotero-posters/p1.jpg').method, zipMod.STORED, 'pictures are stored, not deflated');
  assert.equal(zip.find('chats/profile/nodus-zotero-conversations.json').method, zipMod.DEFLATE);
  assert.deepEqual(await zip.readEntry(zip.find('visuals/profile/nodus-zotero-posters/p1.jpg')), big);
  assert.match(new TextDecoder().decode(await zip.readEntry(zip.find('manifest.json'))), /ñandú · 中文/);
  if (hasUnzip()) {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'nodus-zip-'));
    try {
      writeFileSync(path.join(dir, 't.zip'), buf);
      assert.match(execFileSync('unzip', ['-t', path.join(dir, 't.zip')]).toString(), /No errors detected/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test('zip: past 65,535 entries the ZIP64 records are written and read', async () => {
  const entries = Array.from({ length: 65600 }, (_, i) => ['n/profile/f' + i + '.txt', 'x' + i]);
  const buf = await writeZip(entries);
  const zip = await zipMod.openZip(reader(buf), buf.length);
  assert.equal(zip.entries.length, 65600);
  assert.equal(new TextDecoder().decode(await zip.readEntry(zip.entries[65599])), 'x65599');
  if (hasUnzip()) {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'nodus-zip64-'));
    try {
      writeFileSync(path.join(dir, 't.zip'), buf);
      assert.match(execFileSync('unzip', ['-l', path.join(dir, 't.zip')], { maxBuffer: 64 << 20 }).toString(), /65600 files/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test('zip: damage is caught, unsafe names are refused', async () => {
  const buf = await writeZip([['a/profile/x.json', '{"x":1}'.repeat(100)]]);
  const bad = Buffer.from(buf); bad[30 + 'a/profile/x.json'.length + 4] ^= 0xff; // inside the data
  const zip = await zipMod.openZip(reader(bad), bad.length);
  await assert.rejects(zip.readEntry(zip.entries[0]), /ZIP_CRC_MISMATCH|ZIP_CORRUPT|Error/);
  await assert.rejects(zipMod.openZip(reader(Buffer.from('not a zip at all, not at all')), 28), /ZIP_NOT_A_ZIP/);
  const w = new zipMod.ZipWriter(async () => {});
  for (const name of ['../x', '/etc/passwd', 'a/../../b', 'C:/x', 'a\\b', 'a//b']) await assert.rejects(w.add(name, 'x'), /ZIP_BAD_NAME/, name);
  await w.add('ok/name.txt', 'x');
  await assert.rejects(w.add('ok/name.txt', 'y'), /ZIP_DUPLICATE_NAME/);
  assert.equal(zipMod.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('sections: everything the plugin keeps, nothing that is a model, a runtime or a log', () => {
  const plugin = ['store.js', 'concepts.js', 'posters.js', 'podcast.js', 'quiz.js', 'outline.js', 'voice.js', 'canvas-store.sys.mjs', 'reading-manager.sys.mjs',
    'custom-properties.sys.mjs', 'translation-service.sys.mjs', 'local-tts.sys.mjs', 'notepad-service.sys.mjs', 'citations-service.sys.mjs'].map((f) => read('zotero-plugin/content/' + f)).join('\n');
  // Every nodus-* store the plugin writes is in a section or deliberately excluded.
  const stores = new Set([...plugin.matchAll(/(?:join\([^;\n]*?|CACHE_DIR_NAME = |CACHE_DIR = |DECISIONS_FILE = )"(nodus-[a-z.-]+)"/g)].map((m) => m[1]));
  assert.ok(stores.size >= 14, 'found the stores: ' + [...stores].join(', '));
  const covered = new Set([...core.SECTIONS.flatMap((s) => s.sources.flatMap((x) => [x.path.split('/')[0], x.sqlite].filter(Boolean))), ...core.EXCLUDED.map((x) => x.path.split('/')[0])]);
  for (const store of stores) assert.ok(covered.has(store), store + ' is neither backed up nor excluded');
  assert.deepEqual(core.SECTION_IDS, ['settings', 'chats', 'concepts', 'visuals', 'podcasts', 'quizzes', 'outlines', 'narration', 'canvas', 'notepad', 'notes', 'reading', 'properties', 'citations', 'translations', 'semantic']);
  for (const x of ['nodus-zotero-tts', 'nodus-zotero-translate/runtime', 'nodus-zotero-translate/home', 'nodus-zotero-translate/interpreter']) {
    assert.ok(core.EXCLUDED.some((e) => e.path === x), x + ' excluded');
    assert.ok(!core.SECTIONS.some((s) => s.sources.some((src) => x.startsWith(src.path))), x + ' never inside a section');
  }
  for (const n of ['a.tmp', 'x.json.', 'db.sqlite-wal', 'db.sqlite-shm', 'db.sqlite-journal', '.DS_Store', 'f.part']) assert.ok(core.skipFile(n), n);
  for (const n of ['1-ABCD2345.json', 'index.json', 'p.jpg', '0.wav', 'nodus-evidence.sqlite']) assert.ok(!core.skipFile(n), n);
});

test('restore paths: an entry goes back only inside its own section\'s sources', () => {
  assert.deepEqual(core.placeEntry('chats/profile/nodus-zotero-conversations.json').rel, 'nodus-zotero-conversations.json');
  assert.equal(core.placeEntry('canvas/data/nodus-canvas/canvases/abc.json').root, 'data');
  assert.equal(core.placeEntry('translations/profile/nodus-zotero-translate/queue.json').section, 'translations');
  for (const bad of [
    'chats/profile/../prefs.js', 'chats/profile/prefs.js', 'chats/data/nodus-zotero-conversations.json', 'canvas/profile/nodus-canvas/x.json',
    'visuals/profile/nodus-zotero-postersX/a.jpg', 'translations/profile/nodus-zotero-translate/runtime/python', 'unknown/profile/x', 'canvas/data/nodus-canvas',
    'semantic/profile/nodus-zotero-evidence/x.sqlite-wal', 'chats/profile', 'chats/other/nodus-zotero-conversations.json',
  ]) assert.equal(core.placeEntry(bad), null, bad);
  assert.equal(core.entryName('canvas', 'data', 'nodus-canvas/canvases/a.json'), 'canvas/data/nodus-canvas/canvases/a.json');
  assert.throws(() => core.entryName('canvas', 'data', '../x'), /BACKUP_BAD_PATH/);
});

test('settings: every nodus preference travels, keys and tokens never do', () => {
  const prefs = [
    { name: 'nodus.lang', type: 'string', value: 'es' }, { name: 'nodus.accent', type: 'string', value: '#cc2936' },
    { name: 'nodus.key.openrouter', type: 'string', value: 'sk-or-secret' }, { name: 'nodus.token', type: 'string', value: 'abc' },
    { name: 'nodus.translation', type: 'string', value: JSON.stringify({ engine: 'x', apiKey: 'sk-1', nested: { access_token: 't', unit: 'token' } }) },
    { name: 'nodus.history.retentionDays', type: 'number', value: 365 }, { name: 'nodus.onboarded', type: 'boolean', value: true },
    { name: 'other.pref', type: 'string', value: 'x' }, { name: 'nodus.weird', type: 'object', value: {} },
  ];
  const out = core.exportablePrefs(prefs);
  assert.deepEqual(out.map((p) => p.name), ['nodus.accent', 'nodus.history.retentionDays', 'nodus.lang', 'nodus.onboarded', 'nodus.translation']);
  const tr = JSON.parse(out.find((p) => p.name === 'nodus.translation').value);
  assert.deepEqual(tr, { engine: 'x', nested: { unit: 'token' } }, 'key fields go, a field whose value is the word "token" stays');
  assert.ok(!JSON.stringify(out).includes('secret') && !JSON.stringify(out).includes('sk-'));
  // Import filters again: a crafted backup cannot set a key or a foreign preference.
  assert.deepEqual(core.importablePrefs({ prefs: [...prefs, { name: 'nodus.n', type: 'number', value: 1.5 }, { name: 'nodus.s', type: 'number', value: '3' }] }).map((p) => p.name), out.map((p) => p.name));
});

test('items: the data is indexed by Zotero library and item key', () => {
  assert.deepEqual(core.refFromName('1-ABCD2345.json'), { libraryID: 1, key: 'ABCD2345' });
  assert.deepEqual(core.refFromName('12-ABCD2345-1796145559602-x.f32'), { libraryID: 12, key: 'ABCD2345' });
  assert.equal(core.refFromName('index.json'), null);
  assert.equal(core.refFromName('1-abcd2345.json'), null);
  const refs = core.refsFromJson({
    conversations: [{ zoteroItem: { libraryID: 1, key: 'AAAA1111' }, sourceIdentity: 'current:1:BBBB2222,3:CCCC3333' }],
    card: { data: { ref: { libraryID: 3, key: 'DDDD4444' } } }, poster: { libraryID: 1, itemKey: 'EEEE5555' }, noise: 'time 10:30 and 1:abc',
  });
  assert.deepEqual(refs.map(core.refId).sort(), ['1:AAAA1111', '1:BBBB2222', '1:EEEE5555', '3:CCCC3333', '3:DDDD4444']);
  const index = core.createRefIndex();
  index.add(refs, 'chats/profile/nodus-zotero-conversations.json');
  index.add([core.refFromName('1-AAAA1111.json')], 'quizzes/profile/nodus-zotero-quiz/1-AAAA1111.json');
  assert.deepEqual(index.libraries(), [1, 3]);
  assert.deepEqual(index.list()[0], { libraryID: 1, key: 'AAAA1111', files: ['chats/profile/nodus-zotero-conversations.json', 'quizzes/profile/nodus-zotero-quiz/1-AAAA1111.json'] });
});

test('another computer: groups are matched by group ID, ids and file names follow', () => {
  const here = { userLibraryID: 1, groupLibraryID: (g) => ({ 555: 4, 777: 3 })[g] ?? null };
  const { map, missing } = core.libraryMap([
    { libraryID: 1, type: 'user' }, { libraryID: 3, type: 'group', groupID: 555, name: 'Lab' }, { libraryID: 4, type: 'group', groupID: 777 },
    { libraryID: 9, type: 'group', groupID: 999, name: 'Gone' },
  ], here);
  assert.deepEqual(map, { 3: 4, 4: 3 }, 'two groups swapped places');
  assert.deepEqual(missing.map((l) => l.name), ['Gone']);
  assert.equal(core.remapName('3-ABCD2345.json', map), '4-ABCD2345.json');
  assert.equal(core.remapName('4-ABCD2345-17961-x.f32', map), '3-ABCD2345-17961-x.f32');
  assert.equal(core.remapName('1-ABCD2345.json', map), '1-ABCD2345.json');
  const doc = { a: { libraryID: 3, key: 'ABCD2345' }, b: { libraryID: 4, itemKey: 'EFGH6789' }, c: { libraryID: 3, count: 2 }, s: 'current:3:ABCD2345,1:ZZZZ9999', t: 'v3:ABCD' };
  const moved = core.remapJson(doc, map);
  assert.deepEqual(moved, { a: { libraryID: 4, key: 'ABCD2345' }, b: { libraryID: 3, itemKey: 'EFGH6789' }, c: { libraryID: 3, count: 2 }, s: 'current:4:ABCD2345,1:ZZZZ9999', t: 'v3:ABCD' });
  assert.equal(doc.a.libraryID, 3, 'the input is not changed');
  assert.equal(core.remapJson(doc, {}), doc, 'same libraries: nothing is rewritten');
});

test('manifest: what a backup says about itself, and what an import accepts', () => {
  const m = core.buildManifest({ createdAt: Date.UTC(2026, 11, 5), pluginVersion: '5.21.0.9', zoteroVersion: '10.0.9', sections: [{ id: 'chats', files: 1, bytes: 100 }], libraries: [{ libraryID: 1, type: 'user' }], items: 3, prefs: 20 });
  assert.equal(core.checkManifest(m), m);
  assert.throws(() => core.checkManifest({ format: 'other' }), /BACKUP_NOT_NODUS/);
  assert.throws(() => core.checkManifest({ ...m, formatVersion: core.FORMAT_VERSION + 1 }), /BACKUP_TOO_NEW/);
  assert.match(core.readme(m), /Not included: API keys, tokens and sign-ins; downloaded models, runtimes and voices; logs and temporary files\./);
  assert.equal(core.formatBytes(1536, 'en'), '1.5 KB');
});

test('wiring: a Settings card, the restore before anything opens its files, in the XPI', () => {
  const html = read('zotero-plugin/content/sidebar.html');
  const js = read('zotero-plugin/content/sidebar.js');
  const boot = read('zotero-plugin/bootstrap.js');
  const svc = read('zotero-plugin/content/backup-service.sys.mjs');
  assert.match(html, /<section class="nd-set" data-set="backup">/);
  for (const id of core.SECTION_IDS) for (const lang of ['en', 'es']) {
    const block = lang === 'en' ? js.slice(js.indexOf('  en: {'), js.indexOf('  es: {')) : js.slice(js.indexOf('  es: {'));
    assert.match(block, new RegExp(`"backup\\.sec\\.${id}":`), `${id} named in ${lang}`);
  }
  assert.match(js, /NS\.importModule\("backup-service\.sys\.mjs"\)/);
  assert.match(js, /env: window/, 'deflate comes from the window');
  assert.match(js, /Zotero\.Utilities\.Internal\.quitZotero\(true\)/);
  const apply = boot.indexOf('await Nodus.backup.applyPending()');
  assert.ok(apply > 0 && apply < boot.indexOf('Nodus.databases.start()') && apply < boot.indexOf('Nodus.canvas.start') && apply < boot.indexOf('Nodus.readingManager.start'), 'restore runs first');
  assert.match(svc, /VACUUM INTO/, 'the open index database is copied through SQLite');
  assert.match(svc, /REPLACED/, 'what a restore replaces is moved aside, not deleted');
  assert.doesNotMatch(svc, /LoginManager|loginManager|getSecureKey|readSecureKey/, 'the password store is never read');
  const build = read('scripts/build-zotero-xpi.mjs');
  for (const f of ['backup-zip.sys.mjs', 'backup-core.sys.mjs', 'backup-service.sys.mjs']) assert.match(build, new RegExp(f.replace(/\./g, '\\.')));
});

test('Zotero notes: one JSON per note, placed and remapped like any item file, never overwritten on restore', () => {
  assert.equal(core.noteRel(1, 'ABCD2345'), 'nodus-notepad-notes/1-ABCD2345.json');
  assert.throws(() => core.noteRel(1, '../x'));
  const placed = core.placeEntry('notes/data/' + core.noteRel(3, 'ABCD2345'));
  assert.equal(placed.section, 'notes');
  assert.equal(placed.root, 'data');
  assert.equal(core.placeEntry('notes/profile/nodus-notepad-notes/1-ABCD2345.json'), null, 'only under the data directory');
  assert.equal(core.remapName('3-ABCD2345.json', { 3: 7 }), '7-ABCD2345.json');
  const record = { format: core.NOTE_FORMAT, libraryID: 3, key: 'ABCD2345', parentKey: 'PARENT01', html: '<div data-schema-version="9"><p>Draft</p></div>' };
  assert.equal(core.remapJson(record, { 3: 7 }).libraryID, 7, 'the library follows the map');
  assert.deepEqual(core.refsFromJson(record).map((r) => r.key).sort(), ['ABCD2345', 'PARENT01'], 'the note and its parent are listed in items.json');
  assert.equal(core.noteRestoreAction(record, null), 'create');
  assert.equal(core.noteRestoreAction(record, { isNote: true, html: record.html }), 'same');
  assert.equal(core.noteRestoreAction(record, { isNote: true, html: '<div><p>Edited since</p></div>' }), 'history', 'a newer note is kept; the backup becomes a version');
  assert.equal(core.noteRestoreAction(record, { isNote: false, html: '' }), 'copy');
  for (const bad of [null, {}, { ...record, format: 'other' }, { ...record, key: 'bad' }, { ...record, html: 3 }]) assert.equal(core.noteRestoreAction(bad, null), 'skip');
});
