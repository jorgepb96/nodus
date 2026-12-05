// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/* eslint-disable no-undef */
import { ENGINE_VERSION, citedPages, classifyNote, findCitations, findIdentifiers, normWords, noteSegments, parseReference, referenceStrength, shortForm, titleTokens, yearOf } from "./citations-text.sys.mjs";

const BLOCK = "p,li,dt,dd,blockquote,h1,h2,h3,h4,h5,h6,div,section,aside,td,th";
const SKIP = "script,style,noscript,svg,math,[hidden],[aria-hidden=true]";
const BIB = /^(references|bibliography|works cited|references bibliographiques|bibliografia|referencias(?: bibliograficas)?|literaturverzeichnis|fonti)$/;
const NOTES = /^(notes|endnotes|footnotes|notas|notas al final|notas al pie|anmerkungen|note)$/;

export function epubView(reader) {
  try {
    const view = Cu.waiveXrays(reader?._internalReader?._primaryView);
    const doc = view?._iframeDocument && Cu.unwaiveXrays(view._iframeDocument);
    if (!doc?.body || !view._sectionRenderers) return null;
    const roots = Array.from(view._sectionRenderers, (part) => part?.container && Cu.unwaiveXrays(part.container)).filter(Boolean);
    return roots.length ? { view, doc, roots } : null;
  } catch (e) { return null; }
}

function semanticKind(element, root) {
  for (let node = element; node; node = node.parentElement) {
    const type = (node.getAttributeNS("http://www.idpf.org/2007/ops", "type") || node.getAttribute("epub:type") || "") + " " + (node.getAttribute("role") || "");
    if (/(?:^|\s)(?:doc-)?(?:footnote|footnotes)(?:\s|$)/.test(type)) return "footnote";
    if (/(?:^|\s)(?:doc-)?(?:endnote|rearnote|endnotes)(?:\s|$)/.test(type)) return "endnote";
    if (/(?:^|\s)(?:doc-)?(?:bibliography|biblioentry)(?:\s|$)/.test(type)) return "bib";
    if (node === root) break;
  }
  return "";
}

function readBlocks(root, rootIndex, blocks) {
  const walker = root.ownerDocument.createTreeWalker(root, 4);
  let current = null, headingKind = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || parent.closest(SKIP) || !node.data) continue;
    const element = parent.closest(BLOCK) || root;
    if (current?.element !== element) {
      const heading = /^H[1-6]$/i.test(element.tagName);
      if (heading) {
        const name = normWords(element.textContent);
        headingKind = BIB.test(name) ? "bib" : NOTES.test(name) ? "endnote" : "";
      }
      current = { index: blocks.length, rootIndex, element, heading, kind: semanticKind(element, root) || headingKind, text: "", runs: [] };
      blocks.push(current);
    }
    const start = current.text.length;
    current.text += node.data;
    const link = parent.closest("a[href], a[data-href]");
    current.runs.push({ node, start, end: current.text.length, link, italic: !!parent.closest("i,em,cite") });
  }
}

function parseBlockReference(block, segment) {
  let text = "", italic = [];
  for (const run of block.runs) {
    const from = Math.max(run.start, segment.from), to = Math.min(run.end, segment.to);
    for (let i = from; i < to; i++) {
      const ch = block.text[i];
      if (/\s/.test(ch)) {
        if (!text || text.endsWith(" ")) continue;
        text += " ";
      } else text += ch;
      italic.push(run.italic);
    }
  }
  return parseReference(text.trimEnd(), { text, italic });
}

function uniqueWorks(refs) {
  return [...new Map(refs.map((ref) => [normWords(ref.parsed.title || ref.text) + "|" + ref.parsed.year, ref])).values()];
}

export async function analyzeEpub(book, { detect, cancelled, pause }) {
  const blocks = [];
  for (const [index, root] of book.roots.entries()) {
    if (cancelled()) return null;
    readBlocks(root, index, blocks);
    if (index % 8 === 7) await pause();
  }
  const refs = [], marks = [], indexed = new Map(), linkedTargets = new Map(), bibliographic = [];
  const stats = { pages: book.roots.length, chars: 0 };
  const makeMark = (block, from, to, fields) => {
    if (from < to) marks.push({ id: "m" + (marks.length + 1), places: [{ block: block.index, from, to }], ...fields });
  };
  const addRef = (block, origin, parsed) => {
    const text = parsed.raw || parsed.title || block.text.trim();
    const ref = { id: "r" + (refs.length + 1), origin, parsed, text, strength: referenceStrength(parsed) };
    refs.push(ref);
    return ref;
  };
  let previousNote = null;
  for (const block of blocks) {
    if (cancelled()) return null;
    if (block.index % 96 === 95) await pause();
    const text = block.text.trim();
    stats.chars += text.length;
    const { kind } = block;
    if (block.heading || !text || !kind) continue;
    if (kind === "bib" ? !detect.bibliography : kind === "footnote" ? !detect.notes : !detect.endnotes) continue;
    const segments = kind === "bib" ? [{ from: 0, to: block.text.length, text }] : noteSegments(block.text);
    const targets = [];
    for (const segment of segments) {
      let ref = null, pages = "", via = "";
      const note = kind === "bib" ? null : classifyNote(segment.text.replace(/^\d+[.)]?\s+/, ""));
      if (note?.kind === "ibid" || note?.kind === "opcit") {
        if (!detect.abbreviated) continue;
        ref = note.kind === "ibid" ? previousNote : [...refs].reverse().find((r) => r.parsed.authors.includes(note.names[0]));
        via = note.kind;
        pages = note.pages;
      } else {
        const parsed = parseBlockReference(block, segment);
        const strength = referenceStrength(parsed);
        if (strength !== "weak" && (kind === "bib" || strength !== "partial")) {
          ref = addRef(block, kind === "bib" ? "bib" : "note", parsed);
          if (kind === "bib") {
            bibliographic.push(ref);
            const index = Number(/^\s*\[?(\d+)\s*(?:\]|[.)])/.exec(text)?.[1]);
            if (index && !indexed.has(index)) indexed.set(index, ref.id);
          } else pages = citedPages(segment.text);
        } else if (kind !== "bib" && detect.abbreviated) {
          const short = shortForm(segment.text);
          const found = short ? uniqueWorks(refs.filter((r) => r.parsed.authors.includes(short.names[0])
            && short.words.every((word) => titleTokens(r.parsed.title).includes(word)))) : [];
          if (found.length === 1) { [ref] = found; pages = short.pages; via = "short"; }
        }
      }
      if (!ref) continue;
      if (kind !== "bib") previousNote = ref;
      targets.push(ref.id);
      makeMark(block, segment.from, segment.to, { kind: via || (kind === "bib" ? "bib" : "note"), refs: [ref.id], self: !via, pages, via });
    }
    if (targets.length) linkedTargets.set(block.element, targets);
  }

  for (const block of blocks) {
    if (cancelled()) return null;
    if (block.index % 96 === 95) await pause();
    if (block.heading || linkedTargets.has(block.element)) continue;
    const occupied = [];
    // EPUB footnote and bibliography links already have an exact internal target.
    for (let i = 0; i < block.runs.length; i++) {
      const first = block.runs[i], link = first.link;
      if (!link || !(detect.body || detect.notes || detect.endnotes)) continue;
      while (i + 1 < block.runs.length && block.runs[i + 1].link === link) i++;
      const end = block.runs[i].end;
      const href = link.getAttribute("data-href") || link.getAttribute("href");
      if (!href || /^[a-z][a-z\d+.-]*:|^\/\//i.test(href)) continue;
      let target;
      try {
        const node = book.view._getHrefTarget?.(href);
        if (node) target = Cu.unwaiveXrays(node);
      } catch (e) {}
      if (!target && href.startsWith("#")) {
        try {
          const id = decodeURIComponent(href.slice(1));
          const matches = book.roots.map((root) => root.querySelector("#" + book.doc.defaultView.CSS.escape(id))).filter(Boolean);
          target = matches.length === 1 ? matches[0] : null;
        } catch (e) {}
      }
      if (!target?.nodeType) continue;
      const targetRoot = book.roots.find((root) => root === target || root.contains(target));
      if (!targetRoot) continue;
      let entry = target;
      while (entry !== targetRoot && !linkedTargets.has(entry)) entry = entry.parentElement;
      const refsAtTarget = linkedTargets.get(entry) || [...linkedTargets].filter(([node]) => target.contains(node)).flatMap(([, ids]) => ids);
      if (!refsAtTarget.length) continue;
      makeMark(block, first.start, end, { kind: "link", refs: [...new Set(refsAtTarget)] });
      occupied.push([first.start, end]);
    }
    const available = (from, to) => !occupied.some(([start, end]) => from < end && to > start);
    for (const id of findIdentifiers(block.text)) {
      if (!available(id.from, id.to)) continue;
      const ref = addRef(block, id.kind, parseReference(id.kind === "doi" ? "doi:" + id.doi : "ISBN " + id.isbn));
      makeMark(block, id.from, id.to, { kind: id.kind, refs: [ref.id] });
      occupied.push([id.from, id.to]);
    }
    if (!detect.body || block.kind) continue;
    for (const cite of findCitations(block.text)) {
      if (!available(cite.from, cite.to)) continue;
      if (cite.kind === "numeric") {
        const ids = cite.numbers.map((number) => indexed.get(number));
        if (ids.length && ids.every(Boolean)) makeMark(block, cite.from, cite.to, { kind: "numeric", refs: ids });
        continue;
      }
      const { names, year, etAl, pages } = cite;
      const suffix = /[a-z]$/i.exec(year)?.[0].toLowerCase();
      const found = bibliographic.filter((ref) => ref.parsed.year === yearOf(year)
        && (!suffix || !ref.parsed.yearSuffix || suffix === ref.parsed.yearSuffix)
        && (etAl ? ref.parsed.authors.includes(names[0]) : names.every((name) => ref.parsed.authors.includes(name))));
      const ids = uniqueWorks(found).map((ref) => ref.id);
      if (ids.length || !bibliographic.length) makeMark(block, cite.from, cite.to, { kind: "cite", refs: ids, ambiguous: ids.length > 1, unresolved: !ids.length, cite: { names, year, etAl }, pages });
    }
  }
  return { blocks, result: { version: ENGINE_VERSION, analyzable: stats.chars > 0, refs, marks, stats } };
}

export function epubRange(block, from, to) {
  if (!block?.element.isConnected) return null;
  const start = block.runs.find((run) => from >= run.start && from < run.end);
  const end = block.runs.find((run) => to > run.start && to <= run.end);
  if (!start || !end || !start.node.isConnected || !end.node.isConnected) return null;
  const range = start.node.ownerDocument.createRange();
  range.setStart(start.node, from - start.start);
  range.setEnd(end.node, to - end.start);
  return range;
}
