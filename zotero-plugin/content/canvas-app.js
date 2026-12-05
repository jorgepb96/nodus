/* SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Nodus for Zotero — Research Canvas window (research-canvas.html). The shell around the
 * engine: header, toolbar, panels, autosave, Zotero sync, the canvas gallery, templates,
 * history, clipboard and drops, media, export and import, and presentation mode.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";
  const RC = window.RC;
  if (!RC || RC.failed) {
    const box = document.getElementById("rc-fatal");
    if (box) { box.hidden = false; box.textContent = "Research Canvas could not start: " + String((RC && RC.failed && RC.failed.message) || "modules missing"); }
    return;
  }
  const { h, icon, iconBtn, core, render, sources, svc, Zotero, NS } = RC;
  const t = (k, v) => RC.t(k, v);
  const $ = (s) => document.querySelector(s);
  const isMac = Zotero.isMac;
  const mod = (e) => (isMac ? e.metaKey : e.ctrlKey);
  const SAVE_DELAY = 700;
  const CLIP_TYPE = "application/x-nodus-canvas";
  const SOURCE_TYPE = "application/x-nodus-canvas-source";

  const app = (RC.app = {
    model: null, engine: null, currentId: "", view: "gallery",
    layout: Object.assign({ left: 300, right: 330, leftOpen: true, rightOpen: true, minimap: true }, svc.layout()),
  });
  const state = {
    dirty: false, saving: null, saveTimer: 0, viewTimer: 0, status: "saved",
    srcCache: new Map(), srcVer: new Map(), srcLoading: new Set(), metaTried: new Set(),
    search: { query: "", hits: [], i: -1 }, edgeRoute: "curved",
    gallery: { folder: "", query: "", archived: false, sort: "modified" },
    present: null, closing: false, linkedSig: "", props: null,
  };

  // ───────────────────────────── shell
  const appRoot = $("#rc-app");
  const header = h("header", { class: "rc-header" });
  const main = h("main", { class: "rc-main" });
  const left = h("aside", { class: "rc-side rc-left", "aria-label": t("ex.title") });
  const right = h("aside", { class: "rc-side rc-right", "aria-label": t("in.title") });
  const stage = h("section", { class: "rc-stage", "aria-label": "Research Canvas" });
  const host = h("div", { class: "rc-root", tabindex: "0" });
  const toolbar = h("div", { class: "rc-toolbar rc-noncanvas", role: "toolbar" });
  const zoombar = h("div", { class: "rc-zoombar rc-noncanvas" });
  const minimapBox = h("div", { class: "rc-minimap rc-noncanvas" });
  const minimapCanvas = h("canvas", { class: "rc-minimap-canvas", "aria-label": t("z.minimap") });
  const statusbar = h("div", { class: "rc-statusbar rc-noncanvas" });
  const reopenLeft = iconBtn("panel-left", t("ex.open"), () => setPanel("left", true), { class: "rc-reopen rc-reopen--left rc-noncanvas" });
  const reopenRight = iconBtn("panel-right", t("in.open"), () => setPanel("right", true), { class: "rc-reopen rc-reopen--right rc-noncanvas" });
  const dropHint = h("div", { class: "rc-drophint", hidden: true }, icon("download", 22), h("span", { text: t("drop.hint") }));
  const presentBar = h("div", { class: "rc-presentbar rc-noncanvas", hidden: true });
  const empty = h("div", { class: "rc-empty rc-noncanvas", hidden: true });
  minimapBox.append(minimapCanvas);
  stage.append(host, toolbar, zoombar, minimapBox, statusbar, reopenLeft, reopenRight, dropHint, presentBar, empty);
  const leftResizer = h("div", { class: "rc-resizer", role: "separator", "aria-orientation": "vertical" });
  const rightResizer = h("div", { class: "rc-resizer", role: "separator", "aria-orientation": "vertical" });
  main.append(left, leftResizer, stage, rightResizer, right);
  const gallery = h("section", { class: "rc-gallery", hidden: true });
  appRoot.append(header, main, gallery);
  const cardStyle = h("style", { text: render.CARD_CSS });
  document.head.append(cardStyle);
  const fmtBar = RC.formatBar();

  // ───────────────────────────── panels
  function applyLayout() {
    const L = app.layout;
    left.style.width = L.left + "px";
    right.style.width = L.right + "px";
    left.hidden = !L.leftOpen; leftResizer.hidden = !L.leftOpen; reopenLeft.hidden = L.leftOpen;
    right.hidden = !L.rightOpen; rightResizer.hidden = !L.rightOpen; reopenRight.hidden = L.rightOpen;
    minimapBox.hidden = !L.minimap;
    paintZoom();
  }
  function setPanel(side, open) {
    app.layout[side + "Open"] = open == null ? !app.layout[side + "Open"] : !!open;
    svc.setLayout(app.layout);
    applyLayout();
  }
  app.setPanel = setPanel;
  function resizer(node, side) {
    node.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      node.setPointerCapture(e.pointerId);
      node.classList.add("rc-active");
      const startX = e.clientX, startW = app.layout[side];
      const move = (ev) => {
        const dx = ev.clientX - startX;
        app.layout[side] = Math.round(Math.min(560, Math.max(230, startW + (side === "left" ? dx : -dx))));
        applyLayout();
      };
      const up = () => { node.classList.remove("rc-active"); node.removeEventListener("pointermove", move); node.removeEventListener("pointerup", up); svc.setLayout(app.layout); };
      node.addEventListener("pointermove", move);
      node.addEventListener("pointerup", up);
    });
    node.addEventListener("dblclick", () => { app.layout[side] = side === "left" ? 300 : 330; applyLayout(); svc.setLayout(app.layout); });
  }
  resizer(leftResizer, "left");
  resizer(rightResizer, "right");

  // ───────────────────────────── header
  function paintHeader() {
    header.textContent = "";
    // The brand leads back to the canvas manager; the canvas is saved first.
    const inCanvas = app.view === "canvas" && app.model;
    const brand = h(inCanvas ? "button" : "div", { class: "rc-brand" + (inCanvas ? " rc-brand--link" : ""), type: inCanvas ? "button" : null, title: inCanvas ? t("h.backToGallery") : null, onclick: inCanvas ? () => showGallery() : null },
      h("span", { class: "rc-mark", html: RC.markSvg ? RC.markSvg(22) : "" }), h("span", { class: "rc-brand-name", text: "Research Canvas" }));
    header.append(brand);
    if (inCanvas) {
      header.append(h("button", { type: "button", class: "rc-btn rc-btn--ghost rc-btn--sm rc-hback", id: "rc-back-gallery", title: t("h.backToGallery"), onclick: () => showGallery() }, icon("arrow-left", 14), h("span", { text: t("h.gallery") })));
      const name = h("button", { type: "button", class: "rc-canvasname", title: t("h.switch"), onclick: () => switcherMenu(name) },
        icon("canvas", 15), h("span", { class: "rc-ellipsis", text: app.model.doc.name || t("untitledCanvas") }), icon("chevron", 14));
      name.addEventListener("dblclick", (e) => { e.preventDefault(); renameCurrent(); });
      const status = h("span", { class: "rc-savestate rc-save-" + state.status, id: "rc-savestate", text: t("save." + state.status) });
      header.append(h("span", { class: "rc-hsep" }), name, status);
      header.append(h("div", { class: "rc-hspace" }));
      header.append(searchBox());
      header.append(h("div", { class: "rc-hgroup" },
        iconBtn("undo", t("h.undo") + " (" + keyName("Z") + ")", () => undo(), { attrs: { id: "rc-undo", disabled: !app.model.canUndo() || null } }),
        iconBtn("redo", t("h.redo") + " (" + keyName("⇧Z") + ")", () => redo(), { attrs: { id: "rc-redo", disabled: !app.model.canRedo() || null } })));
      header.append(h("div", { class: "rc-hgroup" },
        iconBtn("history", t("h.history"), () => historyModal()),
        iconBtn("present", t("h.present") + " (F5)", () => startPresentation()),
        h("button", { type: "button", class: "rc-btn rc-btn--primary rc-btn--sm", onclick: () => exportModal() }, icon("download", 14), t("h.export")),
        iconBtn("more", t("h.more"), (e) => moreMenu(e.currentTarget))));
      header.append(h("div", { class: "rc-hgroup" },
        iconBtn("panel-left", t("h.toggleLeft"), () => setPanel("left"), { class: app.layout.leftOpen ? "rc-on" : "" }),
        iconBtn("panel-right", t("h.toggleRight"), () => setPanel("right"), { class: app.layout.rightOpen ? "rc-on" : "" })));
    } else {
      header.append(h("span", { class: "rc-hsep" }), h("span", { class: "rc-htitle", text: t("g.title") }), h("div", { class: "rc-hspace" }));
      if (app.model) header.append(h("button", { type: "button", class: "rc-btn rc-btn--ghost rc-btn--sm", onclick: () => showCanvas() }, icon("arrow-left", 14), t("g.back", { name: app.model.doc.name })));
    }
  }
  function keyName(k) { return (isMac ? "⌘" : "Ctrl+") + k; }
  function paintSaveState(s) {
    state.status = s;
    const el = $("#rc-savestate");
    if (el) { el.className = "rc-savestate rc-save-" + s; el.textContent = t("save." + s); }
  }
  function paintUndo() {
    const u = $("#rc-undo"), r = $("#rc-redo");
    if (u) u.disabled = !(app.model && app.model.canUndo());
    if (r) r.disabled = !(app.model && app.model.canRedo());
  }
  async function switcherMenu(anchor) {
    const { canvases } = await svc.list();
    const recent = canvases.filter((c) => !c.archived && c.id !== app.currentId).slice(0, 8);
    RC.menu([
      { heading: t("h.recent") },
      ...(recent.length ? recent.map((c) => ({ label: c.name, icon: "canvas", run: () => openCanvas(c.id) })) : [{ label: t("h.noOther"), disabled: true }]),
      "-",
      { label: t("h.newCanvas"), icon: "plus", run: () => newCanvasModal() },
      { label: t("h.gallery"), icon: "grid", run: () => showGallery() },
      { label: t("h.rename"), icon: "pencil", run: () => renameCurrent() },
    ], { anchor });
  }
  function moreMenu(anchor) {
    RC.menu([
      { label: t("h.rename"), icon: "pencil", run: () => renameCurrent() },
      { label: t("h.duplicate"), icon: "copy", run: () => RC.attempt(async () => { await flush(); const c = await svc.duplicate(app.currentId); openCanvas(c.id); }) },
      { label: t("h.history"), icon: "history", run: () => historyModal() },
      "-",
      { label: t("h.importInto"), icon: "upload", run: () => pickFiles() },
      { label: t("h.exportBackup"), icon: "save", run: () => exportFile("json") },
      "-",
      { label: t("h.minimap"), icon: "map", checked: app.layout.minimap, run: () => { app.layout.minimap = !app.layout.minimap; svc.setLayout(app.layout); applyLayout(); } },
      { label: t("h.shortcuts"), icon: "keyboard", run: () => showShortcuts() },
      "-",
      { label: t("h.archive"), icon: "archive", run: async () => { await RC.attempt(async () => { app.model.setMeta({ archived: true }); await flush(); }, t("g.archived1")); } },
      { label: t("h.delete"), icon: "trash", danger: true, run: () => deleteCanvas(app.currentId, app.model.doc.name) },
    ], { anchor, align: "right" });
  }
  async function renameCurrent() {
    const v = await RC.prompt(t("h.rename"), t("in.name"), app.model.doc.name);
    if (v && v.trim()) app.rename(v.trim());
  }
  app.rename = (name) => { const v = String(name || "").trim(); if (v && app.model && v !== app.model.doc.name) app.model.setMeta({ name: v }); };

  // ───────────────────────────── search on the canvas
  function searchBox() {
    const input = h("input", { type: "search", class: "rc-search-input", id: "rc-search", placeholder: t("s.placeholder") + " (" + keyName("F") + ")", "aria-label": t("s.placeholder") });
    input.value = state.search.query;
    const count = h("span", { class: "rc-search-count", id: "rc-search-count" });
    let timer = 0;
    input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => runSearch(input.value), 140); });
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); stepSearch(e.shiftKey ? -1 : 1); }
      else if (e.key === "Escape") { input.value = ""; runSearch(""); host.focus(); }
    });
    const wrap = h("div", { class: "rc-search" }, icon("search", 14), input, count,
      iconBtn("chevron", t("s.next"), () => stepSearch(1), { size: 13, class: "rc-search-step" }));
    setTimeout(paintSearchCount, 0);
    return wrap;
  }
  function runSearch(q) {
    state.search.query = q;
    state.search.hits = q.trim() ? core.searchDocument(app.model.doc, q) : [];
    state.search.i = -1;
    app.engine.setHighlights(state.search.hits.filter((x) => x.kind === "element").map((x) => x.id));
    paintSearchCount();
    if (state.search.hits.length) stepSearch(1);
  }
  function stepSearch(dir) {
    const s = state.search;
    if (!s.hits.length) return;
    s.i = (s.i + dir + s.hits.length) % s.hits.length;
    const hit = s.hits[s.i];
    if (hit.kind === "element") { app.engine.select([hit.id]); app.engine.fit([hit.id], { maxZoom: 1.2, padding: 160 }); }
    else {
      const ed = app.model.edge(hit.id);
      app.engine.select([], { edges: [hit.id] });
      const ids = [ed.from.id, ed.to.id].filter(Boolean);
      if (ids.length) app.engine.fit(ids, { maxZoom: 1.2, padding: 160 });
    }
    paintSearchCount();
  }
  function paintSearchCount() {
    const el = $("#rc-search-count");
    if (!el) return;
    const s = state.search;
    el.textContent = s.query.trim() ? (s.hits.length ? (s.i + 1) + "/" + s.hits.length : t("s.none")) : "";
  }

  // ───────────────────────────── toolbar
  const TOOLS = [
    { id: "select", icon: "select", key: "V" }, { id: "hand", icon: "hand", key: "H" }, "|",
    { id: "note", icon: "note", key: "N" }, { id: "sticky", icon: "sticky", key: "S" }, { id: "text", icon: "text", key: "T" },
    { id: "shape", icon: "shapes", key: "R", more: shapeMenu }, { id: "connect", icon: "connect", key: "C" },
    { id: "pen", icon: "pen", key: "P", more: drawMenu, group: ["pen", "highlighter", "eraser"] }, "|",
    { id: "media", icon: "media", key: "I", action: (b) => mediaMenu(b) }, { id: "link", icon: "link", key: "L", action: () => addLinkPrompt() },
    { id: "todo", icon: "todo", key: "K" }, { id: "group", icon: "group", key: "G" },
    { id: "comment", icon: "comment", key: "M", action: () => focusComment() },
    { id: "more-tools", icon: "plus", action: (b) => moreToolsMenu(b) },
  ];
  function paintToolbar() {
    toolbar.textContent = "";
    const cur = app.engine ? app.engine.tool : "select";
    for (const tl of TOOLS) {
      if (tl === "|") { toolbar.append(h("span", { class: "rc-sep" })); continue; }
      const active = tl.group ? tl.group.includes(cur) : cur === tl.id;
      const ic = tl.group && active ? (cur === "highlighter" ? "highlighter" : cur === "eraser" ? "eraser" : "pen") : tl.id === "shape" ? "shapes" : tl.icon;
      const label = t("tool." + (tl.group && active ? cur : tl.id)) + (tl.key ? " (" + tl.key + ")" : "");
      const btn = h("button", { type: "button", class: "rc-tool" + (active ? " rc-on" : ""), title: label, "aria-label": label, "aria-pressed": tl.action ? null : String(active),
        onclick: (e) => { if (tl.action) tl.action(e.currentTarget); else setTool(tl.group && !active ? (state.lastDraw || "pen") : tl.id); } },
      icon(ic, 18), h("span", { class: "rc-tool-label", text: t("tool." + (tl.group && active ? cur : tl.id) + ".short") }));
      if (tl.more) {
        const wrap = h("div", { class: "rc-toolwrap" }, btn, h("button", { type: "button", class: "rc-toolmore", title: t("tool.options"), "aria-label": t("tool.options"), onclick: (e) => tl.more(e.currentTarget.parentNode) }, icon("chevron", 11)));
        toolbar.append(wrap);
      } else toolbar.append(btn);
    }
    fitToolbar();
  }
  /** Labels while they fit; icons only when the stage is narrow; two rows as a last resort. */
  function fitToolbar() {
    toolbar.classList.remove("rc-toolbar--compact", "rc-toolbar--wrap");
    if (toolbar.scrollWidth <= toolbar.clientWidth + 1) return;
    toolbar.classList.add("rc-toolbar--compact");
    if (toolbar.scrollWidth > toolbar.clientWidth + 1) toolbar.classList.add("rc-toolbar--wrap");
  }
  new ResizeObserver(() => fitToolbar()).observe(stage);
  function setTool(name, opts) {
    if (!app.engine) return;
    if (["pen", "highlighter", "eraser"].includes(name)) state.lastDraw = name;
    app.engine.setTool(name, opts);
    paintToolbar();
    host.focus({ preventScroll: true });
  }
  function shapeMenu(anchor) {
    const grid = h("div", { class: "rc-shapepick" });
    for (const s of core.SHAPES) {
      grid.append(h("button", { type: "button", class: "rc-shapebtn" + (app.engine.toolOptions.shape === s ? " rc-on" : ""), title: t("shape." + s),
        html: `<svg width="34" height="24" viewBox="-2 -2 38 28"><path d="${core.shapePath(s, 34, 24)}" fill="${s === "line" ? "none" : "currentColor"}" fill-opacity=".14" stroke="currentColor" stroke-width="1.6"/></svg><span>${core.escapeHtml(t("shape." + s))}</span>`,
        onclick: () => { RC.closeMenu(); setTool("shape", { shape: s }); } }));
    }
    RC.menu([{ heading: t("tool.shapes") }, { custom: grid }], { anchor, className: "rc-menu--wide" });
  }
  function drawMenu(anchor) {
    const o = app.engine.toolOptions;
    const colors = (key, list, cur) => h("div", { class: "rc-swatches" }, list.map((c) => h("button", { type: "button", class: "rc-swatchbtn" + (c === cur ? " rc-on" : ""), style: { "--sw": c, "--ring": c }, title: c,
      onclick: () => { RC.closeMenu(); setTool(key === "penColor" ? "pen" : "highlighter", { [key]: c }); } })));
    const widths = (key, list, cur, tool) => h("div", { class: "rc-row" }, list.map((w) => h("button", { type: "button", class: "rc-chipbtn" + (w === cur ? " rc-on" : ""), onclick: () => { RC.closeMenu(); setTool(tool, { [key]: w }); } }, w + " px")));
    RC.menu([
      { label: t("tool.pen"), icon: "pen", checked: app.engine.tool === "pen", run: () => setTool("pen") },
      { custom: colors("penColor", core.LINE_COLORS, o.penColor) },
      { custom: widths("penWidth", [2, 3, 5, 8], o.penWidth, "pen") },
      "-",
      { label: t("tool.highlighter"), icon: "highlighter", checked: app.engine.tool === "highlighter", run: () => setTool("highlighter") },
      { custom: colors("hlColor", ["#ffd400", "#ff6666", "#5fb236", "#2ea8e5", "#a28ae5", "#f19837"], o.hlColor) },
      { custom: widths("hlWidth", [12, 18, 28], o.hlWidth, "highlighter") },
      "-",
      { label: t("tool.eraser"), icon: "eraser", checked: app.engine.tool === "eraser", run: () => setTool("eraser") },
    ], { anchor, className: "rc-menu--wide" });
  }
  function mediaMenu(anchor) {
    RC.menu([
      { label: t("media.image"), icon: "image", run: () => pickFiles("image") },
      { label: t("media.file"), icon: "file", run: () => pickFiles("any") },
      { label: t("media.link"), icon: "link", run: () => addLinkPrompt() },
      { label: t("media.youtube"), icon: "youtube", run: () => addLinkPrompt(true) },
      "-",
      { label: t("media.fromZotero"), icon: "library", run: () => { setPanel("left", true); app.explorer && app.explorer.render(); } },
    ], { anchor });
  }
  function moreToolsMenu(anchor) {
    const at = app.engine.center();
    RC.menu([
      { label: t("tool.title"), icon: "h1", run: () => addAt(core.createElement("text", { data: { variant: "title" } }), at, true) },
      { label: t("tool.heading"), icon: "h2", run: () => addAt(core.createElement("text", { data: { variant: "heading" } }), at, true) },
      { label: t("tool.checklist"), icon: "todo", run: () => addAt(core.createElement("todo", {}), at) },
      { label: t("tool.canvasLink"), icon: "canvas", run: () => addCanvasLink(at) },
      "-",
      { label: t("tool.templateInsert"), icon: "template", sub: core.TEMPLATES.filter((x) => x !== "blank").map((id) => ({ label: t("tpl." + id), run: () => insertTemplate(id) })) },
    ], { anchor });
  }
  function addAt(el, at, edit) {
    el.x = Math.round(at.x - el.w / 2); el.y = Math.round(at.y - el.h / 2);
    app.model.add(el);
    app.engine.select([el.id]);
    if (edit) setTimeout(() => app.engine.startEdit(el.id, { selectAll: true }), 30);
    return el;
  }
  function insertTemplate(id) {
    const built = core.buildTemplate(id, (k) => t(k));
    app.engine.insertElements(built.elements, { edges: built.edges, label: "template" });
    app.engine.fit(built.elements.map((e) => e.id));
  }
  async function addCanvasLink(at) {
    const { canvases } = await svc.list();
    const others = canvases.filter((c) => c.id !== app.currentId && !c.archived);
    if (!others.length) { RC.toast(t("cl.none")); return; }
    RC.menu([{ heading: t("cl.pick") }, ...others.map((c) => ({ label: c.name, icon: "canvas", run: () => addAt(core.createElement("canvas-link", { data: { canvasId: c.id, cache: { name: c.name } } }), at) }))], { x: window.innerWidth / 2 - 120, y: 120 });
  }
  function focusComment() {
    const sel = app.engine.selection();
    if (!sel.elements.length && !sel.edges.length) { RC.toast(t("cm.selectFirst")); return; }
    setPanel("right", true);
    app.inspector.repaint();
    setTimeout(() => { const ta = right.querySelector(".rc-comment-input"); if (ta) { ta.scrollIntoView({ block: "center" }); ta.focus(); } }, 30);
  }

  // ───────────────────────────── zoom bar, minimap, status
  function paintZoom() {
    zoombar.textContent = "";
    const z = app.engine ? Math.round(app.engine.view.zoom * 100) : 100;
    const pct = h("button", { type: "button", class: "rc-zoompct", title: t("z.menu"), onclick: () => RC.menu([
      { label: t("z.fit"), icon: "fit", shortcut: keyName("0"), run: () => app.engine.fit() },
      { label: t("z.selection"), icon: "select", disabled: !app.engine.selection().elements.length, run: () => app.engine.fit(app.engine.selection().elements) },
      "-",
      ...[25, 50, 100, 150, 200].map((v) => ({ label: v + "%", checked: v === z, run: () => app.engine.zoomTo(v / 100) })),
    ], { anchor: pct, align: "right" }) }, z + "%");
    zoombar.append(
      iconBtn("minus", t("z.out"), () => app.engine.zoomAt(1 / 1.2), { size: 15 }), pct, iconBtn("plus", t("z.in"), () => app.engine.zoomAt(1.2), { size: 15 }),
      h("span", { class: "rc-sep" }),
      iconBtn("fit", t("z.fit"), () => app.engine.fit(), { size: 15 }),
      iconBtn("map", t("z.minimap"), () => { app.layout.minimap = !app.layout.minimap; svc.setLayout(app.layout); applyLayout(); }, { size: 15, class: app.layout.minimap ? "rc-on" : "" }));
  }
  let statTimer = 0;
  function paintStatus() {
    clearTimeout(statTimer);
    statTimer = setTimeout(() => {
      if (!app.model) return;
      const s = core.stats(app.model.doc);
      statusbar.textContent = [t("st.nElements", { n: RC.fmtInt(s.elements) }), t("st.nConnections", { n: RC.fmtInt(s.connections) }), t("st.nSources", { n: RC.fmtInt(s.sources) })].join(" · ");
      empty.hidden = s.elements > 0 || app.view !== "canvas";
    }, 120);
  }
  function paintEmpty() {
    empty.textContent = "";
    empty.append(h("div", { class: "rc-empty-card" },
      h("span", { class: "rc-empty-ico" }, icon("canvas", 26)),
      h("h2", { text: t("empty.title") }),
      h("p", { class: "rc-muted", text: t("empty.text") }),
      h("div", { class: "rc-row rc-row--center" },
        h("button", { type: "button", class: "rc-btn rc-btn--primary", onclick: () => { const n = addAt(core.createElement("note", {}), app.engine.center(), true); return n; } }, icon("note", 14), t("empty.note")),
        h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => setPanel("left", true) }, icon("library", 14), t("empty.sources")),
        h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: (e) => RC.menu(core.TEMPLATES.filter((x) => x !== "blank").map((id) => ({ label: t("tpl." + id), icon: "template", run: () => insertTemplate(id) })), { anchor: e.currentTarget }) }, icon("template", 14), t("empty.template")))));
  }

  // ───────────────────────────── media sources for cards
  const assetURL = (asset) => { try { return svc.assetURL(app.currentId, asset); } catch (e) { return ""; } };
  function srcFor(el, which) {
    const d = el.data || {};
    if (which === "image") return d.asset ? assetURL(d.asset) : d.src || "";
    if (which === "thumb") {
      if (d.thumbAsset) return assetURL(d.thumbAsset);
      if (el.type === "youtube" && d.videoId) return core.youtubeThumb(d.videoId);
      return d.thumbnail || "";
    }
    if (which === "favicon") return d.faviconAsset ? assetURL(d.faviconAsset) : d.favicon || "";
    if (which === "annotation") {
      const key = core.refKey(d.ref);
      if (state.srcCache.has(key)) return state.srcCache.get(key);
      loadAnnotationImage(el.id, d.ref, key);
      return "";
    }
    return "";
  }
  function loadAnnotationImage(id, ref, key) {
    if (!key || state.srcLoading.has(key)) return;
    state.srcLoading.add(key);
    sources.annotationImage(ref).then((url) => {
      state.srcCache.set(key, url || "");
      if (url) { for (const el of app.model.elements) if (core.refKey(el.data.ref) === key) bumpSrc(el.id); }
    }).catch(() => {}).finally(() => state.srcLoading.delete(key));
  }
  function bumpSrc(id) { state.srcVer.set(id, (state.srcVer.get(id) || 0) + 1); app.engine.refresh([id]); }

  // ───────────────────────────── HTML safety
  // Notes, text blocks, shapes and Zotero notes carry HTML, and it can come from a backup,
  // a JSON Canvas file, a paste or a Zotero note. This window is privileged, so every
  // piece goes through RC.sanitize before it is drawn; clean strings are remembered so a
  // big canvas is not parsed again on every step.
  const cleanSeen = new Set();
  function clean(html) {
    if (!html || cleanSeen.has(html)) return html;
    const out = RC.sanitize(html);
    if (cleanSeen.size > 5000) cleanSeen.clear();
    cleanSeen.add(out);
    return out;
  }
  function cleanElement(el) {
    const d = el && el.data;
    if (!d) return;
    if (typeof d.html === "string") d.html = clean(d.html);
    if (d.cache && typeof d.cache.html === "string") d.cache.html = clean(d.cache.html);
  }

  // ───────────────────────────── Zotero sync
  /** Linked cards show what Zotero has now; a source that is gone keeps its card, marked. */
  function refreshLinked(ids, announce) {
    if (!app.model) return;
    let changed = 0, missing = 0;
    const list = ids ? ids.map((id) => app.model.get(id)).filter(Boolean) : app.model.elements;
    for (const el of list) {
      if (!el.data || !el.data.ref) continue;
      const r = sources.refresh(el);
      if (!r) continue;
      if (r.missing) { if (!el.data.missing) { el.data.missing = true; changed++; app.engine.refresh([el.id]); } missing++; continue; }
      const before = JSON.stringify(el.data.cache || {}), after = JSON.stringify(r.cache);
      if (before !== after || el.data.missing) {
        el.data.cache = r.cache; el.data.missing = false; cleanElement(el); changed++;
        if (el.type === "zotero-annotation") state.srcCache.delete(core.refKey(el.data.ref));
        bumpSrc(el.id);
      }
    }
    if (changed) { markDirty(); app.inspector && app.inspector.refresh(); }
    if (announce) RC.toast(missing ? t("sync.missing", { n: missing }) : t("sync.done"));
  }
  app.refreshLinked = refreshLinked;
  async function refreshCanvasLinks() {
    const links = app.model.elements.filter((e) => e.type === "canvas-link" && e.data.canvasId);
    if (!links.length) return;
    const { canvases } = await svc.list();
    for (const el of links) {
      const c = canvases.find((x) => x.id === el.data.canvasId);
      const name = c ? c.name : (el.data.cache && el.data.cache.name) || "";
      if (!!el.data.missing !== !c || (el.data.cache && el.data.cache.name) !== name) { el.data.missing = !c; el.data.cache = { name }; app.engine.refresh([el.id]); markDirty(); }
    }
  }
  let zoteroTimer = 0;
  const offZotero = sources.onZoteroChange(() => { clearTimeout(zoteroTimer); zoteroTimer = setTimeout(() => { refreshLinked(); presence(); }, 600); });

  // ───────────────────────────── explorer and inspector glue
  app.customProperties = () => state.props;
  app.linkedKeys = () => new Set(app.model ? app.model.elements.map((e) => core.refKey(e.data && e.data.ref)).filter(Boolean) : []);
  function presence() {
    const sig = [...app.linkedKeys()].sort().join("|");
    if (sig !== state.linkedSig) { state.linkedSig = sig; app.explorer && app.explorer.refreshPresence(); }
  }
  app.addRefs = (refs, at) => {
    if (!app.model) return [];
    const els = [];
    for (const ref of refs) {
      const el = sources.elementForRow(ref, propsForNew());
      if (el) els.push(el);
    }
    if (!els.length) { RC.toast(t("err.CANVAS_SOURCE_MISSING"), { bad: true }); return []; }
    const pos = core.gridLayout(els.map((e) => ({ w: e.w, h: e.h })), { columns: Math.max(1, Math.min(4, Math.ceil(Math.sqrt(els.length)))), gap: 28 });
    els.forEach((e, i) => { e.x = pos[i].x; e.y = pos[i].y; });
    app.engine.insertElements(els, { at: at || app.engine.center(), label: "add-sources" });
    RC.toast(t("ex.added", { n: els.length }));
    return els;
  };
  function propsForNew() { return {}; }
  app.revealRef = (key) => {
    const ids = app.model.elements.filter((e) => core.refKey(e.data && e.data.ref) === key).map((e) => e.id);
    if (!ids.length) return;
    app.engine.select(ids);
    app.engine.fit(ids, { maxZoom: 1.1, padding: 140 });
  };
  app.describe = (el) => {
    const d = el.data || {}, c = d.cache || {};
    const txt = d.title || c.title || (d.html && core.plainText(d.html)) || c.text || d.name || d.url || (el.type === "canvas-link" && c.name) || t("type." + el.type);
    return String(txt).replace(/\s+/g, " ").trim().slice(0, 60);
  };
  app.showShortcuts = () => showShortcuts();
  app.openCanvas = (id) => openCanvas(id);
  app.startConnectFrom = (id) => { app.engine.select([id]); setTool("connect"); RC.toast(t("tool.connectHint")); };
  app.applyRelation = (edgeId, r) => {
    app.model.updateEdge(edgeId, { relation: r.id, label: { text: r.label }, style: { color: r.color, dash: r.dash, startCap: r.startCap, endCap: r.endCap, ...(r.width ? { width: r.width } : {}) }, ...(r.route ? { route: r.route } : {}) });
  };
  app.saveRelationType = async (ed) => {
    const name = await RC.prompt(t("in.saveRelation"), t("rel.name"), ed.label.text || "");
    if (!name || !name.trim()) return;
    const r = { id: core.newId("rel"), label: name.trim(), color: ed.style.color, dash: ed.style.dash, startCap: ed.style.startCap, endCap: ed.style.endCap, width: ed.style.width, route: ed.route };
    svc.setRelations([...svc.relations(), r]);
    app.applyRelation(ed.id, r);
    RC.toast(t("rel.saved", { name: r.label }));
  };
  app.focusComment = focusComment;

  // ───────────────────────────── opening things
  async function openElement(el) {
    const d = el.data || {};
    try {
      if (d.ref && (core.ZOTERO_TYPES.includes(el.type) || el.type === "file")) { await sources.openSource(d.ref); return; }
      if (el.type === "file" || el.type === "image") {
        if (d.asset) { Zotero.launchFile(svc.assetPath(app.currentId, d.asset)); return; }
        if (d.src) { Zotero.launchURL(d.src); return; }
        throw new Error("CANVAS_NO_FILE");
      }
      if (el.type === "link" && d.url) { Zotero.launchURL(d.url); return; }
      if (el.type === "youtube" && d.videoId) { Zotero.launchURL(core.youtubeUrl(d.videoId, d.start)); return; }
      if (el.type === "canvas-link" && d.canvasId) { openCanvas(d.canvasId); return; }
    } catch (e) { Zotero.logError(e); RC.toast(RC.errText(e), { bad: true }); }
  }
  app.openElement = openElement;
  app.revealFile = (el) => RC.attempt(() => Zotero.File.reveal(svc.assetPath(app.currentId, el.data.asset)));
  app.naturalSize = (el) => {
    const img = new Image();
    img.onload = () => {
      let w = img.naturalWidth, hh = img.naturalHeight;
      const k = Math.min(1, 1400 / Math.max(w, hh));
      w = Math.round(w * k); hh = Math.round(hh * k);
      app.model.update(el.id, { w, h: hh + (el.data.caption ? 28 : 0) });
    };
    img.src = srcFor(el, "image");
  };

  // ───────────────────────────── web metadata (optional, online only)
  async function httpBytes(url, timeout = 15000) {
    const xhr = await Zotero.HTTP.request("GET", url, { responseType: "arraybuffer", timeout, successCodes: [200] });
    const mime = String(xhr.getResponseHeader("Content-Type") || "").split(";")[0].trim();
    return { bytes: new Uint8Array(xhr.response), mime };
  }
  async function storeRemote(url, name) {
    const { bytes, mime } = await httpBytes(url);
    if (!bytes.length || bytes.length > 25 * 1024 * 1024) return null;
    const [assetId, asset] = await svc.addAsset(app.currentId, { bytes, name: name || url.split("/").pop().split("?")[0] || "image", mime: /^image\//.test(mime) ? mime : "" });
    app.model.doc.assets[assetId] = asset;
    return assetId;
  }
  /** Title, description, picture and icon of a link or video. Nothing breaks without a network. */
  async function fetchMeta(id, force) {
    const el = app.model.get(id);
    if (!el) return;
    if (!force && state.metaTried.has(id)) return;
    state.metaTried.add(id);
    const d = el.data;
    try {
      if (el.type === "link") {
        if (!force && d.fetched) return;
        const xhr = await Zotero.HTTP.request("GET", d.url, { responseType: "text", timeout: 15000, successCodes: [200] });
        const meta = core.parsePageMeta(String(xhr.response || "").slice(0, 400000), xhr.responseURL || d.url);
        const patch = { fetched: Date.now(), description: d.description || meta.description };
        if (!d.title || d.title === d.url) patch.title = meta.title || d.url;
        if (meta.image) { try { patch.thumbAsset = await storeRemote(meta.image, "preview") || ""; patch.thumbnail = meta.image; } catch (e) {} }
        if (meta.favicon) { try { patch.faviconAsset = await storeRemote(meta.favicon, "favicon") || ""; } catch (e) {} }
        const cur = app.model.get(id);
        if (!cur) return;
        const grow = patch.thumbAsset && cur.h < 220 ? { h: 270, w: Math.max(cur.w, 320) } : {};
        app.model.update(id, { data: patch, ...grow });
      } else if (el.type === "youtube" && d.videoId) {
        const patch = {};
        if (!d.title || force) {
          try {
            const xhr = await Zotero.HTTP.request("GET", "https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent(core.youtubeUrl(d.videoId)), { responseType: "json", timeout: 12000, successCodes: [200] });
            const j = xhr.response || {};
            if (j.title) patch.title = String(j.title).slice(0, 300);
            if (j.author_name) patch.channel = String(j.author_name).slice(0, 120);
          } catch (e) {}
        }
        if (!d.thumbAsset || force) { try { patch.thumbAsset = await storeRemote(core.youtubeThumb(d.videoId), d.videoId + ".jpg") || ""; } catch (e) {} }
        if (Object.keys(patch).length && app.model.get(id)) app.model.update(id, { data: patch });
      } else if (el.type === "image" && d.src && !d.asset) {
        const asset = await storeRemote(d.src);
        if (asset && app.model.get(id)) app.model.update(id, { data: { asset } });
      }
    } catch (e) { Zotero.debug("Research Canvas: metadata unavailable for " + (d.url || d.src) + ": " + e); if (force) RC.toast(t("err.offline"), { bad: true }); }
  }
  app.fetchMeta = fetchMeta;
  function fetchPending() {
    for (const el of app.model.elements) {
      if ((el.type === "link" && !el.data.fetched) || (el.type === "youtube" && (!el.data.thumbAsset || !el.data.title)) || (el.type === "image" && el.data.src && !el.data.asset)) fetchMeta(el.id);
    }
  }

  // ───────────────────────────── YouTube inside the canvas
  let player = null;
  function closePlayer() { if (player) { try { player.box.remove(); } catch (e) {} player = null; } }
  function playVideo(el) {
    closePlayer();
    const node = app.engine.nodeOf(el.id);
    const d = el.data;
    if (!node || !d.videoId) { openElement(el); return; }
    let browser;
    try {
      browser = document.createXULElement("browser");
      browser.setAttribute("type", "content");
      browser.setAttribute("remote", "true");
      browser.setAttribute("maychangeremoteness", "true");
      browser.setAttribute("disableglobalhistory", "true");
      browser.setAttribute("class", "rc-ytbrowser");
    } catch (e) { openElement(el); return; }
    const box = h("div", { class: "rc-ytplayer" },
      h("div", { class: "rc-ytplayer-bar" },
        h("span", { class: "rc-ellipsis", text: d.title || "YouTube" }),
        iconBtn("external", t("in.openYouTube"), () => { closePlayer(); openElement(el); }, { size: 13 }),
        iconBtn("x", t("c.close"), () => closePlayer(), { size: 13 })),
      browser);
    const frame = node.querySelector(".rc-ytframe") || node;
    frame.append(box);
    player = { box, id: el.id };
    try {
      const uri = Services.io.newURI(core.youtubeEmbed(d.videoId, d.start));
      const ReferrerInfo = Components.Constructor("@mozilla.org/referrer-info;1", "nsIReferrerInfo", "init");
      browser.loadURI(uri, {
        triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}),
        referrerInfo: new ReferrerInfo(Ci.nsIReferrerInfo.STRICT_ORIGIN_WHEN_CROSS_ORIGIN, true, Services.io.newURI("https://www.youtube-nocookie.com/")),
      });
    } catch (e) { Zotero.logError(e); closePlayer(); openElement(el); }
  }
  app.playVideo = playVideo;

  // ───────────────────────────── loading and saving
  function markDirty() {
    state.dirty = true;
    paintSaveState("pending");
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => save(), SAVE_DELAY);
  }
  async function save() {
    clearTimeout(state.saveTimer);
    if (!app.model || !state.dirty) return state.saving;
    if (state.saving) { await state.saving.catch(() => {}); if (!state.dirty) return; }
    state.dirty = false;
    paintSaveState("saving");
    const snapshot = core.clone(app.model.doc);
    state.saving = svc.save(snapshot).then(() => { if (!state.dirty) paintSaveState("saved"); }).catch((e) => {
      Zotero.logError(e); state.dirty = true; paintSaveState("error");
      RC.toast(t("save.failed"), { bad: true, action: { label: t("save.retry"), run: () => save() } });
    }).finally(() => { state.saving = null; });
    return state.saving;
  }
  async function flush() { clearTimeout(state.saveTimer); if (state.dirty) await save(); if (state.saving) await state.saving.catch(() => {}); }
  app.flush = flush;

  async function openCanvas(id, { focus } = {}) {
    if (!id) { showGallery(); return; }
    if (app.model && app.currentId === id) { showCanvas(); if (focus) applyFocus(focus); return; }
    await flush();
    let loaded;
    try { loaded = await svc.load(id); }
    catch (e) { Zotero.logError(e); RC.toast(RC.errText(e), { bad: true }); showGallery(); return; }
    mountDoc(loaded.doc);
    Zotero.Prefs.set("nodus.canvasLast", id);
    showCanvas();
    if (loaded.recovered) RC.toast(t("rec.recovered"), { bad: true });
    if (focus) applyFocus(focus);
  }
  function mountDoc(doc) {
    closePlayer();
    state.srcVer.clear();
    state.metaTried.clear();
    state.search = { query: "", hits: [], i: -1 };
    if (app.engine) { app.engine.destroy(); host.textContent = ""; }
    app.currentId = doc.id;
    app.model = new core.CanvasModel(doc, { clean: cleanElement });
    app.engine = RCEngine.create({ root: host, model: app.model, core, render, t: (k, v) => RC.t(k, v), lang: RC.lang, hooks });
    app.engine.attachMinimap(minimapCanvas);
    const v = doc.view || {};
    requestAnimationFrame(() => {
      if (doc.elements.length && !(v.zoom > 0 && (v.x || v.y || v.zoom !== 1))) app.engine.fit(null, { animate: false });
      else app.engine.setView({ x: v.x || 0, y: v.y || 0, zoom: v.zoom || 1 }, { silent: true });
    });
    refreshLinked();
    refreshCanvasLinks();
    fetchPending();
    paintHeader(); paintToolbar(); paintZoom(); paintStatus(); paintEmpty();
    app.inspector.show({ elements: [], edges: [] });
    presence();
    document.title = doc.name + " · Research Canvas";
  }
  function applyFocus(focus) { if (focus && app.explorer) { setPanel("left", true); app.explorer.focus(focus); } }

  function showCanvas() {
    if (!app.model) { showGallery(); return; }
    app.view = "canvas";
    gallery.hidden = true; main.hidden = false;
    paintHeader();
    paintStatus();
    document.title = app.model.doc.name + " · Research Canvas";
  }

  // ───────────────────────────── engine hooks
  let inspTimer = 0;
  const hooks = {
    onChange(change) {
      if (change.kind !== "reset") markDirty();
      paintUndo();
      paintStatus();
      if (change.meta) { app.engine && app.engine.setView(app.engine.view, { silent: true }); paintHeader(); document.title = app.model.doc.name + " · Research Canvas"; }
      clearTimeout(inspTimer);
      inspTimer = setTimeout(() => app.inspector.refresh(), 60);
      if (state.search.query) state.search.hits = core.searchDocument(app.model.doc, state.search.query);
      presence();
      for (const id of change.elements || []) {
        const el = app.model.get(id);
        if (el && ((el.type === "link" && !el.data.fetched) || (el.type === "youtube" && !el.data.thumbAsset) || (el.type === "image" && el.data.src && !el.data.asset))) fetchMeta(id);
      }
    },
    onView() { const p = zoombar.querySelector(".rc-zoompct"); if (p) p.textContent = Math.round(app.engine.view.zoom * 100) + "%"; },
    onViewChanged(v) {
      if (!app.model || state.present) return;
      app.model.doc.view = { x: Math.round(v.x), y: Math.round(v.y), zoom: Math.round(v.zoom * 1000) / 1000 };
      clearTimeout(state.viewTimer);
      state.viewTimer = setTimeout(() => { state.dirty = true; save(); }, 1500);
    },
    onSelection(sel) {
      app.inspector.show(sel);
      if (player && !sel.elements.includes(player.id)) closePlayer();
    },
    srcVersion: (el) => state.srcVer.get(el.id) || 0,
    src: srcFor,
    sanitize: (html) => RC.sanitize(html),
    onAct(act, el) {
      if (act === "open") openElement(el);
      else if (act === "play") playVideo(el);
      else if (act === "open-canvas") openCanvas(el.data.canvasId);
      else if (act === "comments") { app.engine.select([el.id]); focusComment(); }
    },
    onOpenElement: (el) => { if (el.type === "youtube") playVideo(el); else openElement(el); },
    async editEdgeLabel(edgeId) {
      const ed = app.model.edge(edgeId);
      if (!ed) return;
      const v = await RC.prompt(t("edge.label"), t("in.relationship"), ed.label.text);
      if (v != null) app.model.updateEdge(edgeId, { label: { text: v.trim() } });
    },
    onContextMenu: (info) => contextMenu(info),
    createForTool(kind) {
      if (kind === "note") return core.createElement("note", {});
      if (kind === "sticky") return core.createElement("note", { data: { sticky: true } });
      if (kind === "text") return core.createElement("text", { data: { variant: "text" } });
      if (kind === "shape") return core.createElement("shape", { data: { shape: app.engine.toolOptions.shape } });
      if (kind === "todo") return core.createElement("todo", { data: { title: "" } });
      if (kind === "group") return core.createElement("group", {});
      return null;
    },
    onToolDone() { setTool("select"); },
    onEdgeCreated(ed) { app.engine.select([], { edges: [ed.id] }); },
    newEdgeProps: () => ({}),
    defaultRoute: () => state.edgeRoute,
    onEditStart(editing) { if (editing.field === "html") fmtBar.show(editing.target); },
    onEditEnd() { fmtBar.hide(); },
    onPresentationClick() { stepSlide(1); },
  };
  // The formatting bar follows the caret's card while it is being edited.
  document.addEventListener("selectionchange", () => { const ed = app.engine && app.engine.editing; if (ed && ed.field === "html") fmtBar.show(ed.target); });

  // ───────────────────────────── context menus
  function colorItems(apply) {
    return core.COLOR_NAMES.map((c) => ({ label: t("color." + c), swatch: core.COLOR_HEX[c] === "#ffffff" ? "#ffffff" : core.ACCENT_HEX[c], run: () => apply(c) }));
  }
  function contextMenu({ clientX, clientY, world, target }) {
    const E = app.engine, M = app.model;
    let items;
    if (target.kind === "element") {
      const el = M.get(target.id);
      const sel = E.selection().elements;
      const many = sel.length > 1;
      const zot = el.data && el.data.ref;
      items = [
        ...(!many && ["note", "text", "shape", "todo", "group"].includes(el.type) ? [{ label: t("act.edit"), icon: "pencil", disabled: el.locked, run: () => E.startEdit(el.id, { field: ["todo", "group"].includes(el.type) ? "title" : "html" }) }] : []),
        ...(!many && zot ? [
          { label: t(el.type === "zotero-annotation" ? "in.goToAnnotation" : "in.openSourceBtn"), icon: "external", disabled: el.data.missing, run: () => RC.attempt(() => sources.openSource(el.data.ref)) },
          { label: t("in.locate"), icon: "locate", disabled: el.data.missing, run: () => RC.attempt(() => sources.locate(el.data.ref)) },
          { label: t("in.refresh"), icon: "refresh", run: () => refreshLinked([el.id], true) },
        ] : []),
        ...(!many && !zot && ["image", "file", "link", "youtube", "canvas-link"].includes(el.type) ? [{ label: t("act.open"), icon: "external", run: () => openElement(el) }] : []),
        "-",
        { label: t("act.copy"), icon: "copy", shortcut: keyName("C"), run: () => copySelection(false) },
        { label: t("act.cut"), icon: "copy", shortcut: keyName("X"), run: () => copySelection(true) },
        { label: t("act.duplicate"), icon: "copy", shortcut: keyName("D"), run: () => E.duplicateSelection() },
        { label: t("act.toNotepad"), icon: "pencil", run: () => RC.attempt(() => selectionToNotepad()) },
        "-",
        { label: t("in.appearance"), icon: "star", sub: colorItems((c) => M.transact("color", () => { for (const id of sel) M.update(id, { style: { color: c } }); })) },
        { label: t("in.arrange"), icon: "layers", sub: [
          { label: t("act.toFront"), run: () => E.restack("front") }, { label: t("act.forward"), run: () => E.restack("forward") },
          { label: t("act.backward"), run: () => E.restack("backward") }, { label: t("act.toBack"), run: () => E.restack("back") },
          ...(many ? ["-", ...["left", "center", "right", "top", "middle", "bottom"].map((m) => ({ label: t("al." + m), run: () => E.align(m) })),
            { label: t("al.distH"), disabled: sel.length < 3, run: () => E.align("h") }, { label: t("al.distV"), disabled: sel.length < 3, run: () => E.align("v") }] : []),
        ] },
        { label: t("act.group"), icon: "group", shortcut: keyName("G"), run: () => E.groupSelection() },
        ...(el.type === "group" ? [{ label: t("act.ungroup"), icon: "ungroup", run: () => E.ungroupSelection() }] : []),
        { label: t(el.locked ? "act.unlock" : "act.lock"), icon: "lock", shortcut: keyName("L"), run: () => E.toggleLock() },
        "-",
        { label: t("in.addComment"), icon: "comment", run: () => focusComment() },
        ...(!many && el.type !== "draw" ? [{ label: t("in.addConnection"), icon: "connect", run: () => app.startConnectFrom(el.id) }] : []),
        "-",
        { label: t("act.delete"), icon: "trash", danger: true, shortcut: "⌫", disabled: el.locked, run: () => E.deleteSelection() },
      ];
    } else if (target.kind === "edge") {
      const ed = M.edge(target.id);
      const rels = [...core.RELATIONS.map((r) => ({ ...r, label: t("rel." + r.id) })), ...svc.relations()];
      items = [
        { label: t("edge.label"), icon: "pencil", run: () => hooks.editEdgeLabel(ed.id) },
        { label: t("in.relationship"), icon: "connect", sub: rels.map((r) => ({ label: r.label, swatch: r.color, checked: ed.relation === r.id, run: () => app.applyRelation(ed.id, r) })) },
        { label: t("in.line"), icon: "layers", sub: core.ROUTES.map((r) => ({ label: t("route." + r), checked: ed.route === r, run: () => { M.updateEdge(ed.id, { route: r }); state.edgeRoute = r; } })) },
        { label: t("in.swap"), icon: "refresh", run: () => M.updateEdge(ed.id, { from: ed.to, to: ed.from, style: { startCap: ed.style.endCap, endCap: ed.style.startCap } }) },
        { label: t("in.addComment"), icon: "comment", run: () => focusComment() },
        "-",
        { label: t("in.deleteConnection"), icon: "trash", danger: true, run: () => E.deleteSelection() },
      ];
    } else {
      const at = world;
      items = [
        { label: t("act.paste"), icon: "paste", shortcut: keyName("V"), run: () => pasteFromClipboard(at) },
        "-",
        { label: t("tool.note"), icon: "note", run: () => addAt(core.createElement("note", {}), at, true) },
        { label: t("tool.sticky"), icon: "sticky", run: () => addAt(core.createElement("note", { data: { sticky: true } }), at, true) },
        { label: t("tool.text"), icon: "text", run: () => addAt(core.createElement("text", {}), at, true) },
        { label: t("tool.shape"), icon: "shapes", sub: core.SHAPES.map((s) => ({ label: t("shape." + s), run: () => addAt(core.createElement("shape", { data: { shape: s } }), at, s !== "line") })) },
        { label: t("tool.todo"), icon: "todo", run: () => addAt(core.createElement("todo", {}), at) },
        { label: t("media.image"), icon: "image", run: () => pickFiles("image", at) },
        { label: t("media.file"), icon: "file", run: () => pickFiles("any", at) },
        { label: t("media.link"), icon: "link", run: () => addLinkPrompt(false, at) },
        "-",
        { label: t("act.selectAll"), icon: "select", shortcut: keyName("A"), run: () => E.selectAll() },
        { label: t("z.fit"), icon: "fit", run: () => E.fit() },
        { label: t("in.background"), icon: "grid", sub: core.BACKGROUNDS.map((b) => ({ label: t("bg." + b), checked: M.doc.settings.background === b, run: () => M.setMeta({ settings: { background: b } }) })) },
      ];
    }
    RC.menu(items, { x: clientX, y: clientY });
  }

  // ───────────────────────────── adding media and links
  async function pickFiles(kind = "any", at) {
    if (!app.model) return;
    const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
    const fp = new FilePicker();
    fp.init(window, t(kind === "image" ? "media.image" : "media.file"), fp.modeOpenMultiple);
    if (kind === "image") fp.appendFilters(fp.filterImages);
    else fp.appendFilters(fp.filterAll);
    if (await fp.show() !== fp.returnOK) return;
    const paths = fp.files && fp.files.length ? fp.files : [fp.file];
    await addFiles(paths.map((p) => ({ path: p, name: PathUtils.filename(p) })), at);
  }
  /** Files from disk or a drop: images become image cards, the rest file cards (stored with the canvas). */
  async function addFiles(list, at) {
    const els = [];
    for (const f of list) {
      try {
        const mime = svc.mimeFor(f.name, f.mime);
        const [assetId, asset] = await svc.addAsset(app.currentId, { path: f.path, bytes: f.bytes, name: f.name, mime });
        app.model.doc.assets[assetId] = asset;
        if (/^image\//.test(asset.mime)) {
          const size = await imageSize(assetURL(assetId));
          const w = Math.min(460, size.w || 360), hh = size.w ? Math.round((w * size.h) / size.w) : 260;
          els.push(core.createElement("image", { w, h: hh, data: { asset: assetId, name: f.name, alt: f.name } }));
        } else els.push(core.createElement("file", { data: { asset: assetId, name: f.name, mime: asset.mime, size: asset.size } }));
      } catch (e) { Zotero.logError(e); RC.toast(t("err.fileFailed", { name: f.name }), { bad: true }); }
    }
    if (!els.length) return;
    const pos = core.gridLayout(els.map((e) => ({ w: e.w, h: e.h })), { columns: Math.min(4, els.length), gap: 24 });
    els.forEach((e, i) => { e.x = pos[i].x; e.y = pos[i].y; });
    app.engine.insertElements(els, { at: at || app.engine.center(), label: "add-files" });
  }
  function imageSize(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => resolve({ w: 0, h: 0 });
      img.src = url;
    });
  }
  async function addLinkPrompt(youtube, at) {
    const url = await RC.prompt(t(youtube ? "media.youtube" : "media.link"), t("in.url"), "https://");
    if (!url) return;
    if (!addUrls([url.trim()], at)) RC.toast(t("err.badUrl"), { bad: true });
  }
  function urlElement(text) {
    const c = core.classifyUrl(text);
    if (!c) return null;
    if (c.kind === "youtube") return core.createElement("youtube", { data: { url: c.url, videoId: c.videoId, start: c.start || 0 } });
    if (c.kind === "image") return core.createElement("image", { data: { src: c.url, name: c.url.split("/").pop().split("?")[0] } });
    return core.createElement("link", { data: { url: c.url, title: c.url } });
  }
  function addUrls(urls, at) {
    const els = urls.map(urlElement).filter(Boolean);
    if (!els.length) return 0;
    const pos = core.gridLayout(els.map((e) => ({ w: e.w, h: e.h })), { columns: Math.min(3, els.length), gap: 24 });
    els.forEach((e, i) => { e.x = pos[i].x; e.y = pos[i].y; });
    app.engine.insertElements(els, { at: at || app.engine.center(), label: "add-links" });
    return els.length;
  }
  function addTextNote(text, html, at) {
    const body = html ? RC.sanitize(html) : core.textToHtml(text);
    if (!core.plainText(body).trim()) return;
    const len = core.plainText(body).length;
    const el = core.createElement("note", { w: len > 600 ? 380 : 300, h: Math.min(460, 110 + Math.ceil(len / 45) * 20), data: { html: body } });
    app.engine.insertElements([el], { at: at || app.engine.center(), label: "paste" });
  }

  // ───────────────────────────── clipboard
  function typing(e) {
    const tg = e && e.target;
    return !!(app.engine && app.engine.editing) || !!(tg && (/INPUT|TEXTAREA/.test(tg.tagName) || tg.isContentEditable)) || !!document.querySelector(".rc-modal-back");
  }
  // The selected cards in Notepad, in selection order. Zotero cards travel as
  // references (Notepad reads them from Zotero and cites them); the canvas's own
  // cards as their content. Shapes, drawings and frames have no text to carry.
  async function selectionToNotepad() {
    const escapeText = (value) => String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const payloads = [];
    for (const id of app.engine.selection().elements) {
      const el = app.model.get(id);
      if (!el) continue;
      const data = el.data || {};
      if (core.ZOTERO_TYPES.includes(el.type) && data.ref) {
        const item = Zotero.Items.getByLibraryAndKey(data.ref.libraryID, data.ref.key);
        if (item) payloads.push({ kind: "item", id: item.id, libraryID: item.libraryID, key: item.key });
      } else if ((el.type === "note" || el.type === "text") && data.html) {
        payloads.push({ kind: "html", html: data.html, origin: "canvas" });
      } else if (el.type === "todo") {
        const items = (data.items || []).map((entry) => "<li>" + (entry.done ? "☑ " : "☐ ") + escapeText(entry.text) + "</li>").join("");
        payloads.push({ kind: "html", html: (data.title ? "<p><strong>" + escapeText(data.title) + "</strong></p>" : "") + (items ? "<ul>" + items + "</ul>" : ""), origin: "canvas" });
      } else if (el.type === "link" && data.url) {
        payloads.push({ kind: "html", html: '<p><a href="' + escapeText(data.url) + '">' + escapeText(data.title || data.url) + "</a></p>", origin: "canvas" });
      } else if (el.type === "image" && data.asset) {
        payloads.push({ kind: "image", dataURL: await svc.assetDataURL(app.currentId, data.asset), name: data.name || data.asset, caption: data.alt || "" });
      }
    }
    if (!payloads.length) return;
    await NS.importModule("notepad-service.sys.mjs").NotepadService.add(payloads, { parent: window });
  }
  function clipPayload() {
    const sel = app.engine.selection();
    if (!sel.elements.length) return null;
    const ids = new Set(sel.elements);
    for (const id of sel.elements) for (const d of app.model.descendants(id)) ids.add(d.id);
    const elements = app.model.elements.filter((e) => ids.has(e.id));
    const edges = app.model.edges.filter((ed) => ed.from.id && ed.to.id && ids.has(ed.from.id) && ids.has(ed.to.id));
    return { format: CLIP_TYPE, canvasId: app.currentId, elements: core.clone(elements), edges: core.clone(edges), assets: core.clone(pick(app.model.doc.assets, elements)) };
  }
  function pick(assets, els) {
    const out = {};
    for (const el of els) for (const k of ["asset", "thumbAsset", "faviconAsset"]) if (el.data && el.data[k] && assets[el.data[k]]) out[el.data[k]] = assets[el.data[k]];
    return out;
  }
  function copySelection(cut) {
    const p = clipPayload();
    if (!p) return;
    const text = p.elements.map((e) => core.elementText(e)).filter(Boolean).join("\n\n");
    try {
      const trans = Cc["@mozilla.org/widget/transferable;1"].createInstance(Ci.nsITransferable);
      trans.init(null);
      const put = (flavor, value) => { const s = Cc["@mozilla.org/supports-string;1"].createInstance(Ci.nsISupportsString); s.data = value; trans.addDataFlavor(flavor); trans.setTransferData(flavor, s); };
      put(CLIP_TYPE, JSON.stringify(p));
      put("text/plain", text || " ");
      Services.clipboard.setData(trans, null, Ci.nsIClipboard.kGlobalClipboard);
    } catch (e) { Zotero.logError(e); }
    if (cut) app.engine.deleteSelection();
  }
  function readClipboard() {
    const out = {};
    for (const flavor of [CLIP_TYPE, "text/html", "text/plain", "text/x-moz-url"]) {
      try {
        const trans = Cc["@mozilla.org/widget/transferable;1"].createInstance(Ci.nsITransferable);
        trans.init(null); trans.addDataFlavor(flavor);
        Services.clipboard.getData(trans, Ci.nsIClipboard.kGlobalClipboard, window.browsingContext && window.browsingContext.currentWindowContext);
        const data = {}; trans.getTransferData(flavor, data);
        out[flavor] = data.value.QueryInterface(Ci.nsISupportsString).data;
      } catch (e) {}
    }
    return out;
  }
  async function pasteFromClipboard(at) {
    const c = readClipboard();
    await pasteData({ custom: c[CLIP_TYPE], html: c["text/html"], text: c["text/plain"] }, at);
  }
  async function pasteData({ custom, html, text, files }, at) {
    if (!app.model) return;
    const where = at || app.engine.lastPointer() || app.engine.center();
    if (custom) {
      try {
        const p = JSON.parse(custom);
        if (p && p.format === CLIP_TYPE) { await pasteCanvasPayload(p, where); return; }
      } catch (e) { Zotero.logError(e); }
    }
    if (files && files.length) { await addFiles(files, where); return; }
    const trimmed = String(text || "").trim();
    const urls = trimmed.split(/\s+/).filter(Boolean);
    if (urls.length && urls.length <= 20 && urls.every((u) => core.classifyUrl(u))) { addUrls(urls, where); return; }
    if (html && core.plainText(html).trim()) { addTextNote("", html, where); return; }
    if (trimmed) addTextNote(trimmed, "", where);
  }
  async function pasteCanvasPayload(p, at) {
    const tmp = core.normalizeDocument({ elements: p.elements || [], edges: p.edges || [], assets: p.assets || {} });
    const dup = core.duplicateSet(tmp, tmp.elements.filter((e) => !e.parent || !tmp.elements.some((x) => x.id === e.parent)).map((e) => e.id), { dx: 0, dy: 0 });
    // Files of another canvas come along as copies.
    if (p.canvasId && p.canvasId !== app.currentId) {
      const map = {};
      for (const [assetId, asset] of Object.entries(p.assets || {})) {
        try {
          const [nid, na] = await svc.addAsset(app.currentId, { path: svc.assetPath(p.canvasId, assetId), name: asset.name, mime: asset.mime });
          map[assetId] = nid; app.model.doc.assets[nid] = na;
        } catch (e) { Zotero.logError(e); }
      }
      for (const el of dup.elements) for (const k of ["asset", "thumbAsset", "faviconAsset"]) if (el.data[k]) el.data[k] = map[el.data[k]] || "";
    } else Object.assign(app.model.doc.assets, p.assets || {});
    app.engine.insertElements(dup.elements, { at, edges: dup.edges, label: "paste" });
  }
  document.addEventListener("copy", (e) => { if (app.view !== "canvas" || typing(e)) return; const p = clipPayload(); if (!p) return; e.preventDefault(); copySelection(false); });
  document.addEventListener("cut", (e) => { if (app.view !== "canvas" || typing(e)) return; const p = clipPayload(); if (!p) return; e.preventDefault(); copySelection(true); });
  document.addEventListener("paste", async (e) => {
    if (app.view !== "canvas" || typing(e)) return;
    e.preventDefault();
    const cd = e.clipboardData;
    const files = [];
    for (const f of cd.files || []) files.push({ bytes: new Uint8Array(await f.arrayBuffer()), name: f.name || "pasted.png", mime: f.type });
    await pasteData({ custom: cd.getData(CLIP_TYPE), html: cd.getData("text/html"), text: cd.getData("text/plain"), files });
  });

  // ───────────────────────────── drag and drop onto the canvas
  const ACCEPT = [SOURCE_TYPE, "zotero/item", "zotero/annotation", "Files", "application/x-moz-file", "text/uri-list", "text/x-moz-url", "text/plain", "text/html"];
  stage.addEventListener("dragover", (e) => {
    if (app.view !== "canvas" || state.present) return;
    const types = [...(e.dataTransfer.types || [])];
    if (!types.some((x) => ACCEPT.includes(x))) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    dropHint.hidden = false;
  });
  stage.addEventListener("dragleave", (e) => { if (!stage.contains(e.relatedTarget)) dropHint.hidden = true; });
  stage.addEventListener("drop", async (e) => {
    dropHint.hidden = true;
    if (app.view !== "canvas") return;
    const dt = e.dataTransfer;
    e.preventDefault();
    const at = app.engine.toWorld(e.clientX, e.clientY);
    try {
      const src = dt.getData(SOURCE_TYPE);
      if (src) { app.addRefs(JSON.parse(src), at); return; }
      const ann = dt.getData("zotero/annotation");
      if (ann) {
        const refs = [];
        for (const a of [].concat(JSON.parse(ann))) {
          const att = a.attachmentItemID ? Zotero.Items.get(a.attachmentItemID) : null;
          const libraryID = att ? att.libraryID : a.libraryID;
          if (a.id && libraryID != null) refs.push({ libraryID, key: a.id });
        }
        if (refs.length) { app.addRefs(refs, at); return; }
      }
      const zi = dt.getData("zotero/item");
      if (zi) {
        const refs = zi.split(",").map((id) => Zotero.Items.get(Number(id))).filter(Boolean).map((i) => ({ libraryID: i.libraryID, key: i.key }));
        if (refs.length) { app.addRefs(refs, at); return; }
      }
      if (dt.files && dt.files.length) {
        const list = [];
        for (let i = 0; i < dt.files.length; i++) {
          const f = dt.files[i];
          let path = "";
          try { const nsFile = dt.mozGetDataAt("application/x-moz-file", i); if (nsFile) path = nsFile.QueryInterface(Ci.nsIFile).path; } catch (x) {}
          list.push(path ? { path, name: f.name, mime: f.type } : { bytes: new Uint8Array(await f.arrayBuffer()), name: f.name, mime: f.type });
        }
        await addFiles(list, at);
        return;
      }
      const uri = dt.getData("text/x-moz-url") || dt.getData("text/uri-list");
      if (uri) {
        const urls = uri.split(/\r?\n/).filter((l, i) => l && !l.startsWith("#") && (dt.getData("text/x-moz-url") ? i % 2 === 0 : true));
        if (addUrls(urls, at)) return;
      }
      await pasteData({ html: dt.getData("text/html"), text: dt.getData("text/plain") }, at);
    } catch (x) { Zotero.logError(x); RC.toast(RC.errText(x), { bad: true }); }
  });

  // ───────────────────────────── keyboard
  function undo() { if (app.engine) { app.engine.stopEdit(); const l = app.model.undo(); if (l) RC.toast(t("h.undone")); } }
  function redo() { if (app.engine) { app.engine.stopEdit(); app.model.redo(); } }
  window.addEventListener("keydown", (e) => {
    if (state.present) { presentKey(e); return; }
    if (app.view !== "canvas" || !app.engine) return;
    if (e.key === "F5") { e.preventDefault(); startPresentation(); return; }
    if (mod(e) && e.key.toLowerCase() === "s") { e.preventDefault(); state.dirty = true; save(); return; }
    if (mod(e) && e.key.toLowerCase() === "f") { e.preventDefault(); const s = $("#rc-search"); if (s) { s.focus(); s.select(); } return; }
    if (typing(e)) return;
    const E = app.engine, k = e.key, lower = k.toLowerCase();
    if (mod(e)) {
      if (lower === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((lower === "z" && e.shiftKey) || lower === "y") { e.preventDefault(); redo(); }
      else if (lower === "a") { e.preventDefault(); E.selectAll(); }
      else if (lower === "d") { e.preventDefault(); E.duplicateSelection(); }
      else if (lower === "g" && e.shiftKey) { e.preventDefault(); E.ungroupSelection(); }
      else if (lower === "g") { e.preventDefault(); E.groupSelection(); }
      else if (lower === "l") { e.preventDefault(); E.toggleLock(); }
      else if (lower === "e") { e.preventDefault(); exportModal(); }
      else if (k === "0") { e.preventDefault(); E.fit(); }
      else if (k === "1") { e.preventDefault(); E.zoomTo(1); }
      else if (k === "=" || k === "+") { e.preventDefault(); E.zoomAt(1.2); }
      else if (k === "-") { e.preventDefault(); E.zoomAt(1 / 1.2); }
      else if (k === "]") { e.preventDefault(); E.restack(e.shiftKey ? "front" : "forward"); }
      else if (k === "[") { e.preventDefault(); E.restack(e.shiftKey ? "back" : "backward"); }
      return;
    }
    if (e.altKey) return;
    if (k === "Delete" || k === "Backspace") { e.preventDefault(); E.deleteSelection(); return; }
    if (k === "Escape") { if (E.tool !== "select") setTool("select"); else E.select([]); RC.closeMenu(); return; }
    if (k === "Enter") { const s = E.selection().elements; if (s.length === 1) { e.preventDefault(); const el = app.model.get(s[0]); E.startEdit(s[0], { field: ["todo", "group"].includes(el.type) ? "title" : "html" }); } return; }
    if (k.startsWith("Arrow")) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      E.nudge(k === "ArrowLeft" ? -step : k === "ArrowRight" ? step : 0, k === "ArrowUp" ? -step : k === "ArrowDown" ? step : 0);
      return;
    }
    if (k === "+" || k === "=") { E.zoomAt(1.2); return; }
    if (k === "-") { E.zoomAt(1 / 1.2); return; }
    const toolKeys = { v: "select", h: "hand", n: "note", s: "sticky", t: "text", r: "shape", c: "connect", p: "pen", e: "eraser", k: "todo", g: "group" };
    if (toolKeys[lower] && !e.shiftKey) { e.preventDefault(); setTool(toolKeys[lower]); return; }
    if (lower === "i") { e.preventDefault(); pickFiles("image"); return; }
    if (lower === "l") { e.preventDefault(); addLinkPrompt(); return; }
    if (lower === "m") { e.preventDefault(); focusComment(); return; }
    if (k === "?") { e.preventDefault(); showShortcuts(); }
  });

  function showShortcuts() {
    const rows = [
      ["V / H", "sc.selectPan"], ["Space", "sc.pan"], ["N / S / T", "sc.noteText"], ["R", "sc.shape"], ["C", "sc.connect"], ["P / E", "sc.draw"], ["K / G", "sc.todoGroup"],
      ["I / L", "sc.media"], ["M", "sc.comment"], ["Enter", "sc.edit"], ["⌫", "sc.delete"], ["←↑→↓", "sc.nudge"],
      [keyName("Z") + " / " + keyName("⇧Z"), "sc.undo"], [keyName("C") + " / " + keyName("V"), "sc.copy"], [keyName("D"), "sc.duplicate"], [keyName("G"), "sc.group"],
      [keyName("L"), "sc.lock"], [keyName("] [") , "sc.order"], [keyName("0") + " / " + keyName("1"), "sc.zoom"], [keyName("F"), "sc.search"], [keyName("E"), "sc.export"], ["F5", "sc.present"], ["Alt + drag", "sc.altDrag"], ["Shift", "sc.shift"],
    ];
    RC.modal({ title: t("h.shortcuts"), wide: true, body: h("div", { class: "rc-shortcuts" }, rows.map(([k, key]) => h("div", { class: "rc-shortcut" }, h("kbd", { text: k }), h("span", { text: t(key) })))) });
  }

  // ───────────────────────────── gallery (the canvas manager)
  app.showGallery = () => showGallery();
  async function showGallery() {
    await flush();
    closePlayer();
    app.view = "gallery";
    main.hidden = true; gallery.hidden = false;
    paintHeader();
    document.title = t("g.title") + " · Research Canvas";
    await paintGallery();
  }
  async function paintGallery() {
    const data = await svc.list();
    const g = state.gallery;
    gallery.textContent = "";
    const side = h("nav", { class: "rc-gal-side", "aria-label": t("g.folders") });
    const item = (id, label, ic, count, extra) => h("button", { type: "button", class: "rc-gal-folder" + (g.folder === id && !g.archived ? " rc-on" : ""), onclick: () => { g.folder = id; g.archived = false; paintGallery(); },
      oncontextmenu: extra ? (e) => { e.preventDefault(); extra(e); } : null }, icon(ic, 15), h("span", { class: "rc-ellipsis", text: label }), h("span", { class: "rc-count", text: String(count) }));
    const live = data.canvases.filter((c) => !c.archived);
    side.append(item("", t("g.all"), "canvas", live.length));
    const tree = (parent, depth) => {
      for (const f of data.folders.filter((x) => (x.parent || "") === parent)) {
        const b = item(f.id, f.name, g.folder === f.id ? "folder-open" : "folder", live.filter((c) => c.folder === f.id).length, (e) => folderMenu(f, e));
        b.style.paddingLeft = 10 + depth * 14 + "px";
        side.append(b);
        tree(f.id, depth + 1);
      }
    };
    tree("", 1);
    side.append(h("button", { type: "button", class: "rc-gal-folder rc-gal-add", onclick: async () => { const n = await RC.prompt(t("g.newFolder"), t("in.name"), ""); if (n != null) { await RC.attempt(() => svc.createFolder(n, g.folder)); paintGallery(); } } }, icon("plus", 15), h("span", { text: t("g.newFolder") })));
    side.append(h("hr"));
    side.append(h("button", { type: "button", class: "rc-gal-folder" + (g.archived ? " rc-on" : ""), onclick: () => { g.archived = true; paintGallery(); } }, icon("archive", 15), h("span", { text: t("g.archivedTitle") }), h("span", { class: "rc-count", text: String(data.canvases.length - live.length) })));

    const body = h("div", { class: "rc-gal-body" });
    const search = h("input", { type: "search", class: "rc-input rc-gal-search", placeholder: t("g.search"), "aria-label": t("g.search"), value: g.query });
    search.addEventListener("input", () => { g.query = search.value; paintGrid(); });
    search.addEventListener("keydown", (e) => e.stopPropagation());
    const folderName = g.archived ? t("g.archivedTitle") : g.folder ? (data.folders.find((f) => f.id === g.folder) || {}).name || t("g.all") : t("g.all");
    body.append(h("div", { class: "rc-gal-head" },
      h("div", {}, h("h1", { text: folderName }), h("p", { class: "rc-muted", text: t("g.subtitle") })),
      h("div", { class: "rc-row" }, search,
        RC.dropdown({ value: g.sort, label: t("g.sort"), options: [{ value: "modified", label: t("g.sortModified") }, { value: "name", label: t("g.sortName") }, { value: "created", label: t("g.sortCreated") }], onChange: (v) => { g.sort = v; paintGrid(); } }),
        h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => importModal() }, icon("upload", 14), t("g.import")),
        h("button", { type: "button", class: "rc-btn rc-btn--primary", onclick: () => newCanvasModal() }, icon("plus", 14), t("g.new")))));
    const grid = h("div", { class: "rc-gal-grid" });
    body.append(grid);
    gallery.append(side, body);
    function paintGrid() {
      grid.textContent = "";
      const q = core.fold(g.query.trim());
      let list = data.canvases.filter((c) => (g.archived ? c.archived : !c.archived && (!g.folder || c.folder === g.folder || isUnder(c.folder, g.folder, data.folders))));
      if (q) list = list.filter((c) => core.fold(c.name).includes(q));
      list.sort((a, b) => (g.sort === "name" ? a.name.localeCompare(b.name) : g.sort === "created" ? b.created - a.created : b.modified - a.modified));
      if (!g.archived && !q) grid.append(h("button", { type: "button", class: "rc-gal-card rc-gal-new", onclick: () => newCanvasModal() }, h("span", { class: "rc-gal-newico" }, icon("plus", 26)), h("strong", { text: t("g.new") }), h("span", { class: "rc-muted rc-small", text: t("g.newHint") })));
      for (const c of list) grid.append(galleryCard(c, data));
      if (!list.length && (q || g.archived)) grid.append(h("p", { class: "rc-muted rc-gal-empty", text: q ? t("g.noMatch") : t("g.noArchived") }));
    }
    paintGrid();
  }
  function isUnder(folder, ancestor, folders) {
    let f = folders.find((x) => x.id === folder);
    while (f) { if (f.parent === ancestor) return true; f = folders.find((x) => x.id === f.parent); }
    return false;
  }
  function galleryCard(c, data) {
    const s = c.stats || {};
    const folder = data.folders.find((f) => f.id === c.folder);
    const card = h("div", { class: "rc-gal-card" + (c.id === app.currentId ? " rc-current" : ""), tabindex: "0", role: "button", "aria-label": c.name,
      onclick: (e) => { if (!e.target.closest(".rc-iconbtn")) openCanvas(c.id); },
      onkeydown: (e) => { if (e.key === "Enter") openCanvas(c.id); },
      oncontextmenu: (e) => { e.preventDefault(); canvasMenu(c, data, { x: e.clientX, y: e.clientY }); } },
    h("div", { class: "rc-gal-thumb", html: c.thumb || "" }),
    h("div", { class: "rc-gal-info" },
      h("div", { class: "rc-row rc-row--between" }, h("strong", { class: "rc-ellipsis", text: c.name }), iconBtn("more", t("h.more"), (e) => canvasMenu(c, data, { anchor: e.currentTarget }), { size: 15 })),
      h("span", { class: "rc-muted rc-small", text: t("g.edited", { when: RC.fmtRelative(c.modified) }) }),
      h("span", { class: "rc-gal-stats" }, icon("note", 12), RC.fmtInt(s.elements || 0), icon("connect", 12), RC.fmtInt(s.connections || 0), icon("book", 12), RC.fmtInt(s.sources || 0)),
      folder ? h("span", { class: "rc-gal-chip" }, icon("folder", 11), folder.name) : null));
    return card;
  }
  function canvasMenu(c, data, at) {
    const folders = [{ label: t("g.noFolder"), checked: !c.folder, run: () => RC.attempt(async () => { await svc.moveToFolder(c.id, ""); paintGallery(); }) },
      ...data.folders.map((f) => ({ label: f.name, icon: "folder", checked: c.folder === f.id, run: () => RC.attempt(async () => { await svc.moveToFolder(c.id, f.id); paintGallery(); }) }))];
    RC.menu([
      { label: t("g.open"), icon: "external", run: () => openCanvas(c.id) },
      { label: t("h.rename"), icon: "pencil", run: async () => { const n = await RC.prompt(t("h.rename"), t("in.name"), c.name); if (n && n.trim()) { await RC.attempt(() => svc.rename(c.id, n)); paintGallery(); } } },
      { label: t("h.duplicate"), icon: "copy", run: () => RC.attempt(async () => { if (c.id === app.currentId) await flush(); await svc.duplicate(c.id); paintGallery(); }) },
      { label: t("g.move"), icon: "folder", sub: folders },
      { label: t(c.archived ? "g.unarchive" : "h.archive"), icon: "archive", run: () => RC.attempt(async () => { await svc.setArchived(c.id, !c.archived); paintGallery(); }) },
      { label: t("h.exportBackup"), icon: "save", run: () => exportBackupOf(c.id, c.name) },
      "-",
      { label: t("h.delete"), icon: "trash", danger: true, run: () => deleteCanvas(c.id, c.name) },
    ], at.anchor ? { anchor: at.anchor, align: "right" } : { x: at.x, y: at.y });
  }
  function folderMenu(f, e) {
    RC.menu([
      { label: t("h.rename"), icon: "pencil", run: async () => { const n = await RC.prompt(t("h.rename"), t("in.name"), f.name); if (n && n.trim()) { await RC.attempt(() => svc.renameFolder(f.id, n)); paintGallery(); } } },
      { label: t("g.newSubfolder"), icon: "plus", run: async () => { const n = await RC.prompt(t("g.newSubfolder"), t("in.name"), ""); if (n != null) { await RC.attempt(() => svc.createFolder(n, f.id)); paintGallery(); } } },
      { label: t("g.deleteFolder"), icon: "trash", danger: true, run: async () => { if (await RC.confirm(t("g.deleteFolder"), t("g.deleteFolderText", { name: f.name }), t("c.delete"), true)) { await RC.attempt(() => svc.deleteFolder(f.id)); if (state.gallery.folder === f.id) state.gallery.folder = ""; paintGallery(); } } },
    ], { x: e.clientX, y: e.clientY });
  }
  async function deleteCanvas(id, name) {
    if (!(await RC.confirm(t("h.delete"), t("g.deleteText", { name }), t("c.delete"), true))) return;
    if (id === app.currentId) {
      clearTimeout(state.saveTimer); state.dirty = false;
      if (state.saving) await state.saving.catch(() => {});
      if (app.engine) { app.engine.destroy(); host.textContent = ""; }
      app.engine = null; app.model = null; app.currentId = "";
    }
    await RC.attempt(() => svc.remove(id), t("g.deleted", { name }));
    showGallery();
  }

  // ───────────────────────────── new canvas from a template
  async function newCanvasModal() {
    const data = await svc.list();
    let template = "blank", folder = state.gallery.folder || "";
    const name = h("input", { type: "text", class: "rc-input", placeholder: t("untitledCanvas"), "aria-label": t("in.name") });
    const cards = h("div", { class: "rc-tplgrid" });
    for (const id of core.TEMPLATES) {
      const built = id === "blank" ? { elements: [], edges: [] } : core.buildTemplate(id, (k) => t(k));
      const thumb = core.thumbnailSvg({ elements: built.elements, edges: built.edges, settings: {} }, { width: 220, height: 124 });
      const card = h("button", { type: "button", class: "rc-tplcard" + (id === template ? " rc-on" : ""), "aria-pressed": String(id === template), onclick: () => {
        template = id;
        for (const n of cards.children) { n.classList.remove("rc-on"); n.setAttribute("aria-pressed", "false"); }
        card.classList.add("rc-on"); card.setAttribute("aria-pressed", "true");
      } }, h("div", { class: "rc-tplthumb", html: id === "blank" ? `<div class="rc-tplblank">${render.icon("plus", 22)}</div>` : thumb }), h("strong", { text: t("tpl." + id) }), h("span", { class: "rc-muted rc-small", text: t("tpl." + id + ".desc") }));
      cards.append(card);
    }
    const folderPick = RC.dropdown({ value: folder, label: t("g.folder"), options: [{ value: "", label: t("g.noFolder") }, ...data.folders.map((f) => ({ value: f.id, label: f.name, icon: "folder" }))], onChange: (v) => { folder = v; } });
    const ok = await RC.modal({
      title: t("g.new"), wide: true, className: "rc-modal--tpl",
      body: h("div", { class: "rc-newcanvas" }, h("div", { class: "rc-row" }, h("label", { class: "rc-field rc-grow" }, h("span", { class: "rc-label", text: t("in.name") }), name), h("div", { class: "rc-field" }, h("span", { class: "rc-label", text: t("g.folder") }), folderPick)),
        h("span", { class: "rc-label", text: t("g.template") }), cards),
      buttons: [{ label: t("c.cancel"), value: false }, { label: t("g.create"), kind: "primary", value: true }],
    });
    if (!ok) return;
    const doc = await RC.attempt(() => svc.create({ name: name.value, folder, template }));
    if (doc) openCanvas(doc.id);
  }

  // ───────────────────────────── history
  async function historyModal() {
    await flush();
    const list = await svc.history(app.currentId);
    let chosen = null;
    const preview = h("div", { class: "rc-histpreview" }, h("p", { class: "rc-muted", text: t("hi.pick") }));
    const rows = h("div", { class: "rc-histlist", role: "listbox" });
    for (const v of list) {
      const row = h("button", { type: "button", role: "option", class: "rc-histrow", onclick: async () => {
        for (const n of rows.children) n.classList.remove("rc-on");
        row.classList.add("rc-on");
        try {
          chosen = await svc.historyVersion(app.currentId, v.stamp);
          const s = core.stats(chosen);
          preview.textContent = "";
          preview.append(h("div", { class: "rc-histthumb", html: core.thumbnailSvg(chosen, { width: 420, height: 236 }) }),
            h("p", { class: "rc-small", text: [chosen.name, t("st.nElements", { n: s.elements }), t("st.nConnections", { n: s.connections })].join(" · ") }));
        } catch (e) { chosen = null; preview.textContent = RC.errText(e); }
      } }, icon("clock", 14), h("span", { text: RC.fmtDate(v.stamp) }), h("span", { class: "rc-muted rc-small", text: RC.fmtRelative(v.stamp) }));
      rows.append(row);
    }
    if (!list.length) rows.append(h("p", { class: "rc-muted", text: t("hi.none") }));
    const ok = await RC.modal({
      title: t("h.history"), wide: true,
      body: h("div", { class: "rc-history" }, h("p", { class: "rc-muted rc-small", text: t("hi.note") }), h("div", { class: "rc-histcols" }, rows, preview)),
      buttons: [{ label: t("c.cancel"), value: false }, { label: t("hi.restore"), kind: "primary", value: () => (chosen ? true : undefined) }],
    });
    if (!ok || !chosen) return;
    const current = app.model.doc;
    chosen.id = current.id; chosen.folder = current.folder; chosen.archived = current.archived;
    app.model.transact("restore", () => {
      app.model.remove(app.model.elements.map((e) => e.id));
      app.model.removeEdges(app.model.edges.map((e) => e.id));
      for (const el of chosen.elements) app.model.add(el);
      for (const ed of chosen.edges) app.model.addEdge(ed);
      app.model.setMeta({ name: chosen.name, settings: chosen.settings, assets: chosen.assets });
    });
    refreshLinked();
    RC.toast(t("hi.restored"));
  }

  // ───────────────────────────── export
  /** Data URLs for every picture the cards show: an exported SVG must carry its images. */
  async function exportSources(doc) {
    const map = new Map();
    const toData = async (url) => {
      if (!url || url.startsWith("data:")) return url;
      try {
        if (url.startsWith("file:")) { const path = Services.io.newURI(url).QueryInterface(Ci.nsIFileURL).file.path; return await Zotero.File.generateDataURI(path, svc.mimeFor(path)); }
        const { bytes, mime } = await httpBytes(url, 10000);
        let s = "";
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return "data:" + (mime || "image/png") + ";base64," + btoa(s);
      } catch (e) { return ""; }
    };
    for (const el of doc.elements) {
      for (const which of ["image", "thumb", "favicon", "annotation"]) {
        let url = "";
        if (which === "annotation") { if (el.type !== "zotero-annotation") continue; url = state.srcCache.get(core.refKey(el.data.ref)) || (await sources.annotationImage(el.data.ref)); }
        else url = srcFor(el, which);
        if (url) map.set(el.id + "|" + which, await toData(url));
      }
    }
    return (el, which) => map.get(el.id + "|" + which) || "";
  }
  async function buildExportSvg({ ids, background }) {
    const doc = app.model.doc;
    const src = await exportSources(doc);
    return render.buildSvg(doc, { ids, background, padding: 40, t: (k, v) => RC.t(k, v), src, lang: RC.lang });
  }
  async function svgToPng(svgText, scale) {
    const m = /width="(\d+)" height="(\d+)"/.exec(svgText);
    const W = Number(m[1]), H = Number(m[2]);
    const k = Math.max(0.2, Math.min(scale, 16000 / Math.max(W, H), Math.sqrt(160e6 / (W * H))));
    const img = new Image();
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error("CANVAS_EXPORT_RENDER")); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgText); });
    const cv = document.createElement("canvas");
    cv.width = Math.round(W * k); cv.height = Math.round(H * k);
    const ctx = cv.getContext("2d");
    ctx.scale(k, k);
    ctx.drawImage(img, 0, 0, W, H);
    const blob = await new Promise((r) => cv.toBlob(r, "image/png"));
    return { bytes: new Uint8Array(await blob.arrayBuffer()), W, H };
  }
  async function savePath(title, base, ext, filterName) {
    const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
    const fp = new FilePicker();
    fp.init(window, title, fp.modeSave);
    fp.defaultString = (base || "canvas").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) + "." + ext;
    fp.defaultExtension = ext;
    fp.appendFilter(filterName, "*." + ext);
    const r = await fp.show();
    return r === fp.returnOK || r === fp.returnReplace ? fp.file : "";
  }
  async function exportModal() {
    await flush();
    const sel = app.engine.selection().elements;
    const groups = sel.map((id) => app.model.get(id)).filter((e) => e && e.type === "group");
    const opts = { format: "png", scope: "all", background: "white", scale: 2 };
    const formats = [
      { value: "png", label: "PNG" }, { value: "svg", label: "SVG" }, { value: "pdf", label: "PDF" },
      { value: "json", label: t("ex2.backup") }, { value: "canvas", label: "JSON Canvas" },
    ];
    const scopeOpts = [{ value: "all", label: t("ex2.all") }, { value: "selection", label: t("ex2.selection", { n: sel.length }), disabled: !sel.length }];
    if (groups.length === 1) scopeOpts.push({ value: "group", label: t("ex2.group", { name: groups[0].data.title || t("card.groupTitle") }) });
    const note = h("p", { class: "rc-muted rc-small" });
    const imageOpts = h("div", { class: "rc-exportopts" },
      h("div", { class: "rc-field" }, h("span", { class: "rc-label", text: t("ex2.scope") }), RC.segmented(scopeOpts.filter((o) => !o.disabled), opts.scope, (v) => { opts.scope = v; }, { small: true })),
      h("div", { class: "rc-field" }, h("span", { class: "rc-label", text: t("ex2.background") }), RC.segmented([{ value: "transparent", label: t("ex2.transparent") }, { value: "white", label: t("ex2.white") }, { value: "canvas", label: t("ex2.canvasBg") }], opts.background, (v) => { opts.background = v; }, { small: true })),
      h("div", { class: "rc-field", id: "rc-scale" }, h("span", { class: "rc-label", text: t("ex2.resolution") }), RC.segmented([{ value: 1, label: "1×" }, { value: 2, label: "2×" }, { value: 3, label: "3×" }, { value: 4, label: "4×" }], opts.scale, (v) => { opts.scale = v; }, { small: true })));
    const paintNote = () => {
      note.textContent = t("ex2.note." + opts.format);
      imageOpts.hidden = opts.format === "json" || opts.format === "canvas";
      const sc = imageOpts.querySelector("#rc-scale"); if (sc) sc.hidden = opts.format === "svg";
    };
    paintNote();
    const ok = await RC.modal({
      title: t("h.export"),
      body: h("div", { class: "rc-export" }, h("div", { class: "rc-field" }, h("span", { class: "rc-label", text: t("ex2.format") }), RC.segmented(formats, opts.format, (v) => { opts.format = v; paintNote(); }, { small: true })), imageOpts, note),
      buttons: [{ label: t("c.cancel"), value: false }, { label: t("h.export"), kind: "primary", value: true }],
    });
    if (!ok) return;
    const ids = opts.scope === "selection" ? sel : opts.scope === "group" ? [groups[0].id] : null;
    await exportFile(opts.format, { ids, background: opts.background, scale: opts.scale });
  }
  /** PNG, SVG or PDF to `path` (asked for when not given); true once the file is written. */
  async function exportFile(format, { ids = null, background = "white", scale = 2, path = "" } = {}) {
    const name = app.model.doc.name;
    try {
      if (format === "json") return exportBackupOf(app.currentId, name);
      if (format === "canvas") return exportJsonCanvas();
      if (!path) path = await savePath(t("h.export"), name, format, format.toUpperCase());
      if (!path) return false;
      RC.toast(t("ex2.working"));
      const svgText = await buildExportSvg({ ids, background: format === "pdf" && background === "transparent" ? "white" : background });
      if (format === "svg") await IOUtils.writeUTF8(path, svgText);
      else {
        const png = await svgToPng(svgText, scale);
        if (format === "png") await IOUtils.write(path, png.bytes);
        else {
          const { PDFDocument } = await import("chrome://nodus/content/runtime/annotation-pdf.mjs");
          const pdf = await PDFDocument.create();
          pdf.setTitle(name); pdf.setCreator("Nodus for Zotero · Research Canvas");
          const image = await pdf.embedPng(png.bytes);
          const page = pdf.addPage([png.W * 0.75, png.H * 0.75]);
          page.drawImage(image, { x: 0, y: 0, width: png.W * 0.75, height: png.H * 0.75 });
          await IOUtils.write(path, await pdf.save());
        }
      }
      RC.toast(t("ex2.done", { name: PathUtils.filename(path) }), { action: { label: t("act.reveal"), run: () => Zotero.File.reveal(path) } });
      return true;
    } catch (e) { Zotero.logError(e); RC.toast(RC.errText(e), { bad: true }); return false; }
  }
  app.exportFile = exportFile;
  async function exportBackupOf(id, name) {
    try {
      const path = await savePath(t("h.exportBackup"), name, "json", "JSON");
      if (!path) return;
      const payload = await svc.exportBackup(id);
      await IOUtils.writeUTF8(path, JSON.stringify(payload, null, 1));
      RC.toast(t("ex2.done", { name: PathUtils.filename(path) }), { action: { label: t("act.reveal"), run: () => Zotero.File.reveal(path) } });
    } catch (e) { Zotero.logError(e); RC.toast(RC.errText(e), { bad: true }); }
  }
  async function exportJsonCanvas() {
    const doc = app.model.doc;
    const path = await savePath(t("h.export"), doc.name, "canvas", "JSON Canvas");
    if (!path) return;
    const base = PathUtils.filename(path).replace(/\.canvas$/i, "");
    const folder = base + " files";
    const used = new Set();
    const nameOf = new Map();
    const fileName = (assetId) => {
      if (nameOf.has(assetId)) return nameOf.get(assetId);
      const a = doc.assets[assetId] || {};
      let n = String(a.name || assetId).replace(/[\\/:*?"<>|]+/g, "_").slice(0, 100) || assetId;
      if (used.has(n)) n = assetId;
      used.add(n); nameOf.set(assetId, n);
      return n;
    };
    const out = core.toJsonCanvas(doc, { assetPath: (assetId) => folder + "/" + fileName(assetId), zoteroLink: (el) => sources.zoteroLink(el) });
    await IOUtils.writeUTF8(path, JSON.stringify(out.canvas, null, "\t"));
    const files = out.files || [];
    if (files.length) {
      const dir = PathUtils.join(PathUtils.parent(path), folder);
      await IOUtils.makeDirectory(dir, { ignoreExisting: true });
      for (const f of files) { try { await IOUtils.copy(svc.assetPath(app.currentId, f.asset), PathUtils.join(dir, fileName(f.asset))); } catch (e) { Zotero.logError(e); } }
    }
    await warningsModal(t("jc.exported", { name: PathUtils.filename(path) }), out.warnings, "export");
  }
  function warningsModal(title, warnings, dir) {
    if (!warnings || !warnings.length) { RC.toast(title); return Promise.resolve(); }
    return RC.modal({
      title,
      body: h("div", {}, h("p", { class: "rc-modal-text", text: t("jc." + dir + "Intro") }), h("ul", { class: "rc-warnlist" }, warnings.map((w) => h("li", { text: t("jc.w." + w) })))),
    });
  }

  // ───────────────────────────── import
  async function importModal() {
    const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
    const fp = new FilePicker();
    fp.init(window, t("g.import"), fp.modeOpen);
    fp.appendFilter(t("g.importFilter"), "*.json; *.canvas");
    fp.appendFilters(fp.filterAll);
    if (await fp.show() !== fp.returnOK) return;
    const path = fp.file;
    try {
      if (/\.canvas$/i.test(path)) {
        const { doc, warnings } = await svc.importJsonCanvas(path);
        await openCanvas(doc.id);
        await warningsModal(t("jc.imported", { name: doc.name }), warnings, "import");
      } else {
        const doc = await svc.importBackup(await IOUtils.readUTF8(path), { folder: state.gallery.folder || "" });
        await openCanvas(doc.id);
        RC.toast(t("g.importedOk", { name: doc.name }));
      }
    } catch (e) { Zotero.logError(e); RC.toast(RC.errText(e), { bad: true }); }
  }

  // ───────────────────────────── presentation
  function slides() {
    const groups = app.model.elements.filter((e) => e.type === "group" && !e.parent);
    groups.sort((a, b) => (Math.abs(a.y - b.y) > 120 ? a.y - b.y : a.x - b.x));
    return groups.length ? groups.map((g) => [g.id]) : [null];
  }
  function startPresentation() {
    if (!app.model || !app.model.elements.length) { RC.toast(t("pr.empty")); return; }
    app.engine.stopEdit();
    closePlayer();
    state.present = { slides: slides(), i: 0, view: app.engine.view, layout: { ...app.layout } };
    document.documentElement.classList.add("rc-presenting");
    app.engine.setPresentation(true);
    app.engine.setReadOnly(true);
    try { window.fullScreen = true; } catch (e) {}
    presentBar.hidden = false;
    setTimeout(() => showSlide(0), 120);
  }
  function showSlide(i) {
    const p = state.present;
    p.i = Math.max(0, Math.min(p.slides.length - 1, i));
    const ids = p.slides[p.i];
    app.engine.fit(ids, { padding: 60, maxZoom: 3 });
    presentBar.textContent = "";
    const title = ids ? (app.model.get(ids[0]).data.title || "") : app.model.doc.name;
    presentBar.append(
      iconBtn("arrow-left", t("pr.prev"), () => stepSlide(-1), { attrs: { disabled: p.i === 0 || null } }),
      h("span", { class: "rc-present-count", text: (p.i + 1) + " / " + p.slides.length + (title ? " · " + title : "") }),
      iconBtn("arrow-right", t("pr.next"), () => stepSlide(1), { attrs: { disabled: p.i === p.slides.length - 1 || null } }),
      h("span", { class: "rc-sep" }),
      h("button", { type: "button", class: "rc-btn rc-btn--sm", onclick: () => stopPresentation() }, t("pr.exit")));
  }
  function stepSlide(d) { if (state.present) showSlide(state.present.i + d); }
  function stopPresentation() {
    const p = state.present;
    if (!p) return;
    state.present = null;
    document.documentElement.classList.remove("rc-presenting");
    try { window.fullScreen = false; } catch (e) {}
    presentBar.hidden = true;
    app.engine.setPresentation(false);
    app.engine.setReadOnly(false);
    app.engine.setView(p.view);
  }
  function presentKey(e) {
    if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key)) { e.preventDefault(); stepSlide(1); }
    else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) { e.preventDefault(); stepSlide(-1); }
    else if (e.key === "Home") showSlide(0);
    else if (e.key === "End") showSlide(state.present.slides.length - 1);
    else if (e.key === "Escape" || e.key === "F5") { e.preventDefault(); stopPresentation(); }
  }

  // ───────────────────────────── window API for CanvasService
  const api = {
    receive(open) {
      const o = open || {};
      if (o.canvasId) openCanvas(o.canvasId, { focus: o.focus });
      else if (o.focus) { if (app.model) { showCanvas(); applyFocus(o.focus); } else { pendingFocus = o.focus; showGallery(); } }
    },
    currentId: () => (app.view === "canvas" ? app.currentId : app.currentId),
    insertElements(els, assets) {
      if (!app.model) return;
      Object.assign(app.model.doc.assets, assets || {});
      const pos = core.gridLayout(els.map((e) => ({ w: e.w, h: e.h })), { columns: Math.max(1, Math.min(4, Math.ceil(Math.sqrt(els.length)))), gap: 28 });
      els.forEach((e, i) => { e.x = pos[i].x; e.y = pos[i].y; });
      showCanvas();
      app.engine.insertElements(els, { label: "add-sources" });
      RC.toast(t("ex.added", { n: els.length }));
    },
    snapshot: () => (app.model ? core.clone(app.model.doc) : null),
    flush: () => flush(),
    mutateMeta(fn) {
      const d = core.clone({ name: app.model.doc.name, folder: app.model.doc.folder, archived: app.model.doc.archived });
      fn(d);
      app.model.setMeta(d);
      save();
    },
  };
  let pendingFocus = null;
  window.NodusResearchCanvas = api;

  // ───────────────────────────── language, accent, closing
  const prefObservers = [];
  prefObservers.push(Zotero.Prefs.registerObserver("nodus.lang", () => {
    RC.setLanguage(svc.language());
    paintHeader(); paintToolbar(); paintZoom(); paintStatus(); paintEmpty();
    app.explorer && app.explorer.render();
    app.inspector && app.inspector.repaint();
    if (app.engine) app.engine.refresh();
    if (app.view === "gallery") paintGallery();
  }));
  prefObservers.push(Zotero.Prefs.registerObserver("nodus.accent", () => { RC.applyAccent(); paintHeader(); }));
  const offSvc = svc.onChange((ev) => { if (ev.kind === "list" && app.view === "gallery") paintGallery(); if (ev.kind === "relations") app.inspector && app.inspector.repaint(); });

  window.addEventListener("close", (e) => {
    if (state.closing) return;
    if (state.present) stopPresentation();
    svc.rememberWindow(window);
    if (state.dirty || state.saving) {
      e.preventDefault();
      state.closing = true;
      flush().finally(() => window.close());
    }
  });
  window.addEventListener("unload", () => {
    for (const id of prefObservers) { try { Zotero.Prefs.unregisterObserver(id); } catch (e) {} }
    try { offSvc(); offZotero(); } catch (e) {}
    try { app.explorer && app.explorer.destroy(); } catch (e) {}
    if (state.dirty && app.model) { try { svc.save(core.clone(app.model.doc)); } catch (e) {} }
  });
  window.addEventListener("focus", () => { if (app.explorer) app.explorer.contextChanged(); });

  // ───────────────────────────── start
  async function start() {
    RC.applyAccent();
    try {
      state.props = NS.importModule("custom-properties.sys.mjs").CustomProperties || null;
    } catch (e) { Zotero.debug("Research Canvas: custom properties unavailable: " + e); }
    app.explorer = RC.createExplorer(left, app);
    app.inspector = RC.createInspector(right, app);
    applyLayout();
    paintHeader();
    appRoot.hidden = false;
    const open = svc.takeOpen();
    if (open.canvasId) await openCanvas(open.canvasId, { focus: open.focus });
    else {
      const last = Zotero.Prefs.get("nodus.canvasLast") || "";
      const { canvases } = await svc.list();
      const target = canvases.find((c) => c.id === last && !c.archived) || null;
      if (target) await openCanvas(target.id, { focus: open.focus });
      else { pendingFocus = open.focus || null; await showGallery(); }
    }
    if (pendingFocus && app.model) { applyFocus(pendingFocus); pendingFocus = null; }
  }
  start().catch((e) => { Zotero.logError(e); RC.toast(RC.errText(e), { bad: true }); appRoot.hidden = false; });
})();
