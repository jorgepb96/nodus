// The family-history context a genealogy-mode chat reasons over. Where the academic
// assistant assembles ideas/themes/gaps/authors, this assembles the records ontology: one record
// per person (dates, links with their certainty, kinship, notes, life events with their sources),
// the evidence archive (retrieved by name, by words and by meaning) and the AI's open kinship
// suggestions. Everyone has an id, because names repeat in a family. Every section is ordered by
// how close it is to the question and bounded by a share of the caller's budget, so what is cut
// is what the question is least about.

import { listPersons, listEvents, listEvidenceFor } from '../db/entitiesRepo';
import { allRelationships } from '../db/relationshipsRepo';
import { findItemIdsByText, findArchiveItemsSimilar, getItem, listArchiveItemsMetadataByIds, listItems, listItemsForPerson } from '../db/archiveRepo';
import { listOpenSuggestions } from '../db/kinshipSuggestionsRepo';
import { allSocialRelations } from '../db/socialRepo';
import { getSettings } from '../db/settingsRepo';
import { embedQuery } from './aiClient';
import { nameTokens } from '@shared/archiveDiscovery';
import { excerptAround, linkCertainty, personsNamedIn, questionTerms, termScores } from '@shared/genealogyRetrieval';
import { deriveTreeKinship, treeKinshipLabel, type TreeKinshipContext } from '@shared/treeKinship';
import { normalizeUiLanguage } from '@shared/uiLanguage';
import type { ArchiveItem, HistoricalEvent, Person, PromptLanguage, Relationship } from '@shared/types';

/** Characters of context a cloud model gets: about 45,000 tokens. */
export const GENEALOGY_CONTEXT_CHARS = 160_000;
const MAX_PERSONS = 250;
const MAX_EVENTS = 220;
const MAX_DOCUMENTS = 20;
const MAX_OTHER_DOCUMENTS = 60;
const MAX_SUGGESTIONS = 40;
const MAX_EVIDENCE = 40;
/** People whose kinship with one another is worked out, not only with the person asked about. */
const MAX_NEAR_PERSONS = 16;
/** Links to either side that can matter to the kinship between two of them. */
const KINSHIP_REACH = 7;
/** Beyond this many, a record is a list of neighbours and not a family told in one document. */
const MAX_TOGETHER = 5;
const MAX_KINSHIP_TABLES = 3;
const MAX_LITERAL_TERMS = 4;
const DOC_SNIPPET = 1_100;
const NOTE_GIST = 260;
const WHOLE_NOTE = 2_500;

function snippet(text: string | null | undefined, max: number): string | null {
  return excerptAround(text, [], max);
}

/** Drops what says nothing (null, empty lists), so the budget goes to facts. */
function facts<T extends Record<string, unknown>>(record: T): T {
  return Object.fromEntries(Object.entries(record).filter(([, value]) =>
    value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0))) as T;
}

/** The leading entries that fit, judged by the JSON the model will receive. */
function fitting<T>(entries: readonly T[], maxChars: number): T[] {
  let used = 2;
  const kept: T[] = [];
  for (const entry of entries) {
    const size = JSON.stringify(entry).length + 1;
    if (used + size > maxChars) continue;
    used += size;
    kept.push(entry);
  }
  return kept;
}

interface PersonRef {
  id: string;
  nombre: string;
}

/** A link recorded in the tree. Its note is written once, in the first record that shows it. */
interface LinkRef extends PersonRef {
  certeza?: string;
  adoptivo?: true;
  nota?: string | null;
}

interface KinRef extends PersonRef {
  parentesco: string;
  /** Through the father or the mother of the person asked about. */
  rama?: string;
}

interface PersonRecord extends PersonRef {
  [field: string]: unknown;
  padres?: LinkRef[];
  conyuges?: LinkRef[];
  hijos?: LinkRef[];
  hermanos?: (LinkRef & { un_solo_progenitor_en_comun?: true })[];
  otros_parentescos?: KinRef[];
  eventos?: Record<string, unknown>[];
}

export interface GenealogyChatContext {
  resumen: { personas: number; personas_incluidas: number; eventos: number; documentos: number; relaciones_sociales: number; parentescos_sugeridos: number };
  persona_central: PersonRef | null;
  parentescos_de_las_personas_consultadas: {
    id: string;
    persona: string;
    ascendientes: { generacion: number; personas: KinRef[] }[];
    otros_parientes: { rama: string; personas: KinRef[] }[];
  }[];
  personas: PersonRecord[];
  eventos_sin_ficha: unknown[];
  relaciones_sociales: unknown[];
  documentos: unknown[];
  otros_documentos: unknown[];
  parentescos_sugeridos: unknown[];
}

/** How the context below is to be read. Every assistant that receives it gets these rules too. */
export const GENEALOGY_CONTEXT_RULES = [
  '`personas` holds one record per person, with their links, notes and life events together. Names repeat within a family, so `id` (P1, P2…) is what identifies someone: two records with the same name are two people, and the same id is always the same person. Ids are for you; never write them in the answer.',
  'Kinship is already calculated. Take it from the records and do not work it out: `padres`, `hijos` and `conyuges` of each person, `hermanos` for the people near the question (elsewhere, siblings are those who share `padres`), `otros_parentescos` for the rest of the relatives near the question (what each one is to the person whose record it is), and `parentescos_de_las_personas_consultadas` for the people asked about, with ancestors by generation (1 parents, 2 grandparents, 3 great-grandparents, 4 great-great-grandparents) and the other relatives by `rama`: paternal and maternal are that person’s father’s and mother’s side, neutral is neither. `parentesco_con_persona_central` is relative to the central person only. Before you call two people siblings, or parent and child, check it in their records. When an event or a document names several relatives, `parentesco_entre_ellos` says what each `persona` is to the other (`de`). If no record gives the kinship, count the steps through `padres` and say how you got there. A plural such as «bisabuelos», «hijos» or «tíos» means both men and women: name everyone.',
  'Certainty: a link being in the tree does not make it proven. `certeza` is the degree the researcher gave it: documentado, testimonio familiar, muy probable, probable or posible; «sin clasificar» means that only its `nota` says how certain it is, and a link without `certeza` has no degree recorded. Keep that degree in the answer, and never merge a namesake or a candidate with the person asked about. Siblings without `certeza` follow from the parents they share, and are as certain as those links.',
  '`notas` are the researcher’s own findings about each person: dates, ages, addresses, sources, reasoning, searches without result and discarded namesakes. Read the notes of the people asked about before you say that something is not recorded, and name the source the note gives. `extracto_de_notas` is only part of someone’s notes: the dates, documents and sources of what it tells are in the rest, so never call them missing; give what it says and offer to look at that person in detail.',
  'The note of a link and the detail of an event are written once, in the first record that shows them; in other records the same link or event (same event `id`) appears without them. `eventos[].fuentes` are the documents behind an event. A document without `texto` has no transcription in the archive: use what the records say of it. `texto` is an excerpt, so its silence proves nothing. `otros_documentos` are the titles of further documents in the archive: count them too when the user asks which documents there are.',
  'When `resumen.personas_incluidas` is lower than `resumen.personas`, you have only the part of the tree closest to the question. Then do not say that nobody or nothing is recorded: say that you have not found it in the part you looked at, and suggest asking about a specific person or branch.',
  'Speak to the user about their tree and their archive. Never mention field names, ids, JSON, empty values or «the context received». Use a short list when the answer is a set of people, dates or sources.',
].join('\n');

export interface GenealogyContextOptions {
  /** Earlier questions of the conversation, oldest first: "¿y sus hermanos?" names nobody. */
  earlierQuestions?: readonly string[];
  maxChars?: number;
}

/** Assemble the bounded family context relevant to a chat question. */
export async function buildGenealogyContext(
  question: string,
  language: PromptLanguage = getSettings().promptLanguage ?? 'es',
  { earlierQuestions = [], maxChars = GENEALOGY_CONTEXT_CHARS }: GenealogyContextOptions = {},
): Promise<GenealogyChatContext> {
  const persons = listPersons();
  const personById = new Map(persons.map((p) => [p.personId, p]));
  // Numbered by the tree's own order, not by relevance, so a person keeps the id from one question
  // of the conversation to the next.
  const refById = new Map(persons.map((p, index) => [p.personId, { id: `P${index + 1}`, nombre: p.displayName }]));
  const refOf = (personId: string, name?: string | null): PersonRef | { nombre: string | null | undefined } =>
    refById.get(personId) ?? { nombre: name };
  const relationships = allRelationships().filter((r) => personById.has(r.fromPerson) && personById.has(r.toPerson));
  const kinshipFrom = (focusId: string, within?: ReadonlySet<string>): Map<string, TreeKinshipContext> => {
    const links = within ? relationships.filter((r) => within.has(r.fromPerson) && within.has(r.toPerson)) : relationships;
    return deriveTreeKinship({
      focusId,
      persons: (within ? persons.filter((person) => within.has(person.personId)) : persons).map((person) => ({ id: person.personId, sex: person.sex })),
      parentEdges: links.filter((r) => r.type === 'parent').map((r) => ({ parent: r.fromPerson, child: r.toPerson })),
      spouseEdges: links.filter((r) => r.type === 'spouse').map((r) => ({ a: r.fromPerson, b: r.toPerson })),
      siblingEdges: links.filter((r) => r.type === 'sibling').map((r) => ({ a: r.fromPerson, b: r.toPerson })),
    });
  };
  const kinLabel = (relative: TreeKinshipContext) => treeKinshipLabel(relative, normalizeUiLanguage(language));
  const savedFocusId = getSettings().treeFocusPersonId;
  const focusPerson = persons.find((person) => person.personId === savedFocusId) ?? persons[0] ?? null;
  const kinship = focusPerson ? kinshipFrom(focusPerson.personId) : new Map<string, TreeKinshipContext>();

  // Kin maps from a single relationships pass (avoids a kinOf query per person).
  const parentIds = new Map<string, string[]>();
  const childIds = new Map<string, string[]>();
  const linked = new Map<string, string[]>();
  const linksOf = new Map<string, Relationship[]>();
  const push = <T>(m: Map<string, T[]>, k: string, v: T) => { (m.get(k) ?? m.set(k, []).get(k)!).push(v); };
  for (const r of relationships) {
    push(linked, r.fromPerson, r.toPerson);
    push(linked, r.toPerson, r.fromPerson);
    push(linksOf, r.fromPerson, r);
    push(linksOf, r.toPerson, r);
    if (r.type === 'parent') {
      push(parentIds, r.toPerson, r.fromPerson);
      push(childIds, r.fromPerson, r.toPerson);
    }
  }

  // Who the question is about. A follow-up often names nobody, or only the second person, so the
  // latest earlier question that did name someone still counts, after the current one.
  const named = persons.map((p) => ({ id: p.personId, names: [p.displayName, ...p.names.map((n) => n.name)] }));
  const asked = personsNamedIn(question, named).map(({ id }) => id);
  const carriedQuestion = [...earlierQuestions].reverse().find((earlier) => personsNamedIn(earlier, named).length > 0) ?? '';
  const carried = personsNamedIn(carriedQuestion, named).map(({ id }) => id).filter((id) => !asked.includes(id));
  const relevantIds = new Set([...asked, ...carried]);
  const relevant = [...relevantIds].map((id) => personById.get(id)).filter((p): p is Person => !!p);
  const terms = questionTerms(question);

  // Everything below is ordered by this: the people asked about, then their kin by distance in
  // the tree, then whoever's notes, events or documents speak of what the question does.
  const stepsFrom = (start: Iterable<string>, reach = Infinity): Map<string, number> => {
    const steps = new Map([...start].map((id) => [id, 0]));
    const queue = [...steps.keys()];
    for (let at = 0; at < queue.length; at += 1) {
      const here = steps.get(queue[at])!;
      if (here >= reach) break;
      for (const next of linked.get(queue[at]) ?? []) {
        if (steps.has(next)) continue;
        steps.set(next, here + 1);
        queue.push(next);
      }
    }
    return steps;
  };
  const distance = stepsFrom(relevantIds);
  const events = listEvents();
  const eventScores = termScores(terms, events.map((e) => [e.label, e.date, e.placeName, e.notes].filter(Boolean).join(' ')));
  const eventScoreOf = new Map<string, number>();
  events.forEach((event, index) => event.participants.forEach(({ personId }) =>
    eventScoreOf.set(personId, Math.max(eventScoreOf.get(personId) ?? 0, eventScores[index]))));
  const noteScores = termScores(terms, persons.map((p) => [p.displayName, p.notes, p.biography].filter(Boolean).join('\n')));
  // A document found by its words or its meaning speaks for the people it is linked to: their notes
  // may tell the same thing in other words, or not at all.
  const nameWords = new Set(named.flatMap((person) => person.names.flatMap(nameTokens)));
  const literal = (question.match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => word.length >= 5 && !nameTokens(word).some((token) => nameWords.has(token)));
  const literalHits = [...new Set(literal)].sort((a, b) => b.length - a.length).slice(0, MAX_LITERAL_TERMS)
    .map((word) => findItemIdsByText(word, MAX_DOCUMENTS).flatMap((id) => getItem(id) ?? []));
  const qVec = question.trim() ? await embedQuery(question.trim()) : null;
  const similar = qVec ? await findArchiveItemsSimilar(qVec, { limit: MAX_DOCUMENTS, minSimilarity: 0.25 }) : [];
  const documentScoreOf = new Map<string, number>();
  const vouch = (item: ArchiveItem, score: number) => item.linkedPersons.forEach(({ personId }) =>
    documentScoreOf.set(personId, Math.max(documentScoreOf.get(personId) ?? 0, score)));
  // A word that fills the quota is in too many documents to single anyone out.
  for (const items of literalHits) if (items.length < MAX_DOCUMENTS) for (const item of items) vouch(item, 15);
  for (const item of similar) vouch(item, 10 + (item.similarity - 0.25) * 60);
  const priority = new Map(persons.map((p, index) => {
    const steps = distance.get(p.personId);
    const named = asked.includes(p.personId) ? 100 : carried.includes(p.personId) ? 80 : 0;
    return [p.personId, named + (steps === undefined ? 0 : 60 / (1 + steps)) + Math.min(50, Math.max(noteScores[index], eventScoreOf.get(p.personId) ?? 0) * 5)
      + (documentScoreOf.get(p.personId) ?? 0)];
  }));
  const rank = (personId: string) => priority.get(personId) ?? 0;
  const ranked = [...persons].sort((a, b) => rank(b.personId) - rank(a.personId));

  // The tree's own labels only describe the central person. Anyone else's grandparents would have
  // to be counted link by link, which models get wrong by a generation.
  const parentescos = (maxEach: number) => relevant.slice(0, MAX_KINSHIP_TABLES).map((person) => {
    const relatives = kinshipFrom(person.personId);
    const entry = (id: string): KinRef => ({ ...refById.get(id)!, parentesco: kinLabel(relatives.get(id)!) });
    const branchOf = (id: string) => relatives.get(id)!.branch;
    // Both lines and both sexes of a generation stay together: grouped by label, "great-grandfather"
    // and "great-grandmother" are two lists and an answer took the first for all of them.
    const ascendientes: { generacion: number; personas: KinRef[] }[] = [];
    const seen = new Set([person.personId]);
    for (let generation = parentIds.get(person.personId) ?? []; generation.length;) {
      const ids = [...new Set(generation)].filter((id) => !seen.has(id) && relatives.has(id));
      if (!ids.length) break;
      ids.forEach((id) => seen.add(id));
      ascendientes.push({ generacion: ascendientes.length + 1, personas: ids.map((id) => ({ ...entry(id), rama: branchOf(id) })) });
      generation = ids.flatMap((id) => parentIds.get(id) ?? []);
    }
    const steps = stepsFrom([person.personId]);
    const others = [...relatives]
      .filter(([id, relative]) => !seen.has(id) && relative.role !== 'unrelated')
      .map(([id]) => id)
      .sort((x, y) => (steps.get(x) ?? Infinity) - (steps.get(y) ?? Infinity));
    // A large family keeps its closest relatives; the table is never dropped whole for its size.
    const table = { id: refById.get(person.personId)!.id, persona: person.displayName, ascendientes: fitting(ascendientes, maxEach * 0.8) };
    const kept = new Set(fitting(others.map(entry), maxEach - JSON.stringify(table).length - 160).map(({ id }) => id));
    // By side of the family: in one list, the only paternal granduncle among sixteen maternal ones
    // was reported as not existing.
    const otros_parientes = (['paternal', 'maternal', 'neutral'] as const).map((rama) => ({
      rama, personas: others.filter((id) => branchOf(id) === rama && kept.has(refById.get(id)!.id)).map(entry),
    })).filter(({ personas }) => personas.length);
    return { ...table, otros_parientes };
  });

  // Answers also speak of the people around the one asked about, and called a mother and her
  // daughter sisters. So the closest people carry their kinship with one another, worked out
  // within the part of the tree that can hold a path between them: in a tree of thousands the
  // whole of it would be walked once per person.
  const near = ranked.slice(0, MAX_NEAR_PERSONS).filter((p) => rank(p.personId) > 0);
  const around = new Set(stepsFrom(near.map((p) => p.personId), KINSHIP_REACH).keys());

  const siblingsOf = (personId: string) => {
    const explicit = new Map((linksOf.get(personId) ?? []).filter((r) => r.type === 'sibling')
      .map((r) => [r.fromPerson === personId ? r.toPerson : r.fromPerson, r]));
    const own = parentIds.get(personId) ?? [];
    const ids = new Set([...explicit.keys(), ...own.flatMap((parent) => childIds.get(parent) ?? [])]);
    ids.delete(personId);
    return [...ids].map((id) => {
      const theirs = parentIds.get(id) ?? [];
      const shared = own.filter((parent) => theirs.includes(parent)).length;
      return { id, link: explicit.get(id), half: shared === 1 && own.length > 1 && theirs.length > 1 };
    });
  };

  /** A person's record without what can grow: notes, events and the notes of the links. */
  const record = (p: Person): { card: PersonRecord; links: [Relationship, LinkRef][] } => {
    const links: [Relationship, LinkRef][] = [];
    const link = (id: string, r?: Relationship): LinkRef => {
      const ref: LinkRef = facts({
        ...refById.get(id)!,
        certeza: r ? linkCertainty(r.notes) ?? undefined : undefined,
        adoptivo: r?.subtype === 'adoptive' ? true as const : undefined,
      });
      if (r?.notes?.trim()) links.push([r, ref]);
      return ref;
    };
    const own = linksOf.get(p.personId) ?? [];
    const relative = kinship.get(p.personId);
    const card: PersonRecord = facts({
      ...refById.get(p.personId)!,
      sexo: p.sex === 'unknown' ? undefined : p.sex,
      nacimiento: p.birthDate,
      defuncion: p.deathDate,
      variantes: p.names.map((n) => n.name).filter((n) => n !== p.displayName),
      relevante_para_la_consulta: relevantIds.has(p.personId) || undefined,
      parentesco_tag: relative?.role,
      parentesco_con_persona_central: relative ? kinLabel(relative) : undefined,
      rama_de_la_persona_central: relative?.branch === 'neutral' ? undefined : relative?.branch,
      padres: own.filter((r) => r.type === 'parent' && r.toPerson === p.personId).map((r) => link(r.fromPerson, r)),
      conyuges: own.filter((r) => r.type === 'spouse').map((r) => link(r.fromPerson === p.personId ? r.toPerson : r.fromPerson, r)),
      // Elsewhere siblings can be read from the parents they share; listing them in every record
      // of a large family took the room of the notes.
      hermanos: siblingsOf(p.personId).filter(({ link: r }) => r || near.includes(p)).map(({ id, link: r, half }) =>
        Object.assign(link(id, r), half ? { un_solo_progenitor_en_comun: true as const } : {})),
      hijos: own.filter((r) => r.type === 'parent' && r.fromPerson === p.personId).map((r) => link(r.toPerson, r)),
    });
    return { card, links };
  };

  const otherKin = (p: Person) => {
    const direct = new Set([p.personId, ...(linked.get(p.personId) ?? []), ...siblingsOf(p.personId).map(({ id }) => id)]);
    const relatives = kinshipFrom(p.personId, around);
    return near.filter(({ personId }) => !direct.has(personId)).flatMap(({ personId }) => {
      const relative = relatives.get(personId);
      return !relative || relative.role === 'unrelated' || relative.role === 'connected_relative' ? [] : [{ ...refById.get(personId)!, parentesco: kinLabel(relative) }];
    });
  };

  // An event or a document that names two relatives is where an answer says what they are to each
  // other, so it says it itself.
  const kinshipNear = new Map<string, Map<string, TreeKinshipContext>>();
  const kinshipAmong = (ids: readonly string[]) => {
    const together = [...new Set(ids)].filter((id) => personById.has(id));
    if (together.length < 2 || together.length > MAX_TOGETHER) return undefined;
    return together.flatMap((of, index) => together.slice(index + 1).flatMap((id) => {
      if (!kinshipNear.has(of)) kinshipNear.set(of, kinshipFrom(of, new Set(stepsFrom([of], KINSHIP_REACH).keys())));
      const relative = kinshipNear.get(of)!.get(id);
      if (!relative || relative.role === 'unrelated' || relative.role === 'connected_relative') return [];
      return [{ persona: personById.get(id)!.displayName, parentesco: kinLabel(relative), de: personById.get(of)!.displayName }];
    }));
  };

  const eventScore = (event: HistoricalEvent, index: number) =>
    eventScores[index] * 20 + Math.max(0, ...event.participants.map((pt) => rank(pt.personId)));
  const rankedEvents = events
    .map((event, index) => ({ event, id: `E${index + 1}`, score: eventScore(event, index) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_EVENTS)
    .map(({ event, id }) => ({ event, id, sources: listEvidenceFor('event', event.eventId) }));
  const citedItems = new Map(listArchiveItemsMetadataByIds(
    rankedEvents.flatMap(({ sources }) => sources.flatMap((source) => (source.sourceKind === 'archive' && source.nodusId ? [source.nodusId] : []))),
  ).map((item) => [item.itemId, item.title]));
  const eventRecords = rankedEvents.map(({ event: e, id, sources }) => {
    const brief = facts({ id, tipo: e.type, fecha: e.date, lugar: e.placeName, etiqueta: e.label });
    return {
      personIds: new Set(e.participants.map((pt) => pt.personId)),
      brief,
      // Someone's own birth or census entry need not name them again inside their record.
      ownerIsImplied: e.participants.length === 1 && e.participants[0].role === 'principal',
      full: facts({
        ...brief,
        participantes: e.participants.map((pt) => ({ ...refOf(pt.personId, pt.displayName), rol: pt.role })),
        parentesco_entre_ellos: kinshipAmong(e.participants.map((pt) => pt.personId)),
        notas: snippet(e.notes, 600),
        fuentes: sources
          .map((source) => facts({ documento: source.nodusId ? citedItems.get(source.nodusId) : undefined, cita: source.quote, localizacion: source.location }))
          .filter((source) => Object.keys(source).length > 0),
      }),
    };
  });
  const detailedEvents = new Set<string>();

  /** The records that fit: the people asked about whole, then everyone's links, then the details. */
  const personRecords = (room: number): PersonRecord[] => {
    const notedLinks = new Set<string>();
    let left = room - 2;
    const spend = (value: unknown, extra = 0) => {
      const size = (JSON.stringify(value)?.length ?? 0) + extra;
      if (size > left) return false;
      left -= size;
      return true;
    };
    const built = new Map<string, ReturnType<typeof record>>();
    const open = (p: Person) => {
      const entry = record(p);
      if (!spend(entry.card, 1)) return false;
      built.set(p.personId, entry);
      return true;
    };
    const set = (card: PersonRecord, field: string, value: unknown) => {
      if (value === null || value === undefined || (Array.isArray(value) && !value.length)) return;
      if (spend(value, field.length + 4)) card[field] = value;
    };
    const linkNotes = (p: Person) => {
      for (const [r, ref] of built.get(p.personId)!.links) {
        if (notedLinks.has(r.relId)) continue;
        const nota = snippet(r.notes, 600);
        if (!spend(nota, 8)) continue;
        ref.nota = nota;
        notedLinks.add(r.relId);
      }
    };
    const notes = (p: Person, noteChars: number) => {
      const { card } = built.get(p.personId)!;
      const text = excerptAround(p.notes, terms, noteChars);
      if (!text || card.notas || text === card.extracto_de_notas) return;
      // Named for what it is: a cut note under `notas` was read as all there is, and the source it
      // left out was reported as missing.
      const field = text.startsWith('…') || text.endsWith('…') ? 'extracto_de_notas' : 'notas';
      const replaced = card.extracto_de_notas ? JSON.stringify(card.extracto_de_notas).length + 21 : 0;
      left += replaced;
      if (!spend(text, field.length + 4)) {
        left -= replaced;
        return;
      }
      delete card.extracto_de_notas;
      card[field] = text;
    };
    const lifeEvents = (p: Person) => {
      const { card } = built.get(p.personId)!;
      const own: Record<string, unknown>[] = [];
      for (const { personIds, brief, full: whole, ownerIsImplied } of eventRecords) {
        if (!personIds.has(p.personId)) continue;
        const full = ownerIsImplied ? facts({ ...whole, participantes: undefined }) : whole;
        if (!detailedEvents.has(brief.id) && spend(full, 1)) {
          detailedEvents.add(brief.id);
          own.push(full);
        } else if (spend(brief, 1)) own.push(brief);
      }
      if (own.length) {
        left -= 12;
        card.eventos = own;
      }
    };
    const detail = (p: Person, noteChars: number) => {
      const { card } = built.get(p.personId)!;
      const asked = relevantIds.has(p.personId);
      if (near.includes(p)) set(card, 'otros_parentescos', otherKin(p));
      linkNotes(p);
      notes(p, noteChars);
      if (asked) set(card, 'biografia', snippet(p.biography, Math.min(4_000, noteChars)));
      lifeEvents(p);
      // Verbatim quotes about the person, with the kind of source they come from.
      if (asked) set(card, 'evidencia', listEvidenceFor('person', p.personId).filter((ev) => ev.quote).slice(0, MAX_EVIDENCE)
        .map((ev) => facts({ cita: ev.quote, localizacion: ev.location, fuente: ev.sourceKind })));
    };

    const first = ranked.filter((p) => relevantIds.has(p.personId)).slice(0, MAX_NEAR_PERSONS);
    for (const p of first) if (open(p)) detail(p, Math.min(8_000, Math.floor(room / (2 * first.length))));
    const rest = ranked.slice(0, MAX_PERSONS).filter((p) => !built.has(p.personId));
    // Most of what is left goes to who is who in the tree, the rest to what is known of the closest.
    const reserved = left * 0.4;
    for (const p of rest) if (left > reserved) open(p);
    const opened = rest.filter((p) => built.has(p.personId));
    const close = opened.filter((p) => near.includes(p));
    const far = opened.filter((p) => !near.includes(p));
    // What answers a question that names nobody may be in anyone's notes, in other words than the
    // question's. So everyone has the gist of theirs before anyone far has the rest.
    for (const p of far) notes(p, NOTE_GIST);
    // Asked about nobody, the notes are the answer, and cut ones were reported as facts without a
    // source. Asked about someone, what else is known of the people around them comes first.
    if (!asked.length) for (const p of opened) notes(p, WHOLE_NOTE);
    for (const p of close) detail(p, WHOLE_NOTE);
    for (const p of far) lifeEvents(p);
    for (const p of far) linkNotes(p);
    for (const p of far) notes(p, WHOLE_NOTE);
    for (const p of rest) if (!built.has(p.personId)) open(p);
    return ranked.flatMap((p) => built.get(p.personId)?.card ?? []);
  };

  // Documents: the ones about the people asked, the ones that use the question's words, and the
  // semantically nearest ones.
  const candidates = new Map<string, { item: ArchiveItem; score: number }>();
  const consider = (item: ArchiveItem, score: number) => {
    const known = candidates.get(item.itemId);
    if (known) known.score += score;
    else candidates.set(item.itemId, { item, score });
  };
  for (const p of relevant) for (const item of listItemsForPerson(p.personId)) consider(item, asked.includes(p.personId) ? 3 : 2);
  for (const items of literalHits) for (const item of items) consider(item, 0.5);
  for (const item of similar) consider(item, 2);
  // Backfill with recent documents so an empty question still has material.
  if (candidates.size < 6) for (const item of listItems({}).slice(0, MAX_DOCUMENTS)) consider(item, 0);
  const pool = [...candidates.values()];
  const docScores = termScores(terms, pool.map(({ item }) => [item.title, item.source, item.description, item.extractedText?.slice(0, 40_000)].filter(Boolean).join(' ')));
  const rankedDocuments = pool
    .map(({ item, score }, index) => ({ item, score: score + docScores[index] + (item.extractedText || item.description ? 0.5 : 0) }))
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);
  const documents = rankedDocuments.slice(0, MAX_DOCUMENTS).map((item) => {
    const names = relevant.filter((p) => item.linkedPersons.some((lp) => lp.personId === p.personId)).flatMap((p) => nameTokens(p.displayName));
    return facts({
      titulo: item.title,
      tipo: item.docType,
      fuente: snippet(item.source, 300),
      datos: item.metadata && Object.keys(item.metadata).length ? item.metadata : undefined,
      personas: item.linkedPersons.map((lp) => refOf(lp.personId, lp.displayName)),
      parentesco_entre_ellos: kinshipAmong(item.linkedPersons.map((lp) => lp.personId)),
      descripcion: item.extractedText ? snippet(item.description, 400) : undefined,
      texto: excerptAround(item.extractedText ?? item.description, [...new Set([...names, ...terms])], DOC_SNIPPET),
    });
  });

  const parentescos_sugeridos = listOpenSuggestions()
    .slice(0, MAX_SUGGESTIONS)
    .map((s) => ({
      tipo: s.type,
      de: refOf(s.fromPerson, s.fromName),
      a: refOf(s.toPerson, s.toName),
      fuerza: s.strength,
      evidencia: s.evidence.filter((ev) => ev.quote).map((ev) => ({ cita: ev.quote, localizacion: ev.location, señal: ev.signal })),
    }));

  const relaciones_sociales = allSocialRelations().slice(0, 200).map((relation) => ({
    persona: relation.personName,
    persona_id: refById.get(relation.personId)?.id,
    contacto: relation.targetName,
    contacto_id: refById.get(relation.targetId)?.id,
    tipo_contacto: relation.targetKind,
    relacion: relation.role,
    notas: snippet(relation.notes, 400),
  }));

  // The supporting sections keep to their share; the records of the people take theirs plus
  // whatever those left over, and the closing lists what is left after them.
  let spare = 0;
  const share = <T>(portion: number, build: (room: number) => T[], extra = 0): T[] => {
    const room = maxChars * portion + extra;
    const kept = build(room);
    spare += Math.max(0, room - JSON.stringify(kept).length) - extra;
    return kept;
  };
  const section = <T>(entries: readonly T[], portion: number, extra = 0) => share(portion, (room) => fitting(entries, room), extra);
  // A small window cannot hold the records of every ancestor, so the table that names them all gets
  // more of it: a generation left out was answered with only the ancestors whose record fitted.
  const tables = maxChars < 60_000 ? 0.25 : 0.12;
  const supporting = {
    parentescos_de_las_personas_consultadas: share(tables, (room) => parentescos(room / Math.min(MAX_KINSHIP_TABLES, Math.max(1, relevant.length)))),
    relaciones_sociales: section(relaciones_sociales, 0.05),
    parentescos_sugeridos: section(parentescos_sugeridos, 0.04),
    // The archive's own pages give way to the notes when the question names nobody.
    documentos: section(documents, relevant.length ? 0.14 : 0.07),
  };
  const ordered = { ...supporting, personas: share((relevant.length ? 0.72 : 0.79) - tables, personRecords, spare) };
  // Events of nobody in particular, or of someone whose record had no room for them.
  const shownEvents = new Set(ordered.personas.flatMap((card) => (card.eventos ?? []).map((event) => event.id)));
  const eventos_sin_ficha = section(eventRecords.filter(({ brief }) => !shownEvents.has(brief.id)).map(({ full }) => full), 0.02, spare);
  // Whatever did not fit with its text is still named, so "which documents do I have?" is complete.
  const shown = new Set<unknown>(ordered.documentos);
  const unshown = rankedDocuments.filter((_, index) => !shown.has(documents[index])).slice(0, MAX_OTHER_DOCUMENTS);
  const sections = { ...ordered, eventos_sin_ficha, otros_documentos: section(unshown.map((item) => item.title), 0.03, spare) };

  return {
    resumen: {
      personas: persons.length,
      personas_incluidas: sections.personas.length,
      eventos: events.length,
      documentos: sections.documentos.length,
      relaciones_sociales: sections.relaciones_sociales.length,
      parentescos_sugeridos: sections.parentescos_sugeridos.length,
    },
    persona_central: focusPerson ? refById.get(focusPerson.personId)! : null,
    ...sections,
  };
}
