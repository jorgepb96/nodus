// Pure retrieval helpers for the genealogy chat: who a question is about, and which part of a
// long record speaks of them. No database and no Electron, so they are tested on their own.

import { nameTokens } from './archiveDiscovery';

export interface NamedPerson {
  id: string;
  /** Display name first, then the recorded variants. */
  names: string[];
}

/** Length-preserving fold, so an offset in the folded text is the same offset in the original. */
export function foldKeepingOffsets(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const folded = text[i].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    out += folded.length === 1 ? folded : folded[0] ?? ' ';
  }
  return out;
}

/**
 * Tokens of the question that can belong to a name. Several surnames are also ordinary words
 * ("bajo", "río"), so once the question capitalises a known name only capitalised words count.
 */
function questionNameTokens(question: string, known: ReadonlySet<string>): Set<string> {
  const words = question.match(/[\p{L}\p{N}]+/gu) ?? [];
  const capitalised = new Set(words.filter((word) => /^\p{Lu}/u.test(word)).flatMap(nameTokens).filter((token) => known.has(token)));
  return capitalised.size ? capitalised : new Set(nameTokens(question).filter((token) => known.has(token)));
}

/**
 * The people a question names. Relatives share surnames, so a single shared token is not enough:
 * someone is kept when one of their names appears whole, or when nobody else matches the same
 * words and more. "Tomás Serrano Campos" selects Tomás and not every Serrano; "los Serrano"
 * still selects the whole surname.
 */
export function personsNamedIn<T extends NamedPerson>(question: string, persons: readonly T[]): T[] {
  const tokens = new Map(persons.map((person) => [person.id, person.names.map(nameTokens)]));
  const asked = questionNameTokens(question, new Set([...tokens.values()].flat(2)));
  if (!asked.size) return [];
  const candidates = persons.flatMap((person) => {
    const variants = tokens.get(person.id) ?? [];
    const matched = variants.map((variant) => new Set(variant.filter((token) => asked.has(token)))).sort((a, b) => b.size - a.size)[0];
    if (!matched?.size) return [];
    const whole = variants.some((variant) => variant.length > 1 && variant.every((token) => asked.has(token)));
    return [{ person, matched, whole }];
  });
  const distinct = [...new Map(candidates.map(({ matched }) => [[...matched].sort().join(' '), matched])).values()];
  const subsumed = (matched: Set<string>) => distinct.some((other) => other.size > matched.size && [...matched].every((token) => other.has(token)));
  return candidates
    .filter(({ matched, whole }) => whole || !subsumed(matched))
    .sort((a, b) => Number(b.whole) - Number(a.whole) || b.matched.size - a.matched.size)
    .map(({ person }) => person);
}

/** Words of a question worth searching for: long enough to mean something, plus any number. */
export function questionTerms(question: string): string[] {
  const words = foldKeepingOffsets(question).match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words.filter((word) => word.length >= 4 || /^\d{2,}$/.test(word)))];
}

/** Whether a folded text holds a term: numbers whole, words also as a prefix ("censo" in "censos"). */
function occurrences(folded: string, term: string, limit = 60): number[] {
  const found: number[] = [];
  const word = /[\p{L}\p{N}]/u;
  for (let at = folded.indexOf(term); at >= 0 && found.length < limit; at = folded.indexOf(term, at + term.length)) {
    if (at > 0 && word.test(folded[at - 1])) continue;
    if (/^\d+$/.test(term) && word.test(folded[at + term.length] ?? ' ')) continue;
    found.push(at);
  }
  return found;
}

/** Scores texts by the question's terms, weighing each by how few of the texts hold it. */
export function termScores(terms: readonly string[], texts: readonly string[]): number[] {
  const folded = texts.map(foldKeepingOffsets);
  const scores = texts.map(() => 0);
  for (const term of terms) {
    const holders = folded.flatMap((text, index) => (occurrences(text, term, 1).length ? [index] : []));
    if (!holders.length) continue;
    const weight = Math.log(1 + texts.length / holders.length);
    for (const index of holders) scores[index] += weight;
  }
  return scores;
}

/**
 * The stretch of a record that speaks of what was asked. A census page is thousands of characters
 * of other households, so its opening lines rarely hold the person the question is about.
 */
export function excerptAround(text: string | null | undefined, terms: readonly string[], max: number): string | null {
  const clean = text?.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  if (clean.length <= max) return clean;
  const folded = foldKeepingOffsets(clean);
  const hits = terms.flatMap((term) => occurrences(folded, term).map((at) => ({ at, term }))).sort((a, b) => a.at - b.at);
  let start = 0;
  let best = 0;
  const span = Math.floor(max * 0.75);
  for (let i = 0; i < hits.length; i += 1) {
    const inside = new Set<string>();
    for (let j = i; j < hits.length && hits[j].at - hits[i].at <= span; j += 1) inside.add(hits[j].term);
    if (inside.size > best) {
      best = inside.size;
      start = hits[i].at;
    }
  }
  start = Math.min(Math.max(0, start - Math.floor(max * 0.2)), clean.length - max);
  return `${start > 0 ? '…' : ''}${clean.slice(start, start + max)}${start + max < clean.length ? '…' : ''}`;
}

export type LinkCertainty = 'documentado' | 'testimonio familiar' | 'muy probable' | 'probable' | 'posible' | 'sin clasificar';

/** The label a researcher opens a link's note with ("Probable: same household in the census"). */
const CERTAINTY_LABELS: [LinkCertainty, RegExp][] = [
  ['documentado', /^(documentad[oa]|documented|documente|dokumentiert|belegt|documentat[oa])$/],
  ['testimonio familiar', /^(testimonio familiar|family testimony|temoignage familial|familienuberlieferung|testemunho familiar|testimonianza familiare)$/],
  ['muy probable', /^(muy probable|very probable|highly probable|very likely|tres probable|sehr wahrscheinlich|muito provavel|molto probabile)$/],
  ['probable', /^(probable|likely|wahrscheinlich|provavel|probabile)$/],
  ['posible', /^(posible|possible|moglich|possivel|possibile)$/],
];

/**
 * How certain a link is, only when its note says so outright: the degree has to be the opening
 * label. Further into the sentence the same word may speak of something else ("that they were
 * siblings is documented" in the note of a probable parentage), so those notes stay unclassified
 * and are read whole. Null when there is no note.
 */
export function linkCertainty(note: string | null | undefined): LinkCertainty | null {
  const text = note?.trim();
  if (!text) return null;
  const opening = foldKeepingOffsets(text.normalize('NFC')).split(/[:.;,(\n]/)[0].replace(/[*_]/g, '').trim();
  return CERTAINTY_LABELS.find(([, label]) => label.test(opening))?.[0] ?? 'sin clasificar';
}
