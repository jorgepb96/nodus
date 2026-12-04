// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only

/* Nodus for Zotero — Research Canvas core.
 *
 * Pure code: the document model, geometry, connection routing, snapping, alignment,
 * undo history, spatial index, URL detection, templates and JSON Canvas mapping. No
 * Zotero, no DOM, so every function runs in Node tests and in the window alike.
 *
 * A canvas document keeps only what belongs to the canvas: positions, sizes, styles,
 * free notes, shapes, drawings, connections, canvas comments and references to files.
 * Zotero items, notes and annotations are stored as stable references ({libraryID, key})
 * plus a display cache that the window refreshes from Zotero.
 */

export const FORMAT = "nodus-research-canvas";
export const VERSION = 1;

export const ELEMENT_TYPES = [
  "zotero-item", "zotero-annotation", "zotero-note", "note", "text", "image", "file",
  "link", "youtube", "shape", "draw", "todo", "group", "canvas-link",
];
export const ZOTERO_TYPES = ["zotero-item", "zotero-annotation", "zotero-note"];
export const SHAPES = [
  "rect", "rounded", "ellipse", "circle", "diamond", "triangle", "hexagon", "parallelogram",
  "callout", "document", "cylinder", "star", "cloud", "line",
];
export const ROUTES = ["straight", "curved", "orthogonal"];
export const DASHES = ["solid", "dashed", "dotted"];
export const CAPS = ["none", "arrow", "triangle", "circle", "diamond"];
export const SIDES = ["auto", "top", "right", "bottom", "left"];
export const DISPLAY_MODES = ["both", "text", "comment", "meta"];
export const TEXT_VARIANTS = ["title", "heading", "text"];
export const BACKGROUNDS = ["dots", "grid", "plain"];

/** Named colours: a name follows the light or dark theme, a hex is used as it is. */
export const COLOR_NAMES = ["default", "yellow", "red", "orange", "green", "blue", "purple", "gray"];
export const COLOR_HEX = {
  default: "#ffffff", yellow: "#fff4c2", red: "#f8dde0", orange: "#fde4c8", green: "#d9efe0",
  blue: "#dbe9f6", purple: "#e7e0f7", gray: "#ececef",
};
export const ACCENT_HEX = {
  default: "#9ca3af", yellow: "#d9b23a", red: "#cc2936", orange: "#e08a2e", green: "#5b8c6e",
  blue: "#4a86c5", purple: "#8b6fd1", gray: "#6b7280",
};
export const LINE_COLORS = ["#5b8c6e", "#cc2936", "#4a86c5", "#d39b2d", "#8b6fd1", "#6b7280", "#1f2430"];
/** Zotero's annotation colours, for cards made from annotations. */
export const ZOTERO_COLOR_NAMES = {
  "#ffd400": "yellow", "#ff6666": "red", "#5fb236": "green", "#2ea8e5": "blue",
  "#a28ae5": "purple", "#e56eee": "purple", "#f19837": "orange", "#aaaaaa": "gray",
};

/** Built-in relation types. Their labels come from the strings ("rel.<id>"). */
export const RELATIONS = [
  { id: "supports", color: "#5b8c6e", dash: "solid", startCap: "none", endCap: "arrow" },
  { id: "contradicts", color: "#cc2936", dash: "dashed", startCap: "none", endCap: "arrow" },
  { id: "complements", color: "#4a86c5", dash: "solid", startCap: "none", endCap: "arrow" },
  { id: "cites", color: "#8b6fd1", dash: "dotted", startCap: "none", endCap: "arrow" },
  { id: "causes", color: "#d39b2d", dash: "solid", startCap: "none", endCap: "triangle" },
  { id: "consequence", color: "#e08a2e", dash: "solid", startCap: "circle", endCap: "triangle" },
  { id: "develops", color: "#6b7280", dash: "solid", startCap: "none", endCap: "arrow" },
  { id: "related", color: "#9ca3af", dash: "dashed", startCap: "none", endCap: "none" },
];

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

let counter = 0;
/** A short unique id: time + counter + randomness, sortable enough for files. */
export function newId(prefix = "el") {
  counter = (counter + 1) % 1679616;
  const rand = Math.floor(Math.random() * 1679616).toString(36).padStart(4, "0");
  return prefix + "_" + Date.now().toString(36) + counter.toString(36).padStart(4, "0") + rand;
}

export function isHex(v) { return /^#[0-9a-f]{6}$/i.test(String(v || "")); }
export function colorValue(v, fallback = "default") {
  const s = String(v || "").toLowerCase();
  if (COLOR_NAMES.includes(s)) return s;
  return isHex(s) ? s : fallback;
}
/** Zotero annotation colour → the card colour name used to tint it. */
export function cardColorForZotero(hex) { return ZOTERO_COLOR_NAMES[String(hex || "").toLowerCase()] || "default"; }

// ───────────────────────────── elements and edges

const DEFAULT_SIZE = {
  "zotero-item": [300, 150], "zotero-annotation": [300, 180], "zotero-note": [300, 200],
  note: [260, 170], text: [360, 60], image: [320, 220], file: [300, 92], link: [320, 120],
  youtube: [360, 270], shape: [170, 110], draw: [10, 10], todo: [270, 190], group: [560, 380],
  "canvas-link": [270, 96],
};

export function defaultSize(type, data = {}) {
  if (type === "note" && data.sticky) return [220, 200];
  if (type === "text") return data.variant === "title" ? [460, 64] : data.variant === "heading" ? [360, 46] : [320, 110];
  if (type === "shape") {
    if (data.shape === "circle") return [130, 130];
    if (data.shape === "line") return [200, 4];
    if (data.shape === "diamond") return [170, 130];
  }
  if (type === "link" && data.thumbnail) return [320, 270];
  return DEFAULT_SIZE[type] || [200, 120];
}

function defaultData(type) {
  switch (type) {
    case "zotero-item": return { ref: null, cache: {}, display: "meta" };
    case "zotero-annotation": return { ref: null, cache: {}, display: "both" };
    case "zotero-note": return { ref: null, cache: {}, display: "text" };
    case "note": return { html: "", sticky: false };
    case "text": return { html: "", variant: "text" };
    case "image": return { asset: "", src: "", alt: "", name: "" };
    case "file": return { asset: "", ref: null, name: "", mime: "", size: 0 };
    case "link": return { url: "", title: "", description: "", favicon: "", thumbnail: "", fetched: 0 };
    case "youtube": return { url: "", videoId: "", title: "", thumbnail: "", start: 0 };
    case "shape": return { shape: "rounded", html: "" };
    case "draw": return { tool: "pen", points: [], baseW: 0, baseH: 0 };
    case "todo": return { title: "", items: [] };
    case "group": return { title: "" };
    case "canvas-link": return { canvasId: "", cache: {} };
    default: return {};
  }
}

function defaultStyle(type, data = {}) {
  const base = { color: "default", opacity: 1 };
  if (type === "shape") return { ...base, color: "red", stroke: "", strokeWidth: 1.5, strokeStyle: "solid", fontSize: 15, align: "center" };
  if (type === "draw") return { ...base, stroke: data.tool === "highlighter" ? "#ffd400" : "#1f2430", strokeWidth: data.tool === "highlighter" ? 18 : 3, opacity: data.tool === "highlighter" ? 0.45 : 1 };
  if (type === "group") return { ...base, color: "red", strokeStyle: "dashed" };
  if (type === "note" && data.sticky) return { ...base, color: "yellow" };
  if (type === "text") return { ...base, fontSize: data.variant === "title" ? 30 : data.variant === "heading" ? 21 : 15 };
  return base;
}

/** A new element with every field present. `props` may override any of them. */
export function createElement(type, props = {}) {
  if (!ELEMENT_TYPES.includes(type)) throw new Error("Unknown element type: " + type);
  const data = { ...defaultData(type), ...(isObj(props.data) ? clone(props.data) : {}) };
  const [w, h] = defaultSize(type, data);
  const el = {
    id: props.id || newId("el"), type,
    x: Math.round(num(props.x)), y: Math.round(num(props.y)),
    w: Math.max(4, Math.round(num(props.w, w))), h: Math.max(4, Math.round(num(props.h, h))),
    rot: num(props.rot), locked: !!props.locked, parent: props.parent || "",
    style: { ...defaultStyle(type, data), ...(isObj(props.style) ? clone(props.style) : {}) },
    data, comments: Array.isArray(props.comments) ? clone(props.comments) : [],
    created: props.created || Date.now(),
  };
  return el;
}

export function createEdge(props = {}) {
  const rel = props.relation ? RELATIONS.find((r) => r.id === props.relation) : null;
  return {
    id: props.id || newId("ed"),
    from: endpoint(props.from), to: endpoint(props.to),
    route: ROUTES.includes(props.route) ? props.route : "curved",
    style: {
      color: props.style?.color || rel?.color || "#6b7280",
      width: clamp(num(props.style?.width, 2), 0.5, 16),
      dash: DASHES.includes(props.style?.dash) ? props.style.dash : rel?.dash || "solid",
      opacity: clamp(num(props.style?.opacity, 1), 0.05, 1),
      startCap: CAPS.includes(props.style?.startCap) ? props.style.startCap : rel?.startCap || "none",
      endCap: CAPS.includes(props.style?.endCap) ? props.style.endCap : rel?.endCap || "arrow",
    },
    relation: props.relation || "",
    label: { text: String(props.label?.text ?? ""), t: clamp(num(props.label?.t, 0.5), 0, 1), dx: num(props.label?.dx), dy: num(props.label?.dy) },
    comments: Array.isArray(props.comments) ? clone(props.comments) : [],
    created: props.created || Date.now(),
  };
}

function endpoint(p) {
  if (!p) return { x: 0, y: 0 };
  if (p.id) return { id: String(p.id), side: SIDES.includes(p.side) ? p.side : "auto" };
  return { x: num(p.x), y: num(p.y) };
}

export function createDocument({ id, name = "", folder = "", settings = {} } = {}) {
  const now = Date.now();
  return {
    format: FORMAT, version: VERSION, id: id || newId("cv"), name: String(name), folder, archived: false,
    created: now, modified: now,
    settings: { background: "dots", backgroundColor: "", grid: 20, snap: true, guides: true, ...settings },
    view: { x: 0, y: 0, zoom: 1 },
    elements: [], edges: [], assets: {},
  };
}

/** Bring any stored or imported document to the current shape. Invalid parts are dropped. */
/** Ids end up in attributes and file names: letters, digits, "_" and "-" only. */
const SAFE_ID = /^[\w-]{1,80}$/;
/** Style values end up in inline styles and SVG attributes. Numbers, booleans and plain
 *  tokens (colours, keywords, font names) stay; anything that could close an attribute or
 *  start markup is dropped and the type's default takes its place. */
function cleanStyle(style) {
  const out = {};
  if (!isObj(style)) return out;
  for (const [k, v] of Object.entries(style)) {
    if (!/^\w{1,40}$/.test(k)) continue;
    if (typeof v === "number" ? Number.isFinite(v) : typeof v === "boolean") out[k] = v;
    else if (typeof v === "string" && v.length <= 120 && /^[#\w\s.,%()'-]*$/.test(v) && !/['"]\s*\w+\s*=/.test(v)) out[k] = v;
  }
  return out;
}

export function normalizeDocument(raw) {
  const src = isObj(raw) ? raw : {};
  const doc = createDocument({ id: typeof src.id === "string" && src.id ? src.id : undefined, name: src.name || "", folder: src.folder || "" });
  doc.archived = !!src.archived;
  doc.created = num(src.created, doc.created);
  doc.modified = num(src.modified, doc.modified);
  if (isObj(src.settings)) {
    const s = src.settings;
    doc.settings = {
      background: BACKGROUNDS.includes(s.background) ? s.background : "dots",
      backgroundColor: isHex(s.backgroundColor) ? s.backgroundColor : "",
      grid: clamp(Math.round(num(s.grid, 20)), 4, 200), snap: s.snap !== false, guides: s.guides !== false,
    };
  }
  if (isObj(src.view)) doc.view = { x: num(src.view.x), y: num(src.view.y), zoom: clamp(num(src.view.zoom, 1), 0.05, 8) };
  const seen = new Set();
  for (const e of Array.isArray(src.elements) ? src.elements : []) {
    if (!isObj(e) || !ELEMENT_TYPES.includes(e.type) || !SAFE_ID.test(String(e.id || "")) || seen.has(e.id)) continue;
    seen.add(e.id);
    const el = createElement(e.type, { ...e, style: cleanStyle(e.style), parent: SAFE_ID.test(String(e.parent || "")) ? e.parent : "" });
    el.data = { ...defaultData(e.type), ...(isObj(e.data) ? clone(e.data) : {}) };
    el.comments = normalizeComments(e.comments);
    doc.elements.push(el);
  }
  for (const el of doc.elements) if (el.parent && !seen.has(el.parent)) el.parent = "";
  const seenEdges = new Set();
  for (const e of Array.isArray(src.edges) ? src.edges : []) {
    if (!isObj(e) || !SAFE_ID.test(String(e.id || "")) || seenEdges.has(e.id)) continue;
    const edge = createEdge({ ...e, style: cleanStyle(e.style) });
    if (edge.style.color && !/^[#\w(),.%\s-]{1,60}$/.test(edge.style.color)) edge.style.color = "#6b7280";
    if ((edge.from.id && !seen.has(edge.from.id)) || (edge.to.id && !seen.has(edge.to.id))) continue;
    if (edge.from.id && edge.from.id === edge.to.id) continue;
    edge.comments = normalizeComments(e.comments);
    seenEdges.add(e.id);
    doc.edges.push(edge);
  }
  if (isObj(src.assets)) {
    for (const [k, a] of Object.entries(src.assets)) {
      if (isObj(a) && /^[\w-][\w.-]*$/.test(k) && !k.includes("..")) doc.assets[k] = { name: String(a.name || k), mime: String(a.mime || ""), size: num(a.size), file: String(a.file || "") };
    }
  }
  return doc;
}

function normalizeComments(list) {
  return (Array.isArray(list) ? list : []).filter((c) => isObj(c) && typeof c.text === "string")
    .map((c) => ({ id: c.id || newId("cm"), text: c.text, created: num(c.created, Date.now()), modified: num(c.modified, num(c.created, Date.now())) }));
}

// ───────────────────────────── geometry

export function bounds(el) {
  if (!el) return { x: 0, y: 0, w: 0, h: 0 };
  if (!el.rot) return { x: el.x, y: el.y, w: el.w, h: el.h };
  const cx = el.x + el.w / 2, cy = el.y + el.h / 2;
  const pts = [[el.x, el.y], [el.x + el.w, el.y], [el.x + el.w, el.y + el.h], [el.x, el.y + el.h]].map(([x, y]) => rotatePoint({ x, y }, { x: cx, y: cy }, el.rot));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
export function unionBounds(list) {
  const items = list.filter(Boolean);
  if (!items.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const b of items) { x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y); x2 = Math.max(x2, b.x + b.w); y2 = Math.max(y2, b.y + b.h); }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
export function intersects(a, b) { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; }
export function contains(outer, inner) { return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h; }
export function rotatePoint(p, c, deg) {
  if (!deg) return { x: p.x, y: p.y };
  const r = (deg * Math.PI) / 180, s = Math.sin(r), co = Math.cos(r);
  const dx = p.x - c.x, dy = p.y - c.y;
  return { x: c.x + dx * co - dy * s, y: c.y + dx * s + dy * co };
}
/** Whether a world point falls inside an element, rotation included. */
export function hitElement(el, p, pad = 0) {
  const c = { x: el.x + el.w / 2, y: el.y + el.h / 2 };
  const q = rotatePoint(p, c, -(el.rot || 0));
  return q.x >= el.x - pad && q.x <= el.x + el.w + pad && q.y >= el.y - pad && q.y <= el.y + el.h + pad;
}
const NORMALS = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
export function anchorPoint(el, side) {
  const c = { x: el.x + el.w / 2, y: el.y + el.h / 2 };
  const local = side === "top" ? { x: c.x, y: el.y } : side === "bottom" ? { x: c.x, y: el.y + el.h }
    : side === "left" ? { x: el.x, y: c.y } : side === "right" ? { x: el.x + el.w, y: c.y } : c;
  const p = rotatePoint(local, c, el.rot || 0);
  const n = rotatePoint({ x: c.x + (NORMALS[side]?.x || 0), y: c.y + (NORMALS[side]?.y || 0) }, c, el.rot || 0);
  return { x: p.x, y: p.y, nx: n.x - c.x, ny: n.y - c.y };
}
/** The side of `el` that faces a point, for automatic anchors. */
export function facingSide(el, p) {
  const cx = el.x + el.w / 2, cy = el.y + el.h / 2;
  const q = rotatePoint(p, { x: cx, y: cy }, -(el.rot || 0));
  const dx = (q.x - cx) / Math.max(1, el.w / 2), dy = (q.y - cy) / Math.max(1, el.h / 2);
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "right" : "left";
  return dy >= 0 ? "bottom" : "top";
}
/** The nearest named side to a point (used when dropping a connection on an anchor). */
export function nearestSide(el, p) {
  let best = "top", d = Infinity;
  for (const side of ["top", "right", "bottom", "left"]) {
    const a = anchorPoint(el, side);
    const dist = Math.hypot(a.x - p.x, a.y - p.y);
    if (dist < d) { d = dist; best = side; }
  }
  return best;
}

const CAP_LEN = { none: 0, arrow: 0, triangle: 1, circle: 0.9, diamond: 1.4 };

/** Where an edge starts and ends, which way each end faces, and the path between. */
export function edgeGeometry(edge, lookup) {
  const a = edge.from.id ? lookup(edge.from.id) : null;
  const b = edge.to.id ? lookup(edge.to.id) : null;
  if ((edge.from.id && !a) || (edge.to.id && !b)) return null;
  const centre = (el) => ({ x: el.x + el.w / 2, y: el.y + el.h / 2 });
  const pa = a ? centre(a) : { x: edge.from.x, y: edge.from.y };
  const pb = b ? centre(b) : { x: edge.to.x, y: edge.to.y };
  const resolve = (el, ep, towards) => {
    if (!el) return { x: ep.x, y: ep.y, nx: 0, ny: 0, free: true };
    const side = ep.side && ep.side !== "auto" ? ep.side : facingSide(el, towards);
    return { ...anchorPoint(el, side), side };
  };
  let s = resolve(a, edge.from, pb);
  let e = resolve(b, edge.to, s.free ? pa : { x: s.x, y: s.y });
  if (!s.free && a && (!edge.from.side || edge.from.side === "auto")) s = resolve(a, edge.from, { x: e.x, y: e.y });
  const towards = (p, q) => { const d = Math.hypot(q.x - p.x, q.y - p.y) || 1; return { x: (q.x - p.x) / d, y: (q.y - p.y) / d }; };
  if (s.free) { const t = towards(s, e); s.nx = t.x; s.ny = t.y; }
  if (e.free) { const t = towards(e, s); e.nx = t.x; e.ny = t.y; }
  const w = edge.style?.width || 2;
  const route = edge.route || "curved";
  // Ends pulled back so a closed cap's tip lands on the anchor.
  const back = (p, cap) => { const l = (CAP_LEN[cap] || 0) * (6 + w * 2.2); return { x: p.x + p.nx * l, y: p.y + p.ny * l }; };
  const s2 = back(s, edge.style?.startCap), e2 = back(e, edge.style?.endCap);
  let d, points;
  if (route === "straight") {
    points = [s2, e2];
    d = `M${f(s2.x)},${f(s2.y)} L${f(e2.x)},${f(e2.y)}`;
  } else if (route === "orthogonal") {
    points = orthogonalPoints(s, e).map((p, i, arr) => (i === 0 ? s2 : i === arr.length - 1 ? e2 : p));
    d = roundedPolyline(points, 10);
  } else {
    const dist = Math.hypot(e.x - s.x, e.y - s.y);
    const k = Math.max(36, Math.min(220, dist * 0.42));
    const c1 = { x: s.x + s.nx * k, y: s.y + s.ny * k }, c2 = { x: e.x + e.nx * k, y: e.y + e.ny * k };
    d = `M${f(s2.x)},${f(s2.y)} C${f(c1.x)},${f(c1.y)} ${f(c2.x)},${f(c2.y)} ${f(e2.x)},${f(e2.y)}`;
    points = [];
    for (let i = 0; i <= 24; i++) points.push(cubic(s2, c1, c2, e2, i / 24));
  }
  const startAngle = Math.atan2(-s.ny, -s.nx), endAngle = Math.atan2(-e.ny, -e.nx);
  return { d, points, start: s, end: e, startAngle, endAngle, fromSide: s.side || "", toSide: e.side || "" };
}
const f = (n) => Math.round(n * 10) / 10;
function cubic(p0, p1, p2, p3, t) {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}
function orthogonalPoints(s, e) {
  const off = 22;
  const p1 = { x: s.x + s.nx * off, y: s.y + s.ny * off };
  const p2 = { x: e.x + e.nx * off, y: e.y + e.ny * off };
  const hs = Math.abs(s.nx) > Math.abs(s.ny), he = Math.abs(e.nx) > Math.abs(e.ny);
  let mid;
  if (hs && he) { const mx = (p1.x + p2.x) / 2; mid = [{ x: mx, y: p1.y }, { x: mx, y: p2.y }]; }
  else if (!hs && !he) { const my = (p1.y + p2.y) / 2; mid = [{ x: p1.x, y: my }, { x: p2.x, y: my }]; }
  else if (hs) mid = [{ x: p2.x, y: p1.y }];
  else mid = [{ x: p1.x, y: p2.y }];
  const pts = [{ x: s.x, y: s.y }, p1, ...mid, p2, { x: e.x, y: e.y }];
  // Drop repeated and collinear points.
  const out = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) continue;
    out.push(p);
    while (out.length >= 3) {
      const [a, b, c] = out.slice(-3);
      if ((Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - c.x) < 0.01) || (Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - c.y) < 0.01)) out.splice(out.length - 2, 1);
      else break;
    }
  }
  return out;
}
function roundedPolyline(pts, r) {
  if (pts.length < 3) return `M${f(pts[0].x)},${f(pts[0].y)} L${f(pts[pts.length - 1].x)},${f(pts[pts.length - 1].y)}`;
  let d = `M${f(pts[0].x)},${f(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], a = pts[i - 1], b = pts[i + 1];
    const la = Math.hypot(p.x - a.x, p.y - a.y), lb = Math.hypot(b.x - p.x, b.y - p.y);
    const rr = Math.min(r, la / 2, lb / 2);
    const p1 = { x: p.x + ((a.x - p.x) / (la || 1)) * rr, y: p.y + ((a.y - p.y) / (la || 1)) * rr };
    const p2 = { x: p.x + ((b.x - p.x) / (lb || 1)) * rr, y: p.y + ((b.y - p.y) / (lb || 1)) * rr };
    d += ` L${f(p1.x)},${f(p1.y)} Q${f(p.x)},${f(p.y)} ${f(p2.x)},${f(p2.y)}`;
  }
  const last = pts[pts.length - 1];
  return d + ` L${f(last.x)},${f(last.y)}`;
}
/** The point at fraction t (0–1) of a polyline's length, and the direction there. */
export function pointAlong(points, t) {
  if (!points || !points.length) return { x: 0, y: 0, angle: 0 };
  if (points.length === 1) return { ...points[0], angle: 0 };
  const lens = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) { const l = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y); lens.push(l); total += l; }
  let target = clamp(t, 0, 1) * total;
  for (let i = 0; i < lens.length; i++) {
    if (target <= lens[i] || i === lens.length - 1) {
      const k = lens[i] ? clamp(target / lens[i], 0, 1) : 0;
      const a = points[i], b = points[i + 1];
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, angle: Math.atan2(b.y - a.y, b.x - a.x) };
    }
    target -= lens[i];
  }
  return { ...points[points.length - 1], angle: 0 };
}
/** The fraction of a polyline closest to a point, and the distance to it. */
export function nearestAlong(points, p) {
  if (!points || points.length < 2) return { t: 0, dist: Infinity };
  let total = 0;
  const lens = [];
  for (let i = 1; i < points.length; i++) { const l = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y); lens.push(l); total += l; }
  let best = { t: 0, dist: Infinity }, acc = 0;
  for (let i = 0; i < lens.length; i++) {
    const a = points[i], b = points[i + 1], l = lens[i];
    const k = l ? clamp(((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (l * l), 0, 1) : 0;
    const q = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    const dist = Math.hypot(p.x - q.x, p.y - q.y);
    if (dist < best.dist) best = { t: total ? (acc + l * k) / total : 0, dist };
    acc += l;
  }
  return best;
}
/** SVG path for an end cap at the origin pointing along +x, scaled to the line width. */
export function capPath(cap, width) {
  const s = 6 + width * 2.2;
  switch (cap) {
    case "arrow": return { d: `M${f(-s)},${f(-s * 0.6)} L0,0 L${f(-s)},${f(s * 0.6)}`, fill: false };
    case "triangle": return { d: `M0,0 L${f(-s)},${f(-s * 0.55)} L${f(-s)},${f(s * 0.55)} Z`, fill: true, offset: s };
    case "circle": { const r = s * 0.45; return { d: `M${f(-r * 2)},0 a${f(r)},${f(r)} 0 1,0 ${f(r * 2)},0 a${f(r)},${f(r)} 0 1,0 ${f(-r * 2)},0`, fill: true }; }
    case "diamond": return { d: `M0,0 L${f(-s * 0.7)},${f(-s * 0.45)} L${f(-s * 1.4)},0 L${f(-s * 0.7)},${f(s * 0.45)} Z`, fill: true };
    default: return null;
  }
}

/** The outline of a shape element, in its own box (0,0)–(w,h). */
export function shapePath(shape, w, h) {
  const r = Math.min(14, w / 4, h / 4);
  switch (shape) {
    case "rect": return `M0,0 H${f(w)} V${f(h)} H0 Z`;
    case "ellipse": case "circle": return `M0,${f(h / 2)} A${f(w / 2)},${f(h / 2)} 0 1,0 ${f(w)},${f(h / 2)} A${f(w / 2)},${f(h / 2)} 0 1,0 0,${f(h / 2)} Z`;
    case "diamond": return `M${f(w / 2)},0 L${f(w)},${f(h / 2)} L${f(w / 2)},${f(h)} L0,${f(h / 2)} Z`;
    case "triangle": return `M${f(w / 2)},0 L${f(w)},${f(h)} L0,${f(h)} Z`;
    case "hexagon": { const k = Math.min(w * 0.25, h * 0.5); return `M${f(k)},0 H${f(w - k)} L${f(w)},${f(h / 2)} L${f(w - k)},${f(h)} H${f(k)} L0,${f(h / 2)} Z`; }
    case "parallelogram": { const k = Math.min(w * 0.22, 40); return `M${f(k)},0 H${f(w)} L${f(w - k)},${f(h)} H0 Z`; }
    case "callout": { const th = Math.min(h * 0.22, 26), bh = h - th; return `M${f(r)},0 H${f(w - r)} Q${f(w)},0 ${f(w)},${f(r)} V${f(bh - r)} Q${f(w)},${f(bh)} ${f(w - r)},${f(bh)} H${f(w * 0.38)} L${f(w * 0.22)},${f(h)} L${f(w * 0.25)},${f(bh)} H${f(r)} Q0,${f(bh)} 0,${f(bh - r)} V${f(r)} Q0,0 ${f(r)},0 Z`; }
    case "document": { const k = Math.min(h * 0.12, 16); return `M0,0 H${f(w)} V${f(h - k)} C${f(w * 0.75)},${f(h - k * 2.4)} ${f(w * 0.5)},${f(h + k * 0.6)} ${f(w * 0.25)},${f(h - k * 0.4)} C${f(w * 0.12)},${f(h - k * 1.2)} ${f(w * 0.05)},${f(h - k)} 0,${f(h - k * 0.6)} Z`; }
    case "cylinder": { const k = Math.min(h * 0.14, 18); return `M0,${f(k)} A${f(w / 2)},${f(k)} 0 0,1 ${f(w)},${f(k)} V${f(h - k)} A${f(w / 2)},${f(k)} 0 0,1 0,${f(h - k)} Z M0,${f(k)} A${f(w / 2)},${f(k)} 0 0,0 ${f(w)},${f(k)}`; }
    case "star": {
      const cx = w / 2, cy = h / 2, R = 1, ri = 0.45;
      let d = "";
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? ri : R;
        d += (i ? " L" : "M") + f(cx + Math.cos(a) * rr * (w / 2)) + "," + f(cy + Math.sin(a) * rr * (h / 2));
      }
      return d + " Z";
    }
    case "cloud": return `M${f(w * 0.25)},${f(h * 0.85)} C${f(w * 0.02)},${f(h * 0.85)} ${f(w * 0.02)},${f(h * 0.45)} ${f(w * 0.22)},${f(h * 0.45)} C${f(w * 0.2)},${f(h * 0.12)} ${f(w * 0.55)},${f(h * 0.05)} ${f(w * 0.6)},${f(h * 0.3)} C${f(w * 0.7)},${f(h * 0.12)} ${f(w * 0.95)},${f(h * 0.25)} ${f(w * 0.85)},${f(h * 0.5)} C${f(w * 1.02)},${f(h * 0.55)} ${f(w * 0.98)},${f(h * 0.88)} ${f(w * 0.78)},${f(h * 0.85)} Z`;
    case "line": return `M0,${f(h / 2)} H${f(w)}`;
    default: return `M${f(r)},0 H${f(w - r)} Q${f(w)},0 ${f(w)},${f(r)} V${f(h - r)} Q${f(w)},${f(h)} ${f(w - r)},${f(h)} H${f(r)} Q0,${f(h)} 0,${f(h - r)} V${f(r)} Q0,0 ${f(r)},0 Z`;
  }
}

// ───────────────────────────── freehand

/** Ramer–Douglas–Peucker: fewer points, same stroke. */
export function simplify(points, tolerance = 0.8) {
  if (points.length < 3) return points.slice();
  const sq = tolerance * tolerance;
  const segDist = (p, a, b) => {
    let x = a[0], y = a[1], dx = b[0] - x, dy = b[1] - y;
    if (dx || dy) {
      const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) { x = b[0]; y = b[1]; } else if (t > 0) { x += dx * t; y += dy * t; }
    }
    dx = p[0] - x; dy = p[1] - y;
    return dx * dx + dy * dy;
  };
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let max = sq, index = -1;
    for (let i = first + 1; i < last; i++) { const d = segDist(points[i], points[first], points[last]); if (d > max) { index = i; max = d; } }
    if (index > -1) { keep[index] = 1; stack.push([first, index], [index, last]); }
  }
  return points.filter((_, i) => keep[i]);
}
/** A smooth SVG path through freehand points (quadratic curves between midpoints). */
export function strokePath(points, sx = 1, sy = 1) {
  if (!points.length) return "";
  const P = points.map((p) => [p[0] * sx, p[1] * sy]);
  if (P.length === 1) return `M${f(P[0][0])},${f(P[0][1])} l0.1,0`;
  let d = `M${f(P[0][0])},${f(P[0][1])}`;
  for (let i = 1; i < P.length - 1; i++) {
    const mx = (P[i][0] + P[i + 1][0]) / 2, my = (P[i][1] + P[i + 1][1]) / 2;
    d += ` Q${f(P[i][0])},${f(P[i][1])} ${f(mx)},${f(my)}`;
  }
  const last = P[P.length - 1];
  return d + ` L${f(last[0])},${f(last[1])}`;
}
/** A drawing element from points in world coordinates. */
export function drawElement(worldPoints, { tool = "pen", style = {} } = {}) {
  const pts = simplify(worldPoints.map((p) => [p.x, p.y]), tool === "highlighter" ? 1.5 : 0.7);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const pad = Math.max(2, num(style.strokeWidth, tool === "highlighter" ? 18 : 3) / 2 + 1);
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
  const w = Math.max(...xs) - x + pad, h = Math.max(...ys) - y + pad;
  const local = pts.map((p) => [Math.round((p[0] - x) * 10) / 10, Math.round((p[1] - y) * 10) / 10]);
  return createElement("draw", { x, y, w: Math.max(4, w), h: Math.max(4, h), data: { tool, points: local, baseW: Math.max(4, w), baseH: Math.max(4, h) }, style });
}

// ───────────────────────────── snapping, guides, alignment

export function snap(v, grid) { return grid > 0 ? Math.round(v / grid) * grid : v; }

/** Smart guides: how far to nudge a moving box so an edge or centre lines up with a
 *  neighbour, and the guide lines to draw. `threshold` is in world units. */
export function computeGuides(moving, others, threshold) {
  const xs = (b) => [b.x, b.x + b.w / 2, b.x + b.w];
  const ys = (b) => [b.y, b.y + b.h / 2, b.y + b.h];
  let bestX = null, bestY = null;
  for (const o of others) {
    for (const mv of xs(moving)) for (const ov of xs(o)) {
      const d = ov - mv;
      if (Math.abs(d) <= threshold && (!bestX || Math.abs(d) < Math.abs(bestX.d))) bestX = { d, at: ov, o };
    }
    for (const mv of ys(moving)) for (const ov of ys(o)) {
      const d = ov - mv;
      if (Math.abs(d) <= threshold && (!bestY || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, at: ov, o };
    }
  }
  const dx = bestX ? bestX.d : 0, dy = bestY ? bestY.d : 0;
  const lines = [];
  const m = { x: moving.x + dx, y: moving.y + dy, w: moving.w, h: moving.h };
  if (bestX) {
    const matches = others.filter((o) => xs(o).some((v) => Math.abs(v - bestX.at) < 0.5));
    const top = Math.min(m.y, ...matches.map((o) => o.y)), bottom = Math.max(m.y + m.h, ...matches.map((o) => o.y + o.h));
    lines.push({ x1: bestX.at, y1: top, x2: bestX.at, y2: bottom });
  }
  if (bestY) {
    const matches = others.filter((o) => ys(o).some((v) => Math.abs(v - bestY.at) < 0.5));
    const left = Math.min(m.x, ...matches.map((o) => o.x)), right = Math.max(m.x + m.w, ...matches.map((o) => o.x + o.w));
    lines.push({ x1: left, y1: bestY.at, x2: right, y2: bestY.at });
  }
  return { dx, dy, lines };
}

/** New positions for `els` aligned on their common box. */
export function alignPositions(els, mode) {
  const box = unionBounds(els.map((e) => ({ x: e.x, y: e.y, w: e.w, h: e.h })));
  if (!box) return [];
  return els.map((e) => {
    let { x, y } = e;
    if (mode === "left") x = box.x;
    else if (mode === "center") x = box.x + (box.w - e.w) / 2;
    else if (mode === "right") x = box.x + box.w - e.w;
    else if (mode === "top") y = box.y;
    else if (mode === "middle") y = box.y + (box.h - e.h) / 2;
    else if (mode === "bottom") y = box.y + box.h - e.h;
    return { id: e.id, x: Math.round(x), y: Math.round(y) };
  });
}
/** Equal gaps between elements along an axis ("h" or "v"); needs three or more. */
export function distributePositions(els, axis) {
  if (els.length < 3) return [];
  const H = axis !== "v";
  const sorted = els.slice().sort((a, b) => (H ? a.x - b.x : a.y - b.y));
  const first = sorted[0], last = sorted[sorted.length - 1];
  const span = H ? last.x + last.w - first.x : last.y + last.h - first.y;
  const sizes = sorted.reduce((s, e) => s + (H ? e.w : e.h), 0);
  const gap = (span - sizes) / (sorted.length - 1);
  let pos = H ? first.x : first.y;
  return sorted.map((e) => {
    const out = H ? { id: e.id, x: Math.round(pos), y: e.y } : { id: e.id, x: e.x, y: Math.round(pos) };
    pos += (H ? e.w : e.h) + gap;
    return out;
  });
}
/** Positions for laying items out as a tidy grid starting at (x, y). */
export function gridLayout(sizes, { x = 0, y = 0, columns = 3, gap = 32 } = {}) {
  const out = [];
  let col = 0, rowY = y, rowH = 0, cx = x;
  for (const s of sizes) {
    if (col === columns) { col = 0; rowY += rowH + gap; rowH = 0; cx = x; }
    out.push({ x: Math.round(cx), y: Math.round(rowY) });
    cx += s.w + gap; rowH = Math.max(rowH, s.h); col++;
  }
  return out;
}

// ───────────────────────────── the model: changes, undo and redo

/** The live document with recorded changes. Every change goes through a transaction,
 *  which records each touched element or edge before and after, so undo and redo
 *  restore exactly what changed. */
export class CanvasModel {
  /** clean(el), when given, runs on every element at load and on every element a step
   *  touches, before the step is recorded or announced: the window passes its HTML
   *  sanitizer, so nothing unsafe reaches the screen, an export or the undo history. */
  constructor(doc, { limit = 200, clean = null } = {}) {
    this.doc = normalizeDocument(doc);
    this.limit = limit;
    this.clean = typeof clean === "function" ? clean : null;
    if (this.clean) for (const el of this.doc.elements) this.clean(el);
    this.undoStack = [];
    this.redoStack = [];
    this.tx = null;
    this.depth = 0;
    this.listeners = new Set();
    this.reindex();
  }
  reindex() {
    this.els = new Map(this.doc.elements.map((e) => [e.id, e]));
    this.edgeMap = new Map(this.doc.edges.map((e) => [e.id, e]));
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(change) { for (const fn of this.listeners) { try { fn(change); } catch (e) { /* a listener must not break the model */ } } }
  get(id) { return this.els.get(id) || null; }
  edge(id) { return this.edgeMap.get(id) || null; }
  get elements() { return this.doc.elements; }
  get edges() { return this.doc.edges; }
  order() { return this.doc.elements.map((e) => e.id); }

  transact(label, fn) {
    const outer = !this.tx;
    if (outer) this.tx = { label, els: new Map(), edges: new Map(), order: null, meta: null };
    this.depth++;
    let result;
    try { result = fn(this); }
    finally {
      this.depth--;
      if (outer) {
        const tx = this.tx;
        this.tx = null;
        this.commit(tx);
      }
    }
    return result;
  }
  /** A transaction left open across events (a drag); end() records it as one step. */
  begin(label) { if (this.tx) return false; this.tx = { label, els: new Map(), edges: new Map(), order: null, meta: null }; this.manual = true; return true; }
  end() { if (!this.manual) return; const tx = this.tx; this.tx = null; this.manual = false; this.commit(tx); }
  /** Abandon an open transaction and put everything back as it was. */
  cancel() {
    if (!this.manual) return;
    const tx = this.tx; this.tx = null; this.manual = false;
    this.apply({ els: [...tx.els].map(([id, before]) => ({ id, before, after: null })), edges: [...tx.edges].map(([id, before]) => ({ id, before, after: null })), order: tx.order ? { before: tx.order } : null, meta: tx.meta ? { before: tx.meta } : null }, "before");
    this.emit({ kind: "reset" });
  }
  touchEl(id) { if (this.tx && !this.tx.els.has(id)) this.tx.els.set(id, clone(this.els.get(id)) || null); }
  touchEdge(id) { if (this.tx && !this.tx.edges.has(id)) this.tx.edges.set(id, clone(this.edgeMap.get(id)) || null); }
  touchOrder() { if (this.tx && !this.tx.order) this.tx.order = this.order(); }
  touchMeta() { if (this.tx && !this.tx.meta) this.tx.meta = metaOf(this.doc); }
  commit(tx) {
    const entry = { label: tx.label, els: [], edges: [], order: null, meta: null };
    for (const [id, before] of tx.els) {
      const live = this.els.get(id);
      if (live && this.clean) this.clean(live);
      const after = clone(live) || null;
      if (JSON.stringify(before) !== JSON.stringify(after)) entry.els.push({ id, before, after });
    }
    for (const [id, before] of tx.edges) {
      const after = clone(this.edgeMap.get(id)) || null;
      if (JSON.stringify(before) !== JSON.stringify(after)) entry.edges.push({ id, before, after });
    }
    if (tx.order) { const now = this.order(); if (now.join() !== tx.order.join()) entry.order = { before: tx.order, after: now }; }
    if (tx.meta) { const now = metaOf(this.doc); if (JSON.stringify(now) !== JSON.stringify(tx.meta)) entry.meta = { before: tx.meta, after: now }; }
    if (!entry.els.length && !entry.edges.length && !entry.order && !entry.meta) return;
    this.undoStack.push(entry);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
    this.doc.modified = Date.now();
    this.emit(changeOf(entry, "do"));
  }
  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }
  undo() { const e = this.undoStack.pop(); if (!e) return null; this.apply(e, "before"); this.redoStack.push(e); this.doc.modified = Date.now(); this.emit(changeOf(e, "undo")); return e.label; }
  redo() { const e = this.redoStack.pop(); if (!e) return null; this.apply(e, "after"); this.undoStack.push(e); this.doc.modified = Date.now(); this.emit(changeOf(e, "redo")); return e.label; }
  apply(entry, side) {
    for (const c of entry.els) {
      const value = c[side];
      if (value) { const existing = this.els.get(c.id); if (existing) Object.assign(clear(existing), clone(value)); else { const el = clone(value); this.doc.elements.push(el); this.els.set(el.id, el); } }
      else if (this.els.has(c.id)) { this.doc.elements = this.doc.elements.filter((e) => e.id !== c.id); this.els.delete(c.id); }
    }
    for (const c of entry.edges) {
      const value = c[side];
      if (value) { const existing = this.edgeMap.get(c.id); if (existing) Object.assign(clear(existing), clone(value)); else { const ed = clone(value); this.doc.edges.push(ed); this.edgeMap.set(ed.id, ed); } }
      else if (this.edgeMap.has(c.id)) { this.doc.edges = this.doc.edges.filter((e) => e.id !== c.id); this.edgeMap.delete(c.id); }
    }
    const order = entry.order ? entry.order[side] : null;
    if (order) this.sortBy(order);
    else if (entry.els.some((c) => !c.before !== !c.after)) {
      // Restored elements go back where they were: keep the order recorded with them.
    }
    if (entry.meta) Object.assign(this.doc, clone(entry.meta[side]));
  }
  sortBy(order) {
    const rank = new Map(order.map((id, i) => [id, i]));
    this.doc.elements.sort((a, b) => (rank.has(a.id) ? rank.get(a.id) : 1e9) - (rank.has(b.id) ? rank.get(b.id) : 1e9));
  }

  add(el, index) {
    return this.transact("add", () => {
      const item = el;
      this.touchEl(item.id); this.touchOrder();
      if (Number.isInteger(index) && index >= 0 && index < this.doc.elements.length) this.doc.elements.splice(index, 0, item);
      else this.doc.elements.push(item);
      this.els.set(item.id, item);
      return item;
    });
  }
  update(id, patch) {
    const el = this.els.get(id);
    if (!el) return null;
    return this.transact("update", () => {
      this.touchEl(id);
      const p = typeof patch === "function" ? patch(clone(el)) : patch;
      mergeInto(el, p);
      return el;
    });
  }
  remove(ids) {
    const set = new Set(ids);
    return this.transact("remove", () => {
      this.touchOrder();
      for (const id of set) this.touchEl(id);
      for (const ed of this.doc.edges) if (set.has(ed.from.id) || set.has(ed.to.id)) { this.touchEdge(ed.id); }
      for (const el of this.doc.elements) if (el.parent && set.has(el.parent) && !set.has(el.id)) { this.touchEl(el.id); el.parent = ""; }
      this.doc.elements = this.doc.elements.filter((e) => !set.has(e.id));
      for (const id of set) this.els.delete(id);
      const gone = this.doc.edges.filter((e) => set.has(e.from.id) || set.has(e.to.id)).map((e) => e.id);
      this.doc.edges = this.doc.edges.filter((e) => !(set.has(e.from.id) || set.has(e.to.id)));
      for (const id of gone) this.edgeMap.delete(id);
    });
  }
  addEdge(props) {
    return this.transact("connect", () => {
      const ed = props.route && props.style && props.label ? props : createEdge(props);
      this.touchEdge(ed.id);
      this.doc.edges.push(ed);
      this.edgeMap.set(ed.id, ed);
      return ed;
    });
  }
  updateEdge(id, patch) {
    const ed = this.edgeMap.get(id);
    if (!ed) return null;
    return this.transact("edge", () => { this.touchEdge(id); mergeInto(ed, typeof patch === "function" ? patch(clone(ed)) : patch); return ed; });
  }
  removeEdges(ids) {
    const set = new Set(ids);
    return this.transact("remove-edge", () => {
      for (const id of set) this.touchEdge(id);
      this.doc.edges = this.doc.edges.filter((e) => !set.has(e.id));
      for (const id of set) this.edgeMap.delete(id);
    });
  }
  setMeta(patch) {
    return this.transact("meta", () => {
      this.touchMeta();
      for (const [k, v] of Object.entries(patch)) {
        if (k === "settings" && isObj(v)) this.doc.settings = { ...this.doc.settings, ...v };
        else if (["name", "folder", "archived"].includes(k)) this.doc[k] = v;
        else if (k === "assets" && isObj(v)) this.doc.assets = { ...this.doc.assets, ...v };
      }
    });
  }
  /** Stacking order: "front", "back", "forward", "backward". Groups stay below their children. */
  restack(ids, how) {
    const set = new Set(ids);
    return this.transact("order", () => {
      this.touchOrder();
      const list = this.doc.elements;
      if (how === "front") this.doc.elements = [...list.filter((e) => !set.has(e.id)), ...list.filter((e) => set.has(e.id))];
      else if (how === "back") this.doc.elements = [...list.filter((e) => set.has(e.id)), ...list.filter((e) => !set.has(e.id))];
      else if (how === "forward") {
        for (let i = list.length - 2; i >= 0; i--) if (set.has(list[i].id) && !set.has(list[i + 1].id)) [list[i], list[i + 1]] = [list[i + 1], list[i]];
      } else if (how === "backward") {
        for (let i = 1; i < list.length; i++) if (set.has(list[i].id) && !set.has(list[i - 1].id)) [list[i], list[i - 1]] = [list[i - 1], list[i]];
      }
    });
  }
  /** Elements contained by a group, at any depth. */
  descendants(groupId) {
    const out = [];
    const queue = [groupId];
    while (queue.length) {
      const id = queue.shift();
      for (const e of this.doc.elements) if (e.parent === id && !out.includes(e)) { out.push(e); if (e.type === "group") queue.push(e.id); }
    }
    return out;
  }
  replaceDocument(doc) {
    this.doc = normalizeDocument(doc);
    this.undoStack = []; this.redoStack = [];
    this.reindex();
    this.emit({ kind: "reset" });
  }
}
function metaOf(doc) { return { name: doc.name, folder: doc.folder, archived: doc.archived, settings: clone(doc.settings), assets: clone(doc.assets) }; }
function clear(obj) { for (const k of Object.keys(obj)) delete obj[k]; return obj; }
function mergeInto(target, patch) {
  if (!isObj(patch)) return;
  for (const [k, v] of Object.entries(patch)) {
    if (k === "id") continue;
    if ((k === "style" || k === "data" || k === "label" || k === "from" || k === "to") && isObj(v) && isObj(target[k])) {
      if (k === "from" || k === "to") { target[k] = endpoint(v); continue; }
      for (const [kk, vv] of Object.entries(v)) { if (vv === null) delete target[k][kk]; else target[k][kk] = clone(vv); }
    } else target[k] = clone(v);
  }
}
function changeOf(entry, kind) {
  return { kind, label: entry.label, elements: entry.els.map((c) => c.id), edges: entry.edges.map((c) => c.id), order: !!entry.order, meta: !!entry.meta };
}

// ───────────────────────────── spatial index (viewport culling)

export class SpatialIndex {
  constructor(cell = 600) { this.cell = cell; this.cells = new Map(); this.where = new Map(); }
  keys(b) {
    const c = this.cell, out = [];
    const x1 = Math.floor(b.x / c), y1 = Math.floor(b.y / c), x2 = Math.floor((b.x + b.w) / c), y2 = Math.floor((b.y + b.h) / c);
    if ((x2 - x1 + 1) * (y2 - y1 + 1) > 400) return ["*"];
    for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) out.push(x + ":" + y);
    return out;
  }
  set(id, b) {
    this.delete(id);
    const keys = this.keys(b);
    for (const k of keys) { let s = this.cells.get(k); if (!s) this.cells.set(k, (s = new Set())); s.add(id); }
    this.where.set(id, { keys, b });
  }
  delete(id) {
    const w = this.where.get(id);
    if (!w) return;
    for (const k of w.keys) { const s = this.cells.get(k); if (s) { s.delete(id); if (!s.size) this.cells.delete(k); } }
    this.where.delete(id);
  }
  query(rect) {
    const out = new Set();
    const keys = this.keys(rect);
    const scan = keys[0] === "*" ? [...this.cells.keys()] : [...keys, "*"];
    for (const k of scan) {
      const s = this.cells.get(k);
      if (!s) continue;
      for (const id of s) { const w = this.where.get(id); if (w && intersects(w.b, rect)) out.add(id); }
    }
    return out;
  }
  clear() { this.cells.clear(); this.where.clear(); }
  get size() { return this.where.size; }
}

// ───────────────────────────── search, stats, sources

export function plainText(html) {
  return String(html || "").replace(/<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, "").replace(/<(br|\/p|\/li|\/h\d|\/div)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
export const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Every searchable string of an element. */
export function elementText(el) {
  const d = el.data || {}, c = d.cache || {};
  const parts = [d.title, d.html && plainText(d.html), d.name, d.url, d.description, d.alt,
    c.title, c.text, c.comment && plainText(c.comment), c.html && plainText(c.html), c.authors && [].concat(c.authors).join(" "), c.year, c.page && "p. " + c.page,
    c.name, ...(c.tags || []),
    ...(d.items || []).map((i) => i.text), ...(el.comments || []).map((cm) => cm.text)];
  return parts.filter(Boolean).join("\n");
}
export function searchDocument(doc, query) {
  const terms = fold(query).trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const hits = [];
  for (const el of doc.elements) { const t = fold(elementText(el)); if (terms.every((x) => t.includes(x))) hits.push({ kind: "element", id: el.id }); }
  for (const ed of doc.edges) { const t = fold([ed.label?.text, ...(ed.comments || []).map((c) => c.text)].join("\n")); if (t && terms.every((x) => t.includes(x))) hits.push({ kind: "edge", id: ed.id }); }
  return hits;
}
export function refKey(ref) { return ref && ref.libraryID != null && ref.key ? ref.libraryID + ":" + ref.key : ""; }
/** The Zotero sources linked from a canvas (items, notes, annotations, attachments). */
export function linkedSources(doc) {
  const out = new Map();
  for (const el of doc.elements) {
    const ref = el.data?.ref;
    const k = refKey(ref);
    if (!k || out.has(k)) continue;
    const c = el.data?.cache || {};
    // An annotation is named by its own passage (or comment), not its document's title.
    const own = el.type === "zotero-annotation" ? String(c.text || c.comment || "").replace(/\s+/g, " ").trim().slice(0, 90) : "";
    out.set(k, { ref, type: el.type, title: own || c.title || el.data?.name || "", document: own ? c.title || "" : "" });
  }
  return [...out.values()];
}
export function stats(doc) {
  const works = new Set();
  for (const el of doc.elements) {
    const c = el.data?.cache || {};
    const k = c.parentKey ? c.parentLibraryID + ":" + c.parentKey : refKey(el.data?.ref);
    if (k && (ZOTERO_TYPES.includes(el.type) || (el.type === "file" && el.data?.ref))) works.add(k);
  }
  return { elements: doc.elements.length, connections: doc.edges.length, sources: works.size };
}
export function commentCount(item) { return Array.isArray(item?.comments) ? item.comments.length : 0; }

// ───────────────────────────── duplication

/** Copies of elements (with their group contents) and of the edges between them. */
export function duplicateSet(doc, ids, { dx = 24, dy = 24 } = {}) {
  const byId = new Map(doc.elements.map((e) => [e.id, e]));
  const chosen = new Set();
  const addDeep = (id) => {
    if (chosen.has(id) || !byId.has(id)) return;
    chosen.add(id);
    if (byId.get(id).type === "group") for (const e of doc.elements) if (e.parent === id) addDeep(e.id);
  };
  ids.forEach(addDeep);
  const map = new Map();
  for (const id of chosen) map.set(id, newId("el"));
  const elements = doc.elements.filter((e) => chosen.has(e.id)).map((e) => {
    const c = clone(e);
    c.id = map.get(e.id); c.x += dx; c.y += dy; c.created = Date.now();
    c.parent = map.get(e.parent) || (chosen.has(e.parent) ? "" : e.parent || "");
    c.comments = (c.comments || []).map((cm) => ({ ...cm, id: newId("cm") }));
    return c;
  });
  const edges = doc.edges.filter((e) => (e.from.id ? chosen.has(e.from.id) : false) && (e.to.id ? chosen.has(e.to.id) : false)).map((e) => {
    const c = clone(e);
    c.id = newId("ed");
    c.from = { ...c.from, id: map.get(e.from.id) };
    c.to = { ...c.to, id: map.get(e.to.id) };
    c.comments = (c.comments || []).map((cm) => ({ ...cm, id: newId("cm") }));
    return c;
  });
  return { elements, edges, map };
}

// ───────────────────────────── URLs

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|avif|bmp)(\?.*)?$/i;
export function parseTime(value) {
  const s = String(value ?? "").trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) return Number(s);
  const hms = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(s);
  if (hms && (hms[1] || hms[2] || hms[3])) return Number(hms[1] || 0) * 3600 + Number(hms[2] || 0) * 60 + Number(hms[3] || 0);
  const parts = s.split(":").map(Number);
  if (parts.length >= 2 && parts.length <= 3 && parts.every((n) => Number.isFinite(n) && n >= 0)) return parts.reduce((a, n) => a * 60 + n, 0);
  return 0;
}
export function formatTime(sec) {
  const s = Math.max(0, Math.floor(num(sec)));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(r).padStart(2, "0");
}
export function parseYouTube(url) {
  let u;
  try { u = new URL(String(url).trim()); } catch (e) { return null; }
  const host = u.hostname.replace(/^www\.|^m\.|^music\./, "");
  let id = "";
  if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v") || "";
    else { const m = /^\/(embed|shorts|live|v)\/([^/?#]+)/.exec(u.pathname); if (m) id = m[2]; }
  }
  if (!/^[\w-]{11}$/.test(id)) return null;
  const start = parseTime(u.searchParams.get("t") || u.searchParams.get("start") || "");
  return { videoId: id, start };
}
export function youtubeUrl(videoId, start = 0) { return "https://www.youtube.com/watch?v=" + videoId + (start > 0 ? "&t=" + Math.floor(start) + "s" : ""); }
export function youtubeEmbed(videoId, start = 0) { return "https://www.youtube-nocookie.com/embed/" + videoId + "?autoplay=1&rel=0" + (start > 0 ? "&start=" + Math.floor(start) : ""); }
export function youtubeThumb(videoId) { return "https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg"; }
/** What a pasted or dropped URL is: a YouTube video, an image or a web page. */
export function classifyUrl(text) {
  const s = String(text || "").trim();
  if (!/^https?:\/\/\S+$/i.test(s)) return null;
  let u;
  try { u = new URL(s); } catch (e) { return null; }
  const yt = parseYouTube(s);
  if (yt) return { kind: "youtube", url: s, ...yt };
  if (IMAGE_EXT.test(u.pathname)) return { kind: "image", url: s };
  return { kind: "web", url: u.href };
}
/** Title, description, image and icon from a page's HTML head. */
export function parsePageMeta(html, baseUrl) {
  const head = String(html || "").slice(0, 300000);
  const attr = (tag, name) => { const m = new RegExp("\\b" + name + "\\s*=\\s*(\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i").exec(tag); return m ? (m[2] ?? m[3] ?? m[4] ?? "") : ""; };
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const meta = (...names) => {
    for (const n of names) for (const tag of metas) { const key = (attr(tag, "property") || attr(tag, "name")).toLowerCase(); if (key === n) { const c = attr(tag, "content"); if (c) return decode(c); } }
    return "";
  };
  const title = meta("og:title", "twitter:title") || decode((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head) || [])[1] || "").trim();
  const description = meta("og:description", "twitter:description", "description");
  let image = meta("og:image", "og:image:url", "twitter:image");
  let icon = "";
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const rel = attr(m[0], "rel").toLowerCase();
    if (/(^|\s)(icon|shortcut icon|apple-touch-icon)(\s|$)/.test(rel)) { icon = attr(m[0], "href"); if (rel.includes("apple")) break; }
  }
  const abs = (v) => { if (!v) return ""; try { return new URL(decode(v), baseUrl).href; } catch (e) { return ""; } };
  let origin = "";
  try { origin = new URL(baseUrl).origin; } catch (e) {}
  return { title: title.replace(/\s+/g, " ").slice(0, 300), description: description.replace(/\s+/g, " ").slice(0, 600), image: abs(image), favicon: abs(icon) || (origin ? origin + "/favicon.ico" : "") };
}
function decode(s) {
  return String(s).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
}
export function escapeHtml(s) { return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
/** Plain text → the HTML of a free note (paragraphs and line breaks). */
export function textToHtml(text) {
  return String(text || "").split(/\n{2,}/).map((p) => "<p>" + escapeHtml(p).replace(/\n/g, "<br>") + "</p>").join("");
}

// ───────────────────────────── Markdown (JSON Canvas text nodes)

export function htmlToMarkdown(html) {
  let s = String(html || "");
  s = s.replace(/<li\b[^>]*data-checked="true"[^>]*>([\s\S]*?)<\/li>/gi, (_, t) => "\n- [x] " + inline(t))
    .replace(/<li\b[^>]*data-checked="false"[^>]*>([\s\S]*?)<\/li>/gi, (_, t) => "\n- [ ] " + inline(t));
  s = s.replace(/<ol\b[^>]*>([\s\S]*?)<\/ol>/gi, (_, body) => { let n = 0; return "\n" + body.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (__, t) => "\n" + (++n) + ". " + inline(t)) + "\n"; });
  s = s.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, t) => "\n- " + inline(t));
  s = s.replace(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, t) => "\n\n" + "#".repeat(Number(n)) + " " + inline(t) + "\n\n");
  s = s.replace(/<\/?(ul|ol)\b[^>]*>/gi, "\n");
  s = s.replace(/<p\b[^>]*>([\s\S]*?)<\/p>/gi, (_, t) => "\n\n" + inline(t) + "\n\n");
  s = inline(s);
  return s.replace(/\n{3,}/g, "\n\n").trim();
  function inline(t) {
    return plainEntities(String(t)
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, "**$2**")
      .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, "*$2*")
      .replace(/<(s|del|strike)\b[^>]*>([\s\S]*?)<\/\1>/gi, "~~$2~~")
      .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, "`$1`")
      .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, "[$2]($1)")
      .replace(/<[^>]+>/g, ""));
  }
}
function plainEntities(s) { return s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&"); }
export function markdownToHtml(md) {
  const lines = String(md || "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let list = null, para = [];
  const inline = (t) => escapeHtml(t)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, a, h) => (/^(https?|zotero|mailto):/i.test(h) ? `<a href="${h}">${a}</a>` : a))
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>").replace(/(^|[^\w])_([^_]+)_(?!\w)/g, "$1<em>$2</em>").replace(/~~([^~]+)~~/g, "<s>$1</s>").replace(/`([^`]+)`/g, "<code>$1</code>");
  const flushPara = () => { if (para.length) { out.push("<p>" + para.map(inline).join("<br>") + "</p>"); para = []; } };
  const flushList = () => { if (list) { out.push(`<${list.tag}${list.check ? ' class="checklist"' : ""}>` + list.items.join("") + `</${list.tag}>`); list = null; } };
  for (const line of lines) {
    let m;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) { flushPara(); flushList(); const n = Math.min(3, m[1].length); out.push(`<h${n}>${inline(m[2])}</h${n}>`); }
    else if ((m = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line))) { flushPara(); if (!list || !list.check) { flushList(); list = { tag: "ul", check: true, items: [] }; } list.items.push(`<li data-checked="${m[1] !== " "}">${inline(m[2])}</li>`); }
    else if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) { flushPara(); if (!list || list.tag !== "ul" || list.check) { flushList(); list = { tag: "ul", items: [] }; } list.items.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) { flushPara(); if (!list || list.tag !== "ol") { flushList(); list = { tag: "ol", items: [] }; } list.items.push(`<li>${inline(m[1])}</li>`); }
    else if (!line.trim()) { flushPara(); flushList(); }
    else { flushList(); para.push(line); }
  }
  flushPara(); flushList();
  return out.join("");
}

// ───────────────────────────── JSON Canvas (Obsidian) interoperability

const JC_COLORS = { 1: "#cc2936", 2: "#e08a2e", 3: "#d9b23a", 4: "#5b8c6e", 5: "#3aa6b9", 6: "#8b6fd1" };
const JC_FROM_NAME = { red: "1", orange: "2", yellow: "3", green: "4", blue: "5", purple: "6" };
/** The JSON Canvas 1.0 file for a canvas, the files it refers to and what was lost. */
export function toJsonCanvas(doc, { assetPath = (id) => id, zoteroLink, describe = (el) => elementText(el) } = {}) {
  const warnings = new Set();
  const files = [];
  const nodes = [];
  const ids = new Set();
  // Groups first: in JSON Canvas the first node is drawn at the bottom.
  const ordered = [...doc.elements.filter((e) => e.type === "group"), ...doc.elements.filter((e) => e.type !== "group")];
  for (const el of ordered) {
    if (el.rot) warnings.add("rotation");
    if ((el.comments || []).length) warnings.add("comments");
    const base = { id: el.id, x: Math.round(el.x), y: Math.round(el.y), width: Math.round(el.w), height: Math.round(el.h) };
    const color = JC_FROM_NAME[el.style?.color] || (isHex(el.style?.color) ? el.style.color : undefined);
    if (color) base.color = color;
    const d = el.data || {};
    if (el.type === "group") { nodes.push({ ...base, type: "group", label: d.title || "" }); ids.add(el.id); continue; }
    if (el.type === "draw") { warnings.add("drawings"); continue; }
    if ((el.type === "image" || el.type === "file") && d.asset && doc.assets?.[d.asset]) {
      const path = assetPath(d.asset, doc.assets[d.asset]);
      files.push({ asset: d.asset, path });
      nodes.push({ ...base, type: "file", file: path }); ids.add(el.id); continue;
    }
    if (el.type === "image" && d.src && /^https?:/i.test(d.src)) { nodes.push({ ...base, type: "link", url: d.src }); ids.add(el.id); continue; }
    if (el.type === "link" && d.url) { nodes.push({ ...base, type: "link", url: d.url }); ids.add(el.id); continue; }
    if (el.type === "youtube" && d.videoId) { nodes.push({ ...base, type: "link", url: youtubeUrl(d.videoId, d.start) }); ids.add(el.id); continue; }
    if (el.type === "shape") warnings.add("shapes");
    if (ZOTERO_TYPES.includes(el.type)) warnings.add("zotero");
    let text;
    if (el.type === "note" || el.type === "text" || el.type === "shape") text = htmlToMarkdown(d.html);
    else if (el.type === "todo") text = (d.title ? "**" + d.title + "**\n\n" : "") + (d.items || []).map((i) => `- [${i.done ? "x" : " "}] ${i.text}`).join("\n");
    else if (ZOTERO_TYPES.includes(el.type)) {
      const c = d.cache || {};
      const link = zoteroLink ? zoteroLink(el) : "";
      const head = c.title ? (link ? `[${c.title}](${link})` : c.title) : link;
      const meta = [[].concat(c.authors || []).join(", "), c.year, c.page ? "p. " + c.page : ""].filter(Boolean).join(" · ");
      text = [head && "**" + head + "**", meta, c.text && "> " + String(c.text).replace(/\n/g, "\n> "), c.comment && htmlToMarkdown(c.comment), c.html && htmlToMarkdown(c.html)].filter(Boolean).join("\n\n");
    } else if (el.type === "canvas-link") text = "↗ " + (d.cache?.name || "Research Canvas");
    else text = describe(el);
    nodes.push({ ...base, type: "text", text: text || "" }); ids.add(el.id);
  }
  const edges = [];
  for (const ed of doc.edges) {
    if (!ed.from.id || !ed.to.id || !ids.has(ed.from.id) || !ids.has(ed.to.id)) { warnings.add("free-lines"); continue; }
    if ((ed.comments || []).length) warnings.add("comments");
    if (ed.route === "orthogonal" || ed.style.dash !== "solid" || ed.style.opacity < 1 || !["none", "arrow"].includes(ed.style.startCap) || !["none", "arrow"].includes(ed.style.endCap)) warnings.add("line-styles");
    const geom = edgeGeometry(ed, (id) => doc.elements.find((e) => e.id === id));
    const out = { id: ed.id, fromNode: ed.from.id, toNode: ed.to.id };
    if (geom?.fromSide) out.fromSide = geom.fromSide;
    if (geom?.toSide) out.toSide = geom.toSide;
    out.fromEnd = ed.style.startCap === "none" ? "none" : "arrow";
    out.toEnd = ed.style.endCap === "none" ? "none" : "arrow";
    if (ed.style.color) out.color = ed.style.color;
    if (ed.label?.text) out.label = ed.label.text;
    edges.push(out);
  }
  return { canvas: { nodes, edges }, files, warnings: [...warnings] };
}
/** A canvas document from a JSON Canvas file. `resolveFile(path)` may turn file nodes into assets. */
export function fromJsonCanvas(json, { name = "", resolveFile } = {}) {
  const src = typeof json === "string" ? JSON.parse(json) : json;
  if (!isObj(src) || (!Array.isArray(src.nodes) && !Array.isArray(src.edges))) throw new Error("CANVAS_BAD_JSON_CANVAS");
  const doc = createDocument({ name });
  const warnings = new Set();
  // JSON Canvas ids are any string; ours must be safe for attributes and files.
  const idMap = new Map();
  const mapId = (raw, prefix) => {
    const key = String(raw);
    if (!idMap.has(key)) idMap.set(key, SAFE_ID.test(key) ? key : newId(prefix));
    return idMap.get(key);
  };
  const color = (c) => (c == null ? "default" : JC_COLORS[c] ? Object.keys(JC_FROM_NAME).find((k) => JC_FROM_NAME[k] === String(c)) : isHex(c) ? c.toLowerCase() : "default");
  for (const n of src.nodes || []) {
    if (!isObj(n) || !n.id) continue;
    const geo = { id: mapId(n.id, "el"), x: num(n.x), y: num(n.y), w: Math.max(20, num(n.width, 250)), h: Math.max(20, num(n.height, 60)), style: { color: color(n.color) } };
    let el;
    if (n.type === "text") el = createElement("note", { ...geo, data: { html: markdownToHtml(n.text || "") } });
    else if (n.type === "group") el = createElement("group", { ...geo, data: { title: n.label || "" } });
    else if (n.type === "link") {
      const yt = parseYouTube(n.url || "");
      el = yt ? createElement("youtube", { ...geo, data: { url: n.url, videoId: yt.videoId, start: yt.start } })
        : IMAGE_EXT.test(String(n.url || "")) ? createElement("image", { ...geo, data: { src: n.url } })
          : createElement("link", { ...geo, data: { url: n.url || "", title: n.url || "" } });
    } else if (n.type === "file") {
      const file = String(n.file || "");
      const resolved = resolveFile ? resolveFile(file) : null;
      const isImg = IMAGE_EXT.test(file);
      if (resolved && resolved.asset) el = createElement(isImg ? "image" : "file", { ...geo, data: { asset: resolved.asset, name: file.split("/").pop() } });
      else { warnings.add("missing-files"); el = createElement("file", { ...geo, data: { name: file.split("/").pop(), missing: true, path: file } }); }
      if (n.subpath) warnings.add("subpaths");
    } else { warnings.add("unknown-nodes"); continue; }
    doc.elements.push(el);
  }
  // Groups contain the nodes inside their box.
  const groups = doc.elements.filter((e) => e.type === "group").sort((a, b) => a.w * a.h - b.w * b.h);
  for (const el of doc.elements) {
    if (el.type === "group") continue;
    const g = groups.find((gr) => contains(gr, el));
    if (g) el.parent = g.id;
  }
  doc.elements = [...doc.elements.filter((e) => e.type === "group"), ...doc.elements.filter((e) => e.type !== "group")];
  const ids = new Set(doc.elements.map((e) => e.id));
  for (const e of src.edges || []) {
    if (!isObj(e) || !idMap.has(String(e.fromNode)) || !idMap.has(String(e.toNode))) continue;
    const fromId = idMap.get(String(e.fromNode)), toId = idMap.get(String(e.toNode));
    if (!ids.has(fromId) || !ids.has(toId)) continue;
    const c = e.color == null ? "#6b7280" : JC_COLORS[e.color] || (isHex(e.color) ? e.color : "#6b7280");
    doc.edges.push(createEdge({
      id: e.id && SAFE_ID.test(String(e.id)) ? String(e.id) : undefined,
      from: { id: fromId, side: SIDES.includes(e.fromSide) ? e.fromSide : "auto" },
      to: { id: toId, side: SIDES.includes(e.toSide) ? e.toSide : "auto" },
      route: "curved", label: { text: e.label || "" },
      style: { color: c, startCap: e.fromEnd === "arrow" ? "arrow" : "none", endCap: e.toEnd === "none" ? "none" : "arrow" },
    }));
  }
  return { doc: normalizeDocument(doc), warnings: [...warnings] };
}

// ───────────────────────────── native backup format

/** The portable backup of a canvas: the document plus its files, base64-encoded. */
export function backupPayload(doc, files = {}) {
  return { format: FORMAT + "-backup", version: VERSION, exported: new Date().toISOString(), canvas: clone(doc), files };
}
export function readBackup(json) {
  const src = typeof json === "string" ? JSON.parse(json) : json;
  if (isObj(src) && src.format === FORMAT + "-backup" && isObj(src.canvas)) return { doc: normalizeDocument(src.canvas), files: isObj(src.files) ? src.files : {} };
  if (isObj(src) && src.format === FORMAT) return { doc: normalizeDocument(src), files: {} };
  throw new Error("CANVAS_BAD_BACKUP");
}

// ───────────────────────────── thumbnails

/** A small SVG picture of the canvas for the gallery: real positions, colours and lines. */
export function thumbnailSvg(doc, { width = 320, height = 180 } = {}) {
  const els = doc.elements.slice(0, 600);
  const box = unionBounds(els.map(bounds));
  const head = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`;
  if (!box) return head + "</svg>";
  const pad = 14;
  const k = Math.min((width - pad * 2) / Math.max(1, box.w), (height - pad * 2) / Math.max(1, box.h), 0.6);
  const ox = (width - box.w * k) / 2 - box.x * k, oy = (height - box.h * k) / 2 - box.y * k;
  const T = (x, y) => [f(x * k + ox), f(y * k + oy)];
  const lookup = new Map(els.map((e) => [e.id, e]));
  let body = "";
  for (const ed of doc.edges.slice(0, 600)) {
    const g = edgeGeometry(ed, (id) => lookup.get(id));
    if (!g) continue;
    const pts = g.points.map((p) => T(p.x, p.y).join(",")).join(" ");
    body += `<polyline points="${pts}" fill="none" stroke="${escapeHtml(ed.style.color)}" stroke-opacity="0.7" stroke-width="1.2"/>`;
  }
  for (const el of els) {
    const [x, y] = T(el.x, el.y);
    const w = f(el.w * k), h = f(el.h * k);
    const col = el.style?.color || "default";
    const fill = isHex(col) ? col : COLOR_HEX[col] || "#ffffff";
    const accent = isHex(col) ? col : ACCENT_HEX[col] || "#9ca3af";
    if (el.type === "group") { body += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${fill}" fill-opacity="0.35" stroke="${accent}" stroke-dasharray="3 2" stroke-width="0.8"/>`; continue; }
    if (el.type === "draw") { body += `<path d="${strokePath(el.data.points || [], (el.w / (el.data.baseW || el.w)) * k, (el.h / (el.data.baseH || el.h)) * k)}" transform="translate(${x} ${y})" fill="none" stroke="${escapeHtml(el.style.stroke || "#1f2430")}" stroke-opacity="${el.style.opacity ?? 1}" stroke-width="${f(Math.max(0.6, (el.style.strokeWidth || 3) * k))}" stroke-linecap="round"/>`; continue; }
    if (el.type === "shape") { body += `<path d="${shapePath(el.data.shape, el.w * k, el.h * k)}" transform="translate(${x} ${y})" fill="${fill}" stroke="${accent}" stroke-width="0.8"/>`; continue; }
    const rot = el.rot ? ` transform="rotate(${el.rot} ${f(+x + w / 2)} ${f(+y + h / 2)})"` : "";
    body += `<g${rot}><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${fill}" stroke="${accent}" stroke-opacity="0.55" stroke-width="0.7"/>`;
    if (el.type === "zotero-annotation" || el.type === "zotero-item") body += `<rect x="${x}" y="${y}" width="${f(Math.max(1.2, 3 * k))}" height="${h}" fill="${accent}"/>`;
    const lines = Math.min(4, Math.floor((el.h * k - 6) / 5));
    for (let i = 0; i < lines; i++) body += `<rect x="${f(+x + 4)}" y="${f(+y + 4 + i * 5)}" width="${f(Math.max(2, (+w - 8) * (i === 0 ? 0.7 : 0.9)))}" height="1.6" rx="0.8" fill="${accent}" fill-opacity="${i === 0 ? 0.75 : 0.35}"/>`;
    body += "</g>";
  }
  return head + body + "</svg>";
}

// ───────────────────────────── templates

export const TEMPLATES = ["blank", "concept-map", "flowchart", "timeline", "literature-review", "argument-map", "brainstorm"];

/** Elements and edges for a template. `t(key)` gives the placeholder texts. */
export function buildTemplate(id, t = (k) => k) {
  const els = [], edges = [];
  const add = (type, props) => { const e = createElement(type, props); els.push(e); return e; };
  const link = (a, b, extra = {}) => edges.push(createEdge({ from: { id: a.id }, to: { id: b.id }, ...extra }));
  const html = (s) => textToHtml(s);
  if (id === "concept-map") {
    const title = add("text", { x: 0, y: -330, w: 560, h: 64, data: { html: html(t("tpl.concept.title")), variant: "title" } });
    title.x = -280;
    const c = add("shape", { x: -110, y: -60, w: 220, h: 120, data: { shape: "ellipse", html: html(t("tpl.concept.central")) }, style: { color: "red", fontSize: 18 } });
    const spots = [[-470, -250], [250, -250], [-470, 170], [250, 170]];
    spots.forEach(([x, y], i) => {
      const n = add("shape", { x, y, w: 220, h: 90, data: { shape: "rounded", html: html(t("tpl.concept.idea") + " " + (i + 1)) }, style: { color: ["blue", "green", "yellow", "purple"][i] } });
      link(c, n, { relation: i % 2 ? "develops" : "related", label: { text: t(i % 2 ? "rel.develops" : "rel.related") } });
    });
  } else if (id === "flowchart") {
    const s = add("shape", { x: -90, y: -360, w: 180, h: 70, data: { shape: "ellipse", html: html(t("tpl.flow.start")) }, style: { color: "green" } });
    const p = add("shape", { x: -110, y: -220, w: 220, h: 90, data: { shape: "rounded", html: html(t("tpl.flow.step")) }, style: { color: "blue" } });
    const d = add("shape", { x: -100, y: -60, w: 200, h: 140, data: { shape: "diamond", html: html(t("tpl.flow.decision")) }, style: { color: "yellow" } });
    const y = add("shape", { x: -400, y: 160, w: 220, h: 90, data: { shape: "rounded", html: html(t("tpl.flow.yes")) }, style: { color: "blue" } });
    const n = add("shape", { x: 180, y: 160, w: 220, h: 90, data: { shape: "rounded", html: html(t("tpl.flow.no")) }, style: { color: "blue" } });
    const e = add("shape", { x: -90, y: 330, w: 180, h: 70, data: { shape: "ellipse", html: html(t("tpl.flow.end")) }, style: { color: "red" } });
    const o = { route: "orthogonal", style: { color: "#6b7280" } };
    link(s, p, o); link(p, d, o);
    link(d, y, { ...o, from: { id: d.id, side: "left" }, label: { text: t("tpl.flow.yesLabel") } });
    link(d, n, { ...o, from: { id: d.id, side: "right" }, label: { text: t("tpl.flow.noLabel") } });
    link(y, e, o); link(n, e, o);
  } else if (id === "timeline") {
    add("text", { x: -560, y: -260, w: 600, h: 64, data: { html: html(t("tpl.timeline.title")), variant: "title" } });
    add("shape", { x: -560, y: -2, w: 1180, h: 4, data: { shape: "line" }, style: { color: "gray", stroke: "#9ca3af", strokeWidth: 3 } });
    for (let i = 0; i < 5; i++) {
      const x = -540 + i * 240;
      add("shape", { x: x + 92, y: -12, w: 24, h: 24, data: { shape: "circle" }, style: { color: "red" } });
      add("note", { x, y: i % 2 ? 40 : -190, w: 210, h: 140, data: { html: "<h3>" + escapeHtml(t("tpl.timeline.date") + " " + (i + 1)) + "</h3><p>" + escapeHtml(t("tpl.timeline.event")) + "</p>" } });
    }
  } else if (id === "literature-review") {
    add("text", { x: -620, y: -420, w: 700, h: 64, data: { html: html(t("tpl.review.title")), variant: "title" } });
    const cols = ["tpl.review.themes", "tpl.review.methods", "tpl.review.findings", "tpl.review.gaps"];
    cols.forEach((k, i) => {
      const g = add("group", { x: -620 + i * 320, y: -320, w: 300, h: 520, data: { title: t(k) }, style: { color: ["blue", "green", "yellow", "red"][i] } });
      for (let j = 0; j < 2; j++) add("note", { x: g.x + 20, y: g.y + 50 + j * 200, w: 260, h: 170, parent: g.id, data: { html: html(t("tpl.review.card")), sticky: true }, style: { color: ["blue", "green", "yellow", "red"][i] } });
    });
  } else if (id === "argument-map") {
    const claim = add("shape", { x: -150, y: -320, w: 300, h: 100, data: { shape: "rounded", html: "<p><strong>" + escapeHtml(t("tpl.arg.claim")) + "</strong></p>" }, style: { color: "red", fontSize: 17 } });
    const r1 = add("note", { x: -520, y: -90, w: 260, h: 150, data: { html: "<h3>" + escapeHtml(t("tpl.arg.reason")) + " 1</h3><p>" + escapeHtml(t("tpl.arg.reasonText")) + "</p>" }, style: { color: "green" } });
    const r2 = add("note", { x: -150, y: -90, w: 260, h: 150, data: { html: "<h3>" + escapeHtml(t("tpl.arg.reason")) + " 2</h3><p>" + escapeHtml(t("tpl.arg.reasonText")) + "</p>" }, style: { color: "green" } });
    const ob = add("note", { x: 230, y: -90, w: 260, h: 150, data: { html: "<h3>" + escapeHtml(t("tpl.arg.objection")) + "</h3><p>" + escapeHtml(t("tpl.arg.objectionText")) + "</p>" }, style: { color: "red" } });
    const rb = add("note", { x: 230, y: 150, w: 260, h: 150, data: { html: "<h3>" + escapeHtml(t("tpl.arg.rebuttal")) + "</h3><p>" + escapeHtml(t("tpl.arg.rebuttalText")) + "</p>" }, style: { color: "blue" } });
    const ev = add("note", { x: -520, y: 150, w: 260, h: 150, data: { html: "<h3>" + escapeHtml(t("tpl.arg.evidence")) + "</h3><p>" + escapeHtml(t("tpl.arg.evidenceText")) + "</p>" }, style: { color: "yellow" } });
    link(r1, claim, { relation: "supports", label: { text: t("rel.supports") } });
    link(r2, claim, { relation: "supports", label: { text: t("rel.supports") } });
    link(ob, claim, { relation: "contradicts", label: { text: t("rel.contradicts") } });
    link(rb, ob, { relation: "contradicts", label: { text: t("rel.contradicts") } });
    link(ev, r1, { relation: "supports", label: { text: t("rel.supports") } });
  } else if (id === "brainstorm") {
    const c = add("shape", { x: -120, y: -70, w: 240, h: 140, data: { shape: "cloud", html: html(t("tpl.brain.central")) }, style: { color: "purple", fontSize: 18 } });
    const colors = ["yellow", "blue", "green", "red", "orange", "purple", "yellow", "blue"];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      const n = add("note", { x: Math.round(Math.cos(a) * 430 - 100), y: Math.round(Math.sin(a) * 300 - 90), w: 200, h: 180, data: { html: html(t("tpl.brain.idea")), sticky: true }, style: { color: colors[i] } });
      link(c, n, { route: "straight", style: { color: "#9ca3af", endCap: "none", dash: "dashed" } });
    }
  }
  return { elements: els, edges };
}
