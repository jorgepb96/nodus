import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadReleaseNotes, generateReleaseNotes } from './generate-release-notes.mjs';

const { RELEASE_NOTES, RELEASE_CATEGORIES, RELEASE_SECTION_LABELS, RELEASE_EMPTY_SECTION, releaseNoteSections, releaseNoteMarkdown } = await loadReleaseNotes();
const languages = ['es','en','fr','de','pt','pt-BR','it','tr','zh-CN','zh-TW','ja','ko'];
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const current = RELEASE_NOTES[0];
// Five published, categorized highlights for the synthetic ordering checks.
const sample = RELEASE_NOTES.find(note => note.version === '5.11.0');

test('the modal covers every language available in the interface', async () => {
  const types = await readFile(new URL('../shared/types.ts', import.meta.url), 'utf8');
  const declaration = types.match(/export type AppLanguage = ([^;]+);/);
  assert.ok(declaration, 'the interface language union exists');
  const supported = [...declaration[1].matchAll(/'([^']+)'/g)].map(match => match[1]);
  assert.deepEqual(languages, supported);
  const minor = RELEASE_NOTES.find(note => note.version === '5.10.0');
  assert.match(minor.highlights[0].en, /Simple, Intermediate, Advanced and Custom/);
  assert.match(minor.highlights[1].en, /12 resumable lessons in the real workspace/);
  assert.match(minor.highlights[2].en, /Bookmarks is the default home page/);
  assert.equal(minor.highlights.filter(highlight => highlight.category === 'new' && /interface profiles/.test(highlight.en)).length, 1, 'each new feature appears once with its final behavior');
});

test('the current release covers the final changes in twelve languages and three sections', () => {
  assert.equal(current.version, pkg.version);
  assert.equal(current.date, pkg.releaseMetadata.dateReleased);
  assert.equal(current.version, '5.22.0');
  assert.deepEqual(releaseNoteSections(current).map(section => [section.category, section.highlights.map(h => h.scope)]),
    [['new', ['genealogy', 'genealogy', 'zotero']], ['enhancement', ['genealogy', 'genealogy']], ['fix', ['genealogy', 'ai']]]);
  assert.match(current.highlights[0].en, /^The family tree can show everyone.*direct line/);
  assert.match(current.highlights[1].en, /view their attached documents without leaving Nodus/);
  assert.match(current.highlights[2].en, /Nodus for Zotero, which is now released and updated separately/);
  assert.match(current.highlights[3].en, /Research Chat and Nodi.*structured form/);
  assert.match(current.highlights[4].en, /pinching on the trackpad or with Ctrl \+ scroll/);
  assert.match(current.highlights[6].en, /^English narration with Kokoro no longer fails/);
  // 5.21.0 opened the family tree to MCP clients. Its notes stay as published.
  const previousRelease = RELEASE_NOTES.find(note => note.version === '5.21.0');
  assert.deepEqual(releaseNoteSections(previousRelease).map(section => section.highlights.map(h => h.scope)), [['mcp'], ['word'], ['zotero']]);
  assert.match(previousRelease.highlights[0].en, /Genealogy and Primary Sources vaults.*MCP client/);
  const previousDesktop = RELEASE_NOTES.find(note => note.version === '5.20.1');
  assert.deepEqual(releaseNoteSections(previousDesktop).map(section => section.highlights.length), [4, 2, 2]);
  for (const highlight of previousDesktop.highlights) {
    assert.equal(highlight.scope, 'zotero');
    for (const lang of languages) assert.match(highlight[lang], /Zotero/, `${lang}: Zotero is named in the text`);
  }
  const previousMinor = RELEASE_NOTES.find(note => note.version === '5.20.0');
  assert.equal(previousMinor.highlights.length, 4);
  assert.match(previousMinor.highlights[0].en, /^Nodus for Zotero reads answers aloud with the narration voices installed in Nodus/);
  // 5.19.1 fixed Zotero sync after a deleted monitored collection. Its note stays as published.
  assert.match(RELEASE_NOTES.find(note => note.version === '5.19.1').highlights[0].en, /^A monitored Zotero collection that was deleted in Zotero no longer stops synchronization/);
  // 5.19.0 rebuilt the first run. Its notes stay as published.
  const previous = RELEASE_NOTES.find(note => note.version === '5.19.0');
  assert.equal(previous.highlights.length, 10);
  assert.match(previous.highlights[0].en, /^New academic vaults start with your sources/);
  assert.match(previous.highlights[9].en, /^The guide card no longer covers the close button/);
  // 5.18.1 brought offline downloads to Nodus Link. Its notes stay as published.
  assert.match(RELEASE_NOTES.find(note => note.version === '5.18.1').highlights[0].en, /^Download selected sections and podcast episodes/);
  // 5.17.1 finished long Podcast episodes. Its notes stay as published.
  assert.match(RELEASE_NOTES.find(note => note.version === '5.17.1').highlights[0].en, /^Podcast episodes longer than about 20 minutes now finish/);
  // 5.17.0 introduced Podcast. Its notes stay as published.
  assert.match(RELEASE_NOTES.find(note => note.version === '5.17.0').highlights[0].en, /^New Podcast section, in beta, under Analyze/);
  assert.match(RELEASE_NOTES.find(note => note.version === '5.17.0').highlights[1].en, /^You can now sign in with Hugging Face/);
  assert.match(RELEASE_NOTES.find(note => note.version === '5.16.1').highlights[0].en, /^Settings groups its sections in a side navigation/);
  assert.match(RELEASE_NOTES.find(note => note.version === '5.16.0').highlights[0].en, /^When text is read aloud, Nodus highlights the sentence and the word being spoken/);
  assert.match(RELEASE_NOTES.find(note => note.version === '5.15.4').highlights[0].en, /^The Listen panel shows voice engine installation phases and progress/);
  assert.match(RELEASE_NOTES.find(note => note.version === '5.15.3').highlights[0].en, /^Narration adds Pocket TTS/);
  assert.match(RELEASE_NOTES.find(note => note.version === '5.15.2').highlights[0].en, /^Voice filters follow the model and interface language/);
  // 5.15.0 introduced Nodus Support. Its note stays as published.
  assert.match(RELEASE_NOTES.find(note => note.version === '5.15.0').highlights[0].en, /^Nodus Support is a separate application/);
  // 5.14.1 restored stored embeddings after the migration. Its note stays as published.
  assert.match(RELEASE_NOTES.find(note => note.version === '5.14.1').highlights[0].en, /^Vaults that were already indexed keep their semantic search after updating to 5\.14/);
  // 5.14.0 introduced saved embedding indexes. Its note stays as published.
  assert.match(RELEASE_NOTES.find(note => note.version === '5.14.0').highlights[0].en, /^Each vault can keep several embedding indexes/);
  // 5.13.0 introduced Nodus Research Harness. Its note stays as published.
  assert.match(RELEASE_NOTES.find(note => note.version === '5.13.0').highlights[0].en, /^Nodus Research Harness is the new shared engine/);
  assert.match(RELEASE_NOTES.find(note => note.version === '5.12.1').highlights[0].en, /^In Research Chat, Indexed texts no longer switches off/);
  // 5.12.0 introduced the Indexed texts mode. Its note stays as published.
  assert.match(RELEASE_NOTES.find(note => note.version === '5.12.0').highlights[0].en, /^Research Chat has a new Indexed texts mode/);
  for (const lang of languages) for (const highlight of current.highlights) {
    assert.ok(highlight[lang].length > 30, `${lang}: complete note`);
    if (lang !== 'en') assert.notEqual(highlight[lang], highlight.en, `${lang}: native translation`);
    assert.doesNotMatch(highlight[lang], /[;—]/, `${lang}: simple sentences`);
  }
});

test('5.9.1 reuses every 5.9.0 modal highlight and translation exactly', () => {
  const patch = RELEASE_NOTES.find(note => note.version === '5.9.1');
  const previous = RELEASE_NOTES.find(note => note.version === '5.9.0');
  assert.deepEqual(patch.highlights, previous.highlights);
});

test('only v5 and future releases use the three translated sections, including empty sections', () => {
  for (const lang of languages) {
    assert.deepEqual(Object.keys(RELEASE_SECTION_LABELS[lang]), RELEASE_CATEGORIES);
    for (const label of Object.values(RELEASE_SECTION_LABELS[lang])) assert.ok(label.trim());
    assert.ok(RELEASE_EMPTY_SECTION[lang].trim());
  }
  for (const note of RELEASE_NOTES) {
    const sections = releaseNoteSections(note);
    if (Number.parseInt(note.version, 10) < 5) {
      assert.equal(sections.length, 1);
      assert.equal(sections[0].category, null);
      assert.ok(note.highlights.every(highlight => highlight.category === undefined));
    } else {
      assert.deepEqual(sections.map(s => s.category), RELEASE_CATEGORIES);
      assert.equal(sections.flatMap(s => s.highlights).length, note.highlights.length);
      for (const section of sections) assert.ok(section.highlights.every(h => h.category === section.category));
    }
  }
  const fixesOnly = { version: '6.0.1', date: current.date, highlights: [sample.highlights[2]] };
  assert.deepEqual(releaseNoteSections(fixesOnly).map(s => s.highlights.length), [0,0,1]);
  assert.equal(releaseNoteMarkdown(fixesOnly).split(RELEASE_EMPTY_SECTION.en).length - 1, 2);
  assert.throws(() => releaseNoteSections({ ...fixesOnly, highlights: [{ ...sample.highlights[0], category: undefined }] }), /uncategorized/);
  assert.throws(() => releaseNoteMarkdown({ ...fixesOnly, highlights: [] }), /no highlights/);
});

test('scope ordering stays inside each section, with stable ties', () => {
  const a = { ...sample.highlights[0], scope: 'toolkit', category: 'new' };
  const b = { ...sample.highlights[1], scope: 'library', category: 'new' };
  const c = { ...sample.highlights[2], scope: 'library', category: 'new' };
  const d = { ...sample.highlights[3], scope: 'toolkit', category: 'enhancement' };
  const e = { ...sample.highlights[4], scope: 'ai', category: 'fix' };
  const note = { ...current, highlights: [a, e, b, d, c] };
  assert.deepEqual(releaseNoteSections(note).flatMap(s => s.highlights), [b, c, a, d, e]);
});

test('the generated description is exactly the English modal text in displayed order and rejects drift', async () => {
  // Independently authored displayed order for the 5.22.0 notes.
  const list = indexes => indexes.map(i => `- ${current.highlights[i].en}`).join('\n\n');
  const expected = `# Nodus ${pkg.version}\n\n`
    + `## New features\n\n${list([0, 1, 2])}\n\n`
    + `## Enhancements\n\n${list([3, 4])}\n\n`
    + `## Fixes\n\n${list([5, 6])}\n`;
  assert.equal(await generateReleaseNotes(`v${pkg.version}`), expected);
  await assert.rejects(generateReleaseNotes('v99.0.0'), /does not match/);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'nodus-release-description-'));
  try {
    const output = path.join(dir, 'notes.md');
    const run = (...args) => execFileSync(process.execPath, ['scripts/generate-release-notes.mjs', ...args], { encoding: 'utf8', stdio: 'pipe' });
    run(`v${pkg.version}`, output);
    assert.equal(await readFile(output, 'utf8'), expected);
    assert.match(run(`v${pkg.version}`, output, '--check'), /matches/);
    await writeFile(output, expected.replace(current.highlights[0].en, 'Unrelated notes.'));
    assert.throws(() => run(`v${pkg.version}`, output, '--check'), /differs/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('draft creation, draft reuse and stable/beta publication require generated modal notes', async () => {
  const workflow = await readFile(new URL('../.github/workflows/release-build.yml', import.meta.url), 'utf8');
  assert.equal(workflow.split('node scripts/generate-release-notes.mjs').length - 1, 1);
  assert.match(workflow, /notes_artifact_id: \$\{\{ steps\.share-notes\.outputs\.artifact-id \}\}/);
  assert.match(workflow, /artifact-ids: \$\{\{ needs\.prepare-release\.outputs\.notes_artifact_id \}\}/);
  assert.match(workflow, /EXPECTED_NOTES_SHA256: \$\{\{ needs\.prepare-release\.outputs\.notes_sha256 \}\}/);
  assert.match(workflow, /\$EXPECTED_NOTES_SHA256[\s\S]*sha256sum --check/);
  assert.match(workflow, /gh release create[\s\S]*?--notes-file "\$RUNNER_TEMP\/nodus-release-notes.md"/);
  assert.match(workflow, /gh release edit "\$RELEASE_TAG" --repo "\$GITHUB_REPOSITORY" --notes-file/);
  for (const publication of workflow.split('\n').filter(line => line.includes('--draft=false'))) {
    assert.match(publication, /--notes-file "\$RUNNER_TEMP\/nodus-release-notes.md"/);
  }
});
