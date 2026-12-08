// The attachment stored on an archive item can be viewed, opened and saved: the protocol serves
// its bytes by range, "open" hands a private temporary copy to the system, "download" asks where.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installRuntimeHooks, repoRoot } from './lib/tsRuntimeHooks.mjs';

const require = createRequire(import.meta.url);
const flag = '--electron-archive-item-files';
if (!process.argv.includes(flag)) {
  execFileSync(path.join(repoRoot, 'node_modules/.bin/electron'), [fileURLToPath(import.meta.url), flag],
    { cwd: repoRoot, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit' });
  process.exit(0);
}

const root = await mkdtemp(path.join(os.tmpdir(), 'nodus-archive-item-files-'));
const protocols = new Map();
const opened = [];
let saveAnswer = { canceled: true };
let offered = null;
installRuntimeHooks(root, {
  protocol: { registerSchemesAsPrivileged() {}, handle: (scheme, handler) => protocols.set(scheme, handler) },
  shell: { openPath: async (target) => { opened.push(target); return ''; } },
  dialog: { showSaveDialog: async (_window, options) => { offered = options.defaultPath; return saveAnswer; } },
});

try {
  const repo = require(path.join(repoRoot, 'electron/db/archiveRepo.ts'));
  const { registerArchiveProtocol } = require(path.join(repoRoot, 'electron/archiveProtocol.ts'));
  const { registerArchiveIpc } = require(path.join(repoRoot, 'electron/ipc/archive.ts'));
  const handlers = new Map();
  registerArchiveIpc({ h: (channel, handler) => handlers.set(channel, handler), getWindow: () => null });
  registerArchiveProtocol();
  const serve = protocols.get('nodus-archive');
  const call = (channel, ...args) => handlers.get(channel)({}, ...args);

  const bytes = Buffer.from('%PDF-1.4 synthetic document');
  const item = repo.createItem({ title: 'Acta de prueba', kind: 'pdf', fileName: '../acta: 1/2.pdf', mimeType: 'application/pdf', blob: bytes });
  const bare = repo.createItem({ title: 'Nota sin archivo', kind: 'text', extractedText: 'Texto' });

  const whole = await serve(new Request(`nodus-archive://item/${item.itemId}/acta%201.pdf?v=1`));
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('content-type'), 'application/pdf');
  assert.ok(Buffer.from(await whole.arrayBuffer()).equals(bytes));
  const part = await serve(new Request(`nodus-archive://item/${item.itemId}`, { headers: { Range: 'bytes=0-4' } }));
  assert.equal(part.status, 206);
  assert.equal(Buffer.from(await part.arrayBuffer()).toString(), '%PDF-');
  assert.equal((await serve(new Request(`nodus-archive://item/${bare.itemId}`))).status, 404, 'an item without a file has nothing to serve');
  assert.equal((await serve(new Request(`nodus-archive://other/${item.itemId}`))).status, 400);

  await call('archive:openItemFile', item.itemId);
  assert.equal(opened.length, 1);
  assert.ok(opened[0].startsWith(root + path.sep) && path.basename(path.dirname(opened[0])) === item.itemId, 'the copy stays in its own temporary folder');
  assert.doesNotMatch(path.basename(opened[0]), /[<>:"/\\|?*]/);
  assert.ok(opened[0].endsWith('.pdf'), 'the extension survives, or no application would open it');
  assert.ok(fs.readFileSync(opened[0]).equals(bytes));
  if (process.platform !== 'win32') assert.equal(fs.statSync(opened[0]).mode & 0o077, 0, 'only the user can read the copy');

  assert.equal(await call('archive:saveItemFile', item.itemId), null, 'a cancelled dialog saves nothing');
  const target = path.join(root, 'elegido.pdf');
  saveAnswer = { canceled: false, filePath: target };
  assert.equal(await call('archive:saveItemFile', item.itemId), target);
  assert.ok(offered.endsWith('.pdf'));
  assert.ok(fs.readFileSync(target).equals(bytes));
  await assert.rejects(call('archive:openItemFile', bare.itemId));

  require(path.join(repoRoot, 'electron/db/database.ts')).closeDb();
  console.log('Archive item files test passed!');
} finally {
  await rm(root, { recursive: true, force: true });
}
