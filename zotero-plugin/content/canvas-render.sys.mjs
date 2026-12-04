// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only

/* Nodus for Zotero — Research Canvas rendering.
 *
 * One source of truth for how a card, a shape, a drawing and a connection look. The window
 * puts this markup on screen, and the SVG/PNG/PDF export wraps the very same markup in a
 * standalone SVG with CARD_CSS, so an export always matches the canvas.
 *
 * Pure strings: every value that comes from the user or from Zotero is escaped here. Rich
 * HTML (free notes, Zotero notes) arrives already sanitized by the window.
 */
import * as core from "./canvas-core.sys.mjs";

const esc = core.escapeHtml;

/** Lucide icons (MIT), stroke 2, 24×24. */
export const ICONS = {
  select: '<path d="M4.04 4.25a.5.5 0 0 1 .62-.63l15.4 5.62a.5.5 0 0 1-.02.95l-6.2 1.9a1 1 0 0 0-.66.66l-1.9 6.2a.5.5 0 0 1-.95.02z"/>',
  hand: '<path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v2"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
  note: '<path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z"/><path d="M15 3v4a2 2 0 0 0 2 2h4"/>',
  sticky: '<path d="M15.5 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3Z"/><path d="M14 3v4a2 2 0 0 0 2 2h5"/><path d="M8 13h8"/><path d="M8 17h5"/>',
  text: '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>',
  shapes: '<path d="M8.3 10a.7.7 0 0 1-.63-1.06l3.7-6.05a.7.7 0 0 1 1.2 0l3.7 6.05A.7.7 0 0 1 15.7 10z"/><rect x="3" y="14" width="7" height="7" rx="1"/><circle cx="17.5" cy="17.5" r="3.5"/>',
  connect: '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
  pen: '<path d="M12 20h9"/><path d="M16.38 3.62a1 1 0 0 1 3 3L7.37 18.64a2 2 0 0 1-.86.5l-2.87.84a.5.5 0 0 1-.62-.62l.84-2.87a2 2 0 0 1 .5-.86z"/>',
  highlighter: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  eraser: '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>',
  media: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  youtube: '<path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17"/><path d="m10 15 5-3-5-3z"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  pdf: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  todo: '<rect x="3" y="5" width="6" height="6" rx="1"/><path d="m3 17 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  group: '<path d="M5 3a2 2 0 0 0-2 2"/><path d="M19 3a2 2 0 0 1 2 2"/><path d="M21 19a2 2 0 0 1-2 2"/><path d="M5 21a2 2 0 0 1-2-2"/><path d="M9 3h1"/><path d="M9 21h1"/><path d="M14 3h1"/><path d="M14 21h1"/><path d="M3 9v1"/><path d="M21 9v1"/><path d="M3 14v1"/><path d="M21 14v1"/>',
  comment: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  canvas: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><path d="M10 6.5h4"/><path d="M17.5 10v4"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/>',
  quote: '<path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h3a1 1 0 0 1 1 1v1a2 2 0 0 1-2 2h-1a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1h1a4 4 0 0 0 4-4V5a2 2 0 0 0-2-2z"/><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h3a1 1 0 0 1 1 1v1a2 2 0 0 1-2 2H6a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1h1a4 4 0 0 0 4-4V5a2 2 0 0 0-2-2z"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  unlink: '<path d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71"/><path d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71"/><path d="M8 2v3"/><path d="M2 8h3"/><path d="M16 22v-3"/><path d="M22 16h-3"/>',
  play: '<path d="M6 3v18l15-9Z" fill="currentColor"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
  redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  present: '<path d="M2 3h20"/><path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3"/><path d="m7 21 5-5 5 5"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  "chevron-right": '<path d="m9 18 6-6-6-6"/>',
  "chevrons-left": '<path d="m11 17-5-5 5-5"/><path d="m18 17-5-5 5-5"/>',
  "chevrons-right": '<path d="m6 17 5-5-5-5"/><path d="m13 17 5-5-5-5"/>',
  grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
  fit: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  map: '<path d="M14.1 4.3 9.9 2.2a2 2 0 0 0-1.8 0L3.6 4.5A1 1 0 0 0 3 5.4v14.2a1 1 0 0 0 1.4.9l4.5-2.2a2 2 0 0 1 1.8 0l4.2 2.1a2 2 0 0 0 1.8 0l4.7-2.3a1 1 0 0 0 .6-.9V3.9a1 1 0 0 0-1.4-.9l-4.7 2.3a2 2 0 0 1-1.8 0z"/><path d="M15 5.8v15"/><path d="M9 3.2v15"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  "folder-open": '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
  library: '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>',
  archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  pencil: '<path d="M21.17 6.81a1 1 0 0 0-3.98-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  "align-left": '<rect width="6" height="16" x="4" y="2" rx="2"/><rect width="9" height="6" x="9" y="9" rx="2"/><path d="M22 22H2"/>',
  bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
  italic: '<line x1="19" x2="10" y1="4" y2="4"/><line x1="14" x2="5" y1="20" y2="20"/><line x1="15" x2="9" y1="4" y2="20"/>',
  underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><line x1="4" x2="20" y1="20" y2="20"/>',
  strike: '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" x2="20" y1="12" y2="12"/>',
  h1: '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="m17 12 3-2v8"/>',
  h2: '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="M21 18h-4c0-4 4-3 4-6 0-1.5-2-2.5-4-1"/>',
  list: '<path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/>',
  "list-ordered": '<path d="M10 12h11"/><path d="M10 18h11"/><path d="M10 6h11"/><path d="M4 10h2"/><path d="M4 6h1v4"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  checklist: '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  locate: '<line x1="2" x2="5" y1="12" y2="12"/><line x1="19" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="5"/><line x1="12" x2="12" y1="19" y2="22"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  grip: '<circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  tag: '<path d="M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.42l8.7 8.7a2.43 2.43 0 0 0 3.42 0l6.58-6.58a2.43 2.43 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
  filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z"/>',
  "ungroup": '<rect width="8" height="6" x="5" y="4" rx="1"/><rect width="8" height="6" x="11" y="14" rx="1"/>',
  star: '<path d="M11.52 2.3a.53.53 0 0 1 .95 0l2.31 4.68a2.1 2.1 0 0 0 1.6 1.16l5.16.75a.53.53 0 0 1 .3.9l-3.74 3.64a2.1 2.1 0 0 0-.61 1.88l.88 5.14a.53.53 0 0 1-.77.56l-4.62-2.43a2.1 2.1 0 0 0-1.97 0L6.4 21.01a.53.53 0 0 1-.77-.56l.88-5.14a2.1 2.1 0 0 0-.61-1.88L2.16 9.8a.53.53 0 0 1 .3-.9l5.16-.76a2.1 2.1 0 0 0 1.6-1.16z"/>',
  template: '<rect width="18" height="7" x="3" y="3" rx="1"/><rect width="9" height="7" x="3" y="14" rx="1"/><rect width="5" height="7" x="16" y="14" rx="1"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  h1: '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="m17 12 3-2v8"/>',
  h2: '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="M21 18h-4c0-4 4-3 4-6 0-1.5-2-2.5-4-1"/>',
  maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  "panel-left": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  "panel-right": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>',
  keyboard: '<path d="M10 8h.01"/><path d="M12 12h.01"/><path d="M14 8h.01"/><path d="M16 12h.01"/><path d="M18 8h.01"/><path d="M6 8h.01"/><path d="M7 16h10"/><path d="M8 12h.01"/><rect width="20" height="16" x="2" y="4" rx="2"/>',
  save: '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7"/><path d="M7 3v4a1 1 0 0 0 1 1h7"/>',
  "arrow-left": '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  "arrow-right": '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  paste: '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
};
export function icon(name, size = 16, extra = "") {
  const p = ICONS[name];
  if (!p) return "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${p}</svg>`;
}

// ───────────────────────────── colours

/** CSS custom properties for an element's colour: a named colour or a hex. */
export function colorStyle(color) {
  const c = core.colorValue(color);
  if (core.isHex(c)) return `--tint:color-mix(in srgb, ${c} 20%, var(--rc-card-bg));--accent:${c};`;
  return "";
}
export function colorClass(color) { const c = core.colorValue(color); return core.isHex(c) ? "c-custom" : "c-" + c; }

// ───────────────────────────── cards

const ANN_TYPES = { highlight: "t.highlight", underline: "t.underline", note: "t.annNote", text: "t.annText", image: "t.annImage", ink: "t.annInk" };
const fmtKB = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : n > 1024 ? Math.round(n / 1024) + " KB" : n ? n + " B" : "");
function domainOf(url) { try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }
function plainComment(html) { return core.plainText(String(html || "").replace(/<br\s*\/?>/gi, "\n")); }
function multiline(s) { return esc(s).replace(/\n/g, "<br>"); }

/** The inner markup of an element. ctx: {t, src(el, which) → URL, lang, live}. */
export function cardHtml(el, ctx) {
  const t = ctx.t || ((k) => k);
  const d = el.data || {};
  const c = d.cache || {};
  const missing = d.missing ? `<span class="rc-missing" title="${esc(t("card.missingTip"))}">${icon("unlink", 12)}${esc(t("card.missing"))}</span>` : "";
  switch (el.type) {
    case "zotero-annotation": {
      const mode = core.DISPLAY_MODES.includes(d.display) ? d.display : "both";
      const img = (c.annType === "image" || c.annType === "ink") ? ctx.src(el, "annotation") : "";
      const showText = (mode === "text" || mode === "both") && c.text;
      const showComment = (mode === "comment" || mode === "both") && c.comment;
      const parts = [`<div class="rc-kicker">${esc(c.title || t("card.untitled"))}</div>`];
      if (mode !== "meta" && (c.annType === "image" || c.annType === "ink")) parts.push(img ? `<img class="rc-annimg" src="${esc(img)}" alt="" draggable="false">` : `<div class="rc-annimg rc-loading"></div>`);
      if (showText) parts.push(`<div class="rc-quote">${multiline(c.text)}</div>`);
      if (showComment) parts.push(`<div class="rc-zcomment">${icon("comment", 12)}<span>${multiline(plainComment(c.comment))}</span></div>`);
      if (mode === "meta" || (!showText && !showComment && !img)) parts.push(`<div class="rc-meta">${esc([[].concat(c.authors || []).slice(0, 3).join(", "), c.year].filter(Boolean).join(" · "))}</div>`);
      const foot = [c.page ? (t("card.page") + " " + c.page) : "", t(ANN_TYPES[c.annType] || "t.annotation")].filter(Boolean).join(" · ");
      parts.push(`<div class="rc-foot"><span>${esc(foot)}</span>${missing}</div>`);
      return `<div class="rc-card rc-zcard ${colorClass(el.style.color)}" style="${colorStyle(el.style.color)}">${parts.join("")}</div>`;
    }
    case "zotero-item": {
      const authors = [].concat(c.authors || []);
      const by = authors.length > 3 ? authors.slice(0, 3).join(", ") + " " + t("card.etAl") : authors.join(", ");
      return `<div class="rc-card rc-zcard rc-ref ${colorClass(el.style.color)}" style="${colorStyle(el.style.color)}">`
        + `<div class="rc-kicker">${icon("book", 11)}${esc(t("card.reference"))}${c.itemType ? " · " + esc(c.itemType) : ""}</div>`
        + `<div class="rc-title">${esc(c.title || t("card.untitled"))}</div>`
        + (by || c.year ? `<div class="rc-meta">${esc([by, c.year].filter(Boolean).join(" · "))}</div>` : "")
        + (c.publication ? `<div class="rc-pub">${esc(c.publication)}</div>` : "")
        + ((c.tags || []).length ? `<div class="rc-tags">${c.tags.slice(0, 6).map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : "")
        + (missing ? `<div class="rc-foot">${missing}</div>` : "") + "</div>";
    }
    case "zotero-note":
      return `<div class="rc-card rc-zcard rc-znote ${colorClass(el.style.color)}" style="${colorStyle(el.style.color)}">`
        + `<div class="rc-kicker">${icon("note", 11)}${esc(t("card.zoteroNote"))}${c.parentTitle ? " · " + esc(c.parentTitle) : ""}</div>`
        + `<div class="rc-rich rc-fade">${c.html || esc(c.title || "")}</div>${missing ? `<div class="rc-foot">${missing}</div>` : ""}</div>`;
    case "note": {
      const label = d.label ? `<div class="rc-kicker">${esc(d.label)}</div>` : "";
      return `<div class="rc-card rc-note ${d.sticky ? "rc-sticky " : ""}${colorClass(el.style.color)}" style="${colorStyle(el.style.color)}${fontStyle(el)}">${label}<div class="rc-rich rc-edit" data-placeholder="${esc(t("card.notePlaceholder"))}">${d.html || ""}</div></div>`;
    }
    case "text":
      return `<div class="rc-textblock rc-v-${esc(d.variant || "text")}" style="${fontStyle(el)}${el.style.color && el.style.color !== "default" ? "--accent:" + (core.isHex(el.style.color) ? el.style.color : core.ACCENT_HEX[el.style.color]) + ";" : ""}"><div class="rc-rich rc-edit" data-placeholder="${esc(t(d.variant === "title" ? "card.titlePlaceholder" : d.variant === "heading" ? "card.headingPlaceholder" : "card.textPlaceholder"))}">${d.html || ""}</div></div>`;
    case "image": {
      const src = ctx.src(el, "image");
      return `<div class="rc-imagecard">${src ? `<img src="${esc(src)}" alt="${esc(d.alt || "")}" draggable="false">` : `<div class="rc-ph">${icon("image", 28)}</div>`}${d.caption ? `<div class="rc-caption">${esc(d.caption)}</div>` : ""}${d.missing ? `<div class="rc-foot">${missing}</div>` : ""}</div>`;
    }
    case "file": {
      const isPdf = /pdf/i.test(d.mime || c.mime || "") || /\.pdf$/i.test(d.name || "");
      const sub = d.ref ? (c.parentTitle || t("card.zoteroFile")) : [d.mime ? d.mime.split("/").pop().toUpperCase() : "", fmtKB(d.size)].filter(Boolean).join(" · ");
      return `<div class="rc-card rc-filecard"><div class="rc-fileicon${isPdf ? " rc-pdf" : ""}">${icon(isPdf ? "pdf" : "file", 22)}</div><div class="rc-filebody"><div class="rc-title rc-ellipsis">${esc(d.name || c.title || t("card.file"))}</div><div class="rc-meta rc-ellipsis">${esc(sub)}</div>${missing || (d.missing ? "" : "")}</div><span class="rc-open" data-act="open" title="${esc(t("act.open"))}">${icon("external", 14)}</span></div>`;
    }
    case "link": {
      const thumb = d.thumbnail || d.thumbAsset ? ctx.src(el, "thumb") : "";
      const fav = d.favicon || d.faviconAsset ? ctx.src(el, "favicon") : "";
      return `<div class="rc-card rc-linkcard">${thumb ? `<div class="rc-thumb"><img src="${esc(thumb)}" alt="" draggable="false"></div>` : ""}<div class="rc-linkbody">`
        + `<div class="rc-kicker">${fav ? `<img class="rc-fav" src="${esc(fav)}" alt="">` : icon("globe", 11)}${esc(domainOf(d.url))}</div>`
        + `<div class="rc-title">${esc(d.title || d.url)}</div>${d.description ? `<div class="rc-desc">${esc(d.description)}</div>` : ""}</div><span class="rc-open" data-act="open" title="${esc(t("act.openLink"))}">${icon("external", 14)}</span></div>`;
    }
    case "youtube": {
      const thumb = ctx.src(el, "thumb");
      return `<div class="rc-card rc-ytcard"><div class="rc-ytframe" data-act="play">${thumb ? `<img src="${esc(thumb)}" alt="" draggable="false">` : ""}<span class="rc-play">${icon("play", 22)}</span>${d.start ? `<span class="rc-yttime">${esc(core.formatTime(d.start))}</span>` : ""}</div>`
        + `<div class="rc-ytbody"><div class="rc-title rc-ellipsis">${esc(d.title || t("card.video"))}</div><div class="rc-meta">${icon("youtube", 12)}YouTube${d.start ? " · " + esc(t("card.from", { name: core.formatTime(d.start) })) : ""}</div></div></div>`;
    }
    case "shape": {
      const stroke = el.style.stroke || "";
      const dash = el.style.strokeStyle === "dashed" ? ' stroke-dasharray="8 6"' : el.style.strokeStyle === "dotted" ? ' stroke-dasharray="1.5 5" stroke-linecap="round"' : "";
      const sw = Number(el.style.strokeWidth ?? 1.5);
      const line = d.shape === "line";
      const inset = { diamond: "22% 18%", triangle: "42% 18% 6%", hexagon: "10% 16%", ellipse: "14% 14%", circle: "16% 16%", callout: "6% 8% 26%", star: "34% 30% 26%", cloud: "22% 16% 18%", cylinder: "22% 8% 10%", parallelogram: "8% 16%", document: "8% 8% 18%" }[d.shape] || "8px 10px";
      return `<div class="rc-shape ${colorClass(el.style.color)}" style="${colorStyle(el.style.color)}${fontStyle(el)}"><svg xmlns="http://www.w3.org/2000/svg" class="rc-shape-svg" width="${el.w}" height="${el.h}" viewBox="0 0 ${el.w} ${el.h}" overflow="visible"><path d="${core.shapePath(d.shape, el.w, el.h)}" class="rc-shape-path${line ? " rc-line" : ""}"${stroke ? ` style="stroke:${esc(stroke)}"` : ""} stroke-width="${line ? Math.max(sw, 2) : sw}"${dash}/></svg>`
        + (line ? "" : `<div class="rc-shape-text rc-rich rc-edit" style="padding:${inset}" data-placeholder="">${d.html || ""}</div>`) + "</div>";
    }
    case "draw": {
      const sx = el.w / (d.baseW || el.w || 1), sy = el.h / (d.baseH || el.h || 1);
      return `<svg xmlns="http://www.w3.org/2000/svg" class="rc-draw" width="${el.w}" height="${el.h}" viewBox="0 0 ${el.w} ${el.h}" overflow="visible"><path d="${core.strokePath(d.points || [], sx, sy)}" fill="none" stroke="${esc(el.style.stroke || "#1f2430")}" stroke-width="${Number(el.style.strokeWidth) || 3}" stroke-linecap="round" stroke-linejoin="round"${d.tool === "highlighter" ? ' style="mix-blend-mode:multiply"' : ""}/></svg>`;
    }
    case "todo": {
      const items = d.items || [];
      const done = items.filter((i) => i.done).length;
      return `<div class="rc-card rc-todo ${colorClass(el.style.color)}" style="${colorStyle(el.style.color)}"><div class="rc-todohead"><span class="rc-title rc-edit-title" data-field="title" data-placeholder="${esc(t("card.todoTitle"))}">${esc(d.title || "")}</span><span class="rc-progress">${done}/${items.length}</span></div>`
        + `<ul class="rc-todolist">${items.map((it, i) => `<li class="${it.done ? "rc-done" : ""}" data-i="${i}"><span class="rc-box" data-act="toggle" data-i="${i}">${it.done ? icon("check", 11) : ""}</span><span class="rc-todotext" data-i="${i}">${esc(it.text)}</span><span class="rc-del" data-act="del-item" data-i="${i}" title="${esc(t("act.delete"))}">${icon("x", 11)}</span></li>`).join("")}</ul>`
        + `<div class="rc-addtask" data-act="add-item">${icon("plus", 12)}${esc(t("card.addTask"))}</div></div>`;
    }
    case "group":
      return `<div class="rc-group ${colorClass(el.style.color)}${el.style.strokeStyle === "solid" ? " rc-solid" : ""}" style="${colorStyle(el.style.color)}"><div class="rc-grouptitle rc-edit-title" data-field="title" data-placeholder="${esc(t("card.groupTitle"))}">${esc(d.title || "")}</div></div>`;
    case "canvas-link":
      return `<div class="rc-card rc-cvlink" data-act="open-canvas"><div class="rc-fileicon">${icon("canvas", 22)}</div><div class="rc-filebody"><div class="rc-kicker">Research Canvas</div><div class="rc-title rc-ellipsis">${esc((c && c.name) || t("card.canvasLink"))}</div>${d.missing ? missing : `<div class="rc-meta">${esc(t("card.openCanvas"))}</div>`}</div>${icon("external", 14)}</div>`;
    default:
      return "";
  }
}
function fontStyle(el) {
  const s = el.style || {};
  let out = "";
  if (s.fontSize) out += `font-size:${Number(s.fontSize)}px;`;
  if (s.fontFamily) out += `font-family:${s.fontFamily === "serif" ? "Georgia, 'Times New Roman', serif" : s.fontFamily === "mono" ? "ui-monospace, Menlo, Consolas, monospace" : "inherit"};`;
  if (s.align) out += `text-align:${["left", "center", "right"].includes(s.align) ? s.align : "left"};`;
  if (s.textColor && core.isHex(s.textColor)) out += `color:${s.textColor};`;
  if (s.bold) out += "font-weight:650;";
  return out;
}

// ───────────────────────────── connections

export function dashArray(dash, width) {
  if (dash === "dashed") return `${Math.round(width * 4 + 4)} ${Math.round(width * 3 + 3)}`;
  if (dash === "dotted") return `0.1 ${Math.round(width * 2.5 + 3)}`;
  return "";
}
/** The SVG of one connection: the visible line, the end caps and a wide invisible hit area. */
export function edgeSvg(edge, geom, { selected = false, hit = true } = {}) {
  const s = edge.style;
  const dash = dashArray(s.dash, s.width);
  let out = `<path class="rc-edge-line" d="${geom.d}" fill="none" stroke="${esc(s.color)}" stroke-width="${s.width}" stroke-opacity="${s.opacity}" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
  for (const [which, cap, p, angle] of [["start", s.startCap, geom.start, geom.startAngle], ["end", s.endCap, geom.end, geom.endAngle]]) {
    const cp = core.capPath(cap, s.width);
    if (!cp) continue;
    const deg = (angle * 180) / Math.PI;
    out += `<path class="rc-cap rc-cap-${which}" d="${cp.d}" transform="translate(${round(p.x)} ${round(p.y)}) rotate(${round(deg)})" fill="${cp.fill ? esc(s.color) : "none"}" stroke="${esc(s.color)}" stroke-width="${s.width}" stroke-opacity="${s.opacity}" fill-opacity="${s.opacity}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if (selected) out = `<path class="rc-edge-halo" d="${geom.d}" fill="none" stroke-width="${s.width + 8}" stroke-linecap="round"/>` + out;
  if (hit) out += `<path class="rc-edge-hit" d="${geom.d}" fill="none" stroke="transparent" stroke-width="${Math.max(14, s.width + 10)}" data-edge="${esc(edge.id)}"/>`;
  return out;
}
const round = (n) => Math.round(n * 10) / 10;
export function labelPosition(edge, geom) {
  const p = core.pointAlong(geom.points, edge.label?.t ?? 0.5);
  return { x: p.x + (edge.label?.dx || 0), y: p.y + (edge.label?.dy || 0) };
}

// ───────────────────────────── stylesheet shared by the window and exports

/** Card styles. The window adds dark-theme values; exports use these light ones. */
export const CARD_CSS = `
.rc-root, .rc-export {
  --rc-card-bg: #ffffff; --rc-card-fg: #1f2430; --rc-muted: #6b7280; --rc-border: rgba(15,23,42,.13);
  --rc-shadow: 0 1px 2px rgba(15,23,42,.06), 0 4px 14px rgba(15,23,42,.06);
  --rc-default: #ffffff; --rc-yellow: #fffbea; --rc-red: #fbecee; --rc-orange: #fdf1e3; --rc-green: #ecf6ef; --rc-blue: #ecf3fa; --rc-purple: #f3effb; --rc-gray: #f3f3f5;
  --rc-default-a: #c5c8cf; --rc-yellow-a: #d9b23a; --rc-red-a: #cc2936; --rc-orange-a: #e08a2e; --rc-green-a: #5b8c6e; --rc-blue-a: #4a86c5; --rc-purple-a: #8b6fd1; --rc-gray-a: #8b8f98;
  --rc-sticky-yellow: #fff1a8; --rc-sticky-red: #ffd7dc; --rc-sticky-orange: #ffdcb8; --rc-sticky-green: #d4f0dc; --rc-sticky-blue: #d4e7fb; --rc-sticky-purple: #e6dcfb; --rc-sticky-gray: #e7e7ea; --rc-sticky-default: #ffffff;
}
.c-default { --tint: var(--rc-default); --accent: var(--rc-default-a); --sticky: var(--rc-sticky-default); }
.c-yellow { --tint: var(--rc-yellow); --accent: var(--rc-yellow-a); --sticky: var(--rc-sticky-yellow); }
.c-red { --tint: var(--rc-red); --accent: var(--rc-red-a); --sticky: var(--rc-sticky-red); }
.c-orange { --tint: var(--rc-orange); --accent: var(--rc-orange-a); --sticky: var(--rc-sticky-orange); }
.c-green { --tint: var(--rc-green); --accent: var(--rc-green-a); --sticky: var(--rc-sticky-green); }
.c-blue { --tint: var(--rc-blue); --accent: var(--rc-blue-a); --sticky: var(--rc-sticky-blue); }
.c-purple { --tint: var(--rc-purple); --accent: var(--rc-purple-a); --sticky: var(--rc-sticky-purple); }
.c-gray { --tint: var(--rc-gray); --accent: var(--rc-gray-a); --sticky: var(--rc-sticky-gray); }
.c-custom { --sticky: var(--tint); }
.rc-card { position: absolute; inset: 0; display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; overflow: hidden;
  background: var(--tint, var(--rc-card-bg)); color: var(--rc-card-fg); border: 1px solid color-mix(in srgb, var(--accent, #c5c8cf) 55%, transparent);
  border-radius: 10px; box-shadow: var(--rc-shadow); font: 13.5px/1.42 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; text-align: left; }
.rc-zcard { border-left: 4px solid var(--accent, #c5c8cf); padding-left: 14px; }
.rc-kicker { display: flex; align-items: center; gap: 5px; min-width: 0; font-size: 10.5px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: color-mix(in srgb, var(--accent, #6b7280) 78%, var(--rc-card-fg)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 0 0 auto; }
.rc-kicker svg { flex: 0 0 auto; }
.rc-title { font-weight: 650; font-size: 1.06em; line-height: 1.3; overflow-wrap: anywhere; }
.rc-meta { color: var(--rc-muted); font-size: .9em; display: flex; align-items: center; gap: 5px; }
.rc-pub { font-style: italic; color: var(--rc-muted); font-size: .9em; }
.rc-quote { font-size: 1.04em; line-height: 1.45; overflow: hidden; flex: 1 1 auto; overflow-wrap: anywhere; }
.rc-zcomment { display: flex; gap: 6px; align-items: flex-start; font-size: .94em; color: color-mix(in srgb, var(--rc-card-fg) 82%, var(--rc-muted)); font-style: italic; overflow: hidden; flex: 0 1 auto; }
.rc-zcomment svg { margin-top: 3px; color: var(--accent, #cc2936); flex: 0 0 auto; }
.rc-foot { margin-top: auto; display: flex; align-items: center; justify-content: space-between; gap: 8px; color: var(--rc-muted); font-size: .86em; flex: 0 0 auto; }
.rc-annimg { width: 100%; flex: 1 1 auto; min-height: 40px; object-fit: contain; border-radius: 6px; background: rgba(127,127,127,.08); }
.rc-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.rc-tags span { font-size: 10.5px; padding: 1px 7px; border-radius: 99px; background: color-mix(in srgb, var(--accent, #9ca3af) 16%, transparent); color: var(--rc-card-fg); }
.rc-missing { display: inline-flex; align-items: center; gap: 4px; padding: 1px 7px; border-radius: 99px; background: rgba(185,28,28,.1); color: #b91c1c; font-size: 10.5px; font-weight: 600; white-space: nowrap; }
.rc-rich { overflow-wrap: anywhere; }
.rc-rich > :first-child { margin-top: 0; }
.rc-rich > :last-child { margin-bottom: 0; }
.rc-rich p { margin: 0 0 .5em; }
.rc-rich h1 { font-size: 1.5em; margin: 0 0 .35em; line-height: 1.2; }
.rc-rich h2 { font-size: 1.25em; margin: 0 0 .35em; line-height: 1.25; }
.rc-rich h3 { font-size: 1.08em; margin: 0 0 .3em; }
.rc-rich ul, .rc-rich ol { margin: 0 0 .5em; padding-left: 1.3em; }
.rc-rich a { color: var(--accent, #cc2936); }
.rc-rich blockquote { margin: 0 0 .5em; padding-left: .8em; border-left: 3px solid var(--accent, #c5c8cf); color: var(--rc-muted); }
.rc-rich ul.checklist { list-style: none; padding-left: 0; }
.rc-rich ul.checklist li { position: relative; padding-left: 1.55em; }
.rc-rich ul.checklist li::before { content: ""; position: absolute; left: 0; top: .22em; width: .95em; height: .95em; border: 1.5px solid var(--accent, #9ca3af); border-radius: 3px; box-sizing: border-box; background: var(--rc-card-bg); }
.rc-rich ul.checklist li[data-checked="true"] { color: var(--rc-muted); text-decoration: line-through; }
.rc-rich ul.checklist li[data-checked="true"]::before { background: var(--accent, #9ca3af) url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E") center/80% no-repeat; }
.rc-fade { flex: 1 1 auto; overflow: hidden; -webkit-mask-image: linear-gradient(#000 78%, transparent); mask-image: linear-gradient(#000 78%, transparent); }
.rc-note .rc-rich { flex: 1 1 auto; overflow: hidden; }
.rc-sticky { border: 0; border-radius: 3px; background: var(--sticky); box-shadow: 0 1px 1px rgba(0,0,0,.08), 0 8px 18px -6px rgba(0,0,0,.22); }
.rc-textblock { position: absolute; inset: 0; color: var(--rc-card-fg); font: 15px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; overflow: hidden; }
.rc-v-title { font-weight: 720; letter-spacing: -.015em; line-height: 1.15; }
.rc-v-heading { font-weight: 680; color: var(--accent, var(--rc-card-fg)); letter-spacing: .01em; }
.rc-imagecard { position: absolute; inset: 0; display: flex; flex-direction: column; border-radius: 8px; overflow: hidden; background: var(--rc-card-bg); box-shadow: var(--rc-shadow); border: 1px solid var(--rc-border); }
.rc-imagecard img { flex: 1 1 auto; min-height: 0; width: 100%; object-fit: cover; display: block; }
.rc-caption { padding: 6px 10px; font: 12px/1.35 system-ui, sans-serif; color: var(--rc-muted); flex: 0 0 auto; }
.rc-ph { flex: 1; display: grid; place-items: center; color: var(--rc-muted); background: rgba(127,127,127,.08); }
.rc-filecard, .rc-cvlink { flex-direction: row; align-items: center; gap: 12px; }
.rc-fileicon { width: 44px; height: 44px; border-radius: 10px; display: grid; place-items: center; flex: 0 0 auto; background: rgba(127,127,127,.12); color: var(--rc-muted); }
.rc-fileicon.rc-pdf { background: rgba(204,41,54,.1); color: #cc2936; }
.rc-filebody { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; }
.rc-ellipsis { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rc-open { color: var(--rc-muted); flex: 0 0 auto; cursor: pointer; }
.rc-linkcard { padding: 0; gap: 0; }
.rc-thumb { flex: 1 1 auto; min-height: 0; overflow: hidden; background: rgba(127,127,127,.08); }
.rc-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.rc-linkbody { padding: 10px 14px 12px; display: flex; flex-direction: column; gap: 4px; flex: 0 0 auto; min-width: 0; }
.rc-linkcard > .rc-open { position: absolute; top: 8px; right: 8px; background: var(--rc-card-bg); border-radius: 6px; padding: 3px; }
.rc-fav { width: 13px; height: 13px; border-radius: 3px; }
.rc-desc { color: var(--rc-muted); font-size: .9em; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.rc-ytcard { padding: 0; gap: 0; }
.rc-ytframe { position: relative; flex: 1 1 auto; min-height: 0; background: #16161a; overflow: hidden; cursor: pointer; }
.rc-ytframe img { width: 100%; height: 100%; object-fit: cover; display: block; opacity: .92; }
.rc-play { position: absolute; left: 50%; top: 50%; width: 54px; height: 38px; margin: -19px 0 0 -27px; border-radius: 11px; background: #cc2936; color: #fff; display: grid; place-items: center; box-shadow: 0 4px 14px rgba(0,0,0,.35); }
.rc-yttime { position: absolute; right: 8px; bottom: 8px; padding: 1px 6px; border-radius: 4px; background: rgba(0,0,0,.72); color: #fff; font: 600 11px/16px system-ui, sans-serif; }
.rc-ytbody { padding: 9px 13px 11px; display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 0 0 auto; }
.rc-shape { position: absolute; inset: 0; color: var(--rc-card-fg); font: 15px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; text-align: center; }
.rc-shape-svg { position: absolute; inset: 0; overflow: visible; }
.rc-shape-path { fill: var(--tint, var(--rc-card-bg)); stroke: var(--accent, #9ca3af); }
.rc-shape-path.rc-line { fill: none; stroke-linecap: round; }
.rc-shape-text { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; overflow: hidden; }
.rc-draw { position: absolute; inset: 0; overflow: visible; }
.rc-todo .rc-todohead { display: flex; align-items: baseline; gap: 8px; }
.rc-todo .rc-todohead .rc-title { flex: 1 1 auto; min-width: 0; }
.rc-progress { color: var(--rc-muted); font-size: .85em; font-variant-numeric: tabular-nums; }
.rc-todolist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; overflow: hidden; flex: 1 1 auto; }
.rc-todolist li { display: flex; align-items: flex-start; gap: 8px; min-height: 20px; }
.rc-box { width: 15px; height: 15px; margin-top: 2px; border: 1.5px solid var(--accent, #9ca3af); border-radius: 4px; display: grid; place-items: center; flex: 0 0 auto; color: #fff; cursor: pointer; background: var(--rc-card-bg); }
.rc-done .rc-box { background: var(--accent, #9ca3af); }
.rc-done .rc-todotext { color: var(--rc-muted); text-decoration: line-through; }
.rc-todotext { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.rc-del { opacity: 0; color: var(--rc-muted); cursor: pointer; flex: 0 0 auto; }
.rc-todolist li:hover .rc-del { opacity: 1; }
.rc-addtask { display: flex; align-items: center; gap: 5px; color: var(--rc-muted); font-size: .9em; cursor: pointer; flex: 0 0 auto; }
.rc-group { position: absolute; inset: 0; border: 1.5px dashed color-mix(in srgb, var(--accent, #9ca3af) 60%, transparent); border-radius: 14px; background: color-mix(in srgb, var(--tint, transparent) 45%, transparent); }
.rc-group.rc-solid { border-style: solid; }
.rc-grouptitle { position: absolute; left: 18px; top: 12px; right: 18px; font: 700 13px/1.3 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; letter-spacing: .06em; text-transform: uppercase; color: color-mix(in srgb, var(--accent, #6b7280) 85%, var(--rc-card-fg)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rc-edge-label { position: absolute; transform: translate(-50%, -50%); padding: 2px 9px; border-radius: 7px; background: var(--rc-card-bg); border: 1px solid var(--rc-border); font: 500 12px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; white-space: pre; max-width: 260px; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 1px 2px rgba(15,23,42,.06); }
`;

// ───────────────────────────── standalone SVG export

/** A standalone SVG of the whole canvas or of some elements, with the same card markup.
 *  opts: {ids, background: "transparent"|"white"|"canvas", padding, t, src(el, which)} */
export function buildSvg(doc, opts = {}) {
  const t = opts.t || ((k) => k);
  const pad = opts.padding ?? 40;
  const idSet = opts.ids && opts.ids.length ? new Set(opts.ids) : null;
  // A group brings its contents.
  if (idSet) {
    let grew = true;
    while (grew) { grew = false; for (const e of doc.elements) if (e.parent && idSet.has(e.parent) && !idSet.has(e.id)) { idSet.add(e.id); grew = true; } }
  }
  const els = doc.elements.filter((e) => !idSet || idSet.has(e.id));
  const lookup = new Map(doc.elements.map((e) => [e.id, e]));
  const edges = doc.edges.filter((ed) => (!ed.from.id || !idSet || idSet.has(ed.from.id)) && (!ed.to.id || !idSet || idSet.has(ed.to.id)) && (!idSet || ed.from.id || ed.to.id));
  const boxes = els.map(core.bounds);
  for (const ed of edges) { const g = core.edgeGeometry(ed, (id) => lookup.get(id)); if (g) { for (const p of g.points) boxes.push({ x: p.x - 8, y: p.y - 8, w: 16, h: 16 }); } }
  const box = core.unionBounds(boxes) || { x: 0, y: 0, w: 400, h: 300 };
  const x0 = Math.floor(box.x - pad), y0 = Math.floor(box.y - pad);
  const W = Math.ceil(box.w + pad * 2), H = Math.ceil(box.h + pad * 2);
  const bgMode = opts.background || "white";
  const canvasBg = doc.settings?.backgroundColor || "#f7f7f9";
  let bg = "";
  if (bgMode === "white") bg = `<rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="#ffffff"/>`;
  else if (bgMode === "canvas") {
    bg = `<rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="${esc(canvasBg)}"/>`;
    const g = doc.settings?.grid || 20;
    if (doc.settings?.background === "dots") bg += `<defs><pattern id="rcdots" x="0" y="0" width="${g}" height="${g}" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#c9cbd2"/></pattern></defs><rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="url(#rcdots)"/>`;
    else if (doc.settings?.background === "grid") bg += `<defs><pattern id="rcgrid" x="0" y="0" width="${g}" height="${g}" patternUnits="userSpaceOnUse"><path d="M${g} 0H0V${g}" fill="none" stroke="#e1e2e7" stroke-width="1"/></pattern></defs><rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="url(#rcgrid)"/>`;
  }
  const order = (e) => (e.type === "group" ? 0 : 1);
  const sorted = els.map((e, i) => [e, i]).sort((a, b) => order(a[0]) - order(b[0]) || a[1] - b[1]).map((p) => p[0]);
  const groups = sorted.filter((e) => e.type === "group");
  const rest = sorted.filter((e) => e.type !== "group");
  const ctx = { t, src: opts.src || (() => ""), lang: opts.lang };
  const fo = (el) => {
    const rot = el.rot ? ` transform="rotate(${el.rot} ${round(el.x + el.w / 2)} ${round(el.y + el.h / 2)})"` : "";
    const op = el.style?.opacity != null && el.style.opacity < 1 ? ` opacity="${el.style.opacity}"` : "";
    return `<g${rot}${op}><foreignObject x="${round(el.x)}" y="${round(el.y)}" width="${round(el.w)}" height="${round(el.h)}" overflow="visible"><div xmlns="http://www.w3.org/1999/xhtml" class="rc-x-el" style="position:relative;width:${round(el.w)}px;height:${round(el.h)}px">${xhtml(cardHtml(el, ctx))}</div></foreignObject></g>`;
  };
  let edgesSvg = "", labels = "";
  for (const ed of edges) {
    const g = core.edgeGeometry(ed, (id) => lookup.get(id));
    if (!g) continue;
    edgesSvg += `<g class="rc-edge">${edgeSvg(ed, g, { hit: false })}</g>`;
    if (ed.label?.text) {
      const p = labelPosition(ed, g);
      const w = Math.min(260, 20 + ed.label.text.length * 6.8), h = 22;
      labels += `<foreignObject x="${round(p.x - w / 2 - 40)}" y="${round(p.y - h / 2 - 4)}" width="${round(w + 80)}" height="${h + 8}"><div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:100%;height:100%"><div class="rc-edge-label" style="left:50%;top:50%;color:${esc(ed.style.color)}">${esc(ed.label.text)}</div></div></foreignObject>`;
    }
  }
  const css = CARD_CSS + `.rc-x-el{font:13.5px/1.42 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1f2430}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" class="rc-export" width="${W}" height="${H}" viewBox="${x0} ${y0} ${W} ${H}">`
    + `<style>${css}</style>${bg}`
    + groups.map(fo).join("") + `<g class="rc-edges">${edgesSvg}</g>` + rest.map(fo).join("") + labels + "</svg>";
}
/** HTML → XHTML for foreignObject: void elements closed, bare ampersands escaped. */
export function xhtml(html) {
  return String(html)
    .replace(/<(br|hr|img|input|wbr|col|source)\b([^>]*?)\s*\/?>/gi, "<$1$2/>")
    .replace(/&(?!(?:[a-z]+|#\d+|#x[0-9a-f]+);)/gi, "&amp;")
    .replace(/&nbsp;/g, "&#160;");
}
