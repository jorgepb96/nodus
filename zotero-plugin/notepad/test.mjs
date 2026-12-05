// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only

// Notepad in Nodus for Zotero. Run through scripts/test-zotero-plugin.mjs (and alone with
// node --test zotero-plugin/notepad/test.mjs). The note conversion runs here for real on notes shaped like the
// ones Zotero writes (from annotations, from its editor, from old versions): every note must
// parse, write and parse again to the same document, and Zotero's citation, annotation and
// image attributes must come back byte for byte.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';
import { JSDOM } from 'jsdom';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const read = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');
// Inside node_modules so the bundles resolve React (kept external) like the sources do.
const cacheDir = path.join(repoRoot, 'node_modules', '.cache');
mkdirSync(cacheDir, { recursive: true });
const tmp = mkdtempSync(path.join(cacheDir, 'nodus-notepad-test-'));
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));

/** Bundle a TypeScript entry of the Notepad sources (and @shared) for Node. */
export async function load(entry) {
  const outfile = path.join(tmp, entry.replace(/[^a-z0-9]+/gi, '_') + '.mjs');
  buildSync({
    entryPoints: [path.join(repoRoot, entry)], outfile, bundle: true, format: 'esm', platform: 'node',
    alias: { '@shared': path.join(repoRoot, 'shared') }, logLevel: 'error', external: ['react', 'react-dom'],
  });
  return import(pathToFileURL(outfile).href);
}

const note = await load('zotero-plugin/notepad/src/noteHtml.ts');
const dom = new JSDOM('');
let n = 0;
const options = { parseHTML: (html) => new dom.window.DOMParser().parseFromString(html, 'text/html'), newId: () => `id${n++}` };
const enc = (value) => encodeURIComponent(JSON.stringify(value));

const ATTACHMENT_URI = 'http://zotero.org/users/local/abcd1234/items/ATTACH01';
const ITEM_URI = 'http://zotero.org/users/local/abcd1234/items/PARENT01';
const annotation = { attachmentURI: ATTACHMENT_URI, annotationKey: 'ANNOT001', color: '#ffd400', pageLabel: '4', position: { pageIndex: 3, rects: [[10, 20, 300, 34]] }, citationItem: { uris: [ITEM_URI], locator: '4' } };
const citation = { citationItems: [{ uris: [ITEM_URI], locator: '4' }], properties: {} };
const itemData = { id: 'x', type: 'article-journal', title: 'A field guide to coastal birds', author: [{ family: 'Example', given: 'Ada' }], issued: { 'date-parts': [[2019]] } };

// What Zotero.EditorInstance.createNoteFromAnnotations writes (Zotero 7–10).
const FROM_ANNOTATIONS = `<div data-citation-items="${enc([{ uris: [ITEM_URI], itemData }])}" data-schema-version="9"><h1>Annotations (12/5/2026, 10:12:00)</h1>
<p><span class="highlight" data-annotation="${enc(annotation)}">“Migration routes follow the <i>coastline</i> in spring.”</span> <span class="citation" data-citation="${enc(citation)}">(<span class="citation-item">Example, 2019, p. 4</span>)</span> Compare with the autumn counts.</p>
<p><img data-attachment-key="IMG00001" width="320" height="180" data-annotation="${enc({ ...annotation, annotationKey: 'ANNOT002' })}"/><br/><span class="citation" data-citation="${enc(citation)}">(<span class="citation-item">Example, 2019, p. 4</span>)</span> A figure.</p>
<p><span class="underline" data-annotation="${enc({ ...annotation, annotationKey: 'ANNOT003', color: '#2ea8e5' })}">“Allocation concealment.”</span></p>
</div>`;

// Everything Zotero's note schema 10 can hold, written the way its editor writes it.
const RICH = `<div data-schema-version="10"><h1>Notas de laboratorio</h1>
<h2 id="custom-anchor" style="text-align: center;">Centred section</h2>
<p>Plain <strong>bold</strong> <em>italic</em> <u>under</u> <span style="text-decoration: line-through">struck</span> <sub>2</sub> <sup>3</sup> <code>code()</code> <span style="color: #ff2020">red</span> <span style="background-color: #ffd40080">marked</span> <a href="https://example.org/a?b=1&amp;c=2">a link</a> double  space<br/>after a break.</p>
<p style="padding-left: 80px;" data-indent="2">Indented twice</p>
<p dir="rtl">مرحبا</p>
<ul>
<li>
<p>Bullet one</p>
<ul>
<li>
<p>Nested bullet</p>
</li>
</ul>
</li>
<li>
<p>☐ An open task</p>
</li>
<li>
<p>☑ A done task</p>
</li>
</ul>
<ol start="3">
<li>
<p>Third</p>
</li>
<li>
<p>Fourth</p>
</li>
</ol>
<blockquote>
<p>Quoted first paragraph</p>
<p>Quoted second paragraph</p>
</blockquote>
<blockquote>
<p>💡 A tip callout</p>
</blockquote>
<pre>const answer = 42;
console.log(answer);</pre>
<pre class="math">$$\\int_0^1 x^2\\,dx$$</pre>
<p>Inline <span class="math">$e^{i\\pi}+1=0$</span> math.</p>
<hr/>
<table>
<tbody>
<tr>
<th>
<p>Head A</p>
</th>
<th colspan="2" data-colwidth="120,80">
<p>Head B</p>
</th>
</tr>
<tr>
<td style="background-color: #ffd40080;">
<p>a</p>
</td>
<td>
<p>b</p>
</td>
<td>
<p>c</p>
</td>
</tr>
</tbody>
</table>
<p>See <a href="#nodus-xref-sec1">Section 1</a> and a note<sup><a href="#nodus-fn-n1">1</a></sup>.</p>
<h2 id="nodus-h-sec1">Section 1</h2>
<h2 id="nodus-notes">Notes</h2>
<ol>
<li>
<p><a href="#nodus-fnref-n1">↩</a> The footnote, citing <span class="citation" data-citation="${enc(citation)}">(<span class="citation-item">Example, 2019, p. 4</span>)</span>.</p>
</li>
</ol>
</div>`;

// Older or foreign HTML: no wrapper, loose text, elements outside the schema.
const LEGACY = `Loose text first
<div class="something"><p>Inside a div</p></div>
<table><tbody><tr><td><p>one</p><p>two paragraphs</p></td></tr></tbody></table>
<pre>formatted <b>code</b></pre>
<dl><dt>Term</dt><dd>Definition</dd></dl>
<p>Last.</p>`;

for (const [name, html] of Object.entries({ FROM_ANNOTATIONS, RICH, LEGACY })) {
  test(`round trip: ${name} parses, writes and parses to the same note`, () => {
    const result = note.checkRoundTrip(html, options);
    assert.ok(result.ok, result.difference);
    // Writing is stable: a second write of the written note is identical.
    const reparsed = note.noteHtmlToBlocks(result.html, options);
    const again = note.blocksToNoteHtml(reparsed.blocks, reparsed.meta, reparsed.notes);
    assert.equal(again, result.html);
  });
}

test('Zotero data comes back verbatim: annotations, citations, images, citation cache', () => {
  const parsed = note.noteHtmlToBlocks(FROM_ANNOTATIONS, options);
  const written = note.blocksToNoteHtml(parsed.blocks, parsed.meta, parsed.notes);
  const doc = options.parseHTML(written);
  const highlight = doc.querySelector('span.highlight');
  assert.equal(highlight.getAttribute('data-annotation'), enc(annotation));
  assert.equal(highlight.innerHTML, '“Migration routes follow the <i>coastline</i> in spring.”');
  assert.deepEqual(JSON.parse(decodeURIComponent(doc.querySelector('span.citation').getAttribute('data-citation'))), citation);
  assert.equal(doc.querySelector('span.citation').innerHTML, '(<span class="citation-item">Example, 2019, p. 4</span>)');
  const img = doc.querySelector('img');
  assert.equal(img.getAttribute('data-attachment-key'), 'IMG00001');
  assert.equal(img.getAttribute('width'), '320');
  assert.equal(JSON.parse(decodeURIComponent(img.getAttribute('data-annotation'))).annotationKey, 'ANNOT002');
  assert.equal(doc.querySelector('span.underline').getAttribute('data-annotation'), enc({ ...annotation, annotationKey: 'ANNOT003', color: '#2ea8e5' }));
  const wrapper = doc.querySelector('div[data-schema-version]');
  // An underline annotation needs schema 10, as Zotero itself decides.
  assert.equal(wrapper.getAttribute('data-schema-version'), '10');
  assert.deepEqual(JSON.parse(decodeURIComponent(wrapper.getAttribute('data-citation-items'))), [{ uris: [ITEM_URI], itemData }]);
});

test('BlockNote shapes: the rich note becomes the blocks Notepad edits', () => {
  const { blocks, meta, notes } = note.noteHtmlToBlocks(RICH, options);
  const types = blocks.map((block) => block.type);
  assert.deepEqual(types.slice(0, 5), ['heading', 'heading', 'paragraph', 'paragraph', 'paragraph']);
  assert.equal(blocks[1].props.textAlignment, 'center');
  assert.equal(meta.extras[blocks[1].id].htmlId, 'custom-anchor');
  const text = blocks[2].content;
  const styleOf = (word) => text.find((item) => item.text === word)?.styles;
  assert.deepEqual(styleOf('bold'), { bold: true });
  assert.deepEqual(styleOf('struck'), { strike: true });
  assert.deepEqual(styleOf('2'), { subscript: true });
  assert.deepEqual(styleOf('red'), { textColor: '#ff2020' });
  assert.deepEqual(styleOf('marked'), { backgroundColor: '#ffd40080' });
  assert.equal(text.find((item) => item.type === 'link').href, 'https://example.org/a?b=1&c=2');
  assert.ok(text.some((item) => item.type === 'text' && item.text.includes('\n')), 'a <br> is a line break');
  assert.equal(meta.extras[blocks[3].id].indent, 2);
  assert.equal(meta.extras[blocks[4].id].dir, 'rtl');
  const bullets = blocks.filter((block) => block.type === 'bulletListItem');
  assert.equal(bullets[0].children[0].type, 'bulletListItem');
  const tasks = blocks.filter((block) => block.type === 'checkListItem');
  assert.deepEqual(tasks.map((task) => [task.props.checked, task.content[0].text]), [[false, 'An open task'], [true, 'A done task']]);
  const numbered = blocks.filter((block) => block.type === 'numberedListItem');
  assert.equal(numbered[0].props.start, 3);
  const quote = blocks.find((block) => block.type === 'quote');
  assert.equal(quote.children.length, 1, 'the second paragraph of a blockquote is its child');
  assert.equal(blocks.find((block) => block.type === 'callout').props.variant, 'tip');
  assert.equal(blocks.find((block) => block.type === 'codeBlock').content[0].text, 'const answer = 42;\nconsole.log(answer);');
  assert.equal(blocks.find((block) => block.type === 'mathBlock').props.formula, '\\int_0^1 x^2\\,dx');
  const table = blocks.find((block) => block.type === 'table');
  assert.equal(table.content.headerRows, 1);
  assert.equal(table.content.rows[0].cells[1].props.colspan, 2);
  assert.deepEqual(table.content.columnWidths, [undefined, 120, 80]);
  assert.equal(table.content.rows[1].cells[0].props.backgroundColor, '#ffd40080');
  assert.ok(blocks.some((block) => block.type === 'divider'));
  const xref = blocks.flatMap((block) => Array.isArray(block.content) ? block.content : []).find((item) => item.type === 'nodusCrossReference');
  assert.equal(xref.props.targetId, 'sec1');
  assert.ok(blocks.some((block) => block.id === 'sec1' && block.type === 'heading'), 'a referenced heading keeps its ID');
  assert.deepEqual(Object.keys(notes), ['n1']);
  assert.ok(notes.n1.blocks[0].content.some((item) => item.type === 'nodusCitation'));
  assert.ok(!blocks.some((block) => block.type === 'heading' && block.content[0]?.text === 'Notes'), 'the notes section is not body text');
});

test('what BlockNote cannot edit is kept as raw HTML, never simplified', () => {
  const { blocks } = note.noteHtmlToBlocks(LEGACY, options);
  const raw = blocks.filter((block) => block.type === 'zoteroRaw').map((block) => block.props.html);
  assert.ok(raw.some((html) => html.includes('two paragraphs')), 'a table with two paragraphs in a cell');
  assert.ok(raw.some((html) => html.includes('<b>code</b>')), 'a formatted code block');
  assert.ok(raw.some((html) => html.startsWith('<dl>')), 'an element outside the schema');
  assert.equal(blocks[0].type, 'paragraph');
  assert.equal(blocks[0].content[0].text, 'Loose text first');
});

test('new content from Notepad is written in Zotero\'s format', () => {
  const blocks = [
    { id: 'h', type: 'heading', props: { level: 1 }, content: [{ type: 'text', text: 'Draft', styles: {} }], children: [] },
    { id: 'p', type: 'paragraph', props: { textColor: 'red' }, content: [{ type: 'text', text: 'Body', styles: { bold: true } }, { type: 'nodusFootnote', props: { noteId: 'abc' } }], children: [] },
    { id: 'c', type: 'checkListItem', props: { checked: true }, content: [{ type: 'text', text: 'Done', styles: {} }], children: [] },
    { id: 'q', type: 'callout', props: { variant: 'warning' }, content: [{ type: 'text', text: 'Careful', styles: {} }], children: [] },
  ];
  const html = note.blocksToNoteHtml(blocks, { schemaVersion: null, citationItems: [], extras: {} }, { abc: { placement: 'footnote', blocks: [{ id: 'f', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'Note text', styles: {} }], children: [] }] } }, { notesHeading: 'Notas' });
  assert.match(html, /^<div data-schema-version="9"><h1>Draft<\/h1>/);
  assert.match(html, /<p><span style="color: red"><strong>Body<\/strong><sup><a href="#nodus-fn-abc">1<\/a><\/sup><\/span><\/p>/);
  assert.match(html, /<li>\n<p>☑ Done<\/p>\n<\/li>/);
  assert.match(html, /<blockquote>\n<p>⚠️ Careful<\/p>\n<\/blockquote>/);
  assert.match(html, /<h2 id="nodus-notes">Notas<\/h2>\n<ol>\n<li>\n<p><a href="#nodus-fnref-abc">↩<\/a> Note text<\/p>/);
  const back = note.noteHtmlToBlocks(html, options);
  assert.equal(back.notes.abc.blocks[0].content[0].text, 'Note text');
  assert.equal(back.blocks.find((block) => block.type === 'callout').content[0].text, 'Careful');
});

test('a newer schema is never written: Zotero would open the note read-only', () => {
  const parsed = note.noteHtmlToBlocks('<div data-schema-version="99"><p>x</p></div>', options);
  assert.match(note.blocksToNoteHtml(parsed.blocks, parsed.meta), /data-schema-version="10"/);
});

test('Markdown mode keeps citations, annotations, images, math, callouts and raw HTML', async () => {
  const md = await load('zotero-plugin/notepad/src/markdown.ts');
  const blocks = [...note.noteHtmlToBlocks(FROM_ANNOTATIONS, options).blocks, ...note.noteHtmlToBlocks(RICH, options).blocks];
  const text = md.blocksToMarkdown(blocks);
  assert.match(text, /\$\$\n\\int_0\^1 x\^2\\,dx\n\$\$/);
  assert.match(text, /> \[!tip\] A tip callout/);
  const back = md.markdownToBlocks(text, blocks);
  const inlineTypes = (list) => list.flatMap((block) => Array.isArray(block.content) ? block.content.map((item) => item.type) : []);
  for (const type of ['nodusCitation', 'zoteroAnnotation', 'zoteroImage', 'nodusFormula']) assert.ok(inlineTypes(back).includes(type), type);
  assert.ok(back.some((block) => block.type === 'mathBlock' && block.props.formula === '\\int_0^1 x^2\\,dx'));
  assert.ok(back.some((block) => block.type === 'callout' && block.props.variant === 'tip'));
  // A citation keeps Zotero's exact payload through Markdown.
  const cite = (list) => list.flatMap((block) => Array.isArray(block.content) ? block.content : []).find((item) => item.type === 'nodusCitation');
  assert.equal(cite(back).props.payload, cite(blocks).props.payload);
  // Editing one paragraph keeps the other blocks (IDs included) untouched.
  const edited = md.markdownToBlocks(text.replace('Plain ', 'Edited plain '), blocks);
  assert.equal(edited.find((block) => block.type === 'table').id, blocks.find((block) => block.type === 'table').id);
  // A paragraph may open with an annotation: it stays inline, never a block of its own.
  const annotation = blocks.flatMap((block) => Array.isArray(block.content) ? block.content : []).find((item) => item.type === 'zoteroAnnotation');
  const opening = md.markdownToBlocks(md.blocksToMarkdown([{ id: 'p', type: 'paragraph', props: {}, content: [annotation, { type: 'text', text: ' and after', styles: {} }], children: [] }]), null);
  assert.equal(opening.length, 1);
  assert.equal(opening[0].type, 'paragraph');
  assert.deepEqual(opening[0].content.map((item) => item.type), ['zoteroAnnotation', 'text']);
  assert.deepEqual(opening[0].content[0], annotation);
  const raw = md.markdownToBlocks('<!-- zotero:raw -->\n<dl><dt>T</dt></dl>\n<!-- /zotero:raw -->', null);
  assert.equal(raw[0].type, 'zoteroRaw');
  assert.equal(raw[0].props.html, '<dl><dt>T</dt></dl>');
});

// ───────────────────────────── exports, imports, numbering
// A Zotero stand-in for what the exporters read outside a document: the language,
// and no item behind the URIs (the citation's stored itemData is used instead).
globalThis.DOMParser ??= dom.window.DOMParser;
globalThis.Zotero ??= { Prefs: { get: () => 'en' }, version: '8.0', URI: { getURIItemLibraryKey: () => null }, Items: { getByLibraryAndKey: () => null } };

const para = (id, content) => ({ id, type: 'paragraph', props: {}, content, children: [] });
const text = (value, styles = {}) => ({ type: 'text', text: value, styles });
const citePayload = JSON.stringify({ citationItems: [{ uris: [ITEM_URI], locator: '4' }], properties: {} });
const citeInline = { type: 'nodusCitation', props: { payload: citePayload } };
const storeItems = [{ uris: [ITEM_URI], itemData }];

/** A prepared export without citeproc: every citation reads "(Example, 2019, p. 4)". */
function prepared(blocks, notes = {}, academic = {}) {
  return {
    ctx: { blocks, notes, citationItems: storeItems, title: 'Field notes', academic, kind: 'doc', libraryID: 1 },
    styleId: 'http://www.zotero.org/styles/apa', locale: 'en-US', citationsAsNotes: false, formatted: null, targets: new Map(),
    cite: () => '(Example, 2019, p. 4)', noteIndexOf: () => 0, bibliographyTitle: 'References',
  };
}

test('citation numbering: footnotes and citations made notes share one counter, as Zotero numbers them in Word', async () => {
  const docs = await load('zotero-plugin/notepad/src/documents.ts');
  const blocks = [
    para('a', [text('One '), citeInline]),
    para('b', [text('Two'), { type: 'nodusFootnote', props: { noteId: 'n1' } }]),
    para('c', [text('Three '), citeInline]),
  ];
  const notes = { n1: { placement: 'footnote', blocks: [para('f', [text('In a note '), citeInline])] } };
  assert.deepEqual(docs.citationOccurrences(blocks, notes, false).map((o) => o.noteIndex), [0, 1, 0], 'in-text: only a citation inside a footnote has a note number');
  assert.deepEqual(docs.citationOccurrences(blocks, notes, true).map((o) => o.noteIndex), [1, 2, 3], 'note style: body citations and the footnote are numbered in reading order');
});

test('Markdown export: footnotes as [^n], citations as text, nothing of the editor left', async () => {
  const exp = await load('zotero-plugin/notepad/src/exporters.ts');
  const md = exp.renderMarkdown(prepared([
    { id: 'h', type: 'heading', props: { level: 2 }, content: [text('Method')], children: [] },
    para('p', [text('Counted at dawn', { bold: true }), text(' '), citeInline, { type: 'nodusFootnote', props: { noteId: 'n1' } }]),
  ], { n1: { placement: 'footnote', blocks: [para('f', [text('Weather permitting.')])] } }));
  assert.match(md, /^# Field notes\n/);
  assert.match(md, /## Method/);
  assert.match(md, /\*\*Counted at dawn\*\* \(Example, 2019, p\. 4\)\[\^1\]/);
  assert.match(md, /\[\^1\]: Weather permitting\./);
  assert.doesNotMatch(md, /nodus|@@/);
});

test('Word export: citations are live Zotero fields whose text matches what Word shows; the document carries its style', async () => {
  const docx = await load('zotero-plugin/notepad/src/docx.ts');
  const json = JSON.parse(docx.zoteroCitationJson(citePayload, '(Example, 2019, p. 4)', 0, storeItems));
  assert.equal(json.properties.plainCitation, '(Example, 2019, p. 4)', 'Zotero flags a citation as edited when this differs from the field text');
  assert.equal(json.properties.noteIndex, 0);
  assert.deepEqual(json.citationItems[0].uris, [ITEM_URI]);
  assert.equal(json.citationItems[0].locator, '4');
  assert.equal(json.citationItems[0].itemData.title, itemData.title);
  assert.equal(docx.zoteroCitationJson(JSON.stringify({ citationItems: [{ uris: ['http://zotero.org/users/1/items/MISSING1'] }] }), 'x', 0, []), null, 'no data, no field: a reference is never invented');
  const prefs = docx.zoteroPrefs('http://www.zotero.org/styles/chicago-note-bibliography', 'en-US', true, true);
  assert.ok(prefs.every((p, i) => p.name === `ZOTERO_PREF_${i + 1}` && p.value.length <= 255));
  const data = prefs.map((p) => p.value).join('');
  assert.match(data, /<style id="http:\/\/www\.zotero\.org\/styles\/chicago-note-bibliography" locale="en-US" hasBibliography="1"/);
  assert.match(data, /<pref name="fieldType" value="Field"\/><pref name="noteType" value="1"\/>/);

  const bytes = await docx.renderDocx(prepared([para('p', [text('Seen twice '), citeInline])]));
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, /ADDIN ZOTERO_ITEM CSL_CITATION \{/);
  assert.match(xml, /<w:fldChar w:fldCharType="begin"\/>/);
  assert.match(xml, /\(Example, 2019, p\. 4\)/);
  const custom = await zip.file('docProps/custom.xml')?.async('string');
  assert.ok(custom && /ZOTERO_PREF_1/.test(custom), 'the document preferences are custom properties');
});

test('LaTeX export: escaped text, headings and biblatex citations', async () => {
  const exp = await load('zotero-plugin/notepad/src/exporters.ts');
  assert.equal(exp.latexEscape('50% of #1 & $2_x {a} ~ ^'), '50\\% of \\#1 \\& \\$2\\_x \\{a\\} \\textasciitilde{} \\textasciicircum{}');
  const { tex } = await exp.renderLatex(prepared([{ id: 'h', type: 'heading', props: { level: 1 }, content: [text('Results')], children: [] }, para('p', [text('A 10% rise')])]), 'field-notes');
  assert.match(tex, /\\documentclass/);
  assert.match(tex, /\\section\{Results\}/);
  assert.match(tex, /A 10\\% rise/);
});

test('imports: Markdown, HTML, plain text and Notepad JSON become blocks; anything else is refused', async () => {
  const imp = await load('zotero-plugin/notepad/src/importers.ts');
  const md = imp.parseImport('trip.md', '---\ntitle: x\n---\n# Spring count\n\nTwelve **terns** seen.\n\n- one\n- two\n');
  assert.equal(md.title, 'Spring count');
  assert.deepEqual(md.blocks.map((b) => b.type), ['heading', 'paragraph', 'bulletListItem', 'bulletListItem']);
  const html = imp.parseImport('page.html', '<html><head><title>Logbook</title><script>alert(1)</script></head><body><h2>Day 1</h2><p onclick="x()">Calm sea</p></body></html>');
  assert.equal(html.title, 'Logbook');
  assert.ok(!JSON.stringify(html.blocks).includes('alert') && !JSON.stringify(html.blocks).includes('onclick'), 'scripts and handlers are dropped');
  const txt = imp.parseImport('plain.txt', 'First paragraph\n\nSecond paragraph');
  assert.equal(txt.blocks.length, 2);
  const json = imp.parseImport('backup.json', JSON.stringify({ format: 'nodus-notepad-export', title: 'Saved', blocks: [para('x', [text('kept')])], notes: {}, citationItems: storeItems }));
  assert.equal(json.title, 'Saved');
  assert.equal(json.citationItems.length, 1);
  assert.throws(() => imp.parseImport('other.json', '{"blocks":[]}'));
  assert.throws(() => imp.parseImport('slides.pptx', 'x'));
});

test('the Notepad sources typecheck (they are outside the app build)', () => {
  const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');
  try {
    execFileSync(process.execPath, [tsc, '--noEmit', '-p', path.join(here, 'tsconfig.json')], { cwd: repoRoot, encoding: 'utf8', stdio: 'pipe' });
  } catch (error) {
    assert.fail(`tsc failed:\n${error.stdout ?? ''}${error.stderr ?? ''}`);
  }
});
