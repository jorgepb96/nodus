/**
 * Who appears in the family tree for a given focus person.
 *
 * A recorded family is one connected graph: every marriage joins another family to
 * it. Centring that graph on a great-grandmother therefore still drew the whole
 * family of her granddaughter's husband. Three things narrow it down, and they are
 * resolved here together so Desktop and the published web tree always agree:
 *
 *  - the scope: everyone, the focus's own family, or only the direct line;
 *  - the people the user opened or closed by hand for that focus;
 *  - the paternal/maternal switches, received as the `permitted` set.
 *
 * Nobody is drawn unless a chain of drawn people links them to the focus.
 */

export type TreeScope = 'all' | 'family' | 'direct';
export const TREE_SCOPES: readonly TreeScope[] = ['all', 'family', 'direct'];

/** Branches opened or closed by hand while one particular person is the focus. */
export interface TreeFocusView {
  /** Drawn, but nobody is reached through them. */
  collapsed: string[];
  /** Their own family is drawn too, even when the scope leaves it out. */
  expanded: string[];
}

export const EMPTY_TREE_FOCUS_VIEW: TreeFocusView = { collapsed: [], expanded: [] };

export interface TreeVisibilityInput {
  focusId: string;
  parentEdges: { parent: string; child: string }[];
  spouseEdges: { a: string; b: string }[];
  siblingEdges?: { a: string; b: string }[];
  scope: TreeScope;
  view?: TreeFocusView;
  /** People the paternal/maternal switches leave on. Omitted = everyone. */
  permitted?: ReadonlySet<string>;
}

export interface TreeVisibility {
  visible: Set<string>;
  /** Drawn person → how many more people opening their branch would draw. */
  hiddenBehind: Map<string, number>;
  /** Expanded person → how many people closing their branch again would remove. */
  closable: Map<string, number>;
  /** People connected to the focus that are currently not drawn. */
  hiddenCount: number;
}

interface Kin {
  parents: (id: string) => readonly string[];
  children: (id: string) => readonly string[];
  spouses: (id: string) => readonly string[];
  siblings: (id: string) => readonly string[];
}

const NONE: readonly string[] = [];

function indexKin(input: Pick<TreeVisibilityInput, 'parentEdges' | 'spouseEdges' | 'siblingEdges'>): Kin {
  const index = () => new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, from: string, to: string) => {
    if (from === to) return;
    (map.get(from) ?? map.set(from, new Set()).get(from)!).add(to);
  };
  const [parents, children, spouses, siblings] = [index(), index(), index(), index()];
  for (const { parent, child } of input.parentEdges) {
    add(parents, child, parent);
    add(children, parent, child);
  }
  for (const { a, b } of input.spouseEdges) {
    add(spouses, a, b);
    add(spouses, b, a);
  }
  for (const { a, b } of input.siblingEdges ?? []) {
    add(siblings, a, b);
    add(siblings, b, a);
  }
  const reader = (map: Map<string, Set<string>>) => {
    const lists = new Map([...map].map(([id, values]) => [id, [...values]]));
    return (id: string) => lists.get(id) ?? NONE;
  };
  return { parents: reader(parents), children: reader(children), spouses: reader(spouses), siblings: reader(siblings) };
}

function closure(seeds: Iterable<string>, next: (id: string) => readonly string[]): Set<string> {
  const reached = new Set(seeds);
  // A Set iterates over what is added while walking it, so it is its own queue.
  for (const id of reached) for (const other of next(id)) reached.add(other);
  return reached;
}

function withPartners(kin: Kin, people: Iterable<string>): Set<string> {
  const result = new Set(people);
  for (const id of [...result]) {
    for (const spouse of kin.spouses(id)) result.add(spouse);
    // The other parent of a child is a partner whether or not a marriage is recorded.
    for (const child of kin.children(id)) for (const parent of kin.parents(child)) result.add(parent);
  }
  return result;
}

/** Ancestors, everyone who descends from them, and the partners of all of them. */
function familyOf(kin: Kin, id: string): Set<string> {
  const ancestors = closure([id], kin.parents);
  // A sibling recorded without common parents still opens a collateral line.
  const heads = new Set(ancestors);
  for (const ancestor of ancestors) for (const sibling of kin.siblings(ancestor)) heads.add(sibling);
  return withPartners(kin, closure(heads, kin.children));
}

/** Ancestors and descendants only, with the partners of the person and the descendants. */
function directLineOf(kin: Kin, id: string): Set<string> {
  const people = withPartners(kin, closure([id], kin.children));
  for (const ancestor of closure([id], kin.parents)) people.add(ancestor);
  return people;
}

/** Everyone one step away. Siblings also meet through a parent who is drawn themselves. */
function neighbours(kin: Kin, id: string, allowed: (id: string) => boolean): string[] {
  const result = [...kin.parents(id), ...kin.children(id), ...kin.spouses(id), ...kin.siblings(id)];
  for (const parent of kin.parents(id)) if (allowed(parent)) result.push(...kin.children(parent));
  return result;
}

function reach(kin: Kin, focusId: string, allowed: (id: string) => boolean, collapsed: ReadonlySet<string>): Set<string> {
  return closure([focusId], (id) => (
    id !== focusId && collapsed.has(id) ? NONE : neighbours(kin, id, allowed).filter(allowed)
  ));
}

function resolve(input: TreeVisibilityInput) {
  const kin = indexKin(input);
  const { focusId, scope, permitted } = input;
  const view = input.view ?? EMPTY_TREE_FOCUS_VIEW;
  const isPermitted = (id: string) => id === focusId || !permitted || permitted.has(id);
  const inScope = scope === 'all' ? null : scope === 'family' ? familyOf(kin, focusId) : directLineOf(kin, focusId);
  if (inScope) for (const id of view.expanded) for (const relative of familyOf(kin, id)) inScope.add(relative);
  const allowed = (id: string) => isPermitted(id) && (!inScope || inScope.has(id));
  const collapsed = new Set(view.collapsed);
  return { kin, view, isPermitted, allowed, collapsed, visible: reach(kin, focusId, allowed, collapsed) };
}

export function computeTreeVisibility(input: TreeVisibilityInput): TreeVisibility {
  if (!input.focusId) return { visible: new Set(), hiddenBehind: new Map(), closable: new Map(), hiddenCount: 0 };
  const { focusId, scope } = input;
  const { kin, view, isPermitted, allowed, collapsed, visible } = resolve(input);

  /** Who joins the tree once `openedId` lets people through and `newcomers` are accepted. */
  const joining = (openedId: string, newcomers: ReadonlySet<string>): number => {
    const accepts = (id: string) => allowed(id) || (isPermitted(id) && newcomers.has(id));
    const canPass = (id: string) => id === focusId || id === openedId || !collapsed.has(id);
    const joined = new Set<string>();
    const queue = [openedId];
    // A newcomer may also meet the drawn tree somewhere else (cousins who married).
    for (const id of newcomers) {
      if (visible.has(id) || !isPermitted(id)) continue;
      if (neighbours(kin, id, accepts).some((other) => visible.has(other) && canPass(other))) {
        joined.add(id);
        queue.push(id);
      }
    }
    while (queue.length) {
      const id = queue.pop()!;
      if (!canPass(id)) continue;
      for (const other of neighbours(kin, id, accepts)) {
        if (visible.has(other) || joined.has(other) || !accepts(other)) continue;
        joined.add(other);
        queue.push(other);
      }
    }
    return joined.size;
  };

  const hiddenBehind = new Map<string, number>();
  for (const id of visible) {
    let count = 0;
    if (id !== focusId && collapsed.has(id)) count = joining(id, new Set());
    else if (scope !== 'all') {
      const leavesSomeoneOut = [kin.parents(id), kin.children(id), kin.spouses(id), kin.siblings(id)]
        .some((relatives) => relatives.some((relative) => !allowed(relative) && isPermitted(relative)));
      if (leavesSomeoneOut) count = joining(id, familyOf(kin, id));
    }
    if (count > 0) hiddenBehind.set(id, count);
  }

  const closable = new Map<string, number>();
  if (scope !== 'all') for (const id of view.expanded) {
    if (id === focusId || collapsed.has(id) || !visible.has(id)) continue;
    const count = visible.size - reach(kin, focusId, allowed, new Set([...collapsed, id])).size;
    if (count > 0) closable.set(id, count);
  }

  const everyone = reach(kin, focusId, () => true, new Set());
  return { visible, hiddenBehind, closable, hiddenCount: everyone.size - visible.size };
}

/** How many drawn people hang from the focus only through `personId`. */
export function treeBranchSize(input: TreeVisibilityInput, personId: string): number {
  if (!input.focusId || personId === input.focusId) return 0;
  const { kin, allowed, collapsed, visible } = resolve(input);
  if (!visible.has(personId) || collapsed.has(personId)) return 0;
  return visible.size - reach(kin, input.focusId, allowed, new Set([...collapsed, personId])).size;
}

export function hideTreeBranch(view: TreeFocusView, personId: string): TreeFocusView {
  return view.collapsed.includes(personId) ? view : { ...view, collapsed: [...view.collapsed, personId] };
}

/** Undoes a manual close; otherwise brings in the family the scope was leaving out. */
export function showTreeBranch(view: TreeFocusView, personId: string): TreeFocusView {
  if (view.collapsed.includes(personId)) return { ...view, collapsed: view.collapsed.filter((id) => id !== personId) };
  return view.expanded.includes(personId) ? view : { ...view, expanded: [...view.expanded, personId] };
}
