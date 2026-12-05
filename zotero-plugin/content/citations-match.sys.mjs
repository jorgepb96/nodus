// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Smart Citations: the local bibliographic index and the matcher. Pure: the service feeds
// it plain records built from Zotero items, so the tests run it in Node.
//
// Precision comes first. A match is accepted on its own only with evidence that names one
// work (an identifier, or the title with the author and a compatible year). Surname and
// year alone never link: they make a candidate the reader has to confirm.

import { fold, normWords, titleTokens, mainTitle, surnameKey, surnameKeys, normDOI, normISBN, yearOf } from "./citations-text.sys.mjs";

export const LEVEL = { CONFIRMED: "confirmed", CANDIDATE: "candidate", AMBIGUOUS: "ambiguous", NONE: "none" };

const CREATOR_ROLES = new Set(["author", "editor", "seriesEditor", "bookAuthor", "contributor", "translator", "director", "interviewee", "cartographer", "artist", "inventor", "programmer", "presenter", "sponsor", "podcaster", "performer", "composer", "wordsBy", "castMember", "guest", "producer", "scriptwriter", "recipient", "reviewedAuthor", "attorneyAgent", "counsel", "commenter"]);

function extraField(extra, name) {
  const m = new RegExp("^\\s*" + name + "\\s*:\\s*(.+)$", "im").exec(String(extra || ""));
  return m ? m[1].trim() : "";
}

/** Plain index record from item fields (the service reads them from Zotero). */
export function makeRecord(fields) {
  const creators = (fields.creators || []).filter((c) => !c.creatorType || CREATOR_ROLES.has(c.creatorType));
  const surnames = [];
  const authorKeys = new Set();
  for (const c of creators) {
    const last = c.lastName || (c.name ? String(c.name).trim().split(/\s+/).pop() : "");
    const key = surnameKey(last);
    if (!key) continue;
    surnames.push(key);
    for (const k of surnameKeys(c.lastName || c.name)) authorKeys.add(k);
    if (c.name && !c.lastName) {
      // Single-field names: institutions ("World Health Organization") are cited whole.
      authorKeys.add(normWords(c.name).replace(/\s+/g, ""));
    }
  }
  const title = String(fields.title || "").trim();
  const titleN = normWords(title);
  const mainN = normWords(mainTitle(title));
  const shortN = normWords(fields.shortTitle || "");
  const dois = new Set();
  for (const v of [fields.DOI, extraField(fields.extra, "DOI")]) { const d = normDOI(v); if (d) dois.add(d); }
  const isbns = new Set();
  for (const part of String(fields.ISBN || "").split(/[\s,;]+/)) { const n = normISBN(part); if (n) isbns.add(n); }
  const container = fields.publicationTitle || fields.bookTitle || fields.proceedingsTitle || fields.websiteTitle || fields.seriesTitle || "";
  const origYear = yearOf(extraField(fields.extra, "original-date") || extraField(fields.extra, "Original Date"));
  return {
    id: fields.id, libraryID: fields.libraryID, key: fields.key, itemType: fields.itemType || "",
    title, titleN, mainN, shortN, tokens: titleTokens(title),
    surnames, firstSurname: surnames[0] || "", authorKeys: [...authorKeys],
    creatorCount: creators.length,
    year: yearOf(fields.date || fields.year), origYear,
    dois: [...dois], isbns: [...isbns],
    container, containerN: normWords(container), publisherN: normWords(fields.publisher || ""),
    volume: String(fields.volume || "").trim(), issue: String(fields.issue || "").trim(),
    pages: String(fields.pages || "").replace(/\s+/g, ""), edition: String(fields.edition || "").trim(),
    dateAdded: fields.dateAdded || "",
  };
}

const add = (map, key, rec) => { if (!key) return; let s = map.get(key); if (!s) map.set(key, (s = new Set())); s.add(rec); };
const del = (map, key, rec) => { const s = map.get(key); if (s) { s.delete(rec); if (!s.size) map.delete(key); } };

/** In-memory index over records of one or more libraries, updated item by item. */
export class LibraryIndex {
  constructor() {
    this.records = new Map();
    this.byDOI = new Map(); this.byISBN = new Map(); this.bySurname = new Map(); this.byToken = new Map(); this.byTitle = new Map();
    this.revision = 0;
  }
  get size() { return this.records.size; }
  _keys(rec) {
    return {
      doi: rec.dois, isbn: rec.isbns, surname: rec.authorKeys,
      // Two rarest-looking tokens are enough to find a title without a surname.
      token: [...new Set(rec.tokens.filter((t) => t.length > 3))].sort((a, b) => b.length - a.length).slice(0, 3),
      title: [rec.titleN, rec.mainN, rec.shortN].filter((t) => t && t.length > 3),
    };
  }
  put(rec) {
    if (!rec || rec.id == null) return;
    this.remove(rec.id);
    this.records.set(rec.id, rec);
    const k = this._keys(rec);
    k.doi.forEach((x) => add(this.byDOI, x, rec));
    k.isbn.forEach((x) => add(this.byISBN, x, rec));
    k.surname.forEach((x) => add(this.bySurname, x, rec));
    k.token.forEach((x) => add(this.byToken, x, rec));
    k.title.forEach((x) => add(this.byTitle, x, rec));
    this.revision++;
  }
  remove(id) {
    const rec = this.records.get(id);
    if (!rec) return;
    const k = this._keys(rec);
    k.doi.forEach((x) => del(this.byDOI, x, rec));
    k.isbn.forEach((x) => del(this.byISBN, x, rec));
    k.surname.forEach((x) => del(this.bySurname, x, rec));
    k.token.forEach((x) => del(this.byToken, x, rec));
    k.title.forEach((x) => del(this.byTitle, x, rec));
    this.records.delete(id);
    this.revision++;
  }
  removeLibrary(libraryID) {
    for (const rec of [...this.records.values()]) if (rec.libraryID === libraryID) this.remove(rec.id);
  }
  get(id) { return this.records.get(id) || null; }
}

// ───────────────────────────────────────────────────────────── evidence

const wordHay = (text) => " " + normWords(text) + " ";
function containsWords(hay, needle) { return needle && hay.includes(" " + needle + " "); }

/** Token similarity (Dice) of two titles. */
export function titleSimilarity(a, b) {
  const x = titleTokens(a), y = titleTokens(b);
  if (!x.length || !y.length) return 0;
  const ys = new Map();
  for (const t of y) ys.set(t, (ys.get(t) || 0) + 1);
  let common = 0;
  for (const t of x) { const n = ys.get(t); if (n) { common++; ys.set(t, n - 1); } }
  return (2 * common) / (x.length + y.length);
}

function pagesOverlap(a, b) {
  const range = (s) => { const m = /^(\d+)(?:[-–](\d+))?$/.exec(String(s || "")); if (!m) return null; const x = Number(m[1]); let y = m[2] ? Number(m[2]) : x; if (m[2] && m[2].length < m[1].length) y = Number(m[1].slice(0, m[1].length - m[2].length) + m[2]); return [x, y]; };
  const p = range(a), q = range(b);
  return !!(p && q && p[0] === q[0]);
}

/**
 * What a parsed reference and a record have in common. `hay` is the reference text as
 * words, so a title or a journal is found whatever the citation style puts around it.
 */
export function evidence(ref, rec, hay = wordHay(ref.raw)) {
  const e = { score: 0, why: [] };
  const sig = (s) => titleTokens(s).length;
  if (ref.doi && rec.dois.length) {
    if (rec.dois.includes(ref.doi)) { e.doi = true; e.why.push("doi"); } else e.doiConflict = true;
  }
  if (ref.isbns?.length && rec.isbns.length) {
    if (ref.isbns.some((i) => rec.isbns.includes(i))) { e.isbn = true; e.why.push("isbn"); } else e.isbnConflict = true;
  }
  // Title: the record's full or main title inside the reference text, or close to the
  // parsed title.
  if (rec.titleN && sig(rec.title) >= 2 && rec.titleN.length >= 10 && containsWords(hay, rec.titleN)) { e.title = "full"; e.why.push("title"); }
  else if (rec.mainN && rec.mainN !== rec.titleN && sig(rec.mainN) >= 3 && rec.mainN.length >= 14 && containsWords(hay, rec.mainN)) { e.title = "main"; e.why.push("title"); }
  else if (ref.title && sig(ref.title) >= 3) {
    const sim = Math.max(titleSimilarity(ref.title, rec.title), rec.mainN !== rec.titleN ? titleSimilarity(ref.title, rec.mainN) : 0);
    if (sim >= 0.9) { e.title = "close"; e.why.push("title~"); }
    else if (sim >= 0.7) { e.title = "partial"; e.titleSim = sim; }
  } else if (rec.shortN && sig(rec.shortN) >= 2 && containsWords(hay, rec.shortN)) { e.title = "short"; }
  // A short library title inside a longer, different parsed title ("Social theory" in
  // "Social theory and the city") is not the same title.
  if ((e.title === "full" || e.title === "main") && ref.title && sig(ref.title) >= 2) {
    const sim = Math.max(titleSimilarity(ref.title, rec.title), titleSimilarity(mainTitle(ref.title), rec.mainN));
    if (sim < 0.75) { e.title = "partial"; e.titleSim = sim; e.why = e.why.filter((w) => w !== "title"); }
  }
  e.titleWords = sig(rec.title);
  e.refTitleWords = ref.title ? sig(ref.title) : 0;
  // Authors: the record's first author among the reference's names, or any author.
  const names = new Set(ref.authors || []);
  if (rec.firstSurname && (names.has(rec.firstSurname) || rec.authorKeys.some((k) => names.has(k) && surnameKey(k) === rec.firstSurname))) { e.author = "first"; e.why.push("author"); }
  else if (rec.authorKeys.some((k) => names.has(k))) { e.author = "other"; e.why.push("author"); }
  else if (!rec.surnames.length) e.author = "none";
  // Year: equal, equal to the original date, or different (another edition or a reprint).
  if (ref.year && rec.year) {
    if (ref.year === rec.year) { e.year = "same"; e.why.push("year"); }
    else if (rec.origYear && ref.year === rec.origYear) { e.year = "original"; e.why.push("year"); }
    else e.year = "differs";
  }
  if (rec.containerN && rec.containerN.length >= 6 && containsWords(hay, rec.containerN)) { e.container = true; e.why.push("container"); }
  if (rec.volume && ref.volume && rec.volume === ref.volume) { e.volume = true; e.why.push("volume"); }
  if (rec.pages && ref.pages && pagesOverlap(rec.pages, ref.pages)) { e.pages = true; e.why.push("pages"); }
  if (rec.publisherN && rec.publisherN.length >= 4 && containsWords(hay, rec.publisherN)) { e.publisher = true; }
  return e;
}

/** Confidence of one record for one reference: confirmed, candidate or none. */
export function judge(e) {
  const conflict = e.doiConflict || e.isbnConflict;
  if (e.doi || e.isbn) return LEVEL.CONFIRMED;
  const strongTitle = e.title === "full" || e.title === "main" || e.title === "close";
  if (strongTitle && (e.author === "first" || e.author === "other") && e.year !== "differs" && !conflict) return LEVEL.CONFIRMED;
  // No creators in the library (reports, anonymous works): a long title and the year.
  if (e.title === "full" && e.author === "none" && e.titleWords >= 4 && e.year === "same" && !conflict) return LEVEL.CONFIRMED;
  if (e.author === "first" && e.year === "same" && e.container && (e.volume || e.pages) && !conflict) return LEVEL.CONFIRMED;
  if (strongTitle && e.author) return LEVEL.CANDIDATE; // another edition, year or version
  if (strongTitle && e.year === "same") return LEVEL.CANDIDATE;
  if (e.title === "partial" && e.author && e.year === "same") return LEVEL.CANDIDATE;
  if (e.title === "short" && e.author === "first") return LEVEL.CANDIDATE;
  // Same author and year, but the reference names a title of its own and the item's title
  // is nowhere in it: another work by that author, not a candidate.
  if (e.author === "first" && e.year === "same" && !(e.refTitleWords >= 3 && e.titleWords >= 2 && !e.title)) return LEVEL.CANDIDATE;
  return LEVEL.NONE;
}

const RANK = (e) => (e.doi ? 100 : 0) + (e.isbn ? 90 : 0) + ({ full: 40, main: 32, close: 28, partial: 12, short: 10 }[e.title] || 0)
  + ({ first: 20, other: 10 }[e.author] || 0) + ({ same: 15, original: 10 }[e.year] || 0)
  + (e.container ? 8 : 0) + (e.volume ? 5 : 0) + (e.pages ? 6 : 0) + (e.publisher ? 4 : 0)
  - (e.year === "differs" ? 15 : 0) - (e.doiConflict ? 40 : 0) - (e.isbnConflict ? 20 : 0);

/** The same work entered twice: equal DOI, or equal title, first author and year. */
function sameWork(a, b) {
  if (a.dois.some((d) => b.dois.includes(d))) return true;
  if (a.isbns.some((d) => b.isbns.includes(d))) return true;
  return !!(a.titleN && a.titleN === b.titleN && a.firstSurname === b.firstSurname && a.year === b.year && a.itemType === b.itemType);
}

function candidatesFor(index, ref) {
  const set = new Set();
  if (ref.doi) for (const r of index.byDOI.get(ref.doi) || []) set.add(r);
  for (const i of ref.isbns || []) for (const r of index.byISBN.get(i) || []) set.add(r);
  for (const n of ref.authors || []) for (const r of index.bySurname.get(n) || []) set.add(r);
  // Without a surname (institutions, anonymous works): exact titles and rare title words.
  if (ref.title) {
    for (const r of index.byTitle.get(normWords(ref.title)) || []) set.add(r);
    for (const r of index.byTitle.get(normWords(mainTitle(ref.title))) || []) set.add(r);
  }
  if (set.size < 400 && (!ref.authors || !ref.authors.length) && ref.title) {
    const tokens = titleTokens(ref.title).filter((t) => t.length > 3).sort((a, b) => b.length - a.length).slice(0, 2);
    for (const t of tokens) for (const r of index.byToken.get(t) || []) set.add(r);
  }
  return set;
}

/**
 * Matches a parsed reference against the index. Returns
 * {level, record?, candidates: [{record, level, evidence}], duplicates: [records]}.
 * `prefer` is a record id the reader confirmed for this reference before.
 */
export function matchReference(index, ref) {
  const hay = wordHay(ref.raw);
  const scored = [];
  for (const rec of candidatesFor(index, ref)) {
    const e = evidence(ref, rec, hay);
    const level = judge(e);
    if (level === LEVEL.NONE) continue;
    scored.push({ record: rec, level, evidence: e, rank: RANK(e) });
  }
  scored.sort((a, b) => b.rank - a.rank || String(a.record.dateAdded).localeCompare(String(b.record.dateAdded)) || a.record.id - b.record.id);
  const confirmed = scored.filter((s) => s.level === LEVEL.CONFIRMED);
  if (confirmed.length) {
    const best = confirmed[0];
    const rivals = confirmed.slice(1).filter((s) => !sameWork(s.record, best.record));
    const duplicates = confirmed.slice(1).filter((s) => sameWork(s.record, best.record)).map((s) => s.record);
    if (!rivals.length) return { level: LEVEL.CONFIRMED, record: best.record, evidence: best.evidence, candidates: scored.slice(0, 6), duplicates };
    // Two different works both fit: an identifier, or a clearly better fit, decides;
    // otherwise the reader chooses (editions and translations of one title end up here).
    const gap = best.rank - rivals[0].rank;
    if ((best.evidence.doi || best.evidence.isbn) && !(rivals[0].evidence.doi || rivals[0].evidence.isbn)) return { level: LEVEL.CONFIRMED, record: best.record, evidence: best.evidence, candidates: scored.slice(0, 6), duplicates };
    if (gap >= 15 && best.evidence.year === "same" && rivals[0].evidence.year !== "same") return { level: LEVEL.CONFIRMED, record: best.record, evidence: best.evidence, candidates: scored.slice(0, 6), duplicates };
    return { level: LEVEL.AMBIGUOUS, candidates: scored.slice(0, 6), duplicates: [] };
  }
  if (scored.length === 1) return { level: LEVEL.CANDIDATE, candidates: scored, duplicates: [] };
  if (scored.length > 1) {
    // Several entries of the same work are one candidate.
    if (scored.every((s) => sameWork(s.record, scored[0].record))) return { level: LEVEL.CANDIDATE, candidates: [scored[0]], duplicates: scored.slice(1).map((s) => s.record) };
    return { level: LEVEL.AMBIGUOUS, candidates: scored.slice(0, 6), duplicates: [] };
  }
  return { level: LEVEL.NONE, candidates: [], duplicates: [] };
}

/**
 * An author-year citation with no reference list behind it: only candidates. A unique
 * surname + year is still a guess (homonyms, editions), so it is never confirmed here.
 */
export function matchAuthorYear(index, cite) {
  const first = cite.names?.[0];
  if (!first) return { level: LEVEL.NONE, candidates: [], duplicates: [] };
  const year = yearOf(cite.year);
  const out = [];
  for (const rec of index.bySurname.get(first) || []) {
    if (rec.firstSurname !== first && !rec.authorKeys.includes(first)) continue;
    if (!year || (rec.year !== year && rec.origYear !== year)) continue;
    if (cite.names.length > 1 && !cite.etAl && !cite.names.slice(1).every((n) => rec.authorKeys.includes(n))) continue;
    if (cite.etAl && rec.creatorCount < 2) continue;
    const e = { author: rec.firstSurname === first ? "first" : "other", year: rec.year === year ? "same" : "original", why: ["author", "year"] };
    out.push({ record: rec, level: LEVEL.CANDIDATE, evidence: e, rank: RANK(e) });
  }
  out.sort((a, b) => b.rank - a.rank || a.record.id - b.record.id);
  if (!out.length) return { level: LEVEL.NONE, candidates: [], duplicates: [] };
  if (out.length === 1 || out.every((s) => sameWork(s.record, out[0].record))) return { level: LEVEL.CANDIDATE, candidates: [out[0]], duplicates: out.slice(1).map((s) => s.record) };
  return { level: LEVEL.AMBIGUOUS, candidates: out.slice(0, 6), duplicates: [] };
}

/** Free-text library search (the "Search the library" box of a gray reference). */
export function searchIndex(index, query, limit = 8) {
  const words = titleTokens(query);
  const names = new Set(normWords(query).split(" ").filter(Boolean));
  if (!words.length && !names.size) return [];
  const pool = new Set();
  for (const n of names) for (const r of index.bySurname.get(n) || []) pool.add(r);
  for (const t of words) for (const r of index.byToken.get(t) || []) pool.add(r);
  for (const r of index.byTitle.get(normWords(query)) || []) pool.add(r);
  if (pool.size < 50) for (const r of index.records.values()) { if (words.every((w) => r.titleN.includes(w))) pool.add(r); if (pool.size > 400) break; }
  const year = yearOf(query);
  return [...pool].map((r) => {
    const tw = new Set(r.tokens);
    let s = words.filter((w) => tw.has(w)).length * 3 + [...names].filter((n) => r.authorKeys.includes(n)).length * 4;
    if (year && r.year === year) s += 3;
    return { record: r, score: s };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.record.id - b.record.id).slice(0, limit).map((x) => x.record);
}

export { fold };
