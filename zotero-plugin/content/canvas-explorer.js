/* SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Nodus for Zotero — Research Canvas source explorer (left panel). Browses the Zotero
 * library as Zotero shows it (libraries, collections, subcollections), searches and filters
 * references, notes, attachments and annotations, and drags or adds them to the canvas.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";
  const RC = window.RC;
  if (!RC || RC.failed) return;
  const { h, icon, iconBtn, core, sources, Zotero } = RC;
  const t = (k, v) => RC.t(k, v);
  const ZCOLORS = ["#ffd400", "#ff6666", "#5fb236", "#2ea8e5", "#a28ae5", "#e56eee", "#f19837", "#aaaaaa"];
  const PAGE = 60;

  function createExplorer(container, app) {
    const st = {
      scope: "item", libraryID: Zotero.Libraries.userLibraryID, collectionID: null, includeSub: true,
      query: "", kinds: new Set(), colors: new Set(), tags: new Set(), authors: new Set(), documents: new Set(),
      from: "", to: "", comment: "any", property: null, showFilters: false,
      rows: [], filtered: [], shown: PAGE, picked: new Set(), loading: false, expanded: new Set(), treeOpen: true, error: "",
    };
    let token = 0, timer = 0;
    let tree = [];
    const ac = new AbortController();

    // ───────────────────────────── scope
    function scopeSpec() {
      const ctx = sources.currentContext();
      if (st.scope === "item") return ctx.itemIDs.length ? { kind: "items", ids: ctx.itemIDs.slice(0, 200) } : null;
      if (st.scope === "document") return ctx.attachmentID ? { kind: "document", attachmentID: ctx.attachmentID } : null;
      if (st.scope === "collection" && st.collectionID) return { kind: "collection", id: st.collectionID, recursive: st.includeSub };
      return { kind: "library", libraryID: st.libraryID };
    }
    function setScope(scope, extra = {}) { Object.assign(st, { scope }, extra); st.shown = PAGE; st.picked.clear(); render(); load(); }
    async function load() {
      const my = ++token;
      const spec = scopeSpec();
      st.error = "";
      if (!spec) { st.rows = []; applyFilters(); return; }
      st.loading = true; renderResults();
      try {
        const rows = await sources.rowsForScope(spec);
        if (my !== token) return;
        st.rows = rows;
      } catch (e) {
        if (my !== token) return;
        Zotero.logError(e); st.rows = []; st.error = RC.errText(e);
      }
      st.loading = false;
      applyFilters();
    }
    function applyFilters() {
      st.filtered = sources.filterRows(st.rows, st, { props: app.customProperties() });
      paintFilterCount();
      const rank = { item: 0, attachment: 1, note: 2 };
      const coll = new Intl.Collator(RC.lang, { numeric: true, sensitivity: "base" });
      st.filtered.sort((a, b) => coll.compare(a.docTitle || "", b.docTitle || "") || (rank[a.kind] ?? 3) - (rank[b.kind] ?? 3)
        || (Number.isInteger(a.pageIndex) && Number.isInteger(b.pageIndex) ? a.pageIndex - b.pageIndex : 0) || coll.compare(a.sortIndex || "", b.sortIndex || ""));
      renderResults();
    }
    const refilter = () => { clearTimeout(timer); timer = setTimeout(() => { st.shown = PAGE; applyFilters(); }, 90); };

    // ───────────────────────────── layout
    const head = h("div", { class: "rc-panel-head" });
    const scopeBar = h("div", { class: "rc-ex-scope" });
    const treeBox = h("div", { class: "rc-ex-tree" });
    const searchBox = h("div", { class: "rc-ex-search" });
    const filterBox = h("div", { class: "rc-ex-filters" });
    const resultsHead = h("div", { class: "rc-ex-resultshead" });
    const results = h("div", { class: "rc-ex-results", role: "list" });
    const foot = h("div", { class: "rc-ex-foot" });
    const scroll = h("div", { class: "rc-panel-scroll" }, scopeBar, treeBox, searchBox, resultsHead, results);
    let filterPop = null, filterAnchor = null;
    container.append(head, scroll, foot);

    function render() {
      head.textContent = "";
      head.append(h("span", { class: "rc-panel-title" }, icon("library", 15), h("span", { text: t("ex.title") })), iconBtn("chevrons-left", t("ex.collapse"), () => app.setPanel("left", false)));
      scopeBar.textContent = "";
      scopeBar.append(RC.segmented([
        { value: "item", icon: "book", label: t("ex.scope.item") }, { value: "document", icon: "pdf", label: t("ex.scope.document") }, { value: "library", icon: "library", label: t("ex.scope.library") },
      ], st.scope === "collection" ? "" : st.scope, (v) => setScope(v, { collectionID: v === "library" ? null : st.collectionID }), { className: "rc-seg--full" }));
      renderTree();
      renderSearch();
      renderFilters();
      renderResults();
    }

    function renderTree() {
      treeBox.textContent = "";
      const headRow = h("div", { class: "rc-section-head" },
        h("button", { type: "button", class: "rc-disclosure", "aria-expanded": String(st.treeOpen), onclick: () => { st.treeOpen = !st.treeOpen; renderTree(); } }, icon(st.treeOpen ? "chevron" : "chevron-right", 13), h("span", { text: t("ex.collections") })),
        RC.toggle(t("ex.subcollections"), st.includeSub, (v) => { st.includeSub = v; if (st.scope === "collection") { st.picked.clear(); load(); } }));
      treeBox.append(headRow);
      if (!st.treeOpen) return;
      try { tree = sources.libraryTree(); } catch (e) { tree = []; }
      const list = h("div", { class: "rc-tree", role: "tree" });
      for (const lib of tree) {
        const libKey = "lib:" + lib.libraryID;
        const open = st.expanded.has(libKey) || (tree.length === 1 && !st.expanded.has("closed:" + libKey));
        const active = st.scope === "library" && st.libraryID === lib.libraryID;
        list.append(row(0, lib.collections.length, open, () => { if (open) { st.expanded.delete(libKey); st.expanded.add("closed:" + libKey); } else { st.expanded.add(libKey); st.expanded.delete("closed:" + libKey); } renderTree(); },
          lib.type === "group" ? "grid" : "library", lib.name, active, () => setScope("library", { libraryID: lib.libraryID, collectionID: null })));
        if (open) walk(lib.collections, 1, lib.libraryID);
      }
      function walk(cols, depth, libraryID) {
        for (const c of cols) {
          const key = "col:" + c.id;
          const open = st.expanded.has(key);
          const active = st.scope === "collection" && st.collectionID === c.id;
          list.append(row(depth, c.children.length, open, () => { if (open) st.expanded.delete(key); else st.expanded.add(key); renderTree(); },
            open && c.children.length ? "folder-open" : "folder", c.name, active, () => setScope("collection", { collectionID: c.id, libraryID })));
          if (open) walk(c.children, depth + 1, libraryID);
        }
      }
      function row(depth, hasKids, open, onToggle, ico, label, active, onPick) {
        return h("div", { class: "rc-tree-row" + (active ? " rc-active" : ""), role: "treeitem", "aria-selected": String(active), style: { paddingLeft: 4 + depth * 14 + "px" } },
          hasKids ? h("button", { type: "button", class: "rc-twisty", "aria-label": t(open ? "ex.collapseBranch" : "ex.expandBranch"), onclick: (e) => { e.stopPropagation(); onToggle(); } }, icon(open ? "chevron" : "chevron-right", 12)) : h("span", { class: "rc-twisty" }),
          h("button", { type: "button", class: "rc-tree-label", onclick: onPick }, icon(ico, 14), h("span", { class: "rc-ellipsis", text: label })));
      }
      treeBox.append(list);
    }

    function renderSearch() {
      searchBox.textContent = "";
      const input = h("input", { type: "search", class: "rc-input rc-input--search", placeholder: t("ex.search"), value: st.query, "aria-label": t("ex.search"),
        oninput: () => { st.query = input.value; refilter(); } });
      const kindsLabel = st.kinds.size ? t("ex.kindsN", { n: st.kinds.size }) : t("ex.kindsAll");
      const kindsBtn = h("button", { type: "button", class: "rc-dropdown", onclick: () => kindsMenu(kindsBtn) }, h("span", { class: "rc-dropdown-label", text: kindsLabel }), icon("chevron", 14));
      const activeFilters = countFilters();
      const filterBtn = filterAnchor = h("button", { type: "button", class: "rc-chipbtn" + (st.showFilters ? " rc-on" : ""), "aria-haspopup": "dialog", "aria-expanded": String(st.showFilters), onclick: () => { st.showFilters = !st.showFilters; renderSearch(); renderFilters(); } },
        icon("filter", 13), h("span", { text: t("ex.filters") }), activeFilters ? h("span", { class: "rc-count", text: String(activeFilters) }) : null);
      const colors = h("div", { class: "rc-colorrow", role: "group", "aria-label": t("ex.colors") }, ZCOLORS.map((c) => h("button", {
        type: "button", class: "rc-colordot" + (st.colors.has(c) ? " rc-on" : ""), style: { background: c }, title: t("zc." + c.slice(1)), "aria-pressed": String(st.colors.has(c)),
        onclick: (e) => { if (st.colors.has(c)) st.colors.delete(c); else st.colors.add(c); e.currentTarget.classList.toggle("rc-on"); refilter(); },
      })));
      searchBox.append(input, h("div", { class: "rc-row" }, kindsBtn, filterBtn), colors);
      if (filterPop) filterPop.anchor = filterBtn;
    }
    function countFilters() { return st.tags.size + st.authors.size + st.documents.size + (st.from || st.to ? 1 : 0) + (st.comment !== "any" ? 1 : 0) + (st.property ? 1 : 0); }
    /** The count on the Filters button follows the popover while it is open. */
    function paintFilterCount() {
      if (!filterAnchor) return;
      const n = countFilters();
      let badge = filterAnchor.querySelector(".rc-count");
      if (!n) { if (badge) badge.remove(); return; }
      if (!badge) { badge = h("span", { class: "rc-count" }); filterAnchor.append(badge); }
      badge.textContent = String(n);
    }
    function kindsMenu(anchor) {
      const items = sources.KINDS.map((k) => ({ label: t("kind." + k), icon: kindIcon(k), checked: st.kinds.has(k), run: () => { if (st.kinds.has(k)) st.kinds.delete(k); else st.kinds.add(k); renderSearch(); refilter(); } }));
      RC.menu([...items, "-", { label: t("ex.kindsAll"), icon: "x", disabled: !st.kinds.size, run: () => { st.kinds.clear(); renderSearch(); refilter(); } }], { anchor });
    }
    function kindIcon(k) { return { item: "book", note: "note", attachment: "pdf", highlight: "highlighter", underline: "underline", "annotation-note": "sticky", image: "image", ink: "pen" }[k] || "file"; }

    function renderFilters() {
      filterBox.textContent = "";
      if (!st.showFilters) { if (filterPop) { const p = filterPop; filterPop = null; RC.closePopover(p); } return; }
      const fac = sources.facets(st.rows);
      const picker = (label, set, values, fmt) => {
        const btn = h("button", { type: "button", class: "rc-dropdown", disabled: !values.length || null, onclick: () => {
          const search = h("input", { type: "search", class: "rc-input rc-menu-search", placeholder: t("c.filter") });
          const listBox = h("div", { class: "rc-menu-list" });
          const paint = () => {
            listBox.textContent = "";
            const q = core.fold(search.value);
            for (const v of values.filter((x) => !q || core.fold(fmt(x)).includes(q)).slice(0, 200)) {
              const on = set.has(v.value);
              listBox.append(h("button", { type: "button", class: on ? "rc-checked" : "", onclick: () => { if (on) set.delete(v.value); else set.add(v.value); paint(); refilter(); renderFilterSummary(); } },
                h("span", { class: "rc-menu-label", text: fmt(v) }), v.count ? h("span", { class: "rc-muted", text: String(v.count) }) : null, on ? icon("check", 14) : null));
            }
          };
          search.addEventListener("input", paint);
          paint();
          RC.menu([{ custom: search }, { custom: listBox }], { anchor: btn, className: "rc-menu--picker" });
          search.focus();
        } }, h("span", { class: "rc-dropdown-label", text: set.size ? label + " · " + set.size : label }), icon("chevron", 14));
        return btn;
      };
      const summary = h("div", { class: "rc-filter-summary" });
      function renderFilterSummary() {
        summary.textContent = "";
        const chip = (text, onX) => h("span", { class: "rc-chip" }, h("span", { class: "rc-ellipsis", text }), h("button", { type: "button", "aria-label": t("c.remove"), onclick: onX }, icon("x", 11)));
        for (const v of st.tags) summary.append(chip("#" + v, () => { st.tags.delete(v); renderFilters(); refilter(); }));
        for (const v of st.authors) summary.append(chip(v, () => { st.authors.delete(v); renderFilters(); refilter(); }));
        for (const v of st.documents) { const d = fac.documents.find((x) => x.value === v); summary.append(chip(d ? d.label : v, () => { st.documents.delete(v); renderFilters(); refilter(); })); }
      }
      renderFilterSummary();
      const from = h("input", { type: "date", class: "rc-input", value: st.from, "aria-label": t("ex.from"), onchange: () => { st.from = from.value; refilter(); } });
      const to = h("input", { type: "date", class: "rc-input", value: st.to, "aria-label": t("ex.to"), onchange: () => { st.to = to.value; refilter(); } });
      const fields = sources.propertyFields(app.customProperties());
      const propRow = h("div", { class: "rc-row" });
      if (fields.length) {
        const fieldDD = RC.dropdown({ value: st.property ? st.property.field : "", label: t("ex.property"), options: [{ value: "", label: t("ex.propertyNone") }, ...fields.map((f) => ({ value: f.id, label: f.name }))],
          onChange: (v) => { st.property = v ? { field: v, value: "__set" } : null; renderFilters(); refilter(); } });
        propRow.append(fieldDD);
        if (st.property) {
          const f = fields.find((x) => x.id === st.property.field);
          if (f && (f.type === "select" || f.type === "multi")) propRow.append(RC.dropdown({ value: st.property.value, options: [{ value: "__set", label: t("ex.propSet") }, { value: "__empty", label: t("ex.propEmpty") }, ...f.options.map((o) => ({ value: o.id, label: o.label }))], onChange: (v) => { st.property.value = v; refilter(); } }));
          else if (f && f.type === "checkbox") propRow.append(RC.dropdown({ value: st.property.value, options: [{ value: "__set", label: t("ex.propSet") }, { value: "__empty", label: t("ex.propEmpty") }, { value: "true", label: t("ex.propYes") }], onChange: (v) => { st.property.value = v; refilter(); } }));
          else {
            const val = h("input", { type: "search", class: "rc-input", placeholder: t("ex.propContains"), value: ["__set", "__empty"].includes(st.property.value) ? "" : st.property.value, oninput: () => { st.property.value = val.value || "__set"; refilter(); } });
            propRow.append(val);
          }
        }
      }
      filterBox.append(...[
        h("div", { class: "rc-ex-filters-head" }, h("strong", { text: t("ex.filters") }), iconBtn("x", t("c.close"), () => { st.showFilters = false; renderSearch(); renderFilters(); })),
        h("div", { class: "rc-row rc-row--wrap" }, picker(t("ex.tags"), st.tags, fac.tags, (v) => v.value), picker(t("ex.authors"), st.authors, fac.authors, (v) => v.value), picker(t("ex.documents"), st.documents, fac.documents, (v) => v.label)),
        summary,
        h("div", { class: "rc-field" }, h("span", { class: "rc-label", text: t("ex.dates") }), h("div", { class: "rc-row" }, from, h("span", { class: "rc-muted", text: "–" }), to)),
        h("div", { class: "rc-field" }, h("span", { class: "rc-label", text: t("ex.comments") }), RC.segmented([{ value: "any", label: t("ex.cAny") }, { value: "with", label: t("ex.cWith") }, { value: "without", label: t("ex.cWithout") }], st.comment, (v) => { st.comment = v; refilter(); }, { small: true })),
        fields.length ? h("div", { class: "rc-field" }, h("span", { class: "rc-label", text: t("ex.property") }), propRow) : null,
      ].filter(Boolean));
      if (filterPop && filterPop.el.isConnected) { filterPop.place(filterAnchor); return; }
      const pop = filterPop = RC.popover(filterBox, { anchor: filterAnchor, label: t("ex.filters"), className: "rc-popover--filters", onClose: () => {
        if (filterPop === pop) filterPop = null;
        if (st.showFilters) { st.showFilters = false; renderSearch(); }
      } });
    }

    function resetFilters() {
      Object.assign(st, { query: "", from: "", to: "", comment: "any", property: null });
      for (const s of [st.kinds, st.colors, st.tags, st.authors, st.documents]) s.clear();
      renderSearch(); renderFilters(); applyFilters();
    }

    // ───────────────────────────── results
    let io = null;
    function renderResults() {
      resultsHead.textContent = "";
      results.textContent = "";
      if (io) { io.disconnect(); io = null; }
      const ctx = sources.currentContext();
      if (st.loading) { results.append(h("div", { class: "rc-empty" }, h("span", { class: "rc-spinner" }), t("ex.loading"))); renderFoot(); return; }
      if (st.error) { results.append(h("div", { class: "rc-empty rc-bad", text: st.error })); renderFoot(); return; }
      if (st.scope === "item" && !ctx.itemIDs.length) { results.append(h("div", { class: "rc-empty", text: t("ex.noItem") })); renderFoot(); return; }
      if (st.scope === "document" && !ctx.attachmentID) { results.append(h("div", { class: "rc-empty", text: t("ex.noDocument") })); renderFoot(); return; }
      const filtersOn = st.query || st.kinds.size || st.colors.size || st.tags.size || st.authors.size || st.documents.size || st.from || st.to || st.comment !== "any" || st.property;
      resultsHead.append(h("span", { class: "rc-muted", text: t("ex.results", { n: RC.fmtInt(st.filtered.length) }) }));
      if (filtersOn) resultsHead.append(h("button", { type: "button", class: "rc-chipbtn", onclick: resetFilters }, t("ex.reset")));
      if (!st.filtered.length) { results.append(h("div", { class: "rc-empty", text: st.rows.length ? t("ex.noMatch") : t("ex.empty") })); renderFoot(); return; }
      const onCanvas = app.linkedKeys();
      const list = st.filtered.slice(0, st.shown);
      for (const r of list) results.append(card(r, onCanvas.has(r.id)));
      if (st.filtered.length > st.shown) {
        const more = h("div", { class: "rc-more" }, h("button", { type: "button", class: "rc-chipbtn", onclick: () => { st.shown += PAGE; renderResults(); } }, t("ex.more", { n: st.filtered.length - st.shown })));
        results.append(more);
        io = new IntersectionObserver((entries) => { if (entries.some((en) => en.isIntersecting)) { st.shown += PAGE; renderResults(); } }, { root: scroll, rootMargin: "300px" });
        io.observe(more);
      }
      renderFoot();
    }
    function typeLabel(r) {
      if (r.kind === "item") return [t("kind.item"), r.year].filter(Boolean).join(" · ");
      if (r.kind === "note") return t("kind.note");
      if (r.kind === "attachment") return (r.mime && r.mime.includes("pdf") ? "PDF" : t("kind.attachment"));
      return [r.page ? t("card.page") + " " + r.page : "", t("kind." + r.kind)].filter(Boolean).join(" · ");
    }
    function card(r, present) {
      const picked = st.picked.has(r.id);
      const node = h("div", { class: "rc-src" + (picked ? " rc-picked" : "") + (present ? " rc-present" : ""), role: "listitem", draggable: "true", "data-id": r.id, tabindex: "0" });
      node.addEventListener("dragstart", (e) => {
        if (!st.picked.has(r.id)) { st.picked.clear(); st.picked.add(r.id); }
        const refs = st.filtered.filter((x) => st.picked.has(x.id)).map((x) => ({ libraryID: x.libraryID, key: x.key }));
        e.dataTransfer.setData("application/x-nodus-canvas-source", JSON.stringify(refs));
        e.dataTransfer.setData("text/plain", refs.length > 1 ? t("ex.dragN", { n: refs.length }) : (r.text || r.title || ""));
        e.dataTransfer.effectAllowed = "copy";
        const ghost = h("div", { class: "rc-dragghost", text: refs.length > 1 ? t("ex.dragN", { n: refs.length }) : (r.title || r.text || "").slice(0, 60) });
        document.body.append(ghost);
        try { e.dataTransfer.setDragImage(ghost, 12, 12); } catch (x) {}
        setTimeout(() => ghost.remove(), 0);
      });
      node.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey) { if (st.picked.has(r.id)) st.picked.delete(r.id); else st.picked.add(r.id); }
        else if (st.picked.size === 1 && st.picked.has(r.id)) st.picked.clear();
        else { st.picked.clear(); st.picked.add(r.id); }
        for (const n of results.querySelectorAll(".rc-src")) n.classList.toggle("rc-picked", st.picked.has(n.dataset.id));
        renderFoot();
      });
      node.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); app.addRefs([{ libraryID: r.libraryID, key: r.key }]); } });
      const color = r.color || "";
      const head = h("div", { class: "rc-src-head" }, icon("grip", 13), h("span", { class: "rc-src-title rc-ellipsis", text: r.kind === "note" ? (r.title || t("kind.note")) : (r.docTitle || r.title || t("card.untitled")) }),
        present ? h("span", { class: "rc-oncanvas", title: t("ex.onCanvasTip") }, icon("check", 11), t("ex.onCanvas")) : null);
      const meta = h("div", { class: "rc-src-meta" }, h("span", { text: typeLabel(r) }), r.kind === "item" && r.authors.length ? h("span", { class: "rc-ellipsis", text: " · " + r.authors.slice(0, 2).join(", ") }) : null);
      const body = [];
      if (r.text && r.kind !== "note") body.push(h("div", { class: "rc-src-quote", style: color ? { "--hl": color } : null, text: r.text.length > 320 ? r.text.slice(0, 320) + "…" : r.text }));
      else if (r.kind === "note" && r.text) body.push(h("div", { class: "rc-src-text", text: r.text.slice(0, 220) }));
      if ((r.kind === "image" || r.kind === "ink") && !r.text) body.push(h("div", { class: "rc-src-text rc-muted" }, icon("image", 13), " ", t("kind." + r.kind)));
      const comment = r.comment ? core.plainText(r.comment) : "";
      if (comment) body.push(h("div", { class: "rc-src-comment" }, icon("comment", 12), h("span", { text: comment.length > 200 ? comment.slice(0, 200) + "…" : comment })));
      if (r.tags && r.tags.length) body.push(h("div", { class: "rc-src-tags" }, r.tags.slice(0, 5).map((x) => h("span", { text: "#" + x }))));
      const add = h("button", { type: "button", class: "rc-addbtn", onclick: () => {
        const refs = st.picked.has(r.id) && st.picked.size > 1 ? st.filtered.filter((x) => st.picked.has(x.id)).map((x) => ({ libraryID: x.libraryID, key: x.key })) : [{ libraryID: r.libraryID, key: r.key }];
        app.addRefs(refs);
      } }, icon("plus", 13), t("ex.add"));
      const actions = h("div", { class: "rc-src-actions" }, add, present ? iconBtn("locate", t("ex.showOnCanvas"), () => app.revealRef(r.id), { size: 14 }) : null,
        iconBtn("external", t("ex.openInZotero"), () => RC.attempt(() => sources.openSource(r)), { size: 14 }));
      node.append(head, meta, ...body, actions);
      if (color) node.style.setProperty("--src-color", color);
      return node;
    }
    function renderFoot() {
      foot.textContent = "";
      const n = st.picked.size;
      if (n > 0) {
        foot.append(h("span", { class: "rc-muted", text: t("ex.picked", { n }) }),
          h("button", { type: "button", class: "rc-btn rc-btn--primary rc-btn--sm", onclick: () => { app.addRefs(st.filtered.filter((x) => st.picked.has(x.id)).map((x) => ({ libraryID: x.libraryID, key: x.key }))); st.picked.clear(); renderResults(); } }, icon("plus", 13), t("ex.addPicked", { n })));
      } else {
        const keys = app.linkedKeys();
        const present = st.rows.filter((r) => keys.has(r.id)).length;
        foot.append(h("span", { class: "rc-muted" }, icon("canvas", 13), " ", t("ex.inCanvas", { n: present })));
      }
    }

    // Zotero changed: the rows of the scope come again (the module's cache was dropped).
    let zTimer = 0;
    const offZotero = sources.onZoteroChange(() => { clearTimeout(zTimer); zTimer = setTimeout(() => { if (!container.hidden) load(); }, 700); });

    render();
    load();
    return {
      reload: load,
      render,
      refreshPresence() { renderResults(); },
      focus(spec) {
        if (spec && spec.kind === "document") { setScope("document", {}); return; }
        if (spec && spec.kind === "collection") {
          const col = Zotero.Collections.get(spec.id);
          if (col) {
            let p = col;
            while (p && p.parentID) { st.expanded.add("col:" + p.parentID); p = Zotero.Collections.get(p.parentID); }
            st.expanded.add("lib:" + col.libraryID);
            setScope("collection", { collectionID: col.id, libraryID: col.libraryID });
          }
        }
      },
      contextChanged() { if (st.scope === "item" || st.scope === "document") load(); },
      destroy() { offZotero(); ac.abort(); if (io) io.disconnect(); },
    };
  }

  RC.createExplorer = createExplorer;
})();
