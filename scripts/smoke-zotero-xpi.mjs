#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only

// Opt-in live Zotero smoke test. It launches the real Zotero binary with a
// disposable profile, enables foreign-extension scanning only in that profile,
// and proves that the built XPI is registered, active and actually reaches its
// bootstrap startup, opens its evidence database, persists encrypted credentials
// and item conversation history across a restart, and exits normally. The user's
// Zotero profile and library are never opened.
import { spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argValue = (name) => {
  const exact = process.argv.indexOf(name);
  if (exact >= 0) return process.argv[exact + 1];
  return process.argv.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1);
};
const automaticPreparationSmoke = process.argv.includes('--automatic-preparation-smoke');
const embeddingContextSwitchSmoke = process.argv.includes('--embedding-context-switch-smoke');
const embeddingSwitchSmoke = process.argv.includes('--embedding-switch-smoke');
const embeddingBenchmark = process.argv.includes('--embedding-benchmark');
const benchmarkOutput = path.resolve(argValue('--benchmark-output') || path.join(repoRoot, 'audit/zotero-embeddings/native-results.json'));
const benchmarkFixture = JSON.parse(readFileSync(path.join(repoRoot, 'scripts/fixtures/zotero-embeddings/retrieval.json'), 'utf8'));
const keepProfile = process.argv.includes('--keep-profile');
// --layout-smoke: Reading Notes, Reading and the podcast-free tabs measured in the real
// Gecko of this Zotero, at a narrow and a wide sidebar, with PNG captures in --shots-dir.
// --update-smoke: an in-place update to a newer build while the sidebar is open must run
// the new build's scripts without restarting Zotero.
// --classic-scrollbars: always-visible scrollbars (a mouse, or "Show scroll bars: Always").
const layoutSmoke = process.argv.includes('--layout-smoke');
const updateSmoke = process.argv.includes('--update-smoke');
const classicScrollbars = process.argv.includes('--classic-scrollbars');
// --canvas-smoke: Research Canvas in the real window with synthetic sources: the library
// button, Add to Canvas, cards linked to Zotero, sanitized HTML, PNG/SVG/PDF export, a
// backup round trip, a removed card that leaves Zotero alone, and a source deleted in
// Zotero shown as unavailable. Captures go to --shots-dir.
const canvasSmoke = process.argv.includes('--canvas-smoke');
// --backup-smoke: Settings → Backup on synthetic data in every section: export, check that
// no key, model or runtime is in the zip, wipe, stage the import, then the normal restart
// (phase 3) must put every file and preference back before anything opens them.
const backupSmoke = process.argv.includes('--backup-smoke');
// --notepad-smoke: Notepad on synthetic notes: the sidebar tab and its explorer (a
// standalone note linked to a reference listed under that reference), the window, the
// picker of Add to Notepad, an insertion into the open note, PDF/Word/HTML/Markdown
// exports written for real, and the Zotero notes of a backup restored without
// overwriting a note edited since. Captures go to --shots-dir.
const notepadSmoke = process.argv.includes('--notepad-smoke');

// --citations-smoke: Smart Citations on four synthetic PDFs (author-year, numeric, Spanish
// footnotes, endnotes) against a small library: off by default, states drawn, hover and
// click popover, toolbar balloon, zoom and rotation, Settings, and everything gone when off.
const citationsSmoke = process.argv.includes('--citations-smoke');
const citationFixtures = path.join(repoRoot, 'scripts/fixtures/zotero-citations');
const timeoutMs = Number(argValue('--timeout-ms') || process.env.ZOTERO_SMOKE_TIMEOUT_MS || 90_000);
const xpiPath = path.resolve(argValue('--xpi') || path.join(repoRoot, 'dist-zotero', 'nodus-zotero.xpi'));
const defaultBins = {
  darwin: '/Applications/Zotero.app/Contents/MacOS/zotero',
  win32: 'C:\\Program Files\\Zotero\\zotero.exe',
  linux: '/usr/bin/zotero',
};
const zoteroBin = argValue('--zotero-bin') || process.env.ZOTERO_BIN || defaultBins[process.platform];

if (!zoteroBin || !existsSync(zoteroBin)) throw new Error(`Zotero binary not found: ${zoteroBin || '(unset)'}`);
if (!existsSync(xpiPath)) throw new Error(`XPI not found: ${xpiPath}`);
if (!Number.isFinite(timeoutMs) || timeoutMs < 5_000) throw new Error('--timeout-ms must be at least 5000');

const zip = new AdmZip(xpiPath);
for (const entry of zip.getEntries()) if (!entry.isDirectory) entry.getData();
const manifest = JSON.parse(zip.readAsText('manifest.json'));
const addon = manifest.applications?.zotero ?? {};
if (!addon.id || !manifest.version || !/^https:\/\//.test(addon.update_url ?? '')) {
  throw new Error('XPI manifest must include version, applications.zotero.id and the Zotero-required HTTPS update_url');
}

const profileDir = mkdtempSync(path.join(os.tmpdir(), 'nodus-zotero-live-smoke-'));
const dataDir = path.join(profileDir, 'data');
const extensionsDir = path.join(profileDir, 'extensions');
const backupExpectPath = path.join(profileDir, 'backup-expect.json');
const installedXpi = path.join(extensionsDir, `${addon.id}.xpi`);
mkdirSync(dataDir, { recursive: true });
mkdirSync(extensionsDir, { recursive: true });
cpSync(xpiPath, installedXpi);
// A minimal authored PDF exercises the actual Zotero reader/text extractor.
const automaticPdfPath = path.join(profileDir, 'synthetic-automatic.pdf');
const shotsDir = path.resolve(argValue('--shots-dir') || path.join(profileDir, 'shots'));
if (layoutSmoke || canvasSmoke || backupSmoke || notepadSmoke || citationsSmoke) mkdirSync(shotsDir, { recursive: true });
// The update build: the same XPI at a higher version whose store.js announces itself.
const updateVersion = manifest.version.split('.').slice(0, -1).concat('999').join('.');
const updateXpiPath = path.join(profileDir, 'nodus-update.xpi');
if (updateSmoke) {
  const next = new AdmZip(xpiPath);
  next.updateFile('manifest.json', Buffer.from(JSON.stringify({ ...manifest, version: updateVersion }, null, 2)));
  next.updateFile('content/store.js', Buffer.concat([Buffer.from(`window.NodusUpdateProbe = ${JSON.stringify(updateVersion)};\n`), next.readFile('content/store.js')]));
  // A dependency gains an export that the updated Reading Notes module needs, as in
  // 5.21.0.3: a stale cached dependency makes the new module fail to load.
  next.updateFile('content/annotation-data.sys.mjs', Buffer.concat([next.readFile('content/annotation-data.sys.mjs'), Buffer.from(`\nexport const NODUS_UPDATE_PROBE = ${JSON.stringify(updateVersion)};\n`)]));
  next.updateFile('content/reading-notes.sys.mjs', Buffer.concat([next.readFile('content/reading-notes.sys.mjs'), Buffer.from('\nexport { NODUS_UPDATE_PROBE as updateProbe } from "./annotation-data.sys.mjs";\n')]));
  next.writeZip(updateXpiPath);
}
if (automaticPreparationSmoke || layoutSmoke || canvasSmoke || backupSmoke) {
  const stream = 'BT /F1 12 Tf 50 750 Td (Randomization balances confounders between treatment groups.) Tj 0 -20 Td (Allocation concealment prevents prediction of treatment assignment.) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream'];
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  for (let i = 0; i < objects.length; i++) { offsets.push(Buffer.byteLength(pdf)); pdf += (i + 1) + ' 0 obj\n' + objects[i] + '\nendobj\n'; }
  const xref = Buffer.byteLength(pdf);
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  writeFileSync(automaticPdfPath, pdf);
}
// A separate diagnostic add-on requests a normal quit only after the host has
// verified startup. It never closes Nodus resources itself: that is the test.
const quitRequestPath = path.join(profileDir, 'request-normal-quit');
const driver = new AdmZip();
const driverID = 'nodus-live-smoke@example.invalid';
driver.addFile('manifest.json', Buffer.from(JSON.stringify({
  manifest_version: 2, name: 'Nodus isolated smoke driver', version: '1.0',
  applications: { zotero: {
    id: driverID, strict_min_version: '9.0', strict_max_version: '11.*',
    update_url: 'https://example.invalid/updates.json',
  } },
})));
driver.addFile('bootstrap.js', Buffer.from(`
var timer;
function install() {}
function uninstall() {}
function onMainWindowLoad() {}
function onMainWindowUnload() {}
function shutdown() { if (timer) clearTimeout(timer); }
function startup() {
  async function check() {
    try {
      if (await IOUtils.exists(${JSON.stringify(quitRequestPath)})) {
        await Zotero.uiReadyPromise;
        const win = Zotero.getMainWindow();
        const store = win?.document.getElementById('nodus-sidebar-frame')?.contentWindow?.NodusStore;
        // Bootstrap finishes before the sidebar's content scripts necessarily do.
        // Zotero 11 loads a library tab only when it is selected: with a restored reader
        // tab in front there is no library toolbar yet, so no button to wait for.
        const views = Array.isArray(win?.ZoteroPane?.libraryViews) ? win.ZoteroPane.libraryViews : null;
        const libraryPending = !!views && !views.some(view => view.loaded);
        if (!store || (!libraryPending && !win.document.getElementById('nodus-tb-button'))) {
          timer = setTimeout(check, 250);
          return;
        }
        const stats = await store.evidenceCacheStats();
        if (!(await IOUtils.exists(stats.database))) throw new Error('Evidence database missing');
        const phase = await IOUtils.readUTF8(${JSON.stringify(quitRequestPath)});
        function expect(value, message) { if (!value) throw new Error(message); }
        if (phase === 'save-credentials' && ${automaticPreparationSmoke}) {
          const frame = win.document.getElementById('nodus-sidebar-frame').contentWindow;
          const waitUntil = async fn => { const deadline = Date.now() + 90000; while (!(await fn())) { if (Date.now() > deadline) throw new Error('Automatic preparation timeout'); await new Promise(resolve => setTimeout(resolve, 100)); } };
          // Do not call warmup/embed or click Prepare: startup must do this.
          await waitUntil(() => frame.document.getElementById('nd-embedding-status').textContent.includes('is ready on this device'));
          expect(frame.NodusLocalEmbeddings.MODEL.key === 'granite-97m', 'Automatic default encoder');
          const parent = new Zotero.Item('journalArticle'); parent.setField('title', 'Synthetic automatic preparation'); await parent.saveTx();
          const attachment = await Zotero.Attachments.importFromFile({ file: ${JSON.stringify(automaticPdfPath)}, parentItemID: parent.id });
          await Zotero.Reader.open(attachment.id);
          await waitUntil(async () => {
            const index = await store.loadEvidenceIndex(attachment.libraryID, attachment.key);
            return index && index.chunks.length > 0 && index.chunks.every(chunk => chunk.embeddingModel === frame.NodusLocalEmbeddings.MODEL.fingerprint && chunk.embedding?.length === 384);
          });
          win.document.getElementById('nodus-sidebar').hidden = false;
          const splitter = win.document.getElementById('nodus-splitter'); splitter.hidden = false;
          await new Promise(resolve => setTimeout(resolve, 200));
          expect(splitter.getBoundingClientRect().width >= 6, 'Six-pixel sidebar drag target');
          expect(win.getComputedStyle(splitter).cursor === 'col-resize', 'Resize cursor');
          Zotero.debug('[Nodus smoke] automatic model download, reader vectors and six-pixel divider passed');
        }
        if (phase === 'save-credentials' && ${embeddingSwitchSmoke}) {
          const frame = win.document.getElementById('nodus-sidebar-frame').contentWindow;
          const embeddings = frame.NodusLocalEmbeddings;
          const catalog = frame.NodusEmbeddingModels;
          const waitUntil = async (fn) => { const deadline = Date.now() + 90000; while (!fn()) { if (Date.now() > deadline) throw new Error('Model switch timeout'); await new Promise(r => setTimeout(r, 100)); } };
          embeddings.select('e5-small'); store.setEmbeddingModel('e5-small');
          const vector = (await embeddings.embedPassages(['Allocation concealment prevents prediction of treatment assignment.']))[0];
          const index = { libraryID: Zotero.Libraries.userLibraryID, attachmentKey: 'EMBEDQA1', itemKey: 'ITEMQA01', signature: 'qa-v1', version: 1, title: 'QA controlled passage', totalPages: 1, totalChars: 75, pages: [], chunks: [{ id: 'qa', text: 'Allocation concealment prevents prediction of treatment assignment.', embedding: vector, embeddingModel: embeddings.MODEL.fingerprint }] };
          expect(await store.saveEvidenceIndex(index), 'Initial vector save');
          const select = frame.document.getElementById('nd-embedding-model');
          const apply = frame.document.getElementById('nd-embedding-apply');
          select.value = 'granite-97m'; apply.click();
          if (${embeddingContextSwitchSmoke}) {
            const nextItem = new Zotero.Item('book');
            nextItem.setField('title', 'Synthetic embedding preparation context switch');
            await nextItem.saveTx();
            await win.ZoteroPane.selectItem(nextItem.id);
            // Source polling and the item notifier must be allowed to execute
            // while the destination model is loading in its worker.
            await new Promise(resolve => setTimeout(resolve, 2500));
          }
          await waitUntil(() => !apply.disabled);
          expect(store.getEmbeddingModel() === 'granite-97m', 'Granite activation');
          const saved = await store.loadEvidenceIndex(index.libraryID, index.attachmentKey);
          catalog.useIndex(saved, catalog.get('e5-small'));
          expect(saved.chunks[0].embedding.every((v,i) => Math.abs(v-vector[i]) < 0.000001), 'Old vectors preserved');
          select.value = 'e5-small'; apply.click();
          await waitUntil(() => !apply.disabled);
          expect(store.getEmbeddingModel() === 'e5-small', 'Return to saved model');
          select.value = 'harrier-270m'; apply.click();
          frame.document.getElementById('nd-stop').click();
          await waitUntil(() => !apply.disabled);
          expect(store.getEmbeddingModel() === 'e5-small', 'Cancellation preserves active model');
          await store.deleteEvidenceIndex(index.libraryID, index.attachmentKey);
          embeddings.reset();
          Zotero.debug('[Nodus smoke] embedding activation, binary reuse and cancellation passed');
        }
        if (phase === 'save-credentials' && ${embeddingBenchmark}) {
          const embeddings = win.document.getElementById('nodus-sidebar-frame').contentWindow.NodusLocalEmbeddings;
          const fixture = ${JSON.stringify(benchmarkFixture)};
          const report = { runtime: 'Zotero ' + Zotero.version, backend: 'wasm', fixture: fixture.description, models: [] };
          for (const model of embeddings.MODELS) {
            embeddings.select(model.key);
            const row = { key: model.key, contract: model.fingerprint };
            try {
              let peak = null;
              const sample = () => { try { const manager = Components.classes["@mozilla.org/memory-reporter-manager;1"].getService(Components.interfaces.nsIMemoryReporterManager); peak = Math.max(peak || 0, manager.resident); } catch (e) {} };
              sample();
              const start = Date.now();
              await embeddings.embedQuery(fixture.queries[0].text);
              row.coldQueryMs = Date.now() - start;
              sample();
              const docStart = Date.now();
              const vectors = [];
              for (const p of fixture.passages) { vectors.push((await embeddings.embedPassages([p.text]))[0]); sample(); }
              row.indexMs = Date.now() - docStart;
              const ranks = [], latencies = [];
              for (const q of fixture.queries) {
                const qStart = Date.now();
                const vector = await embeddings.embedQuery(q.text); latencies.push(Date.now() - qStart); sample();
                const scored = vectors.map((v, i) => ({ id: fixture.passages[i].id, score: v.reduce((n, x, j) => n + x * vector[j], 0) })).sort((a,b) => b.score - a.score);
                ranks.push(scored.findIndex(p => q.relevant.includes(p.id)) + 1);
              }
              row.recall1 = ranks.filter(r => r <= 1).length / ranks.length;
              row.recall5 = ranks.filter(r => r <= 5).length / ranks.length;
              row.recall10 = ranks.filter(r => r <= 10).length / ranks.length;
              row.mrr = ranks.reduce((n,r) => n + 1/r, 0) / ranks.length;
              latencies.sort((a,b) => a-b);
              row.warmQueryMedianMs = latencies[Math.floor(latencies.length/2)];
              row.warmQueryP95Ms = latencies[Math.ceil(latencies.length*.95)-1];
              row.sampledZoteroResidentBytes = peak;
              row.ranks = ranks;
            } catch (error) { row.error = String(error) + '\\n' + String(error.stack || ''); }
            finally { embeddings.reset(); }
            report.models.push(row);
            await IOUtils.writeUTF8(${JSON.stringify(benchmarkOutput)}, JSON.stringify(report, null, 2));
            Zotero.debug('[Nodus benchmark] ' + JSON.stringify(row));
          }
        }
        if (phase === 'save-credentials' && ${layoutSmoke}) {
          const frame = win.document.getElementById('nodus-sidebar-frame').contentWindow;
          const fdoc = frame.document;
          const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
          const waitUntil = async (fn, label) => { const deadline = Date.now() + 60000; while (!(await fn())) { if (Date.now() > deadline) throw new Error('Layout timeout: ' + label); await delay(100); } };
          const shots = ${JSON.stringify(shotsDir)};
          const snap = async (name) => {
            const w = Math.ceil(frame.innerWidth), h = Math.ceil(frame.innerHeight);
            const canvas = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
            canvas.width = w * 2; canvas.height = h * 2;
            const ctx = canvas.getContext('2d'); ctx.scale(2, 2);
            ctx.drawWindow(frame, 0, 0, w, h, 'rgb(255,255,255)', 0x04);
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
            await IOUtils.write(shots + '/' + name + '.png', new Uint8Array(await blob.arrayBuffer()));
          };
          const parent = new Zotero.Item('journalArticle'); parent.setField('title', 'Synthetic layout check'); await parent.saveTx();
          const attachment = await Zotero.Attachments.importFromFile({ file: ${JSON.stringify(automaticPdfPath)}, parentItemID: parent.id });
          const colors = ['#ffd400', '#ff6666', '#5fb236', '#2ea8e5', '#a28ae5', '#e56eee', '#f19837', '#aaaaaa'];
          for (let i = 0; i < 8; i++) {
            const y = 745 - i * 20;
            await Zotero.Annotations.saveFromJSON(attachment, {
              key: Zotero.DataObjectUtilities.generateKey(), type: 'highlight', color: colors[i], pageLabel: '1',
              text: 'Randomization balances confounders between treatment groups, passage ' + (i + 1) + '.',
              comment: i % 2 ? '' : 'Comment on passage ' + (i + 1) + ' about allocation and concealment.',
              sortIndex: '00000|' + String(1000 - y).padStart(6, '0') + '|00050', position: { pageIndex: 0, rects: [[50, y, 420, y + 14]] },
            });
          }
          await Zotero.Reader.open(attachment.id);
          await waitUntil(() => Zotero.Reader._readers.some(reader => reader.itemID === attachment.id), 'reader');
          const sidebar = win.document.getElementById('nodus-sidebar');
          sidebar.hidden = false; win.document.getElementById('nodus-splitter').hidden = false;
          await delay(500);
          frame.switchTab('notes');
          await waitUntil(() => fdoc.querySelectorAll('.nd-note').length >= 8, 'reading notes');
          const report = { zotero: Zotero.version, platform: Services.appinfo.platformVersion, classicScrollbars: ${classicScrollbars}, widths: [] };
          const box = (el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left * 10) / 10, right: Math.round(r.right * 10) / 10 }; };
          for (const width of [330, 640]) {
            sidebar.style.width = width + 'px';
            await delay(700);
            const list = fdoc.querySelector('.nd-notes-list');
            const seg = fdoc.querySelector('.nd-notes-seg');
            const tools = [...fdoc.querySelectorAll('.nd-notes-tools > *')];
            const row = {
              width, frameWidth: frame.innerWidth, gutter: list.offsetWidth - list.clientWidth,
              card: box(fdoc.querySelector('.nd-note')), tools: box(fdoc.querySelector('.nd-notes-tools')), seg: box(seg),
              docCard: box(fdoc.getElementById('nd-notes-doc')), search: box(fdoc.querySelector('.nd-notes-search')),
              lastToolRight: Math.round(Math.max(...tools.map(el => el.getBoundingClientRect().right)) * 10) / 10,
              pickers: [...fdoc.querySelectorAll('.nd-notes-picker .nd-pick-btn')].map(el => ({ width: Math.round(el.getBoundingClientRect().width), label: el.getAttribute('aria-label') })),
              icons: seg.classList.contains('nd-notes-seg--icons'),
              cutLabels: [...fdoc.querySelectorAll('.nd-notes-seg-label')].filter(el => el.offsetWidth && el.scrollWidth > el.clientWidth + 1).length,
            };
            report.widths.push(row);
            await snap('notes-' + width);
            const edge = row.card.right + 0.5;
            expect(row.lastToolRight <= edge && row.tools.right <= edge, 'Notes toolbar sticks out past the cards at ' + width + ': ' + JSON.stringify(row));
            expect(row.seg.right <= edge && row.search.right <= edge && row.docCard.right <= edge, 'Notes rows stick out past the cards at ' + width + ': ' + JSON.stringify(row));
            expect(row.pickers.length === 2 && row.pickers.every(picker => picker.label && picker.width >= 40), 'Missing or crushed dropdowns at ' + width + ': ' + JSON.stringify(row.pickers));
            const pickers = [...fdoc.querySelectorAll('.nd-notes-picker .nd-pick-btn')];
            for (const button of pickers) {
              button.click();
              const menu = button.parentElement.querySelector('.nd-pick-menu');
              expect(!menu.hidden && menu.querySelectorAll('[role=option]').length >= 2, 'Notes dropdown has no selectable options');
              expect(pickers.filter(picker => picker.getAttribute('aria-expanded') === 'true').length === 1, 'Only the current Notes dropdown should be expanded');
            }
            pickers[1].click();
            expect(row.cutLabels === 0, 'Comment filters cut off at ' + width);
          }
          expect(report.widths[0].icons === true, 'A narrow sidebar should show the comment filters as icons');
          expect(report.widths[1].icons === false, 'A wide sidebar should keep the comment filter labels');
          frame.switchTab('reading');
          await delay(700);
          const actions = fdoc.querySelector('.nd-reading-actions--top');
          const outer = actions.getBoundingClientRect();
          const buttons = [...actions.children].map(el => el.getBoundingClientRect());
          report.reading = { left: Math.round(buttons[0].left - outer.left), right: Math.round(outer.right - buttons[buttons.length - 1].right) };
          await snap('reading-' + 640);
          expect(Math.abs(report.reading.left - report.reading.right) <= 2, 'Reading actions are not centred: ' + JSON.stringify(report.reading));
          // Listen: the speed slider draws its own track (no platform box behind it) and
          // the pronunciation dictionary opens from its card.
          frame.switchTab('listen');
          await delay(700);
          // This profile has no voice model: show the options card anyway to measure it.
          fdoc.getElementById('nd-lp-blocked').hidden = true; fdoc.getElementById('nd-lp-main').hidden = false;
          await delay(200);
          const rate = fdoc.getElementById('nd-lp-rate');
          const rateStyle = frame.getComputedStyle(rate);
          report.listen = { rateBackground: rateStyle.backgroundColor, rateAppearance: rateStyle.appearance || rateStyle.MozAppearance, dictButton: !!fdoc.getElementById('nd-lp-dict') };
          await snap('listen-640');
          expect(['rgba(0, 0, 0, 0)', 'transparent'].includes(report.listen.rateBackground) && report.listen.rateAppearance === 'none', 'The speed slider still paints a box: ' + JSON.stringify(report.listen));
          frame.NodusStore.setPronunciations([{ id: 'p1', term: 'Nginx', say: 'engine x', lang: 'en', scope: 'library' }, { id: 'p2', term: 'Qatar', say: 'Catar', lang: 'es', scope: 'item', itemRef: parent.libraryID + '/' + parent.key, itemTitle: 'Synthetic layout check' }]);
          fdoc.getElementById('nd-lp-dict').click();
          await waitUntil(() => fdoc.querySelectorAll('#nd-dict-manager .nd-dict-row').length === 2, 'dictionary manager');
          await snap('dictionary-manager');
          fdoc.querySelector('#nd-dict-manager .nd-dict-add').click();
          await waitUntil(() => fdoc.getElementById('nd-dict-editor'), 'dictionary editor');
          fdoc.getElementById('nd-dict-term').value = 'Zotero';
          fdoc.querySelector('#nd-dict-editor .nd-dict-lang .nd-pick-btn').click();
          await delay(200);
          await snap('dictionary-editor-language');
          fdoc.querySelector('#nd-dict-editor .nd-dict-lang .nd-pick-btn').click();
          const scopes = [...fdoc.querySelectorAll('#nd-dict-editor .nd-dict-scope [role=radio]')];
          report.listen.scopes = scopes.map(b => ({ checked: b.getAttribute('aria-checked'), disabled: b.disabled }));
          await snap('dictionary-editor');
          fdoc.querySelector('#nd-dict-editor .nd-btn-ghost').click();
          await delay(200);
          fdoc.querySelector('#nd-dict-manager .nd-btn-primary').click();
          // The reader's selection balloon: six actions of one size in a 3 × 2 grid.
          let popupListener = null;
          try { popupListener = (Zotero.Reader._registeredListeners || []).find(l => l.type === 'renderTextSelectionPopup' && l.pluginID === 'nodus-zotero@nodus.app'); } catch (e) {}
          if (popupListener) {
            const host = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'div');
            host.style.cssText = 'position:fixed;left:20px;top:20px;width:250px;background:#fff;z-index:99999;';
            win.document.documentElement.append(host);
            popupListener.handler({ doc: win.document, reader: Zotero.Reader._readers.find(r => r.itemID === attachment.id), params: { text: 'Synthetic selection' }, append: node => host.append(node) });
            await delay(100);
            const sizes = [...host.querySelectorAll('button[aria-label]')].slice(0, 6).map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
            report.listen.popupButtons = sizes;
            host.remove();
            expect(sizes.length === 6 && sizes.every(([w, h]) => w === sizes[0][0] && h === sizes[0][1]), 'Selection balloon buttons differ in size: ' + JSON.stringify(sizes));
          } else report.listen.popupButtons = 'listener not reachable';
          await IOUtils.writeUTF8(shots + '/layout.json', JSON.stringify(report, null, 2));
          Zotero.debug('[Nodus smoke] layout passed ' + JSON.stringify(report));
        }
        if (phase === 'save-credentials' && ${canvasSmoke}) {
          const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
          const waitUntil = async (fn, label, ms = 60000) => { const deadline = Date.now() + ms; while (!(await fn())) { if (Date.now() > deadline) throw new Error('Canvas timeout: ' + label); await delay(100); } };
          const shots = ${JSON.stringify(shotsDir)};
          const snapWindow = async (target, name) => {
            const w = Math.ceil(target.innerWidth), h = Math.ceil(target.innerHeight);
            const canvas = target.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
            canvas.width = w; canvas.height = h;
            canvas.getContext('2d').drawWindow(target, 0, 0, w, h, 'rgb(255,255,255)');
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
            await IOUtils.write(shots + '/' + name + '.png', new Uint8Array(await blob.arrayBuffer()));
          };
          const report = { zotero: Zotero.version };
          // Synthetic sources only.
          const parent = new Zotero.Item('journalArticle');
          parent.setField('title', 'Synthetic canvas reference');
          parent.setCreators([{ firstName: 'Ada', lastName: 'Example', creatorType: 'author' }]);
          parent.setField('date', '2024');
          await parent.saveTx();
          const attachment = await Zotero.Attachments.importFromFile({ file: ${JSON.stringify(automaticPdfPath)}, parentItemID: parent.id });
          const annotations = [];
          for (const [i, [type, color, text, comment]] of [
            ['highlight', '#ffd400', 'Randomization balances confounders between treatment groups.', 'A first synthetic comment.'],
            ['underline', '#2ea8e5', 'Allocation concealment prevents prediction of treatment assignment.', ''],
            ['highlight', '#5fb236', 'A second synthetic passage for the canvas check.', 'Another synthetic comment.'],
          ].entries()) {
            const y = 745 - i * 20;
            annotations.push(await Zotero.Annotations.saveFromJSON(attachment, {
              key: Zotero.DataObjectUtilities.generateKey(), type, color, pageLabel: '1', text, comment,
              sortIndex: '00000|' + String(1000 - y).padStart(6, '0') + '|00050', position: { pageIndex: 0, rects: [[50, y, 420, y + 14]] },
            }));
          }
          const childNote = new Zotero.Item('note');
          childNote.parentID = parent.id;
          childNote.setNote('<h1>Synthetic note</h1><p>Child note <script>window.nodusCanvasXss = 1</script><b>kept bold</b></p>');
          await childNote.saveTx();
          await waitUntil(() => win.document.querySelector('.nodus-canvas-btn'), 'library toolbar button');
          const svc = store.importModule('canvas-store.sys.mjs').CanvasService;
          const created = await svc.create({ name: 'Synthetic canvas', template: 'concept-map' });
          const added = await svc.addToCanvas([
            { kind: 'item', id: parent.id }, ...annotations.map(a => ({ kind: 'item', id: a.id })), { kind: 'item', id: childNote.id },
            { kind: 'html', html: '<p>Free note <img src=x onerror="window.nodusCanvasXss=2"><b>bold</b></p>', origin: 'chat' },
            { kind: 'url', url: 'https://www.youtube.com/watch?v=abcdefghijk&t=30' },
          ], { canvasId: created.id, open: false });
          expect(added && added.added === 7, 'Add to Canvas without the window: ' + JSON.stringify(added));
          const cw = svc.openWindow({ canvasId: created.id });
          await waitUntil(() => cw.document && cw.document.readyState === 'complete' && cw.NodusResearchCanvas && cw.NodusResearchCanvas.currentId() === created.id, 'canvas window');
          const api = cw.NodusResearchCanvas, app = cw.RC.app;
          await waitUntil(() => cw.document.querySelectorAll('.rc-el').length >= 13, 'cards on screen');
          cw.resizeTo(1440, 900);
          await delay(1200);
          app.engine.fit(null, { animate: false });
          await delay(1500);
          const snap1 = api.snapshot();
          report.elements = snap1.elements.length; report.edges = snap1.edges.length;
          report.types = [...new Set(snap1.elements.map(e => e.type))].sort();
          expect(['zotero-item', 'zotero-annotation', 'zotero-note', 'note', 'youtube'].every(t => report.types.includes(t)), 'Card types: ' + report.types);
          const allHtml = snap1.elements.map(e => (e.data.html || '') + ((e.data.cache && e.data.cache.html) || '')).join('');
          expect(!/<script|onerror|<img/i.test(allHtml) && allHtml.includes('<b>kept bold</b>'), 'HTML must be sanitized: ' + allHtml.slice(0, 400));
          expect(!cw.nodusCanvasXss && !win.nodusCanvasXss, 'Injected script ran');
          for (const panel of ['.rc-left', '.rc-right', '.rc-toolbar', '.rc-minimap', '.rc-header']) expect(cw.document.querySelector(panel), 'Missing ' + panel);
          await snapWindow(cw, 'canvas-board');
          const fits = () => { const tb = cw.document.querySelector('.rc-toolbar'); const st = cw.document.querySelector('.rc-stage').getBoundingClientRect(); const r = tb.getBoundingClientRect(); return tb.scrollWidth <= tb.clientWidth + 1 && r.left >= st.left && r.right <= st.right; };
          expect(fits(), 'Toolbar clipped at 1440 px');
          expect(!/(^|\\s)null(\\s|$)/.test(cw.document.querySelector('.rc-left').textContent), 'A stray "null" in the sources panel');
          cw.resizeTo(1100, 800);
          await delay(1200);
          expect(fits(), 'Toolbar clipped at 1100 px');
          report.toolbarAt1100 = cw.document.querySelector('.rc-toolbar').className;
          await snapWindow(cw, 'canvas-board-1100');
          cw.resizeTo(1440, 900);
          await delay(800);
          // Select an annotation card: the inspector adapts and offers Zotero actions.
          const annEl = snap1.elements.find(e => e.type === 'zotero-annotation');
          app.engine.select([annEl.id]);
          await delay(500);
          await snapWindow(cw, 'canvas-inspector-annotation');
          const d = cw.document;
          // The default colours are painted (custom properties need setProperty).
          const fills = new Set([...d.querySelectorAll('.rc-right .rc-swatchbtn:not(.rc-custom)')].map(b => cw.getComputedStyle(b).backgroundColor));
          report.swatchFills = fills.size;
          expect(fills.size >= 6, 'Default colour swatches are blank: ' + [...fills].join(' | '));
          // A narrow inspector shows the display choices as icons, a wide one as labels.
          const disp = () => [...d.querySelectorAll('.rc-right .rc-seg--fit')].find(x => x.querySelector('.rc-seg-label') && /Passage|Fragment/.test(x.textContent));
          expect(disp() && !disp().classList.contains('rc-seg--icons'), 'Display choices should show labels at 330 px');
          d.querySelector('.rc-right').style.width = '232px';
          await delay(600);
          expect(disp().classList.contains('rc-seg--icons'), 'Display choices should collapse to icons when narrow');
          await snapWindow(cw, 'canvas-inspector-narrow');
          d.querySelector('.rc-right').style.width = '';
          app.setPanel('right', true);
          await delay(400);
          // Submenus close when another item is hovered or the pointer leaves them.
          cw.RC.menu([{ label: 'With options', sub: [{ label: 'Option', run() {} }] }, { label: 'Plain', run() {} }], { x: 300, y: 300 });
          const items = [...d.querySelectorAll('.rc-menu:not(.rc-submenu) > button')];
          items[0].dispatchEvent(new cw.MouseEvent('mouseover', { bubbles: true }));
          expect(d.querySelectorAll('.rc-submenu').length === 1, 'Submenu did not open');
          items[1].dispatchEvent(new cw.MouseEvent('mouseover', { bubbles: true }));
          expect(d.querySelectorAll('.rc-submenu').length === 0, 'Submenu stayed open over another item');
          items[0].dispatchEvent(new cw.MouseEvent('mouseover', { bubbles: true }));
          d.querySelector('.rc-submenu').dispatchEvent(new cw.MouseEvent('mouseleave'));
          await delay(500);
          expect(d.querySelectorAll('.rc-submenu').length === 0, 'Submenu stayed open after the pointer left');
          cw.RC.closeMenu();
          // Filters open as a popover over the canvas, not inside the panel.
          const filterBtn = d.querySelector('.rc-left [aria-haspopup="dialog"]');
          filterBtn.click();
          await delay(300);
          const pop = d.querySelector('.rc-popover');
          expect(pop && !d.querySelector('.rc-left').contains(pop) && pop.querySelector('.rc-ex-filters'), 'Filters must open as a popover');
          expect(!/(^|\\s)null(\\s|$)/.test(pop.textContent), 'A stray "null" in the filters popover');
          await snapWindow(cw, 'canvas-filters-popover');
          d.querySelector('.rc-stage').dispatchEvent(new cw.MouseEvent('mousedown', { bubbles: true }));
          await delay(200);
          expect(!d.querySelector('.rc-popover'), 'The filters popover must close on a click outside');
          // Connect two cards with a relation; undo and redo.
          const noteEl = snap1.elements.find(e => e.type === 'note' && e.data.origin === 'chat');
          const edgesBefore = app.model.edges.length;
          app.model.addEdge({ from: { id: annEl.id }, to: { id: noteEl.id }, relation: 'supports', label: { text: 'supports' } });
          expect(app.model.edges.length === edgesBefore + 1, 'Connection');
          app.model.undo(); expect(app.model.edges.length === edgesBefore, 'Undo');
          app.model.redo(); expect(app.model.edges.length === edgesBefore + 1, 'Redo');
          // Export: PNG, SVG and PDF of the whole canvas, written for real.
          for (const format of ['png', 'svg', 'pdf']) {
            const file = shots + '/export.' + format;
            expect(await app.exportFile(format, { path: file, background: 'white', scale: 1 }), 'Export ' + format + ' failed');
            const bytes = await IOUtils.read(file);
            report['export_' + format] = bytes.length;
            const head = String.fromCharCode(...bytes.slice(0, 5));
            expect(format === 'png' ? head.slice(1, 4) === 'PNG' : format === 'pdf' ? head === '%PDF-' : head === '<svg ', 'Bad ' + format + ' file: ' + head);
            expect(bytes.length > 2000, format + ' too small: ' + bytes.length);
          }
          // Removing a card never removes anything from Zotero.
          app.model.remove([annEl.id]);
          await api.flush();
          const stillThere = Zotero.Items.get(annotations[0].id);
          expect(stillThere && !stillThere.deleted, 'Removing a card must not touch the Zotero annotation');
          app.model.undo();
          // A source deleted in Zotero stays on the canvas, marked unavailable.
          const noteCard = app.model.elements.find(e => e.type === 'zotero-note');
          await childNote.eraseTx();
          await waitUntil(() => app.model.get(noteCard.id) && app.model.get(noteCard.id).data.missing === true, 'unavailable source', 15000);
          expect(cw.document.querySelector('.rc-missing'), 'The card says the source is unavailable');
          // Autosave and backup round trip.
          await api.flush();
          const saved = (await svc.load(created.id)).doc;
          expect(saved.elements.length === app.model.elements.length && saved.edges.length === app.model.edges.length, 'Autosave lost content');
          const backup = await svc.exportBackup(created.id);
          const restored = await svc.importBackup(JSON.stringify(backup));
          expect(restored.elements.length === saved.elements.length, 'Backup round trip');
          // Gallery and the Spanish interface.
          // The labelled button (and the brand) lead back to the canvas manager.
          expect(d.getElementById('rc-back-gallery') && d.querySelector('button.rc-brand'), 'Way back to the gallery');
          d.getElementById('rc-back-gallery').click();
          await waitUntil(() => app.view === 'gallery' && !d.querySelector('.rc-gallery').hidden, 'gallery after the back button');
          await delay(800);
          await snapWindow(cw, 'canvas-gallery');
          Zotero.Prefs.set('nodus.lang', 'es');
          await api.receive({ canvasId: created.id });
          await delay(1200);
          await snapWindow(cw, 'canvas-board-es');
          const cut = [...cw.document.querySelectorAll('.rc-seg button > span:not(.rc-ico)')].filter(el => el.offsetWidth && el.scrollWidth > el.clientWidth + 1).map(el => el.textContent);
          expect(!cut.length, 'Segment labels cut off in Spanish: ' + cut.join(', '));
          Zotero.Prefs.set('nodus.lang', 'en');
          // The reader has its own Research Canvas button.
          await Zotero.Reader.open(attachment.id);
          await waitUntil(() => Zotero.Reader._readers.some(r => r.itemID === attachment.id && r._iframeWindow && r._iframeWindow.document.getElementById('nodus-canvas-btn')), 'reader toolbar button', 30000);
          cw.close();
          await IOUtils.writeUTF8(shots + '/canvas.json', JSON.stringify(report, null, 2));
          Zotero.debug('[Nodus smoke] canvas passed ' + JSON.stringify(report));
        }
        if (phase === 'save-credentials' && ${notepadSmoke}) {
          const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
          const waitUntil = async (fn, label, ms = 60000) => { const deadline = Date.now() + ms; while (!(await fn())) { if (Date.now() > deadline) throw new Error('Notepad timeout: ' + label); await delay(100); } };
          const shots = ${JSON.stringify(shotsDir)};
          const snapWindow = async (target, name) => {
            const w = Math.ceil(target.innerWidth), h = Math.ceil(target.innerHeight);
            const canvas = target.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
            canvas.width = w; canvas.height = h;
            canvas.getContext('2d').drawWindow(target, 0, 0, w, h, 'rgb(255,255,255)');
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
            await IOUtils.write(shots + '/' + name + '.png', new Uint8Array(await blob.arrayBuffer()));
          };
          const report = { zotero: Zotero.version };
          const svc = store.importModule('notepad-service.sys.mjs').NotepadService;
          // Synthetic sources only.
          const parent = new Zotero.Item('journalArticle');
          parent.setField('title', 'Synthetic tide tables');
          parent.setCreators([{ firstName: 'Ada', lastName: 'Example', creatorType: 'author' }]);
          parent.setField('date', '2024');
          await parent.saveTx();
          const other = new Zotero.Item('book');
          other.setField('title', 'Synthetic field manual');
          other.setCreators([{ firstName: 'Ben', lastName: 'Sample', creatorType: 'author' }]);
          await other.saveTx();
          const child = new Zotero.Item('note');
          child.parentID = parent.id;
          child.setNote('<div data-schema-version="9"><h1>Synthetic child note</h1><p>Low tide at <strong>dawn</strong>.</p></div>');
          await child.saveTx();
          const standalone = new Zotero.Item('note');
          standalone.setNote('<div data-schema-version="9"><h1>Synthetic cross note</h1><p>Compares both sources.</p></div>');
          await standalone.saveTx();
          for (const ref of [parent, other]) { standalone.addRelatedItem(ref); ref.addRelatedItem(standalone); await ref.saveTx(); }
          await standalone.saveTx();
          const childDoc = svc.noteDocId(child), crossDoc = svc.noteDocId(standalone);
          // Sidebar tab: the explorer of the selected reference lists its child note and the linked standalone note.
          await win.ZoteroPane.selectItem(parent.id);
          const frame = win.document.getElementById('nodus-sidebar-frame').contentWindow;
          frame.switchTab('notepad');
          let npDoc = null;
          await waitUntil(() => { const f = frame.document.querySelector('#nd-notepad-root iframe'); npDoc = f && f.contentDocument; return npDoc && npDoc.querySelectorAll('.zs-card').length >= 2; }, 'sidebar explorer cards');
          const titles = [...npDoc.querySelectorAll('.zs-card-title')].map(el => el.textContent);
          report.sidebarCards = titles;
          expect(titles.includes('Synthetic child note') && titles.includes('Synthetic cross note'), 'Item notes must list the child note and the linked standalone note: ' + titles);
          await delay(600);
          await snapWindow(win, 'notepad-sidebar');
          // The window, on the child note.
          const nw = svc.openWindow({ docId: childDoc });
          await waitUntil(() => nw.document && nw.document.readyState === 'complete' && nw.NodusNotepad && nw.document.querySelector('.zs-doc .bn-editor'), 'window editor');
          nw.resizeTo(1360, 860);
          await delay(1500);
          expect(nw.document.querySelector('.zs-doc .bn-editor').textContent.includes('Low tide'), 'The note opens in the editor');
          await snapWindow(nw, 'notepad-window');
          // Add to Notepad: the picker (modal) answers with the open note; the text lands in Zotero's note.
          let pickerSeen = false;
          const answerPicker = async () => {
            await waitUntil(() => { const p = Services.ww.getWindowByName('nodus-notepad-picker', null); return p && p.document.readyState === 'complete' && p.document.querySelector('.zs-picker .zs-btn--primary'); }, 'picker', 30000);
            const p = Services.ww.getWindowByName('nodus-notepad-picker', null);
            await delay(500);
            await snapWindow(p, 'notepad-picker');
            pickerSeen = true;
            p.document.querySelector('.zs-picker .zs-btn--primary').click();
          };
          const answering = answerPicker();
          const added = await svc.add([{ kind: 'html', html: '<p>Inserted by the smoke check.</p>' }], { parent: win });
          await answering;
          expect(pickerSeen && added && added.docId === childDoc, 'Add to Notepad went to the open note: ' + JSON.stringify(added));
          await waitUntil(() => Zotero.Items.get(child.id).getNote().includes('Inserted by the smoke check.'), 'autosave of the insertion', 30000);
          // The linked-references strip of the standalone note.
          const crossBefore = { html: Zotero.Items.get(standalone.id).getNote(), modified: Zotero.Items.get(standalone.id).dateModified };
          nw.NodusNotepad.receive({ kind: 'open', docId: crossDoc });
          await waitUntil(() => nw.document.querySelectorAll('.zs-links .zs-link-chip').length >= 2, 'linked references');
          await delay(800);
          await snapWindow(nw, 'notepad-cross-note');
          // A note opened and left alone is never written: Zotero's formatting of it stays,
          // and so does its date (no sync upload for reading a note).
          await delay(3500);
          const crossAfter = Zotero.Items.get(standalone.id);
          expect(crossAfter.getNote() === crossBefore.html && crossAfter.dateModified === crossBefore.modified, 'Opening a note rewrote it: ' + crossAfter.dateModified + ' ' + crossBefore.modified);
          // Exports written for real.
          for (const format of ['pdf', 'docx', 'html', 'markdown']) {
            const file = shots + '/notepad-export.' + (format === 'markdown' ? 'md' : format);
            await nw.NodusNotepad.exportTo(childDoc, format, file);
            const bytes = await IOUtils.read(file);
            report['export_' + format] = bytes.length;
            const head = String.fromCharCode(...bytes.slice(0, 5));
            expect(format === 'pdf' ? head === '%PDF-' : format === 'docx' ? head.slice(0, 2) === 'PK' : format === 'html' ? head === '<!DOC' : head === '# Syn', 'Bad ' + format + ': ' + head);
          }
          // Backup of the Zotero notes, then a restore: a deleted note comes back with its key
          // and links; a note edited since is kept, the backup becomes a version in its history.
          const backup = store.importModule('backup-service.sys.mjs').BackupService;
          const zipPath = shots + '/notepad-notes-backup.zip';
          const exported = await backup.exportTo(zipPath, { sections: ['notes'], env: win });
          const notesSection = exported.manifest.sections.find(sec => sec.id === 'notes');
          report.backedUpNotes = notesSection && notesSection.files;
          expect(notesSection && notesSection.files >= 2, 'Notes in the backup: ' + JSON.stringify(exported.manifest.sections));
          nw.close();
          const crossKey = standalone.key, crossHtml = standalone.getNote();
          await standalone.eraseTx();
          const edited = Zotero.Items.get(child.id);
          edited.setNote('<div data-schema-version="9"><h1>Synthetic child note</h1><p>Edited after the backup.</p></div>');
          await edited.saveTx();
          await backup.stage(zipPath, { sections: ['notes'], env: win });
          await backup.applyPending();
          const restored = await svc.restoreBackedUpNotes();
          report.restore = restored;
          const back = Zotero.Items.getByLibraryAndKey(Zotero.Libraries.userLibraryID, crossKey);
          expect(back && back.isNote() && back.getNote() === crossHtml, 'The deleted note is back with its key and text');
          const backRelated = back.getRelationsByPredicate(Zotero.Relations.relatedItemPredicate).length;
          expect(backRelated === 2, 'Its related references are back: ' + backRelated);
          expect(Zotero.Items.get(child.id).getNote().includes('Edited after the backup.'), 'A note edited since is never overwritten');
          const versions = await svc.listHistory(childDoc);
          expect(versions.some(v => v.reason === 'backup'), 'The backed-up text is a version of the edited note');
          // Spanish interface of the sidebar tab.
          const setLang = (value) => { const sel = frame.document.getElementById('nd-lang'); sel.value = value; sel.dispatchEvent(new frame.Event('change')); };
          setLang('es');
          frame.switchTab('notepad');
          await delay(1500);
          expect(/Cuaderno/.test(frame.document.getElementById('nd-tab-notepad').textContent + frame.document.getElementById('nd-tab-notepad').title), 'The tab is called Cuaderno in Spanish');
          await snapWindow(win, 'notepad-sidebar-es');
          setLang('en');
          await IOUtils.writeUTF8(shots + '/notepad.json', JSON.stringify(report, null, 2));
          Zotero.debug('[Nodus smoke] notepad passed ' + JSON.stringify(report));
        }
        if (phase === 'save-credentials' && ${citationsSmoke}) {
          const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
          const waitUntil = async (fn, label, ms = 60000) => { const deadline = Date.now() + ms; while (!(await fn())) { if (Date.now() > deadline) throw new Error('Citations timeout: ' + label); await delay(100); } };
          const shots = ${JSON.stringify(shotsDir)};
          const fixtures = ${JSON.stringify(citationFixtures)};
          const snap = async (name) => {
            const w = Math.ceil(win.innerWidth), h = Math.ceil(win.innerHeight);
            const canvas = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
            canvas.width = w; canvas.height = h;
            canvas.getContext('2d').drawWindow(win, 0, 0, w, h, 'rgb(255,255,255)', 0x04);
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
            await IOUtils.write(shots + '/' + name + '.png', new Uint8Array(await blob.arrayBuffer()));
          };
          const report = { zotero: Zotero.version, docs: {} };
          // The library: one work with a PDF (green), one without (orange), a duplicate pair,
          // two editions of one title and a homonym. The rest of each document is missing (red).
          const make = async (type, fields, creators) => {
            const item = new Zotero.Item(type);
            for (const [k, v] of Object.entries(fields)) item.setField(k, v);
            item.setCreators(creators.map(([lastName, firstName]) => ({ lastName, firstName, creatorType: 'author' })));
            await item.saveTx();
            return item;
          };
          const keepers = await make('book', { title: 'Keepers of the light: A social history', date: '2004', publisher: 'Fjordline Books' }, [['Halvorsen', 'Thomas']]);
          await Zotero.Attachments.importFromFile({ file: fixtures + '/d-endnotes.pdf', parentItemID: keepers.id });
          await make('book', { title: 'Keepers of the light: A social history', date: '2012', edition: '2', publisher: 'Fjordline Books' }, [['Halvorsen', 'Thomas']]);
          await make('manuscript', { title: 'Halvorsen family letters', date: '2004' }, [['Halvorsen', 'Ingrid']]);
          const lens = await make('journalArticle', { title: 'The rotating lens and the coastal economy', date: '2007', DOI: '10.5555/JME.2007.0142', publicationTitle: 'Journal of Maritime Engineering' }, [['Duvall', 'M.']]);
          await make('book', { title: 'A survey of coastal lighting', date: '2012' }, [['Moreno', 'S.']]);
          await make('book', { title: 'A survey of coastal lighting', date: '2012' }, [['Moreno', 'S.']]);
          const salazar = await make('book', { title: 'Memorias de obras marítimas', date: '1888' }, [['Salazar', 'Íñigo']]);
          await Zotero.Attachments.importFromFile({ file: fixtures + '/c-notas.pdf', parentItemID: salazar.id });
          const host = await make('report', { title: 'Synthetic citing documents', date: '2026' }, [['Tester', 'Smoke']]);
          const docs = {};
          for (const name of ['a-apa', 'b-ieee', 'c-notas', 'd-endnotes']) docs[name] = await Zotero.Attachments.importFromFile({ file: fixtures + '/' + name + '.pdf', parentItemID: host.id });
          const C = store.importModule('citations-service.sys.mjs').CitationService;
          expect(C && C.pref('enabled') === false, 'Smart Citations must be off by default');
          const readerOf = (att) => Zotero.Reader._readers.find(r => r.itemID === att.id);
          const pdfDocOf = (r) => { try { return r._internalReader._primaryView._iframeWindow.document; } catch (e) { return null; } };
          const appOf = (r) => { try { const w = r._internalReader._primaryView._iframeWindow; return (w.wrappedJSObject || w).PDFViewerApplication; } catch (e) { return null; } };
          const count = (doc) => { const out = {}; for (const st of ['green', 'orange', 'red', 'gray']) out[st] = new Set([...doc.querySelectorAll('.nodus-sc-layer .nsc-' + st)].map(n => n.dataset.mark)).size; return out; };
          // Off: the reader button is there and draws nothing.
          await Zotero.Reader.open(docs['a-apa'].id);
          await waitUntil(() => readerOf(docs['a-apa'])?._iframeWindow?.document.getElementById('nodus-citations-btn'), 'toolbar button');
          await waitUntil(() => appOf(readerOf(docs['a-apa']))?.pdfDocument, 'pdf loaded');
          await delay(1500);
          expect(!pdfDocOf(readerOf(docs['a-apa'])).querySelector('.nodus-sc-layer'), 'Nothing is drawn while it is off');
          // On.
          const t0 = Date.now();
          C.setPref('enabled', true);
          for (const name of ['a-apa', 'b-ieee', 'c-notas', 'd-endnotes']) {
            if (name !== 'a-apa') await Zotero.Reader.open(docs[name].id);
            const reader = await (async () => { await waitUntil(() => readerOf(docs[name]), 'reader ' + name); return readerOf(docs[name]); })();
            await waitUntil(() => appOf(reader)?.pdfDocument, 'pdf ' + name);
            const started = Date.now();
            await waitUntil(() => { const d = pdfDocOf(reader); return d && d.querySelectorAll('.nodus-sc-layer .nsc-r').length > 0; }, 'layer ' + name, 45000);
            await delay(2500);
            const doc = pdfDocOf(reader);
            const rects = [...doc.querySelectorAll('.nodus-sc-layer .nsc-r')];
            report.docs[name] = { states: count(doc), rects: rects.length, firstDrawMs: Date.now() - started - 2500 };
            for (const el of rects.slice(0, 5)) {
              const box = el.getBoundingClientRect();
              expect(box.width > 0 && box.height > 0, 'A rect has no size in ' + name);
              expect(doc.defaultView.getComputedStyle(el.parentNode).pointerEvents === 'none', 'The layer takes the pointer in ' + name);
            }
            await snap('citations-' + name);
          }
          report.enableToAllMs = Date.now() - t0;
          const apa = report.docs['a-apa'].states;
          expect(apa.green >= 1 && apa.orange >= 1 && apa.red >= 1, 'APA states: ' + JSON.stringify(apa));
          // Popover: hover a footnote call in the Spanish document (no native popup there).
          const notes = readerOf(docs['c-notas']);
          win.Zotero_Tabs.select(notes.tabID);
          await delay(800);
          const ndoc = pdfDocOf(notes);
          const target = ndoc.querySelector('.nodus-sc-layer .nsc-r.nsc-green') || ndoc.querySelector('.nodus-sc-layer .nsc-r');
          target.scrollIntoView({ block: 'center' });
          await delay(600);
          const tb = target.getBoundingClientRect();
          // Real (trusted) pointer events: Smart Citations ignores synthetic ones.
          // From the main window, through the reader frame and the PDF view frame.
          const utils = win.windowUtils;
          const pdfFrame = Components.utils.unwaiveXrays(ndoc.defaultView).frameElement.getBoundingClientRect();
          const readerFrame = (notes._iframe || Components.utils.unwaiveXrays(notes._iframeWindow).frameElement).getBoundingClientRect();
          const at = [readerFrame.left + pdfFrame.left + tb.left + tb.width / 2, readerFrame.top + pdfFrame.top + tb.top + tb.height / 2];
          // buttons is explicit: left unset, a mousemove counts as a drag (a text selection).
          const send = (type, x, y, buttons) => utils.sendMouseEvent(type, x, y, 0, type === 'mousemove' ? 0 : 1, 0, false, 0, 1, true, false, buttons);
          const fire = (type) => send(type, at[0], at[1], type === 'mousedown' ? 1 : 0);
          send('mousemove', at[0] - 60, at[1] + 40, 0);
          await delay(100);
          fire('mousemove');
          const outer = notes._iframeWindow.document;
          await waitUntil(() => outer.getElementById('nodus-citations-pop'), 'hover popover', 5000);
          await delay(300);
          report.popover = outer.getElementById('nodus-citations-pop').textContent.slice(0, 200);
          await snap('citations-popover');
          fire('mousedown'); fire('mouseup');
          await delay(300);
          expect(outer.getElementById('nodus-citations-pop'), 'Click pins the popover');
          outer.getElementById('nodus-citations-pop').querySelector('.nsc-x').click();
          expect(!outer.getElementById('nodus-citations-pop'), 'The close button closes it');
          // Toolbar balloon.
          outer.getElementById('nodus-citations-btn').click();
          await delay(300);
          expect(outer.getElementById('nodus-citations-settings'), 'Toolbar balloon');
          await snap('citations-balloon');
          outer.getElementById('nodus-citations-btn').click();
          // Zoom and rotation keep the layer on the text.
          const app = appOf(notes);
          app.pdfViewer.currentScale = 2;
          await delay(1500);
          await waitUntil(() => ndoc.querySelector('.nodus-sc-layer .nsc-r'), 'layer after zoom', 10000);
          const after = ndoc.querySelector('.nodus-sc-layer .nsc-r').getBoundingClientRect();
          report.zoom = { before: Math.round(tb.width * 10) / 10, after: Math.round(after.width * 10) / 10 };
          app.pdfViewer.pagesRotation = 90;
          await delay(1500);
          await waitUntil(() => ndoc.querySelector('.nodus-sc-layer[data-rot="90"]'), 'layer after rotation', 10000);
          await snap('citations-rotated');
          app.pdfViewer.pagesRotation = 0;
          app.pdfViewer.currentScaleValue = 'page-width';
          await delay(800);
          // Settings card.
          const frame = win.document.getElementById('nodus-sidebar-frame').contentWindow;
          expect(frame.document.getElementById('nd-sc-enabled')?.checked === true, 'Settings card reflects the toolbar');
          // Off: everything goes.
          C.setPref('enabled', false);
          await delay(1200);
          for (const name of Object.keys(docs)) {
            const d = pdfDocOf(readerOf(docs[name]));
            expect(!d.querySelector('.nodus-sc-layer'), 'Layers left after turning it off in ' + name);
          }
          expect(!outer.getElementById('nodus-citations-pop'), 'Popover left after turning it off');
          await IOUtils.writeUTF8(shots + '/citations.json', JSON.stringify(report, null, 2));
          Zotero.debug('[Nodus smoke] citations passed ' + JSON.stringify(report));
        }
        if (phase === 'save-credentials') {
          expect(store.getHistoryEnabled(), 'Local conversation history should default on');
          expect(await store.saveConversations([{
            id: 'nodus-smoke-conversation', title: 'Item history',
            zoteroItem: { libraryID: Zotero.Libraries.userLibraryID, key: 'SMOKEKEY' },
            messages: [{ role: 'user', content: 'Remember this item conversation' }],
          }]), 'Conversation save failed');
          expect((await store.loadConversations()).length === 1, 'Saved conversation is not readable');
          expect(typeof Services.logins.addLoginAsync === 'function', 'Async Login Manager API missing');
          expect(await store.setKey('openai', 'nodus-smoke-first-key'), 'First API key save failed');
          expect(await store.setKey('openai', 'nodus-smoke-updated-key'), 'API key update failed');
          expect(await store.getKey('openai') === 'nodus-smoke-updated-key', 'Updated API key read failed');
          Zotero.Prefs.set('nodus.key.gemini', 'nodus-smoke-legacy-key');
          expect(await store.getKey('gemini') === 'nodus-smoke-legacy-key', 'Legacy API key migration failed');
          expect(Zotero.Prefs.get('nodus.key.gemini') === '', 'Migrated API key remains in prefs');
          Zotero.Prefs.set('nodus.port', 4321);
          Zotero.Prefs.set('nodus.token', 'nodus-smoke-legacy-token');
          const migrated = await store.getManual();
          expect(migrated.port === 4321 && migrated.token === 'nodus-smoke-legacy-token', 'Legacy bridge migration failed');
          expect(await store.setManual(4322, 'nodus-smoke-bridge-token'), 'Manual bridge update failed');
          expect(Zotero.Prefs.get('nodus.key.openai') === '' && Zotero.Prefs.get('nodus.token') === '', 'Plaintext credentials remain in prefs');
          Zotero.debug('[Nodus smoke] encrypted credential saves, updates and migrations passed on Zotero ' + Zotero.version);
        } else if (phase === 'verify-credentials') {
          if (views) {
            // Zotero 11 library tabs: the Nodus button joins every library view when it
            // loads (onLibraryViewLoad), including a library tab opened later.
            const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
            const buttonIn = view => !!view.getElement('zotero-items-toolbar')?.querySelector('.nodus-tb-button');
            const waitFor = async (fn, label) => { const deadline = Date.now() + 30000; while (!fn()) { if (Date.now() > deadline) throw new Error(label); await delay(100); } };
            const libraryTab = win.Zotero_Tabs._tabs.find(tab => tab.type === 'library' || tab.type === 'library-unloaded');
            if (libraryTab && !win.Zotero_Tabs.selectedIsLibrary) win.Zotero_Tabs.select(libraryTab.id);
            await waitFor(() => win.ZoteroPane.libraryViews.some(view => view.loaded && buttonIn(view)), 'No Nodus button in the first library view');
            const second = win.Zotero_Tabs.addLibraryTab({ title: 'Second library tab', select: true });
            await waitFor(() => win.ZoteroPane.libraryViews.filter(view => view.loaded && buttonIn(view)).length >= 2, 'No Nodus button in a second library tab');
            const buttons = win.document.querySelectorAll('.nodus-tb-button');
            expect(buttons.length === 2 && win.document.querySelectorAll('#nodus-tb-button').length === 1, 'One Nodus button per library view, one id');
            win.Zotero_Tabs.close(second);
            Zotero.debug('[Nodus smoke] library tabs each have the Nodus button (' + buttons.length + ')');
          }
          const history = await store.loadConversations();
          expect(history.length === 1 && history[0].id === 'nodus-smoke-conversation', 'Conversation lost after restart');
          expect(history[0].zoteroItem.key === 'SMOKEKEY'
            && history[0].zoteroItem.libraryID === Zotero.Libraries.userLibraryID
            && history[0].messages[0].content === 'Remember this item conversation', 'Conversation owner or messages lost after restart');
          expect(await store.deleteConversationHistory(), 'Conversation deletion failed');
          expect(await store.getKey('openai') === 'nodus-smoke-updated-key', 'API key lost after restart');
          expect(await store.getKey('gemini') === 'nodus-smoke-legacy-key', 'Migrated key lost after restart');
          const manual = await store.getManual();
          expect(manual.port === 4322 && manual.token === 'nodus-smoke-bridge-token', 'Bridge lost after restart');
          expect(await store.setKey('openai', '') && await store.setKey('gemini', '') && await store.setManual(0, ''), 'Credential deletion failed');
          expect(await store.getKey('openai') === '' && await store.getKey('gemini') === '' && (await store.getManual()).token === '', 'Deleted credentials remain readable');
          Zotero.debug('[Nodus smoke] encrypted credential restart and deletion passed');
        }
        if (phase === 'verify-credentials' && ${backupSmoke}) {
          // Bootstrap put the staged backup in place before anything opened these files.
          const Z = store.importModule('backup-zip.sys.mjs');
          const want = JSON.parse(await IOUtils.readUTF8(${JSON.stringify(backupExpectPath)}));
          const profile = PathUtils.profileDir, data = Zotero.DataDirectory.dir;
          for (const [k, crc] of Object.entries(want.files)) {
            const [root, rel] = k.split(/:(.*)/s);
            const p = PathUtils.join(root === 'profile' ? profile : data, ...rel.split('/'));
            expect(await IOUtils.exists(p), 'Not restored: ' + k);
            expect(Z.crc32(await IOUtils.read(p)) === crc, 'Restored with different bytes: ' + k);
          }
          expect(!(await IOUtils.exists(PathUtils.join(profile, 'nodus-backup-pending'))), 'The staged backup was not cleared');
          expect(await IOUtils.exists(PathUtils.join(profile, 'nodus-backup-replaced')), 'What the restore replaced was not kept');
          expect(Zotero.Prefs.get('nodus.backupSmoke') === 'kept' && Zotero.Prefs.get('nodus.accent') === '#2a7f62', 'Preferences not restored');
          expect(!Zotero.Prefs.get('nodus.key.openrouter'), 'A key came back from the backup');
          expect(!String(Zotero.Prefs.get('nodus.translation') || '').includes('secret') && JSON.parse(Zotero.Prefs.get('nodus.translation')).engine === 'synthetic', 'Translation settings without their key');
          const evDb = new Zotero.DBConnection(PathUtils.join(profile, 'nodus-zotero-evidence', 'nodus-evidence.sqlite'));
          const r = await evDb.rowQueryAsync('SELECT data_path, vector_path FROM evidence_indexes WHERE attachment_key=?', [want.attachmentKey]);
          const row = r ? { data_path: String(r.data_path), vector_path: String(r.vector_path) } : null;
          await evDb.closeDatabase(true);
          expect(row && row.data_path === PathUtils.join(profile, 'nodus-zotero-evidence', '1-' + want.attachmentKey + '.json.gz'), 'Evidence paths not moved to this profile: ' + JSON.stringify(row));
          expect(typeof Zotero.Utilities.Internal.quitZotero === 'function', 'The card restarts Zotero with Zotero.Utilities.Internal.quitZotero');
          const last = JSON.parse(Zotero.Prefs.get('nodus.backupLastRestore'));
          expect(last.sections.length === 13 && !last.errors, 'Restore report: ' + JSON.stringify(last));
          Zotero.debug('[Nodus smoke] backup restored passed ' + JSON.stringify(last));
        }
        if (phase === 'save-credentials' && ${backupSmoke}) {
          const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
          const shots = ${JSON.stringify(shotsDir)};
          const svc = store.importModule('backup-service.sys.mjs').BackupService;
          const Z = store.importModule('backup-zip.sys.mjs');
          const profile = PathUtils.profileDir, data = Zotero.DataDirectory.dir;
          const put = async (root, rel, bytes) => { const p = PathUtils.join(root, ...rel.split('/')); await IOUtils.makeDirectory(PathUtils.parent(p), { createAncestors: true, ignoreExisting: true }); await IOUtils.write(p, typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes); return p; };
          const noise = (n, seed) => new Uint8Array(n).map((_, i) => (i * 131 + seed * 7) % 256);
          const parent = new Zotero.Item('journalArticle'); parent.setField('title', 'Synthetic backup reference'); parent.setField('date', '2023'); await parent.saveTx();
          const attachment = await Zotero.Attachments.importFromFile({ file: ${JSON.stringify(automaticPdfPath)}, parentItemID: parent.id });
          const ref = { libraryID: parent.libraryID, key: parent.key };
          const stem = parent.libraryID + '-' + parent.key;
          // One synthetic file in every section, plus models and runtimes that must stay out.
          const files = {
            'profile:nodus-zotero-concepts.json': JSON.stringify({ items: [{ ...ref, concepts: ['synthetic concept'] }] }),
            'profile:nodus-zotero-posters/index.json': JSON.stringify([{ id: 'p1', file: 'p1.jpg', ...ref }]),
            'profile:nodus-zotero-posters/p1.jpg': noise(40000, 1),
            ['profile:nodus-zotero-podcasts/' + stem + '.json']: JSON.stringify({ ...ref, script: 'Synthetic podcast script.' }),
            ['profile:nodus-zotero-quiz/' + stem + '.json']: JSON.stringify({ ...ref, questions: [{ q: 'Synthetic question?', a: 'Yes' }] }),
            ['profile:nodus-zotero-outlines/' + stem + '.json']: JSON.stringify({ ...ref, outline: ['One', 'Two'] }),
            'profile:nodus-zotero-audio/abc123def4567890/meta.json': JSON.stringify({ createdAt: 1, fragments: [{ durationS: 1, text: 'Synthetic narration.' }] }),
            'profile:nodus-zotero-audio/abc123def4567890/0.wav': noise(30000, 2),
            'profile:nodus-zotero-translate/queue.json': JSON.stringify({ jobs: [{ id: 'j1', title: 'Synthetic', ...ref }] }),
            'data:nodus-translations/documents.json': JSON.stringify([{ file: 'Synthetic (en).pdf', ...ref }]),
            'data:nodus-translations/Synthetic (en).pdf': noise(25000, 3),
            'data:nodus-reading.json': JSON.stringify({ version: 1, documents: {}, queues: {} }),
            'data:nodus-custom-properties.json': JSON.stringify({ version: 1, definitions: [], values: {}, filters: {} }),
          };
          const outside = {
            'profile:nodus-zotero-tts/models/model.bin': noise(5000, 4),
            'profile:nodus-zotero-translate/runtime/python.bin': noise(5000, 5),
            'profile:nodus-zotero-translate/logs/run.log': 'log',
            'profile:nodus-zotero-posters/p2.jpg.tmp': 'partial',
          };
          const at = (k) => { const [root, rel] = k.split(/:(.*)/s); return [root === 'profile' ? profile : data, rel]; };
          for (const [k, v] of Object.entries({ ...files, ...outside })) await put(...at(k), v);
          const canvas = await store.importModule('canvas-store.sys.mjs').CanvasService.create({ name: 'Synthetic backup canvas', template: 'concept-map' });
          // An evidence row recorded on "another computer": its paths must be rewritten.
          const evDir = PathUtils.join(profile, 'nodus-zotero-evidence');
          await put(evDir, '1-' + attachment.key + '.json.gz', noise(2000, 6));
          await put(evDir, '1-' + attachment.key + '.f32', noise(2048, 7));
          const evDb = new Zotero.DBConnection(PathUtils.join(evDir, 'nodus-evidence.sqlite'));
          await evDb.queryAsync('INSERT OR REPLACE INTO evidence_indexes (library_id, attachment_key, item_key, signature, index_version, embedding_model, total_pages, total_chars, data_path, vector_path, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            [1, attachment.key, parent.key, 'sig', 1, 'synthetic', 1, 10, '/elsewhere/old/1-' + attachment.key + '.json.gz', '/elsewhere/old/1-' + attachment.key + '.f32', Date.now()]);
          await evDb.closeDatabase(true);
          Zotero.Prefs.set('nodus.backupSmoke', 'kept');
          Zotero.Prefs.set('nodus.accent', '#2a7f62');
          Zotero.Prefs.set('nodus.key.openrouter', 'nodus-smoke-backup-secret');
          Zotero.Prefs.set('nodus.translation', JSON.stringify({ engine: 'synthetic', apiKey: 'nodus-smoke-backup-secret' }));
          // The Settings card, as people see it.
          const frame = win.document.getElementById('nodus-sidebar-frame').contentWindow;
          const sidebar = win.document.getElementById('nodus-sidebar');
          sidebar.hidden = false; win.document.getElementById('nodus-splitter').hidden = false; sidebar.style.width = '420px';
          frame.openScreen('settings');
          const deadline = Date.now() + 30000;
          while (frame.document.querySelectorAll('#nd-backup-sections .nd-backup-item').length < 13) { if (Date.now() > deadline) throw new Error('Backup card did not list its sections'); await delay(100); }
          frame.document.querySelector('[data-set="backup"]').scrollIntoView({ block: 'start' });
          await delay(400);
          const snapFrame = async (name) => {
            const w = Math.ceil(frame.innerWidth), h = Math.ceil(frame.innerHeight);
            const c = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas'); c.width = w * 2; c.height = h * 2;
            const ctx = c.getContext('2d'); ctx.scale(2, 2); ctx.drawWindow(frame, 0, 0, w, h, 'rgb(255,255,255)', 0x04);
            const blob = await new Promise(r => c.toBlob(r, 'image/png'));
            await IOUtils.write(shots + '/' + name + '.png', new Uint8Array(await blob.arrayBuffer()));
          };
          await snapFrame('backup-settings');
          // Export everything.
          const zipPath = PathUtils.join(${JSON.stringify(shotsDir)}, 'nodus-backup.zip');
          const progress = [];
          const res = await svc.exportTo(zipPath, { env: win, onProgress: p => progress.push(p.done / p.total) });
          expect(res.size > 60000 && progress.length > 5 && progress.every(x => x >= 0 && x <= 1), 'Export size or progress: ' + res.size + ' ' + progress.length);
          const bytes = await IOUtils.read(zipPath);
          const zip = await Z.openZip(async (o, l) => bytes.subarray(o, o + l), bytes.length, { env: win });
          const names = zip.entries.map(e => e.name);
          const want = Object.keys(files).map(k => { const [root, rel] = k.split(/:(.*)/s); return svc.core.entryName(svc.core.SECTIONS.find(sec => sec.sources.some(src => src.root === root && (rel === src.path || rel.startsWith(src.path + '/')))).id, root, rel); });
          for (const n of [...want, 'manifest.json', 'items.json', 'README.txt', 'settings/prefs.json', 'chats/profile/nodus-zotero-conversations.json', 'semantic/profile/nodus-zotero-evidence/nodus-evidence.sqlite', 'canvas/data/nodus-canvas/canvases/' + canvas.id + '.json'])
            expect(names.includes(n), 'Missing from the zip: ' + n + ' in ' + names.join(', '));
          expect(!names.some(n => /nodus-zotero-tts|runtime|logs|\\.tmp$|-wal$|-shm$/.test(n)), 'Models, runtimes, logs or temp files in the zip: ' + names.filter(n => /tts|runtime|logs|tmp/.test(n)).join(', '));
          let secretFound = false;
          for (const e of zip.entries) if (new TextDecoder().decode(await zip.readEntry(e)).includes('nodus-smoke-backup-secret')) secretFound = e.name;
          expect(!secretFound, 'A key reached the zip in ' + secretFound);
          const prefsDoc = JSON.parse(new TextDecoder().decode(await zip.readEntry(zip.find('settings/prefs.json'))));
          expect(prefsDoc.prefs.some(p => p.name === 'nodus.backupSmoke' && p.value === 'kept') && !prefsDoc.prefs.some(p => /nodus\\.(key\\.|token$)/.test(p.name)), 'Preferences in the zip');
          const itemsDoc = JSON.parse(new TextDecoder().decode(await zip.readEntry(zip.find('items.json'))));
          const entry = itemsDoc.items.find(it => it.key === parent.key);
          expect(entry && entry.exists && entry.title === 'Synthetic backup reference' && entry.year === '2023' && entry.files.length >= 5, 'Item index: ' + JSON.stringify(entry));
          expect(itemsDoc.libraries.some(l => l.type === 'user'), 'Libraries in the item index');
          // Remember every file as it was, then wipe and change everything.
          const expectFiles = {};
          for (const k of Object.keys(files)) { const [root, rel] = at(k); expectFiles[k] = Z.crc32(await IOUtils.read(PathUtils.join(root, ...rel.split('/')))); }
          expectFiles['data:nodus-canvas/canvases/' + canvas.id + '.json'] = Z.crc32(await IOUtils.read(PathUtils.join(data, 'nodus-canvas', 'canvases', canvas.id + '.json')));
          for (const k of Object.keys(files)) { const [root, rel] = at(k); await IOUtils.remove(PathUtils.join(root, rel.split('/')[0]), { recursive: true, ignoreAbsent: true }); }
          await IOUtils.writeUTF8(PathUtils.join(profile, 'nodus-zotero-quiz', stem + '.json'), '{"changed":true}');
          Zotero.Prefs.set('nodus.backupSmoke', 'changed');
          Zotero.Prefs.set('nodus.accent', '#000000');
          Zotero.Prefs.set('nodus.key.openrouter', '');
          const info = await svc.inspect(zipPath, { env: win });
          // The credential phase's conversation points at a made-up item (SMOKEKEY): the only one not found.
          expect(info.items.total >= 3 && info.items.found === info.items.total - 1 && !info.libraries.missing.length, 'Inspect: ' + JSON.stringify(info.items));
          expect(info.sections.filter(sec => sec.inZip).length === 13, 'Every section is in the zip: ' + info.sections.filter(sec => sec.inZip).map(sec => sec.id));
          // The import panel, as people see it: what the backup holds and what it refers to.
          await frame.importBackup(zipPath);
          const panel = frame.document.getElementById('nd-backup-import-panel');
          const until = Date.now() + 20000;
          while (panel.hidden && Date.now() < until) await delay(100);
          expect(!panel.hidden && panel.querySelectorAll('.nd-backup-item').length === 13 && /5\\.21|Nodus for Zotero/.test(panel.textContent), 'Import panel: ' + panel.textContent.slice(0, 300));
          panel.scrollIntoView({ block: 'start' });
          await delay(300);
          await snapFrame('backup-import-panel');
          [...panel.querySelectorAll('button')].find(b => b.classList.contains('nd-btn-ghost')).click();
          expect(panel.hidden, 'Cancel closes the import panel');
          const staged = await svc.stage(zipPath, { env: win });
          expect(staged.files >= Object.keys(files).length && staged.prefs >= 3 && await svc.hasPending(), 'Stage: ' + JSON.stringify(staged));
          await frame.refreshBackup();
          await delay(300);
          frame.document.getElementById('nd-backup-export').scrollIntoView({ block: 'start' });
          await delay(300);
          await snapFrame('backup-pending');
          expect(frame.document.getElementById('nd-backup-status').textContent.length > 10, 'The card says a restore is pending');
          await IOUtils.writeUTF8(${JSON.stringify(backupExpectPath)}, JSON.stringify({ files: expectFiles, attachmentKey: attachment.key, quiz: stem }));
          Zotero.debug('[Nodus smoke] backup exported and staged ' + JSON.stringify({ size: res.size, entries: names.length, items: itemsDoc.items.length }));
        }
        if (phase === 'save-credentials' && ${updateSmoke}) {
          const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
          const nextVersion = ${JSON.stringify(updateVersion)};
          win.document.getElementById('nodus-sidebar').hidden = false;
          const before = win.document.getElementById('nodus-sidebar-frame').contentWindow;
          expect(before.NodusStore && !before.NodusUpdateProbe, 'The sidebar must have loaded the current build before the update');
          const beforeNotes = await before.loadReadingNotesModule();
          expect(beforeNotes && !beforeNotes.updateProbe, 'Reading Notes must load from the current build before the update');
          const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
          const install = await AddonManager.getInstallForFile(Zotero.File.pathToFile(${JSON.stringify(updateXpiPath)}));
          await install.install();
          const deadline = Date.now() + 60000;
          let after = null;
          while (!after) {
            if (Date.now() > deadline) throw new Error('The updated sidebar did not load');
            const panel = win.document.getElementById('nodus-sidebar');
            if (panel) panel.hidden = false;
            const frame = win.document.getElementById('nodus-sidebar-frame')?.contentWindow;
            if (frame && String(frame.location.search).includes(nextVersion) && frame.NodusStore && frame.document.readyState === 'complete') after = frame;
            else await delay(100);
          }
          const scripts = [...after.document.querySelectorAll('script[src]')].map(el => el.getAttribute('src'));
          expect(after.NodusUpdateProbe === nextVersion, 'After the in-place update the sidebar still ran the previous store.js (probe=' + after.NodusUpdateProbe + ')');
          expect(after.NodusStore.getTabLayout().order.includes('notes'), 'Reading Notes missing from the tab layout after the update');
          const notes = await after.loadReadingNotesModule();
          expect(notes && notes.updateProbe === nextVersion, 'After the in-place update Reading Notes did not load with its own dependencies (module=' + !!notes + ', probe=' + (notes && notes.updateProbe) + ')');
          Zotero.debug('[Nodus smoke] in-place update ran the new sidebar scripts: ' + scripts.filter(src => /store\\.js/.test(src)).join(','));
        }
        Zotero.debug('[Nodus smoke] UI and evidence database ready; requesting normal quit');
        Services.startup.quit(Components.interfaces.nsIAppStartup.eAttemptQuit);
        return;
      }
      timer = setTimeout(check, 250);
    } catch (error) { Zotero.debug('[Nodus smoke] FAILED: ' + error); }
  }
  timer = setTimeout(check, 250);
}
`));
driver.writeZip(path.join(extensionsDir, `${driverID}.xpi`));
writeFileSync(path.join(profileDir, 'prefs.js'), [
  'user_pref("extensions.startupScanScopes", 15);',
  'user_pref("extensions.autoDisableScopes", 0);',
  'user_pref("extensions.update.enabled", false);',
  'user_pref("extensions.zotero.httpServer.enabled", false);',
  'user_pref("extensions.zotero.sync.autoSync", false);',
  'user_pref("extensions.zoteroMacWordIntegration.skipInstallation", true);',
  'user_pref("extensions.zoteroOpenOfficeIntegration.skipInstallation", true);',
  'user_pref("extensions.zotero.nodus.mode", "standalone");',
  ...(layoutSmoke ? ['user_pref("extensions.zotero.nodus.lang", "es");'] : []),
  ...(classicScrollbars ? ['user_pref("ui.useOverlayScrollbars", 0);'] : []),
  'user_pref("extensions.zotero.useDataDir", true);',
  `user_pref("extensions.zotero.dataDir", ${JSON.stringify(dataDir)});`,
  '',
].join('\n'));

let output = '';
let child;
let succeeded = false;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const readState = () => {
  const statePath = path.join(profileDir, 'extensions.json');
  if (!existsSync(statePath)) return null;
  try {
    const state = JSON.parse(readFileSync(statePath, 'utf8'));
    return state.addons?.find((entry) => entry.id === addon.id) ?? null;
  } catch {
    return null;
  }
};
let launches = 0;
const startZotero = () => {
  output = '';
  const logName = launches++ ? `live-${launches}.log` : 'live.log';
  const process = spawn(zoteroBin, ['-profile', profileDir, '-no-remote', '-ZoteroDebugText'], {
    env: { ...globalThis.process.env, MOZ_NO_REMOTE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const append = (chunk) => { output = (output + chunk.toString()).slice(-2_000_000); if (embeddingBenchmark || embeddingSwitchSmoke || automaticPreparationSmoke || layoutSmoke || updateSmoke || canvasSmoke || notepadSmoke || citationsSmoke) writeFileSync(path.join(profileDir, logName), output); };
  process.stdout.on('data', append);
  process.stderr.on('data', append);
  return process;
};
const stopZotero = async () => {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([new Promise((resolve) => child.once('exit', resolve)), wait(5_000)]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await Promise.race([new Promise((resolve) => child.once('exit', resolve)), wait(2_000)]);
  }
};
if (embeddingBenchmark) mkdirSync(path.dirname(benchmarkOutput), { recursive: true });
const diagnostic = () => output.split('\n')
  .filter((line) => /nodus|extension is invalid|update_url|bootstrap|error/i.test(line))
  .slice(-80)
  .join('\n');

try {
  // Phase 1: let a completely fresh Zotero profile discover and register the
  // XPI. Zotero can finish first-run profile setup before invoking bootstrap,
  // so registration and runtime startup are intentionally separate gates.
  child = startZotero();
  const registrationDeadline = Date.now() + Math.max(15_000, Math.floor(timeoutMs / 2));
  let registered = false;
  while (Date.now() < registrationDeadline) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Zotero exited during registration with code ${child.exitCode}`);
    const state = readState();
    if (
      state?.version === manifest.version
      && state.active === true
      && state.appDisabled === false
      && state.userDisabled === false
      && state.seen === true
    ) {
      registered = true;
      break;
    }
    await wait(250);
  }
  if (!registered) {
    throw new Error(`Zotero did not register the XPI\nstate=${JSON.stringify(readState())}\n${diagnostic()}`);
  }
  await stopZotero();

  // Phase 2: prove that the registered add-on really executes bootstrap on a
  // normal subsequent launch and persists the per-add-on update opt-out.
  child = startZotero();
  const startupDeadline = Date.now() + timeoutMs;
  let started = false;
  while (Date.now() < startupDeadline) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Zotero exited during startup with code ${child.exitCode}`);
    const state = readState();
    if (
      state?.version === manifest.version
      && state.active === true
      && state.appDisabled === false
      && state.userDisabled === false
      && state.applyBackgroundUpdates === 0
      && output.includes(`[Nodus] startup complete v${manifest.version}`)
    ) {
      started = true;
      break;
    }
    await wait(250);
  }
  if (!started) {
    throw new Error(`Zotero did not start the registered add-on within ${timeoutMs} ms\nstate=${JSON.stringify(readState())}\n${diagnostic()}`);
  }
  writeFileSync(quitRequestPath, 'save-credentials');
  const shutdownDeadline = Date.now() + ((embeddingBenchmark || embeddingSwitchSmoke || automaticPreparationSmoke) ? 1_800_000 : (layoutSmoke || updateSmoke || canvasSmoke || backupSmoke || notepadSmoke || citationsSmoke) ? 240_000 : 20_000);
  while (child.exitCode === null && child.signalCode === null && Date.now() < shutdownDeadline) {
    if (output.includes('[Nodus smoke] FAILED:')) throw new Error(diagnostic());
    await wait(100);
  }
  if (child.exitCode !== 0 || child.signalCode !== null
    || !output.includes('[Nodus smoke] UI and evidence database ready; requesting normal quit')
    || !output.includes('[Nodus smoke] encrypted credential saves, updates and migrations passed')) {
    throw new Error(`Zotero did not exit normally after opening the evidence database\n${diagnostic()}`);
  }
  if (automaticPreparationSmoke && !output.includes('[Nodus smoke] automatic model download, reader vectors and six-pixel divider passed')) throw new Error('Missing automatic preparation proof');
  if (embeddingSwitchSmoke && !output.includes('[Nodus smoke] embedding activation, binary reuse and cancellation passed')) throw new Error('Missing model-switch proof');
  if (layoutSmoke && !output.includes('[Nodus smoke] layout passed')) throw new Error('Missing layout proof');
  if (updateSmoke && !output.includes('[Nodus smoke] in-place update ran the new sidebar scripts')) throw new Error('Missing in-place update proof');
  if (canvasSmoke && !output.includes('[Nodus smoke] canvas passed')) throw new Error('Missing Research Canvas proof');
  if (notepadSmoke && !output.includes('[Nodus smoke] notepad passed')) throw new Error('Missing Notepad proof');
  if (citationsSmoke && !output.includes('[Nodus smoke] citations passed')) throw new Error('Missing Smart Citations proof');
  if (backupSmoke && !output.includes('[Nodus smoke] backup exported and staged')) throw new Error('Missing backup export proof');
  const encryptedLogins = JSON.parse(readFileSync(path.join(profileDir, 'logins.json'), 'utf8'));
  const providerLogins = encryptedLogins.logins.filter((login) => login.hostname === 'chrome://nodus');
  if (providerLogins.length !== 3 || providerLogins.some((login) => !login.encryptedUsername || !login.encryptedPassword)
    || JSON.stringify(encryptedLogins).includes('nodus-smoke-')) {
    throw new Error('Credentials were not persisted encrypted in logins.json');
  }

  // Phase 3: use the same disposable profile after a normal restart to prove
  // that credentials survive on disk and can still be removed securely.
  writeFileSync(quitRequestPath, 'verify-credentials');
  child = startZotero();
  const restartDeadline = Date.now() + timeoutMs;
  while (child.exitCode === null && child.signalCode === null && Date.now() < restartDeadline) {
    if (output.includes('[Nodus smoke] FAILED:')) throw new Error(diagnostic());
    await wait(100);
  }
  if (child.exitCode !== 0 || child.signalCode !== null
    || !output.includes('[Nodus smoke] encrypted credential restart and deletion passed')) {
    throw new Error(`Credential verification after restart failed\n${diagnostic()}`);
  }
  if (backupSmoke && !output.includes('[Nodus smoke] backup restored passed')) throw new Error(`Backup restore after restart failed\n${diagnostic()}`);
  if (embeddingBenchmark) {
    const report = JSON.parse(readFileSync(benchmarkOutput, 'utf8'));
    if (report.models.length !== 3 || report.models.some(model => model.error)) throw new Error('Local embedding benchmark incomplete: inspect ' + benchmarkOutput);
  }
  succeeded = true;
  console.log(`Zotero live smoke passed: ${addon.id} v${manifest.version} on ${zoteroBin}`);
  if (layoutSmoke || canvasSmoke || backupSmoke || notepadSmoke || citationsSmoke) console.log(`Captures: ${shotsDir}`);
  console.log('registered=true active=true appDisabled=false userDisabled=false backgroundUpdates=disabled startup=true ui=true evidence=true normalShutdown=true credentials=encrypted migration=true credentialRestart=true credentialDeletion=true itemHistory=true historyRestart=true historyDeletion=true');
} finally {
  await stopZotero();
  writeFileSync(path.join(profileDir, 'smoke.log'), output);
  if (keepProfile || !succeeded) console.error(`Live-smoke profile kept at ${profileDir}`);
  else rmSync(profileDir, { recursive: true, force: true });
}
