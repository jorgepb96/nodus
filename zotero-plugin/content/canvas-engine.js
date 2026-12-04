/* SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Nodus for Zotero — Research Canvas engine (research-canvas.html).
 *
 * The infinite canvas: viewport, culling, rendering, selection, dragging, resizing,
 * rotation, connections, drawing, text editing and the minimap. Elements are HTML boxes
 * and connections SVG paths inside one transformed "world" layer; only what is near the
 * viewport is in the DOM, so canvases with thousands of elements stay fluid.
 * Everything the canvas changes goes through the CanvasModel, which records undo steps.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";
  const SVGNS = "http://www.w3.org/2000/svg";
  const MIN_ZOOM = 0.05, MAX_ZOOM = 6;
  const HANDLE = 8;
  const CULL_MARGIN = 400;

  function create(opts) {
    const { root, model, core, render } = opts;
    const hooks = opts.hooks || {};
    const t = opts.t || ((k) => k);
    const doc = root.ownerDocument;
    const win = doc.defaultView;

    // ───────────────────────────── DOM
    const bg = mk("div", "rc-bg");
    const world = mk("div", "rc-world");
    const groupLayer = mk("div", "rc-layer rc-layer-groups");
    const edgeLayer = doc.createElementNS(SVGNS, "svg");
    edgeLayer.setAttribute("class", "rc-edges");
    edgeLayer.setAttribute("width", "1"); edgeLayer.setAttribute("height", "1");
    edgeLayer.setAttribute("overflow", "visible");
    const elLayer = mk("div", "rc-layer rc-layer-els");
    const labelLayer = mk("div", "rc-layer rc-layer-labels");
    world.append(groupLayer, edgeLayer, elLayer, labelLayer);
    const overlay = doc.createElementNS(SVGNS, "svg");
    overlay.setAttribute("class", "rc-overlay");
    root.append(bg, world, overlay);
    function mk(tag, cls) { const n = doc.createElement(tag); n.className = cls; return n; }
    function svg(tag, attrs) { const n = doc.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, String(v)); return n; }

    // ───────────────────────────── state
    const view = { x: 0, y: 0, zoom: 1 };
    let tool = "select";
    const toolOpts = { shape: "rounded", penColor: "#1f2430", penWidth: 3, hlColor: "#ffd400", hlWidth: 18 };
    const sel = new Set();
    const selEdges = new Set();
    const mounted = new Map(); // id → {node, sig}
    const edgeNodes = new Map(); // id → {g, label}
    const index = new core.SpatialIndex(600);
    const dirty = new Set();
    let dirtyAll = true, viewDirty = true, overlayDirty = true, edgesDirty = true;
    let raf = 0;
    let editing = null; // {id, node, field, index}
    let interaction = null;
    let hoverId = null;
    let guides = [];
    let highlights = new Set();
    let spaceDown = false;
    let presentation = false;
    let lastPointer = { x: 0, y: 0 };
    let minimap = null;
    let minimapTimer = 0;
    let readOnly = false;
    const geomCache = new Map();

    // ───────────────────────────── coordinates
    const rect = () => root.getBoundingClientRect();
    function toWorld(clientX, clientY) { const r = rect(); return { x: (clientX - r.left - view.x) / view.zoom, y: (clientY - r.top - view.y) / view.zoom }; }
    function toScreen(p) { return { x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y }; }
    function viewportWorld(margin = 0) {
      const r = rect();
      return { x: (-view.x - margin) / view.zoom, y: (-view.y - margin) / view.zoom, w: (r.width + margin * 2) / view.zoom, h: (r.height + margin * 2) / view.zoom };
    }
    function center() { const r = rect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2); }

    // ───────────────────────────── model changes
    model.on((change) => {
      if (change.kind === "reset") { reindexAll(); clearMounted(); dirtyAll = true; edgesDirty = true; geomCache.clear(); }
      else {
        for (const id of change.elements || []) { dirty.add(id); const el = model.get(id); if (el) index.set(id, core.bounds(el)); else index.delete(id); }
        if ((change.edges || []).length || (change.elements || []).length) edgesDirty = true;
        if (change.order) dirtyAll = true;
        for (const id of [...sel]) if (!model.get(id)) sel.delete(id);
        for (const id of [...selEdges]) if (!model.edge(id)) selEdges.delete(id);
      }
      overlayDirty = true;
      schedule();
      hooks.onChange && hooks.onChange(change);
    });
    function reindexAll() { index.clear(); for (const el of model.elements) index.set(el.id, core.bounds(el)); }
    function clearMounted() { for (const { node } of mounted.values()) node.remove(); mounted.clear(); for (const n of edgeNodes.values()) { n.g.remove(); n.label && n.label.remove(); } edgeNodes.clear(); }
    function markDirty(ids) { for (const id of ids) { dirty.add(id); const el = model.get(id); if (el) index.set(id, core.bounds(el)); } edgesDirty = true; overlayDirty = true; schedule(); }

    function schedule() { if (!raf) raf = win.requestAnimationFrame(frame); }

    // ───────────────────────────── rendering
    function frame() {
      raf = 0;
      if (viewDirty) {
        world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;
        const s = model.doc.settings || {};
        const g = (s.grid || 20) * view.zoom;
        bg.dataset.kind = s.background || "dots";
        bg.style.backgroundSize = g >= 6 ? `${g}px ${g}px` : "0 0";
        bg.style.backgroundPosition = `${view.x}px ${view.y}px`;
        bg.style.backgroundColor = s.backgroundColor || "";
        world.classList.toggle("rc-lod", view.zoom < 0.38);
        world.classList.toggle("rc-lod2", view.zoom < 0.16);
        hooks.onView && hooks.onView({ ...view });
      }
      if (viewDirty || dirtyAll || dirty.size) cull();
      if (dirtyAll) { for (const id of mounted.keys()) dirty.add(id); dirtyAll = false; }
      for (const id of dirty) { const m = mounted.get(id); if (m) update(model.get(id), m); }
      dirty.clear();
      if (edgesDirty || viewDirty) drawEdges();
      edgesDirty = false;
      if (overlayDirty || viewDirty) drawOverlay();
      overlayDirty = false;
      viewDirty = false;
      if (minimap) { clearTimeout(minimapTimer); minimapTimer = setTimeout(drawMinimap, 120); }
    }
    function visibleIds() {
      const ids = index.query(viewportWorld(CULL_MARGIN));
      for (const id of sel) ids.add(id);
      if (editing) ids.add(editing.id);
      return ids;
    }
    function cull() {
      const want = visibleIds();
      for (const [id, m] of mounted) if (!want.has(id) || !model.get(id)) { m.node.remove(); mounted.delete(id); }
      const order = new Map(model.elements.map((e, i) => [e.id, i]));
      for (const id of want) {
        if (mounted.has(id)) { const m = mounted.get(id); const z = zIndex(model.get(id), order.get(id)); if (m.z !== z) { m.node.style.zIndex = z; m.z = z; } continue; }
        const el = model.get(id);
        if (!el) continue;
        const node = mk("div", "rc-el");
        node.dataset.id = id;
        const m = { node, sig: "", z: -1 };
        mounted.set(id, m);
        update(el, m);
        m.z = zIndex(el, order.get(id));
        node.style.zIndex = m.z;
        (el.type === "group" ? groupLayer : elLayer).append(node);
      }
    }
    function zIndex(el, i) { return (el.type === "group" ? 0 : 100000) + (i || 0); }
    function sigOf(el) {
      return JSON.stringify([el.type, el.w, el.h, el.style, el.data, el.comments.length, el.locked, hooks.srcVersion ? hooks.srcVersion(el) : 0]);
    }
    function update(el, m) {
      if (!el) return;
      const node = m.node;
      node.style.left = el.x + "px";
      node.style.top = el.y + "px";
      node.style.width = el.w + "px";
      node.style.height = el.h + "px";
      node.style.transform = el.rot ? `rotate(${el.rot}deg)` : "";
      node.style.opacity = el.style.opacity != null && el.style.opacity < 1 ? el.style.opacity : "";
      node.className = "rc-el rc-type-" + el.type + (sel.has(el.id) ? " rc-sel" : "") + (el.locked ? " rc-locked" : "") + (highlights.has(el.id) ? " rc-hl" : "") + (editing && editing.id === el.id ? " rc-editing" : "");
      if (editing && editing.id === el.id) return; // never rebuild under the caret
      const sig = sigOf(el);
      if (sig === m.sig) return;
      m.sig = sig;
      if (hooks.beforeRender) hooks.beforeRender(el, node);
      let html = render.cardHtml(el, { t, src: hooks.src || (() => ""), lang: opts.lang });
      const n = el.comments.length;
      if (n) html += `<span class="rc-badge" data-act="comments" title="${core.escapeHtml(t("card.comments", { n }))}">${render.icon("comment", 11)}${n}</span>`;
      if (el.locked) html += `<span class="rc-lockmark">${render.icon("lock", 11)}</span>`;
      node.innerHTML = html;
      if (hooks.afterRender) hooks.afterRender(el, node);
    }

    function edgeGeom(ed) { return core.edgeGeometry(ed, (id) => model.get(id)); }
    function drawEdges() {
      const vw = viewportWorld(CULL_MARGIN);
      const seen = new Set();
      for (const ed of model.edges) {
        const g = edgeGeom(ed);
        if (!g) continue;
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        for (const p of g.points) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); }
        if (!core.intersects({ x: x1 - 20, y: y1 - 20, w: x2 - x1 + 40, h: y2 - y1 + 40 }, vw) && !selEdges.has(ed.id)) continue;
        seen.add(ed.id);
        let n = edgeNodes.get(ed.id);
        if (!n) { n = { g: svg("g", { class: "rc-edge", "data-id": ed.id }), label: null, sig: "" }; edgeNodes.set(ed.id, n); edgeLayer.append(n.g); }
        const selected = selEdges.has(ed.id);
        const sig = g.d + "|" + JSON.stringify(ed.style) + selected + highlights.has(ed.id);
        if (sig !== n.sig) {
          n.sig = sig;
          n.g.innerHTML = render.edgeSvg(ed, g, { selected });
          n.g.classList.toggle("rc-hl", highlights.has(ed.id));
        }
        const text = ed.label && ed.label.text;
        const cm = ed.comments.length;
        if (text || cm || selected) {
          if (!n.label) { n.label = mk("div", "rc-edge-label"); n.label.dataset.edge = ed.id; labelLayer.append(n.label); }
          const p = render.labelPosition(ed, g);
          n.label.style.left = p.x + "px";
          n.label.style.top = p.y + "px";
          n.label.style.color = ed.style.color;
          n.label.classList.toggle("rc-empty", !text);
          n.label.classList.toggle("rc-sel", selected);
          const html = core.escapeHtml(text || (selected ? "+" : "")) + (cm ? ` <span class="rc-lbadge">${render.icon("comment", 10)}${cm}</span>` : "");
          if (n.label._html !== html) { n.label.innerHTML = html; n.label._html = html; }
          n.label.title = text ? "" : t("edge.addLabel");
        } else if (n.label) { n.label.remove(); n.label = null; }
      }
      for (const [id, n] of edgeNodes) if (!seen.has(id)) { n.g.remove(); n.label && n.label.remove(); edgeNodes.delete(id); }
    }

    // ───────────────────────────── overlay (screen space)
    function drawOverlay() {
      const r = rect();
      overlay.setAttribute("width", r.width); overlay.setAttribute("height", r.height);
      overlay.setAttribute("viewBox", `0 0 ${r.width} ${r.height}`);
      let out = "";
      for (const id of highlights) {
        const el = model.get(id);
        if (!el) continue;
        out += boxPath(el, 6, "rc-ov-hl");
      }
      const els = [...sel].map((id) => model.get(id)).filter(Boolean);
      if (!presentation) {
        if (els.length <= 300) for (const el of els) out += boxPath(el, 1, "rc-ov-sel");
        if (els.length === 1 && !editing) {
          const el = els[0];
          if (!el.locked && !readOnly) out += handles(el);
          if (!readOnly && el.type !== "draw") out += anchors(el, true);
        } else if (els.length > 1) {
          const b = core.unionBounds(els.map(core.bounds));
          const a = toScreen(b), z = view.zoom;
          out += `<rect class="rc-ov-multi" x="${a.x - 4}" y="${a.y - 4}" width="${b.w * z + 8}" height="${b.h * z + 8}"/>`;
          if (!readOnly && els.every((e) => !e.locked)) for (const [hx, hy, dir] of handlePoints(a.x - 4, a.y - 4, b.w * z + 8, b.h * z + 8)) out += `<rect class="rc-ov-handle" data-handle="${dir}" data-multi="1" x="${hx - HANDLE / 2}" y="${hy - HANDLE / 2}" width="${HANDLE}" height="${HANDLE}" rx="2"/>`;
        }
        if (hoverId && !sel.has(hoverId) && !interaction && !readOnly && tool !== "pen" && tool !== "highlighter" && tool !== "eraser") {
          const el = model.get(hoverId);
          if (el && el.type !== "draw") out += anchors(el, false);
        }
        for (const id of selEdges) {
          const ed = model.edge(id);
          const g = ed && edgeGeom(ed);
          if (!g || readOnly) continue;
          for (const [which, p] of [["from", g.start], ["to", g.end]]) {
            const s = toScreen(p);
            out += `<circle class="rc-ov-end" data-edge-end="${which}" data-edge="${id}" cx="${s.x}" cy="${s.y}" r="6"/>`;
          }
        }
        for (const gl of guides) {
          const a = toScreen({ x: gl.x1, y: gl.y1 }), b = toScreen({ x: gl.x2, y: gl.y2 });
          out += `<line class="rc-ov-guide" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`;
        }
      }
      if (interaction && interaction.kind === "marquee") {
        const { x, y, w, h } = interaction.screenRect;
        out += `<rect class="rc-ov-marquee" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
      }
      if (interaction && interaction.kind === "connect" && interaction.preview) out += interaction.preview;
      if (interaction && (interaction.kind === "draw") && interaction.points.length) {
        const pts = interaction.points.map((p) => { const s = toScreen(p); return [s.x, s.y]; });
        const isHl = interaction.tool === "highlighter";
        out += `<path d="${core.strokePath(pts)}" fill="none" stroke="${core.escapeHtml(isHl ? toolOpts.hlColor : toolOpts.penColor)}" stroke-opacity="${isHl ? 0.45 : 1}" stroke-width="${(isHl ? toolOpts.hlWidth : toolOpts.penWidth) * view.zoom}" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      if (interaction && interaction.kind === "create" && interaction.screenRect) {
        const { x, y, w, h } = interaction.screenRect;
        out += `<rect class="rc-ov-create" x="${x}" y="${y}" width="${w}" height="${h}" rx="6"/>`;
      }
      overlay.innerHTML = out;
    }
    function corners(el) {
      const c = { x: el.x + el.w / 2, y: el.y + el.h / 2 };
      return [[el.x, el.y], [el.x + el.w, el.y], [el.x + el.w, el.y + el.h], [el.x, el.y + el.h]].map(([x, y]) => toScreen(core.rotatePoint({ x, y }, c, el.rot || 0)));
    }
    function boxPath(el, pad, cls) {
      const z = view.zoom;
      if (!el.rot) { const a = toScreen(el); return `<rect class="${cls}" x="${a.x - pad}" y="${a.y - pad}" width="${el.w * z + pad * 2}" height="${el.h * z + pad * 2}" rx="${pad > 2 ? 10 : 2}"/>`; }
      const p = corners(el);
      return `<polygon class="${cls}" points="${p.map((q) => q.x + "," + q.y).join(" ")}"/>`;
    }
    function handlePoints(x, y, w, h) {
      return [[x, y, "nw"], [x + w / 2, y, "n"], [x + w, y, "ne"], [x + w, y + h / 2, "e"], [x + w, y + h, "se"], [x + w / 2, y + h, "s"], [x, y + h, "sw"], [x, y + h / 2, "w"]];
    }
    function handles(el) {
      const c = { x: el.x + el.w / 2, y: el.y + el.h / 2 };
      const local = handlePoints(el.x, el.y, el.w, el.h).filter(([, , d]) => !(el.type === "shape" && el.data.shape === "line" && /n|s/.test(d) && d.length === 1));
      let out = "";
      for (const [x, y, dir] of local) {
        const s = toScreen(core.rotatePoint({ x, y }, c, el.rot || 0));
        out += `<rect class="rc-ov-handle" data-handle="${dir}" x="${s.x - HANDLE / 2}" y="${s.y - HANDLE / 2}" width="${HANDLE}" height="${HANDLE}" rx="2"/>`;
      }
      if (el.type !== "group") {
        const top = toScreen(core.rotatePoint({ x: c.x, y: el.y }, c, el.rot || 0));
        const knob = toScreen(core.rotatePoint({ x: c.x, y: el.y - 26 / view.zoom }, c, el.rot || 0));
        out += `<line class="rc-ov-stem" x1="${top.x}" y1="${top.y}" x2="${knob.x}" y2="${knob.y}"/><circle class="rc-ov-rotate" data-handle="rotate" cx="${knob.x}" cy="${knob.y}" r="5.5"><title>${core.escapeHtml(t("tip.rotate"))}</title></circle>`;
      }
      return out;
    }
    function anchors(el, onSelected) {
      let out = "";
      const off = onSelected ? 16 : 0;
      for (const side of ["top", "right", "bottom", "left"]) {
        const a = core.anchorPoint(el, side);
        const s = toScreen({ x: a.x + a.nx * (off / view.zoom), y: a.y + a.ny * (off / view.zoom) });
        out += `<circle class="rc-ov-anchor${onSelected ? " rc-on" : ""}" data-anchor="${side}" data-id="${el.id}" cx="${s.x}" cy="${s.y}" r="${onSelected ? 5.5 : 4.5}"><title>${core.escapeHtml(t("tip.connect"))}</title></circle>`;
      }
      return out;
    }

    // ───────────────────────────── minimap
    function drawMinimap() {
      if (!minimap) return;
      const cv = minimap;
      const dpr = win.devicePixelRatio || 1;
      const W = cv.clientWidth, H = cv.clientHeight;
      if (!W || !H) return;
      if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
      const ctx = cv.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const vw = viewportWorld(0);
      const content = core.unionBounds(model.elements.map(core.bounds));
      const box = core.unionBounds([content, vw].filter(Boolean));
      if (!box) return;
      const k = Math.min((W - 12) / box.w, (H - 12) / box.h);
      const ox = (W - box.w * k) / 2 - box.x * k, oy = (H - box.h * k) / 2 - box.y * k;
      minimap._map = { k, ox, oy };
      const dark = win.matchMedia && win.matchMedia("(prefers-color-scheme: dark)").matches;
      for (const el of model.elements) {
        const c = el.style.color;
        const accent = core.isHex(c) ? c : core.ACCENT_HEX[c] || "#9ca3af";
        ctx.globalAlpha = el.type === "group" ? 0.22 : 0.75;
        ctx.fillStyle = el.type === "draw" ? (el.style.stroke || "#888") : accent;
        ctx.fillRect(el.x * k + ox, el.y * k + oy, Math.max(1.5, el.w * k), Math.max(1.5, el.h * k));
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = dark ? "rgba(255,255,255,.85)" : "rgba(204,41,54,.9)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(vw.x * k + ox, vw.y * k + oy, vw.w * k, vw.h * k);
    }
    function attachMinimap(cv) {
      minimap = cv;
      const go = (e) => {
        const m = cv._map;
        if (!m) return;
        const r = cv.getBoundingClientRect();
        const wx = (e.clientX - r.left - m.ox) / m.k, wy = (e.clientY - r.top - m.oy) / m.k;
        centerAt({ x: wx, y: wy });
      };
      cv.addEventListener("pointerdown", (e) => {
        e.preventDefault(); e.stopPropagation();
        cv.setPointerCapture(e.pointerId);
        go(e);
        const move = (ev) => go(ev);
        const up = () => { cv.removeEventListener("pointermove", move); cv.removeEventListener("pointerup", up); };
        cv.addEventListener("pointermove", move);
        cv.addEventListener("pointerup", up);
      });
      drawMinimap();
    }

    // ───────────────────────────── view control
    function setView(v, { silent } = {}) {
      view.x = v.x; view.y = v.y; view.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom));
      viewDirty = true; overlayDirty = true; schedule();
      if (!silent && hooks.onViewChanged) hooks.onViewChanged({ ...view });
    }
    function zoomAt(factor, sx, sy) {
      const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom * factor));
      const r = rect();
      const px = sx == null ? r.width / 2 : sx, py = sy == null ? r.height / 2 : sy;
      const wx = (px - view.x) / view.zoom, wy = (py - view.y) / view.zoom;
      setView({ x: px - wx * z, y: py - wy * z, zoom: z });
    }
    function zoomTo(z) { zoomAt(z / view.zoom); }
    function centerAt(p, zoom) {
      const r = rect();
      const z = zoom || view.zoom;
      setView({ x: r.width / 2 - p.x * z, y: r.height / 2 - p.y * z, zoom: z });
    }
    function fit(ids, { padding = 80, maxZoom = 1.4, animate = true } = {}) {
      const els = ids && ids.length ? ids.map((id) => model.get(id)).filter(Boolean) : model.elements;
      const b = core.unionBounds(els.map(core.bounds));
      const r = rect();
      if (!b || !r.width) { setView({ x: r.width / 2, y: r.height / 2, zoom: 1 }); return; }
      const z = Math.min(maxZoom, Math.max(MIN_ZOOM, Math.min((r.width - padding * 2) / Math.max(1, b.w), (r.height - padding * 2) / Math.max(1, b.h))));
      const target = { x: r.width / 2 - (b.x + b.w / 2) * z, y: r.height / 2 - (b.y + b.h / 2) * z, zoom: z };
      if (!animate || win.matchMedia("(prefers-reduced-motion: reduce)").matches) { setView(target); return; }
      const from = { ...view }, t0 = win.performance.now(), dur = 260;
      const step = (now) => {
        const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
        setView({ x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, zoom: from.zoom + (target.zoom - from.zoom) * e }, { silent: k < 1 });
        if (k < 1) win.requestAnimationFrame(step);
      };
      win.requestAnimationFrame(step);
    }

    // ───────────────────────────── selection
    function select(ids, { add = false, edges = [] } = {}) {
      if (!add) { sel.clear(); selEdges.clear(); }
      for (const id of ids || []) if (model.get(id)) sel.add(id);
      for (const id of edges || []) if (model.edge(id)) selEdges.add(id);
      for (const id of mounted.keys()) dirty.add(id);
      edgesDirty = true; overlayDirty = true; schedule();
      hooks.onSelection && hooks.onSelection(selection());
    }
    function toggle(id) { if (sel.has(id)) sel.delete(id); else sel.add(id); dirty.add(id); overlayDirty = true; schedule(); hooks.onSelection && hooks.onSelection(selection()); }
    function selection() { return { elements: [...sel], edges: [...selEdges] }; }
    function selectAll() { select(model.elements.map((e) => e.id)); }

    // ───────────────────────────── element hit testing
    function elementAt(target) {
      const node = target && target.closest ? target.closest(".rc-el") : null;
      return node && root.contains(node) ? model.get(node.dataset.id) : null;
    }
    function topElementAtPoint(p, exclude) {
      for (let i = model.elements.length - 1; i >= 0; i--) {
        const el = model.elements[i];
        if (exclude && exclude.has(el.id)) continue;
        if (el.type === "group") continue;
        if (core.hitElement(el, p, 2)) return el;
      }
      for (let i = model.elements.length - 1; i >= 0; i--) {
        const el = model.elements[i];
        if (exclude && exclude.has(el.id)) continue;
        if (el.type === "group" && core.hitElement(el, p, 2)) return el;
      }
      return null;
    }

    // ───────────────────────────── pointer interactions
    root.addEventListener("pointerdown", onPointerDown);
    root.addEventListener("pointermove", onPointerMove);
    root.addEventListener("pointerup", onPointerUp);
    root.addEventListener("pointercancel", onPointerUp);
    root.addEventListener("dblclick", onDoubleClick);
    root.addEventListener("wheel", onWheel, { passive: false });
    root.addEventListener("contextmenu", onContextMenu);
    root.addEventListener("click", onClick);
    root.addEventListener("pointerleave", () => { if (hoverId && !interaction) { hoverId = null; overlayDirty = true; schedule(); } });

    function onWheel(e) {
      if (editing && editing.node.contains(e.target) && !(e.ctrlKey || e.metaKey)) return;
      if (e.target.closest && e.target.closest(".rc-scrollable")) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const r = rect();
      if (e.ctrlKey || e.metaKey) {
        const f = Math.exp(-e.deltaY * unit * 0.0022);
        zoomAt(f, e.clientX - r.left, e.clientY - r.top);
      } else {
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
        setView({ x: view.x - dx * unit, y: view.y - dy * unit, zoom: view.zoom });
      }
    }

    function onPointerDown(e) {
      if (e.button === 2) return;
      if (interaction) return;
      const target = e.target;
      if (editing && editing.node.contains(target)) return; // typing / selecting text
      if (editing) stopEdit();
      if (target.closest && target.closest(".rc-noncanvas, .rc-ytplayer")) return;
      root.focus({ preventScroll: true });
      const p = toWorld(e.clientX, e.clientY);
      lastPointer = p;
      const start = { cx: e.clientX, cy: e.clientY, p, view: { ...view } };
      // Pan: middle button, the hand tool, space held, or presentation.
      if (e.button === 1 || tool === "hand" || spaceDown || presentation) {
        beginInteraction(e, { kind: "pan", start });
        root.classList.add("rc-panning");
        return;
      }
      if (readOnly) return;
      const handle = target.getAttribute && target.getAttribute("data-handle");
      if (handle) {
        if (handle === "rotate") { const el = model.get([...sel][0]); if (el) beginRotate(e, el, start); }
        else beginResize(e, handle, !!target.getAttribute("data-multi"), start);
        return;
      }
      const anchor = target.getAttribute && target.getAttribute("data-anchor");
      if (anchor) { beginConnect(e, model.get(target.getAttribute("data-id")), anchor, start); return; }
      const endWhich = target.getAttribute && target.getAttribute("data-edge-end");
      if (endWhich) { beginReattach(e, target.getAttribute("data-edge"), endWhich, start); return; }
      if (tool === "pen" || tool === "highlighter") { beginInteraction(e, { kind: "draw", tool, points: [p], start }); return; }
      if (tool === "eraser") { beginInteraction(e, { kind: "erase", start, erased: new Set() }); model.begin("erase"); eraseAt(p); return; }
      const label = target.closest && target.closest(".rc-edge-label");
      const edgeId = label ? label.dataset.edge : target.getAttribute && target.getAttribute("data-edge");
      if (edgeId && tool !== "connect") {
        if (!selEdges.has(edgeId) || sel.size) select([], { edges: [edgeId], add: e.shiftKey });
        if (label) beginLabelDrag(e, edgeId, start);
        return;
      }
      let el = elementAt(target);
      if (tool === "connect") {
        if (el) beginConnect(e, el, "auto", start);
        else beginConnect(e, null, null, start);
        return;
      }
      if (["note", "sticky", "text", "shape", "todo", "group"].includes(tool)) { beginInteraction(e, { kind: "create", tool, start }); return; }
      if (target.closest && target.closest("[data-act]") && el) {
        // Card actions run on click; a drag from them still moves the card.
      }
      if (el) {
        if (e.shiftKey || e.metaKey || e.ctrlKey) { toggle(el.id); if (!sel.has(el.id)) return; }
        else if (!sel.has(el.id)) {
          // Inside a selected group, a click picks the child.
          select([el.id]);
        }
        if ([...sel].some((id) => model.get(id) && model.get(id).locked)) return;
        beginMove(e, start, e.altKey);
        return;
      }
      // Empty canvas: marquee selection.
      if (!e.shiftKey) select([]);
      beginInteraction(e, { kind: "marquee", start, base: new Set(sel), screenRect: { x: 0, y: 0, w: 0, h: 0 } });
    }
    function beginInteraction(e, data) {
      interaction = { ...data, pointerId: e.pointerId, moved: false };
      try { root.setPointerCapture(e.pointerId); } catch (x) {}
    }
    function onPointerMove(e) {
      if (!interaction) {
        // Hover: connection anchors on the element under the pointer.
        const el = tool === "select" || tool === "connect" ? elementAt(e.target) : null;
        const id = el && !el.locked ? el.id : (e.target.getAttribute && e.target.getAttribute("data-anchor") ? e.target.getAttribute("data-id") : null);
        if (id !== hoverId) { hoverId = id; overlayDirty = true; schedule(); }
        return;
      }
      if (e.pointerId !== interaction.pointerId) return;
      const it = interaction;
      const p = toWorld(e.clientX, e.clientY);
      lastPointer = p;
      const dxs = e.clientX - it.start.cx, dys = e.clientY - it.start.cy;
      if (!it.moved && Math.hypot(dxs, dys) < 3) return;
      it.moved = true;
      switch (it.kind) {
        case "pan": setView({ x: it.start.view.x + dxs, y: it.start.view.y + dys, zoom: view.zoom }); break;
        case "move": doMove(p, e); break;
        case "resize": doResize(p, e); break;
        case "rotate": doRotate(p, e); break;
        case "marquee": doMarquee(e); break;
        case "connect": doConnect(p, e); break;
        case "reattach": doReattach(p); break;
        case "label": doLabel(p); break;
        case "draw": it.points.push(p); overlayDirty = true; schedule(); break;
        case "erase": eraseAt(p); break;
        case "create": {
          const r = rect();
          const x = Math.min(e.clientX, it.start.cx) - r.left, y = Math.min(e.clientY, it.start.cy) - r.top;
          it.screenRect = { x, y, w: Math.abs(dxs), h: Math.abs(dys) };
          overlayDirty = true; schedule();
          break;
        }
      }
    }
    function onPointerUp(e) {
      const it = interaction;
      if (!it || (e.pointerId !== it.pointerId)) return;
      interaction = null;
      try { root.releasePointerCapture(e.pointerId); } catch (x) {}
      root.classList.remove("rc-panning");
      const p = toWorld(e.clientX, e.clientY);
      switch (it.kind) {
        case "pan": if (!it.moved && presentation && hooks.onPresentationClick) hooks.onPresentationClick(); if (it.moved) hooks.onViewChanged && hooks.onViewChanged({ ...view }); break;
        case "move": endMove(it); break;
        case "resize": case "rotate": guides = []; model.end(); break;
        case "marquee": break;
        case "connect": endConnect(it, p, e); break;
        case "reattach": endReattach(it, p, e); break;
        case "label": model.end(); break;
        case "draw": endDraw(it); break;
        case "erase": model.end(); break;
        case "create": endCreate(it, p); break;
      }
      guides = [];
      overlayDirty = true; edgesDirty = true;
      schedule();
    }

    // Move
    function beginMove(e, start, duplicate) {
      if (duplicate) {
        // Alt-drag leaves the originals in place and moves copies.
        const dup = core.duplicateSet(model.doc, [...sel], { dx: 0, dy: 0 });
        model.transact("duplicate", () => { for (const el of dup.elements) model.add(el); for (const ed of dup.edges) model.addEdge(ed); });
        select(dup.elements.filter((x) => !dup.elements.some((o) => o.id === x.parent)).map((x) => x.id));
      }
      const moving = new Map();
      for (const id of sel) {
        const el = model.get(id);
        if (!el || el.locked) continue;
        moving.set(id, { x: el.x, y: el.y });
        if (el.type === "group") for (const d of model.descendants(id)) if (!d.locked) moving.set(d.id, { x: d.x, y: d.y });
      }
      const box = core.unionBounds([...moving.keys()].map((id) => core.bounds(model.get(id))));
      const statics = [];
      if (model.doc.settings.guides !== false) {
        const vis = index.query(viewportWorld(200));
        for (const id of vis) if (!moving.has(id)) { const el = model.get(id); if (el && el.type !== "draw") statics.push(core.bounds(el)); }
      }
      model.begin("move");
      for (const id of moving.keys()) model.touchEl(id);
      beginInteraction(e, { kind: "move", start, moving, box, statics });
    }
    function doMove(p, e) {
      const it = interaction;
      let dx = p.x - it.start.p.x, dy = p.y - it.start.p.y;
      const s = model.doc.settings;
      guides = [];
      if (it.box && !e.altKey) {
        if (s.snap) {
          const g = s.grid || 20;
          dx = core.snap(it.box.x + dx, g) - it.box.x;
          dy = core.snap(it.box.y + dy, g) - it.box.y;
        }
        if (s.guides !== false && it.statics.length && it.statics.length < 1500) {
          const moved = { x: it.box.x + dx, y: it.box.y + dy, w: it.box.w, h: it.box.h };
          const gd = core.computeGuides(moved, it.statics, 7 / view.zoom);
          dx += gd.dx; dy += gd.dy; guides = gd.lines;
        }
      }
      for (const [id, o] of it.moving) { const el = model.get(id); if (el) { el.x = Math.round(o.x + dx); el.y = Math.round(o.y + dy); } }
      markDirty(it.moving.keys());
    }
    function endMove(it) {
      if (!it.moved) { model.end(); return; }
      // Drop into a group (frame) or out of one.
      const movingIds = new Set(it.moving.keys());
      const groups = model.elements.filter((g) => g.type === "group" && !movingIds.has(g.id));
      for (const id of sel) {
        const el = model.get(id);
        if (!el) continue;
        const b = core.bounds(el), c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
        let best = null;
        for (const g of groups) if (g.id !== el.id && core.hitElement(g, c) && (!best || g.w * g.h < best.w * best.h) && !(el.type === "group" && g.w * g.h <= el.w * el.h)) best = g;
        const parent = best ? best.id : "";
        if (el.parent !== parent) { model.touchEl(el.id); el.parent = parent; }
        // A child dropped into a group must stack above it.
        if (best) {
          const gi = model.elements.indexOf(best), ei = model.elements.indexOf(el);
          if (ei < gi) { model.touchOrder(); model.doc.elements.splice(ei, 1); model.doc.elements.splice(model.elements.indexOf(best) + 1, 0, el); dirtyAll = true; }
        }
      }
      model.end();
    }

    // Resize
    function beginResize(e, dir, multi, start) {
      const els = [...sel].map((id) => model.get(id)).filter((x) => x && !x.locked);
      if (!els.length) return;
      model.begin("resize");
      for (const el of els) model.touchEl(el.id);
      const orig = new Map(els.map((el) => [el.id, { x: el.x, y: el.y, w: el.w, h: el.h, rot: el.rot || 0, fontSize: el.style.fontSize }]));
      const box = core.unionBounds(els.map((el) => ({ x: el.x, y: el.y, w: el.w, h: el.h })));
      beginInteraction(e, { kind: "resize", dir, multi: multi || els.length > 1, orig, box, start, els: els.map((el) => el.id) });
    }
    function doResize(p, e) {
      const it = interaction;
      const sx = it.dir.includes("e") ? 1 : it.dir.includes("w") ? -1 : 0;
      const sy = it.dir.includes("s") ? 1 : it.dir.includes("n") ? -1 : 0;
      if (!it.multi) {
        const id = it.els[0], el = model.get(id), o = it.orig.get(id);
        const d = core.rotatePoint({ x: p.x - it.start.p.x, y: p.y - it.start.p.y }, { x: 0, y: 0 }, -o.rot);
        let w = o.w + d.x * sx, h = o.h + d.y * sy;
        const keep = e.shiftKey !== (el.type === "image" || el.type === "youtube" || (el.type === "shape" && el.data.shape === "circle"));
        const min = el.type === "shape" && el.data.shape === "line" ? 4 : 24;
        if (keep && sx && sy) { const k = Math.max(w / o.w, h / o.h); w = o.w * k; h = o.h * k; }
        else if (keep && sx && !sy) h = (o.h * w) / o.w;
        else if (keep && sy && !sx) w = (o.w * h) / o.h;
        w = Math.max(min, w); h = Math.max(el.type === "shape" && el.data.shape === "line" ? 4 : min, h);
        if (model.doc.settings.snap && !e.altKey && !o.rot) {
          const g = model.doc.settings.grid || 20;
          if (sx > 0) w = Math.max(min, core.snap(o.x + w, g) - o.x); else if (sx < 0) w = Math.max(min, o.x + o.w - core.snap(o.x + o.w - w, g));
          if (sy > 0) h = Math.max(min, core.snap(o.y + h, g) - o.y); else if (sy < 0) h = Math.max(min, o.y + o.h - core.snap(o.y + o.h - h, g));
        }
        const dw = w - o.w, dh = h - o.h;
        const shift = core.rotatePoint({ x: (sx * dw) / 2, y: (sy * dh) / 2 }, { x: 0, y: 0 }, o.rot);
        const cx = o.x + o.w / 2 + shift.x, cy = o.y + o.h / 2 + shift.y;
        el.w = Math.round(w); el.h = Math.round(h);
        el.x = Math.round(cx - w / 2); el.y = Math.round(cy - h / 2);
        if (el.type === "text" && e.shiftKey && o.fontSize) el.style.fontSize = Math.max(8, Math.round((o.fontSize * h) / o.h));
        markDirty([id]);
        return;
      }
      const b = it.box;
      let nw = b.w + (p.x - it.start.p.x) * sx, nh = b.h + (p.y - it.start.p.y) * sy;
      if (e.shiftKey || (sx && sy)) { const k = Math.max(nw / b.w, nh / b.h); nw = b.w * k; nh = b.h * k; }
      nw = Math.max(20, nw); nh = Math.max(20, nh);
      const kx = sx ? nw / b.w : 1, ky = sy ? nh / b.h : 1;
      const ax = sx < 0 ? b.x + b.w : b.x, ay = sy < 0 ? b.y + b.h : b.y;
      for (const id of it.els) {
        const o = it.orig.get(id), el = model.get(id);
        el.x = Math.round(ax + (o.x - ax) * kx); el.y = Math.round(ay + (o.y - ay) * ky);
        el.w = Math.max(8, Math.round(o.w * kx)); el.h = Math.max(8, Math.round(o.h * ky));
        if (sx < 0) el.x = Math.round(ax - (ax - o.x) * kx);
        if (sy < 0) el.y = Math.round(ay - (ay - o.y) * ky);
      }
      markDirty(it.els);
    }
    // Rotate
    function beginRotate(e, el, start) {
      if (el.locked) return;
      model.begin("rotate"); model.touchEl(el.id);
      beginInteraction(e, { kind: "rotate", id: el.id, start });
    }
    function doRotate(p, e) {
      const el = model.get(interaction.id);
      const c = { x: el.x + el.w / 2, y: el.y + el.h / 2 };
      let deg = (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI + 90;
      deg = ((deg % 360) + 360) % 360;
      const snapTo = e.shiftKey ? 15 : 0;
      if (snapTo) deg = Math.round(deg / snapTo) * snapTo;
      else for (const s of [0, 90, 180, 270, 360]) if (Math.abs(deg - s) < 3) deg = s % 360;
      el.rot = deg > 180 ? Math.round((deg - 360) * 10) / 10 : Math.round(deg * 10) / 10;
      markDirty([el.id]);
    }
    // Marquee
    function doMarquee(e) {
      const it = interaction;
      const r = rect();
      const x = Math.min(e.clientX, it.start.cx) - r.left, y = Math.min(e.clientY, it.start.cy) - r.top;
      const w = Math.abs(e.clientX - it.start.cx), h = Math.abs(e.clientY - it.start.cy);
      it.screenRect = { x, y, w, h };
      const a = toWorld(Math.min(e.clientX, it.start.cx), Math.min(e.clientY, it.start.cy));
      const wr = { x: a.x, y: a.y, w: w / view.zoom, h: h / view.zoom };
      const hits = index.query(wr);
      const ids = new Set(it.base);
      for (const id of hits) {
        const el = model.get(id);
        if (!el) continue;
        // Groups only when fully inside, so a marquee within a frame picks its contents.
        if (el.type === "group" ? core.contains(wr, core.bounds(el)) : true) ids.add(id);
      }
      sel.clear(); for (const id of ids) sel.add(id);
      selEdges.clear();
      for (const ed of model.edges) if (ed.from.id && ed.to.id && sel.has(ed.from.id) && sel.has(ed.to.id)) { /* edges follow their ends */ }
      for (const id of mounted.keys()) dirty.add(id);
      overlayDirty = true; schedule();
      hooks.onSelection && hooks.onSelection(selection());
    }
    // Connect
    function beginConnect(e, el, side, start) {
      const from = el ? { id: el.id, side: side || "auto" } : { x: start.p.x, y: start.p.y };
      beginInteraction(e, { kind: "connect", from, start, preview: "" });
    }
    function previewPath(from, toPoint, targetEl, toSide) {
      const tmp = core.createEdge({ from, to: targetEl ? { id: targetEl.id, side: toSide || "auto" } : toPoint, route: hooks.defaultRoute ? hooks.defaultRoute() : "curved" });
      const g = core.edgeGeometry(tmp, (id) => model.get(id));
      if (!g) return "";
      const pts = g.points.map((q) => { const s = toScreen(q); return s.x + "," + s.y; }).join(" ");
      let out = `<polyline class="rc-ov-connect" points="${pts}"/>`;
      if (targetEl) out += boxPath(targetEl, 4, "rc-ov-target");
      return out;
    }
    function doConnect(p) {
      const it = interaction;
      const exclude = new Set(it.from.id ? [it.from.id] : []);
      const target = topElementAtPoint(p, exclude);
      const side = target ? sideUnder(target, p) : null;
      it.preview = previewPath(it.from, p, target, side);
      overlayDirty = true; schedule();
    }
    function sideUnder(el, p) {
      for (const side of ["top", "right", "bottom", "left"]) { const a = core.anchorPoint(el, side); if (Math.hypot(a.x - p.x, a.y - p.y) < 14 / view.zoom) return side; }
      return "auto";
    }
    function endConnect(it, p) {
      if (!it.moved) { if (it.from.id && tool === "connect") select([it.from.id]); return; }
      const exclude = new Set(it.from.id ? [it.from.id] : []);
      const target = topElementAtPoint(p, exclude);
      const to = target ? { id: target.id, side: sideUnder(target, p) } : { x: p.x, y: p.y };
      if (!it.from.id && !target && Math.hypot(p.x - it.from.x, p.y - it.from.y) < 8) return;
      const props = hooks.newEdgeProps ? hooks.newEdgeProps() : {};
      const ed = model.addEdge(core.createEdge({ ...props, from: it.from, to }));
      select([], { edges: [ed.id] });
      if (hooks.onEdgeCreated) hooks.onEdgeCreated(ed, !target ? p : null);
    }
    function beginReattach(e, edgeId, which, start) {
      model.begin("reattach"); model.touchEdge(edgeId);
      beginInteraction(e, { kind: "reattach", edgeId, which, start });
    }
    function doReattach(p) {
      const it = interaction, ed = model.edge(it.edgeId);
      if (!ed) return;
      const other = it.which === "from" ? ed.to : ed.from;
      const target = topElementAtPoint(p, new Set(other.id ? [other.id] : []));
      ed[it.which] = target ? { id: target.id, side: sideUnder(target, p) } : { x: p.x, y: p.y };
      edgesDirty = true; overlayDirty = true; schedule();
    }
    function endReattach() { model.end(); }
    function beginLabelDrag(e, edgeId, start) {
      model.begin("label"); model.touchEdge(edgeId);
      beginInteraction(e, { kind: "label", edgeId, start });
    }
    function doLabel(p) {
      const ed = model.edge(interaction.edgeId);
      const g = ed && edgeGeom(ed);
      if (!g) return;
      const n = core.nearestAlong(g.points, p);
      const at = core.pointAlong(g.points, n.t);
      let dx = p.x - at.x, dy = p.y - at.y;
      const len = Math.hypot(dx, dy), max = 70;
      if (len > max) { dx *= max / len; dy *= max / len; }
      if (len < 10) { dx = 0; dy = 0; }
      ed.label.t = Math.round(n.t * 1000) / 1000; ed.label.dx = Math.round(dx); ed.label.dy = Math.round(dy);
      edgesDirty = true; schedule();
    }
    // Draw and erase
    function endDraw(it) {
      if (it.points.length < 2) return;
      const isHl = it.tool === "highlighter";
      const el = core.drawElement(it.points, { tool: it.tool, style: { stroke: isHl ? toolOpts.hlColor : toolOpts.penColor, strokeWidth: isHl ? toolOpts.hlWidth : toolOpts.penWidth, opacity: isHl ? 0.45 : 1 } });
      model.add(el);
    }
    function eraseAt(p) {
      const it = interaction;
      const hits = index.query({ x: p.x - 6, y: p.y - 6, w: 12, h: 12 });
      for (const id of hits) {
        const el = model.get(id);
        if (!el || el.type !== "draw" || el.locked || it.erased.has(id)) continue;
        const sx = el.w / (el.data.baseW || el.w), sy = el.h / (el.data.baseH || el.h);
        const pts = (el.data.points || []).map((q) => ({ x: el.x + q[0] * sx, y: el.y + q[1] * sy }));
        const tol = Math.max(6 / view.zoom, (el.style.strokeWidth || 3) / 2 + 2);
        if (core.nearestAlong(pts.length > 1 ? pts : [pts[0], pts[0]], p).dist <= tol) { it.erased.add(id); model.remove([id]); }
      }
    }
    // Create by tool
    function endCreate(it, p) {
      const kind = it.tool;
      let x, y, w, h;
      if (it.moved && it.screenRect && it.screenRect.w > 10 && it.screenRect.h > 10) {
        const a = toWorld(rect().left + it.screenRect.x, rect().top + it.screenRect.y);
        x = a.x; y = a.y; w = it.screenRect.w / view.zoom; h = it.screenRect.h / view.zoom;
      }
      const el = hooks.createForTool ? hooks.createForTool(kind, { x, y, w, h, at: p }) : null;
      if (!el) return;
      if (w == null) { el.x = Math.round(p.x - el.w / 2); el.y = Math.round(p.y - el.h / 2); }
      if (model.doc.settings.snap) { const g = model.doc.settings.grid || 20; el.x = core.snap(el.x, g); el.y = core.snap(el.y, g); }
      if (kind === "group") wrapIntoGroup(el);
      else {
        const parent = model.elements.filter((g) => g.type === "group" && core.hitElement(g, { x: el.x + el.w / 2, y: el.y + el.h / 2 })).sort((a, b) => a.w * a.h - b.w * b.h)[0];
        if (parent) el.parent = parent.id;
        model.add(el);
      }
      select([el.id]);
      hooks.onToolDone && hooks.onToolDone(kind);
      if (["note", "sticky", "text", "shape"].includes(kind)) setTimeout(() => startEdit(el.id, { selectAll: true }), 30);
      if (kind === "todo") setTimeout(() => addTodoItem(el.id), 30);
    }
    function wrapIntoGroup(groupEl) {
      // A group drawn around elements contains them.
      model.transact("group", () => {
        let idx = model.elements.length;
        const inside = model.elements.filter((e) => e.id !== groupEl.id && core.contains(groupEl, core.bounds(e)) && !e.parent);
        for (const e of inside) idx = Math.min(idx, model.elements.indexOf(e));
        model.add(groupEl, idx);
        for (const e of inside) model.update(e.id, { parent: groupEl.id });
      });
    }

    // ───────────────────────────── clicks, double clicks, context menu
    function onClick(e) {
      if (interaction) return;
      const actNode = e.target.closest && e.target.closest("[data-act]");
      const el = elementAt(e.target);
      if (!el) return;
      // Checklist items in rich text toggle with a click on their box.
      const li = e.target.closest && e.target.closest("ul.checklist > li");
      if (li && !(editing && editing.id === el.id) && !el.locked) {
        const r = li.getBoundingClientRect();
        if (e.clientX - r.left < 20 * view.zoom) { toggleChecklist(el, li); return; }
      }
      if (!actNode) return;
      const act = actNode.dataset.act;
      const i = Number(actNode.dataset.i);
      if (act === "toggle" && !el.locked && !readOnly) {
        model.update(el.id, (cur) => { const items = cur.data.items.slice(); items[i] = { ...items[i], done: !items[i].done }; return { data: { items } }; });
      } else if (act === "del-item" && !el.locked && !readOnly) {
        model.update(el.id, (cur) => ({ data: { items: cur.data.items.filter((_, k) => k !== i) } }));
      } else if (act === "add-item" && !el.locked && !readOnly) addTodoItem(el.id);
      else if (hooks.onAct) hooks.onAct(act, el, actNode);
    }
    function toggleChecklist(el, li) {
      const node = mounted.get(el.id) && mounted.get(el.id).node;
      const edit = node && node.querySelector(".rc-edit");
      if (!edit) return;
      li.setAttribute("data-checked", li.getAttribute("data-checked") === "true" ? "false" : "true");
      const field = "html";
      model.update(el.id, { data: { [field]: hooks.sanitize ? hooks.sanitize(edit.innerHTML) : edit.innerHTML } });
    }
    function onDoubleClick(e) {
      if (readOnly || presentation) return;
      const label = e.target.closest && e.target.closest(".rc-edge-label");
      const edgeId = label ? label.dataset.edge : e.target.getAttribute && e.target.getAttribute("data-edge");
      if (edgeId) { hooks.editEdgeLabel && hooks.editEdgeLabel(edgeId); return; }
      const el = elementAt(e.target);
      const p = toWorld(e.clientX, e.clientY);
      if (!el) {
        if (tool === "select" && hooks.createForTool) {
          const note = hooks.createForTool("note", { at: p });
          if (!note) return;
          note.x = Math.round(p.x - note.w / 2); note.y = Math.round(p.y - 20);
          const parent = model.elements.filter((g) => g.type === "group" && core.hitElement(g, p)).sort((a, b) => a.w * a.h - b.w * b.h)[0];
          if (parent) note.parent = parent.id;
          model.add(note);
          select([note.id]);
          setTimeout(() => startEdit(note.id), 30);
        }
        return;
      }
      if (el.locked) return;
      const todoText = e.target.closest && e.target.closest(".rc-todotext");
      if (todoText) { startEdit(el.id, { field: "item", index: Number(todoText.dataset.i) }); return; }
      const titleNode = e.target.closest && e.target.closest(".rc-edit-title");
      if (titleNode) { startEdit(el.id, { field: titleNode.dataset.field || "title" }); return; }
      if (["note", "text", "shape"].includes(el.type)) { startEdit(el.id); return; }
      if (el.type === "group" || el.type === "todo") { startEdit(el.id, { field: "title" }); return; }
      if (hooks.onOpenElement) hooks.onOpenElement(el);
    }
    function onContextMenu(e) {
      if (editing && editing.node.contains(e.target)) return;
      e.preventDefault();
      if (presentation) return;
      const p = toWorld(e.clientX, e.clientY);
      const label = e.target.closest && e.target.closest(".rc-edge-label");
      const edgeId = label ? label.dataset.edge : e.target.getAttribute && e.target.getAttribute("data-edge");
      let target = { kind: "canvas" };
      if (edgeId) { if (!selEdges.has(edgeId)) select([], { edges: [edgeId] }); target = { kind: "edge", id: edgeId }; }
      else {
        const el = elementAt(e.target);
        if (el) { if (!sel.has(el.id)) select([el.id]); target = { kind: "element", id: el.id }; }
      }
      hooks.onContextMenu && hooks.onContextMenu({ clientX: e.clientX, clientY: e.clientY, world: p, target });
    }

    // ───────────────────────────── text editing
    function startEdit(id, { field = "html", index = -1, selectAll = false } = {}) {
      const el = model.get(id);
      if (!el || el.locked || readOnly) return;
      if (editing) stopEdit();
      select([id]);
      cull();
      const m = mounted.get(id);
      if (!m) return;
      let target;
      if (field === "item") target = m.node.querySelector(`.rc-todotext[data-i="${index}"]`);
      else if (field === "title") target = m.node.querySelector(".rc-edit-title");
      else target = m.node.querySelector(".rc-edit");
      if (!target) return;
      editing = { id, node: m.node, target, field, index, before: target.innerHTML };
      m.node.classList.add("rc-editing");
      target.contentEditable = field === "html" ? "true" : "plaintext-only";
      if (target.contentEditable !== "plaintext-only" && field !== "html") target.contentEditable = "true";
      target.spellcheck = true;
      target.focus();
      const range = doc.createRange();
      range.selectNodeContents(target);
      if (!selectAll) range.collapse(false);
      const s = win.getSelection(); s.removeAllRanges(); s.addRange(range);
      target.addEventListener("keydown", onEditKey);
      target.addEventListener("blur", onEditBlur);
      overlayDirty = true; schedule();
      hooks.onEditStart && hooks.onEditStart(editing);
    }
    function onEditBlur(e) {
      const to = e.relatedTarget;
      if (to && to.closest && to.closest(".rc-formatbar")) return;
      setTimeout(() => { if (editing && doc.activeElement !== editing.target && !(doc.activeElement && doc.activeElement.closest && doc.activeElement.closest(".rc-formatbar"))) stopEdit(); }, 0);
    }
    function onEditKey(e) {
      if (!editing) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stopEdit(); root.focus(); return; }
      if (editing.field !== "html" && e.key === "Enter") {
        e.preventDefault();
        const { id, field, index } = editing;
        stopEdit();
        if (field === "item") addTodoItem(id, index + 1);
        return;
      }
      if (editing.field === "item" && e.key === "Backspace" && !editing.target.textContent) {
        e.preventDefault();
        const { id, index } = editing;
        stopEdit();
        model.update(id, (cur) => ({ data: { items: cur.data.items.filter((_, k) => k !== index) } }));
        if (index > 0) setTimeout(() => startEdit(id, { field: "item", index: index - 1 }), 20);
        return;
      }
      e.stopPropagation();
    }
    function stopEdit() {
      if (!editing) return;
      const ed = editing;
      editing = null;
      ed.target.removeEventListener("keydown", onEditKey);
      ed.target.removeEventListener("blur", onEditBlur);
      ed.target.contentEditable = "false";
      ed.node.classList.remove("rc-editing");
      const el = model.get(ed.id);
      if (el) {
        if (ed.field === "html") {
          const html = hooks.sanitize ? hooks.sanitize(ed.target.innerHTML) : ed.target.innerHTML;
          if (html !== (el.data.html || "")) model.update(ed.id, { data: { html } });
          else dirty.add(ed.id);
        } else if (ed.field === "item") {
          const text = ed.target.textContent.replace(/\s+/g, " ").trim();
          model.update(ed.id, (cur) => { const items = cur.data.items.slice(); if (items[ed.index]) items[ed.index] = { ...items[ed.index], text }; return { data: { items } }; });
        } else {
          const text = ed.target.textContent.replace(/\s+/g, " ").trim();
          if (text !== (el.data[ed.field] || "")) model.update(ed.id, { data: { [ed.field]: text } });
          else dirty.add(ed.id);
        }
        const m = mounted.get(ed.id);
        if (m) m.sig = "";
        dirty.add(ed.id);
      }
      overlayDirty = true; schedule();
      hooks.onEditEnd && hooks.onEditEnd();
    }
    function addTodoItem(id, at) {
      const el = model.get(id);
      if (!el || el.type !== "todo") return;
      const items = (el.data.items || []).slice();
      const pos = at == null ? items.length : at;
      items.splice(pos, 0, { id: core.newId("ti"), text: "", done: false });
      const needH = 70 + items.length * 26;
      model.update(id, { data: { items }, h: Math.max(el.h, needH) });
      cull();
      const m = mounted.get(id);
      if (m) { m.sig = ""; update(model.get(id), m); }
      setTimeout(() => startEdit(id, { field: "item", index: pos }), 0);
    }

    // ───────────────────────────── commands
    function insertElements(els, { at, select: doSelect = true, edges = [], label = "insert" } = {}) {
      if (!els.length) return [];
      const c = at || center();
      const box = core.unionBounds(els.map(core.bounds));
      const dx = box ? Math.round(c.x - (box.x + box.w / 2)) : 0, dy = box ? Math.round(c.y - (box.y + box.h / 2)) : 0;
      model.transact(label, () => {
        for (const el of els) { el.x += dx; el.y += dy; model.add(el); }
        for (const ed of edges) model.addEdge(ed);
      });
      if (doSelect) select(els.map((e) => e.id));
      return els;
    }
    function deleteSelection() {
      if (readOnly) return;
      const ids = [...sel].filter((id) => { const el = model.get(id); return el && !el.locked; });
      model.transact("delete", () => {
        if (selEdges.size) model.removeEdges([...selEdges]);
        if (ids.length) model.remove(ids);
      });
      select([]);
    }
    function duplicateSelection() {
      if (!sel.size) return;
      const dup = core.duplicateSet(model.doc, [...sel], { dx: 30, dy: 30 });
      model.transact("duplicate", () => { for (const el of dup.elements) model.add(el); for (const ed of dup.edges) model.addEdge(ed); });
      const top = dup.elements.filter((e) => !e.parent || !dup.elements.some((x) => x.id === e.parent));
      select(top.map((e) => e.id));
    }
    function groupSelection(title = "") {
      const els = [...sel].map((id) => model.get(id)).filter(Boolean);
      if (!els.length) return null;
      const b = core.unionBounds(els.map(core.bounds));
      const g = core.createElement("group", { x: b.x - 30, y: b.y - 56, w: b.w + 60, h: b.h + 86, data: { title }, parent: els.every((e) => e.parent && e.parent === els[0].parent) ? els[0].parent : "" });
      model.transact("group", () => {
        const idx = Math.min(...els.map((e) => model.elements.indexOf(e)));
        model.add(g, idx);
        for (const e of els) if (!els.some((o) => o.id === e.parent)) model.update(e.id, { parent: g.id });
      });
      select([g.id]);
      return g;
    }
    function ungroupSelection() {
      const groups = [...sel].map((id) => model.get(id)).filter((e) => e && e.type === "group");
      if (!groups.length) return;
      const children = [];
      model.transact("ungroup", () => {
        for (const g of groups) {
          for (const e of model.elements) if (e.parent === g.id) { children.push(e.id); model.update(e.id, { parent: g.parent || "" }); }
        }
        model.remove(groups.map((g) => g.id));
      });
      select(children);
    }
    function toggleLock() {
      const els = [...sel].map((id) => model.get(id)).filter(Boolean);
      if (!els.length) return;
      const lock = !els.every((e) => e.locked);
      model.transact("lock", () => { for (const e of els) model.update(e.id, { locked: lock }); });
      overlayDirty = true; schedule();
    }
    function align(mode) {
      const els = [...sel].map((id) => model.get(id)).filter((e) => e && !e.locked);
      const moves = mode === "h" || mode === "v" ? core.distributePositions(els, mode) : core.alignPositions(els, mode);
      model.transact("align", () => { for (const m of moves) moveWithChildren(m.id, m.x, m.y); });
    }
    function moveWithChildren(id, x, y) {
      const el = model.get(id);
      if (!el) return;
      const dx = x - el.x, dy = y - el.y;
      if (!dx && !dy) return;
      model.update(id, { x, y });
      if (el.type === "group") for (const d of model.descendants(id)) model.update(d.id, { x: d.x + dx, y: d.y + dy });
    }
    function nudge(dx, dy) {
      const ids = [...sel].filter((id) => { const e = model.get(id); return e && !e.locked; });
      if (!ids.length) return;
      model.transact("nudge", () => { for (const id of ids) { const e = model.get(id); moveWithChildren(id, e.x + dx, e.y + dy); } });
    }
    function restack(how) { if (sel.size) model.restack([...sel], how); }
    function setHighlights(ids) { highlights = new Set(ids || []); for (const id of mounted.keys()) dirty.add(id); edgesDirty = true; overlayDirty = true; schedule(); }
    function refresh(ids) { for (const id of ids || model.elements.map((e) => e.id)) { const m = mounted.get(id); if (m) m.sig = ""; dirty.add(id); } schedule(); }
    function setTool(name, options) {
      tool = name;
      if (options) Object.assign(toolOpts, options);
      root.dataset.tool = name;
      if (editing && name !== "select") stopEdit();
      hoverId = null; overlayDirty = true; schedule();
    }

    // Space-to-pan and Escape for tools.
    function keyDown(e) {
      if (e.key === " " && !editing && !(e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) && !(e.target && e.target.isContentEditable)) {
        if (!spaceDown) { spaceDown = true; root.classList.add("rc-space"); }
        e.preventDefault();
      }
    }
    function keyUp(e) { if (e.key === " ") { spaceDown = false; root.classList.remove("rc-space"); } }
    win.addEventListener("keydown", keyDown, true);
    win.addEventListener("keyup", keyUp, true);
    const ro = new win.ResizeObserver(() => { viewDirty = true; overlayDirty = true; schedule(); });
    ro.observe(root);

    function setPresentation(on) { presentation = !!on; root.classList.toggle("rc-presenting", presentation); if (on) select([]); overlayDirty = true; schedule(); }
    function setReadOnly(on) { readOnly = !!on; overlayDirty = true; schedule(); }

    reindexAll();
    viewDirty = true; schedule();

    return {
      get view() { return { ...view }; },
      get tool() { return tool; },
      get editing() { return editing; },
      get toolOptions() { return { ...toolOpts }; },
      setView, zoomAt, zoomTo, fit, centerAt, center, toWorld, toScreen, viewportWorld,
      select, selection, selectAll, toggle,
      setTool, startEdit, stopEdit, insertElements, deleteSelection, duplicateSelection,
      groupSelection, ungroupSelection, toggleLock, align, nudge, restack, moveWithChildren,
      setHighlights, refresh, markDirty, attachMinimap, drawMinimap, setPresentation, setReadOnly,
      nodeOf: (id) => (mounted.get(id) ? mounted.get(id).node : null),
      lastPointer: () => ({ ...lastPointer }),
      reset() { clearMounted(); reindexAll(); geomCache.clear(); sel.clear(); selEdges.clear(); highlights.clear(); dirtyAll = true; viewDirty = true; edgesDirty = true; schedule(); },
      destroy() {
        ro.disconnect();
        win.removeEventListener("keydown", keyDown, true);
        win.removeEventListener("keyup", keyUp, true);
        if (raf) win.cancelAnimationFrame(raf);
      },
    };
  }

  window.RCEngine = { create };
})();
