/* SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Nodus for Zotero — "Add to Canvas" picker (canvas-picker.html), a small modal window that
 * asks which canvas receives the content, or the name of a new one. It writes its answer to
 * the arguments object CanvasService.pick passed in, and closes.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";
  const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");
  const args = (window.arguments && window.arguments[0] && (window.arguments[0].wrappedJSObject || window.arguments[0])) || { canvases: [], folders: [], count: 0 };
  let t = (k) => k, render = null, core = null;
  try {
    t = window.NodusStore.importModule("canvas-strings.sys.mjs").canvasStrings(args.lang || "en");
    render = window.NodusStore.importModule("canvas-render.sys.mjs");
    core = window.NodusStore.importModule("canvas-core.sys.mjs");
  } catch (e) { Zotero.logError(e); }
  const root = document.getElementById("rc-picker");
  const ic = (name, size) => { const s = document.createElement("span"); s.className = "rc-ico"; s.setAttribute("aria-hidden", "true"); s.innerHTML = render ? render.icon(name, size || 16) : ""; return s; };
  function h(tag, attrs, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : String(v));
    }
    for (const c of children.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
  }
  try {
    const hex = (window.NodusStore.normalizeHex && window.NodusStore.normalizeHex(window.NodusStore.getAccent())) || "#cc2936";
    document.documentElement.style.setProperty("--nd-accent", hex);
    const n = parseInt(hex.slice(1), 16);
    document.documentElement.style.setProperty("--nd-accent-rgb", [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(", "));
  } catch (e) {}
  document.title = t("pick.title");

  const canvases = (args.canvases || []).slice().sort((a, b) => (a.id === args.last ? -1 : b.id === args.last ? 1 : b.modified - a.modified));
  let selected = canvases.length ? canvases[0].id : "__new";
  let query = "";
  const nameInput = h("input", { type: "text", class: "rc-input", placeholder: t("untitledCanvas"), "aria-label": t("pick.newName") });
  const openBox = h("input", { type: "checkbox", class: "rc-switch-input" });
  const list = h("div", { class: "rc-picklist", role: "listbox", "aria-label": t("pick.title") });
  const search = h("input", { type: "search", class: "rc-input", placeholder: t("g.search"), "aria-label": t("g.search") });
  const fold = (s) => (core ? core.fold(s) : String(s || "").toLowerCase());

  function paint() {
    list.textContent = "";
    const q = fold(query.trim());
    const rows = canvases.filter((c) => !q || fold(c.name).includes(q));
    const folderName = (id) => ((args.folders || []).find((f) => f.id === id) || {}).name || "";
    for (const c of rows) {
      const s = c.stats || {};
      list.append(h("button", { type: "button", role: "option", "aria-selected": String(selected === c.id), class: "rc-pickrow" + (selected === c.id ? " rc-on" : ""),
        onclick: () => { selected = c.id; paint(); }, ondblclick: () => { selected = c.id; done(); } },
      ic("canvas", 16),
      h("span", { class: "rc-pickname" }, h("strong", { class: "rc-ellipsis", text: c.name }),
        h("span", { class: "rc-muted rc-small rc-ellipsis", text: [folderName(c.folder), t("st.nElements", { n: s.elements || 0 }), c.id === args.last ? t("pick.last") : ""].filter(Boolean).join(" · ") })),
      selected === c.id ? ic("check", 15) : null));
    }
    if (!rows.length && canvases.length) list.append(h("p", { class: "rc-muted rc-small", text: t("g.noMatch") }));
    list.append(h("button", { type: "button", role: "option", "aria-selected": String(selected === "__new"), class: "rc-pickrow rc-picknew" + (selected === "__new" ? " rc-on" : ""), onclick: () => { selected = "__new"; paint(); nameInput.focus(); } },
      ic("plus", 16), h("span", { class: "rc-pickname" }, h("strong", { text: t("pick.new") }))));
    nameRow.hidden = selected !== "__new";
  }
  function done() {
    if (selected === "__new") args.result = { newName: nameInput.value.trim(), open: openBox.checked };
    else args.result = { canvasId: selected, open: openBox.checked };
    window.close();
  }
  const nameRow = h("label", { class: "rc-field" }, h("span", { class: "rc-label", text: t("pick.newName") }), nameInput);
  search.addEventListener("input", () => { query = search.value; paint(); });
  // Native append() writes "null" for a null argument: drop the optional parts first.
  root.append(...[
    h("div", { class: "rc-pickhead" }, ic("canvas", 20), h("div", {}, h("h1", { text: t("pick.title") }), h("p", { class: "rc-muted rc-small", text: t("pick.count", { n: args.count || 0 }) }))),
    canvases.length > 6 ? search : null,
    list, nameRow,
    h("label", { class: "rc-toggle" }, openBox, h("span", { class: "rc-switch-ui", "aria-hidden": "true" }), h("span", { text: t("pick.open") })),
    h("div", { class: "rc-modal-actions" },
      h("button", { type: "button", class: "rc-btn", onclick: () => { args.result = null; window.close(); } }, t("c.cancel")),
      h("button", { type: "button", class: "rc-btn rc-btn--primary", onclick: done }, t("pick.add")))].filter(Boolean));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { args.result = null; window.close(); }
    else if (e.key === "Enter" && !(e.target && e.target.tagName === "BUTTON")) { e.preventDefault(); done(); }
  });
  paint();
  (canvases.length ? list.querySelector(".rc-on") : nameInput)?.focus();
})();
