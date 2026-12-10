/**
 * "Colours by family": every family of the focus person's ancestry gets its own colour,
 * worked out automatically. The focus's own parents keep the paternal and maternal colours
 * the user chose; the family of each parent (their parents and siblings) gets a new colour,
 * each grandparent's family another, and so on up the tree. A family that branches off an
 * ancestral one (an uncle's children, a cousin's) keeps that family's colour, lighter at each
 * step down. A family with no tie to the ancestry (in-laws) gets a colour of its own.
 *
 * Colours are keyed by the full set of recorded parents, never by what is drawn, so hiding a
 * branch or changing the layout never repaints the rest of the tree.
 */
import { branchColorForTheme } from './treeKinship';

export type TreeColorMode = 'branches' | 'families';

export interface TreeFamilyColor {
  /** Palette slot: 0 is the father's family, 1 the mother's, then outwards by generation. */
  slot: number;
  /** 0 for an ancestral family; one more for every generation a family branches below it. */
  tone: number;
}

export interface TreeFamilyColorInput {
  focusId: string;
  parentEdges: readonly { parent: string; child: string }[];
  /** Fathers come before mothers, so the paternal side takes the earlier slots. */
  sexById?: ReadonlyMap<string, string | null | undefined>;
}

export interface TreeFamilyColorAssignment {
  /** Colour of the family a person was born into; absent for the focus's own birth family. */
  byChild: Map<string, TreeFamilyColor>;
  /** The parent-set key of the focus's own birth family, drawn with the branch colours. */
  focusBirthKey: string | null;
}

export function treeParentSetKey(parentIds: readonly string[]): string {
  return [...new Set(parentIds)].sort().join('|');
}

export function assignTreeFamilyColors({ focusId, parentEdges, sexById }: TreeFamilyColorInput): TreeFamilyColorAssignment {
  const parentsOf = new Map<string, string[]>();
  for (const { parent, child } of parentEdges) {
    const list = parentsOf.get(child) ?? [];
    if (!list.includes(parent)) list.push(parent);
    parentsOf.set(child, list);
  }
  const fatherFirst = (ids: readonly string[]) => ids.slice().sort((a, b) => {
    const rank = (id: string) => (sexById?.get(id) === 'male' || sexById?.get(id) === 'M' ? 0 : sexById?.get(id) === 'female' || sexById?.get(id) === 'F' ? 2 : 1);
    return rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);
  });
  const birthKey = (personId: string): string | null => {
    const parents = parentsOf.get(personId);
    return parents?.length ? treeParentSetKey(parents) : null;
  };

  const focusBirthKey = focusId ? birthKey(focusId) : null;
  const byKey = new Map<string, TreeFamilyColor & { ancestral: boolean }>();
  let nextSlot = 0;

  // Ancestral families, breadth first from the focus: parents' families, then grandparents'.
  const seen = new Set<string>(focusId ? [focusId] : []);
  let generation = focusId ? fatherFirst(parentsOf.get(focusId) ?? []) : [];
  while (generation.length) {
    const next: string[] = [];
    for (const ancestor of generation) {
      if (seen.has(ancestor)) continue;
      seen.add(ancestor);
      const key = birthKey(ancestor);
      if (key && key !== focusBirthKey && !byKey.has(key)) byKey.set(key, { slot: nextSlot++, tone: 0, ancestral: true });
      next.push(...fatherFirst(parentsOf.get(ancestor) ?? []));
    }
    generation = next;
  }

  // Every other family inherits from the blood line it branches from, or starts its own.
  const familyParents = new Map<string, string[]>();
  for (const [, parents] of parentsOf) familyParents.set(treeParentSetKey(parents), parents);
  const resolving = new Set<string>();
  const resolve = (key: string): (TreeFamilyColor & { ancestral: boolean }) | null => {
    if (key === focusBirthKey) return null;
    const known = byKey.get(key);
    if (known) return known;
    if (resolving.has(key)) return null;
    resolving.add(key);
    const inherited = fatherFirst(familyParents.get(key) ?? [])
      .map((parentId) => birthKey(parentId))
      .flatMap((parentKey) => (parentKey ? [resolve(parentKey)] : []))
      .filter((color): color is TreeFamilyColor & { ancestral: boolean } => color !== null);
    resolving.delete(key);
    const from = inherited.find((color) => color.ancestral) ?? inherited[0];
    const color = from
      ? { slot: from.slot, tone: from.tone + 1, ancestral: from.ancestral }
      : { slot: nextSlot++, tone: 0, ancestral: false };
    byKey.set(key, color);
    return color;
  };
  for (const key of [...familyParents.keys()].sort()) resolve(key);

  const byChild = new Map<string, TreeFamilyColor>();
  for (const [child, parents] of parentsOf) {
    const color = byKey.get(treeParentSetKey(parents));
    if (color) byChild.set(child, { slot: color.slot, tone: color.tone });
  }
  return { byChild, focusBirthKey };
}

function hexToHue(hex: string): number | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return null;
  const [r, g, b] = [0, 2, 4].map((offset) => parseInt(match[1].slice(offset, offset + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return null;
  const d = max - min;
  const hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (hue * 60 + 360) % 360;
}

function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const value = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

const GOLDEN_ANGLE = 137.508;
/** Genealogy gold marks the focus's descendants; no family colour may look like it. */
const RESERVED_HUES = [43];

/**
 * The palette: hues spread by the golden angle, skipping those too close to the paternal
 * and maternal colours and to the gold of the focus's descendants.
 */
export function treeFamilyPalette(count: number, avoid: readonly string[]): string[] {
  const avoided = [...RESERVED_HUES, ...avoid.map(hexToHue).filter((hue): hue is number => hue !== null)];
  const colours: string[] = [];
  for (let step = 0; colours.length < count && step < count * 8 + 32; step++) {
    const hue = (165 + step * GOLDEN_ANGLE) % 360;
    if (avoided.some((other) => Math.min(Math.abs(hue - other), 360 - Math.abs(hue - other)) < 22)) continue;
    // Alternate lightness a little so neighbouring hues stay apart.
    colours.push(hslToHex(hue, 0.68, step % 2 === 0 ? 0.42 : 0.36));
  }
  while (colours.length < count) colours.push(colours[colours.length % Math.max(1, colours.length)] ?? '#64748b');
  return colours;
}

/** The colour a family is drawn with, readable on the active theme. */
export function treeFamilyColor(color: TreeFamilyColor, palette: readonly string[], light: boolean): string {
  const base = palette[color.slot % Math.max(1, palette.length)] ?? '#64748b';
  return branchColorForTheme(base, Math.min(0.5, color.tone * 0.16), light);
}
