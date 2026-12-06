// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Smart Citations: one document analysed. From the reader's pages (characters, and the
// citation/reference overlays Zotero's own reader already found) to a list of references
// and of marks (the places in the text that cite them). Pure and JSON-serialisable, so
// the result is cached per file and the library state is applied on top of it later.

import {
  ENGINE_VERSION, layoutPage, markRunningLines, joinLines, spansOf, sectionHeading, splitEntries, noteStart,
  parseReference, referenceStrength, findCitations, findIdentifiers, classifyNote, noteSegments,
  citedPages, shortForm, isSuperscript, titleTokens, normWords, yearOf,
} from "./citations-text.sys.mjs";

export { ENGINE_VERSION };

// ───────────────────────────────────────────────────────────── geometry

const norm = (r) => [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];

/** Rectangles of chars[start..end] per line (the reader's own getRangeRects, horizontal text). */
export function rangeRects(chars, start, end) {
  const rects = [];
  let runStart = start;
  for (let i = start; i <= end; i++) {
    const ch = chars[i];
    if (!ch) break;
    if (ch.lineBreakAfter || i === end) {
      const a = chars[runStart], b = chars[i];
      const ra = norm(a.rect), rb = norm(b.rect), ia = norm(a.inlineRect || a.rect);
      rects.push([+ra[0].toFixed(2), +ia[1].toFixed(2), +rb[2].toFixed(2), +ia[3].toFixed(2)]);
      runStart = i + 1;
    }
  }
  return rects;
}

function spanRects(pages, spans) {
  const byPage = new Map();
  for (const s of spans) {
    const chars = pages[s.pageIndex]?.chars;
    if (!chars) continue;
    const list = byPage.get(s.pageIndex) || [];
    list.push(...rangeRects(chars, s.start, s.end));
    byPage.set(s.pageIndex, list);
  }
  return [...byPage].map(([pageIndex, rects]) => ({ pageIndex, rects }));
}

const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const inside = (r, outer, pad = 2) => r[0] >= outer[0] - pad && r[2] <= outer[2] + pad && r[1] >= outer[1] - pad && r[3] <= outer[3] + pad;
const pointIn = (x, y, r, pad = 3) => x >= r[0] - pad && x <= r[2] + pad && y >= r[1] - pad && y <= r[3] + pad;

// ───────────────────────────────────────────────────────────── analysis

function makeIds() {
  let ref = 0, mark = 0;
  return { ref: () => "r" + (++ref), mark: () => "m" + (++mark) };
}

/**
 * pages: [{pageIndex, chars, viewBox, overlays?}] in page order (any subset; pages missing
 * are skipped). Returns {version, analyzable, refs, marks, stats}.
 */
export function analyzeDocument(pages, { detect = {} } = {}) {
  const want = { body: true, notes: true, endnotes: true, bibliography: true, abbreviated: true, ...detect };
  const ids = makeIds();
  const byIndex = [];
  for (const p of pages) if (p && p.chars) byIndex[p.pageIndex] = p;
  const list = byIndex.filter(Boolean);
  const charCount = list.reduce((n, p) => n + p.chars.length, 0);
  const stats = { pages: list.length, chars: charCount, bibEntries: 0, notes: 0, citations: 0, native: 0 };
  if (!list.length || charCount < Math.max(120, list.length * 25)) {
    return { version: ENGINE_VERSION, analyzable: false, refs: [], marks: [], stats };
  }
  const layouts = list.map(layoutPage);
  markRunningLines(layouts);

  // 1. Body lines, sections and page notes, in reading order.
  const body = [];
  const sections = [];
  const footnotes = [];
  let section = null;
  let lastNote = null;
  for (const lay of layouts) {
    for (const line of lay.lines) {
      if (lay.furniture.has(line)) continue;
      if (lay.noteLines.has(line)) {
        let start = noteStart(line);
        // On the same page notes go up one by one: "38 (2016), pp. 389-414" under note 22 is
        // that note going on, not note 38.
        const inStep = start && lastNote && start.n > lastNote.n && start.n <= lastNote.n + 3;
        if (start && lastNote && lastNote.pageIndex === lay.pageIndex && !inStep) start = null;
        // A year opening a line ("1944. …") is a note only when the numbering has got there.
        if (start && start.n >= 1500 && !inStep) start = null;
        if (start) {
          lastNote = { n: start.n, pageIndex: lay.pageIndex, lines: [line], skip: start.length, kind: "footnote" };
          footnotes.push(lastNote);
        } else if (lastNote) lastNote.lines.push(line); // continued from the line (or page) before
        continue;
      }
      const head = sectionHeading(line, lay.body);
      if (head === "bib" || head === "notes") {
        section = { kind: head, lines: [], at: body.length, pageIndex: lay.pageIndex };
        sections.push(section);
        continue;
      }
      if (section && (head === "other" || (line.fontSize > lay.body * 1.18 && line.text.trim().length < 80 && !noteStart(line)))) section = null;
      if (section) section.lines.push(line);
      else body.push(line);
    }
  }

  const refs = [];
  const marks = [];
  const addRef = (origin, parsed, spans, extra = {}) => {
    const ref = { id: ids.ref(), origin, text: parsed.raw, parsed, strength: referenceStrength(parsed), places: spanRects(byIndex, spans), ...extra };
    refs.push(ref);
    return ref;
  };
  const addMark = (kind, spans, extra = {}) => {
    const places = spanRects(byIndex, spans);
    if (!places.length) return null;
    const mark = { id: ids.mark(), kind, places, refs: [], ...extra };
    marks.push(mark);
    return mark;
  };

  // 2. Bibliographies and endnotes.
  const bibRefs = [];
  const endnoteSections = [];
  sections.forEach((sec, si) => {
    if (sec.kind === "bib" && want.bibliography) {
      const entries = splitEntries(sec.lines).map((entry) => ({ entry, parsed: parseReference(entry.text, entry.stream, entry.offset + (entry.stream.text.length - entry.stream.text.trimStart().length)) }));
      // What runs on after the last real reference is back matter (author notes, statements).
      while (entries.length > 1 && referenceStrength(entries[entries.length - 1].parsed) === "weak") entries.pop();
      let prevAuthors = null;
      for (const { entry, parsed } of entries) {
        // "——." or "—Title": the authors of the entry before.
        if (/^[—―–_-]/.test(entry.text) && prevAuthors && prevAuthors.authors.length) {
          parsed.authors = [...prevAuthors.authors];
          parsed.authorText = prevAuthors.authorText;
          parsed.etAl = prevAuthors.etAl;
        }
        if (parsed.authors.length) prevAuthors = parsed;
        const spans = spansOf(entry.stream, entry.offset, entry.stream.text.length);
        const ref = addRef("bib", parsed, spans, { index: entry.index || null, section: si, at: sec.at });
        bibRefs.push(ref);
        addMark("bib", spans, { refs: [ref.id], self: true });
      }
    } else if (sec.kind === "notes" && want.endnotes) {
      const notes = splitEntries(sec.lines, { notes: true }).filter((e) => e.index).map((e) => ({ n: e.index, stream: e.stream, offset: e.offset, kind: "endnote", section: si, at: sec.at, places: spanRects(byIndex, spansOf(e.stream, 0, e.stream.text.length)) }));
      endnoteSections.push({ at: sec.at, notes });
    }
  });
  stats.bibEntries = bibRefs.length;

  // 3. Notes (foot and end): references, ibid., op. cit., short forms.
  const allNotes = [];
  if (want.notes) for (const fn of footnotes) {
    const stream = joinLines(fn.lines);
    allNotes.push({ n: fn.n, pageIndex: fn.pageIndex, stream, offset: fn.skip, kind: "footnote" });
  }
  for (const sec of endnoteSections) for (const n of sec.notes) allNotes.push(n);
  stats.notes = allNotes.length;
  let previous = null; // the last note reference, for ibid.
  const noteRefs = [];
  for (const note of allNotes) {
    const text = note.stream.text.slice(note.offset);
    note.refs = [];
    const kind = classifyNote(text);
    if (kind.kind === "ibid") {
      if (want.abbreviated && previous) {
        const end = note.offset + kind.length;
        const spans = spansOf(note.stream, note.offset, end);
        const mark = addMark("ibid", spans, { refs: [previous.id], pages: kind.pages, via: "ibid" });
        if (mark) note.refs.push(previous.id);
      }
      continue;
    }
    if (kind.kind === "opcit") {
      if (want.abbreviated && kind.names.length) {
        const target = [...noteRefs].reverse().find((r) => r.parsed.authors.includes(kind.names[0]));
        if (target) {
          const spans = spansOf(note.stream, note.offset, note.offset + kind.to);
          if (addMark("opcit", spans, { refs: [target.id], pages: kind.pages, via: "opcit" })) { note.refs.push(target.id); previous = target; }
        }
      }
      continue;
    }
    for (const seg of noteSegments(text)) {
      const from = note.offset + seg.from;
      const segKind = classifyNote(seg.text.replace(/^(?:y|and|e|und|et)\s+/i, ""));
      if (segKind.kind === "opcit" && want.abbreviated && segKind.names.length) {
        const target = [...noteRefs].reverse().find((r) => r.parsed.authors.includes(segKind.names[0]));
        if (target) {
          const lead = seg.text.length - seg.text.replace(/^(?:y|and|e|und|et)\s+/i, "").length;
          if (addMark("opcit", spansOf(note.stream, from + lead, from + lead + segKind.to), { refs: [target.id], pages: segKind.pages, via: "opcit" })) note.refs.push(target.id);
        }
        continue;
      }
      const parsed = parseReference(seg.text, note.stream, from);
      const strength = referenceStrength(parsed);
      if (strength === "identifier" || strength === "full") {
        // The underline stops after the year or the page cited; a note may go on with comments.
        const yearEnd = parsed.yearAt != null ? parsed.yearAt + 4 : -1;
        const pages = citedPages(seg.text);
        let end = seg.text.length;
        if (yearEnd > 0 && yearEnd < seg.text.length - 40) {
          const tail = /^[a-z]?\)?(?:[,:]\s*(?:pp?\.|págs?\.|pág\.)?\s*\d+(?:\s*[-–]\s*\d+)?)?\)?\.?/u.exec(seg.text.slice(yearEnd));
          end = yearEnd + (tail ? tail[0].length : 0);
        }
        const spans = spansOf(note.stream, from, from + end);
        const ref = addRef("note", parsed, spans, { note: note.n });
        noteRefs.push(ref);
        note.refs.push(ref.id);
        addMark("note", spans, { refs: [ref.id], self: true, pages });
        previous = ref;
        continue;
      }
      if (want.abbreviated) {
        const sf = shortForm(seg.text);
        if (sf) {
          const pool = [...noteRefs].reverse().concat(bibRefs);
          const hit = pool.filter((r) => r.parsed.authors.includes(sf.names[0]) && sf.words.every((w) => titleTokens(r.parsed.title).includes(w)));
          const unique = [...new Map(hit.map((r) => [normWords(r.parsed.title) + "|" + r.parsed.year, r])).values()];
          if (unique.length === 1) {
            const spans = spansOf(note.stream, from, from + seg.text.length);
            if (addMark("short", spans, { refs: [unique[0].id], pages: sf.pages, via: "short" })) { note.refs.push(unique[0].id); previous = unique[0]; }
          }
        }
      }
    }
  }

  // 4. Identifiers anywhere outside reference entries (body and notes).
  const bodyStream = joinLines(body);
  const identifierMark = (stream, id) => {
    const spans = spansOf(stream, id.from, id.to);
    const parsed = parseReference(id.kind === "doi" ? "doi:" + id.doi : "ISBN " + id.isbn);
    const ref = addRef(id.kind, parsed, spans);
    addMark(id.kind, spans, { refs: [ref.id], self: true });
  };
  for (const id of findIdentifiers(bodyStream.text)) identifierMark(bodyStream, id);

  // 5. Body citations.
  const refsByIndex = new Map();
  for (const r of bibRefs) if (r.index) { if (!refsByIndex.has(r.index)) refsByIndex.set(r.index, r); }
  const bibAuthors = new Set(bibRefs.flatMap((r) => r.parsed.authors));
  const docRefs = bibRefs.concat(noteRefs);
  if (want.body) for (const c of findCitations(bodyStream.text)) {
    const spans = spansOf(bodyStream, c.from, c.to);
    if (c.kind === "numeric") {
      const targets = c.numbers.map((n) => refsByIndex.get(n)).filter(Boolean);
      if (!targets.length || targets.length !== c.numbers.length) continue;
      addMark("numeric", spans, { refs: targets.map((r) => r.id), numbers: c.numbers });
      continue;
    }
    const year = yearOf(c.year);
    const suffix = (/[a-z]$/.exec(c.year) || [""])[0];
    const pool = docRefs.filter((r) => r.parsed.authors.length && r.parsed.authors.includes(c.names[0]) && (!year || r.parsed.year === year) && (!suffix || !r.parsed.yearSuffix || r.parsed.yearSuffix === suffix));
    let hits = pool.filter((r) => r.parsed.authors[0] === c.names[0]);
    if (!hits.length) hits = pool;
    if (c.names.length > 1 && !c.etAl) { const strict = hits.filter((r) => c.names.slice(1).every((n) => r.parsed.authors.includes(n))); if (strict.length) hits = strict; }
    if (hits.length > 1 && suffix) { const exact = hits.filter((r) => r.parsed.yearSuffix === suffix); if (exact.length) hits = exact; }
    // The same entry in several chapter bibliographies (or in a note and the bibliography).
    const distinct = [...new Map(hits.map((r) => [normWords(r.parsed.title || r.text).slice(0, 80) + "|" + r.parsed.year, r])).values()];
    if (distinct.length === 1) {
      addMark("cite", spans, { refs: [distinct[0].id], pages: c.pages, cite: { names: c.names, year: c.year, etAl: c.etAl } });
    } else if (distinct.length > 1) {
      addMark("cite", spans, { refs: distinct.slice(0, 6).map((r) => r.id), pages: c.pages, ambiguous: true, cite: { names: c.names, year: c.year, etAl: c.etAl } });
    } else if (!bibRefs.length || !bibAuthors.has(c.names[0]) && !noteRefs.length) {
      // No reference list to resolve it: the library may still offer candidates.
      if (!bibRefs.length) addMark("cite", spans, { refs: [], pages: c.pages, cite: { names: c.names, year: c.year, etAl: c.etAl }, unresolved: true });
    }
  }
  stats.citations = marks.filter((m) => m.kind === "cite" || m.kind === "numeric").length;

  // 6. Note calls in superscript.
  if (want.notes || want.endnotes || want.body) {
    const notesByPage = new Map();
    for (const n of allNotes) if (n.kind === "footnote") { const k = n.pageIndex + ":" + n.n; if (!notesByPage.has(k)) notesByPage.set(k, n); }
    for (let li = 0; li < body.length; li++) {
      const line = body[li];
      const chars = byIndex[line.pageIndex].chars;
      let i = line.from;
      while (i <= line.to) {
        const ch = chars[i];
        if (ch && /\d/.test(ch.c) && isSuperscript(ch, line) && i > line.from) {
          let j = i;
          while (j + 1 <= line.to && /\d/.test(chars[j + 1].c) && isSuperscript(chars[j + 1], line)) j++;
          const n = Number(chars.slice(i, j + 1).map((x) => x.c).join(""));
          let target = null;
          const fn = notesByPage.get(line.pageIndex + ":" + n) || notesByPage.get((line.pageIndex + 1) + ":" + n);
          if (fn) target = fn;
          else {
            const after = endnoteSections.find((s) => s.at >= li && s.notes.some((x) => x.n === n)) || endnoteSections.find((s) => s.notes.some((x) => x.n === n));
            if (after) target = after.notes.find((x) => x.n === n);
          }
          const spans = [{ pageIndex: line.pageIndex, start: i, end: j }];
          if (target && target.refs && target.refs.length) addMark("call", spans, { refs: [...new Set(target.refs)], note: n });
          else if (!target && refsByIndex.has(n)) addMark("call", spans, { refs: [refsByIndex.get(n).id], note: n, numbered: true });
          i = j + 1;
          continue;
        }
        i++;
      }
    }
  }

  // 7. What the reader itself found: citation overlays tied to reference entries, and
  // internal links that point into a reference entry.
  const nativeBib = new Map();
  const hitPlaces = (places, pos) => {
    const r0 = norm(pos.rects[0]);
    const cx = (r0[0] + r0[2]) / 2, cy = (r0[1] + r0[3]) / 2;
    return places.some((pl) => pl.pageIndex === pos.pageIndex && pl.rects.some((rr) => pointIn(cx, cy, rr) || overlaps(rr, r0)));
  };
  const refForPosition = (pos) => {
    if (!pos?.rects?.length) return null;
    for (const r of bibRefs) if (hitPlaces(r.places, pos)) return r;
    return null;
  };
  // Zotero's extractor also reads endnotes as a reference list; ours already has them.
  const endnoteAt = (pos) => {
    if (!pos?.rects?.length) return null;
    for (const sec of endnoteSections) for (const n of sec.notes) if (hitPlaces(n.places, pos)) return n;
    return null;
  };
  const markAt = (pageIndex, rect) => marks.find((m) => !m.self && m.places.some((p) => p.pageIndex === pageIndex && p.rects.some((r) => overlaps(norm(r), rect))));
  for (const p of list) {
    for (const ov of p.overlays || []) {
      if (ov.type === "citation" && Array.isArray(ov.references) && ov.position?.rects?.length) {
        stats.native++;
        const targets = [];
        for (const nr of ov.references) {
          const en = endnoteAt(nr.position);
          if (en) { for (const id of en.refs || []) { const r = refs.find((x) => x.id === id); if (r) targets.push(r); } continue; }
          let ref = refForPosition(nr.position);
          if (!ref && want.bibliography && nr.text) {
            const key = nr.position ? nr.position.pageIndex + ":" + nr.position.rects?.[0]?.map((v) => Math.round(v)).join(",") : nr.text;
            ref = nativeBib.get(key);
            if (!ref) {
              ref = { id: ids.ref(), origin: "bib", native: true, text: nr.text, parsed: parseReference(nr.text), places: nr.position ? [{ pageIndex: nr.position.pageIndex, rects: nr.position.rects.map(norm) }] : [] };
              ref.strength = referenceStrength(ref.parsed);
              refs.push(ref); bibRefs.push(ref); nativeBib.set(key, ref);
              if (ref.places.length) marks.push({ id: ids.mark(), kind: "bib", places: ref.places, refs: [ref.id], self: true, native: true });
            }
          }
          if (ref) targets.push(ref);
        }
        if (!targets.length) continue;
        const rect = norm(ov.position.rects[0]);
        const existing = markAt(ov.position.pageIndex, rect);
        if (existing) {
          if (!existing.refs.length || existing.unresolved) { existing.refs = targets.map((t) => t.id); delete existing.unresolved; existing.native = true; }
          continue;
        }
        marks.push({ id: ids.mark(), kind: "native", places: [{ pageIndex: ov.position.pageIndex, rects: ov.position.rects.map(norm) }], refs: [...new Set(targets.map((t) => t.id))], native: true });
      } else if (ov.type === "internal-link" && ov.destinationPosition && ov.position?.rects?.length) {
        const ref = refForPosition(ov.destinationPosition);
        if (!ref) continue;
        const rect = norm(ov.position.rects[0]);
        const existing = markAt(ov.position.pageIndex, rect);
        if (existing) { if (!existing.refs.length || existing.unresolved) { existing.refs = [ref.id]; delete existing.unresolved; } continue; }
        marks.push({ id: ids.mark(), kind: "link", places: [{ pageIndex: ov.position.pageIndex, rects: ov.position.rects.map(norm) }], refs: [ref.id], native: true });
      }
    }
  }
  // A native bibliography entry that overlaps one of ours is the same entry.
  for (const r of bibRefs) if (r.native) {
    const twin = bibRefs.find((o) => !o.native && o.places.some((pl) => r.places.some((q) => q.pageIndex === pl.pageIndex && q.rects.some((a) => pl.rects.some((b) => overlaps(a, b))))));
    if (twin) {
      for (const m of marks) m.refs = m.refs.map((id) => (id === r.id ? twin.id : id));
      const i = refs.indexOf(r); if (i >= 0) refs.splice(i, 1);
      for (let k = marks.length - 1; k >= 0; k--) if (marks[k].self && marks[k].native && marks[k].refs[0] === twin.id && marks[k].places === r.places) marks.splice(k, 1);
    }
  }
  return { version: ENGINE_VERSION, analyzable: true, refs, marks, stats };
}

/** The marks of one page with their rectangles (for drawing and hit-testing). */
export function pageMarks(result, pageIndex) {
  const out = [];
  for (const m of result?.marks || []) for (const pl of m.places) if (pl.pageIndex === pageIndex) out.push({ mark: m, rects: pl.rects });
  return out;
}

export { inside };

/** Percent box of a PDF rect on a page shown at a rotation (clockwise degrees). */
export function percentRect(rect, viewBox, rotation = 0) {
  const [a, b, c, d] = viewBox || [0, 0, 1, 1];
  const W = (c - a) || 1, H = (d - b) || 1;
  const u0 = (Math.min(rect[0], rect[2]) - a) / W, u1 = (Math.max(rect[0], rect[2]) - a) / W;
  const v0 = (d - Math.max(rect[1], rect[3])) / H, v1 = (d - Math.min(rect[1], rect[3])) / H;
  const r = ((rotation % 360) + 360) % 360;
  if (r === 90) return { left: 1 - v1, top: u0, width: v1 - v0, height: u1 - u0 };
  if (r === 180) return { left: 1 - u1, top: 1 - v1, width: u1 - u0, height: v1 - v0 };
  if (r === 270) return { left: v0, top: 1 - u1, width: v1 - v0, height: u1 - u0 };
  return { left: u0, top: v0, width: u1 - u0, height: v1 - v0 };
}

