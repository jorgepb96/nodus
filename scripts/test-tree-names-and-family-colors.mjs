import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSync } from 'esbuild';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const outDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-tree-names-colors-'));
const load = (name) => {
  const outfile = path.join(outDir, `${name}.cjs`);
  buildSync({ entryPoints: [path.join(root, `shared/${name}.ts`)], outfile, bundle: true, format: 'cjs', platform: 'node', target: 'es2022', logLevel: 'silent' });
  return require(outfile);
};
const { splitPersonName, clipNameLine } = load('personNameLines');
const { assignTreeFamilyColors, treeFamilyPalette, treeFamilyColor } = load('treeFamilyColors');
test.after(() => rm(outDir, { recursive: true, force: true }));

test('given names go on the first line and surnames on the second', () => {
  const cases = [
    ['Ana Pérez', 'Ana', 'Pérez'],
    ['José García López', 'José', 'García López'],
    ['Ana María Pérez Gómez', 'Ana María', 'Pérez Gómez'],
    ['María del Carmen Ruiz Díaz', 'María del Carmen', 'Ruiz Díaz'],
    ['Juan José García', 'Juan José', 'García'],
    ['Pedro Martín López', 'Pedro', 'Martín López'],
    ['Luis de la Torre Romero', 'Luis', 'de la Torre Romero'],
    ['Isabel Fernández de Córdoba', 'Isabel', 'Fernández de Córdoba'],
    ['García López, Juan José', 'Juan José', 'García López'],
    ['  Carmen   Moreno  ', 'Carmen', 'Moreno'],
    ['Nicanor', 'Nicanor', ''],
    ['', '', ''],
  ];
  for (const [input, given, surnames] of cases) {
    assert.deepEqual(splitPersonName(input), { given, surnames }, input);
  }
});

test('a long line is clipped with an ellipsis', () => {
  assert.equal(clipNameLine('Fernández de Córdoba', 12), 'Fernández d…');
  assert.equal(clipNameLine('Ruiz', 12), 'Ruiz');
});

const family = (parents, children) => parents.flatMap((parent) => children.map((child) => ({ parent, child })));
// dadsDad + dadsMum → dad, uncle · mumsDad + mumsMum → mum · dad + mum → me, sister
// dadsDadsDad + dadsDadsMum → dadsDad · uncle + inLaw → cousin · inLawDad → inLaw
// cousin + cousinPartner → secondCousin · me + partner → kid
const parentEdges = [
  ...family(['dadsDadsDad', 'dadsDadsMum'], ['dadsDad']),
  ...family(['dadsDad', 'dadsMum'], ['dad', 'uncle']),
  ...family(['mumsDad', 'mumsMum'], ['mum']),
  ...family(['dad', 'mum'], ['me', 'sister']),
  ...family(['uncle', 'inLaw'], ['cousin']),
  ...family(['inLawDad'], ['inLaw']),
  ...family(['cousin', 'cousinPartner'], ['secondCousin']),
  ...family(['me', 'partner'], ['kid']),
];
const sexById = new Map([
  ['dad', 'male'], ['mum', 'female'], ['dadsDad', 'male'], ['dadsMum', 'female'], ['mumsDad', 'male'], ['mumsMum', 'female'],
  ['dadsDadsDad', 'male'], ['dadsDadsMum', 'female'], ['uncle', 'male'], ['inLaw', 'female'], ['cousin', 'male'],
]);

test('each ancestral family gets its own colour, father side first, outwards by generation', () => {
  const { byChild, focusBirthKey } = assignTreeFamilyColors({ focusId: 'me', parentEdges, sexById });
  assert.equal(focusBirthKey, 'dad|mum');
  assert.equal(byChild.has('me'), false, 'the focus’s own parents keep the paternal and maternal colours');
  assert.equal(byChild.has('sister'), false);
  assert.deepEqual(byChild.get('dad'), { slot: 0, tone: 0 }, 'the father’s family (his parents and siblings) comes first');
  assert.deepEqual(byChild.get('uncle'), byChild.get('dad'), 'siblings share their family’s colour');
  assert.deepEqual(byChild.get('mum'), { slot: 1, tone: 0 }, 'the mother’s family is next');
  assert.deepEqual(byChild.get('dadsDad'), { slot: 2, tone: 0 }, 'grandparents’ families follow, each with a new colour');
});

test('collateral families inherit their blood line, lighter each step down; in-laws start their own', () => {
  const { byChild } = assignTreeFamilyColors({ focusId: 'me', parentEdges, sexById });
  assert.deepEqual(byChild.get('cousin'), { slot: 0, tone: 1 }, 'an uncle’s children keep the father’s family colour, lighter');
  assert.deepEqual(byChild.get('secondCousin'), { slot: 0, tone: 2 });
  const inLaw = byChild.get('inLaw');
  assert.ok(inLaw && inLaw.slot > 2 && inLaw.tone === 0, 'a family with no tie to the ancestry gets a colour of its own');
});

test('colours follow recorded parents, not the focus person’s order of arrival', () => {
  const shuffled = [...parentEdges].reverse();
  assert.deepEqual(
    [...assignTreeFamilyColors({ focusId: 'me', parentEdges: shuffled, sexById }).byChild].sort(),
    [...assignTreeFamilyColors({ focusId: 'me', parentEdges, sexById }).byChild].sort(),
  );
});

test('the palette keeps clear of the paternal, maternal and descendant-gold hues', () => {
  const palette = treeFamilyPalette(16, ['#2563eb', '#dc2626']);
  assert.equal(palette.length, 16);
  assert.equal(new Set(palette).size, 16, 'every family colour is distinct');
  const hue = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b); const d = max - Math.min(r, g, b);
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  const distance = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  for (const colour of palette) {
    for (const reserved of [hue('#2563eb'), hue('#dc2626'), 43]) assert.ok(distance(hue(colour), reserved) >= 20, `${colour} is too close to ${reserved}`);
  }
  assert.notEqual(treeFamilyColor({ slot: 0, tone: 0 }, palette, true), treeFamilyColor({ slot: 0, tone: 2 }, palette, true), 'collateral tone lightens');
});

test('the tree wires the colour mode, two-line names and portrait tooltips', async () => {
  const [tree, frame, web, settings] = await Promise.all([
    readFile(path.join(root, 'src/views/TreeView.tsx'), 'utf8'),
    readFile(path.join(root, 'src/components/TreeFrame.tsx'), 'utf8'),
    readFile(path.join(root, 'src/serverWeb/vaults/index.tsx'), 'utf8'),
    readFile(path.join(root, 'shared/defaultAppSettings.ts'), 'utf8'),
  ]);
  assert.match(settings, /treeColorMode: 'branches'/, 'the per-branch colours stay the default');
  assert.match(tree, /data-testid="tree-color-mode"/);
  assert.match(tree, /assignTreeFamilyColors\(\{ focusId, parentEdges,/, 'family colours come from every recorded parent, not the visible ones');
  assert.match(tree, /splitPersonName\(p\.displayName\)/);
  assert.match(tree, /title=\{p\.displayName\}/, 'each portrait carries the full name as its tooltip');
  assert.match(frame, /<div title=\{title\}/, 'the tooltip sits on HTML, where the app tooltip layer can draw it');
  assert.match(web, /splitPersonName\(title\(person\)\)/, 'the published tree splits names the same way');
});

test('panning never re-renders the tree', async () => {
  const tree = await readFile(path.join(root, 'src/views/TreeView.tsx'), 'utf8');
  assert.doesNotMatch(tree, /setIsPanning|isPanning/, 'pan state lives in a ref and a class, not in React state');
  assert.match(tree, /classList\.replace\('cursor-grab', 'cursor-grabbing'\)/);
  assert.match(tree, /pendingCenterIdRef\.current = null;\n/, 'a pending recentre gives way once the user drags');
});
