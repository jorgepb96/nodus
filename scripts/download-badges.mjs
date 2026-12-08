// SVG badges for the README download table and header, written next to the
// generated counters by the Website deploy. They replace the Shields.io
// dynamic badges, so the counters do not depend on an external service or its
// image cache.
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const FONT = 'Verdana,Geneva,DejaVu Sans,sans-serif';
const MESSAGE_COLOR = '#374151';
const LABEL_COLOR = '#555';
const FLAT_PADDING = 5; // flat-square: 20px high, 5px each side
const FOR_THE_BADGE_PADDING = 12; // for-the-badge: 28px high, 12px each side
const FOR_THE_BADGE_SPACING = 1.25; // letter spacing at 10px
const INSTALLER_BADGES = {
  macosArm64: 'macos-arm64',
  macosIntel: 'macos-intel',
  windows: 'windows',
  linuxDeb: 'linux-deb',
  linuxRpm: 'linux-rpm',
  linuxAppImage: 'linux-appimage',
};

// Advance widths of Verdana at 11px, enough for the numbers and the one label
// these badges use. Values outside the table fall back to an average letter.
const VERDANA_WIDTHS = {
  ' ': 3.6, '!': 4.2, '"': 5.6, '#': 8.3, $: 7, '%': 10.5, '&': 8, "'": 3.1,
  '(': 4.7, ')': 4.7, '*': 7, '+': 8.3, ',': 3.6, '-': 4.6, '.': 3.6, '/': 4.6,
  ':': 4.2, ';': 4.2, '<': 8.3, '=': 8.3, '>': 8.3, '?': 6.5, '@': 11.4,
  '[': 4.7, '\\': 4.6, ']': 4.7, '^': 8.3, _: 7.7, '`': 4.2,
  0: 7, 1: 7, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 7, 8: 7, 9: 7,
  A: 8.6, B: 8.1, C: 8.1, D: 8.7, E: 7.6, F: 7.1, G: 8.9, H: 9, I: 4.4, J: 5.6,
  K: 8.2, L: 6.6, M: 11.3, N: 9.2, O: 9, P: 7.6, Q: 9, R: 8.2, S: 7.6, T: 7.6,
  U: 8.9, V: 8.6, W: 12, X: 8.2, Y: 8, Z: 7.6,
  a: 7.3, b: 7.6, c: 6.8, d: 7.6, e: 7.2, f: 4.6, g: 7.6, h: 7.6, i: 4.1, j: 4.6,
  k: 7.1, l: 4.1, m: 11.6, n: 7.6, o: 7.4, p: 7.6, q: 7.6, r: 5.2, s: 6.4,
  t: 5.1, u: 7.6, v: 7, w: 10.4, x: 6.9, y: 7, z: 6.2,
};

const round = (n) => Math.round(n * 100) / 100;
const escapeXml = (text) => String(text).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
})[c]);

function textWidth(text, { size = 11, bold = false, spacing = 0 } = {}) {
  let width = 0;
  for (const char of text) width += VERDANA_WIDTHS[char] ?? 7;
  return round(width * (size / 11) * (bold ? 1.06 : 1) + spacing * text.length);
}

const count = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
};

function flatSquare(value) {
  const text = String(count(value));
  const width = round(textWidth(text) + FLAT_PADDING * 2);
  const center = round((width / 2) * 10);
  const length = round(textWidth(text) * 10);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="${escapeXml(text)}">`
    + `<title>${escapeXml(text)}</title>`
    + `<g shape-rendering="crispEdges"><rect width="0" height="20" fill="${MESSAGE_COLOR}"/>`
    + `<rect x="0" width="${width}" height="20" fill="${MESSAGE_COLOR}"/></g>`
    + `<g fill="#fff" text-anchor="middle" font-family="${FONT}" text-rendering="geometricPrecision" font-size="110">`
    + `<text x="${center}" y="140" textLength="${length}" transform="scale(.1)">${escapeXml(text)}</text></g></svg>\n`
  );
}

function forTheBadge(label, value) {
  const labelText = String(label).toUpperCase();
  const valueText = String(count(value));
  const labelTextWidth = textWidth(labelText, { size: 10, spacing: FOR_THE_BADGE_SPACING });
  const valueTextWidth = textWidth(valueText, { size: 10, bold: true, spacing: FOR_THE_BADGE_SPACING });
  const labelWidth = round(labelTextWidth + FOR_THE_BADGE_PADDING * 2);
  const valueWidth = round(valueTextWidth + FOR_THE_BADGE_PADDING * 2);
  const width = round(labelWidth + valueWidth);
  const labelCenter = round((labelWidth / 2) * 10);
  const valueCenter = round((labelWidth + valueWidth / 2) * 10);
  const labelLength = round(labelTextWidth * 10);
  const valueLength = round(valueTextWidth * 10);
  const aria = escapeXml(`${labelText}: ${valueText}`);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="28" role="img" aria-label="${aria}">`
    + `<title>${aria}</title>`
    + `<g shape-rendering="crispEdges"><rect width="${labelWidth}" height="28" fill="${LABEL_COLOR}"/>`
    + `<rect x="${labelWidth}" width="${valueWidth}" height="28" fill="${MESSAGE_COLOR}"/></g>`
    + `<g fill="#fff" text-anchor="middle" font-family="${FONT}" text-rendering="geometricPrecision" font-size="100">`
    + `<text transform="scale(.1)" x="${labelCenter}" y="175" textLength="${labelLength}">${escapeXml(labelText)}</text>`
    + `<text transform="scale(.1)" x="${valueCenter}" y="175" textLength="${valueLength}" font-weight="bold">${escapeXml(valueText)}</text>`
    + '</g></svg>\n'
  );
}

/** Every README badge, keyed by its path below the generated data folder. */
export function badgeFiles(stats) {
  const files = new Map();
  const latest = stats?.latest ?? {};
  for (const [key, slug] of Object.entries(INSTALLER_BADGES)) {
    files.set(`badges/${slug}.svg`, flatSquare(stats?.installers?.[key]));
    files.set(`badges/${slug}-latest.svg`, flatSquare(latest.installers?.[key]));
  }
  files.set('badges/zotero.svg', flatSquare(stats?.zotero));
  files.set('badges/zotero-latest.svg', flatSquare(latest.zotero));
  files.set('badges/total.svg', flatSquare(stats?.total));
  files.set('badges/total-latest.svg', flatSquare(latest.total));
  files.set('badges/overall.svg', flatSquare(stats?.overall));
  files.set('badges/overall-latest.svg', flatSquare(latest.overall));
  files.set('badges/downloads.svg', forTheBadge('Downloads', stats?.overall));
  return files;
}

/** Writes the badges below <folder>/badges and returns their relative paths. */
export async function writeBadges(folder, stats) {
  const files = badgeFiles(stats);
  await mkdir(path.join(folder, 'badges'), { recursive: true });
  for (const [relative, svg] of files) {
    const file = path.join(folder, relative);
    await writeFile(file + '.tmp', svg);
    await rename(file + '.tmp', file);
  }
  return [...files.keys()];
}
