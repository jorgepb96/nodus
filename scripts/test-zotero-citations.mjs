// Smart Citations (Nodus for Zotero): detection, reference parsing, local matching and
// the wiring into the reader, Settings and Backup.
//
// The four documents in scripts/fixtures/zotero-citations/ are synthetic (invented
// authors and works) and were printed to PDF, then read with Zotero 10's own pdf.js
// (getPageData + getProcessedData): the same characters and native citation overlays the
// reader hands Smart Citations. They cover author-year (APA), numeric (IEEE), Spanish
// footnotes with ibid. / op. cit. / short forms, and Chicago endnotes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const content = (f) => path.join(root, 'zotero-plugin/content', f);
const read = (f) => readFileSync(path.join(root, f), 'utf8');
const T = await import(pathToFileURL(content('citations-text.sys.mjs')).href);
const D = await import(pathToFileURL(content('citations-doc.sys.mjs')).href);
const M = await import(pathToFileURL(content('citations-match.sys.mjs')).href);
const { STRINGS, citationText } = await import(pathToFileURL(content('citations-strings.sys.mjs')).href);

const fixture = (name) => JSON.parse(gunzipSync(readFileSync(path.join(root, 'scripts/fixtures/zotero-citations', name + '.json.gz'))));
const analyse = (name, opts) => D.analyzeDocument(fixture(name).pages, opts);
const refById = (r, id) => r.refs.find((x) => x.id === id);
const targets = (r, m) => m.refs.map((id) => refById(r, id));

// A small fictional library: two editions, homonyms, a duplicate, identifiers.
const P = (lastName, firstName = '') => ({ lastName, firstName, creatorType: 'author' });
const LIBRARY = [
  { title: 'Keepers of the light: A social history', creators: [P('Halvorsen', 'Thomas')], date: '2004', itemType: 'book', publisher: 'Fjordline Books' },
  { title: 'Keepers of the light: A social history', creators: [P('Halvorsen', 'Thomas')], date: '2012', itemType: 'book', edition: '2', publisher: 'Fjordline Books' },
  { title: 'Optics and the regional state', creators: [P('Halvorsen', 'Thomas')], date: '2009', itemType: 'journalArticle', publicationTitle: 'Coastal History Review', volume: '22' },
  { title: 'Halvorsen family letters', creators: [P('Halvorsen', 'Ingrid')], date: '2004', itemType: 'manuscript' },
  { title: 'The rotating lens and the coastal economy', creators: [P('Duvall', 'M.')], date: '2007', DOI: '10.5555/JME.2007.0142', itemType: 'journalArticle' },
  { title: 'Maintenance and cost in nineteenth-century light stations', creators: [P('Duvall', 'M.')], date: '2007', itemType: 'journalArticle', publicationTitle: 'Journal of Maritime Engineering' },
  { title: 'A survey of coastal lighting', creators: [P('Moreno', 'S.')], date: '2012', itemType: 'book' },
  { title: 'A survey of coastal lighting', creators: [P('Moreno', 'S.')], date: '2012', itemType: 'book' },
  { title: 'Keepers and their networks', creators: [P('Okonkwo-Reyes', 'C.'), P('Lindqvist', 'A.')], date: '2011', itemType: 'journalArticle' },
  { title: 'Signals at sea', creators: [P('Lindqvist', 'A.'), P('Okonkwo-Reyes', 'C.')], date: '2011', itemType: 'journalArticle' },
  { title: 'The information coast', creators: [P('Marchetti', 'L.')], date: '1998', itemType: 'book' },
  { title: 'Lamps of the state', creators: [P('Abernathy', 'R.')], date: '2015', itemType: 'book' },
  { title: 'Lamps of the state: Lighthouses and government', creators: [P('Abernathy', 'J.')], date: '2016', itemType: 'book' },
  { title: 'Benchmarking Wireless Sensor Networks', creators: [P('Novak', 'A.')], date: '2016', ISBN: '3-16-148410-X', itemType: 'book' },
  { title: 'Comercio y señales en la costa norte', creators: [P('Lorente Vidal', 'Marta')], date: '1994', itemType: 'book' },
  { title: 'Memorias de obras marítimas', creators: [P('Salazar', 'Íñigo')], date: '1888', itemType: 'book' },
  { title: 'Optics in the Pacific ports', creators: [P('Yoshida-Brandt', 'K.')], date: '2001', itemType: 'book' },
  { title: 'Archival evidence on lighthouse administration', creators: [P('Petrakis', 'E.'), P('Duvall', 'M.'), P('Halvorsen', 'T.')], date: '2019', itemType: 'journalArticle', DOI: '10.5555/aos.2019.003' },
];
function library() {
  const index = new M.LibraryIndex();
  LIBRARY.forEach((f, i) => index.put(M.makeRecord({ id: i + 1, libraryID: 1, key: 'K' + (i + 1), ...f })));
  return index;
}

test('text: folding, identifiers and years', () => {
  assert.equal(T.fold('Ǆurić — ﬁnal Ångström'), T.fold('Dzuric - final Angstrom'));
  assert.equal(T.normDOI('https://doi.org/10.5555/JME.2007.0142.'), '10.5555/jme.2007.0142');
  assert.equal(T.normDOI('doi: 10.1000/xyz(12)3'), '10.1000/xyz(12)3');
  assert.equal(T.normISBN('3-16-148410-X'), '9783161484100');
  assert.equal(T.normISBN('978-3-16-148410-0'), '9783161484100');
  assert.equal(T.normISBN('978-3-16-148410-1'), '', 'a bad check digit is not an ISBN');
  assert.equal(T.yearOf('(2004b)'), 2004);
  assert.equal(T.yearOf('page 3012'), null);
  assert.equal(T.surnameKey('van der Berg'), T.surnameKey('Berg'));
  assert.equal(T.surnameKey('Echevarría'), 'echevarria');
});

test('text: in-text citations across styles', () => {
  const one = (s) => T.findCitations(s);
  let c = one('As Halvorsen (2004, p. 17) argues, light was policy.');
  assert.equal(c.length, 1);
  assert.deepEqual([c[0].kind, c[0].names, c[0].year, c[0].pages], ['narrative', ['halvorsen'], '2004', '17']);
  c = one('Several studies (Okonkwo-Reyes & Lindqvist, 2011; Marchetti, 1998, pp. 3–9; van der Berg et al., 2020) agree.');
  assert.deepEqual(c.map((x) => [x.names[0], x.year, x.etAl || false]), [['okonkwo', '2011', false], ['marchetti', '1998', false], ['berg', '2020', true]]);
  assert.equal(c[1].pages, '3–9');
  c = one('Moreno (2012a, 2012b) and later work.');
  assert.deepEqual(c.map((x) => x.year), ['2012a', '2012b']);
  assert.equal(T.yearOf(c[1].year), 2012);
  c = one('Routing [2]–[4] and corrosion [8, 9] as well as [3, 5-7].');
  assert.deepEqual(c.map((x) => x.numbers), [[2, 3, 4], [8], [9], [3], [5, 6, 7]]);
  assert.equal(one('A figure (see Table 2) and the year 2004 alone.').length, 0, 'no author, no citation');
});

test('text: notes — ibid., op. cit., short forms, pages', () => {
  assert.equal(T.classifyNote('Ibid., p. 42.').kind, 'ibid');
  assert.equal(T.classifyNote('Ibídem, 42.').kind, 'ibid');
  assert.equal(T.classifyNote('Ídem, pág. 7.').kind, 'ibid');
  const oc = T.classifyNote('Lorente Vidal, op. cit., p. 51.');
  assert.equal(oc.kind, 'opcit');
  assert.ok(oc.names.includes('lorente'));
  assert.equal(oc.pages, '51');
  assert.equal(T.classifyNote('Marta Lorente Vidal, Comercio y señales en la costa norte, Madrid, 1994, p. 12.').kind, 'plain');
  assert.equal(T.citedPages('Thomas Halvorsen, Keepers of the Light (Oslo: Fjordline, 2004), 92.'), '92');
  const sf = T.shortForm('Halvorsen, Keepers of the Light, 95–97.');
  assert.deepEqual([sf.names, sf.pages], [['halvorsen'], '95–97']);
  const segs = T.noteSegments('Salazar, Memorias, p. 30; y Echevarría, «Diputaciones», p. 4.');
  assert.equal(segs.length, 2);
});

test('text: reference entries in several styles', () => {
  const apa = T.parseReference('Duvall, M. (2007). The rotating lens and the coastal economy. Journal of Maritime Engineering, 14(4), 201–219. https://doi.org/10.5555/jme.2007.0142');
  assert.deepEqual([apa.authors, apa.year, apa.title, apa.doi], [['duvall'], 2007, 'The rotating lens and the coastal economy', '10.5555/jme.2007.0142']);
  const chicago = T.parseReference('Halvorsen, Thomas. Keepers of the Light: A Social History. Oslo: Fjordline Books, 2004.');
  assert.equal(chicago.authors[0], 'halvorsen');
  assert.equal(chicago.year, 2004);
  assert.match(chicago.title, /^Keepers of the Light/);
  const ieee = T.parseReference('[6] A. Novak, Benchmarking Wireless Sensor Networks. Berlin: Springer, 2016, ISBN 3-16-148410-X.');
  assert.deepEqual(ieee.isbns, ['9783161484100']);
  const caps = T.parseReference('SALAZAR, Íñigo: Memorias de obras marítimas, Madrid, Imprenta del Puerto, 1888.');
  assert.equal(caps.authors[0], 'salazar');
  assert.equal(caps.year, 1888);
  assert.equal(T.referenceStrength(apa), 'identifier');
  assert.equal(T.referenceStrength(chicago), 'full');
});

test('document: author-year (APA) — every in-text citation reaches its entry', () => {
  const r = analyse('a-apa');
  assert.ok(r.analyzable);
  assert.equal(r.stats.bibEntries, 12);
  const cites = r.marks.filter((m) => !m.self && m.kind === 'cite');
  assert.equal(cites.length, 12);
  for (const m of cites) {
    assert.equal(m.refs.length, 1, 'one entry per citation');
    assert.ok(!m.ambiguous && !m.unresolved);
  }
  const first = targets(r, cites[0])[0];
  assert.deepEqual([first.parsed.authors[0], first.parsed.year, cites[0].pages], ['halvorsen', 2004, '17']);
  // Two works by the same author in the same year stay apart.
  const duvall = cites.filter((m) => targets(r, m)[0].parsed.authors[0] === 'duvall').map((m) => targets(r, m)[0].parsed.title);
  assert.equal(new Set(duvall).size, 2);
  assert.ok(r.refs.some((x) => x.origin === 'doi' && x.parsed.doi === '10.5555/harbour.2020.114'), 'a DOI in the text');
});

test('document: numeric (IEEE) — numbers, lists and ranges', () => {
  const r = analyse('b-ieee');
  const nums = r.marks.filter((m) => !m.self);
  assert.equal(nums.length, 11);
  assert.ok(nums.every((m) => m.kind === 'numeric'));
  const indices = (m) => targets(r, m).map((x) => x.index);
  assert.deepEqual(indices(nums[0]), [1]);
  assert.deepEqual(indices(nums[1]), [2, 3, 4], 'a range');
  assert.deepEqual(indices(nums[6]), [8, 9], 'a list');
});

test('document: footnotes in Spanish — calls, ibid., op. cit., short forms', () => {
  const r = analyse('c-notas');
  const by = (kind) => r.marks.filter((m) => !m.self && m.kind === kind);
  assert.equal(by('call').length, 6);
  const ibid = by('ibid')[0];
  assert.equal(targets(r, ibid)[0].parsed.authors[0], 'salazar');
  assert.equal(ibid.pages, '42');
  const opcit = by('opcit')[0];
  assert.equal(targets(r, opcit)[0].parsed.authors[0], 'lorente');
  assert.equal(opcit.pages, '51');
  assert.equal(targets(r, by('short')[0])[0].parsed.authors[0], 'salazar');
  // A note that cites two works links both.
  assert.ok(by('call').some((m) => m.refs.length === 2));
});

test('document: endnotes (Chicago notes) — calls reach the note, ibid. the previous work', () => {
  const r = analyse('d-endnotes');
  const calls = r.marks.filter((m) => !m.self && m.kind === 'call');
  assert.equal(calls.length, 5);
  const ibid = r.marks.find((m) => m.kind === 'ibid');
  assert.match(targets(r, ibid)[0].parsed.title, /^Keepers of the Light/);
  assert.equal(ibid.pages, '95–97');
});

test('document: the reader\'s basic page data (font names, no style flags) gives the same analysis', () => {
  // Pages the reader has not processed carry only the font name: italic and bold come from it.
  assert.deepEqual(T.charStyle({ fontName: 'ABCDEF+Georgia-Italic' }), { italic: true, bold: false });
  assert.deepEqual(T.charStyle({ fontName: 'TimesNewRomanPS-BoldItalicMT' }), { italic: true, bold: true });
  assert.deepEqual(T.charStyle({ fontName: 'MinionPro-It' }), { italic: true, bold: false });
  assert.deepEqual(T.charStyle({ fontName: 'CMTI10' }), { italic: true, bold: false });
  assert.deepEqual(T.charStyle({ fontName: 'CMBX12' }), { italic: false, bold: true });
  assert.deepEqual(T.charStyle({ fontName: 'Helvetica-Oblique' }), { italic: true, bold: false });
  for (const name of ['Georgia', 'Italiana-Regular', 'Bitstream', 'Arial-Regular', 'Times-Roman']) assert.deepEqual(T.charStyle({ fontName: name }), { italic: false, bold: false }, name);
  assert.deepEqual(T.charStyle({ fontName: 'Georgia-Italic', italic: false }), { italic: false, bold: false });
  const summary = (r) => r.refs.map((x) => [x.id, x.parsed?.title || '', (x.parsed?.authors || []).join(',')]);
  for (const name of ['a-apa', 'b-ieee', 'c-notas', 'd-endnotes']) {
    const basic = fixture(name).pages.map((p) => ({ ...p, chars: p.chars.map((c) => { const basic = { ...c }; delete basic.italic; delete basic.bold; return basic; }) }));
    assert.deepEqual(summary(D.analyzeDocument(basic)), summary(analyse(name)), name);
  }
});

test('document: detection switches and documents without text', () => {
  const off = analyse('c-notas', { detect: { notes: false, endnotes: false } });
  assert.equal(off.marks.filter((m) => !m.self && ['call', 'ibid', 'opcit'].includes(m.kind)).length, 0);
  const noBody = analyse('a-apa', { detect: { body: false } });
  assert.equal(noBody.marks.filter((m) => m.kind === 'cite').length, 0);
  const scanned = D.analyzeDocument([{ pageIndex: 0, viewBox: [0, 0, 600, 800], chars: [] }, { pageIndex: 1, viewBox: [0, 0, 600, 800], chars: [] }]);
  assert.equal(scanned.analyzable, false);
  // Without Zotero's own overlays the engine still links the numeric document.
  const pages = fixture('b-ieee').pages.map((p) => ({ ...p, overlays: [] }));
  const bare = D.analyzeDocument(pages);
  assert.equal(bare.marks.filter((m) => !m.self && m.kind === 'numeric').length, 11);
});

test('matching: precision over the fixtures (editions, homonyms, duplicates, identifiers)', () => {
  const index = library();
  const expected = {
    // reference title start → library id, or null when the work is not in the library
    // R. Abernathy 2015 is in the library without the subtitle; J. Abernathy 2016, a homonym, with it.
    'Lamps of the state: Lighthouses': 12,
    'The rotating lens': 5, 'Maintenance and cost': 6, 'Keepers of the light': 1, 'Keepers of the Light': 1,
    'Optics and the regional': 3, 'Lights along the shore': null, 'Signals at sea': 10, 'The information coast': 11,
    'A survey of coastal': 7, 'Keepers and their networks': 9, 'Archival evidence': 18, 'Optics in the Pacific': 17,
    'Benchmarking Wireless': 14, 'Comercio y señales': 15, 'Memorias de obras': 16,
  };
  let accepted = 0, correct = 0;
  for (const name of ['a-apa', 'b-ieee', 'c-notas', 'd-endnotes']) {
    for (const ref of analyse(name).refs) {
      const m = M.matchReference(index, ref.parsed);
      if (m.level !== M.LEVEL.CONFIRMED) continue;
      accepted++;
      const key = Object.keys(expected).find((k) => ref.parsed.title.startsWith(k));
      assert.ok(key, 'confirmed a reference the test does not expect: ' + ref.parsed.title);
      if (expected[key] === m.record.id) correct++;
      else assert.fail(`${ref.parsed.title} → #${m.record.id}, expected ${expected[key]}`);
    }
  }
  assert.ok(accepted >= 17, 'accepted links: ' + accepted);
  assert.equal(correct / accepted, 1, 'precision of accepted links');
});

test('matching: the right edition, duplicates as one, never a bare surname and year', () => {
  const index = library();
  const second = M.matchReference(index, T.parseReference('Halvorsen, T. (2012). Keepers of the light: A social history (2nd ed.). Fjordline Books.'));
  assert.equal(second.level, M.LEVEL.CONFIRMED);
  assert.equal(second.record.id, 2, 'the 2012 edition');
  const dup = M.matchReference(index, T.parseReference('Moreno, S. (2012). A survey of coastal lighting. Harbour Press.'));
  assert.equal(dup.level, M.LEVEL.CONFIRMED);
  assert.deepEqual(dup.duplicates.map((r) => r.id), [8]);
  const byIsbn = M.matchReference(index, T.parseReference('Novak, A. Sensor networks benchmark. ISBN 978-3-16-148410-0.'));
  assert.equal(byIsbn.level, M.LEVEL.CONFIRMED);
  assert.equal(byIsbn.record.id, 14);
  // Halvorsen 2004 is a book by Thomas and letters by Ingrid: candidates, never a link.
  const ay = M.matchAuthorYear(index, { names: ['halvorsen'], year: '2004' });
  assert.notEqual(ay.level, M.LEVEL.CONFIRMED);
  assert.ok(ay.candidates.length >= 2);
  const lone = M.matchAuthorYear(index, { names: ['marchetti'], year: '1998' });
  assert.equal(lone.level, M.LEVEL.CANDIDATE, 'even a unique surname and year is only a candidate');
  // Same author and year, another title: not a candidate for it.
  const other = new M.LibraryIndex();
  other.put(M.makeRecord({ id: 1, libraryID: 1, key: 'A', ...LIBRARY[4] }));
  assert.equal(M.matchReference(other, T.parseReference('Duvall, M. (2007). Maintenance and cost in nineteenth-century light stations. Journal of Maritime Engineering, 9, 1–20.')).level, M.LEVEL.NONE);
  const absent = M.matchReference(index, T.parseReference('Hartley, P. (1987). Lights along the shore. Seaside.'));
  assert.equal(absent.level, M.LEVEL.NONE);
  // The free search box of a gray reference.
  assert.equal(M.searchIndex(index, 'signals sea lindqvist')[0].id, 10);
});

// Synthetic pages built line by line, the way the reader hands them over: one char per
// glyph with its rect, size and font name, spaces as `spaceAfter`, line and paragraph ends
// as flags. `runs` lets a line mix fonts ([text, font, size] triples).
function synthPage(pageIndex, lines, { width = 600, height = 800 } = {}) {
  const chars = [];
  for (const line of lines) {
    const runs = line.runs || [[line.text, line.font || 'ABCDEF+Lumen-Regular', line.size || 10]];
    let x = line.x ?? 60;
    const last = [];
    for (const [text, font, size] of runs) {
      for (const c of text) {
        if (c === ' ') { if (chars.length) chars[chars.length - 1].spaceAfter = true; x += size * 0.3; continue; }
        const w = size * 0.5;
        chars.push({ c, rect: [x, line.y, x + w, line.y + size], fontSize: size, fontName: font, spaceAfter: false, lineBreakAfter: false, paragraphBreakAfter: false });
        last.push(chars.length - 1);
        x += w;
      }
    }
    const end = chars[last[last.length - 1]];
    end.spaceAfter = false;
    end.lineBreakAfter = true;
    if (line.para) end.paragraphBreakAfter = true;
  }
  return { pageIndex, viewBox: [0, 0, width, height], chars };
}
const bodyText = (n, y) => Array.from({ length: n }, (_, i) => ({ text: 'The keepers wrote down each lamp change and each storm in their logbooks, line ' + (i + 1) + '.', y: y - i * 14 }));

test('text: small capitals take their case from the glyph size', () => {
  const sc = 'ABCDEF+Lumen-SC700';
  const page = synthPage(0, [{ runs: [['Marta ', 'ABCDEF+Lumen-Regular', 8.5], ['h', sc, 8.5], ['AlvorsEn', sc, 5.9], [' y Thomas ', 'ABCDEF+Lumen-Regular', 8.5], ['d', sc, 8.5], ['UvAll', sc, 5.9], [': Keepers of the light.', 'ABCDEF+Lumen-Regular', 8.5]], y: 100 }]);
  const [line] = T.pageLines(page);
  assert.equal(line.text, 'Marta Halvorsen y Thomas Duvall: Keepers of the light.');
  // A small-caps font whose letters all share one size is left as it comes.
  const flat = synthPage(0, [{ runs: [['Marta ', 'ABCDEF+Lumen-Regular', 9], ['Halvorsen', sc, 9]], y: 100 }]);
  assert.equal(T.pageLines(flat)[0].text, 'Marta Halvorsen');
  const ref = T.parseReference(line.text);
  assert.deepEqual(ref.authors.filter((a) => a === 'halvorsen' || a === 'duvall'), ['halvorsen', 'duvall']);
});

test('text: headings, years and names that used to mislead the parser', () => {
  const lay = (text, size, body = 11) => T.sectionHeading({ text, fontSize: size, bold: true }, body);
  assert.equal(lay('References', 11), 'bib');
  assert.equal(lay('REFERENCES', 9), 'bib', 'capitals may be set small');
  assert.equal(lay('sources', 9), null, 'a lowercase label in a figure is not a heading');
  assert.equal(lay('Sources', 9), null, 'nor a label set smaller than the text');
  // The year after a quoted title wins over a span of years inside it; a year may end the text.
  assert.equal(T.parseReference('Marta Lorente Vidal: «Faros y señales (1880-1910)», Coastal History Review, 38 (2016), pp. 4-9.').year, 2016);
  assert.equal(T.parseReference('Thomas Halvorsen: «Lamps of the north», en Ingrid Halvorsen (ed.): Keepers, Oslo, Fjordline, 2018.').year, 2018);
  // Two given names, co-authors after a full stop, the editors' role, and "—" for the same author.
  const two = T.parseReference('LORENTE VIDAL, Marta Elena. Señales de la costa norte. Madrid: Ediciones del Faro, 1994.');
  assert.deepEqual([two.authors.slice(0, 2), two.title], [['lorente', 'vidal'], 'Señales de la costa norte']);
  const eds = T.parseReference('HALVORSEN, Thomas. & DUVALL, Marta. (eds.). Keepers of the light. Oslo: Fjordline, 2012.');
  assert.ok(eds.authors.includes('duvall'));
  assert.equal(eds.title, 'Keepers of the light');
  const coauthor = T.parseReference('GUERRA SALAZAR, Íñigo, y LEÓN DUVALL, Marta. Faros del sur. Cádiz: Puerto, 2013.');
  assert.ok(coauthor.authors.includes('leon') && coauthor.authors.includes('guerra'));
  assert.equal(coauthor.title, 'Faros del sur');
  const dash = T.parseReference('—Faros del norte. Oslo: Fjordline, 2014.');
  assert.deepEqual([dash.authors, dash.title], [[], 'Faros del norte']);
});

test('document: a hanging-indent bibliography with DOIs, running heads and back matter', () => {
  const I = 'ABCDEF+Lumen-Italic';
  const head = (pageIndex) => ({ text: pageIndex % 2 ? 'Coastal History Review, 7(1) ' + (70 + pageIndex) : (70 + pageIndex) + ' Halvorsen & Duvall – Keepers of the light', y: 760, size: 12 });
  const entry = (y, first, ...rest) => [{ text: first, x: 40, y }, ...rest.map((t, i) => ({ text: t, x: 68, y: y - 14 * (i + 1) }))];
  const pages = [
    synthPage(0, [head(0), ...bodyText(30, 730), { text: 'Halvorsen (2004) and Duvall (2007) describe the lamps.', y: 300 }]),
    synthPage(1, [head(1), ...bodyText(30, 730), { text: 'Moreno (2012) agrees with Lorente Vidal (1994).', y: 300 }]),
    synthPage(2, [head(2), ...bodyText(30, 730)]),
    synthPage(3, [head(3), ...bodyText(30, 730)]),
    synthPage(4, [head(4), ...bodyText(12, 730),
      { text: 'References', x: 200, y: 540, size: 11, font: 'ABCDEF+Lumen-Bold', para: true },
      ...entry(520, 'Duvall, M. (2007). The rotating lens and the coastal economy. Journal of', 'Maritime Engineering, 14(4), 201-219. doi:', '10.5555/jme.2007.0142'),
      ...entry(470, 'Halvorsen, T. (2004). Keepers of the light: A social history. Oslo: Fjordline', 'Books.'),
      { runs: [['LORENTE VIDAL, Marta Elena (1994). Señales de la costa. En HALVORSEN, Thomas. & ', 'ABCDEF+Lumen-Regular', 10]], x: 40, y: 430 },
      { runs: [['DUVALL, Marta. (eds.). ', 'ABCDEF+Lumen-Regular', 10], ['Keepers of the light', I, 10], ['. Oslo: Fjordline, pp. 10-30.', 'ABCDEF+Lumen-Regular', 10]], x: 68, y: 416 },
      { text: '—Faros del norte. Oslo: Fjordline, 1996.', x: 64, y: 402 },
    ]),
    synthPage(5, [head(5),
      ...entry(730, 'Moreno, S. (2012). A survey of coastal lighting. Bergen: Fjordline Books.'),
      ...entry(700, 'Novak, A. (2016). Benchmarking wireless sensor networks. Berlin: Springer.', 'https://doi.org/10.5555/bws.2016.7'),
      { text: 'Marta Duvall, Lecturer, Department of Maritime History, Harbour University.', x: 40, y: 640, para: true },
      { text: 'Contact address: Harbour University, Quay Street 1, Oslo.', x: 40, y: 626, para: true },
    ]),
  ];
  const r = D.analyzeDocument(pages);
  const bib = r.refs.filter((x) => x.origin === 'bib');
  assert.deepEqual(bib.map((x) => x.parsed.authors[0]), ['duvall', 'halvorsen', 'lorente', 'lorente', 'moreno', 'novak'],
    'six entries: a DOI line is not entry "10", a running head is not an entry, back matter is dropped');
  assert.ok(bib.every((x) => !/Coastal History Review, 7|Halvorsen & Duvall –/.test(x.text)), 'running heads stay out of the entries');
  const chapter = bib[2];
  assert.equal(chapter.parsed.title, 'Señales de la costa', 'the chapter, not the book in italics');
  assert.ok(!chapter.parsed.authors.includes('halvorsen'), 'the editors are not its authors');
  assert.equal(bib[3].parsed.title, 'Faros del norte');
  const cites = r.marks.filter((m) => m.kind === 'cite');
  assert.equal(cites.length, 4);
  assert.ok(cites.every((m) => m.refs.length === 1));
});

test('document: a footnote line that opens with a number goes on the note before', () => {
  const N = 'ABCDEF+Lumen-Regular';
  const page = synthPage(0, [
    ...bodyText(40, 760).map((l, i) => (i === 5 ? { runs: [[l.text, N, 10], ['22', N, 6]], y: l.y } : i === 9 ? { runs: [[l.text, N, 10], ['23', N, 6]], y: l.y } : l)),
    { text: '22 Marta Lorente Vidal: «Faros y señales (1880-1910)», Coastal History Review,', y: 120, size: 8 },
    { text: '38 (2016), pp. 389-414.', y: 110, size: 8 },
    { text: '23 Ibid., p. 4.', y: 100, size: 8 },
  ]);
  const r = D.analyzeDocument([page]);
  assert.equal(r.stats.notes, 2, 'notes 22 and 23, no note 38');
  const ref = r.refs.find((x) => x.origin === 'note');
  assert.equal(ref.parsed.year, 2016);
  assert.equal(r.marks.filter((m) => m.kind === 'ibid').length, 1);
});

test('drawing: rects in percent of the page at every rotation', () => {
  const vb = [0, 0, 600, 800];
  const rect = [60, 700, 180, 720]; // near the top-left of an upright page
  const near = (a, b) => Object.keys(b).forEach((k) => assert.ok(Math.abs(a[k] - b[k]) < 1e-9, k + ': ' + a[k] + ' vs ' + b[k]));
  near(D.percentRect(rect, vb, 0), { left: 0.1, top: 0.1, width: 0.2, height: 0.025 });
  near(D.percentRect(rect, vb, 90), { left: 0.875, top: 0.1, width: 0.025, height: 0.2 });
  near(D.percentRect(rect, vb, 180), { left: 0.7, top: 0.875, width: 0.2, height: 0.025 });
  near(D.percentRect(rect, vb, 270), { left: 0.1, top: 0.7, width: 0.025, height: 0.2 });
  near(D.percentRect([110, 750, 230, 770], [50, 50, 650, 850], 0), { left: 0.1, top: 0.1, width: 0.2, height: 0.025 });
});

test('strings: English and Spanish say the same things', () => {
  const en = Object.keys(STRINGS.en).sort(), es = Object.keys(STRINGS.es).sort();
  assert.deepEqual(es, en);
  const vars = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  for (const k of en) assert.equal(vars(STRINGS.es[k]), vars(STRINGS.en[k]), k);
  assert.equal(citationText('es', 'set.indexed', { n: 3 }), '3 ítems indexados');
  assert.equal(citationText('fr', 'name'), STRINGS.en.name, 'other languages fall back to English');
  for (const lang of ['en', 'es']) for (const v of Object.values(STRINGS[lang])) assert.doesNotMatch(v, /\bAI\b.*(?:model|key)|token/i);
});

test('wiring: reader, Settings, Backup and the XPI', () => {
  // The document's own DOI or ISBN is not drawn as a citation of itself.
  assert.match(read('zotero-plugin/content/citations-service.sys.mjs'), /\(mark\.kind === "doi" \|\| mark\.kind === "isbn"\) && items\.every\(\(it\) => it\.record && it\.record\.id === selfID\)\) continue;/);
  const boot = read('zotero-plugin/bootstrap.js');
  assert.match(boot, /importNodusModule\("citations-service\.sys\.mjs"\)/);
  assert.match(boot, /importNodusModule\("citations-reader\.sys\.mjs"\)/);
  assert.match(boot, /Nodus\.citationsReader\?\.attach\(reader, doc, group\)/);
  assert.ok(boot.indexOf('Nodus.citationsReader?.stop()') > boot.indexOf('async function shutdown'), 'stopped on shutdown');
  const reader = read('zotero-plugin/content/citations-reader.sys.mjs');
  // The layer never takes the pointer and the reader's own events are never blocked.
  assert.match(reader, /\.\$\{LAYER\}\{position:absolute;inset:0;pointer-events:none/);
  for (const m of reader.matchAll(/preventDefault\(\)/g)) {
    const before = reader.slice(Math.max(0, m.index - 120), m.index);
    assert.match(before, /submit/, 'preventDefault only on its own forms');
  }
  // Events are stopped only on Smart Citations' own controls (its inputs, popover, balloon).
  for (const line of reader.split('\n').filter((l) => l.includes('stopPropagation'))) assert.match(line, /\b(?:input|el|more)\.addEventListener\("(?:keydown|click)"/, line.trim());
  assert.match(reader, /\{ passive: true \}/);
  assert.doesNotMatch(reader, /fetch\(|XMLHttpRequest|https?:\/\//, 'the reader layer makes no network request');
  const svc = read('zotero-plugin/content/citations-service.sys.mjs');
  assert.match(svc, /enabled: false/, 'off until the user turns it on');
  // External lookups only from explicit actions.
  const online = svc.slice(svc.indexOf('export function searchOnline'), svc.indexOf('export', svc.indexOf('export function searchOnline') + 10));
  assert.equal([...svc.matchAll(/Zotero\.launchURL\(/g)].length, [...online.matchAll(/Zotero\.launchURL\(/g)].length);
  const html = read('zotero-plugin/content/sidebar.html');
  assert.match(html, /<section class="nd-set" data-set="citations"/);
  const side = read('zotero-plugin/content/sidebar.js');
  assert.match(side, /"set\.citations\.t": "Smart Citations"/);
  assert.match(side, /openSettings: openSettingsCard/);
  assert.match(side, /"backup\.sec\.citations"/);
  const core = read('zotero-plugin/content/backup-core.sys.mjs');
  assert.match(core, /id: "citations".*nodus-citations\.json/);
  assert.match(core, /path: "nodus-zotero-citations", why: "cache"/);
  const xpi = read('scripts/build-zotero-xpi.mjs');
  for (const f of ['citations-text.sys.mjs', 'citations-match.sys.mjs', 'citations-doc.sys.mjs', 'citations-strings.sys.mjs', 'citations-service.sys.mjs', 'citations-reader.sys.mjs', 'citations-worker.mjs']) assert.ok(xpi.includes(`'${f}'`), f);
  // Pure modules stay pure: they run in the worker and in these tests.
  for (const f of ['citations-text.sys.mjs', 'citations-match.sys.mjs', 'citations-doc.sys.mjs', 'citations-strings.sys.mjs', 'citations-worker.mjs']) {
    assert.doesNotMatch(read('zotero-plugin/content/' + f), /\bZotero\.[A-Za-z]|ChromeUtils|Services\.[A-Za-z]/, f);
  }
});
