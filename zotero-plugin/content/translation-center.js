/* Nodus for Zotero — Translation Center window (translation-center.html).
 * The queue, the engine and the documents live in translation-service.sys.mjs for the whole
 * Zotero session; this window only shows them and asks for actions, so closing it never stops
 * a translation. Its language is always the Nodus one (nodus.lang), never Zotero's.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";
  const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");
  const NS = window.NodusStore;
  const NP = window.NodusProviders;
  const NO = window.NodusOutline;
  const NI = window.NodusIcons;
  let TS, core, strings;
  try {
    TS = NS.importModule("translation-service.sys.mjs").TranslationService;
    core = NS.importModule("translation-core.sys.mjs");
    strings = NS.importModule("translation-strings.sys.mjs");
  } catch (e) {
    Zotero.logError(e);
    document.body.textContent = "Nodus for Zotero: the Translation Center could not load (" + (e && e.message) + ").";
    return;
  }

  // ───────────────────────────── basics
  const $ = (sel, root) => (root || document).querySelector(sel);
  let lang = TS.language();
  let t = strings.translationStrings(lang);
  const ico = (name, size) => (NI ? NI.svg(name, { size: size || 16 }) : "");
  function h(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k === "html") node.innerHTML = v; // static icons only
      else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
      else if (k === "dataset") Object.assign(node.dataset, v);
      else if (v === true) node.setAttribute(k, "");
      else node.setAttribute(k, String(v));
    }
    for (const child of children.flat(Infinity)) {
      if (child == null || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }
  const icon = (name, size) => h("span", { class: "tc-ico", "aria-hidden": "true", html: ico(name, size) });
  const langName = (code) => core.languageName(code, lang);
  // A language inside a sentence: lower case in Spanish ("al inglés").
  const langInline = (code) => (lang === "es" ? langName(code).toLowerCase() : langName(code));
  const fmtDate = (ms) => { try { return new Intl.DateTimeFormat(lang === "es" ? "es-ES" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms)); } catch (e) { return ""; } };
  const fmtDay = (ms) => { try { return new Intl.DateTimeFormat(lang === "es" ? "es-ES" : "en-GB", { dateStyle: "medium" }).format(new Date(ms)); } catch (e) { return ""; } };
  const fmtInt = (n) => Number(n || 0).toLocaleString(lang === "es" ? "es-ES" : "en-US");
  const bytes = (n) => core.formatBytes(n, lang);
  const usd = (n) => core.formatUsd(n, lang);
  // A price per million tokens: always two decimals ($0.10, not $0.100).
  const usdRate = (n) => "$" + Number(n).toLocaleString(lang === "es" ? "es-ES" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const errText = (e) => strings.errorText(t, e);
  const providerLabel = (id) => { const p = NP && NP.byId(id); return p ? p.label : id; };
  const modelKey = (ref) => (ref ? ref.provider + "::" + ref.model : "");
  const parseKey = (key) => { const i = String(key || "").indexOf("::"); return i > 0 ? { provider: key.slice(0, i), model: key.slice(i + 2) } : null; };

  // ───────────────────────────── accent (Settings → General of the sidebar)
  function accentRgb(hex) { const n = parseInt(String(hex).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  const lumOf = (hex) => accentRgb(hex).map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  const mixWhite = (hex, a) => "#" + accentRgb(hex).map((c) => Math.round(c + (255 - c) * a).toString(16).padStart(2, "0")).join("");
  function contrast(a, b) { const [x, y] = [lumOf(a), lumOf(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); }
  function applyAccent() {
    const hex = (NS.normalizeHex && NS.normalizeHex(NS.getAccent && NS.getAccent())) || "#cc2936";
    const root = document.documentElement.style;
    root.setProperty("--nd-accent", hex);
    root.setProperty("--nd-accent-rgb", accentRgb(hex).join(", "));
    const L = lumOf(hex);
    root.setProperty("--nd-on-accent", 1.05 / (L + 0.05) >= (L + 0.05) / 0.05 ? "#ffffff" : "#111827");
    let dark = mixWhite(hex, 0.85);
    for (let a = 0; a <= 0.85; a += 0.05) { const c = mixWhite(hex, a); if (contrast(c, "#1c1c22") >= 4.5) { dark = c; break; } }
    root.setProperty("--nd-accent-dark-text", dark);
    const shades = hex === "#7c3aed" ? ["#ddd6fe", "#a78bfa", "#8b5cf6"] : [mixWhite(hex, 0.78), mixWhite(hex, 0.45), mixWhite(hex, 0.18)];
    const mark = $("#tc-mark");
    if (mark) {
      mark.innerHTML = '<svg width="15" height="15" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="tcg" x1="14" y1="10" x2="50" y2="54" gradientUnits="userSpaceOnUse">'
        + '<stop offset="0" stop-color="' + shades[0] + '"/><stop offset="0.45" stop-color="' + shades[1] + '"/><stop offset="1" stop-color="' + hex + '"/></linearGradient></defs>'
        + '<path d="M18 48V16L46 48V16" fill="none" stroke="url(#tcg)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>'
        + '<circle cx="18" cy="16" r="6.5" fill="' + shades[0] + '"/><circle cx="18" cy="48" r="6.5" fill="' + shades[1] + '"/><circle cx="46" cy="48" r="6.5" fill="' + shades[2] + '"/><circle cx="46" cy="16" r="6.5" fill="' + hex + '"/></svg>';
    }
  }

  // ───────────────────────────── toast and modals
  let toastTimer = null;
  function toast(text, bad) {
    const el = $("#tc-toast");
    el.textContent = text;
    el.className = "tc-toast" + (bad ? " tc-toast--bad" : "");
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, bad ? 6500 : 3200);
  }
  // A modal with a title, a body and buttons [{label, value, kind}]; resolves with the value.
  function modal({ title, body, buttons, wide, onOpen }) {
    return new Promise((resolve) => {
      const root = $("#tc-modal-root");
      const previous = document.activeElement;
      let done = false;
      const close = (value) => {
        if (done) return; done = true;
        back.remove(); document.removeEventListener("keydown", onKey, true);
        try { previous && previous.focus(); } catch (e) {}
        resolve(value);
      };
      const onKey = (e) => {
        if (e.key === "Escape") { e.preventDefault(); close(null); }
        if (e.key === "Tab") {
          const f = [...box.querySelectorAll("button, input, select, textarea, a[href]")].filter((n) => !n.disabled && n.offsetParent);
          if (!f.length) return;
          const i = f.indexOf(document.activeElement);
          if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
          else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
        }
      };
      const actions = h("div", { class: "tc-modal-actions" }, (buttons || [{ label: t("c.close"), value: true }]).map((b) =>
        h("button", { type: "button", class: "tc-btn" + (b.kind ? " tc-btn--" + b.kind : ""), onclick: () => close(typeof b.value === "function" ? b.value() : b.value) }, b.label)));
      const box = h("div", { class: "tc-modal" + (wide ? " tc-modal--wide" : ""), role: "dialog", "aria-modal": "true", "aria-label": title },
        h("h2", { text: title }), body, actions);
      const back = h("div", { class: "tc-modal-back", onmousedown: (e) => { if (e.target === back) close(null); } }, box);
      root.append(back);
      document.addEventListener("keydown", onKey, true);
      if (onOpen) onOpen(box, close);
      const focus = box.querySelector("input, select") || actions.lastElementChild;
      if (focus) focus.focus();
    });
  }
  const confirmModal = (title, text, okLabel, danger, extra) => modal({
    title, body: h("div", { class: "tc-section" }, h("p", { text }), extra || null),
    buttons: [{ label: t("c.cancel"), value: false }, { label: okLabel, value: true, kind: danger ? "danger-solid" : "primary" }],
  });
  async function attempt(fn, okText) {
    try { const r = await fn(); if (okText) toast(okText); return r; } catch (e) { Zotero.logError(e); toast(errText(e), true); return undefined; }
  }
  // A small menu under a button.
  let openMenu = null;
  function closeMenu() { if (openMenu) { openMenu.remove(); openMenu = null; } }
  function showMenu(anchor, items) {
    closeMenu();
    const menu = h("div", { class: "tc-menu", role: "menu" }, items.map((it) => it === "-" ? h("hr") :
      h("button", { type: "button", role: "menuitem", class: it.bad ? "tc-bad" : "", disabled: it.disabled || null, onclick: () => { closeMenu(); it.run(); } }, icon(it.icon), h("span", { class: "tc-ellipsis", text: it.label }))));
    document.body.append(menu);
    const r = anchor.getBoundingClientRect();
    const w = menu.offsetWidth, hgt = menu.offsetHeight;
    menu.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + "px";
    menu.style.top = (r.bottom + 4 + hgt > window.innerHeight ? Math.max(8, r.top - hgt - 4) : r.bottom + 4) + "px";
    openMenu = menu;
    const first = menu.querySelector("button:not(:disabled)"); if (first) first.focus();
  }
  document.addEventListener("mousedown", (e) => { if (openMenu && !openMenu.contains(e.target)) closeMenu(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && openMenu) { closeMenu(); } });

  // ───────────────────────────── dropdowns
  // This is a top-level chrome window. The sidebar's <select>s get their popup from Zotero's
  // main window, but nothing draws it here: the options were painted over the page. Every
  // <select> keeps its element (value, options, change events) behind a button that opens
  // this list, which looks like the sidebar's pickers (makePicker in sidebar.js). An
  // <option> may carry data-sub (a second line) and data-price; a <select> data-search="on"
  // or "off" forces the search box, which long lists get anyway.
  const selectValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
  const selectIndex = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "selectedIndex");
  const SEARCH_FROM = 9;
  const fold = (text) => String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase();
  let openList = null;
  function closeList(refocus) {
    if (!openList) return;
    const { pop, button } = openList;
    openList = null;
    pop.remove();
    button.setAttribute("aria-expanded", "false");
    if (refocus && button.isConnected) button.focus();
  }
  function chooseOption(sel, index) {
    if (index < 0 || index === selectIndex.get.call(sel)) return;
    selectIndex.set.call(sel, index);
    sel._ndSync();
    sel.dispatchEvent(new Event("input", { bubbles: true }));
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function openSelect(sel, button) {
    closeMenu();
    closeList(false);
    const current = selectIndex.get.call(sel);
    // [{ heading } | { opt }] in document order.
    const entries = [];
    for (const child of sel.children) {
      if (child.tagName === "OPTGROUP") {
        const opts = [...child.children].filter((o) => o.tagName === "OPTION" && !o.hidden);
        // A second line naming the group already (the provider of a model) replaces the heading.
        if (opts.length && !opts.every((o) => o.dataset.sub)) entries.push({ heading: child.label });
        for (const opt of opts) entries.push({ opt });
      } else if (child.tagName === "OPTION" && !child.hidden) entries.push({ opt: child });
    }
    const count = entries.filter((e) => e.opt).length;
    if (!count) return;
    const searchable = sel.dataset.search === "on" || (sel.dataset.search !== "off" && count >= SEARCH_FROM);
    const pop = h("div", { class: "tc-dd-menu" });
    let search = null;
    if (searchable) {
      search = h("input", { type: "search", placeholder: sel.dataset.searchPlaceholder || t("dd.search") });
      search.setAttribute("aria-label", search.placeholder);
      pop.append(h("div", { class: "tc-dd-search" }, search));
    }
    const list = h("div", { class: "tc-dd-items", role: "listbox" });
    pop.append(list);
    const rows = () => [...list.querySelectorAll(".tc-dd-item:not(:disabled)")];
    const render = () => {
      list.textContent = "";
      const words = search ? fold(search.value).split(/\s+/).filter(Boolean) : [];
      const hit = (opt) => !words.length || words.every((w) => fold(opt.textContent + " " + (opt.dataset.sub || "") + " " + (opt.dataset.keywords || "")).includes(w));
      let heading = null, shown = 0;
      for (const e of entries) {
        if (e.heading != null) { heading = e.heading; continue; }
        if (!hit(e.opt)) continue;
        if (heading != null) { list.append(h("div", { class: "tc-dd-group", role: "presentation", text: heading })); heading = null; }
        const opt = e.opt, selected = opt.index === current;
        const sub = opt.dataset.sub || opt.dataset.price
          ? h("span", { class: "tc-dd-item-sub" }, opt.dataset.sub || "", opt.dataset.price ? h("span", { class: "tc-dd-price", text: (opt.dataset.sub ? " · " : "") + opt.dataset.price }) : null)
          : null;
        list.append(h("button", {
          type: "button", role: "option", class: "tc-dd-item" + (selected ? " tc-dd-item--sel" : ""), "aria-selected": selected ? "true" : "false", disabled: opt.disabled || null,
          onclick: () => { closeList(true); chooseOption(sel, opt.index); },
        }, h("span", { class: "tc-dd-item-txt" }, h("span", { class: "tc-dd-item-title", text: opt.textContent }), sub),
          h("span", { class: "tc-dd-check", "aria-hidden": "true", html: selected ? ico("check", 14) : "" })));
        shown++;
      }
      if (!shown) list.append(h("div", { class: "tc-dd-empty", text: t("dd.noMatch") }));
    };
    render();
    document.body.append(pop);
    const r = button.getBoundingClientRect();
    const width = Math.min(window.innerWidth - 16, Math.max(r.width, 260));
    pop.style.width = width + "px";
    const below = window.innerHeight - r.bottom - 12, above = r.top - 12;
    const down = below >= Math.min(pop.scrollHeight, 280) || below >= above;
    pop.style.maxHeight = Math.max(140, Math.min(420, down ? below : above)) + "px";
    const hgt = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(window.innerWidth - width - 8, r.left)) + "px";
    pop.style.top = (down ? r.bottom + 4 : Math.max(8, r.top - hgt - 4)) + "px";
    openList = { pop, button, sel };
    button.setAttribute("aria-expanded", "true");
    const chosen = list.querySelector(".tc-dd-item--sel");
    if (chosen) chosen.scrollIntoView({ block: "nearest" });
    if (search) search.focus();
    else (chosen && !chosen.disabled ? chosen : rows()[0] || button).focus();
    const move = (from, step) => {
      const all = rows();
      if (!all.length) return;
      const at = all.indexOf(from);
      if (at === 0 && step < 0 && search) { search.focus(); return; }
      const next = at < 0 ? all[step > 0 ? 0 : all.length - 1] : all[Math.max(0, Math.min(all.length - 1, at + step))];
      next.focus();
      next.scrollIntoView({ block: "nearest" });
    };
    if (search) {
      search.addEventListener("input", render);
      search.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); move(null, 1); }
        else if (e.key === "Enter") { e.preventDefault(); const first = rows()[0]; if (first) first.click(); }
      });
    }
    pop.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeList(true); return; }
      if (e.key === "Tab") { closeList(false); return; }
      if (e.target === search) return;
      if (e.key === "ArrowDown") { e.preventDefault(); move(e.target, 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); move(e.target, -1); }
      else if (e.key === "Home" || e.key === "PageUp") { e.preventDefault(); const all = rows(); if (all[0]) all[0].focus(); }
      else if (e.key === "End" || e.key === "PageDown") { e.preventDefault(); const all = rows(); if (all.length) all[all.length - 1].focus(); }
      else if (e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (search) { search.focus(); return; } // typing goes to the search box
        const all = rows(), at = all.indexOf(e.target), k = fold(e.key);
        const next = [...all.slice(at + 1), ...all.slice(0, at + 1)].find((i) => fold(i.textContent.trim()).startsWith(k));
        if (next) { e.preventDefault(); next.focus(); next.scrollIntoView({ block: "nearest" }); }
      }
    });
  }
  function enhanceSelect(sel) {
    if (sel._ndSync || !sel.isConnected || sel.multiple || sel.size > 1) return;
    const label = h("span", { class: "tc-dd-label" });
    const button = h("button", { type: "button", class: (sel.className + " tc-dd").trim(), "aria-haspopup": "listbox", "aria-expanded": "false" },
      label, h("span", { class: "tc-dd-chevron", "aria-hidden": "true", html: ico("chevron", 13) }));
    sel._ndSync = () => {
      const opt = sel.options[selectIndex.get.call(sel)];
      label.textContent = opt ? opt.textContent : "—";
      button.disabled = sel.disabled;
      for (const a of ["title", "aria-label"]) { if (sel.hasAttribute(a)) button.setAttribute(a, sel.getAttribute(a)); }
      const named = sel.id && document.querySelector('label[for="' + CSS.escape(sel.id) + '"]');
      if (named && !sel.hasAttribute("aria-label")) button.setAttribute("aria-label", named.textContent + ": " + label.textContent);
    };
    // Code that sets .value or .selectedIndex directly fires no event: keep the button in step.
    Object.defineProperty(sel, "value", { configurable: true, get() { return selectValue.get.call(sel); }, set(v) { selectValue.set.call(sel, v); sel._ndSync(); } });
    Object.defineProperty(sel, "selectedIndex", { configurable: true, get() { return selectIndex.get.call(sel); }, set(v) { selectIndex.set.call(sel, v); sel._ndSync(); } });
    sel.classList.add("tc-dd-native");
    sel.tabIndex = -1;
    sel.setAttribute("aria-hidden", "true");
    sel.after(button);
    button.addEventListener("click", () => { if (openList && openList.sel === sel) closeList(true); else openSelect(sel, button); });
    button.addEventListener("keydown", (e) => {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); openSelect(sel, button); }
    });
    sel.addEventListener("focus", () => button.focus()); // a <label for> focuses the <select>
    new MutationObserver(() => sel._ndSync()).observe(sel, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["disabled", "selected", "label", "title", "aria-label"] });
    sel._ndSync();
  }
  new MutationObserver((records) => {
    if (openList && !openList.button.isConnected) closeList(false);
    for (const rec of records) {
      for (const n of rec.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.tagName === "SELECT") enhanceSelect(n);
        else for (const s of n.querySelectorAll("select")) enhanceSelect(s);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
  for (const s of document.querySelectorAll("select")) enhanceSelect(s);
  document.addEventListener("mousedown", (e) => { if (openList && !openList.pop.contains(e.target) && !openList.button.contains(e.target)) closeList(false); });
  document.addEventListener("scroll", (e) => { if (openList && !openList.pop.contains(e.target)) closeList(false); }, true);
  window.addEventListener("resize", () => closeList(false));
  window.addEventListener("blur", () => closeList(false));

  // ───────────────────────────── state
  const settings0 = TS.settings();
  const state = {
    tab: "translate",
    docs: [],
    langIn: settings0.sourceLang,
    langOut: settings0.targetLang,
    model: "",
    format: settings0.format,
    scope: "all",
    pagesText: "",
    section: -1,
    outline: null,
    terminology: settings0.terminology,
    autoAttach: settings0.autoAttach,
    keys: new Map(),
    engine: null,
    jobs: TS.jobs(),
    documents: [],
    documentsLoaded: false,
    filters: { query: "", lang: "", format: "", link: "" },
    openErrors: new Set(),
    storage: null,
  };

  // ───────────────────────────── models (starred models of Standalone mode)
  function modelOptions() {
    const seen = new Set();
    const list = [];
    const add = (ref) => {
      if (!ref || !ref.provider || !ref.model) return;
      const def = NP && NP.byId(ref.provider);
      if (!def) return;
      const key = modelKey(ref);
      if (seen.has(key)) return;
      seen.add(key);
      list.push({ ...ref, key, subscription: !!def.subscription, local: !!def.local, needsKey: !!def.needsKey });
    };
    const preferred = TS.settings().model;
    if (preferred) add(preferred);
    for (const ref of NS.getPinned() || []) add(ref);
    add(NS.getModel && NS.getModel("standalone"));
    return list;
  }
  function pricingFor(ref) {
    if (!ref) return null;
    if (core.isLocalProvider(ref.provider)) return { local: true };
    try { const p = NS.getModelPrices(ref.provider)[ref.model]; return p && typeof p === "object" ? p : null; } catch (e) { return null; }
  }
  async function hasKey(provider) {
    if (state.keys.has(provider)) return state.keys.get(provider);
    let ok = false;
    try { ok = !!(await NS.getKey(provider)); } catch (e) {}
    state.keys.set(provider, ok);
    return ok;
  }

  // ───────────────────────────── selection → documents
  const isEpub = (doc) => doc?.sourceType === "epub";
  const selectedFormat = (doc) => isEpub(doc) ? "mono" : state.format;
  const translatableAttachment = (item) => item?.isAttachment() && ["application/pdf", "application/epub+zip"].includes(item.attachmentContentType);
  async function attachmentFor(item) {
    if (!item) return null;
    if (item.isAttachment()) return translatableAttachment(item) ? item : null;
    if (!item.isRegularItem()) return null;
    const best = await item.getBestAttachment().catch(() => null);
    if (translatableAttachment(best)) return best;
    return item.getAttachments().map((id) => Zotero.Items.get(id)).find(translatableAttachment) || null;
  }
  async function addItems(itemIDs, replace) {
    const ids = [...new Set((itemIDs || []).map(Number).filter((n) => n > 0))];
    if (replace) state.docs = [];
    for (const id of ids) {
      const item = await Zotero.Items.getAsync(id).catch(() => null);
      if (!item) continue;
      const att = await attachmentFor(item);
      const parent = item.isAttachment() ? item.parentItem : item;
      const title = (parent && parent.getDisplayTitle()) || (att && att.getDisplayTitle()) || item.getDisplayTitle();
      if (att && state.docs.some((d) => d.attachmentID === att.id)) continue;
      if (!att && state.docs.some((d) => d.itemID === item.id)) continue;
      const doc = {
        itemID: parent ? parent.id : item.id, attachmentID: att ? att.id : 0, libraryID: (att || item).libraryID,
        itemKey: parent ? parent.key : "", attachmentKey: att ? att.key : "", title, info: null, inspecting: !!att, error: att ? null : "noPdf",
        sourceType: att?.attachmentContentType === "application/epub+zip" ? "epub" : "pdf",
      };
      state.docs.push(doc);
      if (att) inspectDoc(doc);
    }
    state.section = -1; state.outline = null;
    if (state.docs.length !== 1 && state.scope !== "all") state.scope = "all";
    if (state.docs.length === 1) loadOutline(state.docs[0]);
    renderTranslate();
  }
  async function inspectDoc(doc) {
    doc.inspecting = true;
    try { doc.info = await TS.inspect(doc.attachmentID); doc.error = null; }
    catch (e) { doc.error = String((e && e.message) || e).split(":")[0]; }
    doc.inspecting = false;
    if (state.docs.includes(doc)) {
      if (state.docs.length === 1) loadOutline(doc);
      renderTranslate();
    }
  }
  async function loadOutline(doc) {
    let entries = [];
    if (!isEpub(doc)) try {
      const saved = await NO.store({ IOUtils, PathUtils }).load({ libraryID: doc.libraryID, attachmentKey: doc.attachmentKey });
      if (saved && saved.entries && saved.entries.length) entries = saved.entries.map((e) => ({ title: e.title, level: Number(e.level) || 0, pageIndex: Number(e.pageIndex) || 0 }));
    } catch (e) {}
    if (!entries.length && doc.info && Array.isArray(doc.info.toc)) entries = doc.info.toc.map((e) => ({ title: e.title, level: Math.max(0, (Number(e.level) || 1) - 1), pageIndex: Number(e.pageIndex) || 0 }));
    if (state.docs[0] !== doc) return;
    state.outline = entries;
    renderTranslate();
  }
  function readerOrSelection() {
    const win = Zotero.getMainWindow();
    if (!win) return [];
    try {
      if (win.Zotero_Tabs && win.Zotero_Tabs.selectedType === "reader") {
        const reader = Zotero.Reader.getByTabID(win.Zotero_Tabs.selectedID);
        if (reader && reader.itemID) return [reader.itemID];
      }
    } catch (e) {}
    try { return win.ZoteroPane.getSelectedItems().map((i) => i.id); } catch (e) { return []; }
  }

  // ───────────────────────────── the Translate tab
  function effectiveLangIn(doc) {
    if (state.langIn !== "auto") return state.langIn;
    const d = doc && doc.info && doc.info.detected;
    return d && d.code ? d.code : "";
  }
  function selectedPages(doc) {
    if (state.docs.length !== 1 || state.scope === "all") return { ok: true, spec: "", list: null, label: "" };
    const total = doc && doc.info ? doc.info.pages : 0;
    if (state.scope === "pages") {
      const r = core.parsePageRange(state.pagesText, total);
      return r.ok ? { ok: true, spec: r.spec, list: r.pages, label: isEpub(doc) ? t("scope.epubRange", { range: r.spec }) : "pp. " + r.spec } : { ok: false, error: r.error, max: r.max };
    }
    if (state.scope === "section") {
      if (!state.outline || state.section < 0 || !state.outline[state.section]) return { ok: false, error: "section" };
      const range = NO.entryRange(state.outline, state.section, total);
      const spec = core.sectionPages(range.startPage, range.endPage);
      const r = core.parsePageRange(spec, total);
      return r.ok ? { ok: true, spec: r.spec, list: r.pages, label: state.outline[state.section].title } : { ok: false, error: r.error };
    }
    return { ok: true, spec: "", list: null, label: "" };
  }
  // What estimateTokens needs about one document (or the pages chosen in it).
  function estimateInputs(doc, sel, langIn) {
    const list = sel.list;
    return {
      sourceType: doc.sourceType,
      chars: core.pageValues(doc.info.chars, list), blocks: core.pageValues(doc.info.blocks, list),
      pages: list ? list.length : doc.info.pages, langIn: langIn || "en", langOut: state.langOut, terminology: state.terminology,
    };
  }
  // The estimate of one document with what earlier jobs taught about this model.
  function docEstimate(inputs, ref, pricing) {
    const calibration = inputs.sourceType !== "epub" && ref && TS.calibrationFor ? TS.calibrationFor(ref.provider, ref.model) : null;
    const tokens = inputs.sourceType === "epub" ? core.estimateEpubTokens(inputs) : core.calibrate(core.estimateTokens(inputs), calibration);
    return { tokens, cost: core.estimateCost(tokens.input || tokens.output ? tokens : null, pricing) };
  }
  function estimate() {
    const ref = parseKey(state.model);
    const pricing = pricingFor(ref);
    const settings = TS.settings();
    let input = 0, output = 0, requests = 0, reasoning = 0, cachedInput = 0, pages = 0, approx = false, known = 0, reused = 0, usd = 0, priced = true;
    let learned = 0, reasoningKnown = false;
    for (const doc of state.docs) {
      if (!doc.info) continue;
      known++;
      if (doc.info.approximate) approx = true;
      const sel = selectedPages(doc);
      if (!sel.ok) continue;
      const list = sel.list;
      pages += list ? list.length : doc.info.pages;
      // A translation of the same pages, languages and model in another format comes from the cache.
      if (settings.reuse && doc.existing && doc.existing.otherFormat.some((d) => d.provider === (ref && ref.provider) && d.model === (ref && ref.model))) { reused++; continue; }
      const one = docEstimate(estimateInputs(doc, sel, effectiveLangIn(doc)), ref, pricing);
      input += one.tokens.input; output += one.tokens.output; requests += one.tokens.requests;
      reasoning += one.tokens.reasoning; cachedInput += one.tokens.cachedInput;
      learned = one.tokens.learned; reasoningKnown = one.tokens.reasoningKnown;
      if (one.cost && Number.isFinite(one.cost.usd)) usd += one.cost.usd; else priced = false;
    }
    const tokens = { input, output, requests, reasoning, cachedInput };
    // Only a provider that publishes its prices gets a cost (a local model costs nothing).
    let cost = null;
    if (input || output) {
      const sample = core.estimateCost(tokens, pricing);
      if (sample && (sample.local || sample.free)) cost = sample;
      else if (sample && priced) cost = { usd, max: pricing && pricing.maxMultiplier ? usd * pricing.maxMultiplier : null };
    }
    return { tokens, cost, pages, approx, known, reused, pricing, learned, reasoningKnown };
  }
  async function refreshExisting() {
    let changed = false;
    for (const doc of state.docs) {
      if (!doc.attachmentKey) continue;
      const spec = { libraryID: doc.libraryID, attachmentKey: doc.attachmentKey, langOut: state.langOut, format: selectedFormat(doc), pages: selectedPages(doc).spec || "" };
      const existing = await TS.existingFor(spec).catch(() => null);
      const pending = TS.pendingDuplicate(spec);
      const sig = JSON.stringify([existing && existing.sameFormat.length, existing && existing.otherFormat.length, !!pending]);
      if (doc._sig !== sig) { doc._sig = sig; changed = true; }
      doc.existing = existing; doc.pending = pending;
    }
    return changed;
  }
  let existingTimer = null;
  function scheduleExisting() {
    clearTimeout(existingTimer);
    existingTimer = setTimeout(async () => { if (await refreshExisting()) renderTranslate(); }, 120);
  }

  function formatArt(format) {
    const page = (accent) => h("div", { class: "tc-page" },
      h("i", { class: accent ? "tc-a" : "", style: "width:80%" }), h("i", { class: accent ? "tc-a" : "" }), h("i", { class: "tc-img" }),
      h("i", { class: accent ? "tc-a" : "" }), h("i", { class: accent ? "tc-a" : "", style: "width:65%" }));
    if (format === "mono") return h("div", { class: "tc-format-art" }, page(true));
    if (format === "bilingual") return h("div", { class: "tc-format-art" }, page(false), page(true));
    return h("div", { class: "tc-format-art", style: "gap:2px" }, page(false), page(true), page(false));
  }
  // A model as the dropdowns show it: the model, then its provider and price (as in the sidebar).
  function modelPriceShort(price) {
    if (!price) return "";
    if (price.local) return t("est.local");
    if (price.free) return t("est.free");
    if (Number.isFinite(Number(price.inputPerMillion)) && Number.isFinite(Number(price.outputPerMillion))) return usdRate(price.inputPerMillion) + " → " + usdRate(price.outputPerMillion) + " /M";
    return "";
  }
  function modelOption(o) {
    const sub = providerLabel(o.provider) + (o.subscription ? " · Nodus Research" : "");
    return h("option", { value: o.key, disabled: o.subscription || null, text: o.model, "data-sub": sub, "data-price": o.subscription ? null : modelPriceShort(pricingFor(o)) || null, "data-keywords": o.provider });
  }
  function languageSelect(value, withAuto, onChange, autoLabel) {
    const sel = h("select", { class: "tc-select", "data-search-placeholder": t("dd.searchLanguages"), onchange: (e) => onChange(e.target.value) });
    if (withAuto) sel.append(h("option", { value: "auto", text: autoLabel || t("tr.auto") }));
    for (const l of core.sortedLanguages(lang)) sel.append(h("option", { value: l.code, text: langName(l.code) }));
    sel.value = value;
    return sel;
  }
  function docRow(doc) {
    const flags = h("div", { class: "tc-doc-flags" });
    const meta = h("div", { class: "tc-doc-meta" });
    if (doc.inspecting) meta.append(h("span", { text: t("tr.inspecting") }));
    if (doc.info) {
      const n = doc.info.pages;
      meta.append(h("span", { text: isEpub(doc) ? t("tr.epubSections", { n }) : doc.info.approximate ? t("tr.pagesApprox", { n }) : n === 1 ? t("tr.pagesOne") : t("tr.pages", { n }) }));
      if (doc.info.bytes) meta.append(h("span", { text: bytes(doc.info.bytes) }));
      const d = doc.info.detected;
      if (d && d.code) meta.append(h("span", { text: t("tr.detected", { lang: langName(d.code) }) }));
      if (doc.info.scanned) flags.append(h("span", { class: "tc-pill tc-pill--warn", title: t("tr.scanned") }, icon("alert", 12), t("tr.scanned").split(":")[0]));
      else if (doc.info.scannedPages && doc.info.scannedPages.length) flags.append(h("span", { class: "tc-pill tc-pill--warn" }, t("tr.someScanned", { n: doc.info.scannedPages.length })));
    }
    if (isEpub(doc) && doc.info && !doc.info.chars.some(Boolean)) flags.append(h("span", { class: "tc-pill tc-pill--warn", text: t("err.TR_EPUB_EMPTY") }));
    if (doc.error) flags.append(h("span", { class: "tc-pill tc-pill--bad" }, doc.error === "noPdf" ? t("tr.noPdf") : errText(doc.error)));
    if (doc.pending) flags.append(h("span", { class: "tc-pill tc-pill--accent" }, t("tr.inQueue")));
    else if (doc.existing && doc.existing.sameFormat.length) flags.append(h("span", { class: "tc-pill tc-pill--ok" }, icon("check", 12), t("tr.existing", { lang: langInline(state.langOut), format: t("format." + selectedFormat(doc)) })));
    return h("div", { class: "tc-doc" },
      h("div", { class: "tc-doc-icon", html: ico("file", 18) }, h("b", { text: isEpub(doc) ? "EPUB" : "PDF" })),
      h("div", { style: "min-width:0" }, h("div", { class: "tc-doc-title tc-clamp2", title: doc.title, text: doc.title }), meta, flags.childNodes.length ? flags : null),
      h("button", { type: "button", class: "tc-icon-btn tc-icon-btn--bad", title: t("tr.remove"), "aria-label": t("tr.remove"), html: ico("x"),
        onclick: () => { state.docs = state.docs.filter((d) => d !== doc); state.outline = null; state.section = -1; if (state.docs.length === 1) loadOutline(state.docs[0]); if (state.docs.length !== 1) state.scope = "all"; renderTranslate(); } }));
  }
  function engineLine() {
    const e = state.engine;
    if (!e) return h("div", { class: "tc-engine-line" }, t("c.working"));
    if (e.job) return h("div", { class: "tc-engine-line" }, h("span", { class: "tc-pill tc-pill--accent" }, h("span", { class: "tc-dot" }), t("eng.installing")));
    if (!e.supported) return h("div", { class: "tc-engine-line" }, h("span", { class: "tc-pill tc-pill--bad" }, h("span", { class: "tc-dot" }), t("eng.unsupported")));
    if (!e.installed) return h("div", { class: "tc-engine-line" }, h("span", { class: "tc-pill tc-pill--warn" }, h("span", { class: "tc-dot" }), t("eng.missing")),
      h("button", { type: "button", class: "tc-link", onclick: () => selectTab("settings") }, t("tab.settings")));
    return h("div", { class: "tc-engine-line" }, h("span", { class: "tc-pill tc-pill--ok" }, h("span", { class: "tc-dot" }), e.updateAvailable ? t("eng.update") : t("eng.ready")),
      e.babeldoc ? h("span", { text: "BabelDOC " + e.babeldoc }) : null);
  }

  let renderingTranslate = false;
  function renderTranslate() {
    if (renderingTranslate) return;
    renderingTranslate = true;
    try { drawTranslate(); } finally { renderingTranslate = false; }
  }
  function drawTranslate() {
    const panel = $("#tc-panel-translate");
    const keepScroll = $("#tc-main").scrollTop;
    const focusId = document.activeElement && document.activeElement.id;
    const caret = document.activeElement && typeof document.activeElement.selectionStart === "number" ? document.activeElement.selectionStart : null;
    panel.replaceChildren();
    const options = modelOptions();
    if (!state.model || !options.some((o) => o.key === state.model)) {
      const usable = options.find((o) => !o.subscription);
      state.model = usable ? usable.key : "";
    }
    const current = options.find((o) => o.key === state.model) || null;
    const one = state.docs.length === 1 ? state.docs[0] : null;

    // Documents
    const docsSection = h("div", { class: "tc-section" },
      h("div", { class: "tc-label" }, h("span", { class: "tc-grow", text: state.docs.length > 1 ? t("tr.selectedN", { n: state.docs.length }) : t("tr.selectedOne") }),
        h("button", { type: "button", class: "tc-btn tc-btn--ghost", onclick: () => addItems(readerOrSelection(), false) }, icon("plus", 14), t("tr.useSelection"))),
      state.docs.length ? h("div", { class: "tc-docs" }, state.docs.map(docRow))
        : h("div", { class: "tc-note" }, icon("info"), h("span", { text: t("tr.empty") })));

    // Languages
    const detected = one && one.info && one.info.detected && one.info.detected.code ? langName(one.info.detected.code) : "";
    const swap = h("button", { type: "button", class: "tc-icon-btn", title: "⇄", "aria-label": t("tr.source") + " ⇄ " + t("tr.target"), html: ico("shuffle"),
      disabled: state.langIn === "auto" && !(one && one.info && one.info.detected && one.info.detected.code),
      onclick: () => {
        const from = state.langIn === "auto" ? effectiveLangIn(one) : state.langIn;
        if (!from) return;
        state.langIn = state.langOut; state.langOut = from; scheduleExisting(); renderTranslate();
      } });
    const langs = h("div", { class: "tc-section" },
      h("div", { class: "tc-langs" },
        h("label", { class: "tc-section" }, h("span", { class: "tc-label", text: t("tr.source") }),
          languageSelect(state.langIn, true, (v) => { state.langIn = v; renderTranslate(); }, detected ? t("tr.autoWith", { lang: detected }) : t("tr.auto"))),
        swap,
        h("label", { class: "tc-section" }, h("span", { class: "tc-label", text: t("tr.target") }),
          languageSelect(state.langOut, false, (v) => { state.langOut = v; scheduleExisting(); renderTranslate(); }))),
      state.docs.some((d) => effectiveLangIn(d) && effectiveLangIn(d) === state.langOut) ? h("div", { class: "tc-note tc-note--warn" }, icon("alert"), h("span", { text: t("tr.sameLanguage") })) : null);

    // Model
    const modelSel = h("select", { class: "tc-select", id: "tc-model", "data-search": "on", "data-search-placeholder": t("dd.searchModels"), onchange: (e) => { state.model = e.target.value; renderTranslate(); } });
    const groups = new Map();
    for (const o of options) {
      if (!groups.has(o.provider)) groups.set(o.provider, h("optgroup", { label: providerLabel(o.provider) }));
      groups.get(o.provider).append(modelOption(o));
    }
    for (const g of groups.values()) modelSel.append(g);
    modelSel.value = state.model;
    const modelNotes = h("div", { class: "tc-section" });
    if (!options.length) modelNotes.append(h("div", { class: "tc-note tc-note--warn" }, icon("alert"), h("span", { text: t("tr.noModels") })));
    else if (current && current.subscription) modelNotes.append(h("div", { class: "tc-note tc-note--warn" }, icon("alert"), h("span", { text: t("tr.subscription", { provider: providerLabel(current.provider) }) })));
    else if (current) {
      if (current.needsKey && state.keys.get(current.provider) === false) modelNotes.append(h("div", { class: "tc-note tc-note--bad" }, icon("key"), h("span", { text: t("tr.noKey", { provider: providerLabel(current.provider) }) })));
      modelNotes.append(current.local
        ? h("div", { class: "tc-note" }, icon("lock"), h("span", { text: t("tr.privacyLocal", { provider: providerLabel(current.provider) }) }))
        : h("div", { class: "tc-note" }, icon("info"), h("span", { text: t("tr.privacyExternal", { provider: providerLabel(current.provider) }) })));
      if (current.needsKey && !state.keys.has(current.provider)) hasKey(current.provider).then(() => renderTranslate());
    }
    const model = h("div", { class: "tc-section" }, h("label", { class: "tc-label", for: "tc-model", text: t("tr.model") }), modelSel, modelNotes);

    // Format
    const hasPdf = state.docs.some((doc) => doc.attachmentKey && !isEpub(doc));
    const hasEpub = state.docs.some(isEpub);
    const formats = hasEpub && !hasPdf ? h("p", { class: "tc-hint", text: t("tr.epubOutput") }) : h("div", { class: "tc-section" }, h("div", { class: "tc-label", text: t("tr.format") }),
      h("div", { class: "tc-formats", role: "group", "aria-label": t("tr.format") }, core.FORMATS.map((f) =>
        h("button", { type: "button", class: "tc-format", "aria-pressed": String(state.format === f), onclick: () => { state.format = f; scheduleExisting(); renderTranslate(); } },
          formatArt(f), h("b", { text: t("format." + f) }), h("span", { text: t("format." + f + ".d") })))));

    // Scope
    const sel = one ? selectedPages(one) : { ok: true };
    const radio = (value, label, extra, disabled) => h("label", { class: "tc-radio" },
      h("input", { type: "radio", name: "tc-scope", value, checked: state.scope === value || null, disabled: disabled || null,
        onchange: () => { state.scope = value; scheduleExisting(); renderTranslate(); } }),
      h("span", { text: label }), extra ? h("div", { class: "tc-radio-extra" }, extra) : null);
    const rangeCount = (n) => isEpub(one) ? t("tr.epubSections", { n }) : n === 1 ? t("scope.countOne") : t("scope.count", { n });
    let pagesExtra = null, sectionExtra = null;
    if (one && state.scope === "pages") {
      const input = h("input", { class: "tc-input" + (sel.ok ? "" : " tc-input--invalid"), id: "tc-pages", value: state.pagesText, placeholder: t(isEpub(one) ? "scope.epubPh" : "scope.pagesPh"), "aria-invalid": sel.ok ? null : "true",
        oninput: (e) => { state.pagesText = e.target.value; scheduleExisting(); renderTranslate(); } });
      pagesExtra = [input, h("span", { class: "tc-hint", text: sel.ok ? rangeCount(sel.list.length) : t(isEpub(one) && sel.error === "out-of-range" ? "scope.epubOutOfRange" : "range." + sel.error, { max: sel.max }) })];
    }
    if (one && state.scope === "section") {
      if (!state.outline || !state.outline.length) sectionExtra = h("span", { class: "tc-hint", text: t("scope.noSection") });
      else {
        const total = one.info ? one.info.pages : 0;
        const s = h("select", { class: "tc-select", id: "tc-section", onchange: (e) => { state.section = Number(e.target.value); scheduleExisting(); renderTranslate(); } },
          h("option", { value: "-1", text: t("scope.pickSection") }),
          state.outline.map((entry, i) => {
            const r = NO.entryRange(state.outline, i, total);
            return h("option", { value: String(i), text: " ".repeat(Math.min(4, entry.level)) + entry.title + " · " + t(isEpub(one) ? "scope.epubRange" : "scope.sectionPages", { range: core.sectionPages(r.startPage, r.endPage) }) });
          }));
        s.value = String(state.section);
        sectionExtra = [s, sel.ok && sel.list ? h("span", { class: "tc-hint", text: rangeCount(sel.list.length) }) : null];
      }
    }
    const scope = h("div", { class: "tc-section" }, h("div", { class: "tc-label", text: t("tr.scope") }),
      h("div", { class: "tc-scope", role: "radiogroup", "aria-label": t("tr.scope") },
        radio("all", t("scope.all")),
        radio("pages", t(isEpub(one) ? "scope.epubSections" : "scope.pages"), pagesExtra, !one),
        radio("section", t("scope.section"), sectionExtra, !one)),
      !one && state.docs.length > 1 ? h("span", { class: "tc-hint", text: t("scope.onlyOne") }) : null);

    // Options
    const check = (checked, title, desc, onChange) => h("label", { class: "tc-check" },
      h("input", { type: "checkbox", checked: checked || null, onchange: (e) => onChange(e.target.checked) }),
      h("span", null, h("b", { text: title }), h("span", { class: "tc-hint", text: desc })));
    const opts = h("div", { class: "tc-section" },
      check(state.terminology, t("opt.terminology"), t("opt.terminology.d"), (v) => { state.terminology = v; renderTranslate(); }),
      check(state.autoAttach, t("opt.attach"), t("opt.attach.d"), (v) => { state.autoAttach = v; }));

    const form = h("div", { class: "tc-card" }, docsSection, h("div", { class: "tc-section" }, h("div", { class: "tc-sep" })), langs, model, formats, scope, h("div", { class: "tc-section" }, h("div", { class: "tc-sep" })), opts);

    // Aside: estimate and action
    const est = estimate();
    const estBox = h("div", { class: "tc-card tc-estimate" }, h("div", { class: "tc-label", text: t("est.title") }));
    if (!state.docs.length || !est.known) estBox.append(h("div", { class: "tc-hint", text: t("est.unknown") }));
    else {
      let value = "—", note = "";
      if (est.cost && est.cost.local) value = t("est.local");
      else if (est.cost && est.cost.free) value = t("est.free");
      else if (est.cost) { value = usd(est.cost.usd); if (est.cost.max) note = t("est.peak", { max: usd(est.cost.max) }); }
      else if (!est.tokens.input && est.reused) value = usd(0);
      else note = t("est.noPrice");
      estBox.append(h("div", { class: "tc-estimate-value" }, value, " ", h("small", { text: t(hasEpub ? (hasPdf ? "tr.mixedUnits" : "tr.epubSections") : "est.pages", { n: est.pages }) })));
      if (note) estBox.append(h("div", { class: "tc-hint", text: note }));
      if (est.tokens.input) estBox.append(h("div", { class: "tc-hint", text: t("est.tokens", { input: fmtInt(est.tokens.input), output: fmtInt(est.tokens.output), requests: fmtInt(est.tokens.requests) }) }));
      if (est.reused) estBox.append(h("div", { class: "tc-hint", text: t("dup.reuse", { lang: langInline(state.langOut) }) }));
      if (est.tokens.reasoning) estBox.append(h("div", { class: "tc-hint", text: t("est.reasoning", { n: fmtInt(est.tokens.reasoning) }) }));
      if (est.cost && !est.cost.local && !est.cost.free) {
        estBox.append(h("div", { class: "tc-hint", text: est.learned ? t(est.learned === 1 ? "est.learnedOne" : "est.learned", { n: est.learned }) : t("est.firstRun") }));
      }
      estBox.append(h("div", { class: "tc-hint", text: hasEpub ? t("est.epubApprox") : est.approx ? t("est.approx") : t("est.note") }));
    }
    const usable = state.docs.filter((d) => d.attachmentKey && !(d.info && d.info.scanned) && (!isEpub(d) || d.info?.chars?.some(Boolean)) && d.error !== "TR_PDF_ENCRYPTED" && d.error !== "TR_NOT_PDF");
    // A document already in the target language has nothing to translate.
    const translatable = usable.filter((d) => effectiveLangIn(d) !== state.langOut);
    const canQueue = translatable.length && current && !current.subscription && sel.ok && !(current.needsKey && state.keys.get(current.provider) === false);
    const action = h("div", { class: "tc-card", style: "display:grid;gap:10px" },
      usable.length && !translatable.length ? h("div", { class: "tc-note tc-note--warn" }, t("tr.sameLang", { lang: langInline(state.langOut) })) : null,
      h("button", { type: "button", class: "tc-btn tc-btn--primary tc-btn--block", disabled: !canQueue || null, onclick: () => enqueueNow() },
        icon("languages"), translatable.length > 1 ? t("tr.enqueueN", { n: translatable.length }) : t("tr.enqueue")),
      h("div", { class: "tc-engine-line" }, icon("lock", 13), t("tr.original")),
      hasPdf || !hasEpub ? engineLine() : null,
      hasPdf && state.engine && !state.engine.installed && state.engine.supported && !state.engine.job ? h("div", { class: "tc-note tc-note--warn" }, icon("info"), h("span", { text: t("tr.installFirst") })) : null);

    panel.append(h("div", { class: "tc-translate" }, form, h("aside", { class: "tc-aside" }, estBox, action)));
    $("#tc-main").scrollTop = keepScroll;
    if (focusId) {
      const el = document.getElementById(focusId);
      if (el) { el.focus(); if (caret != null && el.setSelectionRange) { try { el.setSelectionRange(caret, caret); } catch (e) {} } }
    }
  }

  async function enqueueNow() {
    const ref = parseKey(state.model);
    if (!ref) return;
    const def = NP.byId(ref.provider);
    if (def && def.needsKey && !(await hasKey(ref.provider))) { renderTranslate(); return; }
    const pricing = pricingFor(ref);
    await refreshExisting();
    const specs = [];
    for (const doc of state.docs) {
      if (!doc.attachmentKey || (doc.info && doc.info.scanned) || (isEpub(doc) && !doc.info?.chars?.some(Boolean))) continue;
      const sel = selectedPages(doc);
      if (!sel.ok) continue;
      const langIn = effectiveLangIn(doc);
      if (langIn === state.langOut) continue;
      let estimate = null, inputs = null;
      if (doc.info) {
        inputs = estimateInputs(doc, sel, langIn);
        const one = docEstimate(inputs, ref, pricing);
        estimate = { input: one.tokens.input, output: one.tokens.output, requests: one.tokens.requests, reasoning: one.tokens.reasoning, usd: one.cost && Number.isFinite(one.cost.usd) ? one.cost.usd : null };
      }
      const spec = {
        libraryID: doc.libraryID, itemKey: doc.itemKey, attachmentKey: doc.attachmentKey, title: doc.title,
        langIn, langInAuto: state.langIn === "auto", langOut: state.langOut, provider: ref.provider, model: ref.model,
        format: selectedFormat(doc), sourceType: doc.sourceType, pages: sel.spec, scopeLabel: sel.label, pageCount: sel.list ? sel.list.length : doc.info ? doc.info.pages : 0,
        terminology: state.terminology, autoAttach: state.autoAttach, pricing, estimate, estimateInputs: inputs,
      };
      if (doc.pending) { toast(t("dup.pending", { title: doc.title })); continue; }
      if (doc.existing && doc.existing.sameFormat.length) {
        const prior = doc.existing.sameFormat[0];
        const choice = await modal({
          title: t("dup.title"),
          body: h("p", { text: t("dup.text", { title: doc.title, lang: langInline(state.langOut), date: fmtDay(prior.createdAt) }) }),
          buttons: [{ label: t("dup.skip"), value: "skip" }, { label: t("dup.open"), value: "open" }, { label: t("dup.again"), value: "again", kind: "primary" }],
        });
        if (choice === "open") { attempt(() => TS.openDocument(prior.id)); continue; }
        if (choice !== "again") continue;
      }
      specs.push(spec);
    }
    if (!specs.length) { if (!state.docs.length) toast(t("tr.nothing")); return; }
    const ids = await attempt(() => TS.enqueue(specs));
    if (!ids || !ids.length) return;
    toast(ids.length === 1 ? t("tr.queuedOne") : t("tr.queuedN", { n: ids.length }));
    selectTab("queue");
  }

  // ───────────────────────────── the Queue tab
  function statusPill(job) {
    const map = { queued: "", running: "tc-pill--accent", done: "tc-pill--ok", failed: "tc-pill--bad", cancelled: "" };
    return h("span", { class: "tc-pill " + (map[job.status] || "") }, h("span", { class: "tc-dot" }), job.status === "queued" && job.recovered ? t("st.recovered") : t("st." + job.status));
  }
  function phaseIndex(phase) { return { analysis: 0, translation: 1, reconstruction: 2, saving: 3 }[phase] ?? -1; }
  function jobView(job, index, pendingIds) {
    const p = job.progress || {};
    const running = job.status === "running";
    const queued = job.status === "queued";
    const head = h("div", { class: "tc-job-head" },
      h("div", { style: "min-width:0" },
        h("div", { class: "tc-row" }, statusPill(job), h("span", { class: "tc-job-title tc-ellipsis", title: job.title, text: job.title, style: "flex:1 1 0" })),
        h("div", { class: "tc-job-meta" },
          h("span", null, icon("languages", 12), (job.langIn ? langName(job.langIn) : t("tr.auto")) + " → " + langName(job.langOut)),
          h("span", null, icon("bot", 12), h("span", { class: "tc-ellipsis", text: providerLabel(job.provider) + " · " + job.model })),
          h("span", null, icon("file", 12), t("format." + job.format) + (job.scopeLabel ? " · " + job.scopeLabel : job.pageCount ? " · " + t(isEpub(job) ? "tr.epubSections" : "est.pages", { n: job.pageCount }) : "")),
          h("span", { text: t("q.created", { date: fmtDate(job.createdAt) }) }))),
      h("div", { class: "tc-job-actions" },
        queued ? [
          h("button", { type: "button", class: "tc-icon-btn", title: t("q.top"), "aria-label": t("q.top"), disabled: pendingIds[0] === job.id || null, html: ico("level-up"), onclick: () => TS.move(job.id, "top") }),
          h("button", { type: "button", class: "tc-icon-btn", title: t("q.up"), "aria-label": t("q.up"), disabled: pendingIds[0] === job.id || null, html: '<span style="display:block;transform:rotate(180deg)">' + ico("chevron") + "</span>", onclick: () => TS.move(job.id, "up") }),
          h("button", { type: "button", class: "tc-icon-btn", title: t("q.down"), "aria-label": t("q.down"), disabled: pendingIds[pendingIds.length - 1] === job.id || null, html: ico("chevron"), onclick: () => TS.move(job.id, "down") }),
        ] : null,
        running || queued ? h("button", { type: "button", class: "tc-icon-btn tc-icon-btn--bad", title: t("q.cancel"), "aria-label": t("q.cancel"), html: ico("square"),
          onclick: async () => { if (await confirmModal(t("q.cancel"), t("q.cancelConfirm", { title: job.title }), t("q.cancel"), true)) TS.cancel(job.id); } }) : null,
        job.status === "failed" || job.status === "cancelled" ? h("button", { type: "button", class: "tc-btn", onclick: () => TS.retry(job.id) }, icon("refresh", 14), t("q.retry")) : null,
        job.status === "done" && job.documentId ? h("button", { type: "button", class: "tc-btn", onclick: () => attempt(() => TS.openDocument(job.documentId)) }, icon("external", 14), t("q.open")) : null,
        !running && !queued ? h("button", { type: "button", class: "tc-icon-btn", title: t("q.remove"), "aria-label": t("q.remove"), html: ico("x"), onclick: () => TS.remove(job.id) }) : null));

    const body = [];
    if (running || (queued && p.overall)) {
      const pi = phaseIndex(p.phase);
      const overall = Math.max(0, Math.min(100, Number(p.overall) || 0));
      const bar = h("div", { class: "tc-progress" + (p.phase === "preparing" && !overall ? " tc-progress--indeterminate" : ""), role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(overall)) }, h("i", { style: "width:" + overall + "%" }));
      const unit = p.unit && p.total ? t("unit." + p.unit, { current: fmtInt(p.current), total: fmtInt(p.total) }) : "";
      const eta = core.remainingSeconds(p);
      body.push(h("div", { class: "tc-job-progress" },
        h("div", { class: "tc-job-line" },
          h("span", null, h("b", { text: t("ph." + (p.phase || "preparing")) }), unit ? " · " + unit : "", p.parts > 1 ? " · " + t("q.part", { part: p.part, parts: p.parts }) : ""),
          h("span", null, h("b", { text: Math.round(overall) + "%" }), eta != null ? " · " + t("q.eta", { time: core.formatDuration(eta) }) : p.elapsed ? " · " + t("q.elapsed", { time: core.formatDuration(p.elapsed) }) : "")),
        bar,
        h("div", { class: "tc-steps" }, ["analysis", "translation", "reconstruction"].map((step, i) => {
          const done = pi > i, active = pi === i;
          const local = done ? 100 : active && p.total ? Math.min(100, 100 * (Number(p.current) || 0) / p.total) : 0;
          return h("div", { class: "tc-step" + (active ? " tc-step--active" : done ? " tc-step--done" : "") },
            h("span", null, done ? "✓ " : "", t("step." + step)),
            h("div", { class: "tc-progress" }, h("i", { style: "width:" + local + "%" })));
        }))));
    }
    if (job.usage || job.status === "done") {
      const u = job.usage || {};
      const bits = [];
      if (u.total) bits.push(t("q.tokens", { n: fmtInt(u.total) }));
      if (u.cacheHits) bits.push(t("q.cacheHits", { n: fmtInt(u.cacheHits) }));
      if (job.cost != null && Number.isFinite(Number(job.cost))) {
        const planned = job.estimate && Number(job.estimate.usd) > 0 ? Number(job.estimate.usd) : 0;
        bits.push(planned ? t("q.costVs", { cost: usd(job.cost), estimate: usd(planned) }) : usd(job.cost));
      }
      if (job.status === "done" && job.seconds) bits.push(t("q.took", { time: core.formatDuration(job.seconds) }));
      if (bits.length) body.push(h("div", { class: "tc-job-line" }, h("span", { text: bits.join(" · ") })));
    }
    if (job.reasoning) body.push(h("div", { class: "tc-job-line tc-hint" }, h("span", { text: t("q.reasoning") })));
    if (job.status === "failed" && job.error) {
      const open = state.openErrors.has(job.id);
      body.push(h("div", { class: "tc-error" },
        h("div", { class: "tc-row tc-row--between" }, h("b", { text: errText(job.error) }),
          job.error.message ? h("button", { type: "button", class: "tc-link", onclick: () => { if (open) state.openErrors.delete(job.id); else state.openErrors.add(job.id); renderQueue(); } }, open ? t("q.hideError") : t("q.error")) : null),
        open && job.error.message ? h("code", { text: job.error.code + "\n" + job.error.message }) : null));
    }
    return h("div", { class: "tc-card tc-job" + (job.status === "done" ? " tc-job--done" : ""), dataset: { id: job.id } }, head, body);
  }
  function renderQueue() {
    const panel = $("#tc-panel-queue");
    const jobs = state.jobs;
    const running = jobs.filter((j) => j.status === "running").length;
    const queued = jobs.filter((j) => j.status === "queued").length;
    const pendingIds = jobs.filter((j) => j.status === "queued").map((j) => j.id);
    const settings = TS.settings();
    const keep = $("#tc-main").scrollTop;
    panel.replaceChildren();
    panel.append(h("div", { class: "tc-toolbar" },
      h("h2", { text: t("q.title") }),
      h("span", { class: "tc-pill", text: t("q.summary", { running, queued }) }),
      h("span", { class: "tc-pill", text: t("q.concurrency", { n: settings.concurrency }) }),
      h("span", { class: "tc-grow" }),
      h("button", { type: "button", class: "tc-btn", disabled: !jobs.some((j) => core.FINISHED.has(j.status)) || null, onclick: () => TS.clearFinished() }, icon("trash", 14), t("q.clearFinished"))));
    const e = state.engine;
    if (e && queued && !running && jobs.some((job) => job.status === "queued" && !isEpub(job))) {
      if (e.job) panel.append(h("div", { class: "tc-note tc-note--accent", style: "margin-bottom:12px" }, icon("hourglass"), h("span", { text: t("q.installing") })));
      else if (!e.installed) panel.append(h("div", { class: "tc-note tc-note--warn", style: "margin-bottom:12px" }, icon("alert"),
        h("span", null, t("q.engineMissing"), " ", h("button", { type: "button", class: "tc-link", onclick: () => selectTab("settings") }, t("tab.settings")))));
    }
    if (!jobs.length) {
      panel.append(h("div", { class: "tc-empty" }, h("span", { class: "tc-tile", html: ico("languages", 22) }), h("p", { text: t("q.empty") }),
        h("button", { type: "button", class: "tc-btn", onclick: () => selectTab("translate") }, t("tab.translate"))));
    } else {
      const order = (j) => (j.status === "running" ? 0 : j.status === "queued" ? 1 : 2);
      const list = jobs.map((j, i) => [j, i]).sort((a, b) => order(a[0]) - order(b[0]) || (order(a[0]) === 2 ? (Number(b[0].finishedAt) || 0) - (Number(a[0].finishedAt) || 0) : a[1] - b[1]));
      panel.append(h("div", { class: "tc-jobs" }, list.map(([j, i]) => jobView(j, i, pendingIds))));
    }
    panel.append(h("p", { class: "tc-hint", style: "margin-top:14px;text-align:center", text: t("q.background") }));
    $("#tc-main").scrollTop = keep;
  }
  // Progress lines arrive several times a second: only the running cards change in place,
  // so the bars move smoothly and nothing else is rebuilt.
  function patchRunning() {
    const panel = $("#tc-panel-queue");
    const pendingIds = state.jobs.filter((j) => j.status === "queued").map((j) => j.id);
    for (const job of state.jobs) {
      if (job.status !== "running") continue;
      const old = panel.querySelector('.tc-job[data-id="' + CSS.escape(job.id) + '"]');
      if (!old) return false;
      const fresh = jobView(job, 0, pendingIds);
      // Keep the bar elements so their widths animate.
      const oldBars = old.querySelectorAll(".tc-progress > i");
      const newBars = fresh.querySelectorAll(".tc-progress > i");
      if (oldBars.length === newBars.length) {
        newBars.forEach((bar, i) => { oldBars[i].style.width = bar.style.width; });
        const oldLines = old.querySelectorAll(".tc-job-line, .tc-step > span");
        const newLines = fresh.querySelectorAll(".tc-job-line, .tc-step > span");
        if (oldLines.length !== newLines.length) { old.replaceWith(fresh); continue; }
        newLines.forEach((line, i) => { oldLines[i].replaceChildren(...line.childNodes); });
        old.querySelectorAll(".tc-step").forEach((step, i) => { step.className = fresh.querySelectorAll(".tc-step")[i].className; });
        const bar = old.querySelector(".tc-job-progress > .tc-progress");
        const nbar = fresh.querySelector(".tc-job-progress > .tc-progress");
        if (bar && nbar) { bar.className = nbar.className; bar.setAttribute("aria-valuenow", nbar.getAttribute("aria-valuenow")); }
      } else old.replaceWith(fresh);
    }
    return true;
  }

  // ───────────────────────────── the Documents tab
  async function loadDocuments() {
    try { state.documents = await TS.documents(); } catch (e) { Zotero.logError(e); state.documents = []; }
    state.documentsLoaded = true;
  }
  function docMenu(doc, anchor) {
    showMenu(anchor, [
      { icon: "eye", label: t("d.preview"), run: () => preview(doc), disabled: !doc.exists },
      { icon: "external", label: t("d.open"), run: () => attempt(() => TS.openDocument(doc.id)), disabled: !doc.exists && !doc.attached },
      { icon: "download", label: t("d.download"), run: async () => { const p = await attempt(() => TS.saveDocumentAs(doc.id, window)); if (p) toast(t("d.savedTo", { path: p })); }, disabled: !doc.exists },
      { icon: "folder", label: t("d.reveal"), run: () => attempt(() => TS.revealDocument(doc.id)) },
      { icon: "notes", label: t("d.toNotepad"), run: () => attempt(() => docToNotepad(doc)), disabled: !doc.originalExists && !doc.attached },
      "-",
      { icon: "pencil", label: t("d.rename"), run: () => renameDoc(doc) },
      { icon: "files", label: t("d.otherFormat"), run: () => otherFormat(doc), disabled: isEpub(doc) || !doc.originalExists },
      "-",
      { icon: "locate", label: t("d.locate"), run: () => attempt(() => TS.locateOriginal(doc.id)), disabled: !doc.originalExists },
      doc.attached
        ? { icon: "trash", label: t("d.detach"), bad: true, run: () => detachDoc(doc) }
        : { icon: "file-check", label: t("d.attach"), run: () => attachDoc(doc), disabled: !doc.exists || !doc.originalExists },
      { icon: "trash", label: t("d.delete"), bad: true, run: () => deleteDoc(doc) },
    ]);
  }
  // A translation in Notepad: a link to its Zotero attachment (when attached) and
  // a citation of the original's item. The translated text itself stays in the translated attachment.
  async function docToNotepad(doc) {
    const escapeText = (value) => String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const payloads = [];
    const attachment = doc.attachmentItemID ? Zotero.Items.get(doc.attachmentItemID) : null;
    const label = escapeText(doc.title || doc.originalTitle || "");
    const library = attachment && Zotero.Libraries.get(attachment.libraryID);
    const target = library?.libraryType === "group" ? "groups/" + library.groupID : "library";
    const action = isEpub(doc) ? "select" : "open-pdf";
    payloads.push({ kind: "html", origin: "translation", html: "<p>" + (attachment ? '<a href="zotero://' + action + "/" + target + "/items/" + attachment.key + '">' + label + "</a>" : label) + "</p>" });
    let original = null;
    try { original = doc.attachmentKey ? Zotero.Items.getByLibraryAndKey(Number(doc.libraryID), doc.attachmentKey) : null; } catch (e) {}
    const top = original ? (original.parentItem || original) : null;
    if (top && top.isRegularItem()) payloads.push({ kind: "item", id: top.id });
    await NS.importModule("notepad-service.sys.mjs").NotepadService.add(payloads, { parent: window });
  }
  async function attachDoc(doc) { if (await attempt(() => TS.attach(doc.id), t("d.attached")) !== undefined) refreshDocuments(); }
  async function detachDoc(doc) {
    if (!(await confirmModal(t("d.detachTitle"), t("d.detachText", { title: doc.title }), t("d.detach"), true))) return;
    await attempt(() => TS.trashAttachment(doc.id), t("d.detached"));
    refreshDocuments();
  }
  async function deleteDoc(doc) {
    const extra = doc.attached ? h("div", { class: "tc-note" }, icon("info"), h("span", { text: t("d.deleteAttached") })) : null;
    if (!(await confirmModal(t("d.deleteTitle"), t("d.deleteText", { title: doc.title }), t("c.delete"), true, extra))) return;
    await attempt(() => TS.deleteDocument(doc.id), t("d.deleted"));
    refreshDocuments();
  }
  async function renameDoc(doc) {
    const input = h("input", { class: "tc-input", value: doc.title, maxlength: "300" });
    const value = await modal({
      title: t("d.renameTitle"), body: input,
      buttons: [{ label: t("c.cancel"), value: null }, { label: t("c.save"), value: () => input.value, kind: "primary" }],
      onOpen: (box, close) => { input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); close(input.value); } }); setTimeout(() => input.select(), 0); },
    });
    if (value == null || !String(value).trim() || value === doc.title) return;
    await attempt(() => TS.renameDocument(doc.id, value), t("d.renamed"));
    refreshDocuments();
  }
  async function otherFormat(doc) {
    let pick = core.FORMATS.find((f) => f !== doc.format);
    const group = h("div", { class: "tc-formats" });
    const draw = () => group.replaceChildren(...core.FORMATS.map((f) => h("button", { type: "button", class: "tc-format", "aria-pressed": String(pick === f), disabled: f === doc.format || null,
      onclick: () => { pick = f; draw(); } }, formatArt(f), h("b", { text: t("format." + f) }), h("span", { text: t("format." + f + ".d") }))));
    draw();
    const ok = await modal({
      title: t("d.formatTitle"),
      body: h("div", { class: "tc-section" }, h("p", { text: t("d.formatText", { title: doc.title }) }), group,
        h("div", { class: "tc-note" }, icon("info"), h("span", { text: t("d.formatNote") }))),
      buttons: [{ label: t("c.cancel"), value: false }, { label: t("tr.enqueue"), value: true, kind: "primary" }],
    });
    if (!ok) return;
    if (await attempt(() => TS.regenerate(doc.id, pick), t("d.formatQueued"))) selectTab("queue");
  }
  async function preview(doc) {
    const grid = h("div", { class: "tc-preview" }, h("div", { class: "tc-hint", text: t("pv.loading") }));
    const shown = modal({
      title: doc.title, wide: true, body: grid,
      buttons: [{ label: t("pv.openFull"), value: "open" }, { label: t("c.close"), value: null, kind: "primary" }],
    });
    const load = isEpub(doc) ? TS.previewEpub(doc.id).then((text) => text ? [h("p", { text })] : [])
      : TS.previewPages(doc.id, 4).then((urls) => urls.map((u, i) => h("img", { src: u, alt: doc.title + " · " + (i + 1) })));
    load.then((nodes) => {
      grid.replaceChildren(...(nodes.length ? nodes : [h("div", { class: "tc-hint", text: t("pv.failed") })]));
    }).catch((e) => grid.replaceChildren(h("div", { class: "tc-hint", text: errText(e) })));
    if ((await shown) === "open") attempt(() => TS.openDocument(doc.id));
  }
  function docCard(doc) {
    const thumb = h("div", { class: "tc-thumb", title: t("d.preview"), onclick: () => doc.exists && preview(doc) },
      doc.thumbUrl && doc.exists ? h("img", { src: doc.thumbUrl, alt: "", loading: "lazy" }) : h("span", { class: "tc-tile", html: ico("file", 22) }),
      h("span", { class: "tc-pill tc-pill--accent", text: t("format." + doc.format) }),
      !doc.exists ? h("span", { class: "tc-pill tc-pill--bad", text: t("d.missingFile") })
        : doc.attached ? h("span", { class: "tc-pill tc-pill--ok" }, icon("check", 11), t("d.inZotero"))
          : doc.attachmentLost ? h("span", { class: "tc-pill tc-pill--warn", text: t("d.attachmentLost") }) : null);
    const metaRow = (k, v) => [h("dt", { text: k }), h("dd", { title: v, text: v })];
    const more = h("button", { type: "button", class: "tc-icon-btn", title: t("d.more"), "aria-label": t("d.more"), "aria-haspopup": "menu", html: ico("more"), onclick: (e) => docMenu(doc, e.currentTarget) });
    return h("div", { class: "tc-card tc-doccard" }, thumb,
      h("div", { class: "tc-doccard-body" },
        h("div", { class: "tc-doccard-title tc-clamp2", title: doc.title, text: doc.title }),
        h("dl", { class: "tc-meta" },
          metaRow(t("m.source") + " → " + t("m.target"), (doc.langIn ? langName(doc.langIn) : "?") + " → " + langName(doc.langOut)),
          metaRow(t(isEpub(doc) ? "m.epubSections" : "m.pages"), (doc.pageCount ? fmtInt(doc.pageCount) : "—") + (doc.scopeLabel ? " · " + doc.scopeLabel : "")),
          metaRow(t("m.size"), bytes(doc.bytes)),
          metaRow(t("m.date"), fmtDate(doc.createdAt)),
          metaRow(t("m.model"), doc.model),
          doc.cost != null && Number.isFinite(Number(doc.cost)) ? metaRow(t("m.cost"), usd(doc.cost)) : null,
          metaRow(t("m.zotero"), !doc.originalExists ? t("d.originalMissing") : doc.attached ? t("d.inZotero") : t("d.notInZotero"))),
        h("div", { class: "tc-doccard-actions" },
          h("button", { type: "button", class: "tc-btn", disabled: (!doc.exists && !doc.attached) || null, onclick: () => attempt(() => TS.openDocument(doc.id)) }, icon("external", 14), t("d.open")),
          !doc.attached ? h("button", { type: "button", class: "tc-icon-btn", title: t("d.attach"), "aria-label": t("d.attach"), disabled: (!doc.exists || !doc.originalExists) || null, html: ico("file-check"), onclick: () => attachDoc(doc) }) : null,
          h("button", { type: "button", class: "tc-icon-btn", title: t("d.download"), "aria-label": t("d.download"), disabled: !doc.exists || null, html: ico("download"),
            onclick: async () => { const p = await attempt(() => TS.saveDocumentAs(doc.id, window)); if (p) toast(t("d.savedTo", { path: p })); } }),
          more)));
  }
  function renderDocuments() {
    const panel = $("#tc-panel-documents");
    const focusId = document.activeElement && document.activeElement.id;
    const caret = focusId === "tc-doc-search" ? document.activeElement.selectionStart : null;
    panel.replaceChildren();
    const f = state.filters;
    const all = state.documents;
    const langs = [...new Set(all.map((d) => d.langOut))];
    const select = (id, value, options, onChange) => {
      const s = h("select", { class: "tc-select", id, onchange: (e) => onChange(e.target.value) }, options.map(([v, label]) => h("option", { value: v, text: label })));
      s.value = value;
      return s;
    };
    panel.append(h("div", { class: "tc-toolbar" },
      h("h2", { text: t("d.title") }),
      h("span", { class: "tc-pill", text: all.length === 1 ? t("d.countOne") : t("d.count", { n: all.length }) }),
      h("span", { class: "tc-grow" }),
      h("button", { type: "button", class: "tc-btn", onclick: () => attempt(() => TS.revealDocument("")) }, icon("folder", 14), t("d.openFolder"))));
    panel.append(h("div", { class: "tc-filters" },
      h("div", { class: "tc-search" }, h("span", { html: ico("search", 15) }),
        h("input", { class: "tc-input", id: "tc-doc-search", type: "search", value: f.query, placeholder: t("d.search"), "aria-label": t("d.search"), oninput: (e) => { f.query = e.target.value; renderDocuments(); } })),
      select("tc-f-lang", f.lang, [["", t("d.allLangs")], ...langs.map((c) => [c, langName(c)])], (v) => { f.lang = v; renderDocuments(); }),
      select("tc-f-format", f.format, [["", t("d.allFormats")], ...core.FORMATS.map((x) => [x, t("format." + x)])], (v) => { f.format = v; renderDocuments(); }),
      select("tc-f-link", f.link, [["", t("d.anyLink")], ["attached", t("d.attachedOnly")], ["detached", t("d.detachedOnly")]], (v) => { f.link = v; renderDocuments(); })));
    // "attached" means a live Zotero attachment, not a key of a deleted one.
    const list = core.filterDocuments(all.map((d) => ({ ...d, attachmentItemKey: d.attached ? d.attachmentItemKey : "" })), f)
      .map((d) => all.find((x) => x.id === d.id));
    if (!state.documentsLoaded) panel.append(h("div", { class: "tc-empty" }, h("p", { text: t("c.working") })));
    else if (!all.length) panel.append(h("div", { class: "tc-empty" }, h("span", { class: "tc-tile", html: ico("files", 22) }), h("p", { text: t("d.empty") })));
    else if (!list.length) panel.append(h("div", { class: "tc-empty" }, h("p", { text: t("d.noMatch") })));
    else panel.append(h("div", { class: "tc-docgrid" }, list.map(docCard)));
    if (focusId) {
      const el = document.getElementById(focusId);
      if (el) { el.focus(); if (caret != null) { try { el.setSelectionRange(caret, caret); } catch (e) {} } }
    }
  }
  async function refreshDocuments() { await loadDocuments(); if (state.tab === "documents") renderDocuments(); renderTabs(); }

  // ───────────────────────────── the Settings tab
  async function refreshEngine() {
    try { state.engine = await TS.engine(); } catch (e) { Zotero.logError(e); }
    renderTabs();
    if (state.tab === "settings") renderSettings();
    if (state.tab === "translate") renderTranslate();
    if (state.tab === "queue") renderQueue();
  }
  async function refreshStorage() {
    try { state.storage = await TS.storage(); } catch (e) { state.storage = null; }
    if (state.tab === "settings") renderSettings();
  }
  async function installFlow(repair) {
    const e = state.engine || {};
    const sizes = TS.installSizes;
    let manifest = null;
    try { manifest = JSON.parse(await Zotero.File.getContentsFromURLAsync("chrome://nodus/content/runtime/translate/python.json")); } catch (err) {}
    if (!repair || !e.installed) {
      const total = sizes.python + sizes.environment + sizes.layoutModel + sizes.fonts;
      const ok = await modal({
        title: t("s.installTitle"),
        body: h("div", { class: "tc-section" }, h("p", { text: t("s.installText") }),
          h("ul", null,
            h("li", { text: t("s.installPython", { v: manifest ? manifest.version : "3.12" }) + " · ≈ " + bytes(sizes.python) }),
            h("li", { text: t("s.installLibs", { v: e.bundled || "" }) + " · ≈ " + bytes(sizes.environment) }),
            h("li", { text: t("s.installModels") + " · ≈ " + bytes(sizes.layoutModel + sizes.fonts) })),
          h("p", { class: "tc-hint", text: t("s.installTotal", { size: bytes(total) }) }),
          h("p", { class: "tc-hint", text: t("s.license") })),
        buttons: [{ label: t("c.cancel"), value: false }, { label: t("s.installOk"), value: true, kind: "primary" }],
      });
      if (!ok) return;
    }
    const run = TS.install({ repair: !!repair });
    refreshEngine();
    try { await run; toast(t("inst.ready")); }
    catch (err) { if (!/TR_CANCELLED/.test(String(err && err.message))) toast(t("s.installFailed", { error: errText(err) }), true); }
    refreshEngine(); refreshStorage();
  }
  function renderSettings() {
    const panel = $("#tc-panel-settings");
    const keep = $("#tc-main").scrollTop;
    panel.replaceChildren();
    const e = state.engine;
    const settings = TS.settings();
    const set = (patch) => { TS.setSettings(patch); renderSettings(); };
    const kv = (k, v) => h("div", null, h("dt", { text: k }), h("dd", { text: v }));
    const st = state.storage;

    // Engine
    const engineBody = h("div", { class: "tc-card-body" });
    if (!e) engineBody.append(h("div", { class: "tc-hint", text: t("c.working") }));
    else if (!e.supported) engineBody.append(h("div", { class: "tc-note tc-note--bad" }, icon("alert"), h("span", { text: t("s.unsupported." + (e.reason || "platform"), { platform: e.platform }) })));
    else {
      engineBody.append(h("dl", { class: "tc-kv" },
        kv(t("s.status"), e.job ? t("eng.installing") : e.installed ? t("s.installed") : t("s.notInstalled")),
        kv(t("s.version"), e.installed ? "BabelDOC " + e.babeldoc : "BabelDOC " + (e.bundled || "")),
        kv(t("s.python"), e.installed ? "Python " + e.python + (e.onnxruntime ? " · ONNX Runtime " + e.onnxruntime : "") : "—"),
        kv(t("s.layoutModel"), e.layoutModel ? t("s.present") : t("s.absent")),
        kv(t("s.disk"), st ? bytes(st.engine + st.models + st.fonts + st.cache) : "…")));
      if (e.job) {
        const f = Math.max(0, Math.min(1, e.job.fraction || 0));
        engineBody.append(h("div", { class: "tc-job-progress" },
          h("div", { class: "tc-job-line" }, h("span", null, h("b", { text: t("inst." + e.job.phase) }), e.job.detail ? " · " + e.job.detail : ""), h("b", { text: Math.round(f * 100) + "%" })),
          h("div", { class: "tc-progress", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(f * 100)) }, h("i", { style: "width:" + (f * 100) + "%" }))));
      }
      if (e.updateAvailable && !e.job) engineBody.append(h("div", { class: "tc-note tc-note--accent" }, icon("info"), h("span", { text: t("s.updateAvailable", { v: e.bundled }) })));
      const buttons = h("div", { class: "tc-row" });
      if (e.job) buttons.append(h("button", { type: "button", class: "tc-btn", onclick: () => TS.cancelInstall() }, icon("x", 14), t("s.cancelInstall")));
      else if (!e.installed) buttons.append(h("button", { type: "button", class: "tc-btn tc-btn--primary", onclick: () => installFlow(false) }, icon("download", 14), t("s.install")));
      else {
        if (e.updateAvailable) buttons.append(h("button", { type: "button", class: "tc-btn tc-btn--primary", onclick: () => installFlow(false) }, icon("refresh", 14), t("s.update")));
        buttons.append(h("button", { type: "button", class: "tc-btn", onclick: () => installFlow(true) }, icon("rotate", 14), t("s.repair")));
        buttons.append(h("button", { type: "button", class: "tc-btn tc-btn--danger", onclick: async () => {
          if (!(await confirmModal(t("s.uninstallTitle"), t("s.uninstallText", { size: st ? bytes(st.engine + st.models + st.fonts + st.cache) : "" }), t("s.uninstall"), true))) return;
          await attempt(() => TS.uninstall(), t("s.cleared"));
          refreshEngine(); refreshStorage();
        } }, icon("trash", 14), t("s.uninstall")));
      }
      engineBody.append(buttons);
      if (st) engineBody.append(h("div", { class: "tc-path", text: t("s.location") + ": " + st.paths.engine }));
    }
    const engineCard = h("section", { class: "tc-card tc-wide" },
      h("h2", null, icon("languages"), t("s.engine")), h("p", { class: "tc-hint", text: t("s.engine.d") }), engineBody);

    // Queue and performance
    const stepper = h("div", { class: "tc-stepper" },
      h("button", { type: "button", "aria-label": "−", disabled: settings.concurrency <= 1 || null, onclick: () => set({ concurrency: settings.concurrency - 1 }) }, "−"),
      h("output", { text: String(settings.concurrency) }),
      h("button", { type: "button", "aria-label": "+", disabled: settings.concurrency >= 5 || null, onclick: () => set({ concurrency: settings.concurrency + 1 }) }, "+"));
    const queueCard = h("section", { class: "tc-card" },
      h("h2", null, icon("sliders"), t("s.queue")),
      h("div", { class: "tc-card-body" },
        h("div", { class: "tc-row tc-row--between" }, h("div", { style: "min-width:0;flex:1 1 200px" }, h("b", { text: t("s.concurrency") }), h("p", { class: "tc-hint", text: t("s.concurrency.d") })), stepper),
        h("div", { class: "tc-section" }, h("b", { text: t("s.profile") }),
          h("div", { class: "tc-profiles", role: "group", "aria-label": t("s.profile") }, ["low", "balanced", "high"].map((p) =>
            h("button", { type: "button", class: "tc-profile", "aria-pressed": String(settings.profile === p), onclick: () => set({ profile: p }) },
              h("b", { text: t("profile." + p) }), h("span", { text: t("profile." + p + ".d") })))))));

    // Defaults
    const options = modelOptions().filter((o) => !o.subscription);
    const defModel = h("select", { class: "tc-select", "data-search": "on", "data-search-placeholder": t("dd.searchModels"), onchange: (ev) => set({ model: parseKey(ev.target.value) }) },
      h("option", { value: "", text: t("s.defModelNone") }), options.map(modelOption));
    defModel.value = settings.model ? modelKey(settings.model) : "";
    const defFormat = h("select", { class: "tc-select", onchange: (ev) => set({ format: ev.target.value }) }, core.FORMATS.map((f) => h("option", { value: f, text: t("format." + f) })));
    defFormat.value = settings.format;
    const field = (label, control) => h("label", { class: "tc-section" }, h("span", { class: "tc-label", text: label }), control);
    const defaultsCard = h("section", { class: "tc-card" },
      h("h2", null, icon("gear"), t("s.defaults")),
      h("div", { class: "tc-card-body" },
        h("div", { class: "tc-grid2" },
          field(t("s.defSource"), languageSelect(settings.sourceLang, true, (v) => { set({ sourceLang: v }); state.langIn = v; })),
          field(t("s.defTarget"), languageSelect(settings.targetLang, false, (v) => { set({ targetLang: v }); state.langOut = v; }))),
        h("div", { class: "tc-grid2" }, field(t("s.defModel"), defModel), field(t("s.defFormat"), defFormat))));

    // Options
    const check = (checked, title, desc, onChange) => h("label", { class: "tc-check" },
      h("input", { type: "checkbox", checked: checked || null, onchange: (ev) => onChange(ev.target.checked) }),
      h("span", null, h("b", { text: title }), desc ? h("span", { class: "tc-hint", text: desc }) : null));
    const ocrSeg = h("div", { class: "tc-segmented", role: "group", "aria-label": t("s.ocr") }, core.OCR_MODES.map((m) =>
      h("button", { type: "button", "aria-pressed": String(settings.ocrMode === m), onclick: () => set({ ocrMode: m }) }, t("ocr." + m))));
    const optionsCard = h("section", { class: "tc-card" },
      h("h2", null, icon("check"), t("s.options")),
      h("div", { class: "tc-card-body" },
        check(settings.terminology, t("opt.terminology"), t("opt.terminology.d"), (v) => { set({ terminology: v }); state.terminology = v; }),
        check(settings.autoAttach, t("opt.attach"), t("opt.attach.d"), (v) => { set({ autoAttach: v }); state.autoAttach = v; }),
        check(settings.reuse, t("s.opt.reuse"), t("s.opt.reuse.d"), (v) => set({ reuse: v })),
        check(settings.notifications, t("s.opt.notifications"), "", (v) => set({ notifications: v })),
        h("div", { class: "tc-sep" }),
        h("div", { class: "tc-section" }, h("b", { text: t("s.ocr") }), h("p", { class: "tc-hint", text: t("s.ocr.d") }), ocrSeg)));

    // Storage
    const storageBody = h("div", { class: "tc-card-body" });
    if (!st) storageBody.append(h("div", { class: "tc-hint", text: t("c.working") }));
    else {
      const parts = [["translations", st.translations, "var(--nd-accent)"], ["engine", st.engine, "#6366f1"], ["models", st.models, "#0ea5e9"], ["fonts", st.fonts, "#14b8a6"], ["cache", st.cache, "#f59e0b"], ["temp", st.temp, "#94a3b8"]];
      const total = parts.reduce((s, p) => s + Math.max(0, p[1]), 0) || 1;
      storageBody.append(h("div", { class: "tc-storage-bar", "aria-hidden": "true" }, parts.map(([, v, c]) => h("i", { style: "width:" + (100 * Math.max(0, v) / total) + "%;background:" + c }))));
      storageBody.append(h("div", { class: "tc-storage" }, parts.map(([k, v, c]) => h("div", { class: "tc-storage-row" }, h("i", { style: "background:" + c }), h("span", { text: t("st." + k) }), h("b", { text: bytes(v) })))));
      storageBody.append(h("div", { class: "tc-path", text: st.paths.translations }));
      storageBody.append(h("div", { class: "tc-row" },
        h("button", { type: "button", class: "tc-btn", onclick: () => attempt(() => TS.revealDocument("")) }, icon("folder", 14), t("s.openFolder")),
        h("button", { type: "button", class: "tc-btn", disabled: !st.temp || null, onclick: async () => { await attempt(() => TS.clearTemporary(), t("s.cleared")); refreshStorage(); } }, icon("trash", 14), t("s.clearTemp")),
        h("button", { type: "button", class: "tc-btn tc-btn--danger", disabled: !st.cache || null, onclick: async () => {
          if (!(await confirmModal(t("s.clearCacheTitle"), t("s.clearCacheText", { size: bytes(st.cache) }), t("s.clearCache"), true))) return;
          await attempt(() => TS.clearCache(), t("s.cleared")); refreshStorage();
        } }, icon("trash", 14), t("s.clearCache"))));
    }
    const storageCard = h("section", { class: "tc-card tc-wide" }, h("h2", null, icon("folder"), t("s.storage")), storageBody);
    const privacy = h("div", { class: "tc-note tc-wide" }, icon("lock"), h("span", { text: t("s.privacy") }));

    panel.append(h("div", { class: "tc-settings" }, engineCard, queueCard, defaultsCard, optionsCard, storageCard, privacy));
    $("#tc-main").scrollTop = keep;
  }

  // ───────────────────────────── tabs and shell
  const TABS = ["translate", "queue", "documents", "settings"];
  function renderTabs() {
    const nav = $("#tc-tabs");
    const active = TS.activeCount();
    const counts = { queue: active, documents: state.documents.length };
    nav.replaceChildren(...TABS.map((id) => h("button", {
      type: "button", class: "tc-tab", role: "tab", id: "tc-tab-" + id, "aria-selected": String(state.tab === id), "aria-controls": "tc-panel-" + id, tabindex: state.tab === id ? "0" : "-1",
      onclick: () => selectTab(id),
      onkeydown: (e) => {
        const i = TABS.indexOf(id);
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]; selectTab(next); $("#tc-tab-" + next).focus(); }
      },
    }, icon({ translate: "languages", queue: "hourglass", documents: "files", settings: "gear" }[id], 15), t("tab." + id),
      counts[id] ? h("span", { class: "tc-count" + (id === "queue" ? " tc-count--live" : ""), text: String(counts[id]) }) : null)));
  }
  function renderPanel() {
    for (const id of TABS) { const p = $("#tc-panel-" + id); p.hidden = id !== state.tab; p.setAttribute("aria-labelledby", "tc-tab-" + id); }
    if (state.tab === "translate") renderTranslate();
    if (state.tab === "queue") renderQueue();
    if (state.tab === "documents") renderDocuments();
    if (state.tab === "settings") renderSettings();
  }
  function selectTab(id) {
    if (!TABS.includes(id)) return;
    closeMenu();
    state.tab = id;
    $("#tc-main").scrollTop = 0;
    renderTabs();
    renderPanel();
    if (id === "documents") refreshDocuments();
    if (id === "settings") { refreshEngine(); refreshStorage(); }
  }
  function renderAll() {
    document.documentElement.lang = lang;
    document.title = t("app.title") + " · Nodus for Zotero";
    $("#tc-title").textContent = t("app.title");
    $("#tc-subtitle").textContent = t("app.subtitle");
    const tile = $(".tc-header .tc-tile"); if (tile) tile.innerHTML = ico("languages", 20);
    renderTabs();
    renderPanel();
  }

  // ───────────────────────────── live updates
  let jobsTimer = null;
  const unsubscribe = TS.onChange((ev) => {
    if (ev.kind === "jobs") {
      const before = state.jobs;
      state.jobs = TS.jobs();
      // Only progress changed: patch the running cards in place.
      const shape = (list) => list.map((j) => j.id + ":" + j.status).join("|");
      const sameShape = shape(before) === shape(state.jobs);
      if (state.tab === "queue") {
        if (!(sameShape && patchRunning())) { clearTimeout(jobsTimer); jobsTimer = setTimeout(renderQueue, 30); }
      }
      if (!sameShape) {
        renderTabs();
        if (state.tab === "translate") scheduleExisting();
        if (before.some((j) => j.status !== "done") && state.jobs.some((j) => j.status === "done")) loadDocuments().then(() => { renderTabs(); if (state.tab === "documents") renderDocuments(); });
      }
    } else if (ev.kind === "engine") {
      refreshEngine();
      if (ev.done) refreshStorage();
    } else if (ev.kind === "documents") {
      refreshDocuments();
      if (state.tab === "translate") scheduleExisting();
    } else if (ev.kind === "storage") refreshStorage();
    else if (ev.kind === "settings") { if (state.tab === "queue") renderQueue(); }
  });
  const prefObservers = [];
  try {
    prefObservers.push(Zotero.Prefs.registerObserver("nodus.lang", () => {
      lang = TS.language(); t = strings.translationStrings(lang); renderAll();
    }));
    prefObservers.push(Zotero.Prefs.registerObserver("nodus.accent", () => applyAccent()));
    prefObservers.push(Zotero.Prefs.registerObserver("nodus.pinned", () => { if (state.tab === "translate") renderTranslate(); }));
  } catch (e) {}
  window.addEventListener("unload", () => {
    try { unsubscribe(); } catch (e) {}
    for (const id of prefObservers) { try { Zotero.Prefs.unregisterObserver(id); } catch (e) {} }
  });
  window.addEventListener("focus", () => { state.keys.clear(); if (state.tab === "translate") renderTranslate(); });

  // Called by the service when the window is already open and the person asks for it again.
  window.NodusTranslationCenter = {
    receive(selection) {
      const s = selection || {};
      if (s.itemIDs && s.itemIDs.length) addItems(s.itemIDs, true);
      selectTab(s.tab || (s.itemIDs && s.itemIDs.length ? "translate" : state.tab));
    },
  };

  // ───────────────────────────── start
  applyAccent();
  $("#tc-app").hidden = false;
  const initial = TS.takeSelection();
  state.tab = TABS.includes(initial.tab) ? initial.tab : "translate";
  renderAll();
  if (initial.itemIDs && initial.itemIDs.length) addItems(initial.itemIDs, true);
  refreshEngine();
  loadDocuments().then(() => renderTabs());
  if (state.tab === "settings") refreshStorage();
})();
