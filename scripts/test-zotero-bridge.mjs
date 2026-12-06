// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only

// Nodus's side of Nodus for Zotero: the local bridge the plugin talks to, the
// installer and how the release ships the plugin. The plugin itself is
// developed, tested and released in jorgepb96/nodus-for-zotero.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';
import { LATEST_FEED_URL, LATEST_XPI_URL, REQUIRED_XPI_ENTRIES, checkXpi, fetchZoteroPlugin, newestEntry } from './fetch-zotero-xpi.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSource = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');

test('security: Zotero bridge is authenticated, non-reflective, owner-only and removed on stop', () => {
  const server = readSource('electron/zotero-plugin/server.ts');
  assert.ok(server.indexOf("urlPath === '/api/z/health'") > server.indexOf('hasValidToken(req, token)'), 'health route is after bearer validation');
  assert.doesNotMatch(server.slice(server.indexOf('function setCors'), server.indexOf('function describeError')), /allowedOrigin\s*=.*:\s*origin/, 'Zotero CORS never reflects a request origin');
  assert.match(server, /chmod\(bridgePath, 0o600\)/);
  assert.match(server, /chmod\(dir, 0o700\)/);
  assert.match(server, /messages\.length > 60/);
  assert.match(server, /model requested|modelo solicitado|modelos configurados/);
  assert.match(server, /rm\(path\.join\(bridgeDir\(\), 'zotero-bridge\.json'\)/);
  assert.match(server, /UNTRUSTED SOURCE DATA/);
  const installer = readSource('electron/zotero-plugin/install.ts');
  assert.doesNotMatch(installer, /user_pref\("extensions\.(?:startupScanScopes|autoDisableScopes)"/, 'installer does not weaken global add-on policy');
  assert.doesNotMatch(installer, /path\.join\(profile, 'extensions'\)/, 'installer never sideloads into a Zotero profile');
  assert.match(installer, /official Add-ons flow|official Add-ons UI/);
});

test('scope: group and personal Zotero keys cannot collide at the server boundary', () => {
  const server = readSource('electron/zotero-plugin/server.ts');
  const liveRelations = readSource('electron/ai/liveRelations.ts');
  assert.match(server, /export function canonicalZoteroSourceKey/);
  assert.match(server, /const currentKey = canonicalLibraryItemKey\(context\)/);
  assert.match(server, /sourceKeys\.has\(passage\.zoteroKey\)/);
  assert.match(liveRelations, /attachmentKey: source\?\.attachment_key \|\| null/, 'retrieved passages retain their exact attachment provenance');
  assert.match(server, /p\.zoteroKey === currentKey && p\.attachmentKey === currentAttachmentKey/, 'bare page chips are emitted only for the exact open attachment');
  assert.match(server, /navigablePage \? `\[\[p:\$\{pageLabel\}\]\] ` : pageLabel \? `\(p\. \$\{pageLabel\}\) `/, 'other-source page labels remain non-actionable text');
  assert.match(server, /citations:\s*\{[\s\S]*gaps:[\s\S]*zotero:/, 'server returns exact citation allow-lists with its stream metadata');
});

test('#reasoning: sidebar + server wire the selector through', () => {
  const server = readSource('electron/zotero-plugin/server.ts');
  assert.ok(/reasoning/.test(server) && server.includes('ReasoningEffort'), 'connected server honors reasoning');
});

test('agentic retrieval: both modes use a validated two-round planner', () => {
  const server = readSource('electron/zotero-plugin/server.ts');
  assert.ok(server.includes("urlPath === '/api/z/retrieval-plan'"));
  assert.ok(server.includes('safeRetrievalPlan'));
  assert.ok(server.includes('every named entity, requested sub-question'));
  assert.match(server, /\.slice\(0, 3\)/, 'query expansion is bounded');
  assert.match(server, /\.slice\(0, 4\)/, 'page requests are bounded');
  assert.ok(server.includes('omit tangential neighboring facts'));
});

test('voice setup guide: numbered steps with links for every reason listening is unavailable', () => {
  assert.match(readSource('src/App.tsx'), /target\.kind === 'narration-settings'/, 'Nodus opens its Narration settings for the plugin');
});

test('chat modes: a role layer after the fixed rules, chosen per chat, in both modes', () => {
  assert.match(readSource('electron/zotero-plugin/server.ts'), /CITE_INSTRUCTIONS,[\s\S]{0,200}\.\.\.\(agentInstructions \? \[agentInstructions\] : \[\]\)/, 'Nodus puts the plugin instructions after its own rules');
});

test('source scopes: the trash is never a source; Nodus scopes passages and ideas to several sources', () => {
  const server = readSource('electron/zotero-plugin/server.ts');
  assert.match(server, /searchCopilotPassages\(lastUserText, sourceKeys\.size > 1 \? 50 : 8\)/);
  assert.match(server, /sourceKeys\.has\(passage\.zoteroKey\)\)\.slice\(0, 8\)/);
  assert.match(server, /if \(useIdeas && sourceKeys\.size > 1 && !\(work && workInScope\)\) \{[\s\S]{0,400}getIdeasByWork\(scopedWork\.nodus_id, 10, 0\)/);
});

test('desktop ships the Nodus for Zotero XPI and leaves installation to Zotero', () => {
  const install = readSource('electron/zotero-plugin/install.ts');
  const beforePack = readSource('build/beforePack.cjs');
  const fetcher = readSource('scripts/fetch-zotero-xpi.mjs');
  const pkg = JSON.parse(readSource('package.json'));
  assert.match(install, /dist-zotero.*PLUGIN_XPI_NAME/s);
  assert.match(install, /fs\.copyFile\(packagedXpiPath\(\), destXpi\)/);
  assert.match(install, /ort-wasm-simd-threaded\.jsep\.wasm/);
  assert.match(install, /icons\/nodus\.svg/);
  assert.doesNotMatch(install, /addLocalFolder/);
  assert.doesNotMatch(install, /path\.join\(profile, 'extensions'\)/);
  assert.match(install, /ok: false[\s\S]*Herramientas → Complementos/);
  for (const entry of REQUIRED_XPI_ENTRIES) assert.ok(install.includes(`'${entry}'`), `install.ts requires ${entry} too`);
  assert.match(beforePack, /fetch-zotero-xpi\.mjs/);
  assert.equal(pkg.scripts['zotero:xpi'], 'node scripts/fetch-zotero-xpi.mjs');
  assert.match(fetcher, /jorgepb96\/nodus-for-zotero/);
  assert.ok(pkg.build.extraResources.some((entry) => entry.from === 'dist-zotero/nodus-zotero.xpi' && entry.to === 'zotero/nodus-zotero.xpi'));
  assert.ok(pkg.build.extraResources.some((entry) => entry.from === 'dist-zotero/updates.json'));
  assert.ok(!pkg.build.files.some((entry) => entry.startsWith('zotero-plugin/')), 'the plugin sources are no longer in this repository');
});

test('stable release attaches the Nodus for Zotero assets and blocks publication until they check out', () => {
  const workflow = readSource('.github/workflows/release-build.yml');
  const pluginJob = workflow.slice(workflow.indexOf('  build-zotero-plugin:'), workflow.indexOf('  verify-and-publish:'));
  const verificationJob = workflow.slice(workflow.indexOf('  verify-and-publish:'));
  assert.match(pluginJob, /if: inputs\.channel == 'latest'/, 'a prerelease never becomes an update source');
  assert.match(pluginJob, /needs: prepare-release/, 'plugin assembly can overlap native builds after the shared draft exists');
  assert.match(pluginJob, /npm run zotero:xpi/, 'the release fetches the Latest plugin');
  assert.match(pluginJob, /dist-zotero\/nodus-zotero\.xpi/, 'the release uploads the fixed-name XPI');
  assert.match(pluginJob, /dist-zotero\/updates\.json/, 'the release uploads the update manifest older plugins read');
  assert.match(verificationJob, /- build-zotero-plugin/, 'publication waits for the plugin job');
  assert.match(verificationJob, /nodus-for-zotero\/releases\/download\/v/, 'the feed must link a Nodus for Zotero release tag');
  assert.match(verificationJob, /does not match updates\.json/, 'publication checks the XPI hash');
});

function feedFor(bytes, version, link = `https://github.com/jorgepb96/nodus-for-zotero/releases/download/v${version}/nodus-zotero.xpi`) {
  return { addons: { 'nodus-zotero@nodus.app': { updates: [
    { version: '5.21.0.17', update_link: 'https://github.com/jorgepb96/nodus-for-zotero/releases/download/v5.21.0.17/nodus-zotero.xpi', update_hash: `sha256:${'0'.repeat(64)}` },
    { version, update_link: link, update_hash: `sha256:${createHash('sha256').update(bytes).digest('hex')}` },
  ] } } };
}

function fakeXpi(version, { id = 'nodus-zotero@nodus.app', skip = null } = {}) {
  const zip = new AdmZip();
  for (const entry of REQUIRED_XPI_ENTRIES) {
    if (entry === skip) continue;
    zip.addFile(entry, Buffer.from(entry === 'manifest.json' ? JSON.stringify({ version, applications: { zotero: { id } } }) : entry));
  }
  return zip.toBuffer();
}

test('fetch: the newest feed entry, its hash and the XPI manifest must agree', async () => {
  assert.equal(LATEST_FEED_URL, 'https://github.com/jorgepb96/nodus-for-zotero/releases/latest/download/updates.json');
  assert.equal(LATEST_XPI_URL, 'https://github.com/jorgepb96/nodus-for-zotero/releases/latest/download/nodus-zotero.xpi');
  const bytes = fakeXpi('5.22.0');
  const feed = feedFor(bytes, '5.22.0');
  const entry = newestEntry(feed);
  assert.equal(entry.version, '5.22.0', 'the highest version wins whatever the order');
  assert.equal(checkXpi(bytes, entry).version, '5.22.0');
  assert.throws(() => checkXpi(Buffer.concat([bytes, Buffer.from('x')]), entry), /hash/);
  const other = fakeXpi('5.22.1');
  assert.throws(() => checkXpi(other, { ...entry, update_hash: feedFor(other, '5.22.0').addons['nodus-zotero@nodus.app'].updates[1].update_hash }), /5\.22\.1/);
  const missing = fakeXpi('5.22.0', { skip: 'icons/nodus.svg' });
  assert.throws(() => checkXpi(missing, newestEntry(feedFor(missing, '5.22.0'))), /icons\/nodus\.svg/);
  const foreign = fakeXpi('5.22.0', { id: 'other@example.org' });
  assert.throws(() => checkXpi(foreign, newestEntry(feedFor(foreign, '5.22.0'))), /not nodus-zotero/);
  assert.throws(() => newestEntry(feedFor(bytes, '5.22.0', 'https://example.org/nodus-zotero.xpi')), /not a jorgepb96\/nodus-for-zotero release/);
  assert.throws(() => newestEntry(feedFor(bytes, '5.22.0', 'https://github.com/jorgepb96/nodus-for-zotero/releases/download/v5.21.9/nodus-zotero.xpi')), /from the v5\.21\.9 release/);
  assert.throws(() => newestEntry({ addons: {} }), /no entries/);
});

test('fetch: writes the feed and the XPI, and reuses an XPI that already matches', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'nodus-zotero-fetch-'));
  try {
    const bytes = fakeXpi('5.22.0');
    const feed = Buffer.from(JSON.stringify(feedFor(bytes, '5.22.0')));
    const requested = [];
    const fetchImpl = async (url) => {
      requested.push(String(url));
      const body = String(url).endsWith('updates.json') ? feed : String(url).endsWith('v5.22.0/nodus-zotero.xpi') ? bytes : null;
      return body ? { ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) } : { ok: false, status: 404 };
    };
    const first = await fetchZoteroPlugin({ outDir: dir, fetchImpl });
    assert.equal(first.version, '5.22.0');
    assert.equal(first.reused, false);
    assert.deepEqual(readFileSync(path.join(dir, 'nodus-zotero.xpi')), bytes);
    assert.deepEqual(readFileSync(path.join(dir, 'updates.json')), feed);
    const second = await fetchZoteroPlugin({ outDir: dir, fetchImpl });
    assert.equal(second.reused, true);
    assert.equal(requested.filter((url) => url.endsWith('.xpi')).length, 1, 'beforePack runs per architecture without downloading twice');
    await assert.rejects(fetchZoteroPlugin({ outDir: dir, fetchImpl: async () => ({ ok: false, status: 503 }) }), /HTTP 503/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
