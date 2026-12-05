// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only

// Nodus for Zotero — Research Canvas. The pure core, the card renderer and the strings run
// here for real; the Zotero wiring (window, buttons, menus, Add to Canvas, build) is checked
// in the source.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');
const content = (name) => pathToFileURL(path.join(repoRoot, 'zotero-plugin/content', name)).href;
const core = await import(content('canvas-core.sys.mjs'));
const render = await import(content('canvas-render.sys.mjs'));
const { STRINGS, canvasStrings } = await import(content('canvas-strings.sys.mjs'));

const WINDOW_SCRIPTS = ['canvas-app.js', 'canvas-engine.js', 'canvas-explorer.js', 'canvas-inspector.js', 'canvas-ui.js', 'canvas-picker.js'];
const MODULES = ['canvas-core.sys.mjs', 'canvas-render.sys.mjs', 'canvas-sources.sys.mjs', 'canvas-store.sys.mjs'];
const src = Object.fromEntries([...WINDOW_SCRIPTS, ...MODULES].map((name) => [name, read('zotero-plugin/content/' + name)]));
const bootstrapJs = read('zotero-plugin/bootstrap.js');

const note = (props = {}) => core.createElement('note', { data: { html: '<p>Alpha</p>' }, ...props });

// ── model ───────────────────────────────────────────────────────────────────
test('model: every step undoes and redoes exactly, a drag is one step', () => {
  const m = new core.CanvasModel(core.createDocument({ name: 'Board' }));
  const a = m.add(note({ x: 0, y: 0 }));
  const b = m.add(note({ x: 400, y: 0, data: { html: '<p>Beta</p>' } }));
  const edge = m.addEdge({ from: { id: a.id }, to: { id: b.id }, relation: 'supports' });
  assert.equal(edge.relation, 'supports');
  assert.equal(edge.style.endCap, 'arrow');
  m.update(a.id, { x: 100, data: { html: '<p>Alpha 2</p>' } });
  assert.equal(m.get(a.id).x, 100);
  assert.equal(m.undo(), 'update');
  assert.equal(m.get(a.id).x, 0);
  assert.equal(m.get(a.id).data.html, '<p>Alpha</p>');
  m.redo();
  assert.equal(m.get(a.id).data.html, '<p>Alpha 2</p>');

  // Removing a card takes its connections with it, and undo brings both back.
  m.remove([b.id]);
  assert.equal(m.edges.length, 0);
  m.undo();
  assert.equal(m.edges.length, 1);
  assert.ok(m.get(b.id));

  // A drag: many updates inside begin/end are one undo step; cancel puts things back.
  const before = m.undoStack.length;
  m.begin('move');
  for (let i = 1; i <= 5; i++) m.update(a.id, { x: 100 + i * 10 });
  m.end();
  assert.equal(m.undoStack.length, before + 1);
  m.begin('move');
  m.update(a.id, { x: 999 });
  m.cancel();
  assert.equal(m.get(a.id).x, 150);
});

test('model: the clean hook runs at load and before a step is recorded', () => {
  const strip = (el) => { if (el.data && typeof el.data.html === 'string') el.data.html = el.data.html.replace(/<script[\s\S]*?<\/script>/gi, ''); };
  const m = new core.CanvasModel({ elements: [{ id: 'a', type: 'note', data: { html: '<b>x</b><script>1</script>' } }] }, { clean: strip });
  assert.equal(m.get('a').data.html, '<b>x</b>');
  const seen = [];
  m.on((change) => seen.push(m.get('a').data.html));
  m.update('a', { data: { html: '<script>2</script>y' } });
  assert.equal(m.get('a').data.html, 'y');
  assert.deepEqual(seen, ['y'], 'listeners (the renderer) only ever see the clean value');
  assert.equal(m.undoStack.at(-1).els[0].after.data.html, 'y', 'the undo history keeps the clean value');
  assert.match(src['canvas-app.js'], /new core\.CanvasModel\(doc, \{ clean: cleanElement \}\)/);
  assert.match(src['canvas-app.js'], /el\.data\.cache = r\.cache; el\.data\.missing = false; cleanElement\(el\)/, 'Zotero notes refreshed in place are cleaned too');
});

test('documents from files: unsafe ids, styles and asset names never get through', () => {
  const doc = core.normalizeDocument({
    elements: [
      { id: 'x"><img src=x>', type: 'note' },
      { id: 'ok', type: 'note', style: { color: 'red" onload="x', fontSize: 14, fontFamily: 'serif' }, parent: 'a"b' },
      { id: 'ok', type: 'note' },
      { id: 'other', type: 'not-a-type' },
    ],
    edges: [{ id: 'e1', from: { id: 'ok' }, to: { id: 'missing' } }],
    assets: { '../evil': { name: 'a' }, '..': { name: 'b' }, 'good.png': { name: 'c', file: 'good.png' } },
  });
  assert.deepEqual(doc.elements.map((e) => e.id), ['ok']);
  assert.equal(doc.elements[0].style.color, 'default', 'a colour that could leave its attribute falls back');
  assert.equal(doc.elements[0].style.fontSize, 14);
  assert.equal(doc.elements[0].parent, '');
  assert.equal(doc.edges.length, 0, 'an edge to a card that is not there is dropped');
  assert.deepEqual(Object.keys(doc.assets), ['good.png']);
});

// ── geometry and editing helpers ────────────────────────────────────────────
test('connections: three routes, anchors stay on the cards', () => {
  const a = note({ x: 0, y: 0, w: 200, h: 100 });
  const b = note({ x: 500, y: 300, w: 200, h: 100 });
  const lookup = (id) => (id === a.id ? a : id === b.id ? b : null);
  for (const route of core.ROUTES) {
    const g = core.edgeGeometry(core.createEdge({ from: { id: a.id }, to: { id: b.id }, route }), lookup);
    assert.ok(g && g.points.length >= 2, route);
    const first = g.points[0], last = g.points.at(-1);
    assert.ok(first.x >= a.x - 1 && first.x <= a.x + a.w + 1 && first.y >= a.y - 1 && first.y <= a.y + a.h + 1, route + ' starts on its card');
    assert.ok(last.x >= b.x - 1 && last.x <= b.x + b.w + 1 && last.y >= b.y - 1 && last.y <= b.y + b.h + 1, route + ' ends on its card');
  }
  assert.deepEqual(core.RELATIONS.map((r) => r.id).slice(0, 8), ['supports', 'contradicts', 'complements', 'cites', 'causes', 'consequence', 'develops', 'related']);
});

test('align, distribute, duplicate and search', () => {
  const els = [note({ x: 0, y: 0, w: 100 }), note({ x: 300, y: 50, w: 100 }), note({ x: 900, y: 10, w: 100 })];
  assert.ok(core.alignPositions(els, 'left').every((p) => p.x === 0));
  const xs = core.distributePositions(els, 'h').map((p) => p.x);
  assert.deepEqual(xs, [0, 450, 900], 'equal gaps between the cards, the ends stay');
  const doc = core.createDocument();
  doc.elements.push(...els);
  doc.edges.push(core.createEdge({ from: { id: els[0].id }, to: { id: els[1].id } }));
  const dup = core.duplicateSet(doc, [els[0].id, els[1].id]);
  assert.equal(dup.elements.length, 2);
  assert.equal(dup.edges.length, 1, 'a connection between two copied cards is copied');
  assert.ok(dup.elements.every((e) => !els.some((o) => o.id === e.id)));
  assert.equal(dup.edges[0].from.id, dup.map.get(els[0].id));
  els[2].data.html = '<p>Économie</p>';
  assert.deepEqual(core.searchDocument(doc, 'economie').map((h) => h.id), [els[2].id], 'accent-insensitive');
});

// ── pasted and dropped content ──────────────────────────────────────────────
test('URLs: YouTube with its start time, images, plain links, nothing else', () => {
  assert.deepEqual(core.classifyUrl('https://youtu.be/abcdefghijk?t=90'), { kind: 'youtube', url: 'https://youtu.be/abcdefghijk?t=90', videoId: 'abcdefghijk', start: 90 });
  assert.deepEqual(core.parseYouTube('https://www.youtube.com/watch?v=abcdefghijk&t=1m5s'), { videoId: 'abcdefghijk', start: 65 });
  assert.equal(core.parseYouTube('https://www.youtube.com/shorts/abcdefghijk').videoId, 'abcdefghijk');
  assert.equal(core.classifyUrl('https://example.org/a.png').kind, 'image');
  assert.equal(core.classifyUrl('https://example.org/page').kind, 'web');
  assert.equal(core.classifyUrl('not a url'), null);
  assert.equal(core.classifyUrl('javascript:alert(1)'), null);
  assert.match(core.youtubeEmbed('abcdefghijk', 30), /^https:\/\/www\.youtube-nocookie\.com\/embed\/abcdefghijk\?.*start=30/);
  const meta = core.parsePageMeta('<html><head><title>T</title><meta property="og:title" content="Page &amp; title"><meta property="og:image" content="/img.png"></head></html>', 'https://example.org/a/b');
  assert.equal(meta.title, 'Page & title');
  assert.equal(meta.image, 'https://example.org/img.png');
});

test('markdown both ways: what JSON Canvas text nodes carry', () => {
  assert.equal(core.markdownToHtml('# T\n**a** _b_ snake_case\n- x\n- [x] done'), '<h1>T</h1><p><strong>a</strong> <em>b</em> snake_case</p><ul><li>x</li></ul><ul class="checklist"><li data-checked="true">done</li></ul>');
  assert.equal(core.markdownToHtml('[x](javascript:void)'), '<p>x</p>', 'only safe links');
  assert.match(core.htmlToMarkdown('<p><strong>a</strong> <em>b</em></p><ul><li>x</li></ul>'), /\*\*a\*\* \*b\*\n\n- x/);
});

// ── templates, export and import ────────────────────────────────────────────
test('templates: each one builds a valid canvas', () => {
  for (const id of core.TEMPLATES) {
    const built = core.buildTemplate(id, (k) => k);
    const doc = core.normalizeDocument({ ...core.createDocument(), elements: built.elements, edges: built.edges });
    assert.equal(doc.elements.length, built.elements.length, id);
    assert.equal(doc.edges.length, built.edges.length, id);
    if (id !== 'blank') assert.ok(built.elements.length > 0, id);
  }
});

test('JSON Canvas: a round trip keeps cards, connections and colours; foreign ids are made safe', () => {
  const m = new core.CanvasModel(core.createDocument({ name: 'Board' }));
  const a = m.add(note({ x: 0, y: 0, style: { color: 'green' } }));
  const b = m.add(note({ x: 400, y: 0, data: { html: '<p><strong>Beta</strong></p>' } }));
  m.add(core.createElement('shape', { x: 0, y: 300, data: { shape: 'ellipse', html: 'S' } }));
  m.addEdge({ from: { id: a.id }, to: { id: b.id }, label: { text: 'because' } });
  const out = core.toJsonCanvas(m.doc);
  assert.equal(out.canvas.nodes.length, 3);
  assert.equal(out.canvas.edges[0].label, 'because');
  assert.ok(out.warnings.includes('shapes'), 'what JSON Canvas cannot hold is reported');
  const back = core.fromJsonCanvas(JSON.stringify(out.canvas)).doc;
  assert.equal(back.elements.length, 3);
  assert.equal(back.edges.length, 1);
  assert.equal(back.elements.find((e) => e.id === a.id).style.color, 'green');
  assert.match(back.elements.find((e) => e.id === b.id).data.html, /<strong>Beta<\/strong>/);

  const foreign = core.fromJsonCanvas({ nodes: [{ id: 'a.b/1', type: 'text', text: 'x', x: 0, y: 0 }, { id: 'n2', type: 'text', text: 'y', x: 300, y: 0 }], edges: [{ id: 'e.1', fromNode: 'a.b/1', toNode: 'n2' }] }).doc;
  assert.equal(foreign.elements.length, 2);
  assert.match(foreign.elements[0].id, /^[\w-]+$/);
  assert.equal(foreign.edges[0].from.id, foreign.elements[0].id, 'the connection follows the renamed card');
  assert.throws(() => core.fromJsonCanvas('{"hello":1}'), /CANVAS_BAD_JSON_CANVAS/);
});

test('backup: the native format comes back whole', () => {
  const m = new core.CanvasModel(core.createDocument({ name: 'Board' }));
  const a = m.add(note());
  a.comments = [{ id: 'c1', text: 'Check this', created: 1, modified: 1 }];
  const b = m.add(core.createElement('todo', { data: { title: 'Steps', items: [{ text: 'one', done: true }] } }));
  m.addEdge({ from: { id: a.id }, to: { id: b.id }, relation: 'develops' });
  const { doc } = core.readBackup(JSON.stringify(core.backupPayload(m.doc, { 'x.png': 'data:image/png;base64,AA==' })));
  assert.equal(doc.name, 'Board');
  assert.equal(doc.elements.length, 2);
  assert.equal(doc.elements[0].comments[0].text, 'Check this');
  assert.equal(doc.edges[0].relation, 'develops');
  assert.deepEqual(core.stats(doc), { elements: 2, connections: 1, sources: 0 });
});

// ── rendering ───────────────────────────────────────────────────────────────
test('cards: every type renders, titles are escaped, missing sources say so', () => {
  const t = canvasStrings('en');
  const ctx = { t, lang: 'en', src: () => '', zoom: 1 };
  for (const type of core.ELEMENT_TYPES) {
    const el = core.createElement(type, { data: { title: '<b>T</b>', name: '<b>T</b>' } });
    const html = render.cardHtml(el, ctx);
    assert.equal(typeof html, 'string', type);
    assert.doesNotMatch(html, /<b>T<\/b>/, type + ' escapes titles');
  }
  const gone = core.createElement('zotero-item', { data: { ref: { libraryID: 1, key: 'ABCD2345' }, missing: true, cache: { title: 'Gone' } } });
  assert.match(render.cardHtml(gone, ctx), /class="rc-missing"/);
});

test('export SVG: one document with the card styles, nothing remote', () => {
  const doc = core.createDocument({ name: 'Board' });
  const a = note({ x: 0, y: 0 }), b = note({ x: 400, y: 200 });
  doc.elements.push(a, b);
  doc.edges.push(core.createEdge({ from: { id: a.id }, to: { id: b.id }, label: { text: 'x' } }));
  const svg = render.buildSvg(doc, { t: canvasStrings('en'), background: 'white', src: () => '' });
  const text = typeof svg === 'string' ? svg : svg.svg;
  assert.match(text, /^<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(text, /foreignObject/);
  assert.doesNotMatch(text, /<script|https?:\/\/(?!www\.w3\.org)/);
});

test('export: shapes and drawings keep their SVG namespace inside foreignObject', () => {
  // Without xmlns an <svg> inside the XHTML of a foreignObject is parsed as XHTML and the
  // shape vanishes from PNG, SVG and PDF exports (seen live in Zotero).
  const doc = core.createDocument();
  doc.elements.push(core.createElement('shape', { data: { shape: 'ellipse', html: 'S' } }), core.drawElement([{ x: 0, y: 0 }, { x: 40, y: 30 }, { x: 80, y: 10 }]));
  const text = render.buildSvg(doc, { t: canvasStrings('en'), src: () => '' });
  const out = typeof text === 'string' ? text : text.svg;
  const inner = [...out.matchAll(/<svg\b[^>]*>/g)].slice(1).map((m) => m[0]);
  assert.ok(inner.length >= 2);
  for (const tag of inner) assert.match(tag, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, tag);
});

test('card text: placeholders filled, scripts never shown as text, annotations named by their passage', () => {
  const t = canvasStrings('en');
  const yt = core.createElement('youtube', { data: { videoId: 'abcdefghijk', start: 30 } });
  const html = render.cardHtml(yt, { t, lang: 'en', src: () => '' });
  assert.doesNotMatch(html, /\{name\}/);
  assert.match(html, /from 0:30/);
  assert.equal(core.plainText('<p>a<script>window.x = 1</script><style>p{}</style> b</p>'), 'a b');
  const doc = core.createDocument();
  doc.elements.push(core.createElement('zotero-annotation', { data: { ref: { libraryID: 1, key: 'AAAA2222' }, cache: { title: 'Parent work', text: 'The passage itself.' } } }));
  assert.deepEqual(core.linkedSources(doc).map((s) => [s.title, s.document]), [['The passage itself.', 'Parent work']]);
});

test('window scripts: no native append() with an optional null part (it prints "null")', () => {
  for (const name of WINDOW_SCRIPTS) {
    for (const m of src[name].matchAll(/\b(?!h\()\w+\.append\(([^;]*?)\);/gs)) {
      const args = m[1].replace(/,\s*$/, ''); // a trailing comma hid "propRow) : null,"
      if (/^\s*h\(|^\s*\.\.\./.test(args) && !/:\s*null\s*\)?\s*$/.test(args)) continue;
      assert.doesNotMatch(args.replace(/h\([^()]*(?:\([^()]*\)[^()]*)*\)/g, 'H'), /\?[^:]+:\s*null\s*$/, name + ': ' + m[0].slice(0, 120));
    }
  }
});

test('icons: every icon the window asks for exists', () => {
  const names = new Set();
  for (const name of [...WINDOW_SCRIPTS, 'canvas-render.sys.mjs', 'canvas-store.sys.mjs']) {
    for (const m of src[name].matchAll(/\b(?:ic|icon|render\.icon|RC\.icon)\(\s*"([a-z0-9-]+)"/g)) names.add(m[1]);
    for (const m of src[name].matchAll(/\bicon:\s*"([a-z0-9-]+)"/g)) names.add(m[1]);
  }
  assert.ok(names.size > 40, 'the scan finds the icons');
  assert.deepEqual([...names].filter((n) => !(n in render.ICONS)), []);
});

// ── strings ─────────────────────────────────────────────────────────────────
test('strings: English and Spanish have the same keys and the same placeholders', () => {
  const { en, es } = STRINGS;
  assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort());
  for (const key of Object.keys(en)) {
    const vars = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join();
    assert.equal(vars(es[key]), vars(en[key]), key);
    assert.ok(String(es[key]).trim() && String(en[key]).trim(), key);
    assert.equal(String(es[key]).includes('|'), String(en[key]).includes('|'), key + ' plural forms in both');
  }
  const t = canvasStrings('es');
  assert.equal(t('st.nElements', { n: 1 }), t('st.nElements', { n: 1 }).replace('{n}', ''));
  assert.notEqual(t('st.nElements', { n: 1 }), t('st.nElements', { n: 2 }), 'one and many differ');
  assert.equal(canvasStrings('fr')('pick.title'), STRINGS.en['pick.title'], 'other languages fall back to English');
});

test('strings: every literal key the window, the picker and the service use exists', () => {
  const used = new Set();
  for (const name of [...WINDOW_SCRIPTS, 'canvas-store.sys.mjs', 'canvas-render.sys.mjs', 'canvas-sources.sys.mjs']) {
    for (const m of src[name].matchAll(/\b(?:t|tr\(\)|RC\.t)\(\s*"([a-zA-Z0-9_.-]+)"/g)) if (!m[1].endsWith('.')) used.add(m[1]);
  }
  assert.ok(used.size > 200, 'the scan finds the keys');
  assert.deepEqual([...used].filter((k) => !(k in STRINGS.en)), []);
  // Keys built from a value: every value the code can produce.
  const families = { 'type.': core.ELEMENT_TYPES, 'shape.': core.SHAPES, 'route.': core.ROUTES, 'dash.': core.DASHES, 'cap.': core.CAPS,
    'side.': core.SIDES, 'bg.': core.BACKGROUNDS, 'color.': core.COLOR_NAMES, 'rel.': core.RELATIONS.map((r) => r.id), 'tpl.': core.TEMPLATES };
  const built = Object.entries(families).flatMap(([prefix, values]) => values.map((v) => prefix + v));
  assert.deepEqual(built.filter((k) => !(k in STRINGS.en)), []);
});

test('strings: the interface follows the Nodus language, never Zotero\'s', () => {
  assert.match(src['canvas-store.sys.mjs'], /Zotero\.Prefs\.get\("nodus\.lang"\) === "es"/);
  assert.match(src['canvas-app.js'], /registerObserver\("nodus\.lang"/);
  assert.doesNotMatch(Object.values(src).join('\n'), /Zotero\.locale\b(?!Compare)|intl\.locale|getResolvedLocale/);
});

// ── wiring ──────────────────────────────────────────────────────────────────
test('window helpers: CSS custom properties reach the element (swatches, relation chips, quote colours)', () => {
  // Object.assign(node.style, { "--sw": … }) is silently ignored; custom properties need setProperty.
  for (const name of ['canvas-ui.js', 'canvas-picker.js']) assert.doesNotMatch(src[name], /Object\.assign\(\w+\.style/, name);
  assert.match(src['canvas-ui.js'], /p\.startsWith\("--"\)\) node\.style\.setProperty\(p/);
  assert.match(src['canvas-inspector.js'], /style: \{ "--sw": bg, "--ring": ring \}/);
});

test('window menus: a submenu closes when another item is hovered or the pointer leaves it', () => {
  const ui = src['canvas-ui.js'];
  assert.match(ui, /if \(n\._sub && !n\.disabled\) openSub\(m, n\); else closeSub\(m\);/);
  assert.match(ui, /addEventListener\("mouseleave"/);
  assert.match(ui, /menu\.remove = \(\) => \{ closeSub\(menu\); origRemove\(\); \};/);
});

test('window controls: icon segmented rows fall back to icons, Filters is a popover, the brand leads to the gallery', () => {
  const ui = src['canvas-ui.js'];
  assert.match(ui, /rc-seg--fit/);
  assert.match(ui, /classList\.toggle\("rc-seg--icons", tight\)/);
  assert.match(src['canvas-inspector.js'], /\{ value: "text", icon: "quote", label: t\("disp\.text"\) \}/);
  assert.match(ui, /RC\.popover = function/);
  assert.match(src['canvas-explorer.js'], /RC\.popover\(filterBox,/);
  assert.doesNotMatch(src['canvas-explorer.js'], /class: "rc-panel-scroll" \}, scopeBar, treeBox, searchBox, filterBox/);
  assert.match(src['canvas-app.js'], /id: "rc-back-gallery"/);
  assert.match(src['canvas-app.js'], /onclick: inCanvas \? \(\) => showGallery\(\) : null/);
});

test('window: its own top-level window, buttons in the library and the reader, no sidebar section', () => {
  assert.match(read('zotero-plugin/content/research-canvas.html'), /windowtype="nodus:research-canvas"/);
  assert.match(src['canvas-store.sys.mjs'], /research-canvas\.html/);
  assert.match(bootstrapJs, /importNodusModule\("canvas-store\.sys\.mjs"\)\.CanvasService/);
  assert.match(bootstrapJs, /await Nodus\.canvas\?\.shutdown\(\)/);
  assert.match(bootstrapJs, /function makeReaderCanvasButton/);
  assert.match(bootstrapJs, /CANVAS_BTN_CLASS/);
  const sidebarHtml = read('zotero-plugin/content/sidebar.html');
  assert.doesNotMatch(sidebarHtml, /data-tab="canvas"|research-canvas\.html/, 'no Research Canvas section in the sidebar');
  // Chrome windows have no native popup for <select>: the canvas uses its own menus.
  for (const name of WINDOW_SCRIPTS) assert.doesNotMatch(src[name], /createElement\("select"\)|h\("select"/, name);
  assert.doesNotMatch(read('zotero-plugin/content/research-canvas.html') + read('zotero-plugin/content/canvas-picker.html'), /<select/);
});

test('Add to Canvas: every Nodus surface and both Zotero menus reach the picker', () => {
  const sidebar = read('zotero-plugin/content/sidebar.js');
  assert.match(sidebar, /addToResearchCanvas\(\[\{ kind: "html"[^\n]*origin: "chat"/, 'Chat');
  assert.match(sidebar, /origin: "concepts"/, 'Concepts');
  assert.match(sidebar, /function posterToCanvas/, 'Visuals');
  assert.match(sidebar, /addToCanvas: \(payloads\) => addToResearchCanvas\(payloads\)/, 'Reading Notes');
  assert.match(read('zotero-plugin/content/reading-notes.sys.mjs'), /options\.addToCanvas\(ids\.map\(\(id\) => \(\{ kind: "item", id \}\)\)\)/);
  assert.match(read('zotero-plugin/content/annotation-center.sys.mjs'), /\.CanvasService\.addToCanvas\(payloads, \{ parent: win \}\)/, 'Annotation Manager');
  assert.match(src['canvas-store.sys.mjs'], /"main\/library\/item"/, 'the Zotero item menu');
  assert.match(src['canvas-store.sys.mjs'], /createAnnotationContextMenu/, 'the reader annotation menu');
  assert.match(src['canvas-store.sys.mjs'], /canvas-picker\.html/);
});

test('Zotero stays the source of truth: removing a card never touches Zotero', () => {
  const all = Object.values(src).join('\n');
  assert.doesNotMatch(all, /\.(eraseTx|erase|trash|trashTx)\(|Zotero\.Items\.(erase|trashTx)/, 'no Zotero deletion anywhere');
  assert.doesNotMatch(all, /\.saveTx\(\)|\.save\(\{/, 'no Zotero writes');
  // Linked cards keep the stable reference and a display cache, nothing more.
  assert.match(src['canvas-sources.sys.mjs'], /export function refOf\(item\) \{ return \{ libraryID: item\.libraryID, key: item\.key \}; \}/);
});

test('local only: no AI, no keys, network only for optional link previews', () => {
  const all = Object.values(src).join('\n');
  assert.doesNotMatch(all, /openai|anthropic|gemini|apiKey|api_key|Authorization/i);
  const fetches = [...all.matchAll(/Zotero\.HTTP\.request\(/g)].length;
  assert.ok(fetches > 0 && fetches <= 4, 'previews only');
  assert.match(src['canvas-app.js'], /fetchMeta/);
});

test('build: the XPI must carry every Research Canvas file', () => {
  const build = read('scripts/build-zotero-xpi.mjs');
  for (const name of ['research-canvas.html', 'research-canvas.css', 'canvas-picker.html', 'canvas-picker.js', 'canvas-style-loader.js',
    ...WINDOW_SCRIPTS.filter((n) => n !== 'canvas-picker.js'), ...MODULES, 'canvas-strings.sys.mjs']) {
    assert.ok(build.includes(`'${name}'`), name);
  }
});
