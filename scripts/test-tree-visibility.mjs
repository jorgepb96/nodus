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
const outDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-tree-visibility-'));
const load = (name) => {
  const outfile = path.join(outDir, `${name}.cjs`);
  buildSync({ entryPoints: [path.join(root, `shared/${name}.ts`)], outfile, bundle: true, format: 'cjs', platform: 'node', target: 'es2022', logLevel: 'silent' });
  return require(outfile);
};
const { computeTreeVisibility, treeBranchSize, hideTreeBranch, showTreeBranch, EMPTY_TREE_FOCUS_VIEW } = load('treeVisibility');
const { computeTreeLayout } = load('treeLayout');
test.after(() => rm(outDir, { recursive: true, force: true }));

const family = (parents, children) => parents.flatMap((parent) => children.map((child) => ({ parent, child })));
// ggf + ggm → gran, granUncle · gran + gramps → mum, aunt · mum + dad → me, sister
// me + partner → kid · dad and partner each bring a family of their own.
const graph = {
  parentEdges: [
    ...family(['ggf', 'ggm'], ['gran', 'granUncle']),
    ...family(['gran', 'gramps'], ['mum', 'aunt']),
    ...family(['grampsDad'], ['gramps']),
    ...family(['mum', 'dad'], ['me', 'sister']),
    ...family(['dadDad', 'dadMum'], ['dad', 'dadBrother']),
    ...family(['dadBrother', 'dadBrotherWife'], ['dadNephew']),
    ...family(['partnerDad'], ['partner']),
    ...family(['me', 'partner'], ['kid']),
  ],
  spouseEdges: [{ a: 'ggf', b: 'ggm' }, { a: 'mum', b: 'dad' }, { a: 'aunt', b: 'auntHusband' }],
  siblingEdges: [],
};
const DAD_FAMILY = ['dadDad', 'dadMum', 'dadBrother', 'dadBrotherWife', 'dadNephew'];
const look = (focusId, scope, view = EMPTY_TREE_FOCUS_VIEW, extra = {}) => ({ ...graph, focusId, scope, view, ...extra });
const sorted = (ids) => [...ids].sort();

test('the whole tree stays the default and hides nobody', () => {
  const { visible, hiddenCount, hiddenBehind } = computeTreeVisibility(look('ggf', 'all'));
  assert.equal(visible.size, new Set(graph.parentEdges.flatMap((edge) => [edge.parent, edge.child])).size + 1);
  assert.equal(hiddenCount, 0);
  assert.equal(hiddenBehind.size, 0);
});

test('a great-grandfather keeps his descendants and their partners, not the families they married into', () => {
  const { visible, hiddenBehind, hiddenCount } = computeTreeVisibility(look('ggf', 'family'));
  assert.deepEqual(sorted(visible), sorted(['ggf', 'ggm', 'gran', 'granUncle', 'gramps', 'mum', 'aunt', 'auntHusband', 'dad', 'me', 'sister', 'partner', 'kid']));
  assert.equal(hiddenBehind.get('dad'), DAD_FAMILY.length, 'the father offers exactly the relatives left out behind him');
  assert.equal(hiddenBehind.has('me'), false, 'someone whose close relatives are all drawn has nothing to offer');
  assert.equal(hiddenCount, DAD_FAMILY.length + 2);
});

test('the same scope on yourself keeps both sides of your family', () => {
  const { visible } = computeTreeVisibility(look('me', 'family'));
  for (const id of [...DAD_FAMILY, 'ggf', 'grampsDad', 'aunt', 'partner']) assert.ok(visible.has(id), id);
  assert.equal(visible.has('partnerDad'), false);
});

test('the direct line drops siblings, uncles and cousins', () => {
  const { visible } = computeTreeVisibility(look('mum', 'direct'));
  assert.deepEqual(sorted(visible), sorted(['mum', 'dad', 'gran', 'gramps', 'grampsDad', 'ggf', 'ggm', 'me', 'sister', 'partner', 'kid']));
});

test('closing a person hides only who is reached through them, and opening restores it', () => {
  const closed = hideTreeBranch(EMPTY_TREE_FOCUS_VIEW, 'dad');
  const { visible, hiddenBehind } = computeTreeVisibility(look('ggf', 'all', closed));
  for (const id of DAD_FAMILY) assert.equal(visible.has(id), false, id);
  for (const id of ['dad', 'me', 'sister', 'partnerDad']) assert.ok(visible.has(id), id);
  assert.equal(hiddenBehind.get('dad'), DAD_FAMILY.length);
  assert.equal(treeBranchSize(look('ggf', 'all'), 'dad'), DAD_FAMILY.length);
  assert.equal(treeBranchSize(look('ggf', 'all'), 'ggf'), 0, 'the focus cannot be folded away');
  assert.deepEqual(showTreeBranch(closed, 'dad'), EMPTY_TREE_FOCUS_VIEW);
});

test('a branch opened under a narrow scope can be closed and opened again', () => {
  const opened = showTreeBranch(EMPTY_TREE_FOCUS_VIEW, 'dad');
  const open = computeTreeVisibility(look('ggf', 'family', opened));
  for (const id of DAD_FAMILY) assert.ok(open.visible.has(id), id);
  assert.equal(open.closable.get('dad'), DAD_FAMILY.length);
  const closed = hideTreeBranch(opened, 'dad');
  assert.equal(computeTreeVisibility(look('ggf', 'family', closed)).hiddenBehind.get('dad'), DAD_FAMILY.length);
  assert.deepEqual(showTreeBranch(closed, 'dad'), opened);
});

test('people switched off by the paternal/maternal toggles are not offered behind a "+"', () => {
  const permitted = new Set(['ggf', 'ggm', 'gran', 'gramps', 'mum', 'dad', 'me']);
  const { visible, hiddenBehind } = computeTreeVisibility(look('ggf', 'family', EMPTY_TREE_FOCUS_VIEW, { permitted }));
  assert.deepEqual(sorted(visible), sorted(permitted));
  assert.equal(hiddenBehind.size, 0);
});

test('on tangled trees every count is what the click really does, and the layout draws the same people', () => {
  let seed = 7;
  const random = (max) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * max); };
  for (let round = 0; round < 250; round++) {
    const size = 6 + random(22);
    const ids = Array.from({ length: size }, (_, index) => `p${index}`);
    const tangled = { parentEdges: [], spouseEdges: [], siblingEdges: [] };
    for (let child = 2; child < size; child++) for (let n = random(3); n > 0; n--) tangled.parentEdges.push({ parent: ids[random(child)], child: ids[child] });
    for (let n = random(6); n > 0; n--) tangled.spouseEdges.push({ a: ids[random(size)], b: ids[random(size)] });
    for (let n = random(3); n > 0; n--) tangled.siblingEdges.push({ a: ids[random(size)], b: ids[random(size)] });
    const some = (count) => Array.from({ length: random(count) }, () => ids[random(size)]);
    const input = {
      ...tangled,
      focusId: ids[random(size)],
      scope: ['all', 'family', 'direct'][round % 3],
      view: { collapsed: some(3), expanded: some(3) },
      permitted: round % 4 === 0 ? new Set(ids.filter(() => random(6) > 0)) : undefined,
    };
    const current = computeTreeVisibility(input);
    for (const [id, count] of current.hiddenBehind) {
      const next = computeTreeVisibility({ ...input, view: showTreeBranch(input.view, id) });
      assert.equal(next.visible.size - current.visible.size, count, `round ${round}: opening ${id}`);
    }
    for (const id of current.visible) {
      const next = computeTreeVisibility({ ...input, view: hideTreeBranch(input.view, id) });
      assert.equal(current.visible.size - next.visible.size, treeBranchSize(input, id), `round ${round}: closing ${id}`);
    }
    const drawn = (a, b) => current.visible.has(a) && current.visible.has(b);
    const layout = computeTreeLayout({
      focusId: input.focusId,
      parentEdges: input.parentEdges.filter((edge) => drawn(edge.parent, edge.child)),
      spouseEdges: input.spouseEdges.filter((edge) => drawn(edge.a, edge.b)),
      siblingEdges: input.siblingEdges.filter((edge) => drawn(edge.a, edge.b)),
    });
    assert.deepEqual(sorted(layout.nodes.map((node) => node.personId)), sorted(current.visible), `round ${round}: layout`);
  }
});

test('Desktop and the published tree offer the same focus controls, and Desktop remembers them', async () => {
  const [desktop, web, settings] = await Promise.all(
    ['src/views/TreeView.tsx', 'src/serverWeb/vaults/index.tsx', 'shared/defaultAppSettings.ts'].map((file) => readFile(path.join(root, file), 'utf8'))
  );
  for (const source of [desktop, web]) {
    assert.match(source, /computeTreeVisibility\(/);
    assert.match(source, /data-testid="tree-scope"/);
    assert.match(source, /data-testid="tree-show-everyone"/);
    assert.match(source, /<TreeBranchToggle/);
  }
  assert.match(desktop, /data-testid="tree-hide-branch"/);
  assert.match(desktop, /updateSettings\(\{ treeFocusViews: next \}\)/);
  assert.match(settings, /treeScope: 'all'/);
  assert.match(settings, /treeFocusViews: \{\}/);
});
