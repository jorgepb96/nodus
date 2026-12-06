/* Nodus for Zotero — persistence. Small settings in Zotero prefs, provider
 * credentials in Zotero's encrypted Login Manager, and conversation/evidence
 * data in the Zotero profile. window.NodusStore.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";
  const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");

  const P = (k, d) => { try { const v = Zotero.Prefs.get("nodus." + k); return v == null ? d : v; } catch (e) { return d; } };
  const S = (k, v) => { try { Zotero.Prefs.set("nodus." + k, v); } catch (e) {} };
  const PJSON = (k, d) => { try { return JSON.parse(P(k, "")) || d; } catch (e) { return d; } };
  const SJSON = (k, v) => S(k, JSON.stringify(v));

  // ---- settings ----
  function getMode() { return P("mode", "connected") === "standalone" ? "standalone" : "connected"; }
  function setMode(m) { S("mode", m === "standalone" ? "standalone" : "connected"); }
  function getLang() { return P("lang", "en") === "es" ? "es" : "en"; }
  function setLang(l) { S("lang", l); }
  function getModel(mode) { return PJSON("model." + mode, null); }
  function setModel(mode, ref) { SJSON("model." + mode, ref); }
  function getMaxTokens() { const n = Number(P("maxTokens", 0)); return Number.isFinite(n) && n > 0 ? n : 8192; }
  function setMaxTokens(v) { const n = Number(v); S("maxTokens", Number.isFinite(n) && n > 0 ? Math.floor(n) : 8192); }
  // Seconds a cited passage stays highlighted after jumping to it: 0 (off) … 10, default 5.
  function clampCiteSeconds(v) { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(10, n)) : 5; }
  // Read-aloud choices (model, voice, language, speed). Empty values mean "use
  // what Nodus has saved for narration".
  function getVoicePrefs() {
    const v = PJSON("voicePrefs", {});
    const rate = Number(v.rate);
    const highlight = /^#[0-9a-f]{6}$/i.test(String(v.highlight || "")) ? String(v.highlight) : "";
    // Speed: 0.50–4.00 in 0.05 steps, 1.25 by default.
    const okRate = Number.isFinite(rate) && rate >= 0.5 && rate <= 4 ? Math.round(rate * 20) / 20 : 1.25;
    const voiceLangs = Array.isArray(v.voiceLangs) ? v.voiceLangs.map((l) => String(l || "").trim()).filter((l) => /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/i.test(l)).slice(0, 40) : [];
    return { modelId: String(v.modelId || ""), voiceId: String(v.voiceId || ""), language: String(v.language || "auto"), rate: okRate, highlight, voiceLangs, rememberPosition: v.rememberPosition !== false };
  }
  // Posters: last options used and the image models marked with a star (shown first).
  function getPosterPrefs() {
    const v = PJSON("posterPrefs", {}) || {};
    const pick = (x, allowed, d) => allowed.includes(x) ? x : d;
    const ref = (r) => r && typeof r.provider === "string" && typeof r.model === "string" ? { provider: r.provider, model: r.model } : null;
    const model = ref(v.model);
    // The model that writes the poster's text, one per plugin mode (their model lists differ).
    const textModels = { standalone: ref(v.textModels && v.textModels.standalone), connected: ref(v.textModels && v.textModels.connected) };
    return {
      preset: pick(v.preset, ["summary", "findings", "method", "argument", "comparison", "causes", "concepts", "timeline", "actors", "quote"], "summary"),
      style: pick(v.style, ["auto", "graphical-abstract", "conference", "editorial", "museum", "archive", "evidence", "plate", "blueprint", "notes", "chalkboard", "diorama", "atlas", "zine", "swiss", "warm", "dark"], "auto"),
      orientation: pick(v.orientation, ["portrait", "landscape", "square"], "portrait"),
      scope: pick(v.scope, ["document", "selection"], "document"),
      lang: pick(v.lang, ["auto", "en", "es", "fr", "de", "it", "pt"], "auto"),
      model, textModels,
    };
  }
  // Tab bar: the order of the movable tabs and the hidden ones. Providers and Settings
  // are fixed at the end and can be neither moved nor hidden.
  const MOVABLE_TABS = ["chat", "listen", "reading", "notes", "notepad", "outline", "posters", "concepts", "quiz", "podcast"];
  const FIXED_TABS = ["providers", "settings"];
  // A tab added in a newer version joins the header next to the tool it belongs with
  // instead of being buried under More; the user can still drag it anywhere.
  const NEW_TAB_AFTER = { notes: "reading", notepad: "notes" };
  // How many tools the header shows before More: the user's choice, from two up to
  // every movable tab. Four unless they change it.
  const HEADER_TABS_MIN = 2;
  const HEADER_TABS_DEFAULT = 4;
  function headerTabCount(v) {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n > 0 ? Math.max(HEADER_TABS_MIN, Math.min(MOVABLE_TABS.length, n)) : HEADER_TABS_DEFAULT;
  }
  function getTabLayout() {
    const v = PJSON("tabLayout", {}) || {};
    const order = [];
    for (const id of Array.isArray(v.order) ? v.order : []) if (MOVABLE_TABS.includes(id) && !order.includes(id)) order.push(id);
    for (const id of MOVABLE_TABS) {
      if (order.includes(id)) continue;
      const after = NEW_TAB_AFTER[id] ? order.indexOf(NEW_TAB_AFTER[id]) : -1;
      if (after >= 0) order.splice(after + 1, 0, id);
      else order.push(id);
    }
    const hidden = (Array.isArray(v.hidden) ? v.hidden : []).filter((id, i, a) => MOVABLE_TABS.includes(id) && a.indexOf(id) === i);
    return { order, hidden, max: headerTabCount(v.max) };
  }
  function setTabLayout(v) {
    const cur = getTabLayout();
    SJSON("tabLayout", {
      order: Array.isArray(v && v.order) ? v.order : cur.order,
      hidden: Array.isArray(v && v.hidden) ? v.hidden : cur.hidden,
      max: v && v.max !== undefined ? headerTabCount(v.max) : cur.max,
    });
    return getTabLayout();
  }
  // The reader toolbar: order of the tools beside the Nodus mark, and the ones that wait
  // under "⋯". bootstrap.js reads the same pref (nodus.readerToolbar) and normalises it
  // the same way. The Nodus mark is not in the list: always first, never hidden.
  const READER_TOOLS = ["listen", "bookmarks", "translate", "canvas", "citations"];
  function getReaderToolbar() {
    const v = PJSON("readerToolbar", {}) || {};
    const order = (Array.isArray(v.order) ? v.order : []).filter((id, i, a) => READER_TOOLS.includes(id) && a.indexOf(id) === i);
    for (const id of READER_TOOLS) if (!order.includes(id)) order.push(id);
    const hidden = (Array.isArray(v.hidden) ? v.hidden : []).filter((id, i, a) => READER_TOOLS.includes(id) && a.indexOf(id) === i);
    return { order, hidden };
  }
  function setReaderToolbar(v) {
    const cur = getReaderToolbar();
    SJSON("readerToolbar", {
      order: Array.isArray(v && v.order) ? v.order : cur.order,
      hidden: Array.isArray(v && v.hidden) ? v.hidden : cur.hidden,
    });
    return getReaderToolbar();
  }
  // Exam: last options used and the text model per plugin mode.
  function getQuizPrefs() {
    const v = PJSON("quizPrefs", {}) || {};
    const ref = (r) => r && typeof r.provider === "string" && typeof r.model === "string" ? { provider: r.provider, model: r.model } : null;
    return {
      source: v.source === "saved" ? "saved" : "new",
      count: [3, 5, 10].includes(Number(v.count)) ? Number(v.count) : 5,
      lang: ["auto", "en", "es", "fr", "de", "it", "pt"].includes(v.lang) ? v.lang : "auto",
      readAloud: v.readAloud === true,
      textModels: { standalone: ref(v.textModels && v.textModels.standalone), connected: ref(v.textModels && v.textModels.connected) },
    };
  }
  function setQuizPrefs(v) { SJSON("quizPrefs", Object.assign(getQuizPrefs(), v || {})); }
  function setPosterPrefs(v) { SJSON("posterPrefs", Object.assign(getPosterPrefs(), v || {})); }
  // Outline (Índice): the last modality, the text model per plugin mode, and whether
  // the generation controls are collapsed. The outline itself lives in its own file.
  function getOutlinePrefs() {
    const v = PJSON("outlinePrefs", {}) || {};
    const ref = (r) => r && typeof r.provider === "string" && typeof r.model === "string" ? { provider: r.provider, model: r.model } : null;
    return {
      mode: v.mode === "thematic" ? "thematic" : "structural",
      collapsed: v.collapsed === true,
      textModels: { standalone: ref(v.textModels && v.textModels.standalone), connected: ref(v.textModels && v.textModels.connected) },
    };
  }
  function setOutlinePrefs(v) {
    const cur = getOutlinePrefs();
    const next = Object.assign({}, cur, v || {});
    if (next.mode !== "thematic" && next.mode !== "structural") next.mode = cur.mode;
    next.collapsed = next.collapsed === true;
    next.textModels = Object.assign({}, cur.textModels, (v && v.textModels) || {});
    SJSON("outlinePrefs", next);
    return getOutlinePrefs();
  }
  const imageModelKey = (ref) => ref && ref.provider && ref.model ? ref.provider + ":" + ref.model : "";
  function getImageStars() { const v = PJSON("imageStars", []); return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 100) : []; }
  function isImageStarred(ref) { return getImageStars().includes(imageModelKey(ref)); }
  function toggleImageStar(ref) {
    const key = imageModelKey(ref); if (!key) return getImageStars();
    const list = getImageStars();
    const next = list.includes(key) ? list.filter((x) => x !== key) : [key].concat(list);
    SJSON("imageStars", next); return next;
  }
  // Prices published by the providers, cached so the model menus can show them
  // before a catalogue is loaded again. A catalogue load overwrites its provider.
  const PRICE_CACHE_MAX = 2000;
  const priceMap = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
  function getModelPrices(provider) { return priceMap(priceMap(PJSON("modelPrices", {}))[provider]); }
  function getModelPricesAt(provider) {
    const at = priceMap(PJSON("modelPricesAt", {}));
    const n = Number(at[provider]);
    return Number.isFinite(n) ? n : 0;
  }
  function setModelPrices(provider, prices) {
    const all = priceMap(PJSON("modelPrices", {}));
    const keep = {};
    let n = 0;
    for (const id of Object.keys(priceMap(prices))) {
      if (n++ >= PRICE_CACHE_MAX) break;
      const p = prices[id];
      if (p && typeof p === "object") keep[id] = p;
    }
    all[provider] = keep;
    SJSON("modelPrices", all);
    const at = priceMap(PJSON("modelPricesAt", {}));
    at[provider] = Date.now();
    SJSON("modelPricesAt", at);
    return keep;
  }
  function getImagePrices() { return priceMap(PJSON("imagePrices", {})); }
  function setImagePrices(prices) {
    // Merged (not replaced): a failed lookup in a refresh must not wipe a price
    // that is still published.
    const all = priceMap(PJSON("imagePrices", {}));
    let n = 0;
    for (const key of Object.keys(priceMap(prices))) {
      if (n++ >= PRICE_CACHE_MAX) break;
      const p = prices[key];
      if (!p || typeof p !== "object") continue;
      const amount = Number(p.amount);
      if (!Number.isFinite(amount) || amount < 0) continue;
      all[key] = { unit: String(p.unit || ""), amount, variant: p.variant ? String(p.variant) : null };
    }
    SJSON("imagePrices", all);
    return all;
  }
  // Accent colour of the plugin: Nodus violet by default; presets plus the user's saved colours.
  const DEFAULT_ACCENT = "#cc2936";
  const ACCENT_PRESETS = [
    { id: "zotero", color: DEFAULT_ACCENT }, { id: "nodus", color: "#7c3aed" }, { id: "blue", color: "#2563eb" },
    { id: "teal", color: "#0d9488" }, { id: "green", color: "#16a34a" }, { id: "amber", color: "#d97706" },
    { id: "pink", color: "#db2777" }, { id: "graphite", color: "#475569" },
  ];
  const MAX_CUSTOM_ACCENTS = 12;
  function normalizeHex(value) { const m = /^#?([0-9a-f]{6})$/i.exec(String(value || "").trim()); return m ? "#" + m[1].toLowerCase() : ""; }
  function getAccent() { return normalizeHex(P("accent", "")) || DEFAULT_ACCENT; }
  function setAccent(color) { S("accent", normalizeHex(color) || DEFAULT_ACCENT); }
  function getCustomAccents() {
    const list = PJSON("accentCustom", []);
    const out = [];
    for (const c of Array.isArray(list) ? list : []) { const h = normalizeHex(c); if (h && !out.includes(h)) out.push(h); }
    return out.slice(0, MAX_CUSTOM_ACCENTS);
  }
  // Newest first; a preset or an already saved colour is not added twice.
  function addCustomAccent(color) {
    const h = normalizeHex(color); if (!h) return getCustomAccents();
    if (ACCENT_PRESETS.some((p) => p.color === h)) return getCustomAccents();
    const list = [h].concat(getCustomAccents().filter((c) => c !== h)).slice(0, MAX_CUSTOM_ACCENTS);
    SJSON("accentCustom", list); return list;
  }
  function removeCustomAccent(color) {
    const h = normalizeHex(color);
    const list = getCustomAccents().filter((c) => c !== h);
    SJSON("accentCustom", list); return list;
  }
  function setVoicePrefs(v) { SJSON("voicePrefs", Object.assign(getVoicePrefs(), v || {})); }
  // Pronunciation dictionary (NodusVoice cleans and bounds the list).
  function getPronunciations() { const v = PJSON("pronunciations", []); return Array.isArray(v) ? v : []; }
  function setPronunciations(list) { SJSON("pronunciations", Array.isArray(list) ? list : []); }
  // Show the purple citation chips in answers (display only; answers keep them).
  function getShowCitations() { return P("showCitations", true) !== false; }
  function setShowCitations(v) { S("showCitations", !!v); }
  function getCiteHighlightSeconds() { const raw = P("citeHighlightSeconds", ""); return raw === "" || raw == null ? 5 : clampCiteSeconds(raw); }
  function setCiteHighlightSeconds(v) { S("citeHighlightSeconds", String(clampCiteSeconds(v))); }
  const REASONING = ["default", "off", "low", "medium", "high"];
  function getReasoning() { const v = P("reasoning", "default"); return REASONING.includes(v) ? v : "default"; }
  function setReasoning(v) { S("reasoning", REASONING.includes(v) ? v : "default"); }
  // Auto-highlight colors: high = MUY IMPORTANTE, medium = IMPORTANTE.
  // Zotero's annotation colours; the listen mode highlights in one of them.
  const ZOTERO_COLORS = ["#ffd400", "#ff6666", "#5fb236", "#2ea8e5", "#a28ae5", "#e56eee", "#f19837", "#aaaaaa"];
  function getMarkColor() { const c = String(P("listenMarkColor", "#ffd400") || "").toLowerCase(); return ZOTERO_COLORS.includes(c) ? c : "#ffd400"; }
  function setMarkColor(c) { const v = String(c || "").toLowerCase(); S("listenMarkColor", ZOTERO_COLORS.includes(v) ? v : "#ffd400"); }
  function getHlColors() { const c = PJSON("hlColors", null); return { high: (c && c.high) || "#ff6666", medium: (c && c.medium) || "#ffd400" }; }
  function setHlColors(c) { SJSON("hlColors", { high: (c && c.high) || "#ff6666", medium: (c && c.medium) || "#ffd400" }); }
  function getContext() {
    const strategy = P("ctx.strategy", "auto");
    const ocr = P("ctx.ocr", "off");
    const repair = P("ctx.repair", "auto");
    const rounds = Number(P("ctx.agenticRounds", 1));
    const threshold = Number(P("ctx.fullTextThreshold", 48000));
    return {
      useIdeas: P("ctx.ideas", "1") !== "0",
      useCorpus: P("ctx.corpus", "1") !== "0",
      useFulltext: P("ctx.fulltext", "1") !== "0",
      noContext: P("ctx.none", "0") === "1",
      strategy: ["auto", "retrieval", "full"].includes(strategy) ? strategy : "auto",
      ocr: ["off", "ondemand", "always"].includes(ocr) ? ocr : "off",
      repair: ["auto", "off", "always"].includes(repair) ? repair : "auto",
      agenticRounds: Number.isFinite(rounds) ? Math.max(0, Math.min(2, Math.floor(rounds))) : 1,
      fullTextThreshold: Number.isFinite(threshold) && threshold > 0 ? threshold : 48000,
    };
  }
  function setContext(c) {
    S("ctx.ideas", c.useIdeas ? "1" : "0"); S("ctx.corpus", c.useCorpus ? "1" : "0"); S("ctx.fulltext", c.useFulltext ? "1" : "0");
    S("ctx.none", c.noContext ? "1" : "0");
    S("ctx.strategy", ["auto", "retrieval", "full"].includes(c.strategy) ? c.strategy : "auto");
    S("ctx.ocr", ["off", "ondemand", "always"].includes(c.ocr) ? c.ocr : "off");
    S("ctx.repair", ["auto", "off", "always"].includes(c.repair) ? c.repair : "auto");
    const rounds = Number(c.agenticRounds);
    S("ctx.agenticRounds", String(Number.isFinite(rounds) ? Math.max(0, Math.min(2, Math.floor(rounds))) : 1));
    const threshold = Number(c.fullTextThreshold);
    S("ctx.fullTextThreshold", String(Number.isFinite(threshold) && threshold > 0 ? threshold : 48000));
  }
  const SOURCE_SCOPES = ["current", "selection", "collection", "library"];
  function getSourceScope() {
    const value = P("sourceScope", "current");
    return SOURCE_SCOPES.includes(value) ? value : "current";
  }
  function setSourceScope(value) { S("sourceScope", SOURCE_SCOPES.includes(value) ? value : "current"); }
  function getOnboarded() { return P("onboarded", "0") === "1"; }
  function setOnboarded(value) { S("onboarded", value ? "1" : "0"); }
  // ---- providers ----
  // Zotero's Login Manager encrypts passwords in logins.json/key4.db instead of
  // leaving provider keys readable in prefs.js. Existing plaintext values are
  // migrated lazily and then removed. New secrets fail closed if Login Manager
  // is unavailable; they are never written back to prefs.js.
  const SECRET_ORIGIN = "chrome://nodus";
  const SECRET_REALM = "Nodus Zotero provider credentials";
  let secretStorage = null;
  function loginManager() {
    if (secretStorage) return secretStorage;
    try {
      if (!Services || !Services.logins) throw new Error("login-manager-unavailable");
      secretStorage = { kind: "encrypted", manager: Services.logins };
    } catch (e) {
      secretStorage = { kind: "unavailable", manager: null };
    }
    return secretStorage;
  }
  // Firefox 153 (Zotero 11) made Login Manager access asynchronous: findLogins() throws
  // and addLogin(), modifyLogin() and removeLogin() are gone. Their Async versions exist
  // on every supported Zotero, so they are used whenever present; the synchronous ones
  // are only a fallback for an older platform.
  async function findSecretLogins(manager) {
    const found = typeof manager.searchLoginsAsync === "function"
      ? await manager.searchLoginsAsync({ origin: SECRET_ORIGIN, httpRealm: SECRET_REALM })
      : manager.findLogins(SECRET_ORIGIN, null, SECRET_REALM);
    return Array.from(found || []).filter((login) => login
      && (login.origin == null || login.origin === SECRET_ORIGIN)
      && (login.httpRealm == null || login.httpRealm === SECRET_REALM));
  }
  async function providerLogin(provider) {
    const storage = loginManager();
    if (!storage.manager) return null;
    try {
      return (await findSecretLogins(storage.manager)).find((login) => login.username === String(provider || "")) || null;
    } catch (e) { return null; }
  }
  function newProviderLogin(provider, password) {
    try {
      const login = Components.classes["@mozilla.org/login-manager/loginInfo;1"]
        .createInstance(Components.interfaces.nsILoginInfo);
      login.init(SECRET_ORIGIN, null, SECRET_REALM, String(provider || ""), String(password || ""), "", "");
      return login;
    } catch (e) { return null; }
  }
  async function writeSecureKey(provider, value) {
    const storage = loginManager();
    if (!storage.manager) return false;
    const manager = storage.manager;
    try {
      const existing = await providerLogin(provider);
      if (!value) {
        if (existing) {
          if (typeof manager.removeLoginAsync === "function") await manager.removeLoginAsync(existing);
          else manager.removeLogin(existing);
        }
        return true;
      }
      const next = newProviderLogin(provider, value);
      if (!next) return false;
      if (existing) {
        if (typeof manager.modifyLoginAsync === "function") await manager.modifyLoginAsync(existing, next);
        else manager.modifyLogin(existing, next);
      }
      // Current Zotero exposes addLoginAsync; its obsolete addLogin stub throws.
      else if (typeof manager.addLoginAsync === "function") await manager.addLoginAsync(next);
      else manager.addLogin(next);
      return true;
    } catch (e) { return false; }
  }
  async function getKey(provider) {
    const login = await providerLogin(provider);
    if (login && login.password) return String(login.password);
    const legacy = P("key." + provider, "") || "";
    if (legacy && await writeSecureKey(provider, legacy)) { S("key." + provider, ""); return legacy; }
    return "";
  }
  async function setKey(provider, value) {
    const clean = String(value || "");
    if (await writeSecureKey(provider, clean)) { S("key." + provider, ""); return true; }
    return false;
  }
  function getSecretStorageStatus() { return loginManager().kind; }
  function getLocalBase(provider) { return P("localbase." + provider, "") || ""; }
  function setLocalBase(provider, v) { S("localbase." + provider, v || ""); }
  function getPinned() { const a = PJSON("pinned", []); return Array.isArray(a) ? a : []; }
  function setPinned(arr) { SJSON("pinned", arr); }
  function isPinned(ref) { return getPinned().some((m) => m.provider === ref.provider && m.model === ref.model); }
  // Order the user gave to the metadata fields in the details modal (field keys such
  // as "field:publicationTitle" or "creator:author"), kept across restarts.
  function getMetaOrder() { const a = PJSON("metaOrder", []); return Array.isArray(a) ? a.filter((k) => typeof k === "string") : []; }
  function setMetaOrder(arr) { SJSON("metaOrder", (Array.isArray(arr) ? arr : []).filter((k) => typeof k === "string").slice(0, 200)); }
  function togglePinned(ref) {
    const arr = getPinned();
    const i = arr.findIndex((m) => m.provider === ref.provider && m.model === ref.model);
    if (i >= 0) arr.splice(i, 1); else arr.push(ref);
    setPinned(arr);
    return arr;
  }

  // ---- custom prompts (user-defined templates for the ✦ menu) ----
  function getCustomPrompts() { const a = PJSON("customPrompts", []); return Array.isArray(a) ? a : []; }
  function setCustomPrompts(arr) { SJSON("customPrompts", Array.isArray(arr) ? arr : []); }
  function addCustomPrompt(title, prompt) {
    const a = getCustomPrompts();
    a.push({ id: "up_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6), title: String(title || "").trim(), prompt: String(prompt || "").trim() });
    setCustomPrompts(a); return a;
  }
  function removeCustomPrompt(id) { setCustomPrompts(getCustomPrompts().filter((p) => p.id !== id)); }
  function updateCustomPrompt(id, title, prompt) {
    setCustomPrompts(getCustomPrompts().map((p) => (p.id === id ? { ...p, title: String(title || "").trim(), prompt: String(prompt || "").trim() } : p)));
  }

  // ---- chat modes (role/style layer; the mode of new chats is the last chosen) ----
  function getCustomModes() { const a = PJSON("customModes", []); return Array.isArray(a) ? a.filter((m) => m && m.id) : []; }
  function setCustomModes(arr) { SJSON("customModes", Array.isArray(arr) ? arr : []); }
  function addCustomMode(title, instructions) {
    const a = getCustomModes();
    const mode = { id: "um_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6), title: String(title || "").trim().slice(0, 80), instructions: String(instructions || "").trim().slice(0, 4000) };
    a.push(mode); setCustomModes(a); return mode;
  }
  function removeCustomMode(id) { setCustomModes(getCustomModes().filter((m) => m.id !== id)); }
  function updateCustomMode(id, title, instructions) {
    setCustomModes(getCustomModes().map((m) => (m.id === id ? { ...m, title: String(title || "").trim().slice(0, 80), instructions: String(instructions || "").trim().slice(0, 4000) } : m)));
  }
  function getChatMode() { return String(P("chatMode", "research") || "research").slice(0, 80); }
  function setChatMode(id) { S("chatMode", String(id || "research").slice(0, 80)); }

  // ---- self-update (explicit opt-in; privileged code never updates silently by default) ----
  function getAutoUpdate() { return P("autoUpdate", "0") === "1"; }
  function setAutoUpdate(v) { S("autoUpdate", v ? "1" : "0"); }

  // ---- agent mode ----
  function getAgent() { return P("agent", "0") === "1"; }
  function setAgent(v) { S("agent", v ? "1" : "0"); }
  function getAgentAuto() { return P("agentAuto", "0") === "1"; }
  function setAgentAuto(v) { S("agentAuto", v ? "1" : "0"); }

  // ---- local history privacy/retention ----
  // Chats stay local to this Zotero profile. An explicit opt-out in Settings
  // still disables persistence and removes the saved conversation file.
  function getHistoryEnabled() { return P("history.enabled", "1") === "1"; }
  function setHistoryEnabled(v) { S("history.enabled", v ? "1" : "0"); }
  function getHistoryRetention() {
    const value = Number(P("history.retentionDays", 365));
    return [30, 90, 365, 0].includes(value) ? value : 365;
  }
  function setHistoryRetention(value) {
    const days = Number(value);
    S("history.retentionDays", String([30, 90, 365, 0].includes(days) ? days : 365));
  }

  // ---- conversation manual (nodus) connection override (advanced) ----
  const MANUAL_TOKEN_LOGIN = "__nodus_bridge_manual__";
  async function getManual() {
    const login = await providerLogin(MANUAL_TOKEN_LOGIN);
    if (login && login.password) return { port: Number(P("port", 0)) || 0, token: String(login.password) };
    const legacy = P("token", "") || "";
    if (legacy && await writeSecureKey(MANUAL_TOKEN_LOGIN, legacy)) { S("token", ""); return { port: Number(P("port", 0)) || 0, token: legacy }; }
    return { port: Number(P("port", 0)) || 0, token: "" };
  }
  async function setManual(port, token) {
    const clean = String(token || "");
    if (!(await writeSecureKey(MANUAL_TOKEN_LOGIN, clean))) return false;
    S("port", Number(port) || 0); S("token", "");
    return true;
  }

  // ---- conversations (file) ----
  function convPath() {
    const dir = Services.dirsvc.get("ProfD", Components.interfaces.nsIFile).path;
    return PathUtils.join(dir, "nodus-zotero-conversations.json");
  }
  function conversationItem(conversation) {
    const owner = conversation && conversation.zoteroItem;
    if (owner && Number.isInteger(Number(owner.libraryID)) && Number(owner.libraryID) > 0 && /^[A-Za-z0-9_-]{1,80}$/.test(String(owner.key || ""))) {
      return { libraryID: Number(owner.libraryID), key: String(owner.key) };
    }
    // Older histories only recorded the source attachments. Recover the owner
    // when every attachment belongs to the same item; never guess for a corpus.
    const match = /^current:(\d+:[A-Za-z0-9_-]+(?:,\d+:[A-Za-z0-9_-]+)*)$/.exec(String(conversation && conversation.sourceIdentity || ""));
    if (!match) return null;
    let resolved = null;
    try {
      for (const source of match[1].split(",")) {
        const [libraryID, key] = source.split(":");
        const item = Zotero.Items.getByLibraryAndKey(Number(libraryID), key);
        const parent = item && (item.parentItem || item);
        if (!parent) return null;
        const next = { libraryID: Number(parent.libraryID), key: String(parent.key) };
        if (resolved && (resolved.libraryID !== next.libraryID || resolved.key !== next.key)) return null;
        resolved = next;
      }
    } catch (e) { return null; }
    return resolved;
  }
  function compactAudit(audit) {
    if (!audit || typeof audit !== "object") return audit || null;
    return {
      total: Number(audit.total) || 0,
      covered: Number(audit.covered) || 0,
      weak: Number(audit.weak) || 0,
      missing: Number(audit.missing) || 0,
      coverage: Number(audit.coverage) || 0,
      citationCoverage: Number(audit.citationCoverage == null ? audit.coverage : audit.citationCoverage) || 0,
      matchCoverage: Number(audit.matchCoverage == null ? audit.coverage : audit.matchCoverage) || 0,
      method: String(audit.method || "citation-presence+lexical-screen"),
      repairAttempted: !!audit.repairAttempted,
      invalidCitations: Array.isArray(audit.invalidCitations)
        ? audit.invalidCitations.map((citation) => ({
          id: String(citation && citation.id || ""),
          token: String(citation && citation.token || ""),
        }))
        : [],
      claims: Array.isArray(audit.claims)
        ? audit.claims.map((claim) => ({
          text: String(claim && claim.text || ""),
          citationIds: Array.isArray(claim && claim.citationIds) ? claim.citationIds.map(String) : [],
          status: ["covered", "weak", "missing"].includes(claim && claim.status) ? claim.status : "missing",
          support: Number(claim && claim.support) || 0,
        }))
        : [],
    };
  }
  // An answer can cite dozens of passages ([[e:id]]); every cited one must survive the
  // save or its chip turns into "Evidence unavailable" after a restart. Cited passages
  // first (up to 200), then the best uncited ones up to 12 for the audit view.
  function keptEvidence(message) {
    const all = Array.isArray(message && message.evidence) ? message.evidence : [];
    const cited = new Set();
    for (const m of String(message && message.content || "").matchAll(/\[\[e:([^\]|\s]+)/g)) cited.add(m[1]);
    const used = all.filter((hit) => hit && cited.has(String(hit.id))).slice(0, 200);
    const rest = all.filter((hit) => hit && !cited.has(String(hit.id))).slice(0, Math.max(0, 12 - used.length));
    return used.concat(rest);
  }
  function compactConversations(list) {
    if (!Array.isArray(list)) return [];
    const now = Date.now();
    const retention = getHistoryRetention();
    const earliest = retention ? now - retention * 86400000 : 0;
    const normalized = list
      .filter((conversation) => conversation && typeof conversation === "object")
      .map((conversation) => ({
        id: String(conversation.id || newId()).slice(0, 160),
        title: String(conversation.title || "").slice(0, 300),
        mode: conversation.mode === "standalone" ? "standalone" : "connected",
        sourceScope: SOURCE_SCOPES.includes(conversation.sourceScope) ? conversation.sourceScope : "current",
        chatMode: String(conversation.chatMode || "research").slice(0, 80),
        sourceIdentity: String(conversation.sourceIdentity || "").slice(0, 20000),
        zoteroItem: conversationItem(conversation),
        model: conversation.model && typeof conversation.model === "object" ? {
          provider: String(conversation.model.provider || "").slice(0, 80),
          model: String(conversation.model.model || "").slice(0, 240),
        } : null,
        createdAt: Number(conversation.createdAt) || now,
        updatedAt: Number(conversation.updatedAt) || now,
        messages: (Array.isArray(conversation.messages) ? conversation.messages : []).slice(-60).map((message) => ({
          role: message && message.role === "assistant" ? "assistant" : "user",
          content: String(message && message.content || "").slice(0, 50000),
          evidence: keptEvidence(message).map((hit) => ({
            id: String(hit && hit.id || "").slice(0, 180),
            libraryID: Number(hit && hit.libraryID) || 0,
            groupID: hit && hit.groupID != null && Number.isFinite(Number(hit.groupID)) ? Number(hit.groupID) : null,
            itemKey: String(hit && hit.itemKey || "").slice(0, 80),
            attachmentKey: String(hit && hit.attachmentKey || "").slice(0, 80),
            title: String(hit && hit.title || "").slice(0, 500),
            contentType: String(hit && hit.contentType || "").slice(0, 120),
            pageIndex: Number(hit && hit.pageIndex) || 0,
            pageLabel: String(hit && hit.pageLabel || "").slice(0, 80),
            section: String(hit && hit.section || "").slice(0, 500),
            text: String(hit && hit.text || "").slice(0, 2000),
          })),
          audit: message && message.audit ? compactAudit(message.audit) : null,
        })),
      }))
      .filter((conversation) => !earliest || conversation.updatedAt >= earliest)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 100);
    const out = [];
    let bytes = 2;
    for (const conversation of normalized) {
      const serialized = JSON.stringify(conversation);
      if (bytes + serialized.length > 50 * 1024 * 1024) break;
      bytes += serialized.length + 1; out.push(conversation);
    }
    return out;
  }
  async function loadConversations() {
    try {
      const stat = await IOUtils.stat(convPath());
      if (Number(stat && stat.size) > 50 * 1024 * 1024) throw new Error("conversation-history-too-large");
      const raw = await IOUtils.readUTF8(convPath());
      const parsed = JSON.parse(raw);
      const compacted = compactConversations(parsed);
      if (JSON.stringify(parsed) !== JSON.stringify(compacted)) await saveConversations(compacted);
      return compacted;
    }
    catch (e) { return []; }
  }
  let conversationWrites = Promise.resolve();
  function queueConversationWrite(write) {
    conversationWrites = conversationWrites.then(write).catch((e) => {
      try { Zotero.logError(e); } catch (x) {}
      return false;
    });
    return conversationWrites;
  }
  function saveConversations(list) {
    // Capture this revision before awaiting earlier writes. Sending, streaming
    // completion and navigation can otherwise race over the same .tmp file.
    const serialized = JSON.stringify(compactConversations(list));
    return queueConversationWrite(async () => {
      const target = convPath();
      const temp = target + ".tmp";
      await IOUtils.writeUTF8(temp, serialized);
      await IOUtils.move(temp, target, { noOverwrite: false });
      if (IOUtils.setPermissions) await IOUtils.setPermissions(target, 0o600);
      return true;
    });
  }
  function deleteConversationHistory() {
    return queueConversationWrite(async () => {
      await IOUtils.remove(convPath(), { ignoreAbsent: true });
      await IOUtils.remove(convPath() + ".tmp", { ignoreAbsent: true });
      return true;
    });
  }
  const EVIDENCE_CACHE_VERSION = 1;
  let evidenceDbPromise = null;
  let evidenceDbClosed = false;
  let evidenceDbConnection = null;
  let evidenceDatabases = null;
  let evidenceDbClosePromise = null;

  function legacyIndexDir() {
    const dir = Services.dirsvc.get("ProfD", Components.interfaces.nsIFile).path;
    return PathUtils.join(dir, "nodus-zotero-indexes");
  }
  function legacyIndexPath(libraryID, attachmentKey) {
    const safe = String(libraryID) + "-" + String(attachmentKey || "").replace(/[^A-Za-z0-9_-]/g, "_");
    return PathUtils.join(legacyIndexDir(), safe + ".json");
  }
  function evidenceDir() {
    const dir = Services.dirsvc.get("ProfD", Components.interfaces.nsIFile).path;
    return PathUtils.join(dir, "nodus-zotero-evidence");
  }
  function evidenceDbPath() {
    return PathUtils.join(evidenceDir(), "nodus-evidence.sqlite");
  }
  function evidenceStem(libraryID, attachmentKey) {
    return String(libraryID) + "-" + String(attachmentKey || "").replace(/[^A-Za-z0-9_-]/g, "_");
  }
  function evidenceDataPath(libraryID, attachmentKey) {
    return PathUtils.join(evidenceDir(), evidenceStem(libraryID, attachmentKey) + ".json.gz");
  }
  function evidenceVectorPath(libraryID, attachmentKey) {
    return PathUtils.join(evidenceDir(), evidenceStem(libraryID, attachmentKey) + ".f32");
  }
  // Layout extraction used to persist the same coordinate map twice: once as
  // page spans and again as chunk positions. Nothing in retrieval, citation
  // navigation or highlighting consumes either persisted map; Zotero resolves
  // the live page when the user opens a citation. On large PDFs these millions
  // of tiny objects dominate both JSON size and JS heap usage.
  function compactEvidenceIndex(index) {
    let changed = false;
    for (const chunk of Array.isArray(index && index.chunks) ? index.chunks : []) {
      if (Object.prototype.hasOwnProperty.call(chunk, "positions")) {
        delete chunk.positions;
        changed = true;
      }
    }
    for (const page of Array.isArray(index && index.pages) ? index.pages : []) {
      if (Object.prototype.hasOwnProperty.call(page, "rawText")) {
        delete page.rawText;
        changed = true;
      }
      if (Object.prototype.hasOwnProperty.call(page, "spans")) {
        delete page.spans;
        changed = true;
      }
    }
    return changed;
  }
  async function gzipText(value) {
    const bytes = new TextEncoder().encode(String(value || ""));
    if (typeof CompressionStream === "undefined") throw new Error("gzip-unavailable");
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function gunzipText(bytes) {
    if (typeof DecompressionStream === "undefined") throw new Error("gunzip-unavailable");
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new TextDecoder().decode(await new Response(stream).arrayBuffer());
  }
  function detachEmbeddings(index) {
    compactEvidenceIndex(index);
    const copy = { ...(index || {}) };
    const chunks = [];
    let totalFloats = 0;
    const allVectors = [];
    for (const source of Array.isArray(index && index.chunks) ? index.chunks : []) {
      const chunk = { ...source };
      const vector = Array.isArray(source.embedding) ? source.embedding : null;
      if (vector && vector.length) {
        chunk.embeddingOffset = totalFloats;
        chunk.embeddingLength = vector.length;
        totalFloats += vector.length;
        allVectors.push(vector);
      } else {
        delete chunk.embeddingOffset;
        delete chunk.embeddingLength;
      }
      chunk.embeddingVariants = {};
      for (const [fingerprint, value] of Object.entries(source.embeddingVariants || {})) {
        if (fingerprint === source.embeddingModel || !Array.isArray(value)) continue;
        chunk.embeddingVariants[fingerprint] = { offset: totalFloats, length: value.length };
        totalFloats += value.length;
        allVectors.push(value);
      }
      chunk.embedding = null;
      chunks.push(chunk);
    }
    copy.chunks = chunks;
    const vectors = new Float32Array(totalFloats);
    let cursor = 0;
    for (const vector of allVectors) {
      vectors.set(vector.map(Number), cursor);
      cursor += vector.length;
    }
    copy.cache = {
      schema: EVIDENCE_CACHE_VERSION,
      vectorFormat: "float32-le",
      vectorCount: totalFloats,
    };
    return { index: copy, bytes: new Uint8Array(vectors.buffer) };
  }
  function attachEmbeddings(index, bytes) {
    const copy = index || {};
    const source = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
    const raw = source.byteLength ? new Uint8Array(source).buffer : new ArrayBuffer(0);
    const vectors = new Float32Array(raw);
    for (const chunk of Array.isArray(copy.chunks) ? copy.chunks : []) {
      const variants = {};
      for (const [key, ref] of Object.entries(chunk.embeddingVariants || {})) {
        if (Number.isInteger(ref.offset) && Number.isInteger(ref.length) && ref.offset >= 0 && ref.length > 0 && ref.offset + ref.length <= vectors.length) variants[key] = Array.from(vectors.subarray(ref.offset, ref.offset + ref.length));
      }
      chunk.embeddingVariants = variants;
      const offset = Number(chunk.embeddingOffset);
      const length = Number(chunk.embeddingLength);
      if (Number.isInteger(offset) && Number.isInteger(length) && offset >= 0 && length > 0 && offset + length <= vectors.length) {
        chunk.embedding = Array.from(vectors.subarray(offset, offset + length));
      } else {
        chunk.embedding = null;
      }
    }
    return copy;
  }
  // The same per-version module URL as bootstrap.js: chrome://nodus-<version>/content/,
  // so a module and its relative imports all come from this plugin version.
  function importNodusModule(name) {
    const base = "chrome://nodus/content/" + name;
    let version = typeof NODUS_VERSION === "string" ? NODUS_VERSION : "";
    try { if (!version && typeof location !== "undefined") version = new URLSearchParams(location.search).get("v") || ""; } catch (e) {}
    const pkg = version ? "nodus-" + String(version).toLowerCase().replace(/[^0-9a-z]+/g, "-") : "";
    if (pkg) { try { return ChromeUtils.importESModule("chrome://" + pkg + "/content/" + name); } catch (e) {} }
    if (version) { try { return ChromeUtils.importESModule(base + "?v=" + encodeURIComponent(version)); } catch (e) {} }
    return ChromeUtils.importESModule(base);
  }
  async function evidenceDb() {
    if (evidenceDbClosed) throw new Error("evidence-db-closed");
    if (evidenceDbPromise) return evidenceDbPromise;
    evidenceDbPromise = (async () => {
      await IOUtils.makeDirectory(evidenceDir(), { ignoreExisting: true });
      if (evidenceDbClosed) throw new Error("evidence-db-closed");
      evidenceDatabases = importNodusModule("evidence-db.sys.mjs").EvidenceDatabases;
      const db = evidenceDatabases.open(evidenceDbPath());
      evidenceDbConnection = db;
      await db.queryAsync(
        "CREATE TABLE IF NOT EXISTS evidence_indexes (" +
        "library_id INTEGER NOT NULL, attachment_key TEXT NOT NULL, item_key TEXT NOT NULL, " +
        "signature TEXT NOT NULL, index_version INTEGER NOT NULL, embedding_model TEXT, " +
        "total_pages INTEGER NOT NULL, total_chars INTEGER NOT NULL, data_path TEXT NOT NULL, " +
        "vector_path TEXT NOT NULL, updated_at INTEGER NOT NULL, " +
        "PRIMARY KEY (library_id, attachment_key))"
      );
      await db.queryAsync("CREATE INDEX IF NOT EXISTS evidence_indexes_updated ON evidence_indexes(updated_at)");
      return db;
    })().catch(async (error) => {
      if (evidenceDbConnection) {
        await evidenceDatabases.close(evidenceDbConnection);
        evidenceDbConnection = null;
      }
      evidenceDbPromise = null;
      throw error;
    });
    return evidenceDbPromise;
  }
  function closeEvidenceDb() {
    evidenceDbClosed = true;
    if (!evidenceDbClosePromise) {
      // Transfer cleanup to the persistent module before yielding: this window
      // may be destroyed immediately after its unload handler returns.
      evidenceDbClosePromise = evidenceDbConnection
        ? evidenceDatabases.close(evidenceDbConnection)
        : Promise.resolve();
      evidenceDbPromise = null;
    }
    return evidenceDbClosePromise;
  }
  async function loadEvidenceIndex(libraryID, attachmentKey) {
    let dataPath = evidenceDataPath(libraryID, attachmentKey);
    let vectorPath = evidenceVectorPath(libraryID, attachmentKey);
    try {
      const db = await evidenceDb();
      const row = await db.rowQueryAsync(
        "SELECT data_path, vector_path FROM evidence_indexes WHERE library_id=? AND attachment_key=?",
        [Number(libraryID), String(attachmentKey || "")]
      );
      if (row) {
        dataPath = String(row.data_path);
        vectorPath = String(row.vector_path);
      }
    } catch (e) { try { Zotero.logError(e); } catch (x) {} }
    // The SQLite pointer identifies a complete file pair; interrupted writes
    // leave the previous published generation available.
    try {
      const packed = await IOUtils.read(dataPath);
      const vectors = await IOUtils.read(vectorPath);
      const index = attachEmbeddings(JSON.parse(await gunzipText(packed)), vectors);
      // One-time in-place migration of old, coordinate-heavy sidecars. The
      // first read releases the duplicate objects immediately and rewrites a
      // compact cache so subsequent Zotero sessions never parse them again.
      if (compactEvidenceIndex(index)) await saveEvidenceIndex(index);
      return index;
    } catch (e) {}
    // One-way lazy migration from the v0.1 JSON cache.  The old file is left in
    // place until the new cache has been written successfully.
    try {
      const legacy = JSON.parse(await IOUtils.readUTF8(legacyIndexPath(libraryID, attachmentKey)));
      if (legacy && await saveEvidenceIndex(legacy)) {
        await IOUtils.remove(legacyIndexPath(libraryID, attachmentKey), { ignoreAbsent: true });
      }
      return legacy;
    } catch (e) { return null; }
  }
  async function saveEvidenceIndex(index) {
    try {
      await IOUtils.makeDirectory(evidenceDir(), { ignoreExisting: true });
      const db = await evidenceDb();
      const previous = await db.rowQueryAsync(
        "SELECT data_path, vector_path FROM evidence_indexes WHERE library_id=? AND attachment_key=?",
        [Number(index.libraryID), String(index.attachmentKey || "")]
      );
      // Publish the pair through one SQLite row update. A failed write or move
      // cannot overwrite either file belonging to the previous generation.
      const generation = evidenceStem(index.libraryID, index.attachmentKey) + "-" + Date.now() + "-" + Math.random().toString(36).slice(2);
      const target = PathUtils.join(evidenceDir(), generation + ".json.gz");
      const vectorsTarget = PathUtils.join(evidenceDir(), generation + ".f32");
      const packed = detachEmbeddings(index);
      const dataBytes = await gzipText(JSON.stringify(packed.index));
      const dataTmp = target + ".tmp";
      const vectorsTmp = vectorsTarget + ".tmp";
      await IOUtils.write(dataTmp, dataBytes);
      await IOUtils.write(vectorsTmp, packed.bytes);
      await IOUtils.move(dataTmp, target, { noOverwrite: false });
      await IOUtils.move(vectorsTmp, vectorsTarget, { noOverwrite: false });
      if (IOUtils.setPermissions) {
        await IOUtils.setPermissions(target, 0o600);
        await IOUtils.setPermissions(vectorsTarget, 0o600);
      }
      await db.queryAsync(
        "INSERT INTO evidence_indexes " +
        "(library_id, attachment_key, item_key, signature, index_version, embedding_model, total_pages, total_chars, data_path, vector_path, updated_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT(library_id, attachment_key) DO UPDATE SET " +
        "item_key=excluded.item_key, signature=excluded.signature, index_version=excluded.index_version, " +
        "embedding_model=excluded.embedding_model, total_pages=excluded.total_pages, total_chars=excluded.total_chars, " +
        "data_path=excluded.data_path, vector_path=excluded.vector_path, updated_at=excluded.updated_at",
        [
          Number(index.libraryID), String(index.attachmentKey || ""), String(index.itemKey || ""),
          String(index.signature || ""), Number(index.version) || 0, String(index.embeddingModel || ""),
          Number(index.totalPages) || 0, Number(index.totalChars) || 0,
          target, vectorsTarget, Number(index.updatedAt) || Date.now(),
        ]
      );
      if (previous) {
        for (const file of [previous.data_path, previous.vector_path]) {
          try { await IOUtils.remove(String(file), { ignoreAbsent: true }); } catch (e) {}
        }
      }
      return target;
    } catch (e) { try { Zotero.logError(e); } catch (x) {} return null; }
  }
  async function deleteEvidenceIndex(libraryID, attachmentKey) {
    try {
      const db = await evidenceDb();
      const row = await db.rowQueryAsync("SELECT data_path, vector_path FROM evidence_indexes WHERE library_id=? AND attachment_key=?", [Number(libraryID), String(attachmentKey || "")]);
      const paths = new Set([evidenceDataPath(libraryID, attachmentKey), evidenceVectorPath(libraryID, attachmentKey)]);
      if (row) { paths.add(String(row.data_path)); paths.add(String(row.vector_path)); }
      for (const file of paths) await IOUtils.remove(file, { ignoreAbsent: true });
      await db.queryAsync("DELETE FROM evidence_indexes WHERE library_id=? AND attachment_key=?", [Number(libraryID), String(attachmentKey || "")]);
      return true;
    } catch (e) { return false; }
  }
  async function listEvidenceRecords() {
    try {
      const db = await evidenceDb();
      const rows = await db.queryAsync(
        "SELECT library_id AS libraryID, attachment_key AS attachmentKey, item_key AS itemKey, " +
        "signature, index_version AS indexVersion, embedding_model AS embeddingModel, " +
        "total_pages AS totalPages, total_chars AS totalChars, data_path AS dataPath, " +
        "vector_path AS vectorPath, updated_at AS updatedAt FROM evidence_indexes ORDER BY updated_at DESC"
      );
      return (rows || []).map((row) => ({
        libraryID: Number(row.libraryID), attachmentKey: String(row.attachmentKey || ""),
        itemKey: String(row.itemKey || ""), signature: String(row.signature || ""),
        indexVersion: Number(row.indexVersion) || 0, embeddingModel: String(row.embeddingModel || ""),
        totalPages: Number(row.totalPages) || 0, totalChars: Number(row.totalChars) || 0,
        dataPath: String(row.dataPath || ""), vectorPath: String(row.vectorPath || ""),
        updatedAt: Number(row.updatedAt) || 0,
      }));
    } catch (e) { return []; }
  }
  async function loadEvidenceIndexes(filter) {
    const records = await listEvidenceRecords();
    const indexes = [];
    for (const record of records) {
      if (typeof filter === "function" && !filter(record)) continue;
      const index = await loadEvidenceIndex(record.libraryID, record.attachmentKey);
      if (index) indexes.push(index);
    }
    return indexes;
  }
  async function pruneEvidenceIndexes() {
    const records = await listEvidenceRecords();
    let removed = 0;
    for (const record of records) {
      let exists = false;
      try { exists = !!(Zotero.Items && Zotero.Items.getByLibraryAndKey && Zotero.Items.getByLibraryAndKey(record.libraryID, record.attachmentKey)); }
      catch (e) {}
      let sidecars = true;
      try { await IOUtils.stat(record.dataPath); await IOUtils.stat(record.vectorPath); } catch (e) { sidecars = false; }
      if ((!exists || !sidecars) && await deleteEvidenceIndex(record.libraryID, record.attachmentKey)) removed++;
    }
    const referenced = new Set((await listEvidenceRecords()).flatMap((record) => [record.dataPath, record.vectorPath]));
    try {
      for (const filePath of await IOUtils.getChildren(evidenceDir())) {
        if ((/\.(?:json\.gz|f32|tmp)$/.test(filePath)) && !referenced.has(filePath)) await IOUtils.remove(filePath, { ignoreAbsent: true });
      }
    } catch (e) {}
    // A v0.1 JSON that points to a deleted Zotero attachment must not be able
    // to reappear through the lazy migration path after pruning.
    try {
      for (const filePath of await IOUtils.getChildren(legacyIndexDir())) {
        if (/\.json$/.test(filePath)) await IOUtils.remove(filePath, { ignoreAbsent: true });
      }
    } catch (e) {}
    return removed;
  }
  async function clearEvidenceIndexes() {
    const records = await listEvidenceRecords();
    let removed = 0;
    for (const record of records) if (await deleteEvidenceIndex(record.libraryID, record.attachmentKey)) removed++;
    try {
      for (const filePath of await IOUtils.getChildren(evidenceDir())) {
        if (/\.(?:json\.gz|f32|tmp)$/.test(filePath)) await IOUtils.remove(filePath, { ignoreAbsent: true });
      }
      const db = await evidenceDb(); await db.queryAsync("DELETE FROM evidence_indexes");
    } catch (e) {}
    try {
      for (const filePath of await IOUtils.getChildren(legacyIndexDir())) {
        if (/\.json$/.test(filePath)) await IOUtils.remove(filePath, { ignoreAbsent: true });
      }
    } catch (e) {}
    return removed;
  }
  async function evidenceCacheStats() {
    try {
      const db = await evidenceDb();
      const row = await db.rowQueryAsync(
        "SELECT COUNT(*) AS documents, COALESCE(SUM(total_pages),0) AS pages, COALESCE(SUM(total_chars),0) AS chars FROM evidence_indexes"
      );
      const records = await listEvidenceRecords();
      let bytes = 0;
      for (const record of records) {
        for (const filePath of [record.dataPath, record.vectorPath]) {
          try { const stat = await IOUtils.stat(filePath); bytes += Number(stat && stat.size) || 0; } catch (e) {}
        }
      }
      return {
        path: evidenceDir(),
        database: evidenceDbPath(),
        documents: Number(row && row.documents) || 0,
        pages: Number(row && row.pages) || 0,
        chars: Number(row && row.chars) || 0,
        bytes,
      };
    } catch (e) {
      return { path: evidenceDir(), database: evidenceDbPath(), documents: 0, pages: 0, chars: 0, bytes: 0 };
    }
  }
  function newId() { return "c_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8); }
  // Tags added automatically when an item is marked as read in the Reading Manager.
  function getReadTags() {
    const list = PJSON("reading.readTags", []);
    return Array.isArray(list) ? [...new Set(list.map((tag) => tag == null ? "" : String(tag).trim()).filter(Boolean))] : [];
  }
  function setReadTags(tags) {
    const list = [...new Set((Array.isArray(tags) ? tags : []).map((tag) => tag == null ? "" : String(tag).trim()).filter(Boolean))].slice(0, 200);
    SJSON("reading.readTags", list);
    return list;
  }

  window.NodusStore = {
    getEmbeddingModel: () => P("embeddingModel", ""),
    setEmbeddingModel: (key) => S("embeddingModel", key),
    // Models that finished loading once here (their files are in the local cache):
    // later loads say "Loading", not "Downloading".
    isEmbeddingCached: (fingerprint) => { try { return (JSON.parse(P("embeddingCached", "[]")) || []).includes(String(fingerprint)); } catch (e) { return false; } },
    markEmbeddingCached: (fingerprint) => {
      let list = []; try { list = JSON.parse(P("embeddingCached", "[]")) || []; } catch (e) {}
      if (!list.includes(String(fingerprint))) { list.push(String(fingerprint)); S("embeddingCached", JSON.stringify(list.slice(-12))); }
    },
    importModule: importNodusModule,
    getMode, setMode, getLang, setLang, getModel, setModel, getMaxTokens, setMaxTokens, getCiteHighlightSeconds, setCiteHighlightSeconds, getShowCitations, setShowCitations, getVoicePrefs, setVoicePrefs, getPronunciations, setPronunciations, getReasoning, setReasoning, getHlColors, setHlColors, getContext, setContext,
    getReadTags, setReadTags,
    ZOTERO_COLORS, getMarkColor, setMarkColor,
    SOURCE_SCOPES, getSourceScope, setSourceScope, getOnboarded, setOnboarded,
    getKey, setKey, getSecretStorageStatus, getLocalBase, setLocalBase, getPinned, setPinned, isPinned, togglePinned, getMetaOrder, setMetaOrder,
    getCustomPrompts, setCustomPrompts, addCustomPrompt, removeCustomPrompt, updateCustomPrompt,
    getCustomModes, setCustomModes, addCustomMode, removeCustomMode, updateCustomMode, getChatMode, setChatMode,
    getAutoUpdate, setAutoUpdate,
    MOVABLE_TABS, FIXED_TABS, HEADER_TABS_MIN, HEADER_TABS_DEFAULT, getTabLayout, setTabLayout, READER_TOOLS, getReaderToolbar, setReaderToolbar, getQuizPrefs, setQuizPrefs, getPosterPrefs, setPosterPrefs, getOutlinePrefs, setOutlinePrefs, getImageStars, isImageStarred, toggleImageStar, PRICE_CACHE_MAX, getModelPrices, getModelPricesAt, setModelPrices, getImagePrices, setImagePrices,
    DEFAULT_ACCENT, ACCENT_PRESETS, MAX_CUSTOM_ACCENTS, normalizeHex, getAccent, setAccent, getCustomAccents, addCustomAccent, removeCustomAccent,
    getAgent, setAgent, getAgentAuto, setAgentAuto,
    getHistoryEnabled, setHistoryEnabled, getHistoryRetention, setHistoryRetention,
    getManual, setManual, loadConversations, saveConversations, deleteConversationHistory, conversationItem, compactAudit, compactConversations,
    EVIDENCE_CACHE_VERSION, gzipText, gunzipText, compactEvidenceIndex, detachEmbeddings, attachEmbeddings,
    loadEvidenceIndex, saveEvidenceIndex, deleteEvidenceIndex, listEvidenceRecords, loadEvidenceIndexes,
    pruneEvidenceIndexes, clearEvidenceIndexes, evidenceCacheStats, closeEvidenceDb, newId,
  };
})();
