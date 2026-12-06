// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Smart Citations: the pure text part. It turns the reader's structured characters into
// lines, finds bibliographies, notes and the citations in the text, and parses each
// reference into fields. No Zotero, no I/O: everything here runs in Node for the tests.
//
// Characters come from the Zotero reader (`_pdfPages[i].chars`, built by Zotero's pdf.js
// fork): `{c, rect:[x1,y1,x2,y2], inlineRect, fontSize, italic, bold, rotation,
// spaceAfter, lineBreakAfter, paragraphBreakAfter, ignorable}` in PDF user space (y up).

export const ENGINE_VERSION = 6;

// ───────────────────────────────────────────────────────────── normalization

const QUOTES = /[‘’‚‛′`´]/g;
const DQUOTES = /[“”„‟«»″]/g;
const DASHES = /[‐-―−﹘﹣－]/g;

/** Lower case, no accents or ligatures, plain quotes and dashes, single spaces. */
export function fold(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(QUOTES, "'").replace(DQUOTES, '"').replace(DASHES, "-")
    .normalize("NFKD").replace(/\p{M}+/gu, "")
    .replace(/ß/g, "ss").replace(/[æ]/g, "ae").replace(/[œ]/g, "oe").replace(/[ø]/g, "o").replace(/[ł]/g, "l").replace(/[đð]/g, "d")
    .replace(/[ÆŒØŁĐ]/g, (c) => ({ Æ: "AE", Œ: "OE", Ø: "O", Ł: "L", Đ: "D" })[c])
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Words only: letters and digits separated by one space ("The Tourist-Gaze!" → "the tourist gaze"). */
export function normWords(value) {
  return fold(value).replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const STOP = new Set(("a an the of and or in on at to for from by with into upon about de del la las el los y e o u en un una unos unas para por con sin sobre al lo le les des du et ou dans pour par avec sur der die das und oder im am zum zur von mit fur fuer auf aus ein eine il lo gli della delle dei di da e ed per nel nella con su do da dos das em no na os as um uma").split(" "));

/** Significant title words (no stop words, at least two characters). */
export function titleTokens(value) {
  return normWords(value).split(" ").filter((w) => w.length > 1 && !STOP.has(w));
}

/** Main title: before the subtitle separator (":", ". ", "?" or " - "). */
export function mainTitle(title) {
  const t = String(title ?? "").trim();
  const m = /^(.{6,}?)(?:\s*[:?!]\s+|\.\s+|\s+[-–—]\s+)/u.exec(t);
  return m ? m[1] : t;
}

const PARTICLES = new Set(["van", "von", "de", "del", "della", "der", "den", "di", "du", "da", "dos", "das", "le", "la", "el", "al", "ten", "ter", "y", "mac", "st", "san"]);

/** Comparable surname: folded, no particles, no punctuation ("van der Berg" → "berg", "O’Brien" → "obrien"). */
export function surnameKey(name) {
  const words = normWords(String(name ?? "").replace(/['’]/g, "")).split(" ").filter(Boolean);
  if (!words.length) return "";
  // Compound Spanish/Portuguese surnames keep their first part as the key ("García Márquez").
  const rest = words.filter((w) => !PARTICLES.has(w));
  return rest.length ? rest[0] : words[words.length - 1];
}

/** Every key a surname may be cited by: each non-particle part and the whole run. */
export function surnameKeys(name) {
  const words = normWords(String(name ?? "").replace(/['’]/g, "")).split(" ").filter(Boolean);
  const parts = words.filter((w) => !PARTICLES.has(w) && w.length > 1);
  const keys = new Set(parts);
  if (words.length > 1) keys.add(words.join(""));
  return [...keys];
}

export function normDOI(value) {
  const m = /10\.\d{4,9}\/[^\s"<>{}]+/i.exec(String(value ?? "").replace(/­/g, ""));
  if (!m) return "";
  return m[0].replace(/[.,;:)\]}>'"’”]+$/u, "").toLowerCase();
}

function isbn10Valid(d) {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const c = d[i];
    const v = c === "X" ? 10 : Number(c);
    if (Number.isNaN(v) || (c === "X" && i !== 9)) return false;
    sum += v * (10 - i);
  }
  return sum % 11 === 0;
}
function isbn13Valid(d) {
  if (!/^\d{13}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += Number(d[i]) * (i % 2 ? 3 : 1);
  return sum % 10 === 0;
}
/** ISBN-13 digits of a valid ISBN-10 or ISBN-13, else "". */
export function normISBN(value) {
  const d = String(value ?? "").toUpperCase().replace(/[^0-9X]/g, "");
  if (d.length === 13 && isbn13Valid(d)) return d;
  if (d.length === 10 && isbn10Valid(d)) {
    const core = "978" + d.slice(0, 9);
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += Number(core[i]) * (i % 2 ? 3 : 1);
    return core + ((10 - (sum % 10)) % 10);
  }
  return "";
}

export const YEAR_RE = /(?<![\p{L}\p{N}])(1[5-9]\d\d|20[0-4]\d)([a-z])?(?![\p{L}\p{N}])/u;
export function yearOf(value) {
  const m = YEAR_RE.exec(String(value ?? ""));
  return m ? Number(m[1]) : null;
}

// ───────────────────────────────────────────────────────────── lines

const rectOf = (ch) => ch.rect || [0, 0, 0, 0];

/** True when a character sits raised and small on its line (a note call or a superscript). */
export function isSuperscript(ch, line) {
  const r = rectOf(ch), ir = ch.inlineRect || r;
  const h = r[3] - r[1], ih = ir[3] - ir[1];
  if (h <= 0) return false;
  if (ih > h * 1.4 && (r[1] + r[3]) / 2 > (ir[1] + ir[3]) / 2 + h * 0.08) return true;
  if (line && line.fontSize && ch.fontSize && ch.fontSize < line.fontSize * 0.8) {
    return r[1] > line.y0 + (line.y1 - line.y0) * 0.25;
  }
  return false;
}

function mode(values, step = 0.5) {
  const counts = new Map();
  let best = null, bestN = 0;
  for (const [v, w] of values) {
    const k = Math.round(v / step) * step;
    const n = (counts.get(k) || 0) + (w ?? 1);
    counts.set(k, n);
    if (n > bestN) { bestN = n; best = k; }
  }
  return best;
}

/**
 * The lines of one page. Each line keeps its text and, for every character of the text,
 * the index of the reader character it came from (-1 for an inserted space).
 */
/**
 * Italic and bold of a character. Zotero's full page data carries them; the basic data the
 * reader keeps for pages it has not processed has only the font name, so the style is read
 * from that ("ABCDEF+Georgia-Italic", "TimesNewRomanPS-BoldItalicMT", "CMTI10", "MinionPro-It").
 */
const fontStyles = new Map();
export function charStyle(ch) {
  const known = typeof ch?.italic === "boolean" || typeof ch?.bold === "boolean";
  if (known) return { italic: !!ch.italic, bold: !!ch.bold };
  const name = String(ch?.fontName || "");
  let style = fontStyles.get(name);
  if (!style) {
    const base = name.replace(/^[A-Z]{6}\+/, "");
    style = {
      italic: /italic|oblique|slant|ital(?![a-z])|[-,_](?:it|bdit|boldit)(?![a-z])|^cm(?:ti|sl|mi|bxti)\d|^lm.*-(?:it|sl)/i.test(base),
      bold: /bold|black|heavy|semibold|demi|[-,_]bd(?:it)?(?![a-z])|^cmbx?\d|^cmbxti\d/i.test(base),
    };
    if (fontStyles.size > 2000) fontStyles.clear();
    fontStyles.set(name, style);
  }
  return style;
}

const SMALL_CAPS = /(?:^|[-_,+])(?:sc|smcp|smallcaps|caps)\d*$|smallcaps|smcp/i;
const smallCapsFonts = new Map();
function isSmallCapsFont(name) {
  let v = smallCapsFonts.get(name);
  if (v === undefined) {
    v = SMALL_CAPS.test(String(name || "").replace(/^[A-Z]{6}\+/, ""));
    if (smallCapsFonts.size > 2000) smallCapsFonts.clear();
    smallCapsFonts.set(name, v);
  }
  return v;
}

/**
 * Small capitals drawn with a small-caps font come out of the PDF in whatever case the
 * font maps (often lowercase, with stray capitals: "GabriEl" for GABRIEL). The glyph
 * size tells the truth: full-size letters are capitals, reduced ones lowercase. Only a
 * line whose small-caps letters really come in two sizes is rewritten.
 */
function smallCapsCase(line, chars) {
  let full = 0, small = Infinity, any = false;
  for (let i = line.from; i <= line.to; i++) {
    const ch = chars[i];
    if (!ch || !/\p{L}/u.test(ch.c) || !ch.fontSize || !isSmallCapsFont(ch.fontName)) continue;
    any = true;
    if (ch.fontSize > full) full = ch.fontSize;
    if (ch.fontSize < small) small = ch.fontSize;
  }
  if (!any || small > full * 0.85) return;
  let text = "";
  for (let k = 0; k < line.text.length; k++) {
    const ci = line.map[k];
    const ch = ci >= 0 ? chars[ci] : null;
    const c = line.text[k];
    if (ch && ch.fontSize && isSmallCapsFont(ch.fontName) && /\p{L}/u.test(c)) text += ch.fontSize > full * 0.85 ? c.toUpperCase() : c.toLowerCase();
    else text += c;
  }
  // Same length: toUpperCase could grow a few letters ("ß" → "SS"); keep the map aligned.
  if (text.length === line.text.length) line.text = text;
}

export function pageLines(page) {
  const chars = page?.chars || [];
  const lines = [];
  let cur = null;
  const open = (i) => { cur = { pageIndex: page.pageIndex, from: i, to: i, text: "", map: [], sizes: [], italic: [], x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, rotated: false, paraEnd: false }; };
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (!cur) open(i);
    const r = rectOf(ch);
    cur.to = i;
    if (ch.rotation === 90 || ch.rotation === 270) cur.rotated = true;
    if (!ch.ignorable || !ch.lineBreakAfter) {
      cur.text += ch.c;
      const it = charStyle(ch).italic;
      for (let k = 0; k < ch.c.length; k++) { cur.map.push(i); cur.italic.push(it); }
    } else {
      cur.hyphenated = true;
    }
    cur.sizes.push([ch.fontSize || r[3] - r[1], ch.c.length]);
    if (r[0] < cur.x0) cur.x0 = r[0];
    if (r[2] > cur.x1) cur.x1 = r[2];
    if (r[1] < cur.y0) cur.y0 = r[1];
    if (r[3] > cur.y1) cur.y1 = r[3];
    if (ch.spaceAfter && !ch.lineBreakAfter) { cur.text += " "; cur.map.push(-1); cur.italic.push(charStyle(ch).italic); }
    if (ch.lineBreakAfter || i === chars.length - 1) {
      cur.paraEnd = !!ch.paragraphBreakAfter;
      cur.fontSize = mode(cur.sizes) || 0;
      delete cur.sizes;
      cur.bold = chars.slice(cur.from, cur.to + 1).filter((c) => c.c.trim()).every((c) => charStyle(c).bold);
      smallCapsCase(cur, chars);
      lines.push(cur);
      cur = null;
    }
  }
  return lines;
}

function bodyFontSize(lines) {
  const sizes = [];
  for (const l of lines) if (!l.rotated && l.text.length > 15) sizes.push([l.fontSize, l.text.length]);
  return mode(sizes) || mode(lines.map((l) => [l.fontSize, l.text.length])) || 10;
}

const PAGE_NUMBER = /^\s*(?:[-–—]\s*)?(?:\d{1,4}|[ivxlcdm]{1,7})(?:\s*[-–—])?\s*$/i;

/**
 * One page laid out: lines, the body font, the note zone at the bottom and the running
 * header/footer lines to leave out.
 */
export function layoutPage(page) {
  const lines = pageLines(page).filter((l) => !l.rotated && l.text.trim());
  const body = bodyFontSize(lines);
  // Reading order is the reader's own (column by column). The top and bottom lines by
  // position are the candidates for running heads and page numbers.
  const byTop = [...lines].sort((a, b) => b.y1 - a.y1);
  const furniture = new Set();
  if (byTop.length > 3) {
    const top = byTop[0], bottom = byTop[byTop.length - 1];
    if (PAGE_NUMBER.test(top.text) || (top.text.length < 90 && top.fontSize <= body * 0.98 && !top.paraEnd && (byTop[1].y1 < top.y0 - (top.y1 - top.y0) * 0.8))) furniture.add(top);
    if (PAGE_NUMBER.test(bottom.text)) furniture.add(bottom);
    if (PAGE_NUMBER.test(byTop[byTop.length - 2].text) && byTop.length > 4) furniture.add(byTop[byTop.length - 2]);
  }
  // Notes: the run of smaller lines at the bottom of the page, with at least one line that
  // opens with a note number.
  const notes = [];
  const candidates = byTop.filter((l) => !furniture.has(l));
  let k = candidates.length - 1;
  const small = (l) => l.fontSize && l.fontSize <= body * 0.92;
  while (k >= 0 && small(candidates[k])) k--;
  const zone = candidates.slice(k + 1);
  if (zone.length && zone.some((l) => noteStart(l))) {
    // The zone is in reading order (top to bottom).
    for (const l of zone) notes.push(l);
  }
  return { pageIndex: page.pageIndex, viewBox: page.viewBox, lines, body, furniture, noteLines: new Set(notes) };
}

/**
 * Running heads and feet across the document: a line at the very top or bottom of a page
 * whose words (numbers aside) come back on a quarter of the pages (three at least). Journals alternate them
 * (author on even pages, journal and page on odd ones), so each text is counted alone.
 * They go into each page's furniture.
 */
export function markRunningLines(layouts) {
  if (layouts.length < 3) return;
  const keyOf = (l) => normWords(l.text.replace(/\d+/g, " ")).slice(0, 80);
  const edges = layouts.map((lay) => {
    const byTop = [...lay.lines].sort((a, b) => b.y1 - a.y1);
    return byTop.length > 4 ? [...byTop.slice(0, 2), ...byTop.slice(-2)] : [];
  });
  // A note line can repeat too ("Ibid., p. 4."), but not on a quarter of the pages.
  const enough = Math.max(3, Math.ceil(layouts.length * 0.25));
  const pagesByKey = new Map();
  edges.forEach((ls, i) => {
    for (const l of ls) {
      const k = keyOf(l);
      if (k.length < 4 || l.text.length > 120) continue;
      let set = pagesByKey.get(k);
      if (!set) pagesByKey.set(k, (set = new Set()));
      set.add(i);
    }
  });
  edges.forEach((ls, i) => {
    for (const l of ls) if ((pagesByKey.get(keyOf(l))?.size || 0) >= enough) { layouts[i].furniture.add(l); layouts[i].noteLines.delete(l); }
  });
}

/** The note number a line opens with, or null. */
export function noteStart(line) {
  const m = /^\s*(\d{1,4})(?:[.)]\s?|\s)(?=\S)/u.exec(line.text) || /^\s*(\d{1,4})(?=[\p{L}"“«(¿¡'‘—–-])/u.exec(line.text);
  if (!m) return null;
  const n = Number(m[1]);
  if (!(n > 0 && n < 2000)) return null;
  return { n, length: m[0].length };
}

// ───────────────────────────────────────────────────────────── streams

/**
 * Joins lines into one string with a map back to (pageIndex, charIndex). Line ends become
 * a space, or nothing after a hyphen the reader marked as ignorable.
 */
export function joinLines(lines) {
  let text = "";
  const pos = [];
  const italic = [];
  for (const l of lines) {
    if (text && !text.endsWith(" ")) {
      const prev = pos.length ? pos[pos.length - 1] : null;
      if (!(prev && prev.hyphenated)) { text += " "; pos.push(null); italic.push(!!(l.italic[0] && italic[italic.length - 1])); }
    }
    for (let i = 0; i < l.text.length; i++) {
      const ci = l.map[i];
      pos.push(ci >= 0 ? { pageIndex: l.pageIndex, charIndex: ci } : null);
      italic.push(l.italic[i]);
      text += l.text[i];
    }
    if (l.hyphenated && pos.length) pos[pos.length - 1] = { ...(pos[pos.length - 1] || { pageIndex: l.pageIndex, charIndex: l.to }), hyphenated: true };
  }
  return { text, pos, italic };
}

/** The page spans [{pageIndex, start, end}] (char indices, inclusive) behind text[from, to). */
export function spansOf(stream, from, to) {
  const spans = [];
  for (let i = from; i < to; i++) {
    const p = stream.pos[i];
    if (!p) continue;
    const last = spans[spans.length - 1];
    if (last && last.pageIndex === p.pageIndex && p.charIndex >= last.end && p.charIndex <= last.end + 2) last.end = p.charIndex;
    else spans.push({ pageIndex: p.pageIndex, start: p.charIndex, end: p.charIndex });
  }
  return spans;
}

// ───────────────────────────────────────────────────────────── sections

const BIB_HEADINGS = /^(?:references?(?: cited| list)?|reference list|list of references|bibliography|select(?:ed)? bibliography|bibliografia(?: citada| general| seleccionada)?|bibliographie|literatur(?:verzeichnis)?|works cited|works consulted|literature cited|cited literature|sources(?: cited)?|fuentes(?: y bibliografia)?|fuentes citadas|referencias(?: bibliograficas| citadas)?|obras citadas|referencias y bibliografia|bibliografia y fuentes|riferimenti bibliografici|bibliografia di riferimento|referencias bibliograficas y fuentes|references and notes)$/;
const NOTE_HEADINGS = /^(?:notes|endnotes|notas|notes and references|notas y referencias|anmerkungen|note)$/;
const OTHER_HEADINGS = /^(?:appendix|appendices|apendice|anexo|anexos|annex|acknowledg(?:e)?ments?|agradecimientos|index|indice|figures?|tables?|supplementary|about the authors?|author biograph(?:y|ies)|conflicts? of interest|funding|abstract|resumen|introduction|introduccion|conclusions?|conclusiones|chapter \w+|capitulo \w+)\b/;

function headingText(line) {
  return normWords(line.text.replace(/^\s*(?:[0-9]+(?:\.[0-9]+)*|[ivxlcdm]+)[.)]?\s+/i, ""));
}

function headingLike(line, body) {
  const t = line.text.trim();
  if (t.length > 70 || /[.,;]$/.test(t) && !/^[ivxlcdm\d]+\.$/i.test(t)) return false;
  const caps = t === t.toUpperCase() && /\p{Lu}/u.test(t);
  return line.fontSize > body * 1.08 || line.bold || caps;
}

/** Kind of a line that opens a section: "bib", "notes", "other" or null. */
export function sectionHeading(line, body) {
  const t = line.text.trim();
  if (t.length > 60) return null;
  const h = headingText(line);
  if (!h) return null;
  // A heading starts with a capital (or a number) and is not set smaller than the text:
  // a lowercase "sources" or a small "Sources" is a label inside a figure or a table.
  const first = t.replace(/^\s*(?:[0-9]+(?:\.[0-9]+)*|[ivxlcdm]+)[.)]?\s+/i, "").charAt(0);
  const caps = t === t.toUpperCase() && /\p{Lu}/u.test(t);
  if ((BIB_HEADINGS.test(h) || NOTE_HEADINGS.test(h)) && (/\p{Ll}/u.test(first) || (!caps && body && line.fontSize && line.fontSize < body * 0.88))) return null;
  if (BIB_HEADINGS.test(h)) return "bib";
  if (NOTE_HEADINGS.test(h)) return headingLike(line, body) || t.length < 20 ? "notes" : null;
  if (headingLike(line, body) && OTHER_HEADINGS.test(h)) return "other";
  return null;
}

const AUTHOR_START = new RegExp([
  "^(?:(?:van|von|de|da|del|della|di|du|le|la|el|al|mac|o['’])\\s?)*[\\p{Lu}][\\p{L}\\p{M}'’\\-]+(?:\\s[\\p{Lu}][\\p{L}\\p{M}'’\\-]+){0,2},\\s",
  "^[\\p{Lu}]{2,}[\\p{Lu}\\p{M}'’\\- ]*[,:]?\\s",
  "^[—–\\-_]{2,}",
  // One long dash: "the same author" in Spanish and French lists ("—Title. City, 2001.").
  "^[—―]\\s?(?=[\\p{Lu}¿¡«\"“(])",
  "^[\\p{Lu}][\\p{L}\\p{M}'’\\-]+\\s[\\p{Lu}]{1,3}[,.]\\s",
  "^[\\p{Lu}]\\.(?:\\s?[\\p{Lu}]\\.)*\\s?[\\p{Lu}][\\p{L}\\p{M}'’\\-]+",
].join("|"), "u");

export function authorStart(text) { return AUTHOR_START.test(String(text ?? "").trim()); }

// "12." or "12)" opens an entry, but not "10.1590/…" (a DOI wrapped onto its own line) nor
// "2004." (a year at the start of a continuation line).
const NUMBERED = /^\s*(?:\[(\d{1,4})\]|\((\d{1,4})\)|(\d{1,3})[.)](?![\d/]))\s*(?=\S)/u;

/** Splits the lines of a bibliography or notes section into entries. */
export function splitEntries(lines, { notes = false } = {}) {
  if (!lines.length) return [];
  const numberedLines = lines.filter((l) => NUMBERED.test(l.text)).length;
  const numbered = notes || numberedLines >= Math.min(3, Math.max(1, Math.round(lines.length / 6)));
  const entries = [];
  let cur = null;
  // Left edge of each column (pages may have two). Lines of a page group by their left
  // edge: a hanging indent (up to ~60 pt) stays in its column, a second column does not.
  const column = new Map();
  const byPage = new Map();
  for (const l of lines) { let a = byPage.get(l.pageIndex); if (!a) byPage.set(l.pageIndex, (a = [])); a.push(l); }
  for (const [pageIndex, ls] of byPage) {
    let start = -Infinity, n = -1;
    for (const l of [...ls].sort((a, b) => a.x0 - b.x0)) {
      if (l.x0 > start + 60) { start = l.x0; n++; }
      column.set(l, pageIndex + ":" + n);
    }
  }
  const colKey = (l) => column.get(l);
  const lefts = new Map();
  for (const l of lines) {
    const k = colKey(l);
    lefts.set(k, Math.min(lefts.get(k) ?? Infinity, l.x0));
  }
  const hanging = new Map();
  for (const l of lines) {
    const k = colKey(l);
    if (l.x0 > lefts.get(k) + 3 && l.x0 < lefts.get(k) + 40) hanging.set(k, (hanging.get(k) || 0) + 1);
  }
  for (const [k, n] of hanging) if (n < 2) hanging.delete(k);
  let lastIndex = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], prev = lines[i - 1];
    let start = false, index = null;
    if (numbered) {
      const m = NUMBERED.exec(l.text);
      if (m) {
        const n = Number(m[1] || m[2] || m[3]);
        // Numbers go up; a stray "12." inside an entry does not open a new one.
        if (!entries.length || n === lastIndex + 1 || (n > lastIndex && n < lastIndex + 4) || (prev && prev.paraEnd)) { start = true; index = n; }
      }
    } else if (!prev) {
      start = true;
    } else {
      const left = lefts.get(colKey(l));
      const atLeft = l.x0 <= left + 1.5;
      const prevEnds = /[.)\]]\s*$|\d\s*$|\/\S*$/.test(prev.text.trim());
      // Hanging indent (the usual layout): every entry starts at the left edge and its
      // other lines are indented, so the edge alone decides.
      // A "same author" dash may sit indented like the continuation lines.
      if (hanging.get(colKey(l))) start = atLeft || (/^[—―]/.test(l.text.trim()) && prevEnds);
      else start = prev.paraEnd || (atLeft && authorStart(l.text) && prevEnds);
    }
    if (start || !cur) {
      cur = { lines: [l], index };
      if (index) lastIndex = index;
      entries.push(cur);
    } else {
      cur.lines.push(l);
    }
  }
  return entries.map((e) => {
    const stream = joinLines(e.lines);
    let text = stream.text, offset = 0;
    if (e.index) {
      const m = NUMBERED.exec(text);
      if (m) { offset = m[0].length; text = text.slice(offset); }
    }
    return { index: e.index, lines: e.lines, stream, offset, text: text.trim() };
  }).filter((e) => e.text.length > 8);
}

// ───────────────────────────────────────────────────────────── references

const ITALIC_MIN = 6;
function italicRuns(stream, from = 0, to = stream.text.length) {
  const runs = [];
  let s = -1;
  for (let i = from; i <= to; i++) {
    const it = i < to && stream.italic[i];
    if (it && s < 0) s = i;
    if (!it && s >= 0) {
      const text = stream.text.slice(s, i).trim();
      if (text.replace(/[^\p{L}]/gu, "").length >= ITALIC_MIN) runs.push({ from: s, to: i, text });
      s = -1;
    }
  }
  return runs;
}

const ETAL = /\bet\s+al\b\.?|\by\s+otros\b|\bet\s+alii\b|\bu\.\s*a\./i;
const NAME_STOP = new Set(["and", "y", "e", "et", "al", "und", "eds", "ed", "edited", "comp", "comps", "coord", "coords", "dir", "dirs", "trans", "tr", "trad", "hrsg", "in", "en", "by", "por", "the", "a", "an", "el", "la", "los", "las", "of", "de", "vol", "pp", "p", "no", "nº", "ibid", "ibidem", "idem", "op", "cit", "loc", "see", "cf", "vease", "ver", "also", "tambien", "jr", "sr"]);

/** Surname keys in an author string ("Smith, J. A., & van der Berg, K." → ["smith", "berg"]). */
export function authorSurnames(segment) {
  const s = String(segment ?? "").replace(ETAL, " ").replace(/\([^)]*\)/g, " ");
  const out = [];
  // Words of two letters or more that start with a capital (or are all caps) and are not
  // initials, roles or joiners.
  const re = /(?:(?:van|von|de|da|del|della|di|du|le|la|mac|o['’])\s)?[\p{Lu}][\p{L}\p{M}'’-]+/gu;
  let m;
  while ((m = re.exec(s))) {
    const raw = m[0];
    const word = raw.split(/\s/).pop();
    if (word.replace(/[^\p{L}]/gu, "").length < 2) continue;
    // A word in capitals of 2-3 letters right after a surname is Vancouver initials ("Smith AB").
    if (/^[\p{Lu}]{1,3}$/u.test(word) && out.length && /^\s?[,.]?\s?$/.test(s.slice(m.index - 1, m.index))) continue;
    const key = surnameKey(raw);
    if (!key || NAME_STOP.has(key) || key.length < 2) continue;
    out.push(key);
  }
  return out;
}

/**
 * A reference as fields. Robust rather than complete: the library matcher uses the raw
 * text too, so a field it cannot find here does not stop a match.
 */
export function parseReference(text, stream = null, base = 0) {
  const raw = String(text ?? "").replace(/\s+/g, " ").trim();
  const ref = { raw, doi: normDOI(raw), isbns: [], year: null, yearSuffix: "", authors: [], title: "", container: "", volume: "", issue: "", pages: "", url: "", locator: "" };
  const isbnRe = /ISBN(?:-1[03])?\s*:?\s*((?:97[89][\s-]?)?(?:\d[\s-]?){9}[\dXx])/gi;
  let m;
  while ((m = isbnRe.exec(raw))) { const n = normISBN(m[1]); if (n && !ref.isbns.includes(n)) ref.isbns.push(n); }
  const url = /https?:\/\/[^\s<>"]+/.exec(raw);
  if (url) ref.url = url[0].replace(/[.,;)]+$/, "");
  // Year: in brackets after the authors first (APA, Harvard), else the first plausible year.
  const yp = /\((1[5-9]\d\d|20[0-4]\d)([a-z])?(?:[,;][^)]*)?\)/u.exec(raw) || /(?:^|[.,]\s)(1[5-9]\d\d|20[0-4]\d)([a-z])?[.,](?:\s|$)/u.exec(raw);
  let yAny = yp || YEAR_RE.exec(raw);
  // A year inside the quoted title ("… (1939-1959)») is not the year of publication when
  // another one follows the title.
  const quotedTitle = /[“"«]([^”"»]{6,}?)[”"»]/u.exec(raw);
  if (yAny && quotedTitle && yAny.index > quotedTitle.index && yAny.index < quotedTitle.index + quotedTitle[0].length) {
    const after = raw.slice(quotedTitle.index + quotedTitle[0].length);
    const later = /\((1[5-9]\d\d|20[0-4]\d)([a-z])?(?:[,;][^)]*)?\)/u.exec(after) || /(?:^|[.,]\s)(1[5-9]\d\d|20[0-4]\d)([a-z])?[.,](?:\s|$)/u.exec(after) || YEAR_RE.exec(after);
    if (later) { later.index += quotedTitle.index + quotedTitle[0].length; yAny = later; }
  }
  if (yAny) { ref.year = Number(yAny[1]); ref.yearSuffix = yAny[2] || ""; ref.yearAt = yAny.index + yAny[0].indexOf(yAny[1]); }
  // Authors: up to the year when it comes early, else up to the title.
  let authorEnd = -1;
  const quoted = /[“"«]([^”"»]{6,}?)[”"»]/u.exec(raw);
  const italics = stream ? italicRuns(stream, base, base + raw.length).map((r) => ({ ...r, from: r.from - base, to: r.to - base })) : [];
  const titleAt = Math.min(quoted ? quoted.index : Infinity, italics.length ? italics[0].from : Infinity);
  const yearEarly = ref.yearAt != null && ref.yearAt < titleAt
    && ((yp && yp[0].startsWith("(") && ref.yearAt < 160) || ref.yearAt < raw.length * 0.35);
  const capsName = /^((?:[\p{Lu}][\p{Lu}\p{M}'’-]+\s?){1,3},\s(?:[\p{Lu}][\p{L}\p{M}.'’-]*\s?){1,3})[,:]\s/u.exec(raw);
  const vancouver = /^((?:(?:van|von|de|da|del|di|le|la)\s)?[\p{Lu}][\p{L}\p{M}'’-]+(?:\s[\p{Lu}][\p{L}\p{M}'’-]+)?\s[\p{Lu}]{1,3}(?:,\s(?:(?:van|von|de|da|del|di|le|la)\s)?[\p{Lu}][\p{L}\p{M}'’-]+(?:\s[\p{Lu}][\p{L}\p{M}'’-]+)?\s[\p{Lu}]{1,3})*(?:,?\set\sal)?)\.\s/u.exec(raw);
  // "Surname, Given. Title…" (Chicago bibliography without italics to tell the title).
  const chicago = /^((?:(?:van|von|de|da|del|di|le|la)\s)?[\p{Lu}][\p{L}\p{M}'’-]+(?:\s[\p{Lu}][\p{L}\p{M}'’-]+)?,\s[\p{Lu}][\p{L}\p{M}'’-]+(?:\s[\p{Lu}][\p{L}\p{M}'’-]+){0,2}(?:\s[\p{Lu}]\.)*(?:(?:,\s|,?\s(?:and|y|e|et|und|&)\s)[\p{Lu}][^.:]{2,60}?)?)\.\s/u.exec(raw);
  // Both name patterns may fit ("SURNAME, Given, y OTHER, Given."): the longer one keeps
  // the co-authors.
  let named = capsName && chicago ? (chicago[1].length > capsName[1].length ? chicago : capsName) : capsName || chicago;
  // "SURNAME, Given. & OTHER, Given. (eds.)." — co-authors after the full stop, then the role.
  if (named) {
    let end = named[1].length;
    const more = /^\.?\s*(?:&|y|and|e|et|und)\s+(?:[\p{Lu}][\p{L}\p{M}'’-]+\s?){1,3},\s[\p{Lu}][\p{L}\p{M}'’-]+(?:\s[\p{Lu}][\p{L}\p{M}'’-]+)?(?=[.,]\s)/u;
    for (let k = 0, m; k < 6 && (m = more.exec(raw.slice(end))); k++) end += m[0].length;
    const role = /^\.?\s*[([](?:eds?|dirs?|coords?|comps?|hrsg)\.?[)\]]/iu.exec(raw.slice(end));
    if (role) end += role[0].length;
    if (end !== named[1].length) named = [raw.slice(0, end), raw.slice(0, end)];
  }
  // "——." or "—Title": the same authors as the entry before (the caller fills them in).
  const dash = /^(?:[—―_]{1,}|-{2,}|–{2,})\s*[.,]?\s*(?:(?:eds?|dir|coord|comp|trad|trans)\.?[,.]?\s*)?/iu.exec(raw);
  if (dash) authorEnd = dash[0].length;
  else if (vancouver && !yearEarly) authorEnd = vancouver[1].length;
  else if (yearEarly) authorEnd = ref.yearAt;
  else if (quoted && quoted.index < raw.length * 0.6) authorEnd = quoted.index;
  // "SURNAME, Given. Chapter. In EDITOR (ed.). *Book*": the name pattern ends well before the
  // italic book title, which is not where the authors stop.
  else if (italics.length && named && named[1].length < italics[0].from - 3) authorEnd = named[1].length;
  else if (italics.length && italics[0].from > 3) authorEnd = italics[0].from;
  else if (named) authorEnd = named[1].length;
  else {
    // "Surname, Name: Title" (humanities) or "Surname AB, Other C. Title." (Vancouver).
    const colon = /^[^:]{3,80}?:\s/u.exec(raw);
    const period = /^(?:[^.]*?(?:\b\p{Lu}\.\s?)*)[^.]{3,}?[^\s.]{3,}\.\s/u.exec(raw);
    authorEnd = colon ? colon[0].length - 2 : period ? period[0].length - 2 : Math.min(raw.length, 60);
  }
  const authorSeg = raw.slice(0, Math.max(0, authorEnd));
  ref.authorText = authorSeg.replace(/[\s,.(:;]+$/, "").trim();
  ref.authors = authorSurnames(authorSeg);
  ref.etAl = ETAL.test(authorSeg);
  // Title: quoted, else italic, else the sentence after the year or the authors.
  if (quoted && (ref.yearAt == null || quoted.index > (authorEnd - 2) || quoted.index > ref.yearAt)) {
    ref.title = quoted[1].replace(/[,.]\s*$/, "").trim();
    const after = raw.slice(quoted.index + quoted[0].length);
    const it = italics.find((r) => r.from >= quoted.index + quoted[0].length);
    ref.container = it ? it.text.replace(/[,.]\s*$/, "") : (/^\s*[,.]?\s*(?:in:?\s+|en:?\s+)?([^,.(]{3,}?)(?=,|\.|\s\d|\s\()/iu.exec(after)?.[1] || "").trim();
  } else if (italics.length && italics[0].from >= Math.max(0, authorEnd - 2)) {
    const first = italics[0];
    // "Title of chapter. In Book Title" (APA): roman title before an italic container.
    const between = raw.slice(Math.max(0, (ref.yearAt != null && ref.yearAt < first.from ? raw.indexOf(")", ref.yearAt) + 1 || ref.yearAt + 4 : authorEnd)), first.from);
    const lead = between.replace(/^[\s.,:)]+/, "")
      // "… In: EDITOR, Given. & OTHER, Given. (eds.)." before the book: the editors may carry
      // periods of their own, so the cut starts at the sentence that opens with In/En.
      .replace(/(?:^|[.?!]\s+)(?:In|En):?\s+.{0,240}?[([](?:eds?|dirs?|coords?|comps?|hrsg)\.?[)\]][\s,.]*$/, "")
      .replace(/\s*(?:\bIn:?|\bEn:?)\s*(?:[^.]*?\(eds?\.?\)|[^.]*?\(dirs?\.?\)|[^.]*?\(coords?\.?\)|[^.]*?\(comps?\.?\))?[\s,.]*$/i, "").trim();
    if (lead.replace(/[^\p{L}]/gu, "").length >= 6 && lead.trim().split(/\s+/).length >= 2) { ref.title = lead.replace(/[.,]\s*$/, ""); ref.container = first.text.replace(/[,.]\s*\d*\s*$/, "").replace(/[,.]\s*$/, ""); }
    else { ref.title = first.text.replace(/[,.:]\s*$/, ""); const second = italics[1]; if (second) ref.container = second.text.replace(/[,.]\s*$/, ""); }
  } else {
    let start = authorEnd;
    if (yearEarly && ref.yearAt <= authorEnd + 2) {
      const close = raw.slice(ref.yearAt).search(/[).]\s/);
      start = close >= 0 ? ref.yearAt + close + 2 : ref.yearAt + 5;
    }
    const rest = raw.slice(Math.max(0, start)).replace(/^[\s.,:)]+/, "");
    const t = /^(.{8,}?[^\s.](?:[?!])?)(?:\.\s|[?!]\s|,\s(?=(?:in|en|vol|pp?\.|\d|[\p{Lu}][\p{L}]+(?:\s[\p{Lu}][\p{L}]+)?,\s(?:\d{4}|[\p{Lu}])))|\s\((?:ed|eds|trans|dir)\b|$)/iu.exec(rest);
    if (t) ref.title = t[1].trim();
    const after = t ? rest.slice(t[0].length) : "";
    const cont = /^\s*(in:?\s+|en:?\s+)?([^,.(0-9]{3,}?)(?=[,.;]\s?|\s\d|\s\(|$)/iu.exec(after);
    // A journal or a book "In": a city and a publisher are not a container.
    if (cont && (cont[1] || /\d{1,4}\s*\(\d|\bvol\.|;\s?\d|\d\s*[-–]\s*\d/i.test(after))) ref.container = cont[2].trim();
  }
  ref.title = ref.title.replace(/^["“'‘«]|["”'’»]$/gu, "").trim();
  const vi = /\b(\d{1,4})\s*\((\d{1,4}(?:[-–]\d{1,4})?)\)/u.exec(raw) || /\bvol(?:ume)?\.?\s*(\d{1,4})(?:[,.]?\s*(?:no|n[º°o]|núm|num|issue|iss)\.?\s*(\d{1,4}))?/iu.exec(raw);
  if (vi) { ref.volume = vi[1]; ref.issue = vi[2] || ""; }
  const pp = /\bpp?\.\s*(\d{1,5}\s*[-–]\s*\d{1,5}|\d{1,5})/iu.exec(raw) || /[,:]\s*(\d{1,5}\s*[-–]\s*\d{1,5})(?=[.;,]?\s*(?:$|https?|doi|\.))/u.exec(raw);
  if (pp) ref.pages = pp[1].replace(/\s+/g, "");
  return ref;
}

/** How sure the parse is that this is a bibliographic reference in its own right. */
export function referenceStrength(ref) {
  if (ref.doi || ref.isbns.length) return "identifier";
  const titleWords = titleTokens(ref.title).length;
  if (ref.authors.length && ref.year && titleWords >= 2) return "full";
  if (ref.authors.length && titleWords >= 3) return "full";
  if (ref.authors.length && (ref.year || titleWords)) return "partial";
  return "weak";
}

// ───────────────────────────────────────────────────────────── in-text citations

const NAME = "(?:(?:van|von|der|den|ten|ter|de|da|dos|das|del|della|di|du|le|la|mac|o['’]|d['’])\\s?){0,3}[\\p{Lu}][\\p{L}\\p{M}'’\\-]*[\\p{L}\\p{M}]";
const NAMES = `${NAME}(?:\\s*(?:,|&|\\band\\b|\\by\\b|\\be\\b|\\bund\\b|\\bet\\b)\\s*${NAME}){0,5}(?:,?\\s+(?:et\\s+al\\.?|y\\s+otros|et\\s+alii|u\\.\\s?a\\.))?`;
const YEAR = "(?:1[5-9]\\d\\d|20[0-4]\\d)[a-z]?(?:\\/\\d{2,4})?|n\\.\\s?d\\.|s\\.\\s?f\\.|in\\s+press|en\\s+prensa|forthcoming";
const LOCATOR = "(?:,|:)\\s*(?:(?:pp?|págs?|pág|S|chap|cap|ch|vol|fig|n|nn)\\.?\\s*)?\\d+(?:\\s*[-–]\\s*\\d+)?(?:\\s*,\\s*\\d+(?:\\s*[-–]\\s*\\d+)?)*(?:\\s*(?:f|ff|n|sq|sqq)\\.?)?";
const PREFIX = "(?:(?:see(?:\\s+also)?|cf\\.?|e\\.\\s?g\\.,?|i\\.\\s?e\\.,?|véase(?:\\s+también)?|vid\\.|cfr\\.|ver|también|also|for\\s+example|por\\s+ejemplo|compare|reviewed\\s+in)\\s+)?";
const PART_RE = new RegExp(`^\\s*${PREFIX}(${NAMES})(?:'s|’s)?\\s*,?\\s*((?:${YEAR})(?:\\s*,\\s*(?:${YEAR}))*)\\s*(${LOCATOR})?\\s*$`, "u");
const NARRATIVE_RE = new RegExp(`(${NAMES})(?:'s|’s)?\\s*\\(\\s*((?:${YEAR})(?:\\s*,\\s*(?:${YEAR}))*)\\s*(${LOCATOR})?\\s*\\)`, "gu");
const YEAR_ONLY = new RegExp(`(${YEAR})`, "gu");
const NUMERIC_RE = /\[\s*(\d{1,4}(?:\s*[-–—]\s*\d{1,4})?(?:\s*[,;]\s*\d{1,4}(?:\s*[-–—]\s*\d{1,4})?)*)\s*\]/gu;

/** Name list → surname keys, with the et al. flag. */
export function citationNames(names) {
  const etAl = ETAL.test(names);
  const parts = String(names).replace(ETAL, "").split(/\s*(?:,|&|\band\b|\by\b|\be\b|\bund\b|\bet\b)\s*/u).filter(Boolean);
  const keys = parts.map((p) => surnameKey(p)).filter((k) => k && !NAME_STOP.has(k));
  return { names: keys, etAl };
}

function locatorPages(loc) {
  if (!loc) return "";
  const m = /(\d+(?:\s*[-–]\s*\d+)?)/.exec(loc);
  if (!m) return "";
  if (/\b(?:chap|cap|ch|vol|fig|n|nn)\.?\s*\d/i.test(loc)) return "";
  return m[1].replace(/\s+/g, "");
}

function expandNumbers(list) {
  const out = [];
  for (const part of String(list).trim().split(/\s*[,;]\s*/)) {
    const r = /^(\d+)\s*[-–—]\s*(\d+)$/.exec(part);
    if (r) {
      const a = Number(r[1]), b = Number(r[2]);
      if (b >= a && b - a < 60) for (let n = a; n <= b; n++) out.push(n);
    } else if (/^\d+$/.test(part)) out.push(Number(part));
  }
  return out;
}

/**
 * In-text citations in a body stream: author-year in brackets (each part on its own),
 * narrative "Name (Year)", and numbers in square brackets. Offsets are stream offsets.
 */
export function findCitations(text) {
  const found = [];
  const taken = [];
  const free = (a, b) => !taken.some(([x, y]) => a < y && b > x);
  // Narrative first: "Name et al. (2001, p. 3)".
  NARRATIVE_RE.lastIndex = 0;
  let m;
  while ((m = NARRATIVE_RE.exec(text))) {
    const start = m.index, end = m.index + m[0].length;
    const { names, etAl } = citationNames(m[1]);
    if (!names.length) continue;
    // Keep the last three names: a capitalised word earlier in the sentence is rarely one.
    const years = [...m[2].matchAll(YEAR_ONLY)].map((y) => y[1]);
    const trimmed = names.slice(-3);
    years.forEach((y) => found.push({ kind: "narrative", from: start, to: end, names: trimmed, etAl, year: y, pages: locatorPages(m[3]), text: m[0] }));
    taken.push([start, end]);
  }
  // Brackets with author-year parts.
  const paren = /\(([^()]{3,400})\)/gu;
  while ((m = paren.exec(text))) {
    const start = m.index, end = m.index + m[0].length;
    if (!free(start, end) || !YEAR_RE.test(m[1]) && !/n\.\s?d\.|s\.\s?f\./.test(m[1])) continue;
    let offset = start + 1;
    for (const part of m[1].split(";")) {
      const pm = PART_RE.exec(part);
      if (pm) {
        const { names, etAl } = citationNames(pm[1]);
        const lead = part.length - part.trimStart().length;
        const years = [...pm[2].matchAll(YEAR_ONLY)].map((y) => y[1]);
        if (names.length) for (const y of years) found.push({ kind: "parenthetical", from: offset + lead, to: offset + part.trimEnd().length, names, etAl, year: y, pages: locatorPages(pm[3]), text: part.trim() });
      }
      offset += part.length + 1;
    }
    taken.push([start, end]);
  }
  const bracketRange = /\[\s*(\d{1,4})\s*\]\s*[-–—]\s*\[\s*(\d{1,4})\s*\]/gu;
  while ((m = bracketRange.exec(text))) {
    const a = Number(m[1]), b = Number(m[2]);
    if (b <= a || b - a > 60) continue;
    const start = m.index, end = m.index + m[0].length;
    found.push({ kind: "numeric", from: start + 1, to: end - 1, numbers: Array.from({ length: b - a + 1 }, (_, i) => a + i), text: m[0] });
    taken.push([start, end]);
  }
  NUMERIC_RE.lastIndex = 0;
  while ((m = NUMERIC_RE.exec(text))) {
    const start = m.index, end = m.index + m[0].length;
    if (!free(start, end)) continue;
    const numbers = expandNumbers(m[1]);
    if (!numbers.length) continue;
    // One mark per number or range, so each can be hovered on its own.
    let offset = start + 1;
    for (const piece of m[1].split(/([,;])/)) {
      if (piece === "," || piece === ";") { offset += 1; continue; }
      const nums = expandNumbers(piece);
      const lead = piece.length - piece.trimStart().length;
      if (nums.length) found.push({ kind: "numeric", from: offset + lead, to: offset + piece.trimEnd().length, numbers: nums, text: piece.trim() });
      offset += piece.length;
    }
  }
  return found.sort((a, b) => a.from - b.from);
}

/** DOIs and ISBNs anywhere in a stream. */
export function findIdentifiers(text) {
  const out = [];
  const doiRe = /\b(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/[^\s"<>{}]+)/giu;
  let m;
  while ((m = doiRe.exec(text))) {
    const doi = normDOI(m[1]);
    if (!doi) continue;
    const clean = m[0].replace(/[.,;:)\]}>'"’”]+$/u, "");
    out.push({ kind: "doi", from: m.index, to: m.index + clean.length, doi });
  }
  const isbnRe = /ISBN(?:-1[03])?\s*:?\s*((?:97[89][\s-]?)?(?:\d[\s-]?){9}[\dXx])/giu;
  while ((m = isbnRe.exec(text))) {
    const isbn = normISBN(m[1]);
    if (isbn) out.push({ kind: "isbn", from: m.index, to: m.index + m[0].length, isbn });
  }
  return out;
}

// ───────────────────────────────────────────────────────────── notes

const IBID = /^\s*(?:ibid(?:em)?|ib[ií]d(?:em)?|ib\.|id\.|idem|[ií]dem|ebd\.|ebenda)(?=[\s.,;:]|$)\.?,?\s*((?:pp?\.|págs?\.|pág\.|S\.)?\s*\d+(?:\s*[-–]\s*\d+)?)?/iu;
const OPCIT = /(?:op\.?\s*cit\.?|ob\.?\s*cit\.?|loc\.?\s*cit\.?|art\.?\s*cit\.?|a\.\s?a\.\s?O\.)/iu;

/** A note's own text classified: ibid, op. cit. or plain (with its references). */
export function classifyNote(text) {
  const t = String(text ?? "").trim();
  const ib = IBID.exec(t);
  if (ib) return { kind: "ibid", pages: locatorPages(ib[1] || ""), length: ib[0].length };
  const oc = OPCIT.exec(t);
  if (oc && oc.index < 120) {
    const names = authorSurnames(t.slice(0, oc.index));
    const loc = /(?:pp?\.|págs?\.|pág\.|S\.)?\s*(\d+(?:\s*[-–]\s*\d+)?)/u.exec(t.slice(oc.index + oc[0].length));
    return { kind: "opcit", names, pages: loc ? loc[1].replace(/\s+/g, "") : "", from: 0, to: oc.index + oc[0].length };
  }
  return { kind: "plain" };
}

/** Splits a note into the references it cites ("A, Title, 1990; B, Title, 1991"). */
export function noteSegments(text) {
  const out = [];
  let offset = 0;
  // Semicolons that separate references; commentary sentences stay attached.
  for (const piece of String(text).split(/;\s+(?=(?:(?:y|and|e|et|und|see|cf\.?|véase|vid\.|cfr\.|ver|also|también)\s+)*[\p{Lu}])/u)) {
    const lead = piece.length - piece.trimStart().length;
    out.push({ from: offset + lead, to: offset + piece.trimEnd().length, text: piece.trim() });
    offset += piece.length;
    const sep = String(text).slice(offset).match(/^;\s+/);
    if (sep) offset += sep[0].length;
  }
  return out;
}

/** Page number cited at the end of a reference in a note ("…, Verso, 1983, p. 36."). */
export function citedPages(segment) {
  const m = /(?:,|\.|:)\s*(?:pp?\.|págs?\.|pág\.|S\.|at)\s*(\d+(?:\s*[-–]\s*\d+)?)\s*(?:[.;]|$)/iu.exec(segment)
    || /,\s*(\d{1,4}(?:\s*[-–]\s*\d{1,4})?)\.?\s*$/u.exec(segment);
  return m ? m[1].replace(/\s+/g, "") : "";
}

/** Short-form note: "Surname, Short Title, 42." → names and short-title words. */
export function shortForm(segment) {
  const m = /^\s*([^,]{2,60}),\s*([^,]{3,120}?)(?:,\s*(?:pp?\.\s*)?(\d+(?:\s*[-–]\s*\d+)?))?\s*\.?\s*$/u.exec(segment);
  if (!m) return null;
  const names = authorSurnames(m[1]);
  const words = titleTokens(m[2].replace(/^["“'‘«]|["”'’»]$/gu, ""));
  if (!names.length || words.length < 1 || /\d{4}/.test(m[2])) return null;
  return { names, words, pages: m[3] ? m[3].replace(/\s+/g, "") : "" };
}
