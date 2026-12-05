/* SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Nodus for Zotero — Research Canvas window helpers: modules, strings, DOM building,
 * toasts, modals, menus, the rich-text sanitizer and the formatting bar. window.RC.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";
  const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");
  const NS = window.NodusStore;
  const RC = (window.RC = { Zotero, NS });
  try {
    RC.svc = NS.importModule("canvas-store.sys.mjs").CanvasService;
    RC.core = NS.importModule("canvas-core.sys.mjs");
    RC.render = NS.importModule("canvas-render.sys.mjs");
    RC.sources = NS.importModule("canvas-sources.sys.mjs");
    RC.strings = NS.importModule("canvas-strings.sys.mjs");
  } catch (e) {
    Zotero.logError(e);
    RC.failed = e;
    return;
  }
  RC.lang = RC.svc.language();
  RC.t = RC.strings.canvasStrings(RC.lang);
  RC.setLanguage = (lang) => { RC.lang = lang; RC.t = RC.strings.canvasStrings(lang); };
  const t = (k, v) => RC.t(k, v);

  // ───────────────────────────── DOM
  function h(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k === "html") node.innerHTML = v; // static markup and icons only
      else if (k === "style" && typeof v === "object") { for (const [p, val] of Object.entries(v)) { if (val == null) continue; if (p.startsWith("--")) node.style.setProperty(p, String(val)); else node.style[p] = val; } }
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
  const icon = (name, size) => h("span", { class: "rc-ico", "aria-hidden": "true", html: RC.render.icon(name, size || 16) });
  function iconBtn(name, title, onclick, extra = {}) {
    return h("button", { type: "button", class: "rc-iconbtn" + (extra.class ? " " + extra.class : ""), title, "aria-label": title, onclick, ...extra.attrs }, icon(name, extra.size || 16));
  }
  RC.h = h; RC.icon = icon; RC.iconBtn = iconBtn;
  RC.$ = (sel, root) => (root || document).querySelector(sel);

  // ───────────────────────────── formatting
  const locale = () => (RC.lang === "es" ? "es-ES" : "en-GB");
  RC.fmtDate = (ms) => { try { return new Intl.DateTimeFormat(locale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms)); } catch (e) { return ""; } };
  RC.fmtRelative = (ms) => {
    const s = Math.round((Date.now() - ms) / 1000);
    try {
      const rtf = new Intl.RelativeTimeFormat(RC.lang, { numeric: "auto" });
      if (s < 45) return t("time.now");
      if (s < 3600) return rtf.format(-Math.round(s / 60), "minute");
      if (s < 86400) return rtf.format(-Math.round(s / 3600), "hour");
      if (s < 86400 * 7) return rtf.format(-Math.round(s / 86400), "day");
    } catch (e) {}
    try { return new Intl.DateTimeFormat(locale(), { dateStyle: "medium" }).format(new Date(ms)); } catch (e) { return ""; }
  };
  RC.fmtInt = (n) => Number(n || 0).toLocaleString(RC.lang === "es" ? "es-ES" : "en-US");

  // ───────────────────────────── toast
  let toastTimer = null;
  RC.toast = function (text, { bad = false, action = null } = {}) {
    const el = RC.$("#rc-toast");
    if (!el) return;
    el.textContent = "";
    el.append(h("span", { text }));
    if (action) el.append(h("button", { type: "button", class: "rc-linkbtn", onclick: () => { el.hidden = true; action.run(); } }, action.label));
    el.className = "rc-toast" + (bad ? " rc-toast--bad" : "");
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, bad ? 6500 : action ? 6000 : 3200);
  };
  RC.errText = (e) => {
    const code = String((e && e.message) || e || "");
    const key = "err." + code;
    const s = t(key);
    return s !== key ? s : t("err.generic", { detail: code.slice(0, 160) });
  };
  RC.attempt = async (fn, okText) => {
    try { const r = await fn(); if (okText) RC.toast(okText); return r; } catch (e) { Zotero.logError(e); RC.toast(RC.errText(e), { bad: true }); return undefined; }
  };

  // ───────────────────────────── modals
  RC.modal = function ({ title, body, buttons, wide, onOpen, className }) {
    return new Promise((resolve) => {
      const root = RC.$("#rc-modal-root");
      const previous = document.activeElement;
      let done = false;
      const close = (value) => {
        if (done) return; done = true;
        back.remove(); document.removeEventListener("keydown", onKey, true);
        try { previous && previous.focus(); } catch (e) {}
        resolve(value);
      };
      const onKey = (e) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(null); }
        else if (e.key === "Enter" && e.target && e.target.tagName === "INPUT" && !e.target.dataset.noenter) {
          const primary = box.querySelector(".rc-btn--primary");
          if (primary) { e.preventDefault(); primary.click(); }
        } else if (e.key === "Tab") {
          const f = [...box.querySelectorAll("button, input, textarea, [tabindex='0']")].filter((n) => !n.disabled && n.offsetParent);
          if (!f.length) return;
          const i = f.indexOf(document.activeElement);
          if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
          else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
        }
        e.stopPropagation();
      };
      const actions = h("div", { class: "rc-modal-actions" }, (buttons || [{ label: t("c.close"), value: true }]).map((b) =>
        h("button", { type: "button", class: "rc-btn" + (b.kind ? " rc-btn--" + b.kind : ""), disabled: b.disabled || null, onclick: () => { const v = typeof b.value === "function" ? b.value() : b.value; if (v !== undefined) close(v); } }, b.label)));
      const box = h("div", { class: "rc-modal" + (wide ? " rc-modal--wide" : "") + (className ? " " + className : ""), role: "dialog", "aria-modal": "true", "aria-label": title },
        h("div", { class: "rc-modal-head" }, h("h2", { text: title }), iconBtn("x", t("c.close"), () => close(null))), h("div", { class: "rc-modal-body" }, body), actions);
      const back = h("div", { class: "rc-modal-back", onmousedown: (e) => { if (e.target === back) close(null); } }, box);
      root.append(back);
      document.addEventListener("keydown", onKey, true);
      if (onOpen) onOpen(box, close);
      const focus = box.querySelector("input:not([type=checkbox]):not([type=radio]), textarea") || actions.lastElementChild;
      if (focus) { focus.focus(); if (focus.select) focus.select(); }
    });
  };
  RC.confirm = (title, text, okLabel, danger) => RC.modal({
    title, body: h("p", { class: "rc-modal-text", text }),
    buttons: [{ label: t("c.cancel"), value: false }, { label: okLabel || t("c.ok"), value: true, kind: danger ? "danger" : "primary" }],
  });
  RC.prompt = (title, label, value = "", okLabel) => {
    const input = h("input", { type: "text", class: "rc-input", value, "aria-label": label });
    return RC.modal({
      title, body: h("label", { class: "rc-field" }, h("span", { class: "rc-label", text: label }), input),
      buttons: [{ label: t("c.cancel"), value: null }, { label: okLabel || t("c.ok"), kind: "primary", value: () => input.value }],
    });
  };

  // ───────────────────────────── menus
  let openMenu = null;
  RC.closeMenu = () => { if (openMenu) { openMenu.remove(); openMenu = null; } };
  /** A menu at a point or under an anchor. Items: {label, icon, run, disabled, danger, checked, shortcut, sub:[...]} | "-" | {heading}. */
  RC.menu = function (items, { anchor, x, y, align = "left", className = "" } = {}) {
    RC.closeMenu();
    // A submenu belongs to the item that opened it: hovering any other item of that menu, or
    // leaving both for a moment, closes it (nested submenus close with their parent).
    const closeSub = (m) => { if (m._child) { closeSub(m._child); m._child.remove(); m._child = null; m._owner = null; } };
    const openSub = (m, btn) => {
      closeSub(m);
      const sub = build(btn._sub); sub.classList.add("rc-submenu");
      document.body.append(sub);
      const r = btn.getBoundingClientRect();
      const w = sub.offsetWidth, hh = sub.offsetHeight;
      sub.style.left = (r.right + w + 4 > window.innerWidth ? r.left - w - 4 : r.right + 2) + "px";
      sub.style.top = Math.max(8, Math.min(window.innerHeight - hh - 8, r.top - 4)) + "px";
      sub._parent = m; m._child = sub; m._owner = btn;
    };
    const hovered = (n) => !!n && n.matches(":hover");
    const watch = (m) => {
      m.addEventListener("mouseover", (e) => {
        clearTimeout(m._leave);
        let n = e.target;
        while (n && n.parentElement !== m) n = n.parentElement;
        if (!n || n === m._owner) return;
        if (n._sub && !n.disabled) openSub(m, n); else closeSub(m);
      });
      m.addEventListener("mouseleave", () => {
        // Leaving a submenu: its parent menu decides, unless the pointer went back into it.
        for (let p = m; p; p = p._parent) {
          const owner = p;
          clearTimeout(owner._leave);
          owner._leave = setTimeout(() => { if (owner._child && !hovered(owner._child) && !hovered(owner._owner) && !hovered(owner._child._child)) closeSub(owner); }, 280);
        }
      });
      return m;
    };
    const build = (list) => watch(h("div", { class: "rc-menu " + className, role: "menu" }, list.filter(Boolean).map((it) => {
      if (it === "-") return h("hr");
      if (it.heading) return h("div", { class: "rc-menu-heading", text: it.heading });
      if (it.custom) return it.custom;
      const btn = h("button", { type: "button", role: "menuitem", class: (it.danger ? "rc-danger " : "") + (it.checked ? "rc-checked" : ""), disabled: it.disabled || null,
        onclick: (e) => { e.stopPropagation(); if (it.sub) { const m = btn.parentElement; if (m._owner !== btn) openSub(m, btn); return; } RC.closeMenu(); it.run && it.run(); } },
      it.swatch ? h("span", { class: "rc-swatch", style: { background: it.swatch } }) : it.icon ? icon(it.icon, 15) : h("span", { class: "rc-ico rc-ico--blank" }),
      h("span", { class: "rc-menu-label", text: it.label }),
      it.checked ? icon("check", 14) : null,
      it.shortcut ? h("kbd", { text: it.shortcut }) : null,
      it.sub ? icon("chevron-right", 14) : null);
      if (it.sub) btn._sub = it.sub;
      return btn;
    })));
    const menu = build(items);
    document.body.append(menu);
    const w = menu.offsetWidth, hh = menu.offsetHeight;
    let left = x, top = y;
    if (anchor) {
      const r = anchor.getBoundingClientRect();
      left = align === "right" ? r.right - w : r.left;
      top = r.bottom + 4;
      if (top + hh > window.innerHeight - 8) top = Math.max(8, r.top - hh - 4);
    }
    menu.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, left)) + "px";
    menu.style.top = Math.max(8, Math.min(window.innerHeight - hh - 8, top)) + "px";
    const origRemove = menu.remove.bind(menu);
    menu.remove = () => { closeSub(menu); origRemove(); };
    openMenu = menu;
    const first = menu.querySelector("button:not(:disabled), input");
    if (first) first.focus();
    return menu;
  };
  document.addEventListener("mousedown", (e) => { if (openMenu && !openMenu.contains(e.target) && !(e.target.closest && e.target.closest(".rc-submenu"))) RC.closeMenu(); }, true);
  document.addEventListener("keydown", (e) => {
    if (!openMenu) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); RC.closeMenu(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const items = [...openMenu.querySelectorAll("button:not(:disabled)")];
      const i = items.indexOf(document.activeElement);
      const next = items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length];
      if (next) { e.preventDefault(); next.focus(); }
    }
  }, true);

  // ───────────────────────────── popovers
  // A floating panel under an anchor. Unlike a menu it stays open while the menus opened
  // inside it come and go; a click outside both, Escape or a resize closes it.
  let openPop = null;
  RC.closePopover = (pop) => {
    if (!openPop || (pop && pop !== openPop)) return;
    const p = openPop; openPop = null;
    p.el.remove();
    if (p.onClose) p.onClose();
  };
  RC.popover = function (content, { anchor, className = "", label = "", onClose } = {}) {
    RC.closePopover();
    const el = h("div", { class: "rc-popover " + className, role: "dialog", "aria-label": label || null }, content);
    document.body.append(el);
    const pop = {
      el, anchor, onClose,
      place(a) {
        if (a) pop.anchor = a;
        const r = pop.anchor && pop.anchor.isConnected ? pop.anchor.getBoundingClientRect() : null;
        if (!r || !r.width) { RC.closePopover(pop); return; }
        el.style.maxHeight = window.innerHeight - 16 + "px";
        const w = el.offsetWidth, hh = el.offsetHeight;
        let top = r.bottom + 6;
        if (top + hh > window.innerHeight - 8) top = Math.max(8, Math.min(r.top - hh - 6, window.innerHeight - hh - 8));
        el.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left)) + "px";
        el.style.top = top + "px";
      },
    };
    openPop = pop;
    pop.place();
    return pop;
  };
  document.addEventListener("mousedown", (e) => {
    if (!openPop) return;
    const n = e.target;
    if (openPop.el.contains(n) || (openPop.anchor && openPop.anchor.contains(n)) || (n.closest && n.closest(".rc-menu, .rc-modal-back"))) return;
    RC.closePopover();
  }, true);
  document.addEventListener("keydown", (e) => {
    // A menu opened inside the popover takes Escape first (it calls preventDefault).
    if (!openPop || e.key !== "Escape" || e.defaultPrevented || openMenu) return;
    e.preventDefault(); e.stopPropagation();
    const a = openPop.anchor;
    RC.closePopover();
    if (a && a.isConnected) a.focus();
  }, true);
  window.addEventListener("resize", () => RC.closePopover());

  /** A dropdown button that replaces <select> (a top-level chrome window draws no native popup). */
  RC.dropdown = function ({ value, options, onChange, label, className = "" }) {
    const btn = h("button", { type: "button", class: "rc-dropdown " + className, "aria-haspopup": "menu", "aria-label": label || "" });
    const paint = () => {
      const o = options.find((x) => x.value === value) || options[0];
      btn.textContent = "";
      if (o && o.swatch) btn.append(h("span", { class: "rc-swatch", style: { background: o.swatch } }));
      btn.append(h("span", { class: "rc-dropdown-label", text: o ? o.label : "" }), icon("chevron", 14));
    };
    btn.addEventListener("click", () => RC.menu(options.map((o) => ({ label: o.label, icon: o.icon, swatch: o.swatch, checked: o.value === value, run: () => { value = o.value; paint(); onChange && onChange(o.value); } })), { anchor: btn }));
    btn.setValue = (v) => { value = v; paint(); };
    paint();
    return btn;
  };
  /** A row of toggle buttons; one is active. */
  RC.segmented = function (options, value, onChange, { className = "", small = false } = {}) {
    const wrap = h("div", { class: "rc-seg" + (small ? " rc-seg--sm" : "") + (className ? " " + className : ""), role: "radiogroup" });
    for (const o of options) {
      wrap.append(h("button", { type: "button", role: "radio", "aria-checked": String(o.value === value), class: o.value === value ? "rc-on" : "", title: o.title || o.label || "", "aria-label": o.label || o.title || null, onclick: () => {
        for (const b of wrap.children) { b.classList.remove("rc-on"); b.setAttribute("aria-checked", "false"); }
        const b = wrap.children[options.indexOf(o)];
        b.classList.add("rc-on"); b.setAttribute("aria-checked", "true");
        onChange(o.value);
      } }, o.icon ? icon(o.icon, 15) : null, o.label ? h("span", { class: "rc-seg-label", text: o.label }) : null));
    }
    // With an icon on every option, the row shows the labels while they fit and the icons
    // only when it is too narrow; the label stays as the tooltip and the accessible name.
    if (options.length && options.every((o) => o.icon && o.label) && typeof ResizeObserver == "function") {
      wrap.classList.add("rc-seg--fit");
      const fit = () => {
        if (!wrap.isConnected) return;
        wrap.classList.remove("rc-seg--icons");
        const tight = wrap.scrollWidth > wrap.clientWidth + 1 || [...wrap.querySelectorAll("button > .rc-seg-label")].some((sp) => sp.scrollWidth > sp.clientWidth + 1);
        wrap.classList.toggle("rc-seg--icons", tight);
      };
      new ResizeObserver(fit).observe(wrap);
    }
    return wrap;
  };
  RC.toggle = function (label, checked, onChange) {
    const input = h("input", { type: "checkbox", class: "rc-switch-input", checked: checked || null, onchange: () => onChange(input.checked) });
    return h("label", { class: "rc-toggle" }, input, h("span", { class: "rc-switch-ui", "aria-hidden": "true" }), h("span", { text: label }));
  };

  // ───────────────────────────── rich text sanitizer
  const ALLOWED = new Set(["P", "BR", "STRONG", "B", "EM", "I", "U", "S", "STRIKE", "DEL", "H1", "H2", "H3", "UL", "OL", "LI", "A", "BLOCKQUOTE", "CODE", "PRE", "SPAN", "DIV", "MARK", "SUB", "SUP"]);
  const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "LINK", "META", "TEMPLATE", "SVG", "MATH", "IMG", "VIDEO", "AUDIO", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT", "NOSCRIPT", "HEAD", "TITLE"]);
  /** Only formatting survives: no scripts, no handlers, no styles, safe links. */
  RC.sanitize = function (html) {
    const parsed = new DOMParser().parseFromString("<!DOCTYPE html><body>" + String(html || ""), "text/html");
    const walk = (node) => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType === 3) continue;
        if (child.nodeType !== 1) { child.remove(); continue; }
        const tag = child.tagName.toUpperCase();
        if (DROP.has(tag)) { child.remove(); continue; }
        walk(child);
        if (!ALLOWED.has(tag)) { child.replaceWith(...child.childNodes); continue; }
        for (const attr of [...child.attributes]) {
          const n = attr.name.toLowerCase();
          const keep = (tag === "A" && n === "href" && /^(https?:|mailto:|zotero:)/i.test(attr.value.trim()))
            || (tag === "LI" && n === "data-checked") || ((tag === "UL") && n === "class" && attr.value === "checklist");
          if (!keep) child.removeAttribute(attr.name);
        }
        if (tag === "A") child.setAttribute("rel", "noopener");
        if (tag === "LI" && child.hasAttribute("data-checked")) child.setAttribute("data-checked", child.getAttribute("data-checked") === "true" ? "true" : "false");
      }
    };
    walk(parsed.body);
    let out = parsed.body.innerHTML.trim();
    if (out === "<br>" || out === "<p><br></p>") out = "";
    return out;
  };

  // ───────────────────────────── formatting bar for rich text
  RC.formatBar = function () {
    const bar = RC.$("#rc-formatbar");
    const exec = (cmd, arg) => { document.execCommand(cmd, false, arg); };
    const block = (tag) => {
      const cur = document.queryCommandValue("formatBlock").toLowerCase();
      exec("formatBlock", cur === tag ? "p" : tag);
    };
    const checklist = () => {
      const s = window.getSelection();
      let node = s && s.anchorNode;
      while (node && node.nodeType !== 1) node = node.parentNode;
      let ul = node && node.closest ? node.closest("ul") : null;
      if (!ul) { exec("insertUnorderedList"); node = s.anchorNode; while (node && node.nodeType !== 1) node = node.parentNode; ul = node && node.closest ? node.closest("ul") : null; }
      if (!ul) return;
      if (ul.classList.contains("checklist")) { ul.classList.remove("checklist"); for (const li of ul.children) li.removeAttribute("data-checked"); }
      else { ul.classList.add("checklist"); for (const li of ul.children) if (!li.hasAttribute("data-checked")) li.setAttribute("data-checked", "false"); }
    };
    const link = async () => {
      const s = window.getSelection();
      const range = s && s.rangeCount ? s.getRangeAt(0).cloneRange() : null;
      const url = await RC.prompt(t("fmt.link"), t("fmt.linkUrl"), "https://");
      if (!url || !/^(https?:|mailto:|zotero:)/i.test(url.trim())) return;
      const ed = RC.app && RC.app.engine && RC.app.engine.editing;
      if (ed) ed.target.focus();
      if (range) { s.removeAllRanges(); s.addRange(range); }
      exec("createLink", url.trim());
    };
    const items = [
      ["bold", "fmt.bold", () => exec("bold")], ["italic", "fmt.italic", () => exec("italic")], ["underline", "fmt.underline", () => exec("underline")], ["strike", "fmt.strike", () => exec("strikeThrough")],
      "|", ["h1", "fmt.h1", () => block("h2")], ["h2", "fmt.h2", () => block("h3")],
      "|", ["list", "fmt.bullets", () => exec("insertUnorderedList")], ["list-ordered", "fmt.numbers", () => exec("insertOrderedList")], ["checklist", "fmt.checklist", checklist],
      "|", ["link", "fmt.link", link],
    ];
    bar.textContent = "";
    for (const it of items) {
      if (it === "|") { bar.append(h("span", { class: "rc-sep" })); continue; }
      const [ic, key, run] = it;
      bar.append(h("button", { type: "button", class: "rc-iconbtn", title: t(key), "aria-label": t(key), onmousedown: (e) => { e.preventDefault(); run(); } }, icon(ic, 15)));
    }
    return {
      show(node) {
        bar.hidden = false;
        const r = node.getBoundingClientRect();
        const w = bar.offsetWidth;
        bar.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + "px";
        bar.style.top = Math.max(8, r.top - bar.offsetHeight - 10) + "px";
      },
      hide() { bar.hidden = true; },
    };
  };

  // ───────────────────────────── accent (Settings → General of the sidebar)
  RC.applyAccent = function () {
    const hex = (NS.normalizeHex && NS.normalizeHex(NS.getAccent && NS.getAccent())) || "#cc2936";
    const rgb = (x) => { const n = parseInt(String(x).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
    const lum = (x) => rgb(x).map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
    const mixWhite = (x, a) => "#" + rgb(x).map((c) => Math.round(c + (255 - c) * a).toString(16).padStart(2, "0")).join("");
    const contrast = (a, b) => { const [p, q] = [lum(a), lum(b)].sort((m, n) => n - m); return (p + 0.05) / (q + 0.05); };
    const root = document.documentElement.style;
    root.setProperty("--nd-accent", hex);
    root.setProperty("--nd-accent-rgb", rgb(hex).join(", "));
    const L = lum(hex);
    root.setProperty("--nd-on-accent", 1.05 / (L + 0.05) >= (L + 0.05) / 0.05 ? "#ffffff" : "#111827");
    let dark = mixWhite(hex, 0.85);
    for (let a = 0; a <= 0.85; a += 0.05) { const c = mixWhite(hex, a); if (contrast(c, "#1c1c22") >= 4.5) { dark = c; break; } }
    root.setProperty("--nd-accent-dark-text", dark);
    const shades = hex === "#7c3aed" ? ["#ddd6fe", "#a78bfa", "#8b5cf6"] : [mixWhite(hex, 0.78), mixWhite(hex, 0.45), mixWhite(hex, 0.18)];
    RC.markSvg = (size) => '<svg width="' + size + '" height="' + size + '" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="rcg" x1="14" y1="10" x2="50" y2="54" gradientUnits="userSpaceOnUse">'
      + '<stop offset="0" stop-color="' + shades[0] + '"/><stop offset="0.45" stop-color="' + shades[1] + '"/><stop offset="1" stop-color="' + hex + '"/></linearGradient></defs>'
      + '<path d="M18 48V16L46 48V16" fill="none" stroke="url(#rcg)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>'
      + '<circle cx="18" cy="16" r="6.5" fill="' + shades[0] + '"/><circle cx="18" cy="48" r="6.5" fill="' + shades[1] + '"/><circle cx="46" cy="48" r="6.5" fill="' + shades[2] + '"/><circle cx="46" cy="16" r="6.5" fill="' + hex + '"/></svg>';
  };
})();
