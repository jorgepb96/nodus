/* SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Nodus for Zotero — Research Canvas inspector (right panel). Shows the properties of what
 * is selected: the canvas, one element, several elements or a connection, with canvas
 * comments, connections and the Zotero source of linked cards.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";
  const RC = window.RC;
  if (!RC || RC.failed) return;
  const { h, icon, iconBtn, core, render, sources } = RC;
  const t = (k, v) => RC.t(k, v);
  const PALETTE = ["default", "yellow", "red", "blue", "green", "purple", "orange", "gray"];
  const SHAPE_LIST = ["rect", "rounded", "ellipse", "circle", "diamond", "triangle", "hexagon", "parallelogram", "callout", "document", "cylinder", "star", "cloud", "line"];

  function createInspector(container, app) {
    const head = h("div", { class: "rc-panel-head" });
    const body = h("div", { class: "rc-panel-scroll rc-insp" });
    container.append(head, body);
    let current = null;
    let renderTimer = 0;
    const model = () => app.model;
    const engine = () => app.engine;
    const upd = (id, patch) => model().update(id, patch);
    const updEdge = (id, patch) => model().updateEdge(id, patch);

    function section(title, ...children) { return h("section", { class: "rc-insp-section" }, title ? h("h3", { class: "rc-insp-h", text: title }) : null, ...children); }
    function field(label, control) { return h("label", { class: "rc-field" }, h("span", { class: "rc-label", text: label }), control); }
    function textInput(value, onCommit, { placeholder = "", multiline = false, label = "" } = {}) {
      const input = h(multiline ? "textarea" : "input", { class: "rc-input", type: multiline ? null : "text", placeholder, "aria-label": label || placeholder, rows: multiline ? 3 : null });
      input.value = value || "";
      let last = input.value;
      const commit = () => { if (input.value !== last) { last = input.value; onCommit(input.value); } };
      input.addEventListener("change", commit);
      input.addEventListener("blur", commit);
      input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !multiline) { e.preventDefault(); commit(); input.blur(); } e.stopPropagation(); });
      return input;
    }
    function numInput(value, onCommit, { min, max, step = 1, label } = {}) {
      const input = h("input", { class: "rc-input rc-input--num", type: "number", min, max, step, "aria-label": label });
      input.value = Math.round(Number(value) * 100) / 100;
      const commit = () => { const v = Number(input.value); if (Number.isFinite(v)) onCommit(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v))); };
      input.addEventListener("change", commit);
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } e.stopPropagation(); });
      return input;
    }
    function slider(value, min, max, step, onInput, onCommit, fmt) {
      const out = h("span", { class: "rc-slider-val", text: fmt(value) });
      const input = h("input", { type: "range", class: "rc-range", min, max, step, value });
      let started = false;
      input.addEventListener("input", () => { out.textContent = fmt(Number(input.value)); if (!started) { started = true; } onInput(Number(input.value)); });
      input.addEventListener("change", () => { started = false; onCommit(Number(input.value)); });
      return h("div", { class: "rc-slider" }, input, out);
    }
    function swatches(value, onPick, { names = PALETTE, allowCustom = true, line = false } = {}) {
      const wrap = h("div", { class: "rc-swatches", role: "radiogroup" });
      for (const n of names) {
        const bg = line ? n : (core.COLOR_HEX[n] || n);
        const ring = line ? n : (core.ACCENT_HEX[n] || n);
        wrap.append(h("button", { type: "button", role: "radio", class: "rc-swatchbtn" + (value === n ? " rc-on" : ""), "aria-checked": String(value === n), title: line ? n : t("color." + n), style: { "--sw": bg, "--ring": ring }, onclick: () => onPick(n) }));
      }
      if (allowCustom) {
        const picker = h("input", { type: "color", class: "rc-colorinput", value: core.isHex(value) ? value : "#cc2936", title: t("color.custom"), "aria-label": t("color.custom") });
        picker.addEventListener("change", () => onPick(picker.value.toLowerCase()));
        wrap.append(h("label", { class: "rc-swatchbtn rc-custom" + (core.isHex(value) && !names.includes(value) ? " rc-on" : ""), title: t("color.custom"), style: core.isHex(value) && !names.includes(value) ? { "--sw": value, "--ring": value } : null }, picker, icon("plus", 12)));
      }
      return wrap;
    }

    // ───────────────────────────── entry
    function show(selection) { current = selection; clearTimeout(renderTimer); renderTimer = setTimeout(paint, 0); }
    function paint() {
      if (body.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== "range") {
        // Do not rebuild under a field being typed in; the next selection change will.
        if (current && current._fromModel) return;
      }
      const sel = current || { elements: [], edges: [] };
      head.textContent = "";
      head.append(iconBtn("chevrons-right", t("in.collapse"), () => app.setPanel("right", false)), h("span", { class: "rc-panel-title", text: t("in.title") }));
      body.textContent = "";
      if (!app.model) return;
      const els = sel.elements.map((id) => model().get(id)).filter(Boolean);
      const edges = sel.edges.map((id) => model().edge(id)).filter(Boolean);
      if (els.length === 1 && !edges.length) elementPanel(els[0]);
      else if (els.length > 1) multiPanel(els);
      else if (edges.length === 1) edgePanel(edges[0]);
      else canvasPanel();
    }

    // ───────────────────────────── canvas
    function canvasPanel() {
      const doc = model().doc;
      const s = doc.settings;
      const stats = core.stats(doc);
      body.append(
        section(t("in.canvas"),
          field(t("in.name"), textInput(doc.name, (v) => app.rename(v))),
          h("div", { class: "rc-statgrid" },
            stat(stats.elements, t("st.elements")), stat(stats.connections, t("st.connections")), stat(stats.sources, t("st.sources")))),
        section(t("in.background"),
          RC.segmented([{ value: "dots", label: t("bg.dots") }, { value: "grid", label: t("bg.grid") }, { value: "plain", label: t("bg.plain") }], s.background, (v) => model().setMeta({ settings: { background: v } }), { small: true }),
          swatches(s.backgroundColor || "", (v) => model().setMeta({ settings: { backgroundColor: v === "auto" ? "" : v } }), { names: ["auto", "#f7f7f9", "#fbfaf6", "#f3f6fa", "#f6f3f9", "#1c1c22"], line: true }),
          field(t("in.gridSize"), numInput(s.grid, (v) => model().setMeta({ settings: { grid: Math.round(v) } }), { min: 4, max: 200 })),
          RC.toggle(t("in.snap"), s.snap, (v) => model().setMeta({ settings: { snap: v } })),
          RC.toggle(t("in.guides"), s.guides !== false, (v) => model().setMeta({ settings: { guides: v } }))),
        linkedSourcesSection(core.linkedSources(doc)),
        relationsSection(),
        section(t("in.shortcuts"), h("button", { type: "button", class: "rc-btn rc-btn--ghost rc-btn--block", onclick: () => app.showShortcuts() }, icon("help", 14), t("in.shortcutsOpen"))),
      );
    }
    function stat(n, label) { return h("div", { class: "rc-stat" }, h("strong", { text: RC.fmtInt(n) }), h("span", { text: label })); }
    function linkedSourcesSection(list) {
      const box = section(t("in.linkedSources"));
      if (!list.length) { box.append(h("p", { class: "rc-muted rc-small", text: t("in.noLinked") })); return box; }
      box.append(h("p", { class: "rc-muted rc-small", text: t("in.linkedN", { n: list.length }) }));
      const ul = h("div", { class: "rc-linklist" });
      for (const s of list.slice(0, 60)) {
        ul.append(h("div", { class: "rc-linkrow" },
          h("button", { type: "button", class: "rc-linkbtn rc-ellipsis", title: (s.document ? s.document + " · " : "") + t("in.showOnCanvas"), onclick: () => app.revealRef(core.refKey(s.ref)) },
            s.type === "zotero-annotation" ? icon("highlighter", 12) : s.type === "zotero-note" ? icon("note", 12) : icon("book", 12), h("span", { class: "rc-ellipsis", text: s.title || t("card.untitled") })),
          iconBtn("external", t("in.openSource"), () => RC.attempt(() => sources.openSource(s.ref)), { size: 13 })));
      }
      box.append(ul);
      return box;
    }
    function relationsSection() {
      const box = section(t("in.relationTypes"));
      const custom = RC.svc.relations();
      if (!custom.length) box.append(h("p", { class: "rc-muted rc-small", text: t("in.noCustomRel") }));
      for (const r of custom) {
        box.append(h("div", { class: "rc-relrow" }, h("span", { class: "rc-reldot", style: { background: r.color } }), h("span", { class: "rc-ellipsis", text: r.label }), h("span", { class: "rc-muted rc-small", text: t("dash." + r.dash) }),
          iconBtn("trash", t("in.deleteRel"), async () => { if (await RC.confirm(t("in.deleteRel"), t("in.deleteRelText", { name: r.label }), t("c.delete"), true)) RC.svc.setRelations(custom.filter((x) => x.id !== r.id)); paint(); }, { size: 13 })));
      }
      box.append(h("p", { class: "rc-muted rc-small", text: t("in.relHint") }));
      return box;
    }

    // ───────────────────────────── one element
    function elementPanel(el) {
      const d = el.data;
      const typeChip = h("div", { class: "rc-typechip" }, icon(typeIcon(el), 14), h("span", { text: t("type." + el.type) }), el.locked ? h("span", { class: "rc-lockchip" }, icon("lock", 11), t("in.locked")) : null);
      body.append(h("div", { class: "rc-insp-kicker", text: t("in.selected") }), typeChip);
      if (d.missing) body.append(h("div", { class: "rc-alert" }, icon("unlink", 14), h("span", { text: t("card.missingLong") })));
      if (core.ZOTERO_TYPES.includes(el.type) || (el.type === "file" && d.ref)) body.append(zoteroSection(el));
      if (el.type === "note") body.append(section(t("in.content"),
        field(t("in.label"), textInput(d.label, (v) => upd(el.id, { data: { label: v.trim() } }), { placeholder: t("in.labelPh") })),
        RC.toggle(t("in.sticky"), !!d.sticky, (v) => upd(el.id, { data: { sticky: v } })),
        editButton(el)));
      if (el.type === "text") body.append(section(t("in.content"),
        RC.segmented([{ value: "title", label: t("tv.title") }, { value: "heading", label: t("tv.heading") }, { value: "text", label: t("tv.text") }], d.variant, (v) => upd(el.id, { data: { variant: v }, style: { fontSize: v === "title" ? 30 : v === "heading" ? 21 : 15 } }), { small: true }),
        editButton(el)));
      if (el.type === "shape") body.append(section(t("in.shape"), shapeGrid(el), d.shape !== "line" ? editButton(el) : null));
      if (el.type === "image") body.append(section(t("in.image"),
        field(t("in.caption"), textInput(d.caption, (v) => upd(el.id, { data: { caption: v } }))),
        field(t("in.alt"), textInput(d.alt, (v) => upd(el.id, { data: { alt: v } }))),
        h("div", { class: "rc-row" }, h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => app.openElement(el) }, icon("external", 14), t("act.open")),
          h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => app.naturalSize(el) }, icon("fit", 14), t("in.naturalSize")))));
      if (el.type === "file" && !d.ref) body.append(section(t("in.file"),
        h("p", { class: "rc-small", text: [d.name, d.mime, d.size ? Math.round(d.size / 1024) + " KB" : ""].filter(Boolean).join(" · ") }),
        h("div", { class: "rc-row" }, h("button", { type: "button", class: "rc-btn rc-btn--ghost", disabled: d.missing || null, onclick: () => app.openElement(el) }, icon("external", 14), t("act.open")),
          h("button", { type: "button", class: "rc-btn rc-btn--ghost", disabled: d.missing || null, onclick: () => app.revealFile(el) }, icon("folder", 14), t("act.reveal")))));
      if (el.type === "link") body.append(section(t("in.link"),
        field(t("in.url"), textInput(d.url, (v) => { const c = core.classifyUrl(v); if (c) { upd(el.id, { data: { url: c.url, fetched: 0 } }); app.fetchMeta(el.id, true); } else RC.toast(t("err.badUrl"), { bad: true }); })),
        field(t("in.title"), textInput(d.title, (v) => upd(el.id, { data: { title: v } }))),
        field(t("in.description"), textInput(d.description, (v) => upd(el.id, { data: { description: v } }), { multiline: true })),
        h("div", { class: "rc-row" }, h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => app.openElement(el) }, icon("external", 14), t("act.openLink")),
          h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => app.fetchMeta(el.id, true) }, icon("refresh", 14), t("in.fetchMeta"))),
        h("p", { class: "rc-muted rc-small", text: t("in.onlineNote") })));
      if (el.type === "youtube") body.append(section(t("in.video"),
        field(t("in.url"), textInput(core.youtubeUrl(d.videoId), (v) => { const y = core.parseYouTube(v); if (y) upd(el.id, { data: { url: v, videoId: y.videoId, start: y.start || d.start, thumbAsset: "", title: "" } }), app.fetchMeta(el.id, true); else RC.toast(t("err.badUrl"), { bad: true }); })),
        field(t("in.title"), textInput(d.title, (v) => upd(el.id, { data: { title: v } }))),
        field(t("in.start"), textInput(d.start ? core.formatTime(d.start) : "", (v) => upd(el.id, { data: { start: core.parseTime(v) } }), { placeholder: "0:00" })),
        h("div", { class: "rc-row" }, h("button", { type: "button", class: "rc-btn rc-btn--primary", onclick: () => app.playVideo(el) }, icon("play", 13), t("in.play")),
          h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => app.openElement(el) }, icon("external", 14), t("in.openYouTube"))),
        h("p", { class: "rc-muted rc-small", text: t("in.onlineNote") })));
      if (el.type === "todo") body.append(section(t("in.tasks"),
        field(t("in.title"), textInput(d.title, (v) => upd(el.id, { data: { title: v } }))),
        h("p", { class: "rc-small", text: t("in.tasksDone", { done: (d.items || []).filter((i) => i.done).length, n: (d.items || []).length }) }),
        h("div", { class: "rc-row" }, h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => engine().startEdit(el.id, { field: "title" }) }, icon("pencil", 14), t("in.editTitle")),
          h("button", { type: "button", class: "rc-btn rc-btn--ghost", disabled: !(d.items || []).some((i) => i.done) || null, onclick: () => upd(el.id, { data: { items: d.items.filter((i) => !i.done) } }) }, icon("check", 14), t("in.clearDone")))));
      if (el.type === "group") body.append(section(t("in.group"),
        field(t("in.title"), textInput(d.title, (v) => upd(el.id, { data: { title: v } }))),
        h("p", { class: "rc-muted rc-small", text: t("in.groupCount", { n: model().descendants(el.id).length }) }),
        h("div", { class: "rc-row" }, h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => engine().select(model().descendants(el.id).filter((x) => x.parent === el.id).map((x) => x.id)) }, icon("select", 14), t("in.selectContents")),
          h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => engine().ungroupSelection() }, icon("ungroup", 14), t("act.ungroup")))));
      if (el.type === "canvas-link") body.append(canvasLinkSection(el));
      if (el.type === "draw") body.append(section(t("in.stroke"),
        swatches(el.style.stroke, (v) => upd(el.id, { style: { stroke: v } }), { names: d.tool === "highlighter" ? ["#ffd400", "#ff6666", "#5fb236", "#2ea8e5", "#a28ae5", "#f19837"] : core.LINE_COLORS, line: true }),
        field(t("in.thickness"), slider(el.style.strokeWidth || 3, 1, 40, 1, (v) => { const e = model().get(el.id); e.style.strokeWidth = v; engine().refresh([el.id]); }, (v) => upd(el.id, { style: { strokeWidth: v } }), (v) => v + " px"))));
      body.append(appearanceSection(el), geometrySection(el), connectionsSection(el), commentsSection(el, false));
    }
    function typeIcon(el) {
      return { "zotero-item": "book", "zotero-annotation": "highlighter", "zotero-note": "note", note: el.data.sticky ? "sticky" : "note", text: "text", image: "image", file: "file", link: "link", youtube: "youtube", shape: "shapes", draw: el.data.tool === "highlighter" ? "highlighter" : "pen", todo: "todo", group: "group", "canvas-link": "canvas" }[el.type] || "note";
    }
    function editButton(el) { return h("button", { type: "button", class: "rc-btn rc-btn--ghost rc-btn--block", disabled: el.locked || null, onclick: () => engine().startEdit(el.id) }, icon("pencil", 14), t("in.editText")); }
    function shapeGrid(el) {
      const grid = h("div", { class: "rc-shapegrid" });
      for (const s of SHAPE_LIST) {
        grid.append(h("button", { type: "button", class: "rc-shapebtn" + (el.data.shape === s ? " rc-on" : ""), title: t("shape." + s), "aria-label": t("shape." + s),
          html: `<svg width="34" height="24" viewBox="-2 -2 38 28"><path d="${core.shapePath(s, 34, s === "line" ? 24 : 24)}" fill="${s === "line" ? "none" : "currentColor"}" fill-opacity=".14" stroke="currentColor" stroke-width="1.6"/></svg><span>${core.escapeHtml(t("shape." + s))}</span>`,
          onclick: () => upd(el.id, { data: { shape: s }, ...(s === "line" ? { h: 4 } : el.data.shape === "line" ? { h: 110 } : {}) }) }));
      }
      return grid;
    }
    function zoteroSection(el) {
      const d = el.data, c = d.cache || {};
      const box = section(t("in.source"));
      const rows = [];
      if (c.title) rows.push(h("div", { class: "rc-srcinfo" }, h("strong", { text: c.title }), h("span", { class: "rc-muted", text: [[].concat(c.authors || []).slice(0, 3).join(", "), c.year].filter(Boolean).join(" · ") })));
      if (el.type === "zotero-annotation") {
        rows.push(field(t("in.display"), RC.segmented([
          { value: "text", icon: "quote", label: t("disp.text") }, { value: "comment", icon: "comment", label: t("disp.comment") }, { value: "both", icon: "layers", label: t("disp.both") }, { value: "meta", icon: "book", label: t("disp.meta") },
        ], d.display || "both", (v) => upd(el.id, { data: { display: v } }), { small: true })));
        rows.push(h("p", { class: "rc-muted rc-small", text: t("in.zoteroComment") }));
      }
      rows.push(h("div", { class: "rc-row rc-row--wrap" },
        h("button", { type: "button", class: "rc-btn rc-btn--primary", disabled: d.missing || null, onclick: () => RC.attempt(() => sources.openSource(d.ref)) }, icon("external", 14), t(el.type === "zotero-annotation" ? "in.goToAnnotation" : el.type === "zotero-note" ? "in.openNote" : "in.openSourceBtn")),
        h("button", { type: "button", class: "rc-btn rc-btn--ghost", disabled: d.missing || null, onclick: () => RC.attempt(() => sources.locate(d.ref)) }, icon("locate", 14), t("in.locate")),
        h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => app.refreshLinked([el.id], true) }, icon("refresh", 14), t("in.refresh"))));
      box.append(...rows);
      return box;
    }
    function canvasLinkSection(el) {
      const box = section(t("in.canvasLink"));
      const dd = h("button", { type: "button", class: "rc-dropdown", onclick: async () => {
        const { canvases } = await RC.svc.list();
        RC.menu(canvases.filter((c) => c.id !== app.currentId).map((c) => ({ label: c.name, icon: "canvas", checked: c.id === el.data.canvasId, run: () => upd(el.id, { data: { canvasId: c.id, cache: { name: c.name }, missing: false } }) })), { anchor: dd });
      } }, h("span", { class: "rc-dropdown-label", text: (el.data.cache && el.data.cache.name) || t("in.pickCanvas") }), icon("chevron", 14));
      box.append(dd, h("button", { type: "button", class: "rc-btn rc-btn--primary", disabled: !el.data.canvasId || null, onclick: () => app.openCanvas(el.data.canvasId) }, icon("external", 14), t("card.openCanvas")));
      return box;
    }
    function appearanceSection(el) {
      const box = section(t("in.appearance"));
      if (!["draw", "image", "youtube", "link", "file", "canvas-link"].includes(el.type)) box.append(swatches(el.style.color, (v) => upd(el.id, { style: { color: v } })));
      if (el.type === "shape" || el.type === "group") {
        box.append(field(t("in.border"), RC.segmented([{ value: "solid", label: t("dash.solid") }, { value: "dashed", label: t("dash.dashed") }, { value: "dotted", label: t("dash.dotted") }], el.style.strokeStyle || "solid", (v) => upd(el.id, { style: { strokeStyle: v } }), { small: true })));
        if (el.type === "shape") {
          box.append(field(t("in.borderColor"), swatches(el.style.stroke || "", (v) => upd(el.id, { style: { stroke: v === "auto" ? "" : v } }), { names: ["auto", ...core.LINE_COLORS], line: true })));
          box.append(field(t("in.borderWidth"), slider(el.style.strokeWidth ?? 1.5, 0, 12, 0.5, (v) => { model().get(el.id).style.strokeWidth = v; engine().refresh([el.id]); }, (v) => upd(el.id, { style: { strokeWidth: v } }), (v) => v + " px")));
        }
      }
      box.append(field(t("in.opacity"), slider(Math.round((el.style.opacity ?? 1) * 100), 5, 100, 1, (v) => { model().get(el.id).style.opacity = v / 100; engine().refresh([el.id]); }, (v) => upd(el.id, { style: { opacity: v / 100 } }), (v) => v + "%")));
      if (["note", "text", "shape"].includes(el.type)) {
        box.append(h("h4", { class: "rc-insp-sub", text: t("in.typography") }),
          h("div", { class: "rc-row" },
            RC.dropdown({ value: el.style.fontFamily || "sans", label: t("in.font"), options: [{ value: "sans", label: t("font.sans") }, { value: "serif", label: t("font.serif") }, { value: "mono", label: t("font.mono") }], onChange: (v) => upd(el.id, { style: { fontFamily: v } }) }),
            numInput(el.style.fontSize || 14, (v) => upd(el.id, { style: { fontSize: Math.round(v) } }), { min: 8, max: 160, label: t("in.fontSize") })),
          h("div", { class: "rc-row" },
            RC.segmented([{ value: "left", icon: "align-left", title: t("al.left") }, { value: "center", label: "≡", title: t("al.center") }, { value: "right", label: "⫶", title: t("al.right") }], el.style.align || (el.type === "shape" ? "center" : "left"), (v) => upd(el.id, { style: { align: v } }), { small: true }),
            RC.toggle(t("fmt.bold"), !!el.style.bold, (v) => upd(el.id, { style: { bold: v } }))),
          field(t("in.textColor"), swatches(el.style.textColor || "auto", (v) => upd(el.id, { style: { textColor: v === "auto" ? null : v } }), { names: ["auto", "#1f2430", "#cc2936", "#4a86c5", "#5b8c6e", "#8b6fd1", "#6b7280", "#ffffff"], line: true })));
      }
      return box;
    }
    function geometrySection(el) {
      const set = (k) => (v) => { if (k === "x" || k === "y") engine().moveWithChildren(el.id, k === "x" ? Math.round(v) : el.x, k === "y" ? Math.round(v) : el.y); else upd(el.id, { [k]: Math.round(v * 10) / 10 }); };
      return section(t("in.layout"),
        h("div", { class: "rc-grid4" },
          field("X", numInput(el.x, set("x"))), field("Y", numInput(el.y, set("y"))),
          field(t("in.w"), numInput(el.w, set("w"), { min: 4 })), field(t("in.h"), numInput(el.h, set("h"), { min: 4 }))),
        field(t("in.rotation"), numInput(el.rot || 0, set("rot"), { min: -180, max: 180 })),
        h("div", { class: "rc-row rc-row--wrap" },
          iconBtn("layers", t("act.toFront"), () => model().restack([el.id], "front")),
          h("button", { type: "button", class: "rc-chipbtn", onclick: () => model().restack([el.id], "forward") }, t("act.forward")),
          h("button", { type: "button", class: "rc-chipbtn", onclick: () => model().restack([el.id], "backward") }, t("act.backward")),
          h("button", { type: "button", class: "rc-chipbtn", onclick: () => model().restack([el.id], "back") }, t("act.toBack"))),
        h("div", { class: "rc-row rc-row--wrap" },
          h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => engine().toggleLock() }, icon("lock", 14), t(el.locked ? "act.unlock" : "act.lock")),
          h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => engine().duplicateSelection() }, icon("copy", 14), t("act.duplicate")),
          h("button", { type: "button", class: "rc-btn rc-btn--danger-ghost", disabled: el.locked || null, onclick: () => engine().deleteSelection() }, icon("trash", 14), t("act.delete"))));
    }
    function connectionsSection(el) {
      const box = section(t("in.connections"));
      const list = model().edges.filter((ed) => ed.from.id === el.id || ed.to.id === el.id);
      for (const ed of list) {
        const otherId = ed.from.id === el.id ? ed.to.id : ed.from.id;
        const other = otherId ? model().get(otherId) : null;
        const dir = ed.from.id === el.id ? "→" : "←";
        box.append(h("button", { type: "button", class: "rc-connrow", onclick: () => engine().select([], { edges: [ed.id] }) },
          h("span", { class: "rc-reldot", style: { background: ed.style.color } }),
          h("span", { class: "rc-ellipsis", text: (ed.label.text || t("edge.unlabeled")) + " " + dir + " " + (other ? app.describe(other) : t("edge.point")) })));
      }
      if (!list.length) box.append(h("p", { class: "rc-muted rc-small", text: t("in.noConnections") }));
      box.append(h("button", { type: "button", class: "rc-btn rc-btn--outline rc-btn--block", disabled: el.type === "draw" || null, onclick: () => app.startConnectFrom(el.id) }, icon("plus", 14), t("in.addConnection")));
      // Zotero sources this card is connected to (the design's "Linked sources").
      const linked = list.map((ed) => model().get(ed.from.id === el.id ? ed.to.id : ed.from.id)).filter((o) => o && o.data && o.data.ref);
      if (linked.length && !el.data.ref) {
        box.append(h("h4", { class: "rc-insp-sub", text: t("in.linkedSources") }), h("p", { class: "rc-muted rc-small", text: t("in.connectedAnnotations", { n: linked.length }) }));
        for (const o of linked) box.append(h("div", { class: "rc-linkrow" }, h("button", { type: "button", class: "rc-linkbtn rc-ellipsis", onclick: () => RC.attempt(() => sources.openSource(o.data.ref)) }, (o.data.cache && o.data.cache.title) || app.describe(o), " ", icon("external", 12))));
      }
      return box;
    }
    function commentsSection(item, isEdge) {
      const box = section(t("in.comments") + (item.comments.length ? " · " + item.comments.length : ""));
      box.append(h("p", { class: "rc-muted rc-small", text: t("in.commentsNote") }));
      const apply = (comments) => (isEdge ? updEdge(item.id, { comments }) : upd(item.id, { comments }));
      for (const c of item.comments) {
        const row = h("div", { class: "rc-comment" });
        const text = h("div", { class: "rc-comment-text", text: c.text });
        const meta = h("div", { class: "rc-comment-meta" }, icon("comment", 12), h("span", { text: t("in.canvasComment") + " · " + RC.fmtRelative(c.modified || c.created) }),
          iconBtn("pencil", t("act.edit"), () => {
            const ta = h("textarea", { class: "rc-input", rows: 3 }); ta.value = c.text;
            ta.addEventListener("keydown", (e) => e.stopPropagation());
            const save = h("button", { type: "button", class: "rc-btn rc-btn--primary rc-btn--sm", onclick: () => { const v = ta.value.trim(); if (v) apply(item.comments.map((x) => (x.id === c.id ? { ...x, text: v, modified: Date.now() } : x))); } }, t("c.save"));
            row.replaceChildren(ta, h("div", { class: "rc-row" }, save, h("button", { type: "button", class: "rc-btn rc-btn--sm", onclick: () => paint() }, t("c.cancel"))));
            ta.focus();
          }, { size: 13 }),
          iconBtn("trash", t("act.delete"), async () => { if (await RC.confirm(t("in.deleteComment"), t("in.deleteCommentText"), t("c.delete"), true)) apply(item.comments.filter((x) => x.id !== c.id)); }, { size: 13 }));
        row.append(meta, text);
        box.append(row);
      }
      const input = h("textarea", { class: "rc-input rc-comment-input", rows: 2, placeholder: t("in.writeComment"), "aria-label": t("in.writeComment") });
      input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); add(); } });
      const add = () => { const v = input.value.trim(); if (!v) return; apply([...item.comments, { id: core.newId("cm"), text: v, created: Date.now(), modified: Date.now() }]); };
      box.append(input, h("button", { type: "button", class: "rc-btn rc-btn--primary rc-btn--sm", onclick: add }, icon("comment", 13), t("in.addComment")));
      return box;
    }

    // ───────────────────────────── several elements
    function multiPanel(els) {
      body.append(h("div", { class: "rc-insp-kicker", text: t("in.selected") }), h("div", { class: "rc-typechip" }, icon("select", 14), h("span", { text: t("in.nSelected", { n: els.length }) })));
      const al = (mode, ic, key) => h("button", { type: "button", class: "rc-chipbtn", title: t(key), onclick: () => engine().align(mode) }, t(key));
      body.append(
        section(t("in.align"), h("div", { class: "rc-row rc-row--wrap" }, al("left", "", "al.left"), al("center", "", "al.center"), al("right", "", "al.right"), al("top", "", "al.top"), al("middle", "", "al.middle"), al("bottom", "", "al.bottom")),
          h("div", { class: "rc-row rc-row--wrap" }, h("button", { type: "button", class: "rc-chipbtn", disabled: els.length < 3 || null, onclick: () => engine().align("h") }, t("al.distH")), h("button", { type: "button", class: "rc-chipbtn", disabled: els.length < 3 || null, onclick: () => engine().align("v") }, t("al.distV")))),
        section(t("in.appearance"), swatches("", (v) => model().transact("color", () => { for (const e of els) upd(e.id, { style: { color: v } }); }))),
        section(t("in.arrange"),
          h("div", { class: "rc-row rc-row--wrap" },
            h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => engine().groupSelection() }, icon("group", 14), t("act.group")),
            h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => engine().toggleLock() }, icon("lock", 14), t("act.lockToggle")),
            h("button", { type: "button", class: "rc-btn rc-btn--ghost", onclick: () => engine().duplicateSelection() }, icon("copy", 14), t("act.duplicate")),
            h("button", { type: "button", class: "rc-btn rc-btn--danger-ghost", onclick: () => engine().deleteSelection() }, icon("trash", 14), t("act.delete"))),
          h("div", { class: "rc-row rc-row--wrap" },
            h("button", { type: "button", class: "rc-chipbtn", onclick: () => engine().restack("front") }, t("act.toFront")),
            h("button", { type: "button", class: "rc-chipbtn", onclick: () => engine().restack("back") }, t("act.toBack")))));
    }

    // ───────────────────────────── one connection
    function edgePanel(ed) {
      const a = ed.from.id ? model().get(ed.from.id) : null, b = ed.to.id ? model().get(ed.to.id) : null;
      body.append(h("div", { class: "rc-insp-kicker", text: t("in.selected") }), h("div", { class: "rc-typechip" }, icon("connect", 14), h("span", { text: t("type.edge") })));
      body.append(h("div", { class: "rc-edgepreview", html: edgePreview(ed, a, b) }));
      const rels = [...core.RELATIONS.map((r) => ({ ...r, label: t("rel." + r.id) })), ...RC.svc.relations()];
      const chips = h("div", { class: "rc-chips" }, rels.map((r) => h("button", { type: "button", class: "rc-relchip" + (ed.relation === r.id ? " rc-on" : ""), style: { "--rel": r.color }, onclick: () => app.applyRelation(ed.id, r) }, h("span", { class: "rc-reldot", style: { background: r.color } }), r.label)));
      body.append(section(t("in.relationship"),
        textInput(ed.label.text, (v) => updEdge(ed.id, { label: { text: v } }), { placeholder: t("in.relationPh"), label: t("in.relationship") }),
        chips,
        h("button", { type: "button", class: "rc-linkbtn", onclick: () => app.saveRelationType(ed) }, icon("star", 13), t("in.saveRelation"))));
      const route = h("div", { class: "rc-routecards" }, ["straight", "curved", "orthogonal"].map((r) => h("button", { type: "button", class: "rc-routecard" + (ed.route === r ? " rc-on" : ""), onclick: () => updEdge(ed.id, { route: r }),
        html: `<svg width="48" height="26" viewBox="0 0 48 26"><path d="${r === "straight" ? "M4 22 L44 4" : r === "curved" ? "M4 22 C 24 22, 24 4, 44 4" : "M4 22 H24 V4 H44"}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>${core.escapeHtml(t("route." + r))}</span>` })));
      const caps = core.CAPS.map((c) => ({ value: c, label: t("cap." + c) }));
      body.append(section(t("in.line"),
        route,
        field(t("in.lineStyle"), RC.segmented(core.DASHES.map((d) => ({ value: d, label: t("dash." + d) })), ed.style.dash, (v) => updEdge(ed.id, { style: { dash: v } }), { small: true })),
        field(t("in.direction"), RC.segmented([{ value: "fwd", label: "→" }, { value: "both", label: "↔" }, { value: "none", label: "—" }, { value: "back", label: "←" }],
          ed.style.endCap !== "none" && ed.style.startCap !== "none" ? "both" : ed.style.endCap !== "none" ? "fwd" : ed.style.startCap !== "none" ? "back" : "none",
          (v) => { const cap = ed.style.endCap !== "none" ? ed.style.endCap : ed.style.startCap !== "none" ? ed.style.startCap : "arrow"; updEdge(ed.id, { style: { startCap: v === "both" || v === "back" ? cap : "none", endCap: v === "both" || v === "fwd" ? cap : "none" } }); }, { small: true })),
        h("div", { class: "rc-row" },
          field(t("in.startCap"), RC.dropdown({ value: ed.style.startCap, options: caps, onChange: (v) => updEdge(ed.id, { style: { startCap: v } }) })),
          field(t("in.endCap"), RC.dropdown({ value: ed.style.endCap, options: caps, onChange: (v) => updEdge(ed.id, { style: { endCap: v } }) }))),
        field(t("in.thickness"), slider(ed.style.width, 0.5, 12, 0.5, (v) => { model().edge(ed.id).style.width = v; engine().markDirty([]); }, (v) => updEdge(ed.id, { style: { width: v } }), (v) => v + " px")),
        field(t("in.color"), swatches(ed.style.color, (v) => updEdge(ed.id, { style: { color: v } }), { names: core.LINE_COLORS, line: true })),
        field(t("in.opacity"), slider(Math.round(ed.style.opacity * 100), 5, 100, 1, (v) => { model().edge(ed.id).style.opacity = v / 100; engine().markDirty([]); }, (v) => updEdge(ed.id, { style: { opacity: v / 100 } }), (v) => v + "%"))));
      const sides = core.SIDES.map((s) => ({ value: s, label: t("side." + s) }));
      body.append(section(t("in.anchors"),
        h("div", { class: "rc-row" },
          a ? field(t("in.fromSide"), RC.dropdown({ value: ed.from.side || "auto", options: sides, onChange: (v) => updEdge(ed.id, { from: { id: ed.from.id, side: v } }) })) : h("span", { class: "rc-muted rc-small", text: t("edge.point") }),
          b ? field(t("in.toSide"), RC.dropdown({ value: ed.to.side || "auto", options: sides, onChange: (v) => updEdge(ed.id, { to: { id: ed.to.id, side: v } }) })) : h("span", { class: "rc-muted rc-small", text: t("edge.point") })),
        h("div", { class: "rc-row rc-row--wrap" },
          h("button", { type: "button", class: "rc-chipbtn", onclick: () => updEdge(ed.id, { from: ed.to, to: ed.from, style: { startCap: ed.style.endCap, endCap: ed.style.startCap } }) }, t("in.swap")),
          h("button", { type: "button", class: "rc-chipbtn", onclick: () => updEdge(ed.id, { label: { t: 0.5, dx: 0, dy: 0 } }) }, t("in.resetLabel")))));
      body.append(commentsSection(ed, true));
      body.append(section("", h("button", { type: "button", class: "rc-btn rc-btn--danger-ghost rc-btn--block", onclick: () => engine().deleteSelection() }, icon("trash", 14), t("in.deleteConnection"))));
    }
    function edgePreview(ed, a, b) {
      const box = (x, el, fallback) => {
        const col = el ? (core.isHex(el.style.color) ? el.style.color : core.COLOR_HEX[el.style.color] || "#ffffff") : "#ffffff";
        const acc = el ? (core.isHex(el.style.color) ? el.style.color : core.ACCENT_HEX[el.style.color] || "#c5c8cf") : "#c5c8cf";
        const name = core.escapeHtml((el ? app.describe(el) : fallback).slice(0, 18));
        return `<rect x="${x}" y="22" width="92" height="48" rx="8" fill="${col}" stroke="${acc}"/><text x="${x + 46}" y="50" text-anchor="middle" font-size="11" font-weight="600" fill="#1f2430">${name}</text>`;
      };
      const tmp = { ...ed, from: { id: "a", side: "right" }, to: { id: "b", side: "left" } };
      const g = core.edgeGeometry(tmp, (id) => (id === "a" ? { x: 8, y: 22, w: 92, h: 48 } : { x: 172, y: 22, w: 92, h: 48 }));
      const lp = render.labelPosition({ ...tmp, label: { t: 0.5, dx: 0, dy: -12 } }, g);
      return `<svg viewBox="0 0 272 92" width="100%" height="92">${box(8, a, t("edge.point"))}${box(172, b, t("edge.point"))}${render.edgeSvg(tmp, g, { hit: false })}${ed.label.text ? `<text x="${lp.x}" y="${lp.y}" text-anchor="middle" font-size="11" fill="${core.escapeHtml(ed.style.color)}">${core.escapeHtml(ed.label.text.slice(0, 22))}</text>` : ""}</svg>`;
    }

    return { show, refresh: () => { if (current) current._fromModel = true; paint(); if (current) current._fromModel = false; }, repaint: paint };
  }

  RC.createInspector = createInspector;
})();
