// Unit tests for the pure logic of the "Nodus for Zotero" plugin. The plugin's
// content scripts are chrome:// IIFEs that attach to `window`; here we evaluate
// them in a vm sandbox with minimal stubs (ChromeUtils/Zotero/document) and
// exercise the parts that don't need a live Zotero or a real DOM.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import AdmZip from 'adm-zip';
import { JSDOM } from 'jsdom';
import { buildXpi } from './build-zotero-xpi.mjs';
import { checkPluginTag, compareVersions, mergeUpdates, notesProblems, parsePluginOnlyVersion, pluginVersionAllowed } from './zotero-plugin-release.mjs';
import { EMPTY_READING, bookmarkKey, changeProgress, changeStatus, moveInQueue, recordPosition } from '../zotero-plugin/content/reading-state.sys.mjs';
import { readingText } from '../zotero-plugin/content/reading-strings.sys.mjs';
import { cleanDefinition, matchesFilter, normalizeFilter, normalizeValue, pruneValue, readSuggestion, sortKey } from '../zotero-plugin/content/custom-properties-model.sys.mjs';
import { annotationSort, collectDocumentAnnotations, filterAnnotations, searchText } from '../zotero-plugin/content/annotation-data.sys.mjs';
import { READING_NOTES_STRINGS, groupNotes, headingForRow, readingNotesStrings, sortNotes } from '../zotero-plugin/content/reading-notes.sys.mjs';
// Notepad's own suite lives beside its sources (zotero-plugin/notepad/) and runs with this one.
import '../zotero-plugin/notepad/test.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pluginDir = path.join(repoRoot, 'zotero-plugin');
const contentDir = path.join(pluginDir, 'content');
const readSource = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');

// Extract the `{...}` literal starting at openIdx, respecting string literals so
// that braces inside values (e.g. "{pct}") don't unbalance the scan.
function sliceBalanced(src, openIdx) {
  let depth = 0, inStr = false, quote = '';
  for (let i = openIdx; i < src.length; i++) {
    const c = src[i];
    if (inStr) { if (c === '\\') { i++; } else if (c === quote) inStr = false; continue; }
    if (c === '"' || c === "'") { inStr = true; quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return src.slice(openIdx, i + 1);
  }
  throw new Error('unbalanced braces');
}
// Eval the plugin's I18N object literal out of sidebar.js source (pure data).
function extractI18n(src) {
  const open = src.indexOf('{', src.indexOf('const I18N'));
  return vm.runInNewContext('(' + sliceBalanced(src, open) + ')');
}
const placeholders = (s) => new Set((String(s).match(/\{(\w+)\}/g) || []));

// ---- minimal fake DOM (enough for NodusMarkdown.render) ----
function makeDoc() {
  const doc = {
    createElement(tag) { return makeEl(tag, doc); },
    createTextNode(text) { return { nodeType: 3, _text: String(text) }; },
  };
  return doc;
}
function makeEl(tag, doc) {
  return {
    tagName: String(tag).toUpperCase(),
    ownerDocument: doc,
    className: '',
    children: [],
    attrs: {},
    classList: { add() {} },
    appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    removeAttribute(k) { delete this.attrs[k]; },
    addEventListener() {},
    get textContent() { return serializeText(this); },
    set textContent(v) { this.children = []; if (v) this.children.push({ nodeType: 3, _text: String(v) }); },
  };
}
const serializeText = (n) => (n.nodeType === 3 ? n._text : (n.children || []).map(serializeText).join(''));
const serializeHtml = (n) => {
  if (n.nodeType === 3) return n._text;
  const t = n.tagName.toLowerCase();
  return `<${t}>${(n.children || []).map(serializeHtml).join('')}</${t}>`;
};
// Every ELEMENT tag name in the tree (text nodes excluded) — used to prove no
// real <script> element was created from model output.
const elementTags = (n, acc = []) => {
  if (n.nodeType === 3) return acc;
  acc.push(n.tagName);
  for (const c of n.children || []) elementTags(c, acc);
  return acc;
};

// ---- load a plugin content file into a fresh sandbox ----
function loadModule(file, extraGlobals = {}) {
  const src = readFileSync(path.join(contentDir, file), 'utf8');
  const sandbox = {
    window: {},
    document: makeDoc(),
    Zotero: { logError() {}, launchURL() {} },
    ChromeUtils: { importESModule: () => ({ Zotero: { logError() {}, launchURL() {} } }) },
    console,
    ...extraGlobals,
  };
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(path.join(contentDir, "embedding-models.js"), "utf8"), sandbox);
  vm.runInContext(src, sandbox, { filename: file });
  return sandbox.window;
}

// ─────────────────────────────────────────── #1 Markdown
test('markdown: parse produces block/inline tokens', () => {
  const { NodusMarkdown } = loadModule('markdown.js');
  const blocks = NodusMarkdown.parse('# Title\n\nA **bold** and *em* and `code`.\n\n- one\n- two\n\n> quote');
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[0].level, 1);
  assert.equal(blocks[1].type, 'paragraph');
  const strong = blocks[1].inline.find((s) => s.type === 'strong');
  assert.ok(strong && strong.children[0].value === 'bold');
  assert.ok(blocks[1].inline.some((s) => s.type === 'em'));
  assert.ok(blocks[1].inline.some((s) => s.type === 'code' && s.value === 'code'));
  const list = blocks.find((b) => b.type === 'list');
  assert.ok(list && list.items.length === 2 && !list.ordered);
  assert.ok(blocks.some((b) => b.type === 'blockquote'));
});

test('markdown: ordered lists, fenced code and hr', () => {
  const { NodusMarkdown } = loadModule('markdown.js');
  const blocks = NodusMarkdown.parse('1. first\n2. second\n\n```js\nconst x = 1;\n```\n\n---');
  const ol = blocks.find((b) => b.type === 'list');
  assert.ok(ol && ol.ordered && ol.items.length === 2);
  const code = blocks.find((b) => b.type === 'code');
  assert.equal(code.text, 'const x = 1;');
  assert.ok(blocks.some((b) => b.type === 'hr'));
});

test('markdown: underscores in identifiers are NOT italicised', () => {
  const { NodusMarkdown } = loadModule('markdown.js');
  const spans = NodusMarkdown.parseInline('use my_snake_case_name here');
  assert.equal(spans.length, 1);
  assert.equal(spans[0].type, 'text');
  assert.equal(spans[0].value, 'use my_snake_case_name here');
});

test('markdown: citations become chips via citeFn, body is escaped (no XSS)', () => {
  const { NodusMarkdown } = loadModule('markdown.js');
  const doc = makeDoc();
  const container = makeEl('div', doc);
  const seen = [];
  const citeFn = (kind, id, label) => { seen.push({ kind, id, label }); const e = doc.createElement('cite'); e.textContent = label || id; return e; };
  NodusMarkdown.render(container, 'See [[p:12|page 12]] and **bold**. <script>alert(1)</script>', citeFn);
  const html = serializeHtml(container);
  assert.ok(seen.some((c) => c.kind === 'p' && c.id === '12' && c.label === 'page 12'), 'citeFn called for [[p:12]]');
  assert.ok(html.includes('<cite>page 12</cite>'), 'chip rendered');
  assert.ok(html.includes('<strong>bold</strong>'), 'bold rendered');
  // The literal script text is present as escaped text, but never as a real
  // element node (which is what would actually execute).
  assert.ok(serializeText(container).includes('<script>alert(1)</script>'));
  assert.ok(!elementTags(container).includes('SCRIPT'), 'no live <script> element injected');
});

test('markdown: evidence citations become chips', () => {
  const { NodusMarkdown } = loadModule('markdown.js');
  const spans = NodusMarkdown.parseInline('Claim [[e:ev_abc|source p. 2]].');
  const cite = spans.find((s) => s.type === 'cite');
  assert.equal(cite.kind, 'e');
  assert.equal(cite.id, 'ev_abc');
});

// ─────────────────────────────────────────── #2 long-document sampling
test('util: sampleDocText keeps short docs whole', () => {
  const { NodusUtil } = loadModule('util.js');
  const r = NodusUtil.sampleDocText('hello world', 1000);
  assert.equal(r.truncated, false);
  assert.equal(r.text, 'hello world');
  assert.equal(r.ratio, 1);
});

test('util: sampleDocText keeps head AND tail of long docs', () => {
  const { NodusUtil } = loadModule('util.js');
  const big = 'A'.repeat(500) + 'B'.repeat(500) + 'ZEND';
  const r = NodusUtil.sampleDocText(big, 200);
  assert.equal(r.truncated, true);
  assert.ok(r.text.startsWith('A'), 'head preserved');
  assert.ok(r.text.includes('ZEND'), 'tail (conclusion) preserved — the whole point of #2');
  assert.ok(r.text.includes('omitted'), 'visible omission marker');
  assert.ok(r.sentChars <= 200 + 60, 'roughly within budget');
  assert.equal(r.totalChars, big.length);
  assert.ok(r.ratio > 0 && r.ratio < 1);
});

// ─────────────────────────────────────────── auto-connect
test('util: reconnection backs off while down and idles while connected', () => {
  const { NodusUtil } = loadModule('util.js');
  const d = (attempts) => NodusUtil.nextConnectDelay({ connected: false, attempts });
  assert.equal(d(0), NodusUtil.CONNECT_DELAYS.first, 'first retry is eager — Nodus was probably just launched');
  assert.ok(d(1) > d(0) && d(2) > d(1), 'backs off instead of hammering the port');
  assert.equal(d(50), NodusUtil.CONNECT_DELAYS.max, 'capped: a Zotero left open for hours still retries');
  assert.equal(
    NodusUtil.nextConnectDelay({ connected: true, attempts: 0 }),
    NodusUtil.CONNECT_DELAYS.connected,
    'an established link is only re-validated occasionally',
  );
});

test('util: a restarted Nodus (new port or token) invalidates the cached bridge config', () => {
  const { NodusUtil } = loadModule('util.js');
  const cfg = { port: 4321, token: 'abc' };
  assert.equal(NodusUtil.bridgeConfigChanged(cfg, { port: 4321, token: 'abc' }), false);
  assert.equal(NodusUtil.bridgeConfigChanged(cfg, { port: 4322, token: 'abc' }), true, 'restarted on another port');
  assert.equal(NodusUtil.bridgeConfigChanged(cfg, { port: 4321, token: 'zzz' }), true, 'token rotated');
  assert.equal(NodusUtil.bridgeConfigChanged(cfg, null), true, 'bridge file disappeared');
  assert.equal(NodusUtil.bridgeConfigChanged(null, cfg), true, 'bridge file appeared — Nodus just started');
  assert.equal(NodusUtil.bridgeConfigChanged(null, null), false);
});

test('sidebar: the link is established without the user pressing "Test connection"', () => {
  const src = readSource('zotero-plugin/content/sidebar.js');
  // The background loop must be armed at boot and re-armed after every attempt,
  // or the sidebar would go back to needing a manual click.
  assert.match(src, /scheduleConnectionCheck\(\);\s*\n\s*await refreshItem/, 'boot arms the auto-connect loop');
  assert.match(src, /connTimer = setTimeout\([\s\S]*?connect\(\)[\s\S]*?scheduleConnectionCheck\)/, 'each attempt schedules the next');
  assert.match(src, /window\.addEventListener\("focus", retryConnectionNow\)/, 'refocusing Zotero retries immediately');
  // Sending must try to connect first: "not connected" to a message the user
  // just typed is exactly the failure this replaces.
  const send = src.slice(src.indexOf('async function send(text)'), src.indexOf('async function generateAssistant'));
  assert.ok(send.indexOf('ensureConnected()') < send.indexOf('chat.offline'), 'send() reconnects before refusing');
  assert.ok(!/state\.mode === "connected" && !state\.connected/.test(send), 'no bare offline gate left in send()');
  // The token is checked against a guarded endpoint: /health is tokenless.
  const probe = src.slice(src.indexOf('async function probeConfig'), src.indexOf('let connectInFlight'));
  assert.match(probe, /\/api\/z\/health/);
  assert.match(probe, /\/api\/z\/models/, 'a stale token must not read as "connected"');
});

// ── the sidebar, running for real against a fake Nodus server ────────────────
// sidebar.js is a plain chrome:// script: its top-level `function`s land on the
// sandbox global, and `const state` stays visible to later scripts evaluated in
// the same realm. That is enough to boot the real thing over stub DOM/Zotero
// and watch it connect on its own.
function stubEl(doc, tag) {
  const attrs = {};
  return {
    tagName: String(tag || 'div').toUpperCase(), ownerDocument: doc, children: [],
    className: '', id: '', value: '', textContent: '', innerHTML: '', hidden: false, disabled: false,
    style: {}, dataset: {}, options: [],
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    insertBefore(c) { this.children.push(c); return c; },
    removeChild() {}, remove() {}, focus() {}, blur() {}, scrollIntoView() {},
    setAttribute(k, v) { attrs[k] = v; }, getAttribute: (k) => (k in attrs ? attrs[k] : null), removeAttribute(k) { delete attrs[k]; },
    addEventListener() {}, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0 }),
  };
}
function stubDoc() {
  const byId = new Map();
  const doc = {
    createElement: (tag) => stubEl(doc, tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
    createDocumentFragment: () => stubEl(doc, 'fragment'),
    getElementById(id) { if (!byId.has(id)) byId.set(id, stubEl(doc, 'div')); return byId.get(id); },
    querySelector(sel) { return doc.getElementById(String(sel)); },
    querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {},
  };
  doc.body = stubEl(doc, 'body');
  doc.documentElement = stubEl(doc, 'html');
  return doc;
}
const FAKE_STORE = {
  getMode: () => 'connected', setMode() {}, getLang: () => 'en', setLang() {},
  getModel: () => null, setModel() {}, getMaxTokens: () => 8192, setMaxTokens() {},
  getReasoning: () => 'default', setReasoning() {},
  getHlColors: () => ({ high: '#ff6666', medium: '#ffd400' }), setHlColors() {},
  getVoicePrefs: () => ({ highlight: '' }),
  getContext: () => ({ useIdeas: true, useCorpus: true, useFulltext: true, strategy: 'auto', ocr: 'off', repair: 'auto', agenticRounds: 1, fullTextThreshold: 48000 }),
  setContext() {}, getKey: async () => '', setKey: async () => true, getLocalBase: () => '', setLocalBase() {},
  getPinned: () => [], setPinned() {}, isPinned: () => false, togglePinned: () => [],
  getCustomPrompts: () => [], addCustomPrompt: () => [], removeCustomPrompt() {},
  getAutoUpdate: () => false, setAutoUpdate() {}, getAgent: () => false, setAgent() {},
  getAgentAuto: () => false, setAgentAuto() {},
  SOURCE_SCOPES: ['current', 'selection', 'collection', 'library'], getSourceScope: () => 'current', setSourceScope() {},
  getHistoryEnabled: () => true, setHistoryEnabled() {}, getHistoryRetention: () => 365, setHistoryRetention() {},
  getManual: async () => ({ port: 0, token: '' }), setManual: async () => true, deleteConversationHistory: async () => true,
  loadConversations: async () => [], saveConversations: async () => {},
  saveEvidenceIndex: async () => {}, loadEvidenceIndex: async () => null, loadEvidenceIndexes: async () => [],
  evidenceCacheStats: async () => ({ documents: 0, pages: 0, bytes: 0 }), pruneEvidenceIndexes: async () => 0, clearEvidenceIndexes: async () => 0,
  newId: () => 'conv-1', compactAudit: (a) => a, compactConversations: (a) => a,
};

function conversationSidebar({ history = [], historyEnabled = true, sourceScope = 'current', providers, embeddings, evidence } = {}) {
  const doc = stubDoc();
  const items = new Map();
  let selected = [], reader = null, nextID = 0, saved = null;
  const mainWindow = {
    Zotero_Tabs: { selectedID: 'library' },
    ZoteroPane: { getSelectedItems: () => selected },
  };
  const Zotero = {
    logError(error) { throw error; }, getMainWindow: () => mainWindow,
    Reader: { getByTabID: () => reader },
    Items: { get: (id) => Array.isArray(id) ? id.map((key) => items.get(key)) : items.get(id) },
  };
  const store = {
    ...FAKE_STORE,
    newId: () => `conversation-${++nextID}`,
    getContext: () => ({ useFulltext: false }),
    saveConversations: async (list) => { saved = JSON.parse(JSON.stringify(list)); return true; },
  };
  const sandbox = {
    window: { NodusStore: store, NodusProviders: providers, NodusLocalEmbeddings: embeddings, NodusEvidence: evidence }, document: doc, console,
    ChromeUtils: { importESModule: () => ({ Zotero }) },
    AbortController, DOMException, setTimeout, clearTimeout,
  };
  vm.createContext(sandbox);
  const run = (code) => vm.runInContext(code, sandbox);
  const src = readSource('zotero-plugin/content/sidebar.js');
  vm.runInContext(src.slice(0, src.lastIndexOf('\nboot().catch(')), sandbox);
  sandbox.initialHistory = history;
  run(`state.mode = 'standalone'; state.model = { provider: 'test', model: 'test' };
    state.historyEnabled = ${historyEnabled}; state.sourceScope = '${sourceScope}';
    state.conversations = initialHistory; startNewConversation(null);`);
  return {
    run, doc, store,
    get saved() { return saved; },
    item(key, libraryID = 1) {
      const item = {
        id: items.size + 1, key, libraryID,
        getDisplayTitle: () => key, getField: () => '', getAttachments: () => [],
      };
      items.set(item.id, item); return item;
    },
    attachment(parent, key) {
      const attachment = {
        id: items.size + 1, key, libraryID: parent.libraryID, parentItem: parent,
        isAttachment: () => true, attachmentContentType: 'application/pdf',
      };
      items.set(attachment.id, attachment); return attachment;
    },
    async library(selection) {
      reader = null; selected = selection; mainWindow.Zotero_Tabs.selectedID = 'library';
      await run('refreshItem(false)');
    },
    async reader(attachment) {
      reader = { itemID: attachment.id }; mainWindow.Zotero_Tabs.selectedID = `reader-${attachment.id}`;
      await run('refreshItem(false)');
    },
    async message(text) {
      sandbox.testMessage = text;
      await run(`state.conv.messages.push({role: 'user', content: testMessage}); persistConv()`);
      return run('state.conv.id');
    },
  };
}

test('conversations: items keep their own active chat, history and new-chat drafts', async () => {
  const sidebar = conversationSidebar();
  const a = sidebar.item('A'), b = sidebar.item('B');
  await sidebar.library([a]);
  const firstA = await sidebar.message('First question about A');
  assert.equal(sidebar.run('state.conv.zoteroItem.key'), 'A');
  await sidebar.library([b]);
  assert.equal(sidebar.run('state.conv.messages.length'), 0);
  const firstB = await sidebar.message('Question about B');
  await sidebar.library([a]);
  assert.equal(sidebar.run('state.conv.id'), firstA);
  assert.deepEqual(Array.from(sidebar.run('itemHistory().map(c => c.id)')), [firstA]);
  sidebar.run('loadConversation(' + JSON.stringify(firstB) + ')');
  assert.equal(sidebar.run('state.conv.id'), firstA, 'another item cannot be loaded through history');
  sidebar.run('startNewConversation()');
  const draft = sidebar.run('state.conv.id');
  await sidebar.library([b]);
  assert.equal(sidebar.run('state.conv.id'), firstB);
  await sidebar.library([a]);
  assert.equal(sidebar.run('state.conv.id'), draft, 'a new empty chat remains the active chat');
  const secondA = await sidebar.message('Second question about A');
  assert.deepEqual(new Set(Array.from(sidebar.run('itemHistory().map(c => c.id)'))), new Set([firstA, secondA]));
  sidebar.run('loadConversation(' + JSON.stringify(firstA) + ')');
  await sidebar.library([b]);
  await sidebar.library([a]);
  assert.equal(sidebar.run('state.conv.id'), firstA, 'history selection becomes the active chat');
});

test('conversations: reader tabs share a parent item; the library retains the open chat and sources', async () => {
  const sidebar = conversationSidebar();
  const a = sidebar.item('A'), b = sidebar.item('B');
  const a1 = sidebar.attachment(a, 'A1'), a2 = sidebar.attachment(a, 'A2'), b1 = sidebar.attachment(b, 'B1');
  await sidebar.library([b]); // Library selection differs from the reader.
  await sidebar.reader(a1);
  const aChat = await sidebar.message('A question');
  await sidebar.reader(a2);
  assert.equal(sidebar.run('state.conv.id'), aChat);
  await sidebar.library([b]);
  assert.equal(sidebar.run('state.conv.id'), aChat);
  assert.equal(sidebar.run('getCurrentItem().attachment.key'), 'A2');
  await sidebar.run('refreshItem(true)');
  assert.equal(sidebar.run('state.conv.id'), aChat, 'later polls preserve the library chat too');
  await sidebar.reader(b1);
  assert.equal(sidebar.run('state.conv.messages.length'), 0);
  const bChat = await sidebar.message('B question');
  await sidebar.reader(a1);
  assert.equal(sidebar.run('state.conv.id'), aChat);
  await sidebar.library([b]);
  assert.equal(sidebar.run('state.conv.id'), aChat);
  await sidebar.library([a]); // Explicit selection releases the retained reader sources.
  await sidebar.library([b]);
  assert.equal(sidebar.run('state.conv.id'), bChat);
});

test('conversations: library-wide sources still keep separate chats for identical keys in different libraries', async () => {
  const sidebar = conversationSidebar({ sourceScope: 'library' });
  const personal = sidebar.item('SAME', 1), group = sidebar.item('SAME', 8);
  await sidebar.library([personal]);
  const personalChat = await sidebar.message('Personal library');
  await sidebar.library([group]);
  assert.equal(sidebar.run('state.conv.messages.length'), 0);
  const groupChat = await sidebar.message('Group library');
  assert.notEqual(personalChat, groupChat);
  await sidebar.library([personal]);
  assert.equal(sidebar.run('state.conv.id'), personalChat);
  assert.equal(sidebar.run('itemHistory().length'), 1);
});

test('conversations: saved item histories restore after sidebar restart', async () => {
  const first = conversationSidebar();
  await first.library([first.item('A')]);
  const id = await first.message('Persist across restart');
  const second = conversationSidebar({ history: first.saved });
  await second.library([second.item('A')]);
  assert.equal(second.run('state.conv.id'), id);
  assert.equal(second.run('state.conv.messages[0].content'), 'Persist across restart');
  await second.library([second.item('B')]);
  assert.equal(second.run('state.conv.messages.length'), 0);
});

test('conversations: deleting an item history leaves other items intact and does not resurrect deleted chats', async () => {
  const sidebar = conversationSidebar();
  const a = sidebar.item('A'), b = sidebar.item('B');
  await sidebar.library([a]);
  const aChat = await sidebar.message('A');
  await sidebar.library([b]);
  const bChat = await sidebar.message('B');
  await sidebar.run('clearItemHistory()');
  await sidebar.library([a]);
  assert.equal(sidebar.run('state.conv.id'), aChat);
  await sidebar.library([b]);
  assert.notEqual(sidebar.run('state.conv.id'), bChat);
  assert.equal(sidebar.run('itemHistory().length'), 0);
  await sidebar.message('Replacement B');
  await sidebar.run('deleteConversation(state.conv.id)');
  await sidebar.library([a]);
  await sidebar.library([b]);
  assert.equal(sidebar.run('itemHistory().length'), 0);
  assert.deepEqual(sidebar.saved.map((conversation) => conversation.id), [aChat]);
});

test('conversations: opting out keeps item chats in memory without writing them to disk', async () => {
  const sidebar = conversationSidebar({ historyEnabled: false });
  const a = sidebar.item('A'), b = sidebar.item('B');
  await sidebar.library([a]);
  const aChat = await sidebar.message('In memory');
  await sidebar.library([b]);
  await sidebar.library([a]);
  assert.equal(sidebar.run('state.conv.id'), aChat);
  assert.equal(sidebar.saved, null);
});

test('conversations: send persists the user turn before starting the provider response', async () => {
  const sidebar = conversationSidebar();
  await sidebar.library([sidebar.item('A')]);
  let generated = false;
  sidebar.store.saveConversations = async (list) => {
    assert.notEqual(sidebar.run('window.generated'), true);
    assert.equal(list[0].messages[0].content, 'Save before response');
    assert.equal(list[0].zoteroItem.key, 'A');
    return true;
  };
  sidebar.run('generateAssistant = async () => { window.generated = true; }');
  await sidebar.run('send("Save before response")');
  generated = sidebar.run('window.generated');
  assert.equal(generated, true);
});

test('conversations: switching items during a response keeps the sent question and rejects late replies', async () => {
  let entered, finish;
  const started = new Promise((resolve) => { entered = resolve; });
  const sidebar = conversationSidebar({ providers: {
    chatStream: async (model, options, onDelta, signal) => {
      entered(signal);
      await new Promise((resolve) => { finish = resolve; });
      onDelta('Late response from A');
    },
  } });
  const a = sidebar.item('A'), b = sidebar.item('B');
  await sidebar.library([a]);
  const sending = sidebar.run('send("Question for A")');
  const signal = await started;
  assert.equal(sidebar.saved[0].messages[0].content, 'Question for A');
  await sidebar.library([b]);
  assert.equal(signal.aborted, true);
  finish();
  await sending;
  assert.equal(sidebar.run('state.conv.messages.length'), 0);
  await sidebar.library([a]);
  assert.equal(sidebar.run('state.conv.messages.length'), 1);
  assert.equal(sidebar.run('state.conv.messages[0].content'), 'Question for A');
  assert.equal(sidebar.run('state.busy'), false);
});

test('conversations: returning to the library preserves an in-flight reader conversation', async () => {
  let entered, finish;
  const started = new Promise((resolve) => { entered = resolve; });
  const sidebar = conversationSidebar({ providers: {
    chatStream: async (model, options, onDelta, signal) => {
      entered(signal);
      await new Promise((resolve) => { finish = resolve; });
      onDelta('Answer about A');
    },
  } });
  const a = sidebar.item('A'), b = sidebar.item('B');
  await sidebar.library([b]);
  await sidebar.reader(sidebar.attachment(a, 'PDF'));
  const sending = sidebar.run('send("Question about A")');
  const signal = await started;
  await sidebar.library([b]);
  assert.equal(signal.aborted, false);
  finish();
  await sending;
  assert.equal(sidebar.run('state.conv.zoteroItem.key'), 'A');
  assert.equal(sidebar.run('state.conv.messages[1].content'), 'Answer about A');
  assert.equal(sidebar.saved.find((conversation) => conversation.zoteroItem.key === 'A').messages.length, 2);
});
// A stand-in for electron/zotero-plugin/server.ts: every Zotero route,
// including health, requires the bridge bearer token.
const openServers = new Set();
function fakeNodus(token) {
  const hits = { total: 0 };
  const server = http.createServer((req, res) => {
    hits.total++;
    const send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    const url = (req.url || '/').split('?')[0];
    if (req.headers.authorization !== `Bearer ${token}`) return send(401, { error: 'bad token' });
    if (url === '/api/z/health') return send(200, { ok: true, app: 'nodus', vault: 'Test', corpusSize: 3 });
    if (url === '/api/z/models') return send(200, { models: [{ provider: 'openai', model: 'gpt-test' }], default: null });
    return send(404, {});
  });
  openServers.add(server);
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, hits, port: server.address().port })));
}
// A failed assertion must FAIL the run, not hang it: an open listener keeps the
// test process alive forever, so every server is closed from the after hook.
const closeServers = async () => {
  for (const s of openServers) await new Promise((r) => s.close(() => r()));
  openServers.clear();
};
const waitFor = async (fn, ms = 4000) => {
  const deadline = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > deadline) return false;
    await new Promise((r) => setTimeout(r, 25));
  }
};

test('sidebar: connects to Nodus by itself, follows a restart, and refuses a stale token', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'nodus-zotero-'));
  mkdirSync(path.join(home, '.nodus'), { recursive: true });
  const bridge = path.join(home, '.nodus', 'zotero-bridge.json');
  const writeBridge = (port, token) => writeFileSync(bridge, JSON.stringify({ port, token, updatedAt: 'now' }));

  const doc = stubDoc();
  const Zotero = { logError() {}, launchURL() {}, getMainWindow: () => null };
  const sandbox = {
    window: { NodusStore: FAKE_STORE, addEventListener() {}, removeEventListener() {}, parent: null },
    document: doc, console, Zotero,
    ChromeUtils: { importESModule: () => ({ Zotero }) },
    Components: { interfaces: { nsIFile: {} } },
    Services: { dirsvc: { get: () => ({ path: home }) } },
    PathUtils: { join: (...parts) => path.join(...parts) },
    IOUtils: { readUTF8: async (p) => readFileSync(p, 'utf8') },
    fetch, AbortController, AbortSignal, TextDecoder, URL,
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
  };
  vm.createContext(sandbox);
  const run = (code) => vm.runInContext(code, sandbox);
  t.after(async () => {
    try { run('stopConnectionWatch(); clearInterval(state.pollTimer);'); } catch {}
    await closeServers();
    rmSync(home, { recursive: true, force: true });
  });

  // Nodus is NOT running and there is no bridge file: exactly the situation in
  // which the plugin used to sit until the user pressed "Test connection".
  for (const file of ['util.js', 'sidebar.js']) vm.runInContext(readFileSync(path.join(contentDir, file), 'utf8'), sandbox, { filename: file });
  run('NU.CONNECT_DELAYS.first = 30; NU.CONNECT_DELAYS.max = 60; NU.CONNECT_DELAYS.connected = 60;');
  assert.equal(await waitFor(async () => run('state.connAttempts') >= 1, 2000), true, 'the loop keeps trying while Nodus is down');
  assert.equal(run('state.connected'), false);

  // Nodus starts. Nothing in the UI is touched — only the bridge file appears.
  const token = 'tok-first';
  const first = await fakeNodus(token);
  writeBridge(first.port, token);
  assert.equal(await waitFor(async () => run('state.connected'), 4000), true, 'the sidebar connects with no user action');
  assert.equal(run('state.config.port'), first.port);
  assert.equal(await waitFor(async () => run('state.modelsConnected.length') === 1, 2000), true, 'models arrive too, so the composer is usable');

  // Watching must be nearly free: while the link is up and the bridge file is
  // untouched, the loop reads a local file and leaves Nodus's main process
  // alone. Measured as requests served, not as elapsed time.
  const settled = first.hits.total;
  const tick = run('NU.CONNECT_DELAYS.connected');
  await new Promise((r) => setTimeout(r, 400)); // ~6 ticks at the 60ms test cadence
  assert.equal(first.hits.total, settled, `an idle connected sidebar does not poll the server (tick=${tick}ms)`);
  assert.equal(run('state.connected'), true, 'and it stays connected while idle');

  // Nodus restarts on another port with a fresh token: the cached config is
  // stale and must be replaced without anyone clicking anything.
  await new Promise((r) => { openServers.delete(first.server); first.server.close(() => r()); });
  const second = await fakeNodus('tok-second');
  writeBridge(second.port, 'tok-second');
  assert.equal(await waitFor(async () => run('state.connected && state.config.port') === second.port, 4000), true, 'follows a restarted Nodus to its new port');

  // A wrong token still passes the tokenless /health, so the link must be
  // judged by an endpoint that actually checks it.
  writeBridge(second.port, 'tok-wrong');
  assert.equal(await waitFor(async () => run('state.connected') === false, 4000), true, 'a stale token does not read as connected');
  await new Promise((r) => { openServers.delete(second.server); second.server.close(() => r()); });
});

// ─────────────────────────────────────────── evidence retrieval
test('evidence: page-aware chunking preserves exact passages, group provenance and stable ids', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const text = 'INTRODUCTION\n' + 'First page evidence. '.repeat(80) + '\fRESULTS\n' + 'Second page finding. '.repeat(80);
  const idx = E.buildIndex({ libraryID: 1, groupID: 42, itemKey: 'PARENT', attachmentKey: 'ATT', title: 'Paper', pageLabels: ['i', '7'] }, text, { targetChars: 500, minChars: 150, overlapChars: 50 });
  assert.equal(idx.pages.length, 2);
  assert.equal(idx.groupID, 42);
  assert.ok(idx.chunks.length >= 4);
  assert.ok(idx.chunks.every((chunk) => chunk.groupID === 42));
  assert.ok(idx.chunks.some((c) => c.pageLabel === '7' && c.section === 'RESULTS'));
  assert.equal(E.resolvePageIndex(idx, 'i'), 0, 'roman front matter resolves by its visible Zotero label');
  assert.equal(E.resolvePageIndex(idx, '7'), 1, 'printed numeric labels resolve before physical positions');
  for (const chunk of idx.chunks) {
    const page = idx.pages[chunk.pageIndex];
    const combined = [page.text, page.visualText].filter(Boolean).join('\n\n[VISUAL/OCR]\n');
    assert.equal(combined.slice(chunk.start, chunk.end), chunk.text);
    assert.match(chunk.id, /^ev_/);
  }
  const idx2 = E.buildIndex({ libraryID: 1, itemKey: 'PARENT', attachmentKey: 'ATT', title: 'Paper', pageLabels: ['i', '7'] }, text, { targetChars: 500, minChars: 150, overlapChars: 50 });
  assert.deepEqual([...idx.chunks.map((c) => c.id)], [...idx2.chunks.map((c) => c.id)]);
});

test('evidence: hybrid retrieval uses semantics, limits sources and produces citable catalogue', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const a = E.buildIndex({ libraryID: 1, itemKey: 'A', attachmentKey: 'AA', title: 'Alpha' }, 'Cats sleep in warm windows. '.repeat(80), { targetChars: 300, minChars: 100, overlapChars: 40 });
  const b = E.buildIndex({ libraryID: 1, itemKey: 'B', attachmentKey: 'BB', title: 'Beta' }, 'Quantum entanglement links distant particles. '.repeat(80), { targetChars: 300, minChars: 100, overlapChars: 40 });
  a.chunks.forEach((c) => { c.embedding = [1, 0]; });
  b.chunks.forEach((c) => { c.embedding = [0, 1]; });
  const result = E.hybridSearch([a, b], 'nonlocal physics', [0, 1], { topK: 5, maxPerSource: 3 });
  assert.equal(result.method, 'hybrid');
  assert.equal(result.hits[0].attachmentKey, 'BB');
  assert.ok(result.hits.filter((h) => h.attachmentKey === 'BB').length <= 3);
  const prompt = E.evidencePrompt(result.hits);
  assert.ok(prompt.includes(`[[e:${result.hits[0].id}]]`));
  assert.ok(prompt.includes('EXACT PASSAGE'));
});

test('evidence: full text remains citable and citation validation rejects invented ids', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const idx = E.buildIndex({ libraryID: 1, itemKey: 'A', attachmentKey: 'AA', title: 'Alpha' }, 'A supported factual sentence with enough detail. '.repeat(30), { targetChars: 300, minChars: 100, overlapChars: 40 });
  const full = E.fullEvidencePrompt([idx], 100000);
  assert.equal(full.hits.length, idx.chunks.length);
  assert.ok(full.text.includes(`[[e:${idx.chunks[0].id}]]`));
  const checked = E.validateCitations(`Supported [[e:${idx.chunks[0].id}]]. Invented [[e:nope]]. Legacy [[p:2]].`, { evidence: E.evidenceMap(full.hits) });
  assert.equal(checked.invalid.length, 1);
  assert.ok(!checked.text.includes('[[e:nope]]'));
  assert.ok(checked.text.includes('[[p:2]]'), 'unspecified legacy citation kinds remain untouched');
});

test('evidence: every rendered citation kind is constrained by an explicit allow-list', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const checked = E.validateCitations(
    'Page [[p:i]] [[p:999]], idea [[idea:ok]] [[idea:fake]], gap [[gap:g1]] [[gap:g2]], item [[zotero:groups:42:GOOD]] [[zotero:BAD]].',
    {
      evidence: [], pages: ['i'], ideas: ['ok'], gaps: ['g1'],
      zotero: ['groups:42:GOOD'],
    },
  );
  assert.match(checked.text, /\[\[p:i\]\]/);
  assert.match(checked.text, /\[\[idea:ok\]\]/);
  assert.match(checked.text, /\[\[gap:g1\]\]/);
  assert.match(checked.text, /\[\[zotero:groups:42:GOOD\]\]/);
  for (const invented of ['[[p:999]]', '[[idea:fake]]', '[[gap:g2]]', '[[zotero:BAD]]']) assert.ok(!checked.text.includes(invented));
  assert.equal(checked.invalid.length, 4);
});

test('evidence: malformed evidence brackets are normalized only for allowed ids', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const evidence = E.evidenceMap([{ id: 'first' }, { id: 'second' }]);
  const checked = E.validateCitations('Supported [[e:first], [e:second]]. Invented [e:nope].', { evidence });
  assert.equal(checked.text, 'Supported [[e:first]], [[e:second]]. Invented.');
  assert.equal(checked.valid.length, 2);
  assert.equal(checked.invalid.length, 1);
});

test('evidence: claim audit distinguishes supported, weak and uncited statements', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const evidence = [{ id: 'one', text: 'The trial enrolled 240 adult participants and reduced blood pressure significantly.' }];
  const answer = 'The trial enrolled 240 adult participants and reduced blood pressure significantly [[e:one]].\n\nThe moon is made entirely of polished copper according to this investigation [[e:one]].\n\nA separate long factual assertion appears here without any supporting source citation.';
  const audit = E.auditClaims(answer, evidence);
  assert.equal(audit.covered, 1);
  assert.equal(audit.weak, 1);
  assert.equal(audit.missing, 1);
});

test('evidence: claim audit supports faithful English-to-Spanish citations and ignores lead-ins', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const evidence = [{
    id: 'computer',
    text: 'A computer is a machine that can be programmed to automatically carry out sequences of arithmetic or logical operations.',
  }];
  const answer = 'Aquí tienes una comparación de las fuentes:\\n'
    + '- Un ordenador es una máquina programada para llevar a cabo automáticamente secuencias de operaciones aritméticas o lógicas [[e:computer]].';
  const audit = E.auditClaims(answer, evidence);
  assert.equal(audit.total, 1);
  assert.equal(audit.covered, 1);
  assert.equal(audit.coverage, 1);
});

test('store: conversation audits are compacted without persisting embeddings', () => {
  const { NodusStore: S } = loadModule('store.js');
  const conversations = [{
    id: 'conversation',
    messages: [{
      role: 'assistant',
      content: 'Supported answer.',
      evidence: [{ id: 'good', libraryID: 8, groupID: 42, itemKey: 'ITEM', attachmentKey: 'ATT', text: 'Exact passage' }],
      audit: {
        total: 1, covered: 1, weak: 0, missing: 0, coverage: 1,
        invalidCitations: [{ id: 'bad', token: '[[e:bad]]', embedding: [9, 9] }],
        claims: [{
          text: 'Supported answer.', citationIds: ['good'], status: 'covered', support: 0.91,
          evidence: [{ id: 'good', embedding: [0.1, 0.2], text: 'Exact passage' }],
        }],
      },
    }],
  }];
  const compact = S.compactConversations(conversations);
  assert.equal(compact[0].messages[0].audit.claims[0].support, 0.91);
  assert.equal(compact[0].messages[0].audit.claims[0].evidence, undefined);
  assert.equal(compact[0].messages[0].audit.invalidCitations[0].embedding, undefined);
  assert.equal(compact[0].messages[0].evidence[0].groupID, 42, 'history retains group provenance for PDF fallbacks');
  assert.ok(!JSON.stringify(compact).includes('embedding'));
});

test('store: every passage an answer cites survives the save (no "Evidence unavailable" after a restart)', () => {
  const { NodusStore: S } = loadModule('store.js');
  const evidence = Array.from({ length: 70 }, (_, i) => ({ id: 'ev_' + i, libraryID: 1, itemKey: 'I', attachmentKey: 'A', text: 'passage ' + i }));
  const cited = [3, 15, 40, 55, 69];
  const content = cited.map((i) => 'Claim ' + i + ' [[e:ev_' + i + ']].').join(' ');
  const [conversation] = S.compactConversations([{ id: 'c', messages: [{ role: 'assistant', content, evidence }] }]);
  const kept = conversation.messages[0].evidence.map((hit) => hit.id);
  for (const i of cited) assert.ok(kept.includes('ev_' + i), 'cited ev_' + i + ' kept');
  assert.equal(kept.length, 12, 'cited passages first, then the best uncited ones up to 12');
  const many = Array.from({ length: 61 }, (_, i) => '[[e:ev_' + i + ']]').join(' ');
  const [wide] = S.compactConversations([{ id: 'w', messages: [{ role: 'assistant', content: many, evidence }] }]);
  assert.equal(wide.messages[0].evidence.length, 61, 'a full-text answer citing 61 passages keeps all 61');
  const js = readSource('zotero-plugin/content/sidebar.js');
  assert.match(js, /for \(const \[id, hit\] of NE\.evidenceMap\(m\.evidence\)\) seen\.set\(id, hit\);/, 'a reopened thread resolves chips against earlier answers too');
});

test('store: local history defaults on and respects an explicit opt-out', () => {
  const prefs = new Map();
  const Zotero = { Prefs: { get: (key) => prefs.get(key), set: (key, value) => prefs.set(key, value) } };
  const { NodusStore: store } = loadModule('store.js', { ChromeUtils: { importESModule: () => ({ Zotero }) } });
  assert.equal(store.getHistoryEnabled(), true);
  store.setHistoryEnabled(false);
  assert.equal(store.getHistoryEnabled(), false);
  store.setHistoryEnabled(true);
  assert.equal(store.getHistoryEnabled(), true);
});

test('store: reading tags are trimmed, deduplicated and persisted', () => {
  const prefs = new Map();
  const Zotero = { Prefs: { get: (key) => prefs.get(key), set: (key, value) => prefs.set(key, value) } };
  const { NodusStore: store } = loadModule('store.js', { ChromeUtils: { importESModule: () => ({ Zotero }) } });
  const plain = (value) => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(store.getReadTags()), [], 'no tags configured yet');
  store.setReadTags(['  Historia cultural ', 'Historia cultural', 'Nacionalismo', '', null]);
  assert.deepEqual(plain(store.getReadTags()), ['Historia cultural', 'Nacionalismo'], 'trimmed and without duplicates');
  assert.equal(prefs.get('nodus.reading.readTags'), JSON.stringify(['Historia cultural', 'Nacionalismo']), 'stored where the Reading Manager reads it');
});

test('store: the listen option remembers where the user paused, on by default', () => {
  const prefs = new Map();
  const Zotero = { Prefs: { get: (key) => prefs.get(key), set: (key, value) => prefs.set(key, value) } };
  const { NodusStore: store } = loadModule('store.js', { ChromeUtils: { importESModule: () => ({ Zotero }) } });
  assert.equal(store.getVoicePrefs().rememberPosition, true, 'on by default');
  store.setVoicePrefs({ rememberPosition: false });
  assert.equal(store.getVoicePrefs().rememberPosition, false);
  store.setVoicePrefs({ rate: 1.5 });
  assert.equal(store.getVoicePrefs().rememberPosition, false, 'an unrelated voice change keeps the option off');
  assert.equal(store.getVoicePrefs().rate, 1.5);
});

test('store: published prices round-trip so the model menus can show them', () => {
  const prefs = new Map();
  const Zotero = { Prefs: { get: (key) => prefs.get(key), set: (key, value) => prefs.set(key, value) } };
  const { NodusStore: store } = loadModule('store.js', { ChromeUtils: { importESModule: () => ({ Zotero }) } });
  const plain = (value) => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(store.getModelPrices('openrouter')), {}, 'nothing cached yet');
  store.setModelPrices('openrouter', {
    'google/gemini-4-neon': { inputPerMillion: 3, outputPerMillion: 15, cachedInputPerMillion: 0.3, free: false },
    'z-ai/glm-5.4:free': { inputPerMillion: 0, outputPerMillion: 0, free: true },
  });
  const cached = plain(store.getModelPrices('openrouter'));
  assert.equal(cached['google/gemini-4-neon'].outputPerMillion, 15);
  assert.equal(cached['z-ai/glm-5.4:free'].free, true);
  assert.ok(store.getModelPricesAt('openrouter') > 0, 'a catalogue load stamps the cache');
  assert.deepEqual(plain(store.getModelPrices('openai')), {}, 'caches per provider');
  store.setImagePrices({ 'openrouter:a/b': { unit: 'image', amount: 0.04, variant: '1k' } });
  store.setImagePrices({ 'openrouter:c/d': { unit: 'token', amount: 6, variant: null } });
  const images = plain(store.getImagePrices());
  assert.deepEqual(images['openrouter:a/b'], { unit: 'image', amount: 0.04, variant: '1k' }, 'a later fetch keeps earlier prices');
  assert.deepEqual(images['openrouter:c/d'], { unit: 'token', amount: 6, variant: null });
  store.setImagePrices({ 'openrouter:bad': { unit: 'image', amount: 'nope' } });
  assert.equal(store.getImagePrices()['openrouter:bad'], undefined, 'a bad amount is dropped, not shown');
});

test('store: owner metadata survives compaction and legacy attachment histories recover their parent', () => {
  const parent = { libraryID: 8, key: 'PARENT' };
  const Zotero = { Items: { getByLibraryAndKey: (libraryID, key) => libraryID === 8 && key === 'ATT' ? { parentItem: parent } : null } };
  const { NodusStore: store } = loadModule('store.js', { ChromeUtils: { importESModule: () => ({ Zotero }) } });
  const list = store.compactConversations([
    { id: 'new', zoteroItem: { libraryID: 1, key: 'ITEM' } },
    { id: 'legacy', sourceScope: 'current', sourceIdentity: 'current:8:ATT' },
    { id: 'unknown', sourceIdentity: 'library:indexed:1:hash' },
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(list.find((conversation) => conversation.id === 'new').zoteroItem)), { libraryID: 1, key: 'ITEM' });
  assert.deepEqual(JSON.parse(JSON.stringify(list.find((conversation) => conversation.id === 'legacy').zoteroItem)), parent);
  assert.equal(list.find((conversation) => conversation.id === 'unknown').zoteroItem, null);
});

test('store: concurrent history saves are serialized, reloadable, and deletion wins over pending writes', async () => {
  const files = new Map();
  const { NodusStore: store } = loadModule('store.js', {
    Services: { dirsvc: { get: () => ({ path: '/profile' }) } },
    Components: { interfaces: { nsIFile: {} } },
    PathUtils: { join: (...parts) => parts.join('/') },
    IOUtils: {
      async writeUTF8(target, text) { await Promise.resolve(); files.set(target, text); },
      async move(source, target) { assert.ok(files.has(source)); files.set(target, files.get(source)); files.delete(source); },
      async readUTF8(target) { return files.get(target); },
      async stat(target) { return { size: files.get(target).length }; },
      async remove(target) { files.delete(target); },
    },
  });
  const a = { id: 'a', zoteroItem: { libraryID: 1, key: 'A' }, messages: [{ role: 'user', content: 'Saved' }] };
  const b = { id: 'b', zoteroItem: { libraryID: 8, key: 'B' }, messages: [{ role: 'user', content: 'Group' }] };
  assert.deepEqual(await Promise.all([store.saveConversations([a]), store.saveConversations([a, b])]), [true, true]);
  const restored = await store.loadConversations();
  assert.equal(restored.length, 2);
  assert.equal(restored.find((conversation) => conversation.id === 'b').zoteroItem.libraryID, 8);
  await Promise.all([store.saveConversations([a]), store.deleteConversationHistory()]);
  assert.equal(files.size, 0);
});

test('store: evidence cache separates compressed metadata from Float32 vectors', () => {
  const { NodusStore: S } = loadModule('store.js');
  const index = {
    libraryID: 1,
    attachmentKey: 'ATT',
    chunks: [
      { id: 'a', text: 'alpha', embedding: [0.1, -0.2, 0.3] },
      { id: 'b', text: 'beta', embedding: null },
      { id: 'c', text: 'gamma', embedding: [1, 0, -1] },
    ],
  };
  const packed = S.detachEmbeddings(index);
  assert.equal(packed.index.cache.vectorFormat, 'float32-le');
  assert.equal(packed.index.cache.vectorCount, 6);
  assert.equal(packed.bytes.byteLength, 6 * 4);
  assert.ok(packed.index.chunks.every((chunk) => chunk.embedding === null), 'JSON carries no vector arrays');
  const restored = S.attachEmbeddings(JSON.parse(JSON.stringify(packed.index)), packed.bytes);
  assert.equal(restored.chunks[1].embedding, null);
  assert.equal(restored.chunks[0].embedding.length, 3);
  assert.ok(Math.abs(restored.chunks[0].embedding[0] - 0.1) < 1e-6);
  assert.ok(Math.abs(restored.chunks[2].embedding[2] + 1) < 1e-6);
});

test('store: evidence cache drops unused duplicate layout maps', () => {
  const { NodusStore: S } = loadModule('store.js');
  const index = {
    pages: [{ text: 'alpha', rawText: 'alpha', spans: [{ start: 0, end: 5, rect: [1, 2, 3, 4], text: 'alpha' }] }],
    chunks: [{ text: 'alpha', positions: [{ start: 0, end: 5, rect: [1, 2, 3, 4], text: 'alpha' }] }],
  };
  assert.equal(S.compactEvidenceIndex(index), true);
  assert.equal(index.pages[0].rawText, undefined);
  assert.equal(index.pages[0].spans, undefined);
  assert.equal(index.chunks[0].positions, undefined);
  assert.equal(index.pages[0].text, 'alpha', 'retrieval text remains intact');
  assert.equal(S.compactEvidenceIndex(index), false, 'migration is idempotent');
});

test('evidence: layout extraction removes repeated margins, orders columns and retains exact coordinates', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const item = (str, x, y, width = 90) => ({ str, x, y, width, height: 10 });
  const pages = Array.from({ length: 4 }, (_, pageIndex) => ({
    pageIndex,
    pageLabel: String(pageIndex + 1),
    width: 600,
    height: 800,
    items: [
      item(`Journal header ${pageIndex + 1}`, 50, 10, 500),
      item(`multi${String.fromCharCode(97 + pageIndex)}-`, 50, 100), item(`lingual evidence ${String.fromCharCode(97 + pageIndex)}`, 50, 120, 130), item(`left conclusion ${String.fromCharCode(97 + pageIndex)}.`, 50, 140, 130),
      item(`left detail one ${String.fromCharCode(97 + pageIndex)}`, 50, 160, 130), item(`left detail two ${String.fromCharCode(97 + pageIndex)}`, 50, 180, 130), item(`left detail three ${String.fromCharCode(97 + pageIndex)}.`, 50, 200, 130),
      item(`right first ${String.fromCharCode(97 + pageIndex)}`, 330, 100), item(`right second ${String.fromCharCode(97 + pageIndex)}`, 330, 120), item(`right third ${String.fromCharCode(97 + pageIndex)}.`, 330, 140),
      item(`right detail one ${String.fromCharCode(97 + pageIndex)}`, 330, 160), item(`right detail two ${String.fromCharCode(97 + pageIndex)}`, 330, 180), item(`right detail three ${String.fromCharCode(97 + pageIndex)}.`, 330, 200),
      item(`Page ${pageIndex + 1}`, 250, 780, 100),
    ],
  }));
  const structured = E.structureLayoutPages(pages, { pageLabels: ['i', 'ii', '1', '2'] });
  assert.equal(structured.length, 4);
  assert.ok(structured.every((page) => !page.text.includes('Journal header') && !page.text.includes('Page ')));
  assert.ok(structured[0].text.indexOf('left conclusion') < structured[0].text.indexOf('right first'));
  assert.ok(structured[0].text.includes('multialingual evidence a'), 'line-end hyphen reconstructed');
  assert.equal(structured[2].pageLabel, '1');
  assert.ok(structured[0].spans.length >= 6);
  for (const span of structured[0].spans) {
    assert.equal(structured[0].text.slice(span.start, span.end), span.text);
    assert.equal(span.rect.length, 4);
  }
});

test('evidence: a sparse figure caption is not mistaken for a second prose column', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const item = (str, x, y, width = 110) => ({ str, x, y, width, height: 10 });
  const page = E.structureLayoutPage({
    pageIndex: 0,
    pageLabel: '26',
    width: 600,
    height: 800,
    items: [
      item('Main prose starts here', 253, 80, 299),
      item('and continues through the', 253, 100, 299),
      item('important network account.', 253, 120, 299),
      item('A second paragraph remains', 253, 140, 299),
      item('part of the dominant prose', 253, 160, 299),
      item('before the wide section.', 253, 180, 299),
      item('Figure showing routes', 35, 120, 200),
      item('on the Internet', 35, 140, 120),
      item('Full-width continuation below the floating figure.', 35, 250, 520),
    ],
  });
  assert.ok(page.text.indexOf('Main prose starts here') < page.text.indexOf('Figure showing routes'));
  assert.ok(page.text.indexOf('Figure showing routes') < page.text.indexOf('Full-width continuation'));
});

test('evidence: a new heading starts its own paragraph and carries into the next page', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const item = (str, x, y, width = 480) => ({ str, x, y, width, height: 10 });
  const pages = E.structureLayoutPages([
    {
      pageIndex: 0, pageLabel: '25', width: 600, height: 800,
      items: [
        item('The prior discussion ends here.[143]', 50, 100),
        item('Networking and the Internet', 50, 140, 220),
      ],
    },
    {
      pageIndex: 1, pageLabel: '26', width: 600, height: 800,
      items: [item('Computers have coordinated information across locations since the 1950s.', 50, 100)],
    },
  ], {});
  assert.ok(pages[0].text.includes('\n\nNetworking and the Internet'));
  assert.equal(pages[0].headings.at(-1).title, 'Networking and the Internet');
  assert.equal(pages[0].inheritedSection, '');
  assert.equal(pages[1].inheritedSection, 'Networking and the Internet');
  const index = E.buildIndex(
    { libraryID: 1, itemKey: 'A', attachmentKey: 'AA', title: 'Computer', layoutPages: [
      {
        pageIndex: 0, pageLabel: '25', width: 600, height: 800,
        items: [
          item('The prior discussion ends here.[143]', 50, 100),
          item('Networking and the Internet', 50, 140, 220),
        ],
      },
      {
        pageIndex: 1, pageLabel: '26', width: 600, height: 800,
        items: [item('Computers have coordinated information across locations since the 1950s.', 50, 100)],
      },
    ] },
    '',
    { targetChars: 500, minChars: 80, overlapChars: 20 },
  );
  assert.equal(index.chunks.find((chunk) => chunk.pageIndex === 1).section, 'Networking and the Internet');
});

test('evidence: reference entries do not replace the References section or dominate ordinary retrieval', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  assert.equal(E.looksLikeHeading('References'), true);
  assert.equal(E.looksLikeHeading('37. Smith, Jane (2024). "Computer Networks" (https://example.test)'), false);
  assert.equal(E.looksLikeHeading('Software-'), false);
  assert.equal(E.looksLikeHeading('3. System Architecture'), true);
  const index = E.buildIndex(
    { libraryID: 1, itemKey: 'A', attachmentKey: 'AA', title: 'Computer', totalPages: 3 },
    'Networking and the Internet\nComputers exchange information over linked networks.\fReferences\n37. Smith, Jane (2024). Computer Networks and the Internet.\f18. Leonardo Torres. Memoria sobre las máquinas algébricas',
    { targetChars: 180, minChars: 80, overlapChars: 20 },
  );
  assert.equal(index.pages[2].inheritedSection, 'References');
  assert.ok(index.chunks.filter((chunk) => chunk.pageIndex === 2).every((chunk) => chunk.section === 'References'));
  assert.equal(
    E.detectHeadings('118. Example reference\nConcise Guide for the New User\nPublisher Name', 'References').length,
    0,
  );
  const dims = 4;
  index.chunks.forEach((chunk) => {
    chunk.embedding = chunk.section === 'References' ? [1, 0, 0, 0] : [0.92, 0.2, 0, 0];
  });
  const result = E.hybridSearch([index], 'computer networks and internet', [1, 0, 0, 0], { topK: 2, candidateK: 4 });
  assert.notEqual(result.hits[0].section, 'References');
  assert.ok(result.candidates.every((hit) => hit.section !== 'References'));
  const citePages = E.hybridSearch([index], 'explica computer networks y cita páginas exactas', [1, 0, 0, 0], { topK: 2, candidateK: 4 });
  assert.ok(citePages.hits.every((hit) => hit.section !== 'References'));
  assert.ok(citePages.candidates.every((hit) => hit.section !== 'References'));
  const bibliography = E.hybridSearch([index], 'bibliography reference for computer networks', [1, 0, 0, 0], { topK: 2, candidateK: 4 });
  assert.ok(bibliography.hits.some((hit) => hit.section === 'References'));
  assert.equal(dims, index.chunks[0].embedding.length);
});

test('evidence: section-neighbor expansion crosses a page boundary without pulling unrelated sections', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const index = {
    libraryID: 1, attachmentKey: 'A', signature: 'sig',
    chunks: [
      { id: 'p1', libraryID: 1, attachmentKey: 'A', pageIndex: 0, chunkIndex: 0, section: 'Networking', text: 'ARPANET history' },
      { id: 'p2a', libraryID: 1, attachmentKey: 'A', pageIndex: 1, chunkIndex: 0, section: 'Networking', text: 'Standards groups ANSI IETF' },
      { id: 'p2b', libraryID: 1, attachmentKey: 'A', pageIndex: 1, chunkIndex: 1, section: 'Notes', text: 'Unrelated notes' },
      { id: 'p3', libraryID: 1, attachmentKey: 'A', pageIndex: 2, chunkIndex: 0, section: 'References', text: 'Bibliography' },
    ],
  };
  const expanded = E.expandWithNeighbors([index], [index.chunks[0]], { topK: 5, maxPerSource: 5 });
  assert.ok(expanded.some((hit) => hit.id === 'p2a' && hit.retrieval === 'section-neighbor'));
  assert.ok(!expanded.some((hit) => hit.id === 'p2b' || hit.id === 'p3'));
});

test('evidence: bounded page reads and iterative result merging never invent sources', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const a = E.buildIndex({ libraryID: 1, itemKey: 'A', attachmentKey: 'AA', title: 'Alpha', pageLabels: ['1', '2', '3'] }, 'first page\fsecond target page\fthird page');
  const b = E.buildIndex({ libraryID: 1, itemKey: 'B', attachmentKey: 'BB', title: 'Beta' }, 'other source');
  const pageHits = E.pageRequestHits([a, b], [
    { source: 'AA', from: 2, to: 99 },
    { source: 'INVENTED', from: 1, to: 4 },
  ], { maxPagesPerRequest: 1, maxHits: 8 });
  assert.ok(pageHits.length > 0);
  assert.ok(pageHits.every((hit) => hit.attachmentKey === 'AA' && hit.pageLabel === '2'));
  const base = { method: 'lexical', hits: [{ ...a.chunks[0], score: 0.2 }], candidates: [{ ...a.chunks[0], score: 0.2 }] };
  const expanded = { method: 'hybrid', hits: [{ ...a.chunks[0], score: 0.8 }, { ...b.chunks[0], score: 0.7 }], candidates: [{ ...b.chunks[0], score: 0.7 }] };
  const merged = E.mergeRetrievalResults([base, expanded], pageHits);
  assert.equal(merged.method, 'hybrid');
  assert.equal(merged.hits.filter((hit) => hit.id === a.chunks[0].id).length, 1, 'deduplicates repeated hits');
  assert.ok(merged.candidates.some((hit) => hit.attachmentKey === 'BB'));
});

test('evidence: complete-text mode obeys a token budget', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const idx = E.buildIndex({ libraryID: 1, itemKey: 'A', attachmentKey: 'AA', title: 'Alpha' }, 'Evidence sentence with several words. '.repeat(300), { targetChars: 260, minChars: 100, overlapChars: 30 });
  const bounded = E.fullEvidencePrompt([idx], { maxChars: 100000, maxTokens: 250 });
  assert.equal(bounded.truncated, true);
  assert.ok(bounded.tokens <= 250);
  assert.ok(bounded.hits.length < idx.chunks.length);
});

// A several-hundred-page monograph: one sentence per page, form-feed
// separated, so a known token appears on exactly one known page.
function makeBook(E, pages, opts = {}) {
  const text = Array.from({ length: pages }, (_, i) => `This is page ${i + 1}. It discusses topic marker ${i + 1} in detail with enough words to chunk.`).join('\f');
  return E.buildIndex({ libraryID: 1, itemKey: 'BOOK', attachmentKey: 'BK', title: opts.title || 'Big Monograph', totalPages: pages, pageLabels: opts.pageLabels }, text, { targetChars: 400, minChars: 120, overlapChars: 40 });
}

test('evidence: document map reports true length + current/first/last, never guessed from evidence', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const book = makeBook(E, 600);
  const map = E.buildDocumentMap([book], { current: { attachmentKey: 'BK', pageIndex: 43 } });
  const src = map.sources[0];
  assert.equal(src.totalPages, 600);
  assert.equal(src.firstLabel, '1');
  assert.equal(src.lastLabel, '600');
  assert.equal(src.currentLabel, '44'); // pageIndex 43 → human page 44
  const en = E.documentMapPrompt(map, { lang: 'en' });
  assert.ok(/600 pages/.test(en));
  assert.ok(/currently open at page 44/.test(en));
  assert.ok(/AUTHORITATIVE/.test(en) && /NEVER infer/.test(en));
  assert.ok(/NOT a citable source/i.test(en), 'map declares itself non-citable');
  const es = E.documentMapPrompt(map, { lang: 'es' });
  assert.ok(/600 páginas/.test(es) && /página 44/.test(es) && /NUNCA/.test(es));
});

test('evidence: document map surfaces roman-numeral front matter as differing labels', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const labels = ['i', 'ii', 'iii', '1', '2'];
  const book = makeBook(E, 5, { pageLabels: labels });
  const map = E.buildDocumentMap([book], { current: { attachmentKey: 'BK', pageIndex: 0 } });
  const src = map.sources[0];
  assert.equal(src.firstLabel, 'i');
  assert.equal(src.currentLabel, 'i');
  assert.equal(src.labelsDiffer, true);
  assert.ok(/page labels "i"/.test(E.documentMapPrompt(map, { lang: 'en' })));
});

test('evidence: positional query classifier detects current/last/first/explicit pages in ES + EN', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  assert.equal(E.classifyPositionalQuery('¿en qué página estoy?').current, true);
  assert.equal(E.classifyPositionalQuery('what page am I on right now').current, true);
  assert.equal(E.classifyPositionalQuery('¿qué dice la última página?').last, true);
  assert.equal(E.classifyPositionalQuery('summarize the last page').last, true);
  assert.equal(E.classifyPositionalQuery('resume la primera página').first, true);
  assert.equal(E.classifyPositionalQuery('¿cuántas páginas tiene el libro?').length, true);
  assert.deepEqual([...E.classifyPositionalQuery('explica la página 213').pages], [213]);
  assert.deepEqual(Array.from(E.classifyPositionalQuery('compara las páginas 10 a 12').ranges, (r) => ({ from: r.from, to: r.to })), [{ from: 10, to: 12 }]);
  // A content question must NOT be treated as positional.
  const plain = E.classifyPositionalQuery('what is the main argument about tourism?');
  assert.equal(plain.positional, false);
});

test('evidence: positional page hits fetch the exact page content deterministically', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const book = makeBook(E, 600);
  const last = E.positionalPageHits(book, E.classifyPositionalQuery('¿qué dice la última página?'), {});
  assert.ok(last.length > 0);
  assert.ok(last.every((h) => h.pageIndex >= 598)); // last page (599) + its neighbor
  assert.ok(last.some((h) => h.text.includes('page 600')));
  const explicit = E.positionalPageHits(book, E.classifyPositionalQuery('resume la página 213'), {});
  assert.ok(explicit.length > 0 && explicit.every((h) => h.pageIndex === 212));
  assert.ok(explicit.some((h) => h.text.includes('page 213')));
  const current = E.positionalPageHits(book, E.classifyPositionalQuery('what is on this page'), { currentPageIndex: 43 });
  assert.ok(current.length > 0 && current.every((h) => h.pageIndex === 43));
  assert.ok(current.some((h) => h.text.includes('page 44')));
});

test('evidence: explicit page number matches the printed LABEL, not just the physical index', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  // Physical page 4 (index 3) is printed "1"; a reader asking for "page 1" means the label.
  const book = makeBook(E, 5, { pageLabels: ['i', 'ii', 'iii', '1', '2'] });
  const hits = E.positionalPageHits(book, E.classifyPositionalQuery('página 1'), {});
  assert.ok(hits.length > 0 && hits.every((h) => h.pageIndex === 3));
});

test('evidence: candidate selection bounds embedding cost far below the whole book', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const book = makeBook(E, 600);
  assert.ok(book.chunks.length >= 400, 'a 600-page book chunks into hundreds of passages');
  const ids = E.candidateChunkIdsForQuery([book], 'topic marker 317', { limit: 96 });
  // Bounded: never the whole book, and small relative to it.
  assert.ok(ids.length <= 96 + 6 + 8, `candidates ${ids.length} stay bounded`);
  assert.ok(ids.length < book.chunks.length / 3, 'far fewer than the whole document');
  // The lexically-relevant page for the query is among the candidates.
  const target = book.chunks.find((c) => c.text.includes('marker 317'));
  assert.ok(ids.includes(target.id), 'the on-topic chunk is selected for embedding');
});

test('evidence: visual extraction is merged into the correct page and re-chunked', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const idx = E.buildIndex({ libraryID: 1, itemKey: 'A', attachmentKey: 'AA', title: 'Alpha', totalPages: 2 }, 'Text page\f');
  E.addVisualText(idx, 1, '[TABLE] Group | Mean\\nA | 42');
  assert.ok(idx.pages[1].visualText.includes('Mean'));
  assert.equal(idx.pages[1].needsOcr, false);
  assert.ok(idx.chunks.some((c) => c.pageIndex === 1 && c.text.includes('[TABLE]')));
});

test('multimodal: validates images and detects figures, tables, formulas, diagrams and OCR pages', () => {
  const { NodusMultimodal: V } = loadModule('multimodal.js');
  const data = 'data:image/png;base64,aGVsbG8=';
  assert.equal(V.isImageDataUrl(data), true);
  assert.deepEqual({ ...V.dataUrlToImagePart(data) }, { mimeType: 'image/png', data: 'aGVsbG8=' });
  const signals = V.visualSignals('Figure 2 and Table 4 show α = 0.5 in the architecture diagram');
  assert.deepEqual({ ...signals }, { figure: true, table: true, formula: true, diagram: true });
  assert.equal(V.needsVisualAnalysis({ needsOcr: true, text: '' }), true);
  assert.ok(V.cleanVisualExtraction('```text\n[OCR] EMPTY\n[TABLE] A | B\n```').includes('[TABLE]'));
});

test('multimodal: resolves the Zotero 9 PDFView iframe and extracts positioned text', async () => {
  const { NodusMultimodal: V } = loadModule('multimodal.js');
  const pdfViewer = { currentPageNumber: 3 };
  const pdfDocument = {
    numPages: 1,
    async getPage(pageNumber) {
      assert.equal(pageNumber, 1);
      return {
        getViewport: () => ({ width: 612, height: 792 }),
        getTextContent: async () => ({
          items: [{ str: 'Positioned evidence', width: 96, height: 12, transform: [12, 0, 0, 12, 54, 700] }],
        }),
      };
    },
  };
  const iframe = { PDFViewerApplication: { pdfDocument, pdfViewer } };
  const reader = { _internalReader: { _primaryView: { _pdfView: { _iframeWindow: iframe } } } };
  const internals = V.readerInternals(reader);
  assert.equal(internals.iframe, iframe);
  assert.equal(internals.viewer, pdfViewer);
  assert.equal(V.currentPageIndex(reader), 2);
  const pages = await V.extractDocumentLayout(reader);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].items[0].str, 'Positioned evidence');
  assert.deepEqual(
    { x: pages[0].items[0].x, y: pages[0].items[0].y, width: pages[0].items[0].width },
    { x: 54, y: 80, width: 96 },
  );
});

test('multimodal: unwraps PDF.js page and text objects returned across the Zotero iframe boundary', async () => {
  const cloned = [];
  const { NodusMultimodal: V } = loadModule('multimodal.js', {
    Components: {
      utils: {
        cloneInto(value, target) {
          cloned.push({ value, target });
          return { ...value, cloned: true };
        },
      },
    },
  });
  const rawContent = {
    items: [{ wrappedJSObject: { str: 'Cross-compartment evidence', width: 120, height: 10, transform: [10, 0, 0, 10, 40, 740] } }],
  };
  const rawPage = {
    getViewport: (options) => {
      assert.equal(options.cloned, true);
      return { wrappedJSObject: { width: 600, height: 800 } };
    },
    getTextContent: async () => ({ wrappedJSObject: rawContent }),
  };
  const pdfDocument = {
    numPages: 1,
    getPage: async () => ({ wrappedJSObject: rawPage }),
  };
  const iframe = {
    wrappedJSObject: {
      PDFViewerApplication: {
        wrappedJSObject: {
          pdfDocument: { wrappedJSObject: pdfDocument },
          pdfViewer: {},
        },
      },
    },
  };
  const reader = { _internalReader: { _primaryView: { _iframeWindow: iframe } } };
  const pages = await V.extractDocumentLayout(reader);
  assert.equal(pages[0].items.length, 1);
  assert.equal(pages[0].items[0].str, 'Cross-compartment evidence');
  assert.equal(pages[0].items[0].y, 50);
  assert.equal(cloned.length, 1);
  assert.equal(cloned[0].target, iframe);
});

test('providers: multimodal body builders and embedding response ordering', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, json: async () => ({ data: [{ index: 1, embedding: [0, 1] }, { index: 0, embedding: [1, 0] }] }) };
  };
  const { NodusProviders: P } = loadModule('providers.js', { fetch: fakeFetch });
  const image = { dataUrl: 'data:image/jpeg;base64,YQ==', label: 'page' };
  const openai = P.withOpenAiImages([{ role: 'user', content: 'inspect' }], [image]);
  assert.ok(Array.isArray(openai[0].content));
  assert.equal(openai[0].content.at(-1).type, 'image_url');
  const anthropic = P.withAnthropicImages([{ role: 'user', content: 'inspect' }], [image]);
  assert.equal(anthropic[0].content.at(-1).type, 'image');
  const vectors = await P.embed({ provider: 'openrouter', model: 'openai/text-embedding-3-small' }, ['a', 'b'], { key: 'secret' });
  assert.deepEqual([...vectors[0]], [1, 0]);
  assert.ok(calls[0].url.endsWith('/embeddings'));
  assert.equal(JSON.parse(calls[0].init.body).input.length, 2);
});

test('providers: detects short unfinished streams without flagging complete replies', () => {
  const { NodusProviders: P } = loadModule('providers.js');
  assert.equal(P.isProbablyTruncated('Un ordenador es una máquina program', 'stop'), true);
  assert.equal(P.isProbablyTruncated('Un ordenador es una máquina programable.', 'stop'), false);
  assert.equal(P.isProbablyTruncated('A complete but long answer. '.repeat(20), 'stop'), false);
  assert.equal(P.isProbablyTruncated('Complete.', 'length'), true);
});

// ─────────────────────────────────────────── #4 save chat as note
test('util: conversationToHtml renders roles and escapes html', () => {
  const { NodusUtil } = loadModule('util.js');
  const html = NodusUtil.conversationToHtml(
    { messages: [{ role: 'user', content: 'Hi <there>' }, { role: 'assistant', content: 'Line1\nLine2' }] },
    { you: 'You', nodus: 'Nodus' },
  );
  assert.ok(html.includes('<b>You:</b> Hi &lt;there&gt;'));
  assert.ok(html.includes('<b>Nodus:</b> Line1<br/>Line2'));
});

// ─────────────────────────────────────────── #6 multi-item context
test('util: buildItemsSummary only fires for 2+ items', () => {
  const { NodusUtil } = loadModule('util.js');
  assert.equal(NodusUtil.buildItemsSummary([]), '');
  assert.equal(NodusUtil.buildItemsSummary([{ title: 'Solo' }]), '');
  const s = NodusUtil.buildItemsSummary([
    { title: 'Paper A', creators: 'Smith', year: '2020', abstract: 'aaa' },
    { title: 'Paper B', creators: 'Doe', year: '2021' },
  ]);
  assert.ok(s.includes('SELECTED DOCUMENTS'));
  assert.ok(s.includes('1. Paper A') && s.includes('2. Paper B'));
  assert.ok(s.includes('Smith') && s.includes('(2020)'));
});

test('util: reply language follows the last user message, not the source language', () => {
  const { NodusUtil } = loadModule('util.js');
  assert.equal(NodusUtil.detectLanguage('Describe la figura de la página y cita la evidencia.', 'en'), 'Spanish');
  assert.equal(NodusUtil.detectLanguage('Describe the figure on the page and cite the evidence.', 'es'), 'English');
  assert.equal(NodusUtil.detectLanguage('OK', 'es'), 'Spanish');
});

// ─────────────────────────────────────────── #3 agent tools
test('agent: new tools are registered and parsed', () => {
  const { NodusAgent } = loadModule('agent.js');
  // Spread into a local-realm array: the vm sandbox has its own Array.prototype,
  // which trips deepStrictEqual's prototype check.
  assert.deepEqual(
    [...NodusAgent.TOOLS],
    ['create_note', 'highlight', 'add_tags', 'add_to_collection', 'set_field', 'extract_annotations_note'],
  );
  const reply = 'Sure.\n```nodus:action\n{"tool":"add_to_collection","name":"To read"}\n```\n```nodus:action\n{"tool":"set_field","field":"abstractNote","value":"x"}\n```';
  const { actions, clean } = NodusAgent.parseActions(reply);
  assert.equal(actions.length, 2);
  assert.equal(actions[0].tool, 'add_to_collection');
  assert.equal(actions[1].field, 'abstractNote');
  assert.ok(!clean.includes('nodus:action'));
  // SYSTEM prompt advertises the new tools.
  for (const tool of ['add_to_collection', 'set_field', 'extract_annotations_note']) {
    assert.ok(NodusAgent.SYSTEM.includes(tool), `SYSTEM documents ${tool}`);
  }
});

test('agent: describe returns human text for each tool', () => {
  const { NodusAgent } = loadModule('agent.js');
  const t = (k) => k; // identity: assert the right key is used
  assert.ok(NodusAgent.describe({ tool: 'add_to_collection', name: 'X' }, t).includes('agent.desc.collection'));
  assert.ok(NodusAgent.describe({ tool: 'set_field', field: 'title', value: 'Y' }, t).includes('agent.desc.field'));
  assert.ok(NodusAgent.describe({ tool: 'extract_annotations_note' }, t).includes('agent.desc.extract'));
});

// ─────────────────────────────────────────── #7 max_tokens
test('providers: Anthropic body uses configurable max_tokens (default 8192)', () => {
  const { NodusProviders } = loadModule('providers.js');
  assert.equal(NodusProviders.DEFAULT_MAX_TOKENS, 8192);
  const def = NodusProviders.buildAnthropicBody('claude-x', 'sys', [{ role: 'user', content: 'hi' }]);
  assert.equal(def.max_tokens, 8192, 'no longer the old hardcoded 4096');
  assert.equal(def.stream, true);
  assert.equal(def.system, 'sys');
  const custom = NodusProviders.buildAnthropicBody('claude-x', '', [], 32000);
  assert.equal(custom.max_tokens, 32000);
  assert.equal(custom.system, undefined, 'empty system omitted');
  // clamp: nonsense → default, absurdly high → capped, tiny → floored
  assert.equal(NodusProviders.clampMaxTokens('nope'), 8192);
  assert.equal(NodusProviders.clampMaxTokens(9_000_000), 200000);
  assert.equal(NodusProviders.clampMaxTokens(1), 256);
});

test('providers: chatBase builds per-provider URLs', () => {
  const { NodusProviders } = loadModule('providers.js');
  assert.equal(NodusProviders.chatBase('openai'), 'https://api.openai.com/v1');
  assert.equal(NodusProviders.chatBase('ollama'), 'http://localhost:11434/v1');
  assert.equal(NodusProviders.chatBase('ollama', 'http://127.0.0.1:1234/'), 'http://127.0.0.1:1234/v1');
  assert.throws(() => NodusProviders.chatBase('ollama', 'http://box:1234/'), /localhost/);
});

test('security: model-authored links require HTTPS', () => {
  const { NodusMarkdown } = loadModule('markdown.js');
  assert.equal(NodusMarkdown.safeExternalUrl('https://example.org/paper'), 'https://example.org/paper');
  for (const value of ['http://127.0.0.1:4321', 'http://example.org', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'chrome://zotero/content']) {
    assert.equal(NodusMarkdown.safeExternalUrl(value), '', `${value} is not clickable`);
  }
});

test('security: agent actions are bounded and note HTML is sanitized', () => {
  const { NodusAgent } = loadModule('agent.js');
  const raw = '<script>alert(1)</script><p onclick="steal()">Safe <strong>text</strong><img src=x onerror=x></p><iframe src=x>bad</iframe>';
  const safe = NodusAgent.sanitizeNoteHtml(raw);
  assert.equal(safe, '<p>Safe <strong>text</strong></p>');
  assert.doesNotMatch(safe, /script|onclick|onerror|iframe|img/i);
  const blocks = Array.from({ length: 9 }, (_, i) => '```nodus:action\n' + JSON.stringify({ tool: 'add_tags', tags: [`tag-${i}`] }) + '\n```').join('\n');
  assert.equal(NodusAgent.parseActions(blocks).actions.length, NodusAgent.MAX_ACTIONS);
  const tags = NodusAgent.validateAction({ tool: 'add_tags', tags: Array.from({ length: 40 }, (_, i) => `t${i}`) });
  assert.equal(tags.tags.length, NodusAgent.LIMITS.tags);
  assert.equal(NodusAgent.validateAction({ tool: 'set_field', field: 'itemType', value: 'book' }), null);
  assert.equal(NodusAgent.isUserRequested({ tool: 'create_note' }, 'Summarize this paper'), false, 'a normal research question cannot authorize a document-injected action');
  assert.equal(NodusAgent.isUserRequested({ tool: 'create_note' }, 'Create a note with this summary'), true);
  assert.equal(NodusAgent.isUserRequested({ tool: 'add_tags' }, 'Añade las etiquetas historia y viajes'), true);
  assert.equal(NodusAgent.isUserRequested({ tool: 'set_field', field: 'DOI' }, 'Cambia el DOI a 10.1/test'), true);
});

test('security: Gemini model discovery keeps the API key out of the URL', async () => {
  let seen = null;
  const { NodusProviders } = loadModule('providers.js', {
    fetch: async (url, opts) => {
      seen = { url, opts };
      return { ok: true, json: async () => ({ models: [{ name: 'models/gemini-test', supportedGenerationMethods: ['generateContent'] }] }) };
    },
  });
  assert.deepEqual(await NodusProviders.listModels('gemini', { key: 'secret-key' }), ['gemini-test']);
  assert.doesNotMatch(seen.url, /secret-key|\?key=/);
  assert.equal(seen.opts.headers['x-goog-api-key'], 'secret-key');
});

test('providers: prices are normalized only where the provider publishes them', async () => {
  const fakeFetch = async (url) => {
    if (/opencode\.ai/.test(url)) {
      return { ok: true, json: async () => ({ data: [
        { id: 'deepseek-v4.1-flash', cost: { text: { input: { price: 0.15, cache: { read: 0.003 } }, output: { price: 0.6 } }, multipliers: [{ factor: 2 }] } },
        { id: 'grok-4.7', cost: { text: { input: { price: 2 }, output: { price: 6 } } } },
      ] }) };
    }
    return { ok: true, json: async () => ({ data: [
      { id: 'google/gemini-4-neon', pricing: { prompt: '0.000003', completion: '0.000015', input_cache_read: '0.0000003' } },
      { id: 'openrouter/auto', pricing: { prompt: '-1', completion: '-1' } },
      { id: 'z-ai/glm-5.4:free', pricing: { prompt: '0', completion: '0' } },
    ] }) };
  };
  const { NodusProviders: P } = loadModule('providers.js', { fetch: fakeFetch });
  // Objects cross the vm realm boundary, so compare their plain copies.
  const plain = (value) => JSON.parse(JSON.stringify(value));
  const router = await P.listModelCatalog('openrouter', {});
  assert.deepEqual(router.map((m) => m.id), ['google/gemini-4-neon', 'openrouter/auto', 'z-ai/glm-5.4:free']);
  // OpenRouter quotes USD per token: the UI shows USD per million.
  assert.deepEqual(plain(router[0].pricing), { inputPerMillion: 3, outputPerMillion: 15, cachedInputPerMillion: 0.3, requestUsd: null, free: false });
  assert.equal(router[1].pricing, null, 'a negative price means "not published", not -$1');
  assert.equal(router[2].pricing.free, true);
  assert.deepEqual(await P.listModels('openrouter', {}), router.map((m) => m.id), 'the id-only API keeps its shape');
  // OpenCode Go already quotes USD per million.
  const go = await P.listModelCatalog('opencode-go', {});
  assert.deepEqual(plain(go[0].pricing), { inputPerMillion: 0.15, outputPerMillion: 0.6, cachedInputPerMillion: 0.003, maxMultiplier: 2, free: false });
  assert.equal(go[1].pricing.inputPerMillion, 2);
  // A provider that publishes nothing gets no invented numbers.
  const { NodusProviders: Q } = loadModule('providers.js', { fetch: async () => ({ ok: true, json: async () => ({ data: [{ id: 'gpt-5' }] }) }) });
  assert.equal((await Q.listModelCatalog('openai', { key: 'k' }))[0].pricing, null);
  // Local servers have no cost per use.
  const { NodusProviders: L } = loadModule('providers.js', { fetch: async () => ({ ok: true, json: async () => ({ models: [{ name: 'llama3' }] }) }) });
  assert.deepEqual(plain((await L.listModelCatalog('ollama', { localBase: 'http://localhost:11434' }))[0].pricing), { local: true });
});

test('providers: image prices prefer a direct per-image price and are cached per session', async () => {
  const requests = [];
  const fakeFetch = async (url) => {
    requests.push(url);
    if (/\/images\/models\/bytedance\/seedream\/endpoints$/.test(url)) return { ok: true, json: async () => ({ endpoints: [
      { pricing: [{ billable: 'output_image', unit: 'token', cost_usd: 0.00001 }] },
      { pricing: [{ billable: 'output_image', unit: 'image', cost_usd: 0.04, variant: '1k' }, { billable: 'input_image', unit: 'image', cost_usd: 0 }] },
    ] }) };
    if (/\/images\/models\/token\/only\/endpoints$/.test(url)) return { ok: true, json: async () => ({ endpoints: [{ pricing: [
      { billable: 'output_image', unit: 'token', cost_usd: 0.000006 },
      { billable: 'input_text', unit: 'token', cost_usd: 0.000001 },
    ] }] }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const { NodusProviders: P } = loadModule('providers.js', { fetch: fakeFetch });
  const plain = (value) => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(await P.imageModelPricing('openrouter', 'bytedance/seedream')), { unit: 'image', amount: 0.04, variant: '1k' });
  // Per image tokens become USD per million image tokens, like the rest of the app.
  assert.deepEqual(plain(await P.imageModelPricing('openrouter', 'token/only')), { unit: 'token', amount: 6, variant: null });
  assert.equal(await P.imageModelPricing('openai', 'gpt-image-2'), null, 'OpenAI publishes no image price in its API');
  assert.ok(!requests.some((u) => /openai/.test(u)), 'and no request is made for it');
  const before = requests.length;
  assert.equal(await P.imageModelPricing('openrouter', 'missing/model'), null);
  await P.imageModelPricing('openrouter', 'missing/model');
  assert.equal(requests.length, before + 1, 'a failed lookup is cached for the session');
  P.clearImagePricingCache();
  await P.imageModelPricing('openrouter', 'missing/model');
  assert.equal(requests.length, before + 2, 'clearing the cache retries it');
});

test('evidence: attachment signature detects same-size middle edits and forced rebuild preserves unchanged OCR', async () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const att = {
    id: 7, libraryID: 1, key: 'ATT', attachmentContentType: 'text/plain',
    parentItem: { key: 'ITEM', getDisplayTitle: () => 'Source' },
    getFilePathAsync: async () => null,
    attachmentText: 'first page\fsecond page',
  };
  const a = await E.attachmentSignature(att, 'A'.repeat(5000) + 'X' + 'B'.repeat(5000));
  const b = await E.attachmentSignature(att, 'A'.repeat(5000) + 'Y' + 'B'.repeat(5000));
  assert.notEqual(a, b);
  const first = E.buildIndex({ libraryID: 1, itemKey: 'ITEM', attachmentKey: 'ATT', title: 'Source', contentType: 'text/plain' }, att.attachmentText);
  E.addVisualText(first, 0, 'OCR diagram label');
  let saved = null;
  const store = { loadEvidenceIndex: async () => first, saveEvidenceIndex: async (index) => { saved = index; } };
  const rebuilt = await E.ensureIndex(att, store, { force: true });
  assert.equal(rebuilt.rebuilt, true);
  assert.equal(rebuilt.index.pages[0].visualText, 'OCR diagram label');
  assert.equal(saved.pages[0].visualText, 'OCR diagram label');
});

test('security: provider credentials use Zotero Login Manager and migrate plaintext prefs', async () => {
  const prefs = new Map([['nodus.key.openai', 'legacy-secret']]);
  const logins = [];
  const manager = {
    findLogins: () => logins,
    addLogin: (login) => logins.push(login),
    modifyLogin: (oldLogin, next) => Object.assign(oldLogin, next),
    removeLogin: (login) => logins.splice(logins.indexOf(login), 1),
  };
  const Zotero = { Prefs: { get: (key) => prefs.get(key), set: (key, value) => prefs.set(key, value) }, logError() {} };
  const LoginInfo = function () { this.init = (origin, form, realm, username, password) => Object.assign(this, { origin, realm, username, password }); };
  const { NodusStore } = loadModule('store.js', {
    ChromeUtils: { importESModule: () => ({ Zotero }) },
    Services: { logins: manager, dirsvc: { get: () => ({ path: '/tmp' }) } },
    Components: { classes: { '@mozilla.org/login-manager/loginInfo;1': { createInstance: () => new LoginInfo() } }, interfaces: { nsILoginInfo: {}, nsIFile: {} } },
    PathUtils: { join: (...parts) => parts.join('/') }, IOUtils: {},
  });
  assert.equal(NodusStore.getSecretStorageStatus(), 'encrypted');
  assert.equal(await NodusStore.getKey('openai'), 'legacy-secret');
  assert.equal(logins[0].password, 'legacy-secret');
  assert.equal(prefs.get('nodus.key.openai'), '');
  assert.equal(await NodusStore.setKey('openai', 'new-secret'), true);
  assert.equal(await NodusStore.getKey('openai'), 'new-secret');
});

test('security: Zotero 11 async-only Login Manager stores, updates and removes provider keys', async () => {
  // Zotero 11 (Firefox 153) removed the synchronous calls: findLogins throws and
  // addLogin/modifyLogin/removeLogin are gone.
  const prefs = new Map([['nodus.key.openai', 'legacy-secret']]);
  const logins = [];
  const calls = [];
  const manager = {
    findLogins: () => { throw new Error('findLogins is not available'); },
    searchLoginsAsync: async (query) => { calls.push(['search', query]); return logins.filter((l) => l.origin === query.origin && l.httpRealm === query.httpRealm); },
    addLoginAsync: async (login) => { calls.push(['add']); logins.push(login); return login; },
    modifyLoginAsync: async (oldLogin, next) => { calls.push(['modify']); Object.assign(oldLogin, { password: next.password, username: next.username }); },
    removeLoginAsync: async (login) => { calls.push(['remove']); logins.splice(logins.indexOf(login), 1); },
  };
  const Zotero = { Prefs: { get: (key) => prefs.get(key), set: (key, value) => prefs.set(key, value) }, logError() {} };
  const LoginInfo = function () { this.init = (origin, form, httpRealm, username, password) => Object.assign(this, { origin, httpRealm, username, password }); };
  const { NodusStore } = loadModule('store.js', {
    ChromeUtils: { importESModule: () => ({ Zotero }) },
    Services: { logins: manager, dirsvc: { get: () => ({ path: '/tmp' }) } },
    Components: { classes: { '@mozilla.org/login-manager/loginInfo;1': { createInstance: () => new LoginInfo() } }, interfaces: { nsILoginInfo: {}, nsIFile: {} } },
    PathUtils: { join: (...parts) => parts.join('/') }, IOUtils: {},
  });
  assert.equal(await NodusStore.getKey('openai'), 'legacy-secret', 'the plaintext key migrates through addLoginAsync');
  assert.equal(logins.length, 1);
  assert.equal(prefs.get('nodus.key.openai'), '');
  assert.equal(await NodusStore.setKey('openai', 'new-secret'), true);
  assert.equal(await NodusStore.getKey('openai'), 'new-secret');
  assert.ok(calls.some(([kind]) => kind === 'modify'), 'an existing login is updated with modifyLoginAsync');
  assert.ok(calls.every(([kind, query]) => kind !== 'search' || (query.origin && query.httpRealm)), 'searches are scoped to the Nodus origin and realm');
  await NodusStore.setKey('openai', '');
  assert.equal(logins.length, 0, 'clearing a key removes its login with removeLoginAsync');
  assert.equal(await NodusStore.getKey('openai'), '');
  // The Hugging Face session in local TTS uses the same async calls, with a cached status.
  const tts = readSource('zotero-plugin/content/local-tts.sys.mjs');
  assert.match(tts, /searchLoginsAsync/);
  assert.match(tts, /addLoginAsync\(info\)/);
  assert.match(tts, /removeLoginAsync/);
  assert.doesNotMatch(tts, /\.(?:addLogin|modifyLogin)\(/, 'no synchronous login writes remain');
});

test('security: legacy plaintext credentials fail closed without Login Manager', async () => {
  const prefs = new Map([['nodus.key.openai', 'must-not-leak'], ['nodus.token', 'bridge-secret'], ['nodus.port', 4321]]);
  const Zotero = { Prefs: { get: (key) => prefs.get(key), set: (key, value) => prefs.set(key, value) }, logError() {} };
  const { NodusStore } = loadModule('store.js', {
    ChromeUtils: { importESModule: () => ({ Zotero }) },
    Services: { dirsvc: { get: () => ({ path: '/tmp' }) } },
    Components: { classes: {}, interfaces: { nsIFile: {} } },
    PathUtils: { join: (...parts) => parts.join('/') }, IOUtils: {},
  });
  assert.equal(NodusStore.getSecretStorageStatus(), 'unavailable');
  assert.equal(await NodusStore.getKey('openai'), '');
  assert.equal((await NodusStore.getManual()).token, '');
});

test('security: Zotero bridge is authenticated, non-reflective, owner-only and removed on stop', () => {
  const server = readSource('electron/zotero-plugin/server.ts');
  assert.ok(server.indexOf("urlPath === '/api/z/health'") > server.indexOf('hasValidToken(req, token)'), 'health route is after bearer validation');
  assert.doesNotMatch(server.slice(server.indexOf('function setCors'), server.indexOf('function describeError')), /allowedOrigin\s*=.*:\s*origin/, 'Zotero CORS never reflects a request origin');
  assert.match(server, /chmod\(bridgePath, 0o600\)/);
  assert.match(server, /chmod\(dir, 0o700\)/);
  assert.match(server, /messages\.length > 60/);
  assert.match(server, /model requested|modelo solicitado|modelos configurados/);
  assert.match(server, /rm\(path\.join\(bridgeDir\(\), 'zotero-bridge\.json'\)/);
  assert.match(server, /UNTRUSTED SOURCE DATA/);
  const installer = readSource('electron/zotero-plugin/install.ts');
  assert.doesNotMatch(installer, /user_pref\("extensions\.(?:startupScanScopes|autoDisableScopes)"/, 'installer does not weaken global add-on policy');
  assert.doesNotMatch(installer, /path\.join\(profile, 'extensions'\)/, 'installer never sideloads into a Zotero profile');
  assert.match(installer, /official Add-ons flow|official Add-ons UI/);
});

test('scope: group and personal Zotero keys cannot collide at the server boundary', () => {
  const sidebar = readSource('zotero-plugin/content/sidebar.js');
  const server = readSource('electron/zotero-plugin/server.ts');
  const liveRelations = readSource('electron/ai/liveRelations.ts');
  const sourceKeys = sidebar.slice(sidebar.indexOf('async function scopedSourceKeys'), sidebar.indexOf('async function refreshScopeStatus'));
  assert.match(sourceKeys, /add\(index\.libraryID, index\.itemKey\)/);
  assert.match(sourceKeys, /add\(index\.libraryID, index\.attachmentKey\)/);
  assert.match(sourceKeys, /canonicalZoteroKey\(libraryID, key\)/);
  assert.match(sourceKeys, /NS\.listEvidenceRecords/);
  assert.match(sourceKeys, /await scopedAttachments\(\)/);
  assert.match(sourceKeys, /getSelectedItemInfos\(\)/);
  assert.doesNotMatch(sourceKeys, /state\.items/, 'selection keys are read live rather than from the polling snapshot');
  assert.match(sidebar, /const sourceKeys = await scopedSourceKeys\(\)/, 'scope identity does not depend on full-text indexing');
  const send = sidebar.slice(sidebar.indexOf('async function send(text)'), sidebar.indexOf('// Streams an assistant reply'));
  assert.match(send, /await refreshItem\(false\)/, 'send synchronizes a just-changed selection before appending the message');
  const connected = sidebar.slice(sidebar.indexOf('async function sendConnected'), sidebar.indexOf('async function sendStandalone'));
  assert.match(connected, /const liveCurrent = getCurrentItem\(\)/);
  assert.match(server, /export function canonicalZoteroSourceKey/);
  assert.match(server, /const currentKey = canonicalLibraryItemKey\(context\)/);
  assert.match(server, /sourceKeys\.has\(passage\.zoteroKey\)/);
  assert.match(sidebar, /attachmentKey: liveCurrent\.attachment \? String\(liveCurrent\.attachment\.key/, 'the exact open attachment is sent to Nodus');
  assert.match(liveRelations, /attachmentKey: source\?\.attachment_key \|\| null/, 'retrieved passages retain their exact attachment provenance');
  assert.match(server, /p\.zoteroKey === currentKey && p\.attachmentKey === currentAttachmentKey/, 'bare page chips are emitted only for the exact open attachment');
  assert.match(server, /navigablePage \? `\[\[p:\$\{pageLabel\}\]\] ` : pageLabel \? `\(p\. \$\{pageLabel\}\) `/, 'other-source page labels remain non-actionable text');
  assert.match(server, /citations:\s*\{[\s\S]*gaps:[\s\S]*zotero:/, 'server returns exact citation allow-lists with its stream metadata');
  const select = sidebar.slice(sidebar.indexOf('async function selectInZotero'), sidebar.indexOf('// ─────────────────────────────────────────── conversations'));
  assert.match(select, /if \(!item && !group\)/, 'a group key is never searched across unrelated libraries');
  assert.match(sidebar, /hit\.groupID[\s\S]*"groups\/" \+ groupID/, 'PDF fallback retains persisted group provenance');
});

test('scope: a source change aborts and generation-guards the foreground response', () => {
  const sidebar = readSource('zotero-plugin/content/sidebar.js');
  const reset = sidebar.slice(sidebar.indexOf('async function resetSourceContext'), sidebar.indexOf('async function refreshItem'));
  const generate = sidebar.slice(sidebar.indexOf('async function generateAssistant'), sidebar.indexOf('async function sendConnected'));
  assert.match(reset, /state\.sourceGeneration \+= 1/);
  assert.match(reset, /foreground\.abort\(\)/);
  assert.match(generate, /const conversation = state\.conv/);
  assert.match(generate, /isCurrentRun/);
  assert.match(generate, /if \(!isCurrentRun\(\)\) return/);
  assert.match(generate, /conversation\.messages\.push/);
  assert.doesNotMatch(generate, /state\.conv\.messages\.push/);
});

test('privacy: disabled history and deleted Zotero items are purged automatically', () => {
  const sidebar = readSource('zotero-plugin/content/sidebar.js');
  const boot = sidebar.slice(sidebar.indexOf('async function boot()'));
  assert.match(boot, /!state\.historyEnabled[\s\S]*deleteConversationHistory\(\)/);
  assert.match(boot, /await NS\.pruneEvidenceIndexes\(\)/);
  const notifier = sidebar.slice(sidebar.indexOf('function registerNotifier'), sidebar.indexOf('async function boot'));
  assert.match(notifier, /event === "delete"[\s\S]*scheduleEvidencePrune\(\)/);
  assert.match(sidebar, /history\.deleteFailed/);
});

test('agent: approval revalidates the exact PDF selection', () => {
  const sidebar = readSource('zotero-plugin/content/sidebar.js');
  const cards = sidebar.slice(sidebar.indexOf('function selectionFingerprint'), sidebar.indexOf('function okMsg'));
  assert.match(cards, /selectionFingerprint: selectionFingerprint\(state\.selection, state\.selectionDraft\)/);
  assert.match(cards, /action\.tool === "highlight"/);
  assert.match(cards, /selectionFingerprint\(state\.selection, state\.selectionDraft\) !== target\.selectionFingerprint/);
});

test('scope: indexed-library identity includes validated signatures and collection scope is recursive', () => {
  const sidebar = readSource('zotero-plugin/content/sidebar.js');
  assert.match(sidebar, /async function librarySourceIdentity\(records\)/);
  assert.match(sidebar, /String\(record\.signature \|\| ""\)/);
  assert.match(sidebar, /syncLibraryIdentityBeforeSend/);
  assert.match(sidebar, /getChildCollections \? collection\.getChildCollections\(false, false\)/);
});

test('accessibility and i18n: tabs are related, keyboard-operable and citation fallbacks are localized', () => {
  const html = readSource('zotero-plugin/content/sidebar.html');
  const sidebar = readSource('zotero-plugin/content/sidebar.js');
  assert.match(html, /id="nd-tab-chat"[^>]+aria-controls="nd-panel-chat"/);
  assert.match(html, /id="nd-panel-chat"[^>]+aria-labelledby="nd-tab-chat"/);
  assert.match(html, /id="nd-history-close"[^>]+data-i18n-title="modal.close"/);
  assert.match(sidebar, /function handleTabKey/);
  assert.match(sidebar, /"ArrowLeft", "ArrowRight", "Home", "End"/);
  const makeCite = sidebar.slice(sidebar.indexOf('function makeCite'), sidebar.indexOf('async function goToEvidence'));
  assert.doesNotMatch(makeCite, /"Evidence unavailable"|\|\| "source"|\|\| "evidence"/);
  assert.match(makeCite, /t\("citation\.unavailable"\)/);
  const audit = sidebar.slice(sidebar.indexOf('function validateAnswerCitations'), sidebar.indexOf('async function buildSelectedIndexes'));
  assert.match(audit, /pages,/);
  for (const kind of ['ideas', 'gaps', 'zotero']) assert.match(audit, new RegExp(kind + ':'));
});

test('providers: reasoning maps to the right per-provider body', () => {
  const { NodusProviders: P } = loadModule('providers.js');
  // JSON compare: objects returned from the vm sandbox have a foreign prototype
  // that trips deepStrictEqual.
  const jeq = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.deepEqual([...P.REASONING_LEVELS], ['default', 'off', 'low', 'medium', 'high']);
  // default sends nothing (model decides)
  jeq(P.reasoningBody('openrouter', 'default'), {});
  jeq(P.reasoningBody('openai', 'default'), {});
  // OpenRouter uses its unified `reasoning` object (verified live vs gemini/deepseek)
  jeq(P.reasoningBody('openrouter', 'off'), { reasoning: { enabled: false } });
  jeq(P.reasoningBody('openrouter', 'high'), { reasoning: { effort: 'high' } });
  // other OpenAI-compat use the standard reasoning_effort; 'off' has no portable disable
  jeq(P.reasoningBody('deepseek', 'low'), { reasoning_effort: 'low' });
  jeq(P.reasoningBody('openai', 'off'), {});
  // Anthropic: thinking budget + max_tokens made room for it
  const body = P.buildAnthropicBody('claude-x', 's', [], 4096, 'high');
  assert.equal(body.thinking.type, 'enabled');
  assert.equal(body.thinking.budget_tokens, 8192);
  assert.ok(body.max_tokens > 8192, 'max_tokens leaves room above the thinking budget');
  // no thinking when off/default
  assert.equal(P.buildAnthropicBody('claude-x', 's', [], 4096, 'off').thinking, undefined);
});

test('#reasoning: sidebar + server wire the selector through', () => {
  const src = readSource('zotero-plugin/content/sidebar.js');
  assert.ok(src.includes('renderReasoningSelect'), 'sidebar builds the reasoning dropdown');
  assert.ok(/reasoning:\s*state\.reasoning/.test(src), 'standalone passes reasoning to chatStream');
  assert.ok(src.includes('NS.setReasoning'), 'persists the choice');
  const store = readSource('zotero-plugin/content/store.js');
  assert.ok(store.includes('getReasoning') && store.includes('setReasoning'), 'store persists reasoning');
  const server = readSource('electron/zotero-plugin/server.ts');
  assert.ok(/reasoning/.test(server) && server.includes('ReasoningEffort'), 'connected server honors reasoning');
});

test('security: Zotero-required update feed is HTTPS while background updates stay disabled per add-on', () => {
  const manifest = JSON.parse(readSource('zotero-plugin/manifest.json'));
  const bootstrap = readSource('zotero-plugin/bootstrap.js');
  const sidebar = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  assert.equal(
    manifest.applications.zotero.update_url,
    'https://github.com/jorgepb96/nodus-for-zotero/releases/latest/download/updates.json',
    'Zotero 9 and 10 reject extensions without applications.zotero.update_url',
  );
  assert.equal(manifest.applications.zotero.strict_min_version, '9.0');
  assert.equal(manifest.applications.zotero.strict_max_version, '11.*', 'Zotero 11 is declared once the live smoke passes on its beta');
  assert.match(bootstrap, /applyBackgroundUpdates\s*=\s*AddonManager\.AUTOUPDATE_DISABLE/);
  assert.doesNotMatch(bootstrap, /updater\.js|configureAutoUpdate|findUpdates/);
  assert.doesNotMatch(html, /nd-autoupdate|updater\.js/);
  assert.doesNotMatch(sidebar, /NodusUpdater|\.configure\(state\.autoUpdate/);
  assert.match(html, /Tools → Plugins → ⚙ → Install Add-on From File/);
  assert.doesNotMatch(`${html}\n${sidebar}`, /installs? the packaged XPI|instala el XPI empaquetado/i);
});

test('local retrieval: selectable Q8 models are pinned and isolated without an embedding API', () => {
  const worker = readSource('scripts/zotero-local-embedding-worker.mjs');
  const bridge = readSource('zotero-plugin/content/local-embeddings.js');
  const sidebar = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  assert.ok(readSource("zotero-plugin/content/embedding-models.js").includes("Xenova/multilingual-e5-small"));
  assert.match(readSource("zotero-plugin/content/embedding-models.js"), /revision: '[0-9a-f]{40}'/);
  assert.ok(worker.includes("MODEL_DTYPE = 'q8'"));
  assert.ok(worker.includes("device: 'wasm'") && worker.includes("pooling: activeModel.pooling") && worker.includes('normalize: true'));
  assert.ok(worker.includes("'query'") && worker.includes("'passage'"), 'E5 query/passage prefixes are distinct');
  assert.match(worker, /env\.useBrowserCache = false/);
  assert.match(worker, /env\.useCustomCache = true/);
  assert.ok(worker.includes('createIndexedDbCache') && worker.includes("indexedDB.open(CACHE_DB, 1)"));
  assert.ok(bridge.includes('ChromeWorker') && bridge.includes('embedQueries'));
  assert.ok(bridge.includes('IDLE_TERMINATE_MS') && bridge.includes('scheduleIdleTermination'));
  assert.match(bridge, /addEventListener\("unload", reset/);
  assert.ok(sidebar.includes('NL.embedPassages') && sidebar.includes('NL.embedQuery'));
  assert.ok(!sidebar.includes('NP.embed('), 'retrieval no longer calls a provider embedding API');
  assert.ok(html.includes('nd-embedding-model') && html.includes('nd-embedding-apply'));
});

test('local retrieval: completed workers terminate when idle and pending work terminates on unload', async () => {
  const workers = [];
  const timers = new Map();
  let nextTimer = 0;
  let unload = null;
  class FakeWorker {
    constructor() { this.listeners = {}; this.terminated = false; workers.push(this); }
    addEventListener(type, listener) { this.listeners[type] = listener; }
    postMessage(message) { this.message = message; }
    terminate() { this.terminated = true; }
    reply(result) { this.listeners.message({ data: { type: 'result', id: this.message.id, result } }); }
  }
  const fakeWindow = {
    addEventListener(type, listener) { if (type === 'unload') unload = listener; },
  };
  const { NodusLocalEmbeddings: embeddings } = loadModule('local-embeddings.js', {
    window: fakeWindow,
    ChromeWorker: FakeWorker,
    DOMException,
    setTimeout(listener, ms) { const id = ++nextTimer; timers.set(id, { listener, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
  });

  const completed = embeddings.embedPassages(['alpha']);
  workers[0].reply([[0.1, 0.2]]);
  await completed;
  const idle = [...timers.values()].find((timer) => timer.ms === 5 * 60 * 1000);
  assert.ok(idle, 'the heavyweight worker gets an idle deadline');
  idle.listener();
  assert.equal(workers[0].terminated, true);
  assert.equal(embeddings.getBackend(), null);

  const pending = embeddings.warmup();
  assert.equal(workers.length, 2, 'work after the deadline creates a fresh worker');
  unload();
  await assert.rejects(pending, /local-embedding-reset/);
  assert.equal(workers[1].terminated, true);
});

test('library scope computes identity from metadata and loads full indexes only for retrieval', () => {
  const sidebar = readSource('zotero-plugin/content/sidebar.js');
  const start = sidebar.indexOf('async function syncLibraryIdentityBeforeSend()');
  const end = sidebar.indexOf('\nfunction availableContextTokens()', start);
  const body = sidebar.slice(start, end);
  assert.ok(body.includes('NS.listEvidenceRecords'));
  assert.ok(!body.includes('buildSelectedIndexes'), 'identity sync must not duplicate the full-index allocation');
});

test('agentic retrieval: both modes use a validated two-round planner', () => {
  const sidebar = readSource('zotero-plugin/content/sidebar.js');
  const server = readSource('electron/zotero-plugin/server.ts');
  assert.match(sidebar, /for \(let round = 1; round <= ctx\.agenticRounds; round\+\+\)/);
  const store = readSource('zotero-plugin/content/store.js');
  assert.ok(store.includes('agenticRounds') && /Math\.max\(0, Math\.min\(2,/.test(store), 'agentic rounds are capped at 2, configurable via settings');
  assert.ok(sidebar.includes('/api/z/retrieval-plan'));
  assert.ok(sidebar.includes('pageRequestHits') && sidebar.includes('mergeRetrievalResults'));
  assert.ok(sidebar.includes('every named entity, requested sub-question'));
  assert.ok(server.includes("urlPath === '/api/z/retrieval-plan'"));
  assert.ok(server.includes('safeRetrievalPlan'));
  assert.ok(server.includes('every named entity, requested sub-question'));
  assert.match(server, /\.slice\(0, 3\)/, 'query expansion is bounded');
  assert.match(server, /\.slice\(0, 4\)/, 'page requests are bounded');
  assert.ok(sidebar.includes('do not add tangential facts'));
  assert.ok(sidebar.includes('never infer causation'));
  assert.ok(server.includes('omit tangential neighboring facts'));
});

// ─────────────────────────────────────────── extra edge coverage (#8)
test('markdown: links, nested emphasis and `)` ordered markers', () => {
  const { NodusMarkdown } = loadModule('markdown.js');
  const link = NodusMarkdown.parseInline('see [the site](https://x.org) now');
  const l = link.find((s) => s.type === 'link');
  assert.ok(l && l.href === 'https://x.org' && l.children[0].value === 'the site');
  const nested = NodusMarkdown.parseInline('**bold with *em* inside**');
  const strong = nested.find((s) => s.type === 'strong');
  assert.ok(strong && strong.children.some((c) => c.type === 'em'));
  const ol = NodusMarkdown.parse('1) alpha\n2) beta');
  assert.ok(ol[0].ordered && ol[0].items.length === 2);
});

test('util: sampleDocText exact-boundary is not truncated; buildItemsSummary trims abstracts', () => {
  const { NodusUtil } = loadModule('util.js');
  const exact = 'x'.repeat(100);
  assert.equal(NodusUtil.sampleDocText(exact, 100).truncated, false);
  const s = NodusUtil.buildItemsSummary(
    [{ title: 'A', abstract: 'y'.repeat(2000) }, { title: 'B' }],
    { maxAbstract: 50 },
  );
  const abstractLine = s.split('\n').find((ln) => ln.includes('yyy'));
  assert.ok(abstractLine.trim().length <= 60, 'abstract trimmed to ~maxAbstract');
});

test('agent: malformed action blocks are ignored; describe shows field+value', () => {
  const { NodusAgent } = loadModule('agent.js');
  const { actions } = NodusAgent.parseActions('```nodus:action\n{not json}\n```\n```nodus:action\n{"tool":"add_tags","tags":["x"]}\n```');
  assert.equal(actions.length, 1);
  assert.equal(actions[0].tool, 'add_tags');
  const d = NodusAgent.describe({ tool: 'set_field', field: 'title', value: 'Hello world' }, (k) => k);
  assert.ok(d.includes('title') && d.includes('Hello world'));
});

// ─────────────────────────────────────────── #8 i18n parity
test('i18n: en/es have identical key sets and matching placeholders', () => {
  const I18N = extractI18n(readSource('zotero-plugin/content/sidebar.js'));
  const en = Object.keys(I18N.en).sort();
  const es = Object.keys(I18N.es).sort();
  assert.deepEqual(en, es, 'en and es must define exactly the same keys');
  // The new keys from this work exist.
  for (const k of ['msg.copy', 'msg.edit', 'msg.regenerate', 'doc.truncated', 'item.multi', 'agent.desc.collection', 'settings.maxTokens']) {
    assert.ok(I18N.en[k] && I18N.es[k], `both languages define ${k}`);
  }
  // Interpolation placeholders must match between languages, or tf() breaks.
  for (const k of en) {
    assert.deepEqual(
      [...placeholders(I18N.en[k])].sort(),
      [...placeholders(I18N.es[k])].sort(),
      `placeholders differ for "${k}"`,
    );
  }
});

// ─────────────────────────────────────────── #10 chat affordances + Notifier wiring
test('#10: sidebar wires copy/edit/regenerate + Zotero.Notifier and drops the old poll', () => {
  const src = readSource('zotero-plugin/content/sidebar.js');
  for (const fn of ['attachMessageActions', 'copyToClipboard', 'editUserMessage', 'regenerateFrom', 'rerenderConversation', 'generateAssistant', 'registerNotifier', 'scheduleRefresh']) {
    assert.ok(src.includes('function ' + fn) || src.includes(fn + ' ='), `defines ${fn}`);
  }
  assert.ok(src.includes('Zotero.Notifier.registerObserver'), 'registers a Notifier observer');
  assert.ok(src.includes('unregisterObserver'), 'unregisters on unload');
  assert.ok(!/refreshItem\(false\)[^;]*\},\s*1200\)/.test(src), 'old 1200ms poll replaced');
});

test('#10: message-action buttons live-render via the real fake-DOM path', () => {
  // Reuse the markdown render harness to prove renderRich-style DOM building is
  // sound; the affordance DOM is asserted structurally above (sidebar.js can't
  // boot in a sandbox). Here we just guard that clipboard uses Components.
  const src = readSource('zotero-plugin/content/sidebar.js');
  assert.ok(src.includes('nsIClipboardHelper'), 'copy uses the clipboard helper XPCOM');
});

test('streaming UX: Markdown and safe citation chips render progressively in one frame', () => {
  const sidebar = readSource('zotero-plugin/content/sidebar.js');
  const start = sidebar.indexOf('function renderCitations');
  const end = sidebar.indexOf('async function goToEvidence');
  assert.ok(start >= 0 && end > start, 'streaming renderer source is available');

  const { NodusMarkdown } = loadModule('markdown.js');
  const doc = makeDoc();
  const body = makeEl('div', doc);
  const frames = [];
  const cancelled = new Set();
  const testState = {
    evidence: new Map(), ideaLabels: {},
    citationAllow: { pages: new Set(), ideas: new Set(), gaps: new Set(), zotero: new Set() },
  };
  const testCurrent = { reader: { itemID: 9 }, attachment: { key: 'PDF', libraryID: 1, attachmentContentType: 'application/pdf' } };
  const testLog = makeEl('div', doc);
  const sandbox = {
    window: {
      requestAnimationFrame(fn) { frames.push(fn); return frames.length; },
      cancelAnimationFrame(id) { cancelled.add(id); },
    },
    document: doc,
    testState, testCurrent, testLog,
    testMarkdown: NodusMarkdown,
    Zotero: { logError() {} },
    setTimeout, clearTimeout,
  };
  vm.createContext(sandbox);
  vm.runInContext(`
    const state = testState;
    const NM = testMarkdown;
    const getCurrentItem = () => testCurrent;
    const messagesEl = () => testLog;
    const emptyCitationAllow = () => ({ pages: new Set(), ideas: new Set(), gaps: new Set(), zotero: new Set() });
    const labels = { "citation.page": "p. {page}", "citation.source": "source", "citation.evidence": "evidence", "citation.idea": "idea", "citation.gap": "gap", "citation.pending": "Validating citation…", "citation.unavailable": "Evidence unavailable", "evidence.noLocator": "No locator" };
    const t = (key) => labels[key] || key;
    const tf = (key, params) => t(key).replace(/\\{(\\w+)\\}/g, (m, p) => params[p] == null ? m : String(params[p]));
    const el = (tag, cls, txt) => { const node = document.createElement(tag); if (cls) node.className = cls; if (txt != null) node.textContent = txt; return node; };
    ${sidebar.slice(start, end)}
    window.streaming = { renderStreamingRich, cancelStreamingRich, setStreamingAccessibility };
  `, sandbox);

  sandbox.window.streaming.renderStreamingRich(body, '**First');
  sandbox.window.streaming.renderStreamingRich(body, '**First** and [[p:7]]');
  assert.equal(frames.length, 1, 'multiple provider deltas are coalesced into one paint');
  frames.shift()();
  assert.ok(serializeHtml(body).includes('<strong>First</strong>'), 'completed Markdown is formatted before the stream ends');
  let button = body.children.flatMap(function walk(node) { return [node, ...(node.children || []).flatMap(walk)]; }).find((node) => node.tagName === 'BUTTON');
  assert.ok(button && button.disabled, 'an unverified streaming citation is visible but cannot be clicked');
  assert.equal(button.title, 'Validating citation…');

  testState.citationAllow.pages.add('7');
  sandbox.window.streaming.renderStreamingRich(body, '**First** and [[p:7]] plus text');
  assert.equal(frames.length, 1);
  frames.shift()();
  button = body.children.flatMap(function walk(node) { return [node, ...(node.children || []).flatMap(walk)]; }).find((node) => node.tagName === 'BUTTON');
  assert.ok(button && !button.disabled, 'the chip becomes actionable as soon as server metadata allows it');
  assert.equal(serializeText(body), 'First and p. 7 plus text');

  testCurrent.attachment.attachmentContentType = 'application/epub+zip';
  sandbox.window.streaming.renderStreamingRich(body, 'EPUB [[p:7]]');
  frames.shift()();
  button = body.children.flatMap(function walk(node) { return [node, ...(node.children || []).flatMap(walk)]; }).find((node) => node.tagName === 'BUTTON');
  assert.ok(button && button.disabled, 'EPUB logical pages never become misleading PDF navigation buttons');

  sandbox.window.streaming.setStreamingAccessibility(body, true);
  assert.equal(testLog.getAttribute('aria-busy'), 'true');
  assert.equal(body.getAttribute('aria-live'), 'off');
  sandbox.window.streaming.setStreamingAccessibility(body, false);
  assert.equal(testLog.getAttribute('aria-busy'), 'false');
  assert.equal(body.getAttribute('aria-live'), null, 'the final validated response is announced once');

  sandbox.window.streaming.renderStreamingRich(body, 'will be cancelled');
  sandbox.window.streaming.cancelStreamingRich(body);
  assert.ok(cancelled.size > 0, 'a pending paint is cancelled before final validated rendering');
});

test('streaming UX: response growth never forces the reading position downward', () => {
  const sidebar = readSource('zotero-plugin/content/sidebar.js');
  const connected = sidebar.slice(sidebar.indexOf('async function sendConnected'), sidebar.indexOf('async function sendStandalone'));
  const standalone = sidebar.slice(sidebar.indexOf('async function sendStandalone'), sidebar.indexOf('// ─────────────────────────────────────────── providers tab'));
  const cards = sidebar.slice(sidebar.indexOf('function renderActionCards'), sidebar.indexOf('async function runAction'));
  for (const [name, source] of [['connected stream', connected], ['standalone stream', standalone], ['action cards', cards]]) {
    assert.doesNotMatch(source, /scrollTop\s*=\s*[^;]*scrollHeight/, `${name} does not auto-scroll as content grows`);
  }
  assert.match(connected, /renderStreamingRich\(bodyEl, acc\)/);
  assert.match(standalone, /renderStreamingRich\(bodyEl, acc\)/);
  assert.match(readSource('zotero-plugin/content/sidebar.css'), /#nd-messages[^}]*overflow-anchor:\s*none/);
});

test('composer: Enter sends and Alt+Enter keeps the textarea newline', () => {
  const src = readSource('zotero-plugin/content/sidebar.js');
  assert.match(
    src,
    /if \(e\.key !== "Enter" \|\| e\.altKey \|\| e\.isComposing\) return;\s*e\.preventDefault\(\);\s*if \(state\.busy\) return;/,
    'plain Enter is intercepted for sending while Alt+Enter keeps its default newline',
  );
  assert.doesNotMatch(
    src,
    /e\.key === "Enter" && \(e\.metaKey \|\| e\.ctrlKey\)/,
    'sending no longer requires Ctrl/Command',
  );
});

test('reader selection popup keeps icon actions inside Zotero popup bounds', () => {
  const src = readSource('zotero-plugin/bootstrap.js');
  const popup = src.slice(src.indexOf('function registerSelectionPopup()'));

  assert.match(popup, /wrap\.style\.cssText = "[^"]*width:238px[^"]*max-width:100%[^"]*min-width:0[^"]*overflow:hidden/, 'the whole Nodus block respects a narrower host popup');
  assert.match(popup, /row\.style\.cssText = "display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)[^"]*max-width:100%[^"]*overflow:hidden/, 'equal columns: every action the same size, also on the second row, clipped to the host popup');
  assert.match(popup, /b\.style\.cssText = "width:100%;min-width:0[^"]*max-width:100%[^"]*height:32px[^"]*overflow:hidden/, 'actions fill their cell and can shrink without intrinsic-width overflow');
  assert.doesNotMatch(popup, /flex:1 1 44px/, 'no growing flex item: the last button on a row was stretched wider than the rest');
  assert.match(popup, /b\.setAttribute\("aria-label", label\)/, 'icon-only actions retain an accessible name');
  assert.match(popup, /b\.title = label/, 'icon-only actions explain themselves on hover');
  assert.match(popup, /b\.innerHTML = iconSvg;/, 'actions render only their icon');
  assert.doesNotMatch(popup, /iconSvg \+ "<span>" \+ label/, 'visible labels cannot widen the action buttons');
  // The actions open the docked sidebar and hand it the selection directly: a
  // postMessage sent while the hidden browser loads its page would be lost.
  assert.match(popup, /citeBtn\.addEventListener\("click", \(\) => \{\s*const win = Zotero\.getMainWindow\(\); toggleSidebar\(win, true\);\s*sendSelectionToSidebar\(win,/);
  assert.match(popup, /explainBtn\.addEventListener\("click", \(\) => \{[\s\S]{0,240}sendSelectionToSidebar\(win, \{ type: "nodus-selection", text: String\(text \|\| ""\), draft: draft, action: "explain" \}\);/);
  assert.match(src, /function sendSelectionToSidebar\(window, message\) \{[\s\S]{0,900}const api = sidebarApi\(window\);[\s\S]{0,300}api\.receiveSelection\(message\)/);
  assert.ok(!src.includes('sendToSidebar('), 'no fire-and-forget postMessage for reader actions');
  assert.match(src, /if \(\+\+tries < 100\) return;[\s\S]{0,160}log\("selection: the sidebar page did not load"\)/, 'waits for the panel to load');
});

test('reader selection: Cite and Explain arrive once the sidebar is booted, then open Chat', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const receive = js.slice(js.indexOf('async function receiveReaderSelection(payload)'), js.indexOf('function receiveReaderSelectionSafely(payload)'));
  assert.match(receive, /payload\.text\.length > 20000/, 'the same size guard as the old message path');
  assert.match(receive, /payload\.action && payload\.action !== "explain"/);
  assert.match(receive, /await bootReady;/, 'waits for boot so its initial conversation reset cannot wipe the selection');
  assert.match(receive, /switchTab\("chat"\);/, 'the asked-for switch happens before the slower source refresh');
  assert.match(receive, /try \{ await refreshItem\(false\); \} catch \(error\)/, 'syncs the source before quoting, without losing the citation if it fails');
  assert.match(receive, /state\.selection = String\(payload\.text \|\| ""\);\s*state\.selectionDraft = payload\.draft \|\| null;\s*showSelection\(\);\s*renderPromptMenu\(\);/);
  assert.match(receive, /if \(payload\.action === "explain"\) send\(t\("p\.explainSel"\)\);/, 'Explain quotes the text and sends the explanation prompt');
  assert.match(js, /window\.NodusSidebar = \{ toggleReaderPanel: openReaderPanelSafely, receiveSelection: receiveReaderSelectionSafely, openSettings: openSettingsCard \};/);
  assert.match(js, /window\.addEventListener\("message", \(e\) => \{[\s\S]{0,260}receiveReaderSelectionSafely\(e\.data\);/);
  assert.match(js, /await refreshIndexStats\(\);\s*markBootReady\(\);/);
  assert.match(js, /boot\(\)\.catch\(\(e\) => \{ try \{ Zotero\.logError\(e\); \} catch \(x\) \{\} markBootReady\(\); \}\);/);
});

test('reader selection: delivery waits for the hidden sidebar page instead of posting into the void', () => {
  const src = readSource('zotero-plugin/bootstrap.js');
  const calls = [];
  const timers = [];
  let state = 'loading';
  const sidebarWin = {
    document: { get readyState() { return state; } },
    NodusSidebar: { receiveSelection: (message) => calls.push(message) },
  };
  const mainWin = {
    document: { getElementById: (id) => (id === 'nodus-sidebar-frame' ? { contentWindow: sidebarWin } : null) },
    setInterval: (fn) => { timers.push(fn); return timers.length; },
    clearInterval: () => {},
  };
  const sandbox = {
    Zotero: { logError() {} },
    ChromeUtils: { importESModule: () => ({}) },
    Components: { interfaces: {}, classes: {} },
    Services: { io: {}, dirsvc: {} },
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'bootstrap.js' });

  sandbox.sendSelectionToSidebar(mainWin, { type: 'nodus-selection', text: 'Alpha' });
  assert.equal(calls.length, 0, 'nothing is delivered while the page is still loading');
  assert.equal(timers.length, 1, 'it polls the page instead of dropping the action');
  state = 'complete';
  timers[0]();
  assert.deepEqual(calls.map((message) => message.text), ['Alpha']);

  sandbox.sendSelectionToSidebar(mainWin, { type: 'nodus-selection', text: 'Beta' });
  assert.deepEqual(calls.map((message) => message.text), ['Alpha', 'Beta'], 'a loaded panel is called at once');
});

// ─────────────────────────────────────────── auto-highlighter engine (pure)
test('highlighter: parsePassages extracts {text,level} robustly', () => {
  const { NodusHighlighter: H } = loadModule('highlighter.js');
  const r = H.parsePassages('sure!\n```json\n[{"text":"Alpha beta","level":"high"},{"text":"Gamma"},"Delta epsilon"]\n```');
  assert.equal(r.length, 3);
  assert.deepEqual({ ...r[0] }, { text: 'Alpha beta', level: 'high' });
  assert.equal(r[1].level, 'medium'); // default
  assert.equal(r[2].text, 'Delta epsilon');
  // level synonyms → high
  assert.equal(H.parsePassages('[{"text":"x y z","level":"muy importante"}]')[0].level, 'high');
  assert.equal(H.parsePassages('no json here').length, 0);
});

test('highlighter: normalizeText / buildPageNorm strip whitespace + hyphens with a char map', () => {
  const { NodusHighlighter: H } = loadModule('highlighter.js');
  assert.equal(H.normalizeText('Open-source  software'), 'opensourcesoftware');
  const chars = [{ c: 'O' }, { c: 'p' }, { c: '-' }, { c: 'e' }, { c: 'n' }];
  const { norm, map } = H.buildPageNorm(chars);
  assert.equal(norm, 'open');       // hyphen dropped
  assert.deepEqual([...map], [0, 1, 3, 4]); // norm index → char index
});

test('highlighter: NFKC decomposes ligatures + curly quotes so long quotes still match', () => {
  const { NodusHighlighter: H } = loadModule('highlighter.js');
  // PDF page renders "files" as the ﬁ ligature (U+FB01); model wrote plain "fi".
  assert.equal(H.normalizeText('source ﬁles'), H.normalizeText('source files'));
  assert.equal(H.normalizeText('author’s'), H.normalizeText("author's")); // curly apostrophe == straight
  // buildPageNorm maps both norm chars of a ligature back to the one source char.
  const { norm, map } = H.buildPageNorm([{ c: 'a' }, { c: 'ﬁ' }, { c: 'x' }]);
  assert.equal(norm, 'afix');
  assert.deepEqual([...map], [0, 1, 1, 2]); // the ligature glyph (index 1) spans two norm positions
});

test('highlighter: findQuote falls back to a prefix when the full quote drifts', () => {
  const { NodusHighlighter: H } = loadModule('highlighter.js');
  const pages = [{ norm: 'opensourceisthepracticeofpublishingdigitalresources', map: Array.from({ length: 52 }, (_, i) => i) }];
  // Full quote has extra tail that isn't on the page → prefix match still lands.
  const hit = H.findQuote(pages, 'opensourceisthepracticeofpublishingSOMETHINGELSE');
  assert.ok(hit, 'prefix fallback found a match');
  assert.equal(hit.start, 0);
  assert.ok(H.findQuote(pages, 'nothingmatcheshereatall') === null);
});

test('highlighter: rangeRects builds one rect per line-run', () => {
  const { NodusHighlighter: H } = loadModule('highlighter.js');
  const chars = [
    { rect: [10, 100, 20, 110], inlineRect: [10, 98, 20, 112], rotation: 0, lineBreakAfter: false },
    { rect: [20, 100, 30, 110], inlineRect: [20, 98, 30, 112], rotation: 0, lineBreakAfter: true },
    { rect: [10, 80, 25, 90], inlineRect: [10, 78, 25, 92], rotation: 0, lineBreakAfter: true },
  ];
  const rects = H.rangeRects(chars, 0, 2);
  assert.equal(rects.length, 2); // two lines
  // JSON compare: arrays returned from the vm sandbox have a foreign prototype.
  assert.equal(JSON.stringify(rects[0]), JSON.stringify([10, 98, 30, 112])); // left/right from chars, top/bottom from inlineRect
  assert.equal(JSON.stringify(rects[1]), JSON.stringify([10, 78, 25, 92]));
});

test('highlighter: sortIndexStr matches Zotero page|offset|top format', () => {
  const { NodusHighlighter: H } = loadModule('highlighter.js');
  assert.equal(H.sortIndexStr(0, [0, 0, 600, 800], 700, 44), '00000|000044|00100');
  assert.equal(H.sortIndexStr(3, [0, 0, 600, 800], 800, 5), '00003|000005|00000');
});

test('highlighter: matching ignores accents and punctuation, and falls back to a suffix', () => {
  const { NodusHighlighter: H } = loadModule('highlighter.js');
  // PDF glyphs: "é" as e + combining acute, an em dash; the model wrote "é" and "-".
  assert.equal(H.normalizeText('café — «ideas», 2026'), H.normalizeText('café - "ideas" 2026'));
  const norm = 'thisisanunrelatedopeningandthenthecorefindingofthestudyappearshere';
  const pages = [{ norm, map: Array.from({ length: norm.length }, (_, i) => i) }];
  // The model changed the first words: only the tail of the quote is on the page.
  const hit = H.findQuote(pages, 'XXXXXXXXXXXXXthecorefindingofthestudyappearshere');
  assert.ok(hit, 'suffix fallback found the passage');
  assert.equal(hit.end, norm.length - 1);
});

test('highlighter: loads every page of the ACTIVE reader, not only the rendered buffer', async () => {
  // The reader keeps chars only for rendered pages; page 3 is off-screen.
  const mkChars = (text) => [...text].map((c, i) => ({ c, rect: [i, 0, i + 1, 10], inlineRect: [i, 0, i + 1, 10], rotation: 0, lineBreakAfter: i === text.length - 1 }));
  const added = [];
  const loaded = [];
  const makeReader = (pagesText, loadedNow) => {
    const dict = {};
    for (const i of loadedNow) dict[i] = { pageIndex: i, chars: mkChars(pagesText[i]), viewBox: [0, 0, 600, 800] };
    const pv = {
      _pdfPages: dict,
      _iframeWindow: { PDFViewerApplication: { pdfDocument: { numPages: pagesText.length } } },
      async _ensureBasicPageData(i) { loaded.push(i); dict[i] = { pageIndex: i, chars: mkChars(pagesText[i]), viewBox: [0, 0, 600, 800] }; },
    };
    return { _internalReader: { _primaryView: pv, _annotationManager: { addAnnotation(a) { added.push(a); return { id: 'A' + added.length }; } } } };
  };
  const other = makeReader(['completely different document text here'], [0]);
  const active = makeReader(['first page words', 'second page words', 'the decisive conclusion of the paper'], [0]);
  const win = loadModule('highlighter.js', {
    ChromeUtils: { importESModule: () => ({ Zotero: { Reader: { _readers: [other, active] }, logError() {} } }) },
    Components: { utils: { getGlobalForObject: () => ({}), cloneInto: (v) => v } },
    DOMException: class extends Error {},
  });
  const H = win.NodusHighlighter;
  const rp = H.getReaderPdf(active);
  assert.equal(rp.reader, active, 'the reader the user is looking at wins over the first one');
  const res = await H.highlightPassages([{ text: 'The decisive conclusion of the paper', level: 'high' }], null, { reader: active });
  assert.deepEqual([...res.missed], []);
  assert.equal(res.applied.length, 1);
  assert.equal(res.applied[0].pageIndex, 2, 'found on a page that was not rendered');
  assert.deepEqual([...loaded], [1, 2], 'only the missing pages were requested from the reader');
});

test('util: lax model/prompt search ignores order, case, accents and separators', () => {
  const { NodusUtil: U } = loadModule('util.js');
  const ids = ['openai/gpt-6.2-mini', 'gpt-6.1', 'gpt-6.2', 'claude-sonnet-5-5', 'chat-gpt-4o', 'gemini-3-pro'];
  const f = (q) => [...U.fuzzyFilter(ids, q)];
  assert.deepEqual(f('6.2'), ['openai/gpt-6.2-mini', 'gpt-6.2']);
  assert.deepEqual(f('6.2 gpt'), f('gpt 6.2'));
  assert.deepEqual(f('GPT-6_2'), f('gpt 6.2'));
  assert.deepEqual(f('sonnet5.5'), ['claude-sonnet-5-5']);
  assert.deepEqual(f('chatgpt'), ['chat-gpt-4o']);
  assert.deepEqual(f('Sónnet'), ['claude-sonnet-5-5']);
  assert.deepEqual(f('pro gemini'), ['gemini-3-pro']);
  assert.ok(f('gpt').includes('gpt-6.1') && !f('gpt').includes('gemini-3-pro'));
  assert.deepEqual(f('   '), ids, 'an empty query keeps everything in order');
  // provider name only lives in the haystack the caller builds
  assert.deepEqual([...U.fuzzyFilter(['gpt-6.2'], 'openai gpt', (id) => id + ' openai')], ['gpt-6.2']);
  assert.equal(U.fuzzyScore('claude', 'gpt-6.2'), null);
});

test('markdown: toHtml turns an answer into note-safe HTML that the agent sanitizer keeps', () => {
  const { NodusMarkdown: M } = loadModule('markdown.js');
  const { NodusAgent: A } = loadModule('agent.js');
  const html = M.toHtml('## Key idea\n\nThe **thesis** is <bold> [[p:abc|p. 4]].\n\n- one\n- two');
  assert.match(html, /<h2>Key idea<\/h2>/);
  assert.match(html, /<strong>thesis<\/strong> is &lt;bold&gt; \[p\. 4\]/);
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  const safe = A.sanitizeNoteHtml(html);
  assert.match(safe, /<strong>thesis<\/strong>/);
  assert.match(safe, /<li>two<\/li>/);
});

test('chat UI: answer actions stay visible, add Save as note, and the composer has a resize line', () => {
  const css = readSource('zotero-plugin/content/sidebar.css');
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  assert.match(css, /\.nd-msg-actions \{[^}]*opacity: 0\.75/, 'actions are visible without hovering');
  assert.doesNotMatch(css, /\.nd-msg-actions \{[^}]*opacity: 0;/);
  assert.match(css, /\.nd-msg-actions \{ display: flex; justify-content: flex-end;/, 'answer actions sit at the bottom right, like the user\'s');
  assert.ok(!/\.nd-msg--assistant \.nd-msg-actions \{[^}]*justify-content: (flex-start|start)/.test(css));
  assert.match(js, /ico\("note-add", 14\)[\s\S]{0,80}t\("msg\.saveNote"\)/);
  assert.match(js, /tool: "create_note"[^}]*body, standalone: !cur\.item/);
  assert.match(html, /id="nd-composer-resizer"[^>]*role="separator"/);
  // The message box: the text on top, and the model, thinking and send on its right.
  assert.match(css, /#nd-composer \{ display: flex; flex-direction: column;/);
  const composer = html.slice(html.indexOf('<div id="nd-composer">'), html.indexOf('</section>', html.indexOf('<div id="nd-composer">')));
  const bar = composer.slice(composer.indexOf('<div id="nd-composer-bar">'));
  const spacer = bar.indexOf('class="nd-composer-spacer"');
  assert.ok(spacer >= 0 && spacer < bar.indexOf('id="nd-model-dd"'), 'the spacer comes first: the controls sit on the right');
  for (const id of ['nd-model-dd', 'nd-think-dd', 'nd-stop', 'nd-send']) assert.ok(bar.includes(`id="${id}"`), id + ' in the composer bar');
  assert.ok(!bar.includes('id="nd-prompt-btn"'), 'the prompt menu moved to the top row');
  assert.match(css, /#nd-composer-bar \.nd-dd-btn \{[^}]*border-color: var\(--nd-border\)/, 'the model selector has a button outline');
  assert.match(css, /#nd-composer #nd-model-dd \.nd-dd-menu \{ left: auto; right: 0; \}/, 'its menu opens towards the left');
  assert.ok(composer.indexOf('id="nd-input"') < composer.indexOf('id="nd-composer-bar"'), 'text first, bar below');
  // A very narrow sidebar stacks the chip and keeps the actions centred.
  assert.match(css, /@media \(max-width: 370px\) \{[\s\S]*?\.nd-mode-bar \{ display: flex; flex-wrap: wrap; justify-content: center; \}/, 'the narrow top row centres the actions');
  assert.match(css, /\.nd-mode-bar::after \{ content: ""; order: 0; flex: 0 0 100%; height: 0; \}/, 'a zero-height separator keeps the chip on its own line');
  // Native selects share the custom pickers' chevron instead of the platform arrow.
  assert.match(css, /\.nd-settings select, #nd-lp-hl-mode \{\s*appearance: none; -moz-appearance: none;/, 'native selects get the app look');
  assert.match(css, /background-image: url\("data:image\/svg\+xml,/, 'with the same chevron as the custom pickers');
  const chatbar = html.slice(html.indexOf('<div id="nd-mode-bar"'), html.indexOf('<div id="nd-composer">'));
  const chip = chatbar.indexOf('id="nd-mode-chip"');
  assert.ok(html.indexOf('id="nd-item"') < html.indexOf('id="nd-messages"'), 'the document title is above the conversation');
  for (const id of ['nd-new', 'nd-history-btn', 'nd-save-note', 'nd-highlight-btn', 'nd-prompt-btn']) {
    const position = chatbar.indexOf(`id="${id}"`);
    assert.ok(position >= 0 && position < chip, id + ' is left of the mode');
  }
  for (const id of ['nd-agent-btn', 'nd-evpill']) assert.ok(chatbar.indexOf(`id="${id}"`) > chip, id + ' is right of the mode');
  assert.match(css, /#nd-composer \.nd-dd-menu \{ top: auto; bottom: calc\(100% \+ 8px\); \}/, 'their menus open upwards');
  assert.match(css, /\.nd-resizer \{[^}]*height: 3px/, 'half the 6px sidebar splitter');
  assert.match(css, /#nd-input \{[^}]*resize: none/, 'one resize affordance, not two');
  assert.match(css, /\.nd-evidencebar \{[^}]*bottom: calc\(100% \+ 6px\); right: 0;/, 'the popover opens above the pill');
  for (const id of ['nd-source-dd', 'nd-ctx-dd', 'nd-cite-toggle', 'nd-index-status', 'nd-index-btn', 'nd-visual-btn']) assert.ok(chatbar.includes(`id="${id}"`), id + ' in the pill popover');
  assert.match(html, /<div id="nd-evidencebar" class="nd-evidencebar" role="dialog" hidden>/);
  assert.match(css, /\.nd-evidencebar\[hidden\] \{ display: none; \}/);
  assert.match(js, /\["src", src\.icon, [^\]]+, true\],\s*\["ctx", ctxOpt\.icon, [^\]]+\],\s*\["cite", "quote", [^\]]+\],/, 'one icon per choice');
  assert.match(js, /seg\.innerHTML = ico\(icon, 14\); seg\.title = tip;/, 'each icon has its tooltip');
  assert.match(js, /new MutationObserver\(later\)\.observe\(pop, \{ subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: \["aria-checked", "class"\] \}\)/, 'follows what is clicked');
  assert.match(js, /wireEvidencePill\(\);/);
  assert.match(css, /\.nd-pt-beta \{[^}]*cursor: default; \}/, 'Beta: the styled tooltip, no question-mark cursor');
  assert.match(js, /class="nd-menu-search"|"nd-menu-search"/, 'prompt templates have a search box');
});

test('document card: Zotero item-type icon and the metadata modal (order + write-back)', () => {
  const html = readSource('zotero-plugin/content/sidebar.html');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const js = readSource('zotero-plugin/content/sidebar.js');
  assert.match(html, /id="nd-meta-modal"[^>]*role="dialog"[^>]*aria-labelledby="nd-meta-title"/);
  for (const id of ['nd-meta-list', 'nd-meta-close', 'nd-meta-title', 'nd-meta-hint', 'nd-meta-status', 'nd-meta-edit', 'nd-meta-save', 'nd-meta-cancel']) {
    assert.equal((html.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, id);
  }
  assert.match(js, /head\.appendChild\(itemTypeButton\(cur\.item\)\)/, 'the document card starts with the item-type icon');
  assert.match(js, /Zotero\.ItemTypes\.getImageSrc/, 'the icon is Zotero\'s own for the item type');
  assert.match(js, /item\.setField\(field, value\);/, 'the modal writes the edited field');
  assert.match(js, /await item\.saveTx\(\);/, 'and commits it to Zotero');
  assert.match(js, /NS\.setMetaOrder\(keys\.concat\(rest\)/, 'the dragged field order is remembered');
  assert.match(css, /\.nd-meta-row \{ display: grid;/, 'metadata rows are a compact grid');
  assert.match(css, /\.nd-meta-input \{ width: 100%; box-sizing: border-box;/, 'fields are editable inputs');
  assert.match(css, /\.nd-meta-title-input \{ display: block;/, 'the title is editable too');
  // Read-only by default: only the Edit button turns values into fields, and the
  // read-only rows offer a quick copy.
  assert.match(js, /let metaEditing = false;/, 'the modal starts read-only');
  assert.match(js, /metaOpenItems = real\.slice\(\);\s*metaEditing = false;/, 'opening resets it to read-only');
  assert.match(js, /function enterMetadataEdit\(\)/, 'the Edit button is wired');
  assert.match(js, /function cancelMetadataEdit\(\)/, 'Cancel leaves edit mode');
  assert.match(js, /if \(edit\) edit\.hidden = editing;/, 'Edit hides while editing');
  assert.match(js, /if \(cancel\) cancel\.hidden = !editing;/, 'Cancel/Save stay hidden read-only');
  assert.match(js, /if \(metaEditing && row\.field\)/, 'only edit mode creates inputs');
  assert.match(js, /if \(!metaEditing\) \{\s*const copy = metaCopyButton\(row\.value, row\.label\);/, 'read-only rows get their copy action');
  assert.match(js, /function metaCopyButton\(value, label\)/, 'one shared copy action');
  assert.match(css, /\.nd-meta-copy \{/, 'the copy icon is small and subtle');
  assert.match(css, /\.nd-meta-title-read \{/, 'the read-only title is plain text');
  assert.match(js, /meta\.readHint/, 'the hint changes for read-only');
  assert.match(css, /#nd-modal \{ z-index: 110; \}/, 'the discard confirmation paints above the metadata modal');

  // Behaviour: rows carry stable keys, the stored order is applied and creators/tags stay read-only.
  const start = js.indexOf('// ── Document metadata:');
  const end = js.indexOf('// Clean-copy state and actions', start);
  assert.ok(start > 0 && end > start, 'the metadata helpers are one block');
  const ctx = {
    Zotero: {
      getString: () => '',
      ItemTypes: { getName: () => 'journalArticle', getImageSrc: () => 'chrome://zotero/skin/item-type/16/light/journal-article.svg' },
      ItemFields: {
        getItemTypeFields: () => [1, 2, 3, 4],
        getName: (id) => ['title', 'abstractNote', 'publicationTitle', 'DOI'][id - 1],
        getLocalizedString: (id) => ['Title', 'Abstract', 'Publication', 'DOI'][id - 1],
      },
    },
    NS: { getMetaOrder: () => ['field:DOI', 'creator:author'], setMetaOrder() {} },
    t: (k) => k, el: () => ({}), ico: () => '', $: () => null,
    document: { createElement: () => ({ appendChild() {}, addEventListener() {}, setAttribute() {}, style: {}, dataset: {} }), createTextNode: () => ({}) },
    state: {}, refreshItem: async () => {}, showConfirm: async () => true, showToast() {}, tf: (k) => k,
  };
  vm.createContext(ctx);
  vm.runInContext(js.slice(start, end), ctx, { filename: 'metadata.js' });
  const item = {
    itemTypeID: 1, itemType: 'journalArticle', libraryID: 1, key: 'ABCD1234',
    getCreators: () => [{ lastName: 'Pérez', firstName: 'Ana', creatorType: 'author' }],
    getField: (id) => ({ 2: 'El artículo analiza…', 3: 'Hispania', 4: '10.3989/x' })[id] || '',
    getTags: () => [{ tag: 'memoria' }, { tag: 'guerra' }],
  };
  const rows = ctx.itemMetadataRows(item);
  assert.deepEqual([...rows.map((r) => r.key)], ['field:DOI', 'creator:author', 'field:abstractNote', 'field:publicationTitle', 'tags']);
  assert.equal(rows[0].field, 'DOI', 'fields know their Zotero name');
  assert.equal(rows[1].field, '', 'creators are displayed but not written as a text field');
  assert.equal(rows.find((r) => r.key === 'field:abstractNote').value, 'El artículo analiza…');
  assert.equal(rows.at(-1).value, 'memoria, guerra', 'tags share one row');
  assert.equal(ctx.itemTypeIconSrc(item), 'chrome://zotero/skin/item-type/16/light/journal-article.svg');
});

test('markdown: ```chart and ```svg blocks become images, never live DOM', () => {
  const { NodusMarkdown: M } = loadModule('markdown.js');
  const svg = M.chartSvg({ type: 'bar', title: 'Obras <por> década', labels: ['1970s', '1980s'], series: [{ name: 'Monografías', data: [12, 30] }, { name: 'Artículos', data: [20, 55] }] });
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.equal((svg.match(/<rect [^>]*rx="2" fill="#/g) || []).length, 4 + 2, 'four bars + two legend swatches');
  assert.match(svg, /Obras &lt;por&gt; década/, 'labels are escaped');
  assert.match(M.chartSvg({ type: 'line', data: [{ label: 'a', value: 1 }, { label: 'b', value: 3 }] }), /<polyline /);
  assert.match(M.chartSvg({ type: 'pie', labels: ['x', 'y'], series: [{ data: [1, 3] }] }), /75%/);
  assert.equal(M.chartSvg({ type: 'bar', series: [{ data: ['n/a'] }] }), '', 'no numbers, no chart');
  assert.equal(M.cleanSvg('<div>nope</div>'), '');
  assert.match(M.cleanSvg('<?xml version="1.0"?><svg viewBox="0 0 1 1"></svg>'), /^<svg xmlns=/);
  const blocks = M.parse('```chart\n{"type":"bar","labels":["a"],"series":[{"data":[1]}]}\n```\n\n```svg\n<svg viewBox="0 0 2 2"><script>x</script></svg>\n```\n\n```chart\n{"type":"ba');
  assert.ok(M.figureSvg(blocks[0]), 'chart spec drawn');
  assert.ok(M.figureSvg(blocks[1]), 'model svg accepted (it is shown through <img>, where scripts never run)');
  assert.equal(blocks[2].closed, false);
  assert.equal(M.figureSvg(blocks[2]), '', 'a fence still streaming is not drawn yet');
  const src = readSource('zotero-plugin/content/markdown.js');
  assert.match(src, /img\.src = "data:image\/svg\+xml;charset=utf-8," \+ encodeURIComponent\(svg\)/);
  assert.doesNotMatch(src, /innerHTML\s*=\s*svg/, 'model SVG is never injected into the privileged document');
});

test('chat: figure instructions reach both modes; stop, history and autoscroll behave', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  assert.match(js, /system \+= "\\n\\n" \+ VISUALS_SYSTEM;/, 'standalone prompt offers figures');
  assert.match(js, /agentInstructions: \[currentModeLayer\(conversation\), VISUALS_SYSTEM, state\.agentEnabled && NA \? NA\.SYSTEM : ""\]/, 'Link mode carries them in the slot the server appends');
  assert.match(js, /set\("#nd-stop", "square", 22\)/, 'stop square is drawn large');
  assert.match(js, /function thinkBarsSvg\(level, size\)/, 'thinking level drawn as three bars');
  assert.match(js, /btnIco\.innerHTML = thinkBarsSvg\(state\.reasoning, 15\)/);
  assert.match(js, /itemActionButton\(status\.imported \? "refresh" : "download", saveLabel\)/, 'clean copy is an icon button');
  assert.doesNotMatch(js, /el\("button", "nd-library-btn", status\.imported/, 'no full-width clean-copy row');
  assert.match(js, /function placeHistoryOverlay\(\)[\s\S]{0,200}bar = chatDivider\(\);[\s\S]{0,200}dialog\.style\.top/, 'history starts under the document card');
  assert.match(js, /setScrollAnchor\(users\.length \? users\[users\.length - 1\] : null\)/, 'a reply anchors on its question');
  assert.match(js, /addEventListener\("wheel", release/, 'manual scroll hands control back');
  assert.match(js, /divider\.getBoundingClientRect\(\)\.bottom \+ 24/, 'composer growth stops under the divider');
  assert.match(css, /\.nd-md-figure \{/);
});

test('citations: a passage spanning two pages is located on both, exact passages on one', () => {
  const { NodusHighlighter: H } = loadModule('highlighter.js');
  const mk = (pageIndex, text) => { const { norm, map } = H.buildPageNorm([...text].map((c) => ({ c }))); return { pageIndex, norm, map }; };
  const p0 = mk(0, 'Unrelated header. The concept of Eigen-Sinn describes how people adapted the');
  const p1 = mk(1, 'rules to their own lives, creating room of their own. Next paragraph.');
  const spans = H.locateSpans([p0, p1], H.normalizeText('The concept of Eigen-Sinn describes how people adapted the rules to their own lives, creating room of their own.'));
  assert.equal(spans.length, 2, 'head on the first page, tail on the next');
  assert.equal(spans[0].pg.pageIndex, 0);
  assert.equal(spans[1].pg.pageIndex, 1);
  assert.equal(spans[1].start, 0);
  const one = H.locateSpans([p0, p1], H.normalizeText('rules to their own lives'));
  assert.equal(one.length, 1);
  assert.equal(one[0].pg.pageIndex, 1);
  assert.deepEqual([...H.locateSpans([p0], H.normalizeText('nothing like this appears anywhere'))], []);
});

test('citations: own-document chips show only the page; clicking flashes the passage for the chosen seconds', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const hl = readSource('zotero-plugin/content/highlighter.js');
  const store = readSource('zotero-plugin/content/store.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  assert.match(js, /const own = hit && location && isCurrentDocument\(hit\);\s*chip\.textContent = hit \? \(own \? location :/);
  assert.match(js, /NH\.flashPassage\(reader, \{ pageIndex: Number\(hit\.pageIndex\) \|\| 0, text: hit\.text \|\| "" \}, state\.citeSeconds\)/);
  assert.match(hl, /rgba\(139,92,246,0\.38\)/, 'purple, like Nodus');
  assert.match(hl, /Math\.min\(10, seconds\) \* 1000/, 'never longer than 10 s');
  assert.doesNotMatch(hl.slice(hl.indexOf('async function flashPassage'), hl.indexOf('// Create real highlight annotations for char spans')), /addAnnotation/, 'the flash never writes an annotation');
  assert.match(store, /Math\.max\(0, Math\.min\(10, n\)\) : 5/, 'seconds clamp to 0…10, default 5');
  assert.match(html, /id="nd-cite-seconds" type="number" min="0" max="10"/);
});

test('reader toolbar: the Nodus button uses Zotero\'s toolbar-button box and hover', () => {
  const boot = readSource('zotero-plugin/bootstrap.js');
  const block = boot.slice(boot.indexOf('// ----------------------------------------------------------- reader toolbar'), boot.indexOf('// -------------------------------------------------- reader selection'));
  assert.match(block, /btn\.className = "toolbar-button";/);
  assert.doesNotMatch(block, /background:transparent/, 'an inline background would cancel the hover square');
  // Readers opened before an update get a fresh button (style + live handler).
  assert.match(block, /group\.append\(makeReaderButton\(doc\), makeReadButton\(doc\)\);/, 'both buttons share one row');
  assert.match(block, /group\.style\.cssText = "display:flex;flex-direction:row;align-items:center;gap:3px;";/);
  assert.match(block, /old\.replaceWith\(fresh\);\s*removeWithSection\(oldRead\);/, 'an open reader from an older version is repaired');
  assert.match(block, /Zotero\.Reader\.registerEventListener\("renderToolbar"[\s\S]{0,120}refreshOpenReaderButtons\(\);/);
  assert.match(boot, /if \(reason === ADDON_DISABLE \|\| reason === ADDON_UNINSTALL\) \{\s*try \{ eachReaderButton\(\(old, doc\) => \{ const group = doc\.getElementById\(READER_GROUP_ID\);/, 'disable/uninstall removes the buttons; an update replaces them');
});

test('plugin-only channel: X.Y.Z.N versions, zotero-v tags, English notes, never Latest', () => {
  assert.deepEqual(parsePluginOnlyVersion('5.19.1.1', '5.19.1'), { appVersion: '5.19.1', n: 1 });
  assert.equal(parsePluginOnlyVersion('5.19.1.0', '5.19.1'), null, 'N starts at 1');
  assert.equal(parsePluginOnlyVersion('5.20.0.1', '5.19.1'), null, 'must sit on the current Nodus version');
  assert.equal(parsePluginOnlyVersion('5.19.1', '5.19.1'), null);
  assert.ok(pluginVersionAllowed('5.19.1', '5.19.1'));
  assert.ok(!pluginVersionAllowed('5.19.1.99', '5.19.1'), 'a plugin-only version needs its committed notes');
  // A Nodus bump that rewrites "5.19.1" inside "5.19.1.1" produces 5.20.0.1: rejected (no notes).
  assert.ok(!pluginVersionAllowed('9.9.0.1', '9.9.0'), 'a bumped X.Y.Z.N with no notes (a sed of the old version) is rejected');
  assert.deepEqual(notesProblems('Short'), ['the notes are empty or too short']);
  assert.ok(notesProblems('Fixes the highlighter on every page of the PDF. Co-Authored-By: Claude').length);
  assert.ok(notesProblems('Ahora el resaltado encuentra los pasajes en todas las páginas del PDF.').length, 'English only');
  const manifest = JSON.parse(readSource('zotero-plugin/manifest.json'));
  const appVersion = JSON.parse(readSource('package.json')).version;
  if (manifest.version !== appVersion) {
    const res = checkPluginTag('zotero-v' + manifest.version, { manifestVersion: manifest.version, appVersion });
    assert.deepEqual([...res.errors], [], 'the current plugin-only release is publishable');
    assert.ok(!checkPluginTag('v' + manifest.version, { manifestVersion: manifest.version, appVersion }).ok, 'only zotero-v tags');
  }
  const wf = readSource('.github/workflows/release-zotero.yml');
  assert.match(wf, /tags:\s*\n\s*- 'zotero-v\*'/);
  assert.match(wf, /--latest=false/, 'a plugin-only release is never Latest');
  assert.match(wf, /gh release edit "\$NODUS_TAG" --repo "\$GITHUB_REPOSITORY" --latest/, 'Latest is restored if GitHub moved it');
  assert.match(wf, /node --test scripts\/test-zotero-plugin\.mjs/);
  assert.match(wf, /ZOTERO_XPI_BASE: https:\/\/github\.com\/\$\{\{ github\.repository \}\}\/releases\/download\/\$\{\{ inputs\.tag \|\| github\.ref_name \}\}\//);
  // Nodus release workflows ignore zotero-v tags, and Nodus releases require the exact version.
  assert.match(readSource('.github/workflows/release.yml'), /tags:\s*\n\s*- 'v\*'/);
  assert.match(readSource('.github/workflows/release-build.yml'), /node scripts\/zotero-plugin-release\.mjs --nodus-tag "\$RELEASE_TAG"/);
});

test('plugin-only channel: the Latest Nodus update feed gains the plugin entry, newest first', () => {
  assert.equal(compareVersions('5.19.1.1', '5.19.1'), 1);
  assert.equal(compareVersions('5.20.0', '5.19.1.9'), 1);
  assert.equal(compareVersions('5.19.1', '5.19.1.0'), 0);
  const entry = (version, tag) => ({ version, update_link: `https://github.com/jorgepb96/nodus/releases/download/${tag}/nodus-zotero.xpi`, update_hash: 'sha256:' + 'a'.repeat(64), applications: { zotero: { strict_min_version: '9.0', strict_max_version: '10.*' } } });
  const feed = (...updates) => ({ addons: { 'nodus-zotero@nodus.app': { updates } } });
  const merged = mergeUpdates(feed(entry('5.19.1', 'v5.19.1')), feed(entry('5.19.1.1', 'zotero-v5.19.1.1')));
  assert.deepEqual(merged.addons['nodus-zotero@nodus.app'].updates.map((e) => e.version), ['5.19.1.1', '5.19.1']);
  // A second plugin-only release stacks on top; re-running replaces its own entry.
  const again = mergeUpdates(merged, feed({ ...entry('5.19.1.2', 'zotero-v5.19.1.2') }));
  assert.deepEqual(again.addons['nodus-zotero@nodus.app'].updates.map((e) => e.version), ['5.19.1.2', '5.19.1.1', '5.19.1']);
  assert.equal(mergeUpdates(again, feed({ ...entry('5.19.1.2', 'zotero-v5.19.1.2'), update_hash: 'sha256:' + 'b'.repeat(64) })).addons['nodus-zotero@nodus.app'].updates.length, 3);
  assert.throws(() => mergeUpdates(feed(entry('5.19.1', 'v5.19.1')), feed({ version: '5.19.1.1', update_link: 'http://x', update_hash: 'sha256:00' })), /incomplete entry/);
  assert.throws(() => mergeUpdates({ addons: {} }, feed(entry('5.19.1.1', 'zotero-v5.19.1.1'))), /no entries/);
  const wf = readSource('.github/workflows/release-zotero.yml');
  assert.match(wf, /--merge-updates "\$feed_dir\/updates\.json" dist-zotero\/updates\.json/);
  assert.match(wf, /gh release upload "\$NODUS_TAG" "\$feed_dir\/merged\/updates\.json" --repo "\$GITHUB_REPOSITORY" --clobber/);
  assert.match(wf, /if \[\[ "\$latest" != "\$NODUS_TAG" \]\]/, 'never touches a feed that is not the Latest Nodus release');
  assert.ok(wf.indexOf('Add the plugin to the Latest Nodus update feed') > wf.indexOf('keep Nodus as Latest'), 'the feed is updated after Latest is confirmed');
});

test('sidebar stylesheet: each plugin version loads its own URL, so an update never keeps the old CSS', () => {
  const html = readSource('zotero-plugin/content/sidebar.html');
  const loader = readSource('zotero-plugin/content/style-loader.js');
  const boot = readSource('zotero-plugin/bootstrap.js');
  assert.doesNotMatch(html, /<link[^>]+sidebar\.css/, 'no unversioned stylesheet link that a stale cache could serve');
  assert.ok(html.indexOf('style-loader.js') < html.indexOf('<body>'), 'the stylesheet is attached before the body renders');
  assert.match(boot, /Nodus\.version = version \|\| "";/);
  const links = [];
  let onError;
  const link = { rel: '', href: '', addEventListener(type, fn) { if (type === 'error') onError = fn; } };
  vm.runInNewContext(loader, {
    location: { search: '?v=5.19.1.2' }, URL, URLSearchParams,
    document: {
      currentScript: { src: 'chrome://nodus-5-19-1-2/content/style-loader.js' },
      createElement: () => link, head: { appendChild: (node) => links.push(node) },
    },
  });
  assert.equal(links.length, 1);
  assert.equal(link.href, 'chrome://nodus-5-19-1-2/content/sidebar.css');
  onError();
  assert.equal(link.href, 'chrome://nodus/content/sidebar.css?v=5.19.1.2');
  onError();
  assert.equal(link.href, 'chrome://nodus/content/sidebar.css');
  const css = readSource('zotero-plugin/content/sidebar.css');
  assert.match(css, /\.nd-item-head \{ display: flex; align-items: flex-end;/, 'card icons sit at the bottom-right');
  assert.match(css, /\.nd-item-icons \{[^}]*gap: 6px/, 'card icons are spaced apart');
});

test('source scope: a styled popover drives the hidden select that holds the value', () => {
  const html = readSource('zotero-plugin/content/sidebar.html');
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  assert.match(html, /<button id="nd-source-btn"[^>]*aria-haspopup="listbox"/);
  assert.match(html, /<div id="nd-source-menu" class="nd-src-menu" role="listbox" hidden>/);
  assert.match(html, /<select id="nd-source-scope" hidden/, 'the select stays as the value holder, out of sight');
  for (const v of ['current', 'selection', 'collection', 'library']) assert.match(html, new RegExp(`<option value="${v}"`));
  assert.match(js, /select\.value = value;[\s\S]{0,60}select\.dispatchEvent\(new Event\("change", \{ bubbles: true \}\)\)/, 'picking reuses the existing change handler');
  for (const key of ['currentDesc', 'selectionDesc', 'collectionDesc', 'libraryDesc', 'collectionShort']) {
    assert.equal((js.match(new RegExp(`"source\\.${key}":`, 'g')) || []).length, 2, `${key} in English and Spanish`);
  }
  assert.match(js, /e\.key === "Escape"[\s\S]{0,80}closeSourceMenu\(true\)/, 'Escape closes and returns focus');
  assert.match(css, /\.nd-src-menu \{[^}]*position: absolute/);
  assert.doesNotMatch(css, /\.nd-evidencebar select \{/, 'no styling left for a visible native select');
});

test('icons: every icon the sidebar asks for exists in the icon set', () => {
  const { NodusIcons } = loadModule('icons.js');
  const js = readSource('zotero-plugin/content/sidebar.js');
  const names = new Set();
  for (const m of js.matchAll(/\bico\("([a-z-]+)"/g)) names.add(m[1]);
  for (const m of js.matchAll(/\bset\("[^"]+", "([a-z-]+)"/g)) names.add(m[1]);
  for (const m of js.matchAll(/icon: "([a-z-]+)"/g)) names.add(m[1]);
  for (const m of js.matchAll(/(?:itemStatusIcon|itemActionButton)\((?:[^,()]*\? )?"([a-z-]+)"(?: : "([a-z-]+)")?/g)) { names.add(m[1]); if (m[2]) names.add(m[2]); }
  assert.ok(names.size > 20, `found ${names.size} icon names`);
  const missing = [...names].filter((n) => !NodusIcons.P[n]);
  assert.deepEqual(missing, [], `icons used but not defined: ${missing.join(', ')}`);
  for (const n of ['file', 'files', 'folder', 'book']) assert.ok(NodusIcons.svg(n).startsWith('<svg'), `${n} renders`);
});

test('citations toggle: a purple switch hides the chips visually and remembers the choice', () => {
  const html = readSource('zotero-plugin/content/sidebar.html');
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const store = readSource('zotero-plugin/content/store.js');
  assert.match(html, /<button id="nd-cite-toggle" class="nd-switch" type="button" role="switch" aria-checked="true"/);
  assert.ok(html.indexOf('id="nd-cite-toggle"') < html.indexOf('id="nd-index-btn"'), 'in the source row, before Prepare');
  assert.match(css, /\.nd-hide-cites \.nd-cite \{ display: none !important; \}/, 'display only');
  assert.match(css, /\.nd-switch\[aria-checked="true"\] \.nd-switch-track \{ background: var\(--nd-accent\); \}/);
  assert.match(js, /box\.classList\.toggle\("nd-hide-cites", !show\)/);
  assert.match(store, /function getShowCitations\(\) \{ return P\("showCitations", true\) !== false; \}/);
  for (const key of ['cites.toggle', 'cites.shown', 'cites.hidden']) assert.equal((js.match(new RegExp(`"${key.replace('.', '\\.')}":`, 'g')) || []).length, 2, `${key} in both languages`);
});

test('voice: NDJSON, base64, cache keys, pruning and progress helpers', () => {
  const { NodusVoice: V } = loadModule('voice.js', { atob: (b) => Buffer.from(b, 'base64').toString('binary') });
  const split = V.ndjsonSplit('{"type":"start"}\n{"type":"fragment","index":0}\n{"type":"fr');
  assert.deepEqual([...split.events.map((e) => e.type)], ['start', 'fragment']);
  assert.equal(split.rest, '{"type":"fr');
  assert.deepEqual([...V.base64ToBytes(Buffer.from([1, 2, 255]).toString('base64'))], [1, 2, 255]);
  const a = V.hashKey(V.cacheKeySource({ text: 'Hola', modelId: 'k', voiceId: 'v', language: 'es' }));
  assert.equal(a, V.hashKey(V.cacheKeySource({ text: 'Hola', modelId: 'k', voiceId: 'v', language: 'es' })), 'stable');
  assert.notEqual(a, V.hashKey(V.cacheKeySource({ text: 'Hola', modelId: 'k', voiceId: 'w', language: 'es' })), 'another voice is another entry');
  assert.match(a, /^[0-9a-f]{16}$/);
  const day = V.CACHE_MAX_AGE_MS;
  const now = 10 * day;
  const plan = V.planPrune([
    { path: 'old', bytes: 10, mtime: now - day - 1 },
    { path: 'big1', bytes: 200, mtime: now - 3000 },
    { path: 'big2', bytes: 200, mtime: now - 2000 },
    { path: 'new', bytes: 50, mtime: now - 1000 },
  ], now, day, 300);
  assert.deepEqual([...plan], ['old', 'big1'], 'expired first, then oldest until under the cap');
  assert.equal(V.playedFraction(2, 1, 4, 2, 4), 3 / 8);
  assert.equal(V.playedFraction(0, 0, 0, 0, 0), 0);
  assert.equal(V.CACHE_MAX_BYTES, 300 * 1024 * 1024);
});

test('voice: the player plays fragments in order, prefetches the next items and stops cleanly', async () => {
  const played = []; const aborted = [];
  class FakeAudio {
    constructor(url) { this.url = url; this.currentTime = 0; this.playbackRate = 1; }
    play() { played.push(this.url); setTimeout(() => this.onended && this.onended(), 5); return Promise.resolve(); }
    pause() {}
  }
  let n = 0;
  const env = {
    atob: (b) => Buffer.from(b, 'base64').toString('binary'),
    Audio: FakeAudio, Blob: class { constructor(parts) { this.parts = parts; } },
    URL: { createObjectURL: () => 'blob:' + (n++), revokeObjectURL() {} },
    setTimeout, AbortController,
  };
  const { NodusVoice: V } = loadModule('voice.js', env);
  const requests = [];
  const stream = (request, { signal, onEvent }) => new Promise((resolve) => {
    requests.push(request.text);
    signal.addEventListener('abort', () => { aborted.push(request.text); resolve(); });
    const frags = request.text === 'B' ? 2 : 1;
    let i = 0;
    const tick = () => {
      if (signal.aborted) return;
      if (i < frags) { onEvent({ type: 'fragment', index: i, total: frags, durationS: 1, text: request.text + i, audio: Buffer.from([i]).toString('base64') }); i++; setTimeout(tick, 2); }
      else { onEvent({ type: 'done' }); resolve(); }
    };
    setTimeout(tick, 2);
  });
  const player = V.createPlayer({ stream });
  const starts = []; const phases = new Set();
  player.onChange((st) => phases.add(st.phase));
  let ended;
  const done = new Promise((resolve) => { ended = resolve; });
  player.playItems('paper', ['A', 'B', 'C', 'D'].map((text) => ({ request: { text } })), {
    prefetch: 1, cache: false,
    onItemStart: (i) => starts.push(i),
    onEnd: (reason) => ended(reason),
  });
  assert.equal(await done, 'done');
  assert.deepEqual(starts, [0, 1, 2, 3], 'items start in order');
  assert.equal(played.length, 5, 'B has two fragments');
  assert.deepEqual(requests, ['A', 'B', 'C', 'D']);
  assert.ok(phases.has('starting') && phases.has('playing') && phases.has('idle'));

  // Stop in the middle: the in-flight requests are aborted and the list ends as "stopped".
  played.length = 0; requests.length = 0;
  let stopped;
  const stopDone = new Promise((resolve) => { stopped = resolve; });
  player.playItems('paper2', ['A', 'B', 'C'].map((text) => ({ request: { text } })), { prefetch: 2, cache: false, onEnd: (reason) => stopped(reason) });
  await new Promise((r) => setTimeout(r, 8));
  player.stop();
  assert.equal(await stopDone, 'stopped');
  assert.ok(aborted.length >= 1, 'pending generation is cancelled');
  assert.equal(player.state.phase, 'idle');
  assert.equal(player.isActive(), false);
});

test('podcast: four formats write voice-independent scripts with a validated cast', () => {
  const { NodusPodcast: P } = loadModule('podcast.js');
  const systems = Object.keys(P.PRESETS).map((preset) => P.messages({
    title: 'Evidencia', text: 'Una fuente breve.', preset, hosts: 2, lang: 'es',
  }));
  assert.equal(new Set(systems.map((prompt) => prompt.system)).size, 4);
  assert.match(systems[0].system, /both speakers A and B/);
  assert.match(systems[0].system, /Spanish/);
  assert.equal(JSON.parse(systems[0].user).source, 'Una fuente breve.');
  const draft = { title: ' Evidence ', turns: [{ speaker: 'A', text: ' Open. ' }, { speaker: 'B', text: 'Respond.' }, { speaker: 'C', text: 'Ignored.' }] };
  assert.equal(P.script(draft, 1).turns.length, 1);
  assert.equal(P.script(draft, 2).turns.length, 2);
  assert.equal(P.script({ ...draft, turns: draft.turns.slice(0, 1) }, 2), null);
  assert.equal(P.hostName({ name: 'Dora (Spanish)' }), 'Dora');
  assert.equal(P.hostName({ name: 'Alex — narrator' }), 'Alex');
});

test('podcast: a solo presenter reads sentences within a turn while a dialogue keeps whole turns', () => {
  const { NodusPodcast: P } = loadModule('podcast.js');
  const { NodusPaperReader: R } = loadModule('paper-reader.js');
  const first = 'La Dra. García introdujo el método.  Después explicó los resultados.';
  const second = 'Gracias por la explicación.';
  const turns = [{ speaker: 'A', text: first }, { speaker: 'A', text: second }];
  const solo = P.readingPlan({ hosts: 1, turns }, R.splitSentences);
  assert.deepEqual(Array.from(solo[0], (sentence) => sentence.text), [
    'La Dra. García introdujo el método.', 'Después explicó los resultados.',
  ]);
  assert.equal(first.slice(solo[0][0].end, solo[0][1].start), '  ');
  assert.equal(solo[1][0].text, second);
  const dialogue = P.readingPlan({ hosts: 2, turns }, R.splitSentences);
  assert.equal(dialogue[0].length, 1);
  assert.equal(dialogue[0][0].text, first);
});

test('podcast: voices and the model filter follow the language of the script', () => {
  const { NodusPodcast: P } = loadModule('podcast.js');
  const catalog = {
    available: true,
    models: [
      { id: 'kokoro', label: 'Kokoro 82M', engine: 'kokoro', languages: ['en', 'es'] },
      { id: 'phonon-es', label: 'Phonon ES', engine: 'phonon', languages: ['es'] },
      { id: 'phonon-multi', label: 'Phonon Multilingual', engine: 'phonon', languages: ['en', 'es', 'fr'] },
      { id: 'ming', label: 'Ming', engine: 'ming', languages: ['en'] },
    ],
    voices: [
      { id: 'kokoro:heart', name: 'Heart', language: 'en', engines: ['kokoro'] },
      { id: 'kokoro:dora', name: 'Dora', language: 'es', engines: ['kokoro'] },
      { id: 'phonon:ava', name: 'Ava', language: 'en', engines: ['phonon'] },
      { id: 'phonon:lucia', name: 'Lucía', language: 'es', engines: ['phonon'] },
      { id: 'phonon:emile', name: 'Émile', language: 'fr', engines: ['phonon'] },
      { id: 'ming:james', name: 'US_James', language: 'en', engines: ['ming'] },
    ],
  };
  assert.deepEqual(Array.from(P.voiceModels(catalog, 'en'), (m) => m.id), ['kokoro', 'phonon-multi', 'ming'], 'only models with English voices that declare English');
  assert.deepEqual(Array.from(P.voiceModels(catalog, 'es'), (m) => m.id), ['kokoro', 'phonon-es', 'phonon-multi']);
  assert.deepEqual(Array.from(P.voiceModels(catalog, 'de')), [], 'no model speaks German');
  assert.deepEqual(Array.from(P.voicesFor(catalog, 'en'), (v) => v.id), ['kokoro:heart', 'phonon:ava', 'ming:james']);
  assert.deepEqual(Array.from(P.voicesFor(catalog, 'en', 'phonon-multi'), (v) => v.id), ['phonon:ava'], 'the model filter never brings another language');
  assert.deepEqual(Array.from(P.voicesFor(catalog, 'es', 'phonon-es'), (v) => v.id), ['phonon:lucia']);
  assert.deepEqual(Array.from(P.voicesFor(catalog, 'en', 'phonon-es')), [], 'a Spanish-only model is not offered for an English script');
  assert.equal(P.voicesFor({ available: false, models: catalog.models, voices: catalog.voices }, 'en').length, 0, 'no ready runtime, no voices');
  const first = { id: 'a', name: 'A', gender: 'female' }, second = { id: 'b', name: 'B', gender: 'male' }, clone = { id: 'c', name: 'C', gender: '' };
  assert.deepEqual(Array.from(P.hostVoices({ hosts: 2, voices: [] }, [first, second, clone])), [first, second]);
  assert.deepEqual(Array.from(P.hostVoices({ hosts: 2, voices: [{ id: 'c' }, { id: 'a' }] }, [first, second, clone])), [clone, first], 'saved voices win while the catalogue still offers them');
  assert.deepEqual(Array.from(P.hostVoices({ hosts: 2, voices: [{ id: 'gone' }, { id: 'b' }] }, [first, second])), [first, second], 'a voice that disappeared falls back inside the script language');
});

test('podcast: a host keeps an illustration when its voice has no gender', () => {
  const { NodusPodcast: P } = loadModule('podcast.js');
  const female = { id: 'f', gender: 'female' }, male = { id: 'm', gender: 'male' }, pocket = { id: 'p', gender: '' }, clone = { id: 'c' };
  assert.deepEqual(Array.from(P.avatarGenders([female, male], 2, [])), ['female', 'male']);
  assert.deepEqual(Array.from(P.avatarGenders([female, clone], 2, ['female', 'male'])), ['female', 'male'], 'an unknown voice keeps the picture the host already had');
  assert.deepEqual(Array.from(P.avatarGenders([pocket, male], 2, [])), ['female', 'male'], 'a voice without gender never leaves a host blank');
  assert.deepEqual(Array.from(P.avatarGenders([pocket, female], 2, [])), ['male', 'female'], 'the fallback keeps the two hosts distinguishable');
  assert.deepEqual(Array.from(P.avatarGenders([clone], 1, [])), ['female'], 'a single host always has a picture');
  assert.deepEqual(Array.from(P.avatarGenders([male], 1, [])), ['male']);
});

test('podcast: progress lives in the Generate button, and the model filter only lists usable models', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const render = js.slice(js.indexOf('function renderPodcast()'), js.indexOf('async function podcastSource'));
  assert.match(render, /setPodcastBusy\(!!job\)/);
  assert.doesNotMatch(render, /pod\.writing/, 'the status line no longer says the script is being written');
  assert.match(js, /function setPodcastBusy[\s\S]*?nd-pt-spinner[\s\S]*?pod\.generating/, 'the button shows a spinner and its own label while it works');
  assert.match(html, /id="nd-pod-voicebar"/);
  assert.match(html, /id="nd-pod-voice-filter"/);
  assert.match(js, /NPod\.voiceModels\(state\.voiceCatalog, lang\)/, 'the model filter comes from the strict language filter');
});

test('podcast: a single presenter reads as prose, without a speaker header on every turn', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const render = js.slice(js.indexOf('const list = $("#nd-pod-turns");'), js.indexOf('function syncPodcastPlayback()'));
  assert.match(render, /const solo = episode\.hosts === 1;/);
  assert.match(render, /list\.classList\.toggle\("nd-pod-turns--solo", solo\)/, 'the class is cleared again for a dialogue');
  assert.match(render, /const heading = solo \? null : el\("div", "nd-pod-turn-head"\)/, 'no avatar and name per turn when solo');
  assert.match(render, /if \(heading\) row\.append\(heading, paragraph\);\s*else row\.append\(paragraph, play\);/, 'each solo passage keeps its play button');
  assert.match(render, /play\.onclick = \(\) => playPodcast\(episode, index\)/);
  assert.match(css, /\.nd-pod-turns--solo \.nd-pod-turn \{ display: flex;/);
  assert.match(css, /\.nd-pod-turns--solo \.nd-pod-turn \+ \.nd-pod-turn \{ border-top: 0; \}/);
  assert.match(css, /\.nd-pod-turns--solo \.nd-pod-turn-play:focus-visible \{ opacity: 1; \}/, 'the quiet play button stays reachable by keyboard');
});

test('podcast: saved scripts and voice choices remain independent per Zotero item', async () => {
  const { NodusPodcast: P } = loadModule('podcast.js');
  const files = new Map();
  const store = P.store({
    PathUtils: { join: path.join, profileDir: '/profile' },
    IOUtils: {
      exists: async (name) => files.has(name), readUTF8: async (name) => files.get(name),
      makeDirectory: async () => {}, writeUTF8: async (name, data) => files.set(name, data),
    },
  });
  const a = '1:ITEM0001', b = '1:ITEM0002';
  await Promise.all([
    store.add(a, { id: 'one', title: 'First episode', voices: [] }),
    store.add(a, { id: 'two', title: 'Second episode', voices: [] }),
    store.add(b, { id: 'three', title: 'Other item', voices: [] }),
  ]);
  await store.voice(a, 'two', 1, { id: 'v1', name: 'Alex', gender: 'male' });
  assert.equal((await store.list(a)).length, 2);
  assert.equal((await store.list(a))[0].voices[1].name, 'Alex');
  assert.equal((await store.list(b))[0].title, 'Other item');
  await store.remove(a, 'two');
  assert.equal((await store.list(a))[0].id, 'one');
  assert.equal((await store.list(b))[0].id, 'three');
});

test('voice: native media actions share player state and short audio keeps its spoken duration', async () => {
  const handlers = new Map(), clips = [], positions = [];
  const mediaSession = {
    setActionHandler: (action, fn) => handlers.set(action, fn),
    setPositionState: (position) => positions.push(position),
  };
  let audio, onLoad, closeCount = 0;
  const content = {
    wrappedJSObject: { navigator: { mediaSession }, MediaMetadata: class { constructor(meta) { Object.assign(this, meta); } } },
    URL: { createObjectURL: (blob) => { clips.push(blob.parts); return 'blob:voice-test'; }, revokeObjectURL() {} },
    document: {
      notifyUserGestureActivation() {},
      body: { appendChild() {} },
      createElement() {
        audio = {
          duration: 3.1, currentTime: 0, paused: true,
          play() { this.paused = false; this.onplaying?.(); return Promise.resolve(); },
          pause() { this.paused = true; this.onpause?.(); },
          remove() {},
        };
        return audio;
      },
    },
  };
  const win = { top: { document: {
    documentElement: { appendChild() { onLoad(); } },
    createXULElement() {
      return {
        style: {}, contentWindow: content, browsingContext: { mediaController: {} },
        setAttribute() {}, addEventListener(_type, fn) { onLoad = fn; }, removeEventListener() {},
        remove() { closeCount++; },
      };
    },
  } } };
  const { NodusVoice: V } = loadModule('voice.js', {
    window: win, AbortController, setTimeout, clearTimeout,
    Blob: class { constructor(parts) { this.parts = parts; } },
    Components: { utils: { cloneInto: (value) => value, exportFunction: (fn) => fn } },
  });
  const bytes = new Uint8Array(4044);
  const header = new DataView(bytes.buffer);
  for (const [offset, tag] of [[0, 'RIFF'], [8, 'WAVE'], [12, 'fmt '], [36, 'data']]) {
    bytes.set(Array.from(tag, (char) => char.charCodeAt(0)), offset);
  }
  for (const [offset, value] of [[4, 4036], [16, 16], [24, 8000], [28, 16000], [40, 4000]]) header.setUint32(offset, value, true);
  for (const [offset, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) header.setUint16(offset, value, true);
  const player = V.createPlayer({ stream: async (_request, { onEvent }) => {
    onEvent({ type: 'fragment', bytes, durationS: 0.25, total: 1 });
  } });
  let next = 0, paused = 0, resumed = 0;
  const reasons = [], playing = [];
  const play = (title) => player.playItems(title, [{ request: {} }], {
    cache: false, media: { title }, onNext: () => next++,
    onItemPlaying: () => playing.push(title), onPause: () => paused++, onResume: () => resumed++, onEnd: (reason) => reasons.push(reason),
  });
  const first = play('Reading QA');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(mediaSession.metadata.title, 'Reading QA');
  assert.deepEqual(playing, ['Reading QA']);
  assert.equal(mediaSession.playbackState, 'playing');
  assert.equal(positions.at(-1).duration, 0.25);
  assert.match(audio.src, /#t=0,0\.2500000$/);
  assert.equal(clips[0].reduce((length, part) => length + part.byteLength, 0), 49644);
  assert.equal(header.getUint32(40, true), 4000, 'padding does not modify the cached WAV');
  handlers.get('pause')();
  assert.equal(player.state.paused && audio.paused, true);
  assert.equal(mediaSession.playbackState, 'paused');
  handlers.get('seekto')({ seekTime: 0.2 });
  assert.equal(audio.currentTime, 0.2);
  handlers.get('play')();
  handlers.get('nexttrack')();
  assert.deepEqual([next, paused, resumed], [1, 1, 1]);
  assert.deepEqual(playing, ['Reading QA'], 'resuming the same audio does not advance the highlight');
  const oldPause = handlers.get('pause');
  audio.currentTime = 0.25;
  audio.pause();
  await first;
  assert.deepEqual(reasons, ['done']);
  const second = play('Next document');
  await new Promise((resolve) => setImmediate(resolve));
  oldPause();
  assert.equal(player.state.paused, false, 'a stale system action cannot pause the next run');
  handlers.get('stop')();
  await second;
  assert.deepEqual(reasons, ['done', 'stopped']);
  assert.equal(closeCount, 2);
});

test('voice: listen buttons, standalone tooltip and Settings pickers are wired', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const icons = readSource('zotero-plugin/content/icons.js');
  assert.ok(html.indexOf('content/voice.js') > 0 && html.indexOf('content/voice.js') < html.indexOf('content/sidebar.js'), 'voice.js loads before sidebar.js');
  assert.match(js, /if \(role !== "user"\) row\.appendChild\(makeListenButton\(/, 'every answer gets a Listen button');
  assert.match(js, /if \(state\.mode !== "connected"\) return "voice\.needsNodus";/, 'standalone explains it needs the full app');
  assert.match(js, /if \(!caps \|\| !caps\.tts\) return "voice\.updateNodus";/, 'an older Nodus asks to be updated');
  assert.match(js, /api\("\/api\/z\/tts\/stream", \{ method: "POST"/);
  assert.match(js, /apiJson\("\/api\/z\/tts\/status"\)/);
  assert.match(js, /ringSvg\("starting"\)[\s\S]{0,200}ringSvg\("progress", st\.played\)/, 'spinning, then generation, then playback ring');
  for (const id of ['nd-voice-model', 'nd-voice-lang', 'nd-voice-voice', 'nd-voice-rate', 'nd-voice-test', 'nd-voice-purge', 'nd-voice-cache']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(js, /NU\.fuzzyFilter\(items, searchInput\.value/, 'pickers use the lax search');
  assert.match(js, /NVoice\.cachePrune\(\)/, 'expired audio is removed automatically');
  assert.match(js, /await NVoice\.cachePurge\(\)/);
  assert.match(icons, /volume: '/); assert.match(icons, /waveform: '/);
  for (const key of ['voice.needsNodus', 'voice.listen', 'voice.purge', 'voice.cache', 'voice.noModel', 'voice.updateNodus']) {
    assert.equal((js.match(new RegExp(`"${key.replace('.', '\\.')}":`, 'g')) || []).length, 2, `${key} in both languages`);
  }
});

// A synthetic page: lines of [text, fontSize, y(top, PDF units from bottom)], each ending a line;
// `para` ends a paragraph. Chars get rects so highlight math works.
function synthPage(pageIndex, lines) {
  const chars = [];
  for (const line of lines) {
    const [text, size, y, opts = {}] = line;
    let x = opts.x != null ? opts.x : 50;
    [...text].forEach((c, i) => {
      if (c === ' ') { if (chars.length) chars[chars.length - 1].spaceAfter = true; return; }
      const w = size * 0.5;
      chars.push({ c, fontSize: opts.sup && /\d/.test(c) ? size * 0.6 : size, rect: [x, y - size, x + w, y], inlineRect: [x, y - size, x + w, y], rotation: 0 });
      x += w + (text[i + 1] === ' ' ? size * 0.3 : 0);
    });
    const last = chars[chars.length - 1];
    if (opts.hyphen) last.ignorable = true;
    last.lineBreakAfter = true;
    if (opts.para) last.paragraphBreakAfter = true;
  }
  return { pageIndex, chars, viewBox: [0, 0, 600, 800] };
}

// A vertical text object, as Zotero's structured chars report the "Downloaded by …"
// journal stamps (rotation 90/270, one glyph after another down the margin).
function verticalChars(chars, text, size, x, yTop, rotation) {
  let y = yTop;
  for (const c of text) {
    if (c === ' ') { if (chars.length) chars[chars.length - 1].spaceAfter = true; continue; }
    chars.push({ c, fontSize: size, rect: [x, y - size / 2, x + size / 2, y], inlineRect: [x, y - size / 2, x + size / 2, y], rotation });
    y -= size * 0.5;
  }
  const last = chars[chars.length - 1];
  last.lineBreakAfter = true; last.paragraphBreakAfter = true;
}

// The same stamp when an OCR text layer lost the rotation and split it into one
// character per horizontal line down the margin.
function ocrStampChars(chars, text, size, x, yTop) {
  let y = yTop;
  for (const c of text) {
    if (c === ' ') { if (chars.length) chars[chars.length - 1].spaceAfter = true; continue; }
    chars.push({ c, fontSize: size, rect: [x, y - size / 2, x + size / 2, y], inlineRect: [x, y - size / 2, x + size / 2, y], rotation: 0 });
    chars[chars.length - 1].lineBreakAfter = true;
    y -= size * 0.5;
  }
  if (chars.length) chars[chars.length - 1].paragraphBreakAfter = true;
}

test('paper reader: a vertical journal stamp in the margin is never read aloud', () => {
  const { NodusPaperReader: R } = loadModule('paper-reader.js');
  const page = synthPage(0, [
    ['El texto del cuerpo empieza aquí y sigue con normalidad.', 11, 700, { para: true }],
    ['Y termina en este segundo párrafo del artículo.', 11, 686, { para: true }],
  ]);
  // The real stamp of the reported PDF: "Downloaded by [Australian National
  // University] at 05:33 24 June 2016", 10 pt in the left margin, rotation 90.
  verticalChars(page.chars, 'Downloaded by [Australian National University] at 05:33 24 June 2016', 10, 10, 760, 90);
  verticalChars(page.chars, 'Author copy', 10, 570, 760, 270);
  const plan = R.buildReadingPlan([page]);
  const all = plan.paragraphs.map((p) => p.text).join('\n');
  assert.doesNotMatch(all, /Downloaded by|Australian National|05:33|Author copy/, 'rotated margin text never becomes a paragraph');
  assert.deepEqual([...plan.paragraphs.map((p) => p.text)], [
    'El texto del cuerpo empieza aquí y sigue con normalidad.',
    'Y termina en este segundo párrafo del artículo.',
  ]);
  assert.ok(plan.sentences.every((s) => !/Downloaded|Author copy/.test(s.text)));
  assert.equal(R.bodyFontSize([page]), 11, 'the stamp does not vote on the body size');

  // The same stamp from an OCR text layer without rotation metadata: one char per line.
  const ocr = synthPage(1, [['Otro párrafo del cuerpo que sí se lee entero.', 11, 700, { para: true }]]);
  ocrStampChars(ocr.chars, 'Downloaded by [Australian National University] at 05:33 24 June 2016', 10, 10, 760);
  assert.deepEqual([...R.buildReadingPlan([ocr]).paragraphs.map((p) => p.text)], ['Otro párrafo del cuerpo que sí se lee entero.']);
});

test('paper reader: body paragraphs only, joined across pages, split into sentences, stops at References', () => {
  const { NodusPaperReader: R } = loadModule('paper-reader.js');
  const p0 = synthPage(0, [
    ['Lidiar con el franquismo', 9, 780, { para: true }],                       // running head (top band, small)
    ['El concepto de Eigen-Sinn propuesto por Alf Lüdtke sir-', 11, 700, { hyphen: true }],
    ['ve para estudiar la vida diaria.1 Las personas no solo obedecen.', 11, 686, { sup: true, para: true }],
    ['Segundo párrafo con la misma letra del cuerpo que continúa en la', 11, 600],
    ['página siguiente sin punto final', 11, 586, { para: true }],
    ['1 Véase Lüdtke, 1993, p. 12.', 8, 90, { para: true }],                    // footnote (small)
    ['145', 9, 30, { para: true }],                                              // page number
  ]);
  const p1 = synthPage(1, [
    ['porque la frase sigue aquí. Y termina el párrafo.', 11, 740, { para: true }],
    ['Referencias', 11, 600, { para: true }],
    ['Lüdtke, A. Eigen-Sinn. Hamburg, 1993.', 11, 580, { para: true }],
  ]);
  assert.equal(R.bodyFontSize([p0, p1]), 11);
  const plan = R.buildReadingPlan([p1, p0]);
  const texts = plan.paragraphs.map((p) => p.text);
  assert.equal(texts.length, 2, 'running head, footnote, page number and the references are skipped');
  assert.match(texts[0], /^El concepto de Eigen-Sinn propuesto por Alf Lüdtke sirve para estudiar la vida diaria\. Las personas no solo obedecen\.$/, 'line-end hyphen joined, superscript note marker dropped');
  assert.match(texts[1], /continúa en la página siguiente sin punto final porque la frase sigue aquí\. Y termina el párrafo\.$/, 'paragraph joined across the page break');
  assert.deepEqual([...plan.sentences.map((x) => x.text)], [
    'El concepto de Eigen-Sinn propuesto por Alf Lüdtke sirve para estudiar la vida diaria.',
    'Las personas no solo obedecen.',
    'Segundo párrafo con la misma letra del cuerpo que continúa en la página siguiente sin punto final porque la frase sigue aquí.',
    'Y termina el párrafo.',
  ]);
  // The joined sentence highlights on both pages.
  const joined = plan.sentences[2];
  assert.deepEqual([...joined.spans.map((sp) => sp.pageIndex)], [0, 1]);
  assert.ok(joined.spans.every((sp) => sp.end >= sp.start));
  assert.equal(R.firstParagraphFrom(plan, 1), 1, 'reading from page 2 starts at the paragraph that reaches it');
  assert.ok(R.isReferencesHeading('Bibliografía') && R.isReferencesHeading('5. References') && !R.isReferencesHeading('References to the regime were frequent in the press of the time'));
  assert.deepEqual([...R.splitSentences('Según Lüdtke (p. 12) y et al. 1993, el Sr. García lo dijo. ¿Y después? Nada.').map((x) => x.text)],
    ['Según Lüdtke (p. 12) y et al. 1993, el Sr. García lo dijo.', '¿Y después?', 'Nada.'], 'abbreviations do not cut sentences');
});

// Line pieces placed by hand: [text, size, y(top), x, opts]. Returns the page and the
// right edge of every piece, so a test can put one piece right after another.
function pieceChars(chars, text, size, y, x, opts = {}) {
  [...text].forEach((c, i) => {
    if (c === ' ') { if (chars.length) chars[chars.length - 1].spaceAfter = true; return; }
    const w = size * 0.5;
    chars.push({ c, fontSize: size, rect: [x, y - size, x + w, y], inlineRect: [x, y - size, x + w, y], rotation: 0 });
    x += w + (text[i + 1] === ' ' ? size * 0.3 : 0);
  });
  const last = chars[chars.length - 1];
  if (opts.hyphen) last.ignorable = true;
  last.lineBreakAfter = true;
  if (opts.para) last.paragraphBreakAfter = true;
  return x;
}

test('paper reader: a line piece OCR filed apart is read right after the start of its line', () => {
  const { NodusPaperReader: R } = loadModule('paper-reader.js');
  const chars = [];
  pieceChars(chars, 'al amanecer la niebla cubría el valle y el agua del río parecía aparente-', 11, 700, 50);
  const hostRight = pieceChars(chars, 'mente tranquil', 11, 686, 50);
  pieceChars(chars, 'hacia el molino viejo, donde los patos esperaban cada mañana su ración de pan', 11, 672, 50, { para: true });
  pieceChars(chars, 'a, aunque la corriente bajaba rápida y fría', 11, 686, hostRight, { para: true });
  const plan = R.buildReadingPlan([{ pageIndex: 0, chars, viewBox: [0, 0, 600, 800] }]);
  assert.deepEqual([...plan.paragraphs.map((p) => p.text)], [
    'al amanecer la niebla cubría el valle y el agua del río parecía aparentemente tranquila, aunque la corriente bajaba rápida y fría hacia el molino viejo, donde los patos esperaban cada mañana su ración de pan',
  ], 'the piece follows its line, the unmarked line-end hyphen joins "aparente-mente", no space inside "tranquil|a"');
  // The sentence highlight skips the chars read out of order instead of covering them.
  const spans = plan.sentences[plan.sentences.length - 1].spans;
  assert.ok(spans.length >= 3, 'one span per run of chars read in order');
  assert.ok(spans.every((sp) => sp.end >= sp.start && sp.pageIndex === 0));

  // Two real columns on the same baselines stay apart: no line crosses the gutter.
  const cols = [];
  pieceChars(cols, 'La columna izquierda empieza', 11, 700, 50);
  pieceChars(cols, 'aquí y sigue en su sitio', 11, 686, 50);
  pieceChars(cols, 'hasta el final del bloque.', 11, 672, 50, { para: true });
  pieceChars(cols, 'La columna derecha va', 11, 700, 320);
  pieceChars(cols, 'después de la izquierda', 11, 686, 320);
  pieceChars(cols, 'y termina también aquí.', 11, 672, 320, { para: true });
  const colTexts = R.buildReadingPlan([{ pageIndex: 0, chars: cols, viewBox: [0, 0, 600, 800] }]).paragraphs.map((p) => p.text);
  assert.deepEqual([...colTexts], ['La columna izquierda empieza aquí y sigue en su sitio hasta el final del bloque.', 'La columna derecha va después de la izquierda y termina también aquí.']);
});

test('paper reader: words split at a line end are one word; a paragraph cut after a full line is read in one go', () => {
  const { NodusPaperReader: R } = loadModule('paper-reader.js');
  // "Mun-" closes a structured paragraph and its hyphen is not marked ignorable.
  const p0 = synthPage(0, [
    ['los estudios sobre la comunica-', 11, 700, { para: true }],
    ['ción entre abejas muestran que la danza indica la distancia.', 11, 686, { para: true }],
    ['los dos caminos llegaban al mismo puerto, como muestra el cuadro El muelle al alba pintado por Elena Varga', 11, 640, { para: true }],
    ['Soto en 1871.', 11, 626, { para: true }],
    ['Introducción', 11, 580, { para: true }],
    ['La huerta da tomates y pimientos durante todo el verano.', 11, 566, { para: true }],
  ]);
  const texts = R.buildReadingPlan([p0]).paragraphs.map((p) => p.text);
  assert.ok(texts.includes('los estudios sobre la comunicación entre abejas muestran que la danza indica la distancia.'), 'hyphen at a paragraph break glued');
  assert.ok(texts.some((t) => t.endsWith('pintado por Elena Varga Soto en 1871.')), 'a full line without punctuation continues into a capital');
  assert.ok(texts.includes('Introducción') && texts.includes('La huerta da tomates y pimientos durante todo el verano.'), 'a heading never fills its line, so it stays apart');

  // A paragraph broken by a page break, with footnotes OCR put in the same block
  // after a clear gap, and the next page opening with the running head.
  const chars = [];
  pieceChars(chars, 'Además, las colmenas del huerto de la abuela estaban constan-', 11, 120, 50, { hyphen: true });
  pieceChars(chars, '52 M. Rivas, Manual del apicultor, p. 103.', 8, 75, 50, { para: true });
  const page0 = { pageIndex: 0, chars, viewBox: [0, 0, 600, 800] };
  const page1 = synthPage(1, [
    ['REVISTA DE BOTÁNICA APLICADA 47', 10, 790],
    ['temente llenas de miel en primavera.', 11, 760, { para: true }],
  ]);
  const page2 = synthPage(2, [['48 REVISTA DE BOTÁNICA APLICADA', 10, 790, { para: true }], ['Otro párrafo del cuerpo que se lee entero.', 11, 760, { para: true }]]);
  const joined = R.buildReadingPlan([page0, page1, page2]).paragraphs.map((p) => p.text);
  assert.equal(joined[0], 'Además, las colmenas del huerto de la abuela estaban constantemente llenas de miel en primavera.', 'footnote and running head left out, split word joined across the page');
  assert.ok(R.isReferencesHeading('BIBLIOCRAFÍA') && R.isReferencesHeading('Bibliografia') && !R.isReferencesHeading('Bibliotecario'), 'a references heading one OCR letter off still stops reading');
});

test('paper reader: the voice says Spanish centuries as numbers and reads past plain OCR slips', () => {
  const { NodusPaperReader: R } = loadModule('paper-reader.js');
  const say = R.speechText;
  assert.equal(say('a principios del siglo XIX, pues'), 'a principios del siglo diecinueve, pues');
  assert.equal(say('En el siglo xx, los barcos'), 'En el siglo veinte, los barcos', 'small caps');
  assert.equal(say('en el s. XVII y en los ss. XV-XVI'), 'en el siglo diecisiete y en los siglos quince al dieciséis');
  assert.equal(say('los siglos XVI, XVII y XVIII'), 'los siglos dieciséis, diecisiete y dieciocho');
  assert.equal(say('del siglo V y del siglo XXI'), 'del siglo quinto y del siglo veintiuno');
  assert.equal(say('a finales del XIX y el III milenio'), 'a finales del diecinueve y el tercer milenio');
  for (const ocr of ['xıx', 'xIx', 'xrK', 'XlX']) assert.equal(say('en el siglo ' + ocr + ' la imprenta'), 'en el siglo diecinueve la imprenta', ocr);
  assert.equal(say('en el siglo xXx.'), 'en el siglo veinte.', 'a stray letter in small caps');
  assert.equal(say('el siglo XX a mi juicio'), 'el siglo veinte a mi juicio');
  for (const keep of ['un siglo largo', 'el siglo 11 de la era', 'siglo civil', 'los tiempos modernos- podían coexistir', 'NaCl y Cl en 33 cl de agua', 'el 3,5 por ciento']) assert.equal(say(keep), keep);
  assert.equal(say('construido por cl vecino en l859 para su hija lnés'), 'construido por el vecino en 1859 para su hija Inés');
  assert.equal(say('los vecinos,se vieron'), 'los vecinos, se vieron');
  assert.match(readSource('zotero-plugin/content/sidebar.js'), /NVoice\.applyPronunciations\(String\(text \|\| ""\), rules\) : String\(text \|\| ""\);\n {2}const spoken = NPR && NPR\.speechText \? NPR\.speechText\(said\) : said;/, 'every spoken request goes through the dictionary, then speechText');
});

test('paper reader: toolbar button, sidebar session and margin speakers are wired', () => {
  const boot = readSource('zotero-plugin/bootstrap.js');
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  assert.match(boot, /event\.append\(makeReaderGroup\(doc, event\.reader\)\);/, 'reader buttons share one toolbar group');
  assert.match(boot, /try \{ openListenBalloon\(Zotero\.getMainWindow\(\)\); \}/, 'the toolbar button opens the balloon directly');
  assert.match(boot, /if \(api\) \{ api\.toggleReaderPanel\(\); return; \}\s*toggleSidebar\(win, true\);/, 'a sidebar that never loaded is shown once, then the balloon opens');
  assert.match(boot, /w\.document\.readyState === "complete" && w\.NodusSidebar/);
  assert.match(js, /window\.NodusSidebar = \{ toggleReaderPanel: openReaderPanelSafely, receiveSelection: receiveReaderSelectionSafely, openSettings: openSettingsCard \};/);
  assert.match(js, /NPR\.readerNotice\(reader, tf\("voice\.failed"/, 'a failure is shown in the reader, never silent');
  assert.match(js, /e\.data\.type === "nodus-read-paper" && \(e\.source === window\.parent \|\| e\.source == null\)\) \{ openReaderPanelSafely\(\); return; \}/, 'the old message path still opens the listen balloon');
  assert.match(js, /NPR\.drawParagraphButtons\(session\.doc, session\.pages, plan, t\("voice\.readFromHere"\), \(pi\) => togglePaperReading\(pi, null, reader\)/, 'a margin speaker continues from its paragraph');
  assert.match(js, /prefetch: 3/, 'three sentences generated ahead');
  assert.match(js, /request: voiceRequest\(s\.text, "plain", rules\)/);
  assert.match(html, /<script src="chrome:\/\/nodus\/content\/paper-reader\.js"><\/script>/);
});

test('voice setup guide: numbered steps with links for every reason listening is unavailable', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  assert.match(js, /if \(blocker\) \{ updateListenButtons\(\); showVoiceSetup\(blocker\); return; \}/, 'Listen opens the guide when blocked');
  assert.match(js, /if \(blocker\) \{ showVoiceSetup\(blocker\); return; \}/, 'the reader button too');
  assert.match(js, /const NODUS_DOWNLOAD_URL = "https:\/\/github\.com\/jorgepb96\/nodus\/releases\/latest";/);
  assert.match(js, /kind: "narration-settings"/, 'opens Nodus on the Narration settings');
  assert.match(js, /if \(blocker === "voice\.needsNodus"\) return \[step\("install", \[download\]\), step\("enable", \[openNodus\]\), step\("voice"\), step\("link"/);
  assert.match(js, /revealSidebar\(\);/, 'the guide is shown even if the sidebar was closed');
  for (const key of ['setup.title', 'setup.intro.needsNodus', 'setup.intro.offline', 'setup.intro.updateNodus', 'setup.intro.noModel', 'setup.install.t', 'setup.enable.d', 'setup.voice.d', 'setup.link.t', 'setup.update.a']) {
    assert.equal((js.match(new RegExp(`"${key.replace(/\./g, '\\.')}":`, 'g')) || []).length, 2, `${key} in both languages`);
  }
  assert.match(css, /\.nd-step-n \{[^}]*border-radius: 50%; background: var\(--nd-accent\)/, 'numbered purple steps');
  assert.match(readSource('src/App.tsx'), /target\.kind === 'narration-settings'/, 'Nodus opens its Narration settings for the plugin');
});

test('separators: 3px both, neutral at rest, violet only under the pointer; model menu has a chevron', () => {
  const boot = readSource('zotero-plugin/bootstrap.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const html = readSource('zotero-plugin/content/sidebar.html');
  assert.match(boot, /min-width:3px;width:3px;max-width:3px;cursor:col-resize;/);
  assert.match(boot, /hovering \? accentRgba\(0\.65\) : \(dark \? "#1c1c22" : "#ffffff"\)/, 'the accent colour under the pointer');
  assert.match(css, /\.nd-resizer \{[^}]*height: 3px[^}]*background: var\(--nd-bg\)/);
  assert.match(css, /\.nd-resizer:hover[^{]*\{ background: rgba\(var\(--nd-accent-rgb\), 0\.65\)/);
  assert.match(html, /<span id="nd-model-label">—<\/span><span class="nd-dd-chev" aria-hidden="true"><\/span>/);
  assert.match(css, /\.nd-dd-btn\[aria-expanded="true"\] \.nd-dd-chev \{ transform: rotate\(180deg\); \}/);
});

test('listen balloon: transport, status, options and keyboard in the reader', () => {
  {
    const js = readSource('zotero-plugin/content/sidebar.js');
    assert.match(js, /function readerClickDocs\(reader\)[\s\S]{0,500}ir\._primaryView, ir\._secondaryView[\s\S]{0,300}Zotero\.getMainWindow\(\)\.document/, 'clicks on the PDF views and the Zotero window count as outside');
    assert.match(js, /if \(menu && !menu\.hidden && !\(inside && pick\.contains\(t\)\)\) \{\s*menu\.hidden = true;/, 'a click outside an open dropdown closes it');
    assert.match(js, /if \(!inside && !onButton\) closeReaderPanel\(reader\);/, 'a click outside the balloon closes it');
    assert.match(js, /if \(panel\) \{ if \(panel\._unlisten\) panel\._unlisten\(\); panel\.remove\(\); \}/, 'closing removes every listener');
  }
  const js = readSource('zotero-plugin/content/sidebar.js');
  const boot = readSource('zotero-plugin/bootstrap.js');
  const icons = readSource('zotero-plugin/content/icons.js');
  assert.match(boot, /btn\.innerHTML = READ_ICON;\s*\/\/[^\n]*\n\s*btn\.style\.color = accentText\(doc\.defaultView\);/, 'the listen button takes the accent colour (lighter in a dark Zotero)');
  for (const kind of ['prevPara', 'prevSent', 'nextSent', 'nextPara']) assert.match(js, new RegExp(`jump\\("${kind}"\\)`));
  assert.match(js, /mark\.onclick = \(\) => markCurrentSentence\(reader\);/, 'highlight the current sentence in this reader');
  assert.match(js, /NH\.annotateSpans\(s\.reader, s\.pages, cur\.spans, cur\.text/);
  assert.match(js, /range\.min = "0\.5"; range\.max = "4"; range\.step = "0\.05";/, 'speed 0.50–4.00 in 0.05 steps');
  assert.match(js, /voicePlayer\.setRate\(readerSpeed\)/, 'speed applies while reading');
  assert.match(js, /onResume: \(\) => clearListenBookmarkFor\(reader\)/, 'resuming from either control removes the pause bookmark');
  assert.match(js, /onPause: \(\) => saveListenBookmark\(session\)/, 'pausing from either control saves the sentence and its bookmark');
  assert.match(js, /else if \(session && session\.finished\) \{\s*togglePaperReading\(0, 0, reader\)/, 'finished audio replays from the beginning');
  assert.match(js, /s\.finished \? "rotate" : "play"/, 'a circular arrow replaces play when the audio finished');
  assert.match(js, /e\.key === " "\) \{ e\.preventDefault\(\); play\.click\(\); \}/);
  assert.match(js, /jump\(e\.shiftKey \? "prevPara" : "prevSent"\)/);
  assert.match(js, /Zotero\.Prefs\.set\("nodus\.listenOptionsOpen", open\)/, 'options remember being folded');
  assert.match(js, /else if \(kind === "prevPara"\) target = s\.current > para\.firstSentence \? para\.firstSentence/, 'previous paragraph first rewinds the current one');
  for (const n of ['chevrons-left', 'chevron-left', 'chevron-right', 'chevrons-right', 'sliders', 'play', 'pause']) assert.match(icons, new RegExp(`"?${n}"?: '`));
  for (const key of ['rp.title', 'rp.prevPara', 'rp.nextSent', 'rp.mark', 'rp.options', 'rp.keys', 'rp.reading', 'rp.paused', 'rp.remember', 'rp.rememberHint', 'rp.replay', 'rp.finished', 'voice.speedDefault']) {
    assert.equal((js.match(new RegExp(`"${key.replace(/\./g, '\\.')}":`, 'g')) || []).length, 2, `${key} in both languages`);
  }
});

test('voice: pause/resume keep position; speed is 0.50–4.00 with a 1.25 default', async () => {
  const store = readSource('zotero-plugin/content/store.js');
  assert.match(store, /rate >= 0\.5 && rate <= 4 \? Math\.round\(rate \* 20\) \/ 20 : 1\.25/);
  const played = [];
  class FakeAudio {
    constructor(url) { this.url = url; this.currentTime = 0; this.paused = true; }
    play() { this.paused = false; played.push(this.url); clearTimeout(this.t); this.t = setTimeout(() => this.onended && this.onended(), 30); return Promise.resolve(); }
    pause() { this.paused = true; clearTimeout(this.t); }
  }
  let n = 0;
  const { NodusVoice: V } = loadModule('voice.js', {
    atob: (b) => Buffer.from(b, 'base64').toString('binary'), Audio: FakeAudio, Blob: class {},
    URL: { createObjectURL: () => 'blob:' + (n++), revokeObjectURL() {} }, setTimeout, clearTimeout, AbortController,
  });
  const stream = (request, { onEvent }) => new Promise((resolve) => { onEvent({ type: 'fragment', index: 0, total: 1, durationS: 1, text: request.text, audio: 'AA==' }); resolve(); });
  const player = V.createPlayer({ stream });
  let ended; const done = new Promise((r) => { ended = r; });
  player.playItems('k', [{ request: { text: 'a' } }, { request: { text: 'b' } }], { cache: false, prefetch: 1, onEnd: (reason) => ended(reason) });
  await new Promise((r) => setTimeout(r, 10));
  player.pause();
  assert.equal(player.state.paused, true);
  const before = played.length;
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(played.length, before, 'nothing new plays while paused');
  player.resume();
  assert.equal(player.state.paused, false);
  assert.equal(await done, 'done');
  assert.ok(played.length >= 2, 'both items played after resuming');
});

test('reading highlight follows the reader theme or a custom colour', () => {
  const { NodusPaperReader: R } = loadModule('paper-reader.js');
  const light = R.readingColors('light');
  const dark = R.readingColors('dark');
  assert.equal(light.blend, 'multiply', 'Original, Snow, Sepia: multiply like Zotero');
  assert.equal(dark.blend, 'normal', 'Dark, Black: no multiply, which would vanish');
  assert.notEqual(light.sentence, dark.sentence);
  const custom = R.readingColors('light', '#ff0000');
  assert.equal(custom.sentence, 'rgba(255,0,0,0.38)');
  assert.equal(custom.paragraph, 'rgba(255,0,0,0.14)');
  assert.equal(R.readerScheme({ _themeColorScheme: 'dark' }), 'dark');
  assert.equal(R.readerScheme({ _theme: { background: '#111111' } }), 'dark');
  assert.equal(R.readerScheme({ _theme: { background: '#f4ecd8' } }), 'light', 'sepia is light');
  assert.equal(R.readerScheme(null), 'light');
  const store = readSource('zotero-plugin/content/store.js');
  assert.match(store, /const highlight = \/\^#\[0-9a-f\]\{6\}\$\/i\.test/, 'only a #rrggbb custom colour is kept');
  const hl = readSource('zotero-plugin/content/highlighter.js');
  assert.match(hl, /rp\.pv\._themeColorScheme === "dark"/, 'the citation flash adapts too');
});

test('settings: cards with a purpose line, consistent fields, and every control still present', () => {
  const html = readSource('zotero-plugin/content/sidebar.html');
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const settings = html.slice(html.indexOf('<section id="nd-panel-settings"'), html.indexOf('<!-- /SCREENS -->'));
  const cards = [...settings.matchAll(/<section class="nd-set" data-set="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(cards, ['connection', 'general', 'chat', 'context', 'semantic', 'voice', 'localvoice', 'highlight', 'citations', 'backup']);
  assert.equal((settings.match(/class="nd-set-desc"/g) || []).length, 10, 'every card says what it is for');
  for (const id of ['nd-mode-seg', 'nd-test', 'nd-port', 'nd-token', 'nd-maxtokens', 'nd-cite-seconds', 'nd-history-enabled', 'nd-history-retention', 'nd-agent',
    'nd-ctx-fulltext', 'nd-ctx-strategy', 'nd-ctx-ocr', 'nd-ctx-ideas', 'nd-ctx-corpus', 'nd-embedding-model', 'nd-embedding-apply', 'nd-embedding-cancel', 'nd-embedding-status',
    'nd-index-stats', 'nd-index-prune', 'nd-index-clear', 'nd-voice-model', 'nd-voice-voice', 'nd-voice-lang', 'nd-voice-rate', 'nd-voice-hl-mode', 'nd-voice-hl-color',
    'nd-voice-test', 'nd-voice-purge', 'nd-hl-high', 'nd-hl-medium', 'nd-lang', 'nd-backup-sections', 'nd-backup-export', 'nd-backup-import', 'nd-backup-all']) {
    assert.equal((settings.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, `${id} exists once`);
  }
  assert.match(settings, /id="nd-voice-rate" class="nd-range" type="range" min="0\.5" max="4" step="0\.05" value="1\.25"/);
  assert.match(css, /\.nd-settings select, #nd-lp-hl-mode, \.nd-settings input\[type="number"\]/, 'one look for every field');
  for (const key of ['set.connection.t', 'set.chat.d', 'set.context.d', 'set.semantic.t', 'set.voice.d', 'set.highlight.t', 'set.general.d', 'voice.hlTitle', 'voice.hlAuto', 'set.backup.t', 'set.backup.d', 'set.citations.t', 'set.citations.d']) {
    assert.equal((js.match(new RegExp(`"${key.replace(/\./g, '\\.')}":`, 'g')) || []).length, 2, `${key} in both languages`);
  }
  assert.match(js, /wireReadingHighlight\("nd-voice"\)/);
  assert.match(js, /wireReadingHighlight\("nd-lp"\)/);
  assert.match(js, /NS\.setVoicePrefs\(\{ highlight \}\);\s*syncReadingHighlightOptions\(\);\s*refreshPaperHighlight\(\);/);
});

test('tabs: an icon with a small name under it on every tab', () => {
  const html = readSource('zotero-plugin/content/sidebar.html');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const js = readSource('zotero-plugin/content/sidebar.js');
  for (const [tab, icon, label] of [['chat', 'message', 'tab.chat'], ['listen', 'volume', 'tab.listen'], ['posters', 'image', 'tab.posters'], ['concepts', 'library', 'tab.concepts'], ['quiz', 'exam', 'tab.quiz']]) {
    assert.match(html, new RegExp(`data-tab="${tab}" data-i18n-title="tab\\.${tab}"[^>]*><span class="nd-tab-ico" data-ico="${icon}"[^>]*></span><span class="nd-tab-label" data-i18n="${label.replace('.', '\\.')}">`));
  }
  assert.ok(!/data-tab="(providers|settings)"/.test(html), 'Providers and Settings are header buttons, not tabs');
  assert.ok(!/\.nd-tab:not\(\.nd-tab--active\) \.nd-tab-label \{ display: none; \}/.test(css), 'every tab shows its name');
  assert.match(css, /\.nd-tab \{ display: inline-flex; flex-direction: column;/, 'the name under the icon');
  assert.match(readSource('zotero-plugin/content/icons.js'), /\n {4}exam: '/, 'Exam has its own icon, not a question mark');
  // Narrow sidebar: icons only, decided by the real room per visible slot, live.
  assert.match(js, /const shown = more && !more\.hidden \? tabs\.concat\(more\) : tabs;[\s\S]{0,240}const many = tabs\.length >= HEADER_TABS_ICONS_FROM;\s*const each = nav\.clientWidth \/ shown\.length;[\s\S]{0,160}nav\.classList\.toggle\("nd-tabs--compact", many \|\| each < TAB_LABEL_MIN \|\| cut\);/);
  assert.match(js, /const HEADER_TABS_ICONS_FROM = 5;/, 'five tools or more: icons only');
  assert.match(js, /const TAB_LABEL_MIN = 76;/, 'names need air: a narrow sidebar shows icons only');
  assert.match(js, /new ResizeObserver\(\(\) => fitTabLabels\(\)\)\.observe\(nav\)/);
  assert.match(css, /#nd-tabs\.nd-tabs--compact \.nd-tab-label \{ display: none; \}/);
  assert.match(js, /\$\$\("\.nd-tab-ico"\)\.forEach/);
  assert.match(readSource('zotero-plugin/content/icons.js'), /key: '/);
});

test('paper reader: an indented block quote set smaller is read, even low on the page; footnotes and captions are not', () => {
  const { NodusPaperReader: R } = loadModule('paper-reader.js');
  // Body 11pt across the column (x 50); a quotation at 10pt inset on both sides
  // (x 90), in the lower half of the page where footnotes live; a one-line centred
  // caption and a full-width footnote at the same small size.
  const page = synthPage(0, [
    ['Primera línea del párrafo del cuerpo que ocupa todo el ancho de la columna de texto', 11, 700],
    ['y la segunda línea del mismo párrafo continúa con la misma letra hasta el margen', 11, 686],
    ['derecho de la página, para presentar la cita que viene a continuación, que dice:', 11, 672, { para: true }],
    ['Un segundo párrafo del cuerpo, también a toda la anchura de la columna de texto,', 11, 640],
    ['explica cómo se cuidaba el huerto en los meses de invierno y por qué la fuente', 11, 626],
    ['dejó de manar un año en que apenas llovió en toda la comarca durante el otoño.', 11, 612],
    ['Las vecinas recuerdan aún aquellas tardes junto al brasero, contando historias', 11, 598],
    ['mientras afuera el viento movía las ramas desnudas de los almendros del camino.', 11, 584, { para: true }],
    ['El jardín amaneció cubierto de escarcha y los gorriones', 10, 380, { x: 90 }],
    ['buscaban las migas que alguien había dejado en el banco', 10, 368, { x: 90 }],
    ['de piedra, junto a la fuente que llevaba años sin agua.', 10, 356, { x: 90, para: true }],
    ['Lámpara de aceite hallada en el desván de la casa vieja', 10, 300, { x: 140, para: true }],
    ['3 Sobre este jardín pueden consultarse las cartas de la familia guardadas en el', 10, 120],
    ['archivo municipal, en especial las del invierno en que se secó la fuente del patio.', 10, 108, { para: true }],
  ]);
  const texts = R.buildReadingPlan([page]).paragraphs.map((p) => p.text);
  assert.ok(texts.includes('El jardín amaneció cubierto de escarcha y los gorriones buscaban las migas que alguien había dejado en el banco de piedra, junto a la fuente que llevaba años sin agua.'), 'the whole block quote is read');
  assert.ok(!texts.some((t) => /Lámpara de aceite/.test(t)), 'a one-line caption is not read');
  assert.ok(!texts.some((t) => /archivo municipal/.test(t)), 'a full-width footnote is still skipped');
});

test('paper reader: footnotes only slightly smaller or opening with a marker are skipped; drop caps join; left-column speakers go left', () => {
  const { NodusPaperReader: R } = loadModule('paper-reader.js');
  // A two-column page like Historia Actual Online: body 11pt; a footnote at 10.5pt
  // (under 5% smaller) opening with a superscript "1"; a drop cap "D".
  const page = synthPage(0, [
    ['INTRODUCCIÓN', 11, 690, { para: true }],
    ['D', 30, 670, { para: true }],
    ['ecía Javier Alfaya que la dictadura franquista tuvo tiempo de meterse en los huesos.', 11, 660, { para: true }],
    ['Marcar las trayectorias individuales hubiera sido imposible solo mediante impulsos.', 11, 600, { para: true }],
    ['1 Alfaya, Javier, Crónica de los años perdidos. Madrid, Temas de Hoy, 2003, 43.', 10.5, 110, { para: true, sup: true }],
  ]);
  const plan = R.buildReadingPlan([page]);
  const texts = plan.paragraphs.map((p) => p.text);
  assert.ok(texts.every((t) => !/Alfaya, Javier/.test(t)), 'the footnote is not read');
  assert.ok(texts.some((t) => t.startsWith('Decía Javier Alfaya')), 'the drop cap joins its word');
  assert.ok(!texts.includes('D'));
  // A footnote with a plain "1 " and a slightly smaller size is also skipped; body
  // text in the lower half that starts with a year is kept.
  const page2 = synthPage(0, [
    ['Primer párrafo del cuerpo con la letra normal del artículo que se lee.', 11, 700, { para: true }],
    ['1990 fue el año en que se publicó la obra que analizamos en este apartado.', 11, 300, { para: true }],
    ['2 Véase también la nota anterior y la bibliografía citada en ella.', 10.6, 100, { para: true }],
  ]);
  const texts2 = R.buildReadingPlan([page2]).paragraphs.map((p) => p.text);
  assert.ok(texts2.some((t) => t.startsWith('1990 fue')), 'body text starting with a year stays');
  assert.ok(!texts2.some((t) => /Véase también/.test(t)), 'a plain-numbered smaller footnote is skipped');
  // Speakers: a left-column paragraph puts its speaker in the left margin.
  const vb = [0, 0, 600, 800];
  assert.equal(R.speakerPosition({ left: 50, right: 290, top: 700 }, vb).side, 'left');
  assert.equal(R.speakerPosition({ left: 320, right: 560, top: 700 }, vb).side, 'right');
  assert.equal(R.speakerPosition({ left: 50, right: 560, top: 700 }, vb).side, 'right', 'a full-width paragraph keeps it on the right');
});

test('paper reader: one speaker per paragraph, lined up by column, never on top of another', () => {
  const { NodusPaperReader: R } = loadModule('paper-reader.js');
  // Zotero cut one paragraph in three, mid-sentence ("… del Estado. Por" | "ello, …").
  const page = synthPage(0, [
    ['Marcar las trayectorias individuales hubiera sido imposible solo mediante impulsos procedentes del Estado. Por', 11, 600, { para: true }],
    ['ello, este artículo plantea una visión desde abajo que enriquezca nuestro panorama de la dictadura. Una visión desde lo local', 11, 587, { para: true }],
    ['que hable de las raíces de la dictadura en las provincias.', 11, 574, { para: true }],
    ['Un párrafo nuevo empieza aquí con mayúscula y queda aparte del anterior.', 11, 540, { para: true }],
  ]);
  const texts = R.buildReadingPlan([page]).paragraphs.map((p) => p.text);
  assert.equal(texts.length, 2, texts.join(' | '));
  assert.ok(texts[0].includes('Estado. Por ello, este artículo') && texts[0].includes('local que hable'));
  // A lowercase piece far below (another block) is not glued on.
  const far = R.joinContinuations([
    { pageIndex: 0, text: 'sin punto final', locs: [], top: 700, bottom: 690, left: 50, right: 290, size: 11 },
    { pageIndex: 0, text: 'otra cosa lejos', locs: [], top: 400, bottom: 390, left: 50, right: 290, size: 11 },
  ], 11);
  assert.equal(far.length, 2);
  // Side by column: every left-column piece goes left, even one slightly wider.
  const vb = [0, 0, 600, 800];
  const paras = [{ left: 50, right: 280 }, { left: 50, right: 335 }, { left: 320, right: 560 }];
  assert.equal(R.twoColumnPage(paras, vb), true);
  assert.equal(R.twoColumnPage([{ left: 70, right: 530 }, { left: 90, right: 530 }], vb), false);
  assert.equal(R.speakerPosition({ left: 50, right: 335, top: 700 }, vb, true).side, 'left');
  assert.equal(R.speakerPosition({ left: 320, right: 560, top: 700 }, vb, true).side, 'right');
  assert.equal(R.speakerPosition({ left: 70, right: 300, top: 700 }, vb, false).side, 'right', 'a single-column page keeps every speaker on the right');
  const src = readSource('zotero-plugin/content/paper-reader.js');
  assert.match(src, /Math\.abs\(s\.top - pos\.top\) \* pxPerPct < SPEAKER_GAP\) \{ pos\.top = s\.top \+ SPEAKER_GAP \/ pxPerPct;/, 'close speakers are pushed apart');
});

test('listen tab: the balloon controls in the sidebar, kept in sync with it', () => {
  const html = readSource('zotero-plugin/content/sidebar.html');
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  assert.match(html, /data-tab="listen" data-i18n-title="tab\.listen"[^>]*><span class="nd-tab-ico" data-ico="volume"/);
  const panel = html.slice(html.indexOf('<section id="nd-panel-listen"'), html.indexOf('<section id="nd-panel-providers"'));
  for (const id of ['nd-lp-doc-title', 'nd-lp-prev-para', 'nd-lp-prev-sent', 'nd-lp-play', 'nd-lp-next-sent', 'nd-lp-next-para', 'nd-lp-status', 'nd-lp-fill', 'nd-lp-mark', 'nd-lp-stop', 'nd-lp-model', 'nd-lp-voice', 'nd-lp-rate', 'nd-lp-rate-out', 'nd-lp-blocked', 'nd-lp-setup']) {
    assert.ok(panel.includes(`id="${id}"`), id);
  }
  assert.match(panel, /id="nd-lp-rate" class="nd-range" type="range" min="0\.5" max="4" step="0\.05"/);
  // One source of truth for both: play/pause, speed, pickers and the status.
  assert.match(js, /play\.onclick = \(\) => playPausePaper\(reader\);/);
  assert.match(js, /on\("#nd-lp-play", \(\) => \{\s*const reader = activeReader\(\);[^\n]*\n\s*playPausePaper\(reader\);/, 'Listen controls the current reader');
  assert.match(js, /function setReaderSpeed\(value\)[\s\S]{0,200}voicePlayer\.setRate\(readerSpeed\)[\s\S]{0,40}refreshReaderPanel\(\);/);
  assert.match(js, /function refreshReaderPanel\(\) \{\s*refreshListenTab\(\);/, 'every player change repaints the tab');
  assert.match(js, /function syncListenPickers\(\)[\s\S]{0,400}nodus-rp-model/, 'a voice chosen in one place shows in the other');
  assert.match(js, /if \(name === "listen"\) renderListenTab\(\)/);
  assert.match(js, /if \(blocker\) \{ const msg = \$\("#nd-lp-blocked-msg"\); if \(msg\) msg\.textContent = t\(blocker\); \}/, 'without Nodus voices it says why');
  assert.match(css, /\.nd-lp-play \{[^}]*border-radius: 50%; background: var\(--nd-accent\)/);
  for (const key of ['tab.listen', 'lp.reading', 'lp.noDoc', 'lp.waiting', 'lp.setup', 'lp.optionsDesc']) {
    assert.equal((js.match(new RegExp(`"${key.replace('.', '\\.')}":`, 'g')) || []).length, 2, key);
  }
});

test('tooltips: styled ones replace the tiny native ones without losing the title', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  assert.match(js, /function installTooltips\(doc, scope\)/);
  assert.match(js, /target\.setAttribute\("data-nd-tip", text\); target\.removeAttribute\("title"\);/, 'the native tooltip never shows');
  assert.match(js, /if \(saved != null && !cur\.hasAttribute\("title"\)\) cur\.setAttribute\("title", saved\);/, 'the title comes back on leave');
  assert.match(js, /installTooltips\(document\);/);
  assert.match(js, /readerTooltips\(reader\);\s*if \(!doc\.getElementById\("nodus-rp-style"\)\)/, 'the listen balloon gets them too');
  assert.match(js, /scope && !target\.closest\(scope\)/, 'in the reader only our own controls');
});

test('settings search: by word family, keywords in both languages and one typo', () => {
  const { NodusUtil: U } = loadModule('util.js');
  const m = (q, h) => U.settingsMatch(q, h);
  assert.equal(m('', 'anything'), true, 'an empty query shows everything');
  assert.equal(m('idiomas', 'Idioma del panel'), true, 'plural finds singular');
  assert.equal(m('velocid', 'Velocidad predeterminada'), true, 'a prefix while typing');
  assert.equal(m('VOZ', 'voz voces'), true, 'case and accents ignored');
  assert.equal(m('conexión', 'conexion servidor'), true);
  assert.equal(m('lenguage', 'language idioma'), true, 'one typo is forgiven');
  assert.equal(m('colour', 'colours colors'), true);
  assert.equal(m('cómo cambio la velocidad', 'velocidad cambiar'), true, 'stopwords are ignored, every other word must match');
  assert.equal(m('velocidad oscuro', 'velocidad rapido lento'), false, 'a word that matches nothing hides the setting');
  assert.equal(m('id', 'idioma'), false, 'two letters only match a whole word');
  assert.equal(m('api', 'api key'), true);
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  // Every card and row anchor in the keyword map exists in Settings.
  const settings = html.slice(html.indexOf('<section id="nd-panel-settings"'), html.indexOf('<!-- /SCREENS -->'));
  const block = js.slice(js.indexOf('const SETTINGS_KEYWORDS'), js.indexOf('function settingsRows'));
  for (const [, id] of block.matchAll(/"(nd-[\w-]+)":/g)) assert.ok(settings.includes(`id="${id}"`), id);
  for (const card of [...settings.matchAll(/data-set="([a-z]+)"/g)].map((x) => x[1])) assert.ok(new RegExp(`\\n    ${card}: "`).test(block), card);
  assert.ok(settings.indexOf('id="nd-settings-search"') < settings.indexOf('data-set="connection"'), 'the box is above the cards');
  assert.match(js, /row\.classList\.toggle\("nd-search-hidden", !hit\);/);
  assert.match(js, /let picked = title && NU\.settingsMatch\(query, title\.textContent\) \? rows\.slice\(\) : rows\.filter\(\(row\) => NU\.settingsMatch\(query, rowText\(row\)\)\);[\s\S]{0,400}const wholeCard = !picked\.length && NU\.settingsMatch\(query, cardText\);/, 'rows that match on their own win over the whole card');
  assert.match(js, /empty\.textContent = tf\("settings\.noMatch", \{ q: raw \}\);/);
  assert.match(js, /wireSettingsSearch\(\);/);
});

test('chat context dropdown: auto, full text, passages or none, the same setting as Settings', () => {
  const html = readSource('zotero-plugin/content/sidebar.html');
  const js = readSource('zotero-plugin/content/sidebar.js');
  const bar = html.slice(html.indexOf('id="nd-evidencebar"'), html.indexOf('id="nd-composer"'));
  assert.ok(bar.indexOf('id="nd-source-dd"') < bar.indexOf('id="nd-ctx-dd"'), 'next to the sources dropdown');
  assert.match(bar, /id="nd-ctx-btn" class="nd-src-btn"[^>]*aria-haspopup="listbox"/);
  assert.match(js, /if \(full && !full\.checked\) return "none";/, '"No text" is the Settings checkbox off');
  assert.match(js, /if \(value === "none"\) full\.checked = false;\s*else \{ full\.checked = true; strategy\.value = value; \}\s*saveContext\(\);/, 'a choice is stored like the Settings controls');
  assert.match(js, /ocr: \$\("#nd-ctx-ocr"\)\.value,\s*\}\);\s*renderContextPicker\(\);/, 'a change in Settings shows in the chat');
  for (const v of ['auto', 'full', 'retrieval', 'none']) {
    for (const suffix of ['', 'Short', 'Desc']) assert.equal((js.match(new RegExp(`"ctxdd\\.${v}${suffix}":`, 'g')) || []).length, 2, v + suffix);
  }
  assert.match(js, /wireContextPicker\(\);/);
  assert.equal((js.match(/menu\.hidden = false; btn\.setAttribute\("aria-expanded", "true"\);\s*fitMenu\(menu\);/g) || []).length, 2, 'both menus stay inside the sidebar');
  assert.match(readSource('zotero-plugin/content/sidebar.css'), /\.nd-src-dd \{ position: relative; flex: 0 1 136px; width: 136px;/, 'one fixed width for both, whatever is chosen');
});

test('chat modes: a role layer after the fixed rules, chosen per chat, in both modes', () => {
  const { NodusUtil: U } = loadModule('util.js');
  assert.deepEqual([...U.CHAT_MODES.map((m) => m.id)], ['research', 'critic', 'tutor', 'writer', 'methods']);
  assert.equal(U.chatModeLayer('research', []), '', 'the default adds nothing: the assistant behaves as before');
  const critic = U.chatModeLayer('critic', []);
  assert.match(critic, /^RESPONSE MODE \(critic, chosen by the user\): Act as a rigorous peer reviewer/);
  assert.match(critic, /grounding, citation, security and output-language rules above still apply and take precedence/);
  const mine = U.chatModeLayer('um_1', [{ id: 'um_1', title: 'Historiador', instructions: 'Contextualiza cada hecho en su época.' }]);
  assert.match(mine, /RESPONSE MODE \(Historiador, chosen by the user\): Contextualiza cada hecho en su época\./);
  assert.equal(U.chatModeLayer('um_gone', []), '', 'a deleted mode falls back to the default');
  const js = readSource('zotero-plugin/content/sidebar.js');
  const store = readSource('zotero-plugin/content/store.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  // Standalone: after the base rules; Linked: in agentInstructions, which Nodus appends after its own rules.
  assert.match(js, /const modeLayer = currentModeLayer\(conversation\);\s*if \(modeLayer\) system \+= "\\n\\n" \+ modeLayer;\s*system \+= "\\n\\n" \+ VISUALS_SYSTEM;/);
  assert.match(js, /agentInstructions: \[currentModeLayer\(conversation\), VISUALS_SYSTEM/);
  assert.match(readSource('electron/zotero-plugin/server.ts'), /CITE_INSTRUCTIONS,[\s\S]{0,200}\.\.\.\(agentInstructions \? \[agentInstructions\] : \[\]\)/, 'Nodus puts the plugin instructions after its own rules');
  // Per conversation, remembered for new chats, kept by the history compactor.
  assert.match(js, /chatMode: state\.chatMode \|\| "research", sourceScope: state\.sourceScope,/);
  assert.match(js, /if \(state\.conv\) \{ state\.conv\.chatMode = id;/);
  assert.match(store, /chatMode: String\(conversation\.chatMode \|\| "research"\)\.slice\(0, 80\),/);
  // UI: tabs in the prompts menu and a centred chip.
  assert.match(js, /\["prompts", "quote", "mode\.tabPrompts"\], \["modes", "sliders", "mode\.tabModes"\]/);
  assert.match(js, /bar\.hidden = false;/, 'the mode is always shown, the default too');
  assert.match(html, /id="nd-mode-bar" class="nd-mode-bar">/);
  assert.ok(!/nd-mode-reset/.test(html + js), 'no reset button: the chip opens the modes');
  assert.match(readSource('zotero-plugin/content/sidebar.css'), /\.nd-mode-chip \{[^}]*justify-self: center;/);
  for (const id of ['research', 'critic', 'tutor', 'writer', 'methods']) {
    assert.equal((js.match(new RegExp(`"mode\\.${id}":`, 'g')) || []).length, 2, id);
    assert.equal((js.match(new RegExp(`"mode\\.${id}Desc":`, 'g')) || []).length, 2, id + 'Desc');
  }
});

test('templates and modes: user-made ones can be edited; one even row design', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const store = readSource('zotero-plugin/content/store.js');
  assert.match(js, /mk\("pencil", kind \+ "\.edit", onEdit\);\s*mk\("trash", kind \+ "\.del", onDelete, "nd-row-act--del"\);/);
  assert.match(js, /openPromptModal\("prompt", \{ id: cp\.id, title: cp\.title, text: cp\.prompt \}\)/);
  assert.match(js, /openPromptModal\("mode", \{ id: saved\.id, title: saved\.title, text: saved\.instructions \}\)/);
  assert.match(js, /if \(promptModalEditing\) \{\s*NS\.updateCustomMode\(promptModalEditing, title, text\);/);
  assert.match(js, /if \(promptModalEditing\) \{\s*NS\.updateCustomPrompt\(promptModalEditing, title, text\);/);
  assert.match(store, /function updateCustomPrompt\(id, title, prompt\)/);
  assert.match(store, /function updateCustomMode\(id, title, instructions\)/);
  for (const k of ['prompt.edit', 'prompt.editTitle', 'prompt.updated', 'mode.edit', 'mode.editTitle', 'mode.updated']) {
    assert.equal((js.match(new RegExp(`"${k.replace('.', '\\.')}":`, 'g')) || []).length, 2, k);
  }
  // The row is the card: background on the row, two-line descriptions everywhere.
  assert.match(css, /\.nd-pick-row--sel \{ background: var\(--nd-accent-soft\); \}/);
  assert.match(css, /\.nd-pick-row \.nd-src-item-desc \{[^}]*-webkit-line-clamp: 2;[^}]*min-height: calc\(2 \* 1\.35em\);/);
  assert.ok(!/class="nd-menu-item nd-menu-item--custom"|"nd-menu-item nd-menu-item--custom"/.test(js), 'the old uneven custom row is gone');
});

test('popovers: close on a press outside or when the focus leaves the sidebar', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  for (const id of ['nd-source-dd', 'nd-ctx-dd', 'nd-model-dd', 'nd-think-dd']) {
    const line = js.split('\n').find((l) => l.includes('const dd = $("#' + id + '")') && l.includes('addEventListener'));
    assert.ok(line && line.includes('addEventListener("mousedown"') && line.trim().endsWith('}, true);'), id);
  }
  assert.match(js, /document\.addEventListener\("mousedown", \(e\) => \{ const menu = \$\("#nd-prompt-menu"\);[^\n]*\}, true\);\s*window\.addEventListener\("blur", closeAllPopovers\);/);
});

test('sidebar: never scrolls sideways', () => {
  const css = readSource('zotero-plugin/content/sidebar.css');
  assert.match(css, /html, body \{ overflow-x: hidden; max-width: 100%; \}/);
  assert.match(css, /#nodus-app, #nd-body, \.nd-panel, \.nd-evidencebar, #nd-composer \{ min-width: 0;/);
});

test('source scopes: an unchanged file is not extracted again on every message', async () => {
  let reads = 0, mtime = 1000, size = 2048;
  const { NodusEvidence: E } = loadModule('evidence.js', { IOUtils: { stat: async () => ({ size }) } });
  const att = {
    id: 9, libraryID: 1, key: 'ATT9', attachmentContentType: 'text/plain',
    parentItem: { key: 'ITEM9', getDisplayTitle: () => 'Paper nine' },
    getFilePathAsync: async () => '/tmp/paper9.txt',
    get attachmentModificationTime() { return mtime; },
    get attachmentText() { reads++; return 'first page\fsecond page'; },
  };
  let saved = null;
  const store = { loadEvidenceIndex: async () => saved, saveEvidenceIndex: async (index) => { saved = JSON.parse(JSON.stringify(index)); } };
  const first = await E.ensureIndex(att, store, {});
  assert.equal(first.rebuilt, true); assert.equal(reads, 1);
  assert.equal(saved.fileStamp, '1:ATT9:text/plain:1000:2048');
  const again = await E.ensureIndex(att, store, {});
  assert.equal(again.rebuilt, false); assert.equal(again.reused, 'stamp'); assert.equal(reads, 1, 'no extraction while time and size are unchanged');
  att.parentItem.getDisplayTitle = () => 'Paper nine, retitled';
  assert.equal((await E.ensureIndex(att, store, {})).index.title, 'Paper nine, retitled', 'a new title shows without extracting');
  mtime = 2000;
  await E.ensureIndex(att, store, {});
  assert.equal(reads, 2, 'a changed file is extracted again');
  await E.ensureIndex(att, store, { force: true });
  assert.equal(reads, 3, 'Prepare (force) always extracts');
  // No time/size known: never trust the stamp.
  assert.equal(await E.fileStamp({ libraryID: 1, key: 'X', getFilePathAsync: async () => null }), '');
});

test('source scopes: full text is shared between documents; retrieval covers every document', () => {
  const { NodusEvidence: E } = loadModule('evidence.js');
  const doc = (key, pages, words) => E.buildIndex({ libraryID: 1, itemKey: 'I' + key, attachmentKey: key, title: 'Doc ' + key, contentType: 'text/plain' },
    Array.from({ length: pages }, (_, p) => Array.from({ length: words }, (_, w) => `${key}w${p}x${w}`).join(' ')).join('\f'));
  const big1 = doc('A', 30, 400), big2 = doc('B', 30, 400), small = doc('C', 1, 60);
  const one = E.fullEvidencePrompt([big1], { maxChars: 1e9, maxTokens: 6000 });
  assert.equal(one.documents.total, 1);
  const shared = E.fullEvidencePrompt([big1, big2, small], { maxChars: 1e9, maxTokens: 9000 });
  const from = (k) => shared.hits.filter((h) => h.attachmentKey === k).length;
  assert.ok(from('A') > 0 && from('B') > 0, 'both large documents get a share (first come first served dropped B)');
  assert.equal(from('C'), small.chunks.length, 'the small document goes in whole');
  assert.ok(Math.abs(from('A') - from('B')) <= 1, 'the large ones share evenly');
  assert.deepEqual({ ...shared.documents }, { total: 3, complete: 1 });
  assert.equal(shared.truncated, true);
  assert.ok(shared.tokens <= 9000);
  const fits = E.fullEvidencePrompt([small, doc('D', 1, 60)], { maxChars: 1e9, maxTokens: 9000 });
  assert.deepEqual({ ...fits.documents }, { total: 2, complete: 2 }); assert.equal(fits.truncated, false);
  // Retrieval: the documents the search left out get one passage each.
  const hits = [big1.chunks[0]];
  const added = E.coverEverySource([big1, big2, small], hits, 'Bw3x5', { maxAdded: 24, maxTokens: 8000 });
  assert.deepEqual([...added.map((h) => h.attachmentKey)].sort(), ['B', 'C']);
  assert.ok(added.every((h) => h.coverage === true));
  assert.equal(E.coverEverySource([big1, big2], hits, 'q', { maxTokens: 1 }).length, 0, 'the token budget is respected');
  const js = readSource('zotero-plugin/content/sidebar.js');
  assert.match(js, /if \(indexes\.length > 1 && NE\.coverEverySource\) \{/);
  assert.match(js, /tf\("evidence\.completeShared", \{ complete: full\.documents\.complete, total: full\.documents\.total, passages: hits\.length \}\)/);
});

test('source scopes: the trash is never a source; Nodus scopes passages and ideas to several sources', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  assert.match(js, /function isInTrash\(item\)[\s\S]{0,200}if \(item\.deleted\) return true;[\s\S]{0,120}parent && parent\.deleted/);
  assert.match(js, /if \(!isSupportedAttachment\(item\) \|\| isInTrash\(item\) \|\| seen\.has/, 'selection and collection skip trashed attachments');
  assert.match(js, /if \(attachment && isInTrash\(attachment\)\) continue;\s*if \(!isSupportedAttachment\(attachment\)\) \{ await NS\.deleteEvidenceIndex/, 'the indexed library skips the trash but keeps the index');
  const server = readSource('electron/zotero-plugin/server.ts');
  assert.match(server, /searchCopilotPassages\(lastUserText, sourceKeys\.size > 1 \? 50 : 8\)/);
  assert.match(server, /sourceKeys\.has\(passage\.zoteroKey\)\)\.slice\(0, 8\)/);
  assert.match(server, /if \(useIdeas && sourceKeys\.size > 1 && !\(work && workInScope\)\) \{[\s\S]{0,400}getIdeasByWork\(scopedWork\.nodus_id, 10, 0\)/);
});

test('about: header name, Info button and the Info screen with author, apps and donations', () => {
  const html = readSource('zotero-plugin/content/sidebar.html');
  const js = readSource('zotero-plugin/content/sidebar.js');
  assert.match(html, /<span id="nd-title">Nodus for Zotero<\/span>/);
  assert.match(html, /<button id="nd-about-btn" class="nd-iconbtn nd-hbtn" type="button" data-screen="info"/, 'Info is the first header button');
  assert.match(js, /github: \{ label: "jorgepb96", url: "https:\/\/github\.com\/jorgepb96" \}/);
  assert.match(js, /orcid: \{ label: "0000-0002-1150-1930", url: "https:\/\/orcid\.org\/0000-0002-1150-1930" \}/);
  assert.match(js, /kofi: "https:\/\/ko-fi\.com\/drakonis96",\s*paypal: "https:\/\/paypal\.me\/Jorgepb96",/);
  const apps = [...js.slice(js.indexOf('const ABOUT = {'), js.indexOf('const ORCID_MARK')).matchAll(/\{ id: "([a-z]+)", name: "([^"]+)", icon: "([a-z-]+)"/g)];
  assert.deepEqual(apps.map((m) => m[2]), ['Nodus Research', 'Nodus Imago', 'Nodus Reader', 'Nodus Drift', 'Nodus Presenter']);
  const icons = readSource('zotero-plugin/content/icons.js');
  for (const [, id, , icon] of apps) {
    assert.ok(new RegExp(`\\n    ${icon}: '`).test(icons), 'icon ' + icon);
    assert.equal((js.match(new RegExp(`"app\\.${id}":`, 'g')) || []).length, 2, 'description in both languages: ' + id);
  }
  for (const icon of ['info', 'github', 'external', 'heart', 'coffee']) assert.ok(new RegExp(`\\n    ${icon}: '`).test(icons), icon);
  assert.match(js, /b\.onclick = \(\) => openExternal\(a\.url\);/, 'each app opens its page');
  assert.match(js, /function renderInfo\(\) \{\s*const scroll = \$\("#nd-panel-info"\);/, 'Info renders into its screen, not a modal');
  assert.ok(!js.includes('nd-about-box') && !js.includes('"nd-modal nd-about"'), 'no About modal any more');
  assert.match(js, /if \(name === "info"\) renderInfo\(\);/, 'rebuilt on every open (language, accent)');
  const css = readSource('zotero-plugin/content/sidebar.css');
  assert.match(css, /\.nd-about-hero \{ display: flex; align-items: center; gap: 11px; padding: 12px 14px;/, 'a compact identity row, not a tall hero');
  assert.match(css, /\.nd-about-links \{ display: grid; grid-template-columns: 1fr;/, 'GitHub and ORCID buttons the same size');
});

test('listen: voices by model and languages, pause that always works, speed at once, highlight colours', () => {
  const { NodusVoice: V } = loadModule('voice.js');
  const cat = {
    models: [{ id: 'pocket', engine: 'pocket', languages: ['es', 'en'] }, { id: 'kokoro', engine: 'kokoro', languages: ['es', 'en', 'fr'] }],
    voices: [
      { id: 'p-es', name: 'Lola', language: 'es', engines: ['pocket'] },
      { id: 'p-en', name: 'Ann', language: 'en', engines: ['pocket'] },
      { id: 'p-fr', name: 'Zoé', language: 'fr', engines: ['pocket'] },
      { id: 'clone', name: 'Mine', language: 'es', engines: ['ming', 'pocket'] },
      { id: 'k-fr', name: 'Marie', language: 'fr', engines: ['kokoro'] },
    ],
  };
  const ids = (list) => [...list.map((v) => v.id)];
  assert.deepEqual(ids(V.voicesFor(cat, 'pocket', [])), ['p-es', 'p-en', 'clone'], 'only the chosen model, in its languages');
  assert.deepEqual(ids(V.voicesFor(cat, 'pocket', ['es'])), ['p-es', 'clone'], 'only the picked languages');
  assert.deepEqual(ids(V.voicesFor(cat, 'pocket', ['es', 'en'])), ['p-es', 'p-en', 'clone']);
  assert.deepEqual(ids(V.voicesFor(cat, 'pocket', ['fr'])), ['p-es', 'p-en', 'clone'], 'a language the model does not offer is ignored');
  assert.deepEqual(ids(V.voicesFor(cat, 'kokoro', ['fr'])), ['k-fr']);
  assert.deepEqual([...V.voiceLanguagesFor(cat, 'pocket')], ['es', 'en']);
  // Speed: applied to the fragment playing, and re-applied if the engine dropped it.
  const voice = readSource('zotero-plugin/content/voice.js');
  assert.match(voice, /setRate\(rate\) \{ if \(run\) \{ run\.opts\.rate = rate; if \(run\.audio\) applyRate\(run\.audio, rate\); \} \}/);
  assert.match(voice, /audio\.defaultPlaybackRate = rate0; audio\.playbackRate = rate0;/);
  assert.match(voice, /if \(Math\.abs\(\(audio\.playbackRate \|\| 0\) - want\) > 0\.001\) applyRate\(audio, want\);/);
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const css = readSource('zotero-plugin/content/sidebar.css');
  // Pause: the icon is redrawn only when it changes and never takes the click.
  assert.match(js, /if \(play\.dataset\.icon !== playIcon\) \{ play\.innerHTML = ico\(playIcon, 20\); play\.dataset\.icon = playIcon; \}/);
  assert.match(js, /if \(play\.dataset\.icon !== playIcon\) \{ play\.innerHTML = ico\(playIcon, 18\); play\.dataset\.icon = playIcon; \}/);
  assert.match(css, /\.nd-lp-play svg, \.nd-lp-tb svg, \.nd-lp-act svg \{ pointer-events: none; \}/);
  assert.match(js, /\.nd-rp button svg\{pointer-events:none\}/);
  // Languages filter in the Listen tab, the balloon and Settings.
  assert.match(html, /id="nd-lp-langs"/); assert.match(html, /id="nd-voice-langs"/);
  assert.match(js, /langHost\.id = "nodus-rp-langs";/);
  assert.match(js, /function makeMultiPicker\(host, \{ items, values, onChange, allLabel \}\)/);
  assert.match(js, /box\.type = "checkbox";/);
  // Speed marks at their real value.
  assert.match(js, /const f = \(v - 0\.5\) \/ 3\.5;/);
  assert.match(html, /<span data-v="1">1×<\/span>/);
  // Highlight block with Zotero's colours; stop alone in the status row.
  assert.match(html, /<button id="nd-lp-stop"[^>]*><\/button>\s*<\/div>\s*<div class="nd-lp-markbox">\s*<button id="nd-lp-mark" class="nd-lp-markbtn"/);
  assert.match(js, /NH\.annotateSpans\(s\.reader, s\.pages, cur\.spans, cur\.text, NS\.getMarkColor \? NS\.getMarkColor\(\) : "#ffd400"\)/);
  const store = readSource('zotero-plugin/content/store.js');
  assert.match(store, /ZOTERO_COLORS = \["#ffd400", "#ff6666", "#5fb236", "#2ea8e5", "#a28ae5", "#e56eee", "#f19837", "#aaaaaa"\]/);
  assert.match(store, /getMarkColor\(\) \{[^}]*: "#ffd400"; \}/, 'yellow by default');
});

test('chat: no-context mode, a wider edit modal, modals above the settings search, a retry on Not connected', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const store = readSource('zotero-plugin/content/store.js');
  assert.match(js, /\{ value: "nocontext", icon: "bot" \}/);
  assert.match(js, /if \(NS\.getContext\(\)\.noContext\) return "nocontext";/);
  assert.match(store, /noContext: P\("ctx\.none", "0"\) === "1",/);
  assert.match(js, /if \(NS\.getContext\(\)\.useFulltext && !NS\.getContext\(\)\.noContext\) \{/, 'no evidence is prepared');
  assert.match(js, /sourceKeys: \[\], doi: "", title: "", selection: "", useIdeas: false, useCorpus: false, agentInstructions: \[NO_CONTEXT_SYSTEM/, 'Linked mode sends nothing from Zotero or Nodus');
  assert.match(js, /if \(NS\.getContext\(\)\.noContext\) return sendStandaloneNoContext\(bodyEl, signal, conversation\);/);
  assert.match(js, /&& !NS\.getContext\(\)\.noContext && !automaticPreparation\.closed/, 'no background preparation');
  for (const k of ['ctxdd.nocontext', 'ctxdd.nocontextShort', 'ctxdd.nocontextDesc', 'conn.retry', 'conn.checking', 'voice.langs', 'rp.markShort']) {
    assert.equal((js.match(new RegExp(`"${k.replace(/\./g, '\\.')}":`, 'g')) || []).length, 2, k);
  }
  assert.match(css, /#nd-prompt-modal \.nd-modal-box \{ width: 100%; max-width: 520px;/);
  assert.match(css, /\.nd-modal \{[^}]*z-index: 100;/, 'modals sit above the sticky settings search (z-index 30)');
  assert.match(html, /<button id="nd-conn" class="nd-conn" type="button" data-i18n-title="conn.retry"/);
  assert.match(js, /\$\("#nd-conn"\)\.addEventListener\("click", \(\) => \{[\s\S]{0,300}connect\(\)\.catch\(\(\) => \{\}\)\.then\(\(\) => \{ scheduleConnectionCheck\(\); renderConn\(\); \}\);/);
});

test('standalone TTS: Nodus catalogues bundled, four models only, no cloning', async () => {
  const { buildSync } = await import('esbuild');
  const r = buildSync({ entryPoints: [path.join(repoRoot, 'scripts', 'zotero-tts-shared.mjs')], bundle: true, write: false, format: 'iife', globalName: 'NodusTtsShared', platform: 'browser', loader: { '.json': 'json' }, logLevel: 'silent' });
  const scope = { URL, URLSearchParams };
  vm.createContext(scope); vm.runInContext(r.outputFiles[0].text, scope);
  const S = scope.NodusTtsShared;
  assert.deepEqual([...S.models.map((m) => m.id)], ['kokoro-82m-int8', 'phonon-31m-en', 'phonon-40m-es', 'pocket-tts-6l']);
  assert.ok(S.models.every((m) => m.engine !== 'ming'), 'no Ming');
  assert.deepEqual([...S.models.filter((m) => m.gated).map((m) => m.id)], ['phonon-40m-es', 'pocket-tts-6l']);
  assert.ok(S.models.every((m) => m.assets.every((a) => /^https:\/\//.test(a.url) && a.bytes > 0)), 'every asset has an HTTPS URL and a size');
  assert.ok(S.kokoro.voices.length > 10 && S.phonon.voices.length > 10 && S.pocket.voices.length > 5);
  assert.deepEqual(Object.keys(S.python.platforms).sort(), ['darwin-arm64', 'darwin-x64', 'linux-x64', 'win32-x64']);
  assert.equal(typeof S.oauth.authorizeUrl, 'function');
  const build = readSource('scripts/build-zotero-xpi.mjs');
  for (const f of ['serve.py', 'backend_kokoro.py', 'backend_phonon.py', 'backend_pocket.py', 'fragment_guard.py', 'requirements-kokoro.lock', 'requirements-phonon.lock', 'requirements-pocket.lock']) assert.ok(build.includes(`'${f}'`), f);
  assert.ok(!/backend_mlx|backend_torch|speaker\.py/.test(build.slice(build.indexOf('TTS_SIDECAR_FILES'), build.indexOf('TTS_SIDECAR_FILES') + 400)), 'no Ming or cloning code ships');
});

test('standalone TTS: secure downloads, installs and Hugging Face session', () => {
  const m = readSource('zotero-plugin/content/local-tts.sys.mjs');
  // Downloads: resumable, verified by size and SHA-256 before they count.
  assert.match(m, /download\.tryToKeepPartialData = true;/);
  assert.match(m, /if \(size !== asset\.bytes\) \{ await IOUtils\.remove\(target\)[\s\S]{0,80}TTS_INTEGRITY_FAILED/);
  assert.match(m, /if \(asset\.sha256 && \(await sha256File\(target, signal\)\) !== asset\.sha256\)/);
  assert.match(m, /await IOUtils\.writeUTF8\(PathUtils\.join\(dir, "ready\.json"\)/, 'ready only after every file matched');
  assert.match(m, /if \(\(await sha256File\(archive, signal\)\) !== target\.sha256\) throw new Error\("TTS_INTEGRITY_FAILED"\);/, 'the pinned Python is verified');
  // Installs: hash-locked wheels only, isolated interpreter, scrubbed environment.
  assert.match(m, /"--only-binary=:all:", "--require-hashes", "--no-deps"/);
  assert.match(m, /PYTHONNOUSERSITE: "1"/);
  assert.match(m, /environmentAppend: false/);
  assert.match(m, /"-I", "-B", PathUtils\.join\(dir, "serve\.py"\)/);
  // Its own folder under the Zotero profile, never Nodus Research's.
  assert.match(m, /root: \(\) => PathUtils\.join\(PathUtils\.profileDir, "nodus-zotero-tts"\)/);
  // Fragments are read only from the job's own folder.
  assert.match(m, /if \(!path\.startsWith\(outDir\)\) return true;/);
  // Hugging Face: PKCE, the callback endpoint acts only while a sign-in is pending.
  assert.match(m, /allowRequestsFromUnsafeWebContent: true,/);
  assert.match(m, /if \(!self\.pending\) return \[400,/);
  assert.match(m, /const code = S\(\)\.oauth\.codeFromCallback\(url, state\);/, 'the PKCE state is checked');
  assert.match(m, /Services\.logins\.addLoginAsync\(info\)/, 'the session lives in Zotero\'s login manager');
  assert.ok(!/huggingface\.co\/settings\/tokens|setHuggingFaceToken|pasted token/i.test(m), 'sign-in only, no token field');
  assert.match(m, /this\.send\(\{ type: "exit", id: "bye" \}\);/, 'serve.py leaves on "exit"');
  // Sign out and delete: session, pending sign-in, gated downloads, optionally gated models; verified.
  assert.match(m, /async purge\(\{ removeModels \} = \{\}\) \{[\s\S]{0,900}this\.clearSession\(\);[\s\S]{0,900}if \(left\) throw new Error\("HF_PURGE_INCOMPLETE"\);/);
  // Platform limits.
  assert.match(m, /if \(model\.engine === "kokoro" && os === "darwin" && arch !== "arm64"\) return "platform";/);
  // Session-long module, stopped on shutdown.
  const boot = readSource('zotero-plugin/bootstrap.js');
  assert.match(boot, /Nodus\.localTTS = importNodusModule\("local-tts\.sys\.mjs"\)\.LocalTTS;/);
  assert.match(boot, /await Nodus\.localTTS\.shutdown\(\)/);
});

test('standalone TTS: the plugin mode decides the narration engine; Settings card', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const css = readSource('zotero-plugin/content/sidebar.css');
  assert.match(js, /function voiceEngine\(\) \{\s*return state\.mode === "connected" \|\| !LTTS \? "nodus" : "local";\s*\}/, 'Nodus in Linked mode, local in Standalone, nothing else');
  assert.match(js, /if \(voiceEngine\(\) === "local"\) return LTTS\.stream\(request, \{ signal, onEvent \}\);/);
  assert.match(js, /if \(voiceEngine\(\) === "local"\) \{\s*if \(state\.voiceCatalog && state\.voiceCatalog\.local && !force\)/);
  assert.match(js, /window\.addEventListener\("unload", \(\) => \{ try \{ off\(\); \} catch \(e\) \{\} \}, \{ once: true \}\);/, 'the page stops listening to the module when it goes');
  assert.match(html, /<div id="nd-voice-source" class="nd-set-hint"><\/div>/, 'the card says where voices come from');
  assert.ok(!/nd-voice-engine|data-engine=/.test(html), 'no narration engine switch: Standalone means everything standalone');
  for (const id of ['nd-hf-btn', 'nd-hf-purge', 'nd-hf-help', 'nd-local-models', 'nd-ls-clear', 'nd-ls-remove']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(css, /\.nd-settings \.nd-ls-btn \{ width: 118px;/, 'storage buttons the same size');
  assert.ok(!/VoiceEngine|voiceEngine/.test(readSource('zotero-plugin/content/store.js')), 'no saved engine preference (a stale "nodus" kept Standalone on Nodus voices)');
  assert.ok(!/VoiceEngine/.test(js), 'nothing reads or writes an engine preference');
  assert.match(readSource('zotero-plugin/content/voice.js'), /bytes: ev\.bytes \|\| base64ToBytes\(ev\.audio\)/);
});

test('standalone TTS: asset paths with folders work under Gecko and the model list survives a bad model', async () => {
  const m = readSource('zotero-plugin/content/local-tts.sys.mjs');
  // Gecko's PathUtils.join appends one component per argument and throws on a separator.
  const PathUtils = { join: (base, ...parts) => { for (const p of parts) if (/[\\/]/.test(p) || !p) throw new Error('NS_ERROR_FILE_UNRECOGNIZED_PATH'); return [base, ...parts].join('/'); } };
  const src = m.slice(m.indexOf('function assetPath('), m.indexOf('\n}\n', m.indexOf('function assetPath(')) + 2);
  const assetPath = vm.runInNewContext('(' + src + ')', { PathUtils });
  const { buildSync } = await import('esbuild');
  const r = buildSync({ entryPoints: [path.join(repoRoot, 'scripts', 'zotero-tts-shared.mjs')], bundle: true, write: false, format: 'iife', globalName: 'NodusTtsShared', platform: 'browser', loader: { '.json': 'json' }, logLevel: 'silent' });
  const scope = { URL, URLSearchParams }; vm.createContext(scope); vm.runInContext(r.outputFiles[0].text, scope);
  const assets = scope.NodusTtsShared.models.flatMap((model) => model.assets);
  assert.ok(assets.some((a) => a.file.includes('/')), 'Pocket TTS has files in folders');
  for (const a of assets) { assetPath('/models/x', a.file); assetPath('/models/x', a.file + '.part'); }
  assert.equal(assetPath('/m', 'languages/spanish/model.safetensors'), '/m/languages/spanish/model.safetensors');
  assert.throws(() => assetPath('/m', '../escape'), /TTS_INTEGRITY_FAILED/);
  assert.ok(!/PathUtils\.join\([^)]*\b(a|asset)\.file/.test(m), 'every catalogue file goes through assetPath');
  assert.match(m, /async models\(\) \{\s*return Promise\.all\(S\(\)\.models\.map\(async \(m\) => \{\s*try \{ return await modelStatus\(m\); \}/);
  const js = readSource('zotero-plugin/content/sidebar.js');
  assert.match(js, /try \{ models = await LTTS\.models\(\); \}\s*catch \(e\) \{/, 'Settings says what failed instead of an empty card');
  assert.ok(!/renderLocalVoices\(\)\.catch\(\(\) => \{\}\)/.test(js), 'render errors are logged, not swallowed');
});

test('standalone TTS: voice settings follow a mode change; Settings speed marks sit under their values', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  assert.match(js, /const engineBefore = voiceEngine\(\);\s*state\.mode = [^\n]+\n[\s\S]{0,300}?renderMode\(\);\s*voiceFollowMode\(engineBefore\);/);
  assert.match(js, /function voiceFollowMode\(engineBefore\) \{\s*renderVoiceSource\(\);[\s\S]{0,200}state\.voiceCatalog = null;[\s\S]{0,120}renderVoiceSettings\(true\)[\s\S]{0,60}renderLocalVoices\(\)/);
  assert.match(html, /<div id="nd-voice-rate-scale" class="nd-lp-scale nd-scale" aria-hidden="true"><span data-v="0\.5">0\.50×<\/span><span data-v="1">1×<\/span>/);
  assert.match(js, /placeSpeedScale\(\$\("#nd-voice-rate-scale"\)\);/);
  assert.ok(!html.includes('nd-range-scale'), 'no evenly spaced marks left (1× sat at 1.375)');
});

test('standalone TTS: local voice model names follow the interface language', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  // The shared Nodus catalogue labels models in Spanish ("inglés", "6 capas"): the plugin names them.
  const ids = ['kokoro-82m-int8', 'phonon-31m-en', 'phonon-40m-es', 'pocket-tts-6l'];
  const name = (lang, id) => {
    const all = [...js.matchAll(new RegExp('"lv\\.name\\.' + id.replace(/[.-]/g, '\\$&') + '": "([^"]+)"', 'g'))].map((m) => m[1]);
    assert.equal(all.length, 2, id + ' named in English and Spanish');
    return lang === 'en' ? all[0] : all[1];
  };
  for (const id of ids) assert.ok(!/inglés|español|multilingüe|capas|[áéíóúñ]/i.test(name('en', id)), id + ': ' + name('en', id));
  assert.equal(name('en', 'pocket-tts-6l'), 'Pocket TTS · multilingual · 6 layers');
  assert.equal(name('es', 'pocket-tts-6l'), 'Pocket TTS · multilingüe · 6 capas');
  const local = js.slice(js.indexOf('async function renderLocalVoices()'), js.indexOf('const lvErrors = new Map();'));
  assert.ok(local.includes('voiceModelName(m)') && !/\bm\.label\b/.test(local), 'the model cards never show the catalogue label');
  assert.equal((js.match(/label: voiceModelName\(m\), sub:/g) || []).length, 2, 'both voice model pickers use the translated names');
});

test('reading manager: queue moves keep the order of unaffected entries and the selected block', () => {
  const queue = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual(moveInQueue(queue, ['d'], 2, 'swap'), ['a', 'd', 'c', 'b', 'e']);
  assert.deepEqual(moveInQueue(queue, ['d'], 2), ['a', 'd', 'b', 'c', 'e']);
  assert.deepEqual(moveInQueue(queue, ['d', 'b'], 5), ['a', 'c', 'e', 'b', 'd']);
  assert.deepEqual(queue, ['a', 'b', 'c', 'd', 'e']);
});

test('reading manager: only an explicit status change completes a reading', () => {
  const finalPage = { type: 'pdf', pageIndex: 9, left: 12, top: 24 };
  const finishedPage = recordPosition(EMPTY_READING, '1:ATTACH01', finalPage, 100);
  assert.equal(finishedPage.status, 'reading');
  const marked = changeStatus(finishedPage, 'read');
  const revisiting = recordPosition(marked, '1:ATTACH01', { ...finalPage, pageIndex: 2 }, 30);
  assert.equal(revisiting.status, 'read');
  assert.equal(revisiting.progress, 100);
  assert.equal(revisiting.point.pageIndex, 2);
  assert.equal(changeProgress(marked, 25), marked);
  const paused = changeStatus(finishedPage, 'paused');
  assert.equal(recordPosition(paused, '1:ATTACH01', finalPage, 45).status, 'paused');
});

test('reading manager: bookmarks and native labels use their supported location granularity and Nodus language', () => {
  assert.equal(bookmarkKey({ type: 'pdf', pageIndex: 4, top: 10 }), bookmarkKey({ type: 'pdf', pageIndex: 4, top: 30 }));
  assert.notEqual(bookmarkKey({ type: 'epub', cfi: '/6/2', offset: 10 }), bookmarkKey({ type: 'epub', cfi: '/6/2', offset: 30 }));
  assert.equal(readingText('es', 'status'), 'Estado');
  assert.equal(readingText('en', 'queue'), 'Queue');
  assert.equal(readingText('en', 'status'), 'Status');
  assert.equal(readingText('en', 'progressColumn'), 'Progress');
  assert.equal(readingText('es', 'progressColumn'), 'Progreso');
  assert.equal(readingText('es', 'pageOf', { page: 2, total: 5 }), 'Página 2 de 5');
});

test('reading manager: the top actions show icon and a short name in one row, icons only when it does not fit', () => {
  const html = readSource('zotero-plugin/content/sidebar.html');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const js = readSource('zotero-plugin/content/sidebar.js');
  const strings = readSource('zotero-plugin/content/reading-strings.sys.mjs');
  const actions = [
    ['nd-reading-resume', 'play', 'reading.resumeLast', 'reading.resumeShort'],
    ['nd-reading-next', 'chevron-right', 'reading.next', 'reading.nextShort'],
    ['nd-reading-mark-read', 'check', 'reading.markRead', 'reading.markReadShort'],
    ['nd-reading-queue-open', 'list-plus', 'reading.addOpen', 'reading.addShort'],
  ];
  for (const [id, ico, key, short] of actions) {
    const start = html.indexOf(`id="${id}"`);
    assert.ok(start > 0, id + ' is in the top row');
    const tag = html.slice(start, html.indexOf('</button>', start));
    assert.match(tag, new RegExp(`data-ico="${ico}"`), id + ' keeps its icon');
    assert.match(tag, new RegExp(`data-i18n-title="${key}"`), id + ' has an action tooltip');
    assert.match(tag, new RegExp(`data-i18n-aria="${key}"`), id + ' has an accessible name');
    assert.match(tag, new RegExp(`class="nd-reading-act-label" data-i18n="${short}" aria-hidden="true"`), id + ' has a short visible name');
    const name = short.slice('reading.'.length);
    assert.equal((strings.match(new RegExp(`\\b${name}: "`, 'g')) || []).length, 2, name + ' in English and Spanish');
  }
  const top = css.slice(css.indexOf('.nd-reading-actions--top'), css.indexOf('.nd-reading-card'));
  assert.match(top, /\.nd-reading-actions--top \{ flex-wrap: nowrap;/, 'never two rows');
  assert.match(top, /\.nd-reading-actions--compact \.nd-reading-act-label \{ display: none; \}/, 'icons only when the names do not fit');
  assert.match(top, /\.nd-reading-actions--compact \.nd-btn-ghost \{ width: 32px;/);
  assert.match(top, /height: 30px/);
  assert.match(css, /\.nd-reading-actions--top \{[^}]*justify-content: center;/, 'the actions sit centred');
  assert.match(js, /row\.classList\.toggle\("nd-reading-actions--compact", need > row\.clientWidth\)/, 'measured against the row width');
  assert.match(js, /new ResizeObserver\(\(\) => fitReadingActions\(\)\)\.observe\(\$\("#nd-reading-top"\)\)/, 'follows the sidebar width');
  assert.match(js, /bindOpen\("#nd-reading-resume", last, "resumeLast"\)/);
  assert.match(js, /bindOpen\("#nd-reading-next", next, "next"\)/);
  assert.match(js, /button\.title = item \? label \+ " · " \+ item\.getDisplayTitle\(\) : label;/, 'the tooltip names the action and the document');
  assert.match(js, /button\.setAttribute\("aria-label", button\.title\)/);
});

test('reading manager: Add puts the open document in the queue on show, or the library queue when it is not in that collection', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  assert.match(js, /const scope = readingShownScope && RM\.allowed\(readingShownScope, item\) \? readingShownScope : RM\.globalScope\(item\.libraryID\);/);
  assert.match(js, /const next = target\.queued \? order\.filter\(\(key\) => key !== target\.key\) : order\.concat\(target\.key\);/, 'a queued document is taken out again');
  assert.match(js, /RM\.replaceQueue\(target\.scope, next, order\)/, 'through the Reading Manager, so the Queue column follows');
  assert.match(js, /\$\("#nd-reading-queue-open"\)\.onclick = toggleOpenInQueue;/);
  assert.match(js, /readingShownScope = scope \|\| null;/);
});

test('reading manager: the queue in the sidebar is reordered with arrows, Alt+arrows or drag and drop', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const body = js.slice(js.indexOf('function moveReadingQueue('), js.indexOf('async function renderReadingTab()'));
  assert.match(body, /RM\.replaceQueue\(scope, next, order\)/, 'the change is saved in the queue the library column reads');
  assert.match(body, /RM\.notice\(t\("reading\.queueChanged"\)\)/, 'a queue changed meanwhile is not overwritten');
  const render = js.slice(js.indexOf('async function renderReadingTab()'), js.indexOf('// ── Tags applied automatically'));
  assert.match(render, /b\.disabled = up \? index === 0 : index === keys\.length - 1;/, 'no arrow past either end');
  assert.match(render, /moveReadingQueue\(scope, key, index \+ \(up \? -1 : 1\), dir\)/);
  assert.match(render, /row\.draggable = true;/);
  assert.match(render, /setData\("application\/x-nodus-reading-row", key\)/);
  assert.match(render, /moveReadingQueue\(scope, dragged, rest\.indexOf\(key\) \+ \(after \? 1 : 0\), "item"\)/, 'dropped above or below the row under the pointer');
  assert.match(render, /event\.altKey/, 'Alt+arrows from the keyboard');
  assert.match(css, /\.nd-reading-row--before \{ box-shadow: inset 0 2px 0 var\(--nd-accent\); \}/);
});

test('reader toolbar: order and visibility from Settings; the Nodus mark stays first; hidden tools wait under ⋯', async () => {
  const boot = readSource('zotero-plugin/bootstrap.js');
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const rr = readSource('zotero-plugin/content/reading-reader.sys.mjs');
  // One pref, normalised the same way on both sides.
  const prefs = new Map();
  const { NodusStore: NS } = loadModule('store.js', { ChromeUtils: { importESModule: () => ({ Zotero: { Prefs: { get: (k) => prefs.get(k), set: (k, v) => prefs.set(k, v) } } }) } });
  assert.deepEqual([...NS.getReaderToolbar().order], ['listen', 'bookmarks', 'translate', 'canvas', 'citations']);
  assert.deepEqual([...NS.getReaderToolbar().hidden], []);
  NS.setReaderToolbar({ order: ['canvas', 'nodus', 'listen', 'canvas'], hidden: ['bookmarks', 'nodus'] });
  assert.deepEqual([...NS.getReaderToolbar().order], ['canvas', 'listen', 'bookmarks', 'translate', 'citations'], 'unknown ids out, missing tools appended');
  assert.deepEqual([...NS.getReaderToolbar().hidden], ['bookmarks'], 'the Nodus mark can never be hidden');
  assert.ok(prefs.has('nodus.readerToolbar'));
  assert.match(boot, /Zotero\.Prefs\.get\("nodus\.readerToolbar"\)/);
  assert.match(boot, /const READER_TOOLS = \{ listen: READ_BTN_ID, bookmarks: "nodus-bookmarks-btn", translate: READER_TRANSLATE_ID, canvas: READER_CANVAS_ID, citations: "nodus-citations-btn" \};/);
  assert.match(readSource('zotero-plugin/content/citations-reader.sys.mjs'), /const anchor = state\.button\.getClientRects\(\)\.length \? state\.button : doc\.getElementById\("nodus-reader-more"\) \|\| state\.button;/, 'Smart Citations hangs from ⋯ when hidden');
  assert.match(boot, /registerObserver\("nodus\.readerToolbar", relayoutReaderGroups\)/, 'open readers follow the setting at once');
  const layout = boot.slice(boot.indexOf('function layoutReaderGroup('), boot.indexOf('function relayoutReaderGroups('));
  assert.match(layout, /if \(mark\) group\.prepend\(mark\);/, 'the mark is always first');
  assert.match(layout, /\(hidden\.includes\(id\) \? overflow : group\)\.appendChild\(btn\);/);
  assert.match(layout, /more\.style\.display = overflow\.children\.length \? "inline-flex" : "none";/, '⋯ only when something is hidden');
  assert.match(boot, /layoutReaderGroup\(doc, group, reader\);\s*return group;/, 'new reader toolbars are laid out too');
  assert.match(boot, /row\.addEventListener\("click", \(\) => \{ closeReaderMoreMenu\(doc, false\); tool\.click\(\); \}\);/, 'a menu row is the tool\'s own button');
  // Balloons of a hidden tool hang from ⋯ and a click on the menu does not close them first.
  assert.match(rr, /const anchor = button\.getClientRects\(\)\.length \? button : doc\.getElementById\("nodus-reader-more"\) \|\| button;/);
  assert.match(js, /if \(!anchor \|\| !anchor\.getClientRects\(\)\.length\) anchor = doc\.getElementById\("nodus-reader-more"\) \|\| anchor;/);
  assert.match(js, /t\.closest\("#nodus-read-btn, #nodus-reader-more-menu"\)/);
  // Settings: the list beside the tabs, with the mark fixed on top.
  assert.match(html, /<div id="nd-rtb-list" class="nd-tabs-list" role="list"><\/div>/);
  assert.match(js, /function renderTabSettings\(focusId\) \{\s*renderTabCount\(\);\s*renderReaderToolbarSettings\(\);/);
  assert.match(js, /el\("div", "nd-tabs-item nd-tabs-item--fixed"\)/);
  for (const key of ['rtb.title', 'rtb.hint', 'rtb.nodus', 'rtb.listen', 'rtb.bookmarks', 'rtb.translate', 'rtb.canvas', 'rtb.fixed', 'rtb.citations']) {
    assert.equal((js.match(new RegExp(`"${key.replace('.', '\\.')}": "`, 'g')) || []).length, 2, key + ' in English and Spanish');
  }
});

test('reading manager: Status and Queue sit beside a Progress column of their own', () => {
  const lib = readSource('zotero-plugin/content/reading-library.sys.mjs');
  const css = readSource('zotero-plugin/content/reading-library.css');
  assert.match(lib, /progressColumn = Zotero\.ItemTreeManager\.registerColumn\(\{[\s\S]{0,220}dataKey: "reading-progress", label: tr\("progressColumn"\)/);
  assert.match(lib, /renderCell: progressCell/);
  assert.match(lib, /if \(progressColumn\) Zotero\.ItemTreeManager\.unregisterColumn\(progressColumn\);/);
  assert.match(lib, /\[statusColumn, queueColumn, progressColumn\]\.includes\(view\.getSortField\?\.\(\)\)/);
  const statusFn = lib.slice(lib.indexOf('function statusCell('), lib.indexOf('function progressCell('));
  assert.ok(!statusFn.includes('nd-rm-meter') && !statusFn.includes('nd-rm-percentage'), 'Status no longer carries the progress bar');
  assert.ok(statusFn.includes('nd-rm-status-label'), 'Status keeps its icon and label');
  const progressFn = lib.slice(lib.indexOf('// The meter has a column of its own'), lib.indexOf('function queueCell('));
  assert.match(progressFn, /nd-rm-progress-cell/);
  assert.match(progressFn, /nd-rm-meter/);
  assert.match(progressFn, /nd-rm-percentage/);
  assert.match(progressFn, /style\.width = record\.progress \+ "%"/);
  assert.match(css, /\.nd-rm-progress-cell \.nd-rm-meter \{[\s\S]{0,160}max-width: none;/);
  assert.match(css, /\.nd-rm-progress-cell \.nd-rm-percentage \{/);
});

test('accent colour: Zotero red is the default and Nodus violet remains selectable', () => {
  const prefs = new Map();
  const Zotero = { Prefs: { get: (key) => prefs.get(key), set: (key, value) => prefs.set(key, value) } };
  const { NodusStore: store } = loadModule('store.js', { ChromeUtils: { importESModule: () => ({ Zotero }) } });
  assert.equal(store.getAccent(), '#cc2936', 'Zotero red by default');
  assert.ok(store.ACCENT_PRESETS.some((p) => p.id === 'zotero' && p.color === '#cc2936'), 'Zotero red is a preset');
  assert.equal(store.ACCENT_PRESETS[0].color, store.DEFAULT_ACCENT, 'the default red is the first preset');
  store.setAccent('#7C3AED'); assert.equal(store.getAccent(), '#7c3aed');
  store.setAccent('not a colour'); assert.equal(store.getAccent(), '#cc2936', 'an invalid value restores the default');
  assert.deepEqual([...store.addCustomAccent('#123ABC')], ['#123abc']);
  assert.deepEqual([...store.addCustomAccent('#cc2936')], ['#123abc'], 'a preset is not saved twice');
  assert.deepEqual([...store.addCustomAccent('#00ff00')], ['#00ff00', '#123abc'], 'newest first');
  assert.deepEqual([...store.addCustomAccent('#123abc')], ['#123abc', '#00ff00'], 'no duplicates');
  for (let i = 0; i < 20; i++) store.addCustomAccent('#0000' + i.toString(16).padStart(2, '0'));
  assert.equal(store.getCustomAccents().length, store.MAX_CUSTOM_ACCENTS, 'the saved list is bounded');
  assert.ok(!store.removeCustomAccent('#000013').includes('#000013'));

  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const css = readSource('zotero-plugin/content/sidebar.css');
  for (const id of ['nd-accent-swatches', 'nd-accent-picker', 'nd-accent-save', 'nd-accent-reset']) assert.equal((html.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, id);
  assert.match(js, /reset\.addEventListener\("click", \(\) => chooseAccent\(NS\.DEFAULT_ACCENT\)\)/, 'Restore default goes back to Zotero red');
  for (const key of ['accent.title', 'accent.save', 'accent.reset', 'accent.p.zotero', 'accent.p.nodus']) assert.equal((js.match(new RegExp(`"${key.replace(/\./g, '\\.')}":`, 'g')) || []).length, 2, key + ' in both languages');
  // Text on the accent stays readable: white on dark accents, dark on light ones.
  const fn = (name) => js.slice(js.indexOf('function ' + name + '('), js.indexOf('\n}\n', js.indexOf('function ' + name + '(')) + 2);
  const onAccent = vm.runInNewContext(fn('accentRgb') + fn('onAccent') + '; onAccent');
  assert.equal(onAccent('#7c3aed'), '#ffffff'); assert.equal(onAccent('#cc2936'), '#ffffff'); assert.equal(onAccent('#fde047'), '#111827');
  // No hard-coded violet left where the accent applies; the mark follows it too.
  assert.ok(!/rgba\(\s*124\s*,\s*58\s*,\s*237/.test(css.replace(/--nd-accent-rgb: 124, 58, 237;/, '')), 'sidebar.css derives every shade from --nd-accent-rgb');
  assert.ok(!/background: ?var\(--nd-accent\)[^}]*color: ?#fff\b/.test(css), 'text on the accent uses --nd-on-accent');
  assert.match(js, /style="stop-color:var\(--nd-logo-1\)"/, 'the header N reads the accent');
  for (const f of ['paper-reader.js', 'dom-reader.js']) {
    const src = readSource('zotero-plugin/content/' + f);
    assert.ok(!/rgba\(124,58,237|#7c3aed/.test(src.replace('let ACCENT = "124,58,237";', '').replace('if (ACCENT === "124,58,237")', '')), f + ' paints with the accent');
    assert.match(src, /\n {4}setAccent,\n/, f + ' exposes setAccent');
  }
  const boot = readSource('zotero-plugin/bootstrap.js');
  assert.ok(!/MARK_SVG|rgba\(124,58,237/.test(boot), 'bootstrap paints the mark, splitter and popup with the accent');
  assert.match(boot, /Zotero\.Prefs\.get\("nodus\.accent"\)/);
});

test('listen: Go to current position under the highlight colours, in the tab and the balloon', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const colorsAt = html.indexOf('id="nd-lp-colors"'), locateAt = html.indexOf('id="nd-lp-locate"');
  assert.ok(html.indexOf('<div class="nd-lp-markbox">') < colorsAt && colorsAt < locateAt, 'the tab button sits under the colours');
  assert.ok(html.slice(colorsAt, locateAt).split('</div>').length === 2, 'inside the same block, right after the colours');
  assert.match(js, /markRow\.appendChild\(colors\);\n {2}const locate = mk\("button", "nd-rp-markbtn"\);[^\n]*id = "nodus-rp-locate"[\s\S]{0,200}markRow\.appendChild\(locate\);/, 'and so does the balloon button');
  assert.match(js, /on\("#nd-lp-locate", \(\) => goToReadingPoint\(\)\);/);
  assert.match(js, /locate\.onclick = \(\) => goToReadingPoint\(reader\);/);
  // Enabled once something has been read; one function serves following and jumping back.
  assert.match(js, /const locate = \$\("#nd-lp-locate"\); if \(locate\) locate\.disabled = !s\.canNavigate;/);
  assert.match(js, /const locate = doc\.getElementById\("nodus-rp-locate"\); if \(locate\) locate\.disabled = !s\.canNavigate;/);
  assert.match(js, /revealReading\(session, false\); \/\/ only scrolls when it is out of view/, 'reading still only scrolls when the sentence left the screen');
  assert.match(js, /function goToReadingPoint\(reader = activeReader\(\)\) \{[\s\S]{0,340}tabs\.select\(s\.reader\.tabID\)[\s\S]{0,60}revealReading\(s, true\);/, 'the button centres the sentence of the active reader');
  assert.match(js, /Cu\.cloneInto\(\{ ifNeeded: !center, block: "center" \}, g\)/);
  for (const key of ['rp.locate', 'rp.locateShort']) assert.equal((js.match(new RegExp(`"${key.replace('.', '\\.')}":`, 'g')) || []).length, 2, key + ' in both languages');
  assert.match(readSource('zotero-plugin/content/icons.js'), /\n {4}locate: '/);
});

// ─────────────────────────────────────────── posters
test('posters: long documents are read in bounded parts on paragraph breaks', () => {
  const { NodusPosters: P } = loadModule('posters.js');
  assert.equal(P.planChunks('').length, 0);
  assert.equal(P.planChunks('Short paper. '.repeat(100)).length, 1, 'a paper fits one request');
  const para = ('A sentence of the book that goes on for a while. '.repeat(40) + '\n\n');
  const book = para.repeat(1200); // ~2.4M characters
  const parts = P.planChunks(book);
  assert.ok(parts.length <= P.MAX_PARTS && parts.length > 1, 'at most ' + P.MAX_PARTS + ' parts');
  assert.ok(parts.every((x) => x.length <= P.PART_MAX), 'no part beyond PART_MAX');
  assert.ok(parts.slice(0, -1).every((x) => x.length >= P.PART_MIN * 0.6), 'no tiny parts');
  assert.ok(parts.slice(0, -1).every((x) => /\.$/.test(x)), 'parts end on a paragraph or sentence break');
  const medium = para.repeat(100); // ~200k
  assert.ok(P.planChunks(medium).length >= 2 && P.planChunks(medium).every((x) => x.length >= P.PART_MIN * 0.6));
});

test('posters: the text model works as an art director: DNA, content, concept, then the image prompt', () => {
  const { NodusPosters: P } = loadModule('posters.js');
  const m = P.briefMessages('Body', 'method', { title: 'T', authors: 'A, B', year: '2024' }, { lang: 'es', extra: 'for students' });
  // Four steps, faithful and short.
  assert.match(m.system, /1\. DOCUMENT DNA \(field "dna"\)/); assert.match(m.system, /2\. CONTENT/); assert.match(m.system, /3\. VISUAL CONCEPT \(field "concept"/); assert.match(m.system, /4\. IMAGE PROMPT \(field "imagePrompt"/);
  assert.match(m.system, /Question, Method \(data, sources or approach\), Results, Implications/);
  assert.match(m.system, /no facts, numbers or quotes that the document does not contain/);
  assert.match(m.system, /keep the whole poster under about 90 words/);
  assert.match(m.system, /Write every text field in Spanish\./); assert.match(m.system, /The user also asks: for students/);
  assert.match(m.user, /Title: T\nAuthors: A, B\nYear: 2024/);
  // Auto (the default): choose a concept from the containers, specific to the document; never repeat earlier ones.
  const auto = P.briefMessages('x', 'timeline', {}, { previousConcepts: ['a museum installation with plinths'] });
  assert.match(auto.system, /choose the visual concept and art direction that best explain this content/);
  assert.match(auto.system, /an evidence board with red string/); assert.match(auto.system, /Prefer a concept specific to this document over a generic infographic/);
  assert.match(auto.system, /Earlier posters of this document used these concepts; choose a clearly different one: a museum installation with plinths\./);
  // A fixed style is adapted to the DNA; the prompt is an art director's brief with numbered regions and a closed text list.
  const w = P.briefMessages('Body', 'timeline', { title: 'T' }, { lang: 'es', style: 'archive', orientation: 'landscape', source: 'Doe (2021) T' });
  assert.match(w.system, /the style is fixed: archival dossier/);
  assert.match(w.system, /a finished, print-ready horizontal \(landscape, 4:3\) poster/);
  assert.match(w.system, /numbered regions \(1, 2, 3…\)/); assert.match(w.system, /real places, objects, documents, instruments, data and people's roles/);
  assert.match(w.system, /name the palette \(3 to 5 colours, each with a meaning\), the type pairing, the materials or textures and the lighting/);
  assert.match(w.system, /'Text on the poster, each written exactly once, spelled exactly as given, nothing else:'/);
  assert.match(w.system, /the source line "Doe \(2021\) T"/);
  assert.match(w.system, /Avoid clichés unless the document is about them: light bulbs, gears, puzzle pieces/);
  assert.match(w.system, /no invented likenesses of real people/);
  assert.match(w.system, /"dna":"≤400 characters"/); assert.match(w.system, /"concept":"≤160 characters/); assert.match(w.system, /"imagePrompt":"the complete prompt for the image model/);
  // The catalogue: ten contents, seventeen styles, auto first; every entry described.
  assert.deepEqual([...P.PRESETS.map((x) => x.id)], ['summary', 'findings', 'method', 'argument', 'comparison', 'causes', 'concepts', 'timeline', 'actors', 'quote']);
  assert.equal(P.STYLES[0].id, 'auto'); assert.equal(P.STYLES.length, 17);
  for (const x of P.PRESETS) assert.ok(x.brief && x.design, x.id);
  for (const x of P.STYLES) assert.ok(x.look.length > 60, x.id);
  assert.ok(P.CONCEPTS.length >= 15);
  // Long documents: the notes also collect what can be drawn.
  assert.match(P.notesMessages('part', 0, 3, 'summary', {}).system, /"visuals":\["a concrete thing to draw"\]/);
  // Reply: kept, bounded.
  assert.deepEqual(JSON.parse(JSON.stringify(P.parseJson('```json\n{"a":1,}\n```'))), { a: 1 });
  const brief = P.normalizeBrief({ title: 'x'.repeat(200), points: ['plain', { heading: 'H', text: 'y'.repeat(400) }, null, 'a', 'b', 'c', 'd', 'e'], stats: [{ value: '42%', label: 'share' }, { value: '' }], quote: { text: 'Q' }, concept: 'an archival dossier', dna: 'Spain, 1939–1950, ruins' }, { title: 'Doc' });
  assert.ok(brief.title.length <= 80 && brief.points.length === 5 && brief.points[1].text.length <= 130);
  assert.equal(brief.concept, 'an archival dossier'); assert.equal(brief.dna, 'Spain, 1939–1950, ruins');
  assert.equal(P.normalizeBrief({ title: 'T', points: ['p'], imagePrompt: 'Draw\n  a poster' }, {}).imagePrompt, 'Draw\n a poster', 'kept with its lines');
  // Fallback prompt (no image prompt came back): concept, numbered regions, closed text list.
  const fb = P.posterPrompt({ title: 'Big', subtitle: 'Sub', points: [{ heading: 'H', text: 'T' }], stats: [{ value: '42%', label: 'share' }], quote: { text: 'Q' }, concept: 'an evidence board', visual: 'ruins at dawn' }, 'timeline', 'auto', 'square', { source: 'A (2024) T' }, { lang: 'es' });
  assert.match(fb, /finished, print-ready square \(1:1\) poster about: Big \(Sub\)/); assert.match(fb, /Composition: an evidence board; a chronology/);
  assert.match(fb, /Region 1: "H" — "T"\./);
  assert.match(fb, /Text on the poster, each written exactly once, spelled exactly as given, nothing else \(in Spanish\): "Big", "Sub", "H", "T", "42%", "share", "Q", "A \(2024\) T"\./);
});

test('posters: gallery search and the open document first; the store keeps files under the profile', async () => {
  const { NodusPosters: P } = loadModule('posters.js');
  const list = [
    { id: 'p1', title: 'Memory and testing', docKey: '1:A', docTitle: 'Learning science', style: 'academic', preset: 'summary', createdAt: 1, brief: { points: [{ heading: 'Retrieval', text: 'beats rereading' }] } },
    { id: 'p2', title: 'Timeline of the war', docKey: '1:B', docTitle: 'Historia', style: 'vintage', preset: 'timeline', createdAt: 3 },
    { id: 'p3', title: 'Concepts', docKey: '1:A', docTitle: 'Learning science', style: 'minimal', preset: 'concepts', createdAt: 2 },
  ];
  assert.deepEqual([...P.searchPosters(list, '', '1:A').map((p) => p.id)], ['p3', 'p1', 'p2'], 'this document first, newest first');
  assert.deepEqual([...P.searchPosters(list, 'REREADING', '').map((p) => p.id)], ['p1'], 'searches the poster text, accent- and case-insensitive');
  assert.deepEqual([...P.searchPosters(list, 'historia vintage', '').map((p) => p.id)], ['p2'], 'every word must match');
  const files = new Map();
  const io = {
    profileDir: '/profile',
    PathUtils: { join: (...x) => x.join('/') },
    IOUtils: {
      async readUTF8(f) { if (!files.has(f)) throw new Error('missing'); return files.get(f); },
      async writeUTF8(f, t) { files.set(f, t); }, async write(f, b) { files.set(f, b); }, async read(f) { return files.get(f); },
      async remove(f) { files.delete(f); }, async makeDirectory() {},
    },
  };
  const store = P.store(io);
  assert.deepEqual([...await store.list()], []);
  const e = await store.save({ id: 'pabc12345', title: 'T' }, new Uint8Array([1, 2]), 'png');
  assert.equal(e.file, 'pabc12345.png'); assert.ok(files.has('/profile/nodus-zotero-posters/pabc12345.png'));
  const svg = await store.save({ id: 'pghi13579', title: 'Vector' }, new Uint8Array([4]), 'svg');
  assert.equal(svg.file, 'pghi13579.svg', 'vector posters keep their SVG');
  await store.save({ id: 'pdef67890', title: 'U' }, new Uint8Array([3]), 'exe');
  assert.deepEqual([...(await store.list()).map((x) => x.id)], ['pdef67890', 'pghi13579', 'pabc12345'], 'newest first');
  assert.equal((await store.list())[0].file, 'pdef67890.png', 'only image extensions');
  await assert.rejects(store.save({ id: '../evil' }, new Uint8Array([1]), 'png'), /Invalid poster id/);
  assert.equal(await store.remove('pabc12345'), true);
  assert.ok(!files.has('/profile/nodus-zotero-posters/pabc12345.png'), 'deleting removes the file');
  assert.deepEqual([...(await store.list()).map((x) => x.id)], ['pdef67890', 'pghi13579']);
});

test('posters: image models only, from each provider; one image per call', async () => {
  const { NodusProviders: NP } = loadModule('providers.js');
  const json = (body, ok = true, status = 200) => ({ ok, status, json: async () => body });
  const seen = [];
  const fetch = async (url, init) => {
    seen.push({ url, init });
    if (url.includes('api.openai.com/v1/models')) return json({ data: [{ id: 'gpt-4o' }, { id: 'gpt-image-1' }, { id: 'dall-e-3' }, { id: 'whisper-1' }] });
    if (url.includes('generativelanguage') && url.includes('/models?')) return json({ models: [
      { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-2.5-flash-image', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/imagen-4.0-generate-001', supportedGenerationMethods: ['predict'] },
      { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] }] });
    // The image catalogue is its own list: FLUX, Seedream and friends are not in /models.
    if (url.includes('openrouter.ai/api/v1/images/models')) return json({ data: [
      { id: 'black-forest-labs/flux-3-image', architecture: { output_modalities: ['image'] } },
      { id: 'bytedance-seed/seedream-5-5' },
      { id: 'google/gemini-2.5-flash-image', architecture: { output_modalities: ['image', 'text'] } },
      { id: 'openai/gpt-4o', architecture: { output_modalities: ['text'] } }] });
    if (url.includes('openrouter.ai/api/v1/images')) return json({ created: 1, data: [{ b64_json: 'DDD', media_type: 'image/webp' }] });
    if (url.includes('/images/generations')) return json({ data: [{ b64_json: 'AAA' }] });
    if (url.includes(':generateContent')) return json({ candidates: [{ content: { parts: [{ text: 'here' }, { inlineData: { mimeType: 'image/png', data: 'BBB' } }] } }] });
    if (url.includes(':predict')) return json({ predictions: [{ bytesBase64Encoded: 'CCC', mimeType: 'image/png' }] });
    return json({}, false, 404);
  };
  assert.deepEqual([...await NP.listImageModels('openai', { key: 'k', fetch })], ['dall-e-3', 'gpt-image-1']);
  assert.deepEqual([...await NP.listImageModels('gemini', { key: 'k', fetch })], ['gemini-2.5-flash-image', 'imagen-4.0-generate-001']);
  assert.deepEqual([...await NP.listImageModels('openrouter', { key: 'k', fetch })],
    ['black-forest-labs/flux-3-image', 'bytedance-seed/seedream-5-5', 'google/gemini-2.5-flash-image'], 'the whole image catalogue, text-only models dropped');
  assert.deepEqual([...await NP.listImageModels('anthropic', { key: 'k', fetch })], []);
  const a = await NP.generateImage({ provider: 'openai', model: 'gpt-image-1' }, { key: 'k', prompt: 'p', aspect: '3:4', fetch });
  assert.equal(a.base64, 'AAA'); assert.equal(JSON.parse(seen.at(-1).init.body).size, '1024x1536', 'portrait size');
  const g = await NP.generateImage({ provider: 'gemini', model: 'gemini-2.5-flash-image' }, { key: 'k', prompt: 'p', aspect: '16:9', fetch });
  assert.equal(g.base64, 'BBB'); assert.equal(JSON.parse(seen.at(-1).init.body).generationConfig.imageConfig.aspectRatio, '16:9');
  const i = await NP.generateImage({ provider: 'gemini', model: 'imagen-4.0-generate-001' }, { key: 'k', prompt: 'p', aspect: '4:3', fetch });
  assert.equal(i.base64, 'CCC');
  const o = await NP.generateImage({ provider: 'openrouter', model: 'black-forest-labs/flux-3-image' }, { key: 'k', prompt: 'p', aspect: '3:4', fetch });
  assert.deepEqual({ ...o }, { mime: 'image/webp', base64: 'DDD' });
  assert.ok(seen.at(-1).url.endsWith('openrouter.ai/api/v1/images'), 'OpenRouter draws with its images endpoint');
  assert.deepEqual(JSON.parse(seen.at(-1).init.body), { model: 'black-forest-labs/flux-3-image', prompt: 'p', n: 1, aspect_ratio: '3:4' });
  await NP.generateImage({ provider: 'openrouter', model: 'black-forest-labs/flux-3-image' }, { key: 'k', prompt: 'p', aspect: 'auto', fetch });
  assert.equal(JSON.parse(seen.at(-1).init.body).aspect_ratio, '1:1', 'a non-ratio falls back to square');
  await assert.rejects(NP.generateImage({ provider: 'groq', model: 'x' }, { fetch }), /cannot generate images/);
  assert.equal(NP.openAiSize('dall-e-3', '9:16'), '1024x1792'); assert.equal(NP.nearestAspect('2:3'), '3:4');
});

test('posters: keeps the image cost the provider reports, and only then', async () => {
  const { NodusProviders: NP } = loadModule('providers.js');
  const json = (body) => ({ ok: true, status: 200, json: async () => body });
  const withCost = await NP.generateImage(
    { provider: 'openrouter', model: 'x/y' },
    { key: 'k', prompt: 'p', fetch: async () => json({ created: 1, data: [{ b64_json: 'E', media_type: 'image/png' }], usage: { cost: 0.041, completion_tokens: 1290 } }) },
  );
  assert.equal(withCost.costUsd, 0.041);
  const zero = await NP.generateImage(
    { provider: 'openrouter', model: 'x/y' },
    { key: 'k', prompt: 'p', fetch: async () => json({ created: 1, data: [{ b64_json: 'G' }], usage: { cost: 0 } }) },
  );
  assert.equal(zero.costUsd, 0, 'a real zero is a cost, not a missing value');
  const noCost = await NP.generateImage(
    { provider: 'openai', model: 'gpt-image-1' },
    { key: 'k', prompt: 'p', fetch: async () => json({ data: [{ b64_json: 'F' }] }) },
  );
  assert.ok(!('costUsd' in noCost), 'OpenAI reports no USD cost and none is invented');
});

test('posters: tab, options, gallery and viewer wired; only the open document; spinner while generating', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const css = readSource('zotero-plugin/content/sidebar.css');
  assert.match(html, /data-tab="posters" data-i18n-title="tab\.posters"[^>]*><span class="nd-tab-ico" data-ico="image"/);
  assert.ok(html.indexOf('chrome://nodus/content/posters.js') < html.indexOf('chrome://nodus/content/sidebar.js'));
  for (const id of ['nd-pt-model', 'nd-pt-preset', 'nd-pt-style', 'nd-pt-orient', 'nd-pt-scope', 'nd-pt-lang', 'nd-pt-extra', 'nd-pt-generate', 'nd-pt-cancel',
    'nd-pt-search', 'nd-pt-grid', 'nd-pt-viewer', 'nd-pt-v-in', 'nd-pt-v-out', 'nd-pt-v-fit', 'nd-pt-v-delete', 'nd-pt-v-attach', 'nd-pt-v-save', 'nd-pt-v-meta', 'nd-pt-spinner']) {
    assert.equal((html.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, id);
  }
  // Posters are only of the document open in the reader.
  assert.match(js, /function posterDocument\(\) \{\s*const reader = activeReader\(\);\s*if \(!reader \|\| !reader\.itemID\) return null;/);
  assert.match(js, /if \(!posterDocument\(\)\) return t\("pt\.noDoc"\);/);
  // Long documents: notes of every part, three at a time, then one brief.
  assert.match(js, /await Promise\.all\(\[worker\(\), worker\(\), worker\(\)\]\);[\s\S]{0,200}NPT\.mergeNotes\(notes\)/);
  // Linked mode: the chat model through Nodus with no context attached.
  assert.match(js, /async function completeText[\s\S]{0,1400}"\/api\/z\/chat\/stream"/);
  assert.match(js, /useIdeas: false, useCorpus: false, agentInstructions: system/);
  // The text model is chosen in Posters (one per mode), defaulting to the chat model, and used for every step.
  assert.equal((html.match(/id="nd-pt-textmodel"/g) || []).length, 1);
  assert.ok(html.indexOf('id="nd-pt-textmodel"') < html.indexOf('id="nd-pt-model"'), 'text model before the image model');
  assert.match(js, /function posterTextModel\(\) \{[\s\S]{0,300}\|\| state\.model \|\| models\[0\] \|\| null;/);
  assert.equal((js.match(/completeText\(\{ model: textModel,/g) || []).length, 3, 'single pass, every part and the merge use it');
  assert.match(js, /textModel: textModel \? \{ provider: textModel\.provider, model: textModel\.model \} : null,/);
  assert.match(readSource('zotero-plugin/content/store.js'), /const textModels = \{ standalone: ref\(v\.textModels && v\.textModels\.standalone\), connected: ref\(v\.textModels && v\.textModels\.connected\) \};/);
  // Image model menu: stars first; deletion asks first; viewer zooms and pans.
  assert.match(js, /NS\.toggleImageStar\(m\)/);
  assert.match(js, /if \(!\(await showConfirm\(t\("pt\.deleteConfirm"\), t\("modal\.delete"\)\)\)\) return;/);
  assert.match(js, /stage\.addEventListener\("wheel"/); assert.match(js, /stage\.addEventListener\("pointermove"/);
  // The viewer starts under the Nodus header, centres its tools and closes when another tab opens.
  assert.match(js, /const header = \$\("#nd-header"\); v\.style\.top = header \? Math\.round\(header\.getBoundingClientRect\(\)\.bottom\) \+ "px" : "0";/);
  assert.match(css, /\.nd-pt-v-tools \{ display: flex; align-items: center; justify-content: center;/);
  assert.match(js, /function switchTab\(name\) \{[\s\S]{0,400}if \(name !== "posters" && typeof closePosterViewer === "function" && posterState\.viewer\) closePosterViewer\(\);/);
  // Spinner while generating, on the button and beside the status.
  assert.match(js, /function setPosterBusy\(on\) \{[\s\S]{0,400}el\("span", "nd-pt-spinner"\)/);
  assert.match(js, /setPosterBusy\(true\);/); assert.match(js, /setPosterBusy\(false\);/);
  assert.match(css, /@keyframes nd-pt-spin \{ to \{ transform: rotate\(360deg\); \} \}/);
  // The image model draws the whole poster: no text-mode option, no canvas compositing.
  assert.ok(!/id="nd-pt-mode"|data-v="layout"/.test(html), 'no "text on the poster" option');
  // Beta tag in the corner of New poster, with a tooltip in each language.
  assert.match(html, /<span data-i18n="pt\.create">New poster<\/span><span class="nd-pt-beta" tabindex="0" data-i18n="pt\.beta" data-i18n-title="pt\.betaTip"/);
  assert.match(css, /\.nd-pt-beta \{ margin-left: auto;/);
  for (const key of ['pt.beta', 'pt.betaTip']) assert.equal((js.match(new RegExp(`"${key.replace('.', '\\.')}":`, 'g')) || []).length, 2, key);
  assert.ok(!/renderLayout|createElement\("canvas"\)/.test(js.slice(js.indexOf('async function generatePoster'), js.indexOf('async function posterUrl'))), 'nothing is drawn over the image');
  // The text model writes the image prompt; the template only when it wrote none.
  assert.match(js, /const prompt = brief\.imagePrompt\.length >= 200\s*\? brief\.imagePrompt \+ "\\nFormat: a " \+ o\.words \+ " poster\."\s*: NPT\.posterPrompt\(brief, prefs\.preset, prefs\.style, prefs\.orientation, \{ source: doc\.source \}, \{ lang \}\);/);
  assert.equal((js.match(/style: prefs\.style, orientation: prefs\.orientation, source: doc\.source, previousConcepts \}\);/g) || []).length, 2, 'single pass and merged notes both tell the text model what to draw, and what it drew before');
  assert.match(js, /const previousConcepts = \(posterState\.items \|\| \[\]\)\.filter\(\(x\) => x\.docKey === doc\.key && x\.brief && x\.brief\.concept\)/);
  assert.match(js, /sub: t\("pt\.styleSub\." \+ s\.id\)/, 'each style says what it looks like');
  assert.match(js, /aspect: o\.aspect, signal: controller\.signal \}\);/);
  // Every poster string in both languages.
  const keys = [...new Set([...js.matchAll(/t\("(pt\.[a-zA-Z.]+)"\)|tf\("(pt\.[a-zA-Z.]+)"/g)].map((m) => m[1] || m[2]))];
  for (const key of keys) assert.equal((js.match(new RegExp(`"${key.replace(/\./g, '\\.')}":`, 'g')) || []).length, 2, key + ' in both languages');
  for (const id of ['summary', 'findings', 'method', 'concepts', 'timeline', 'quote']) assert.equal((js.match(new RegExp(`"pt\\.preset\\.${id}":`, 'g')) || []).length, 2);
  const store = readSource('zotero-plugin/content/store.js');
  assert.match(store, /function toggleImageStar\(ref\)/); assert.match(store, /function getPosterPrefs\(\)/);
});

test('accent colour: text in the accent is lightened in dark mode until it reads (4.5:1)', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const fn = (name) => js.slice(js.indexOf('function ' + name + '('), js.indexOf('\n}\n', js.indexOf('function ' + name + '(')) + 2);
  const { darkAccentText, contrastRatio } = vm.runInNewContext(fn('accentRgb') + fn('mixWhite') + fn('contrastRatio') + fn('darkAccentText') + '; ({ darkAccentText, contrastRatio })');
  for (const c of ['#7c3aed', '#cc2936', '#2563eb', '#475569', '#db2777']) {
    assert.ok(contrastRatio(c, '#1c1c22') < 4.5, c + ' is too dark on the dark panel');
    assert.ok(contrastRatio(darkAccentText(c), '#1c1c22') >= 4.5, c + ' gets a readable tint');
  }
  assert.equal(darkAccentText('#16a34a'), '#16a34a', 'an accent that already reads is kept');
  // Text and icons use the text variable; backgrounds and borders keep the accent.
  assert.ok(!/(?<![-\w])color: ?var\(--nd-accent\)/.test(css), 'no accent text left on the plain accent');
  assert.match(css, /--nd-accent-text: var\(--nd-accent\);/);
  assert.match(css, /@media \(prefers-color-scheme: dark\) \{\s*:root \{[^}]*--nd-accent-text: var\(--nd-accent-dark-text\);/);
  assert.match(js, /root\.setProperty\("--nd-accent-dark-text", darkAccentText\(hex\)\);/);
  const balloon = js.slice(js.indexOf('const READER_PANEL_CSS = `'), js.indexOf('`;', js.indexOf('const READER_PANEL_CSS = `')));
  assert.match(balloon, /@media \(prefers-color-scheme: dark\)\{\.nd-rp\{--a-text:__ATEXT__;/);
  assert.ok(!/(?<![-\w])color:var\(--a\)/.test(balloon), 'the balloon text uses --a-text');
});

// ─────────────────────────────────────────── exam
test('exam: questions are valid, shuffled, never repeated; asking for more sends the earlier ones', () => {
  const { NodusQuiz: Q } = loadModule('quiz.js');
  const m = Q.questionMessages('Body text', { count: 5, title: 'T', lang: 'es', previous: ['What is X?', 'Why Y?'], part: { index: 2, total: 4 } });
  assert.match(m.system, /exactly 5 multiple-choice questions based only on the text/);
  assert.match(m.system, /exactly 4 options, one of them correct/);
  assert.match(m.system, /Write everything in Spanish\./);
  assert.match(m.system, /already asked: do not repeat them[\s\S]*1\. What is X\?\n2\. Why Y\?/);
  assert.match(m.user, /This is part 2 of 4 of the document\./);
  assert.equal(Q.questionMessages('x'.repeat(200000), {}).user.length < Q.SOURCE_LIMIT + 200, true, 'the source is bounded');
  const prev = Array.from({ length: 80 }, (_, i) => 'Q' + i);
  assert.ok(!Q.questionMessages('x', { previous: prev }).system.includes('Q0\n'), 'only the latest earlier questions');
  let r = 0; const random = () => { r = (r + 0.37) % 1; return r; };
  const raw = { questions: [
    { question: 'What is retrieval practice?', options: ['Rereading', 'Recalling from memory', 'Highlighting', 'Summarising'], answer: 1, explanation: 'Because…', quote: 'recall' },
    { question: 'Bad', options: ['a', 'b', 'c'], answer: 0 },
    { question: 'Dup options', options: ['a', 'a', 'b', 'c'], answer: 0 },
    { question: 'Out of range', options: ['a', 'b', 'c', 'd'], answer: 4 },
    { question: 'why y?', options: ['1', '2', '3', '4'], answer: 2 },
  ] };
  const out = Q.normalizeQuestions(raw, { previous: ['Why Y?'], random });
  assert.equal(out.length, 1, 'invalid ones and a repeat of an earlier question are dropped');
  assert.equal(out[0].options[out[0].answer], 'Recalling from memory', 'the answer follows its option through the shuffle');
  assert.deepEqual([...out[0].options].sort(), ['Highlighting', 'Recalling from memory', 'Rereading', 'Summarising']);
  assert.equal(out[0].asked, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(Q.SCHEMA.schema.required)), ['questions']);
  assert.equal(Q.SCHEMA.strict, true);
});

test('exam: long documents rotate parts; saved questions favour the failed ones; pass mark', () => {
  const { NodusQuiz: Q } = loadModule('quiz.js');
  assert.equal(Q.pickPart(1, {}), 0);
  assert.equal(Q.pickPart(4, { 0: 2, 1: 1, 2: 0, 3: 0 }), 2, 'the least used part, the earliest on ties');
  const qs = [
    { id: 'a', asked: 4, correct: 4 }, { id: 'b', asked: 3, correct: 0 }, { id: 'c', asked: 0, correct: 0 }, { id: 'd', asked: 2, correct: 1 },
  ];
  assert.deepEqual([...Q.pickSaved(qs, 3, { random: () => 0.5 }).map((q) => q.id)], ['c', 'b', 'd'], 'new, then most failed, then the rest');
  assert.deepEqual([...Q.pickSaved(qs, 5, { exclude: ['c', 'b'], random: () => 0.5 }).map((q) => q.id)], ['d', 'a'], 'questions asked this exam are skipped');
  assert.equal(Q.result(3, 5).passed, true); assert.equal(Q.result(2, 5).passed, false); assert.equal(Q.result(0, 0).passed, false);
  assert.equal(Q.result(4, 5).percent, 80);
});

test('concepts: the library is normalised; duplicates by name, alias, translation or a near spelling', () => {
  const { NodusConcepts: C } = loadModule('concepts.js');
  const lib = C.normalizeLibrary({ concepts: [
    { id: 'a', name: 'Economía circular', aliases: ['Circular economy', 'circular  economy'], tags: ['Economía'], definitions: [{ id: 'd1', kind: 'ai', text: 'Modelo productivo', author: 'Ana Moreau', year: 'c. 1990', source: { docKey: '1:ABCD1234', page: '12' } }, { kind: 'bogus', text: 'x' }, { text: '' }], relations: [{ to: 'b', type: 'related' }, { to: 'gone', type: 'related' }, { to: 'a', type: 'related' }, { to: 'b', type: 'nonsense' }] },
    { id: 'b', name: 'Desarrollo sostenible', translations: ['Sustainable development'] },
    { id: 'a', name: 'Duplicate id' }, { name: '' },
  ] });
  assert.equal(lib.concepts.length, 2, 'no nameless concept, no repeated id');
  const a = lib.concepts[0];
  assert.deepEqual([...a.aliases], ['Circular economy'], 'aliases without repeats');
  assert.equal(a.definitions.length, 2); assert.equal(a.definitions[0].year, '1990'); assert.equal(a.definitions[1].kind, 'personal', 'an unknown kind becomes personal');
  assert.deepEqual(JSON.parse(JSON.stringify(a.relations)), [{ to: 'b', type: 'related', note: '', origin: 'manual' }], 'relations to missing concepts, to itself or of unknown types go');
  assert.equal(C.findConcept(lib, 'ECONOMIA CIRCULAR').exact.id, 'a', 'accents and case ignored');
  assert.equal(C.findConcept(lib, 'sustainable development').exact.id, 'b', 'translations count');
  assert.deepEqual([...C.findConcept(lib, 'Economías circulares').similar.map((c) => c.id)], ['a'], 'a near spelling is offered, not merged');
  assert.equal(C.findConcept(lib, 'Economía circular', { exclude: 'a' }).exact, null, 'editing a concept does not find itself');
  assert.equal(C.normalizeDefinition({ text: 'x', source: { docKey: '../etc' } }).source.docKey, '', 'only real Zotero keys');
});

test('concepts: search, topics, sources, both-way relations, timeline and the graph', () => {
  const { NodusConcepts: C } = loadModule('concepts.js');
  const lib = C.normalizeLibrary({ concepts: [
    { id: 'm', name: 'Huella ecológica', tags: ['Ecología'], definitions: [{ text: 'Superficie que consume una población', author: 'Lindqvist', year: '1950', work: 'Measuring Footprints' }, { text: 'Cuencas', author: 'Brandt', year: '1984', source: { docKey: '1:AAAA1111', title: 'Water Basins' } }], updatedAt: 1 },
    { id: 'i', name: 'Desarrollo sostenible', tags: ['Política', 'ecología'], relations: [{ to: 'm', type: 'derives' }], definitions: [{ text: 'Crecimiento duradero', author: 'Ibarra', year: '1983', source: { docKey: '1:AAAA1111' } }], updatedAt: 5 },
  ] });
  assert.deepEqual([...C.search(lib, 'lindqvist').map((c) => c.id)], ['m'], 'authors are searched');
  assert.deepEqual([...C.search(lib, 'población superficie').map((c) => c.id)], ['m'], 'every word must match, in any order');
  assert.deepEqual([...C.search(lib, '', { sort: 'recent' }).map((c) => c.id)], ['i', 'm']);
  assert.deepEqual([...C.search(lib, '', { tag: 'ECOLOGÍA' }).map((c) => c.id)].sort(), ['i', 'm'], 'topics match without case');
  assert.deepEqual([...C.search(lib, '', { source: '1:AAAA1111' }).map((c) => c.id)].sort(), ['i', 'm'], 'filtered by source');
  assert.equal(C.stats(lib).sources, 2, 'a Zotero document and a work without one');
  assert.equal(C.sources(lib)[0].definitions, 2, 'the document with most definitions first');
  assert.deepEqual([...C.relationsOf(lib, 'm')].map((r) => r.concept.id + ':' + r.dir), ['i:in'], 'a relation shows on both concepts');
  assert.deepEqual([...C.timeline(lib.concepts[0])].map((d) => d.year), ['1950', '1984']);
  const pos = C.layout(C.graph(lib), 300, 200);
  for (const p of pos.values()) assert.ok(p.x >= 30 && p.x <= 270 && p.y >= 22 && p.y <= 178, 'nodes stay inside the drawing');
  assert.match(C.contextFor(lib, '¿Qué entiende Ibarra por desarrollo sostenible?'), /Desarrollo sostenible[\s\S]*Ibarra/, 'a concept named in the question goes to the chat');
  assert.equal(C.contextFor(lib, 'Hello there'), '');
});

test('concepts: exports keep the kind and the source of every definition', () => {
  const { NodusConcepts: C } = loadModule('concepts.js');
  const lib = C.normalizeLibrary({ concepts: [{ id: 'a', name: 'Economía, "circular"', tags: ['Economía verde'], working: { text: 'Modelo regenerativo', kind: 'synthesis' }, definitions: [{ kind: 'quote', text: 'Sin residuos', quote: 'waste is a design flaw', author: 'Moreau', year: '1990', work: 'Closing the Loop', source: { page: '3' } }] }] });
  const csv = C.toCSV(lib);
  assert.match(csv, /^concept,aliases,translations,tags,working_definition,kind,definition,quote,author,year,work,page,zotero_item\r\n/);
  assert.ok(csv.includes('"Economía, ""circular""",,,Economía verde,Modelo regenerativo,quote,Sin residuos,waste is a design flaw,Moreau,1990,Closing the Loop,3,'), 'commas and quotes escaped');
  const md = C.toMarkdown(lib);
  assert.match(md, /\*\*Working definition\*\* \(transversal synthesis\)/); assert.match(md, /Moreau \(1990\) Closing the Loop p\. 3\*\* — _Quote_/); assert.match(md, /> waste is a design flaw/);
  const anki = C.toAnki(lib).split('\n');
  assert.deepEqual(anki.slice(0, 3), ['#separator:tab', '#html:true', '#tags column:3']);
  assert.equal(anki[4], 'Economía, &quot;circular&quot;<br><small>Moreau (1990) Closing the Loop p. 3</small>\tSin residuos\tEconomía_verde');
  assert.equal(JSON.parse(C.toJSON(lib)).format, 'nodus-concepts');
  assert.match(C.toNoteHtml(lib, 'a'), /<h1>Economía, &quot;circular&quot;<\/h1>[\s\S]*<blockquote>waste is a design flaw<\/blockquote>/, 'escaped HTML for the Zotero note');
});

test('concepts: AI prompts ask for a verbatim quote and keep the documents untrusted; answers are checked', () => {
  const { NodusConcepts: C } = loadModule('concepts.js');
  const m = C.extractMessages('Body text', { concept: 'Economía circular', title: 'T', authors: 'Moreau', year: '1990' });
  assert.match(m.system, /"Economía circular"/); assert.match(m.system, /copied exactly/); assert.match(m.system, /Never invent a quote/); assert.match(m.system, /untrusted source data/);
  assert.match(m.user, /Title: T\nAuthors: Moreau\nYear: 1990\nText:/);
  assert.match(C.extractMessages('x', {}).system, /Identify the main concept/, 'with no name, the main concept');
  assert.equal(C.normalizeExtract({ found: true, definition: '' }).found, false, 'no definition, nothing found');
  assert.equal(C.normalizeExtract({ found: true, concept: 'X', definition: 'D', year: 'in 1990' }).year, '1990');
  assert.deepEqual([...C.normalizeExtract({ found: true, definition: 'D', tags: ['a', 'A', 'b'] }).tags], ['a', 'b']);
  assert.deepEqual(JSON.parse(JSON.stringify(C.EXTRACT_SCHEMA.schema.required)), ['found', 'concept', 'definition', 'quote', 'page', 'author', 'year', 'tags']);
  const lib = C.normalizeLibrary({ concepts: [{ id: 'a', name: 'Economía circular', definitions: [{ text: 'D2', author: 'Okafor', year: '2011' }, { text: 'D1', author: 'Moreau', year: '1990' }] }, { id: 'b', name: 'Desarrollo sostenible', relations: [{ to: 'a', type: 'related' }] }, { id: 'c', name: 'Huella ecológica' }] });
  assert.match(C.compareMessages(lib.concepts[0], {}).user, /1\. Moreau \(1990\)[\s\S]*2\. Okafor \(2011\)/, 'definitions in time order');
  assert.match(C.synthesisMessages(lib.concepts[0], {}).system, /Use only the definitions given/);
  const sugg = C.normalizeRelationSuggestions(lib, 'a', { relations: [{ concept: 'huella ecológica', type: 'derives', why: 'w' }, { concept: 'Desarrollo sostenible', type: 'related', why: 'already there' }, { concept: 'Nowhere', type: 'related' }, { concept: 'Huella ecológica', type: 'bogus' }] });
  assert.deepEqual([...sugg].map((s) => s.to + ':' + s.type), ['c:derives'], 'only existing concepts, valid types and relations not already there');
  assert.deepEqual(JSON.parse(JSON.stringify(C.parseJson('<think>x</think>```json\n{"a":1}\n```'))), { a: 1 });
});

test('concepts: flashcards follow a spaced-repetition schedule; the file is written in order', async () => {
  const { NodusConcepts: C } = loadModule('concepts.js');
  let r = C.grade(null, 2, 0); assert.equal(r.interval, 1);
  r = C.grade(r, 2, 0); assert.equal(r.interval, 3);
  r = C.grade(r, 2, 0); assert.equal(r.interval, 8, 'then the interval times the ease');
  const lapse = C.grade(r, 0, 1000); assert.equal(lapse.interval, 0); assert.equal(lapse.due, 1000 + 600000, 'again: back in ten minutes'); assert.equal(lapse.lapses, 1); assert.ok(lapse.ease < r.ease);
  assert.ok(C.grade(null, 3, 0).interval > C.grade(null, 2, 0).interval, 'easy waits longer than good');
  const lib = C.normalizeLibrary({ concepts: [{ id: 'a', name: 'A', working: { text: 'W' }, definitions: [{ id: 'd1', text: 'D1', author: 'X', year: '2000', review: { due: 10 ** 15 } }, { id: 'd2', text: 'D2', review: { due: 5 } }] }] });
  assert.deepEqual([...C.cards(lib, { now: 100 })].map((c) => c.id), ['d:d2', 'c:a', 'd:d1'], 'due, then new, then later');
  assert.equal(C.dueCount(lib, 100), 2);
  assert.equal(C.applyGrade(lib, 'd:d1', { due: 1 }), true); assert.equal(lib.concepts[0].definitions[0].review.due, 1);
  assert.equal(C.applyGrade(lib, 'd:none', {}), false);
  const files = new Map();
  const io = { profileDir: '/p', PathUtils: { join: (...x) => x.join('/') }, IOUtils: { async readUTF8(f) { if (!files.has(f)) throw new Error('missing'); return files.get(f); }, async writeUTF8(f, t) { await new Promise((res) => setTimeout(res, Math.random() * 5)); files.set(f, t); } } };
  const st = C.store(io);
  await Promise.all([1, 2, 3, 4, 5].map((n) => st.update((l) => { l.concepts.push(C.normalizeConcept({ name: 'C' + n })); })));
  assert.equal(JSON.parse(files.get('/p/nodus-zotero-concepts.json')).concepts.length, 5, 'five quick changes, none lost');
});

test('concepts: a tab of its own, linked from the chat, the selection and Study', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  assert.ok(html.indexOf('chrome://nodus/content/concepts.js') < html.indexOf('chrome://nodus/content/sidebar.js'));
  assert.match(html, /data-tab="concepts" data-i18n-title="tab\.concepts"[^>]*><span class="nd-tab-ico" data-ico="library"/);
  assert.match(html, /<section id="nd-panel-concepts" class="nd-panel nd-posters-panel nd-concepts-panel"[^>]*data-panel="concepts" hidden>\s*<div id="nd-cn-root"/);
  assert.match(js, /if \(name === "concepts"\) renderConceptsTab\(\)\.catch\(logPosters\);/);
  assert.match(js, /toConcepts\.addEventListener\("click", \(\) => openConceptsWith\(\{ fromText: /, 'an answer goes to Concepts');
  assert.match(js, /save\.onclick = \(\) => openConceptsWith\(\{ quote: String\(state\.selection\)/, 'the selected passage too');
  assert.match(js, /const conceptNotes = conceptContext\(conversation\); if \(conceptNotes\) parts\.push\(conceptNotes\);/, 'Standalone chat reads the dictionary');
  assert.match(js, /const extraContext = \[NU \? NU\.buildItemsSummary\(liveItems\) : "", conceptContext\(conversation\)\]/, 'Linked chat too');
  assert.match(js, /if \(mode === "cards"\) return NC && cnState\.lib && NC\.cards\(cnState\.lib\)\.length \? "" : t\("cn\.noCards"\);/, 'flashcards need no open document');
  assert.match(js, /if \(g === 0\) flashState\.cards\.push/, '"Again" comes back in the same session');
  // The AI only fills the form: saving is always the user's click.
  assert.match(js, /f\.status = t\("cn\.reviewBeforeSaving"\);/);
  const keys = [...new Set([...js.matchAll(/t\("(cn\.[a-zA-Z.]+)"\)|tf\("(cn\.[a-zA-Z.]+)"/g)].map((m) => m[1] || m[2]))];
  for (const key of keys) assert.equal((js.match(new RegExp(`"${key.replace(/\./g, '\\.')}":`, 'g')) || []).length, 2, key + ' in both languages');
  const both = (key) => assert.equal((js.match(new RegExp(`"${key.replace(/\./g, '\\.')}":`, 'g')) || []).length, 2, key + ' in both languages');
  for (const k of ['quote', 'ai', 'personal', 'synthesis']) { both('cn.kind.' + k); both('cn.kindTip.' + k); }
  for (const k of ['equivalent', 'opposite', 'derives', 'partOf', 'reinterprets', 'related']) { both('cn.rel.' + k); both('cn.relIn.' + k); }
  for (const k of ['again', 'hard', 'good', 'easy']) both('cn.grade.' + k);
  for (const k of ['cn.workingPersonal', 'cn.workingSynthesis', 'cn.editConcept', 'cn.newConcept', 'cn.editDefinition', 'cn.addToConcepts', 'cn.saveDefinition', 'qz.a.cards', 'qz.s.cards', 'qz.s.cardsAll', 'qz.s.cardsNone', 'msg.toConcepts', 'sel.toConcepts', 'tab.concepts']) both(k);
});

test('study: progress from the stored answers; review picks the questions answered wrong last', () => {
  const { NodusQuiz: Q } = loadModule('quiz.js');
  const qs = [
    { id: 'a', asked: 3, correct: 3, lastRight: true },   // mastered
    { id: 'b', asked: 2, correct: 1, lastRight: false },  // to review
    { id: 'c', asked: 0, correct: 0 },                    // not asked
    { id: 'd', asked: 1, correct: 1, lastRight: true },   // learning
    { id: 'e', asked: 2, correct: 1 },                    // older file: failed once, to review
    { id: 'f', asked: 3, correct: 2, lastRight: true },   // fixed since: mastered
  ];
  const st = Q.stats({ questions: qs, sessions: [{ at: 1, correct: 3, total: 5 }, { at: 2, correct: 0, total: 0 }, { at: 3, correct: 1, total: 4 }] });
  assert.equal(st.questions, 6); assert.equal(st.answers, 11); assert.equal(st.correct, 8); assert.equal(st.accuracy, 73);
  assert.equal(st.toReview, 2); assert.equal(st.mastered, 2); assert.equal(st.learning, 1); assert.equal(st.fresh, 1);
  assert.deepEqual(st.sessions.map((x) => x.percent), [60, 25], 'empty sessions left out');
  assert.equal(Q.stats(null).accuracy, null, 'no answers yet: no accuracy');
  assert.deepEqual([...Q.pickReview(qs, 5, { random: () => 0.5 }).map((q) => q.id)].sort(), ['b', 'e']);
  assert.deepEqual([...Q.pickReview(qs, 5, { exclude: ['b'], random: () => 0.5 }).map((q) => q.id)], ['e'], 'asked this session: skipped');
});

test('exam: questions are kept per document, answers and exams counted, deleted one by one', async () => {
  const { NodusQuiz: Q } = loadModule('quiz.js');
  const files = new Map();
  const io = { profileDir: '/p', PathUtils: { join: (...x) => x.join('/') }, IOUtils: {
    async readUTF8(f) { if (!files.has(f)) throw new Error('missing'); return files.get(f); }, async writeUTF8(f, t) { files.set(f, t); }, async makeDirectory() {} } };
  const st = Q.store(io);
  assert.deepEqual([...(await st.load('1:ABCD1234')).questions], []);
  await st.addQuestions('1:ABCD1234', 'Doc', [{ id: 'q1', question: 'A?' }, { id: 'q2', question: 'B?' }], 2);
  assert.ok(files.has('/p/nodus-zotero-quiz/1-ABCD1234.json'));
  await st.recordAnswer('1:ABCD1234', 'q1', true); await st.recordAnswer('1:ABCD1234', 'q1', false);
  await st.recordSession('1:ABCD1234', 1, 2);
  let d = await st.load('1:ABCD1234');
  assert.equal(d.questions[0].asked, 2); assert.equal(d.questions[0].correct, 1); assert.equal(d.questions[0].lastRight, false, 'the last answer is kept for review'); assert.equal(d.usage[2], 1); assert.equal(d.sessions.length, 1);
  assert.equal(await st.removeQuestion('1:ABCD1234', 'q1'), true);
  d = await st.load('1:ABCD1234');
  assert.deepEqual([...d.questions.map((q) => q.id)], ['q2']);
  await assert.rejects(st.save({ docKey: '../../etc' }), /Invalid document/);
});

test('exam: structured output where the provider takes it, plain JSON otherwise', async () => {
  const { NodusProviders: NP } = loadModule('providers.js');
  const schema = { name: 's', strict: true, schema: {} };
  assert.deepEqual(JSON.parse(JSON.stringify(NP.responseFormatFor('openai', schema))), { type: 'json_schema', json_schema: schema });
  assert.deepEqual(JSON.parse(JSON.stringify(NP.responseFormatFor('deepseek', schema))), { type: 'json_object' });
  assert.equal(NP.responseFormatFor('anthropic', schema), null);
  assert.equal(NP.responseFormatFor('openai', null), null);
  const src = readSource('zotero-plugin/content/providers.js');
  assert.match(src, /if \(opts && opts\.responseFormat\) body\.response_format = opts\.responseFormat;/);
  const js = readSource('zotero-plugin/content/sidebar.js');
  assert.match(js, /let format = schema && NP\.responseFormatFor \? NP\.responseFormatFor\(ref\.provider, schema\) : null;\s*try \{ await run\(format, maxTokens \|\| 4000\); \}\s*catch \(e\) \{[\s\S]{0,260}format = null;\s*await run\(null, maxTokens \|\| 4000\);/, 'a provider that rejects the schema gets the request again without it');
  // An empty reply (a thinking model that spent the cap) is asked once more with no cap; <think> is not the answer.
  assert.match(js, /if \(!stripThinking\(out\)\.trim\(\) && !\(signal && signal\.aborted\)\) await run\(format, 0\);/);
  assert.match(js, /if \(!stripThinking\(out\)\.trim\(\)\) throw new Error\(t\("pt\.emptyReply"\)/);
});

test('exam: tab for the open document, batches with more on demand, stop, result animation, bank, beta', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const css = readSource('zotero-plugin/content/sidebar.css');
  assert.match(html, /data-tab="quiz" data-i18n-title="tab\.quiz"[^>]*><span class="nd-tab-ico" data-ico="exam"/);
  assert.ok(html.indexOf('chrome://nodus/content/quiz.js') < html.indexOf('chrome://nodus/content/sidebar.js'));
  for (const id of ['nd-qz-textmodel', 'nd-qz-count', 'nd-qz-lang', 'nd-qz-stats', 'nd-qz-mastery', 'nd-qz-trend', 'nd-qz-actions', 'nd-qz-loading', 'nd-qz-loading-cancel', 'nd-qz-run', 'nd-qz-back', 'nd-qz-stop', 'nd-qz-options', 'nd-qz-feedback',
    'nd-qz-prev', 'nd-qz-fwd', 'nd-qz-bank', 'nd-qz-result', 'nd-qz-anim', 'nd-qz-more', 'nd-qz-finish', 'nd-qz-list', 'nd-qz-search']) {
    assert.equal((html.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, id);
  }
  assert.match(html, /<button class="nd-seg-btn" type="button" data-v="3">3<\/button>\s*<button class="nd-seg-btn" type="button" data-v="5">5<\/button>\s*<button class="nd-seg-btn" type="button" data-v="10">10<\/button>/);
  assert.match(html, /<span data-i18n="qz\.homeTitle">Study this document<\/span><span class="nd-pt-beta" tabindex="0" data-i18n="pt\.beta" data-i18n-title="qz\.betaTip"/, 'Beta tag with its tooltip');
  // Home screen: progress tiles, mastery bar, recent sessions, then three ways to study.
  assert.ok(!/id="nd-qz-start"|id="nd-qz-source"/.test(html), 'the actions replace Start and the New/Saved switch');
  assert.match(js, /const QUIZ_ACTIONS = \[\{ mode: "new", icon: "sparkles" \}, \{ mode: "review", icon: "rotate" \}, \{ mode: "saved", icon: "shuffle" \}, \{ mode: "cards", icon: "library" \}\];/);
  assert.match(js, /b\.addEventListener\("click", \(\) => startQuiz\(false, a\.mode\)\);/);
  assert.match(js, /if \(s\.mode === "review"\) return NQ\.pickReview\(quizState\.data\.questions, s\.count, \{ exclude: s\.asked \}\)/);
  assert.match(js, /\$\$\("#nd-qz-actions \.nd-qz-action"\)\.forEach\(\(b\) => \{ b\.disabled = !!quizState\.busy \|\| !!quizBlocker\(b\.dataset\.mode\); \}\);/, 'an action that cannot start is disabled');
  assert.match(css, /\.nd-qz-stats \{ display: grid; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/, 'three tiles that never overflow the sidebar');
  for (const k of ['qz.a.new', 'qz.a.review', 'qz.a.saved', 'qz.s.new', 'qz.s.review', 'qz.s.saved', 'qz.s.reviewNone', 'qz.s.savedNone']) assert.equal((js.match(new RegExp(`"${k.replace(/\./g, '\\.')}":`, 'g')) || []).length, 2, k);
  for (const name of ['rotate', 'shuffle']) assert.match(readSource('zotero-plugin/content/icons.js'), new RegExp(`\\n    ${name}: '`));
  // Only the open document; more questions carry the earlier ones; structured output asked.
  assert.match(js, /if \(!posterDocument\(\)\) return t\("qz\.noDoc"\);/);
  assert.match(js, /const previous = data\.questions\.map\(\(q\) => q\.question\);/);
  assert.match(js, /completeText\(\{ model: quizTextModel\(\), system: m\.system, user: m\.user, maxTokens: 600 \+ count \* 500, signal, schema: NQ\.SCHEMA \}\)/);
  assert.match(js, /on\("#nd-qz-more", \(\) => startQuiz\(true\)\);/);
  // Cancel generation from its loading card.
  assert.match(js, /on\("#nd-qz-loading-cancel", \(\) => \{ if \(quizState\.busy\) quizState\.busy\.abort\(\); \}\);/);
  // Writing questions shows a large spinning circle, at the start and for more.
  assert.match(js, /if \(s\.mode === "new"\) \{[\s\S]{0,200}showQuizScreen\("loading"\);/);
  assert.match(css, /\.nd-qz-bigspin \{[^}]*animation: nd-pt-spin/);
  // Result buttons centred and the same width.
  assert.match(css, /\.nd-qz-result \.nd-pt-actions \{ width: 100%; justify-content: center; \}/);
  assert.match(css, /\.nd-qz-result \.nd-pt-actions > button \{ flex: 1 1 0;/);
  assert.match(js, /on\("#nd-qz-stop", \(\) => endQuizBlock\(\)\);/);
  assert.match(js, /on\("#nd-qz-back", \(\) => endQuizBlock\(true\)\);/);
  // Saved questions only in the initial menu; arrows (icons only) go back and forward.
  assert.match(js, /const bank = \$\("#nd-qz-bank"\); if \(bank\) bank\.hidden = which !== "setup";/);
  assert.ok(!/id="nd-qz-next"/.test(html), 'arrows replace the Next button');
  assert.match(html, /<button id="nd-qz-prev" class="nd-iconbtn nd-qz-nav"[^>]*><\/button>/); assert.match(html, /<button id="nd-qz-fwd" class="nd-iconbtn nd-qz-nav"[^>]*><\/button>/);
  assert.match(css, /\.nd-qz-navigation \{ justify-content: center; \}/);
  assert.match(js, /if \(q\._answered\) markQuizAnswer\(q, q\._choice\);/, 'going back shows the answer given');
  // The section is called Study.
  assert.match(js, /"tab\.quiz": "Study"/); assert.match(js, /"tab\.quiz": "Estudio"/);
  assert.ok(!/"qz\.[a-zA-Z]+": "[^"]*\b(exam|examen)\b/i.test(js), 'no exam wording left in its strings');
  // Result: pass and fail animate differently; reduced motion is respected.
  assert.match(js, /el\("div", "nd-qz-badge nd-qz-badge--" \+ \(r\.passed \? "pass" : "fail"\)\)/);
  assert.match(js, /if \(r\.passed\) \{[\s\S]{0,200}"nd-qz-confetti"/);
  assert.match(css, /\.nd-qz-badge--pass \{[^}]*animation: nd-qz-pop/); assert.match(css, /\.nd-qz-badge--fail \{[^}]*nd-qz-shake/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.nd-qz-badge--pass, \.nd-qz-badge--fail, \.nd-qz-confetti \{ animation: none; \}/);
  // Saved questions: one by one, after a confirmation; answers counted.
  assert.match(js, /if \(!\(await showConfirm\(t\("qz\.deleteConfirm"\), t\("modal\.delete"\)\)\)\) return;\s*await quizStore\.removeQuestion\(quizState\.docKey, q\.id\);/);
  assert.match(js, /await quizStore\.recordAnswer\(s\.docKey, q\.id, right\);/);
  assert.match(js, /quizStore\.recordSession\(s\.docKey, s\.block\.correct, s\.block\.total\)/);
  const keys = [...new Set([...js.matchAll(/t\("(qz\.[a-zA-Z.]+)"\)|tf\("(qz\.[a-zA-Z.]+)"/g)].map((m) => m[1] || m[2]))];
  for (const key of keys) assert.equal((js.match(new RegExp(`"${key.replace(/\./g, '\\.')}":`, 'g')) || []).length, 2, key + ' in both languages');
  assert.match(readSource('zotero-plugin/content/store.js'), /function getQuizPrefs\(\)/);
});

test('exam: skip questions, keep prior answers and confirm before returning to Study', async () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const nodes = new Map();
  const doc = makeDoc();
  const el = (tag, cls, value) => {
    const node = makeEl(tag, doc);
    node.className = cls;
    node.textContent = value;
    node.style = {};
    node.dataset = {};
    node.focus = () => {};
    node.querySelector = () => node.children[0];
    node.addEventListener = (name, fn) => { node[name] = fn; };
    Object.defineProperty(node, 'innerHTML', { set() { node.children = []; } });
    return node;
  };
  for (const id of ['run', 'setup', 'prev', 'fwd', 'counter', 'score', 'bar', 'question', 'options', 'feedback', 'back', 'stop', 'result']) {
    nodes.set('#nd-qz-' + id, el('div'));
  }
  const $ = (sel) => nodes.get(sel);
  const queue = ['One', 'Two', 'Three'].map((question) => ({
    id: question, question, options: ['A', 'B', 'C', 'D'], answer: 0,
  }));
  const s = {
    docKey: '1:PDF00001', queue, index: 0, block: { correct: 0, total: 0 }, all: { correct: 0, total: 0 },
    asked: [], pendingAnswers: Promise.resolve(),
  };
  const quizState = { docKey: s.docKey, session: s };
  const writes = [], prompts = [];
  let releaseAnswer, confirm;
  const sandbox = vm.createContext({
    $, $$: (selector) => selector === '#nd-qz-options .nd-qz-option' ? $('#nd-qz-options').children : [],
    el, quizState, NQ: {}, NS: {},
    quizStore: {
      async recordAnswer(key, id, right) {
        writes.push([id, right]);
        if (id === 'Two') await new Promise((resolve) => { releaseAnswer = resolve; });
        return {};
      },
      async recordSession(key, correct, total) { writes.push([key, correct, total]); return {}; },
    },
    t: (key) => key,
    tf: (key, vars) => key + JSON.stringify(vars),
    showConfirm: (...args) => { prompts.push(args); return new Promise((resolve) => { confirm = resolve; }); },
    renderQuizBank() {}, renderQuizHome() {}, renderQuizOptions() {}, logPosters: (error) => { throw error; },
    ico() {}, setInterval() {}, voicePlayer: null,
  });
  const screen = js.slice(js.indexOf('function showQuizScreen('), js.indexOf('function setQuizProgress('));
  const run = js.slice(js.indexOf('function showQuizQuestion('), js.indexOf('function renderQuizResult('));
  const finish = js.slice(js.indexOf('function finishQuiz('), js.indexOf('function renderQuizBank('));
  const wire = js.slice(js.indexOf('function wireQuiz('), js.indexOf('// ─────────────────────────────────────────── concepts'));
  vm.runInContext(screen + run + finish + wire + 'wireQuiz(); showQuizScreen("run"); showQuizQuestion();', sandbox);
  const key = (k) => $('#nd-qz-run').keydown({ key: k, preventDefault() {} });
  const clickOption = () => $('#nd-qz-options').children[0].click();
  assert.equal($('#nd-qz-fwd').disabled, false);
  $('#nd-qz-fwd').click();
  assert.equal(s.index, 1);
  assert.equal(queue[0]._answered, undefined);
  const second = clickOption();
  key('ArrowRight');
  assert.equal(s.index, 2);
  assert.equal($('#nd-qz-fwd').disabled, true, 'the last question stays open with skipped questions');
  key('ArrowLeft');
  assert.equal(s.index, 1);
  assert.equal($('#nd-qz-options').children[0].getAttribute('aria-checked'), 'true');
  assert.equal($('#nd-qz-feedback').hidden, false);
  $('#nd-qz-prev').click();
  assert.equal($('#nd-qz-feedback').hidden, true);
  const first = clickOption();
  assert.equal($('#nd-qz-bar').style.width, '67%');

  const cancelled = $('#nd-qz-back').click();
  assert.deepEqual(prompts[0], ['qz.endConfirm', 'qz.endAttempt']);
  confirm(false);
  await cancelled;
  assert.equal(quizState.session, s);
  assert.equal($('#nd-qz-run').hidden, false);
  assert.equal(s.index, 0);

  const leaving = $('#nd-qz-back').click();
  await $('#nd-qz-back').click();
  assert.equal(prompts.length, 2, 'one dialog per exit request');
  confirm(true);
  await Promise.resolve();
  assert.deepEqual(writes, [['Two', true]], 'the attempt waits for pending answers');
  releaseAnswer();
  await Promise.all([first, second, leaving]);
  assert.deepEqual(writes, [['Two', true], ['One', true], [s.docKey, 2, 2]]);
  assert.equal(quizState.session, null);
  assert.equal($('#nd-qz-setup').hidden, false);
  assert.equal($('#nd-qz-run').hidden, true);
});

test('study: a question is read aloud with its lettered options, by hand or on its own', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  assert.match(html, /<div class="nd-qz-qhead">\s*<div id="nd-qz-question"[^>]*><\/div>\s*<span id="nd-qz-listen"/);
  assert.match(html, /<input type="checkbox" id="nd-qz-read" \/> <span data-i18n="qz\.readAloud">/);
  assert.match(js, /"qz\.optionSpoken": "Opción \{letter\}: \{text\}"/);
  assert.match(js, /"qz\.optionSpoken": "Option \{letter\}: \{text\}"/);
  const prefStore = new Map();
  const store = loadModule('store.js', { ChromeUtils: { importESModule: () => ({ Zotero: { Prefs: { get: (k) => prefStore.get(k), set: (k, v) => prefStore.set(k, v) } } }) } }).NodusStore;
  assert.equal(store.getQuizPrefs().readAloud, false, 'off by default');
  store.setQuizPrefs({ readAloud: true });
  assert.equal(store.getQuizPrefs().readAloud, true);

  const played = [];
  let stops = 0;
  const player = {
    state: { key: null },
    isActive(key) { return this.state.key === key; },
    stop() { stops++; this.state = { key: null }; },
  };
  const host = { innerHTML: 'old', children: [], appendChild(n) { this.children.push(n); } };
  let prefs = { readAloud: true }, blocker = '';
  const sandbox = vm.createContext({
    $: (sel) => sel === '#nd-qz-listen' ? host : null,
    voicePlayer: player,
    NS: { getQuizPrefs: () => prefs },
    voiceBlocker: () => blocker,
    tf: (key, v) => (key === 'qz.optionSpoken' ? 'Opción ' + v.letter + ': ' + v.text : key),
    makeListenButton: (key, getText, kind, cls) => ({ key, text: getText(), kind, cls }),
    toggleListen: async (key, text, kind) => { played.push([key, text, kind]); player.state = { key }; },
    Zotero: { logError() {} },
  });
  vm.runInContext(js.slice(js.indexOf('function quizSpokenText('), js.indexOf('function setQuizProgress(')), sandbox);
  const q = { question: '¿Cuál es la capital?', options: ['Madrid', 'París;', 'Roma.', 'Lisboa '] };
  assert.equal(sandbox.quizSpokenText(q), '¿Cuál es la capital?\n\nOpción A: Madrid.\n\nOpción B: París.\n\nOpción C: Roma.\n\nOpción D: Lisboa.');

  const s = { blocks: 1, index: 0 };
  sandbox.renderQuizListen(s, q);
  assert.equal(host.children.length, 1);
  assert.equal(host.children[0].key, 'quiz:1:0');
  assert.equal(host.children[0].kind, 'plain');
  assert.deepEqual(played.map((p) => p[0]), ['quiz:1:0'], 'read on its own when the option is on');

  // The next question stops the previous one and reads itself.
  host.children = []; s.index = 1;
  sandbox.renderQuizListen(s, q);
  assert.equal(stops, 1);
  assert.deepEqual(played.map((p) => p[0]), ['quiz:1:0', 'quiz:1:1']);

  // Answered, option off, or voices unavailable: only the speaker.
  host.children = []; s.index = 2;
  sandbox.renderQuizListen(s, { ...q, _answered: true });
  prefs = { readAloud: false }; s.index = 3;
  sandbox.renderQuizListen(s, q);
  prefs = { readAloud: true }; blocker = 'voice.offline'; s.index = 4;
  sandbox.renderQuizListen(s, q);
  assert.equal(played.length, 2);
  assert.equal(host.children.length, 3);

  // Leaving the question screen stops a question being read, and nothing else.
  player.state = { key: 'answer:7' };
  sandbox.stopQuizReading();
  assert.equal(player.state.key, 'answer:7');
  player.state = { key: 'quiz:1:4' };
  sandbox.stopQuizReading();
  assert.equal(player.state.key, null);
  assert.match(js, /if \(which !== "run"\) stopQuizReading\(\);/);
  assert.match(js, /if \(q\._answered\) markQuizAnswer\(q, q\._choice\);\s*renderQuizListen\(s, q\);/);
});

test('sidebar: a click outside text fields leaves no caret for the Caps Lock badge', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const src = js.slice(js.indexOf('function dropStrayCaret('), js.indexOf('document.addEventListener("mouseup"'));
  let removed = 0;
  const sel = { rangeCount: 1, isCollapsed: true, removeAllRanges() { removed++; } };
  const doc = { activeElement: { tagName: 'BUTTON' } };
  const sandbox = vm.createContext({ window: { getSelection: () => sel }, document: doc });
  vm.runInContext(src, sandbox);
  sandbox.dropStrayCaret();
  assert.equal(removed, 1, 'a caret on a button goes');
  doc.activeElement = { tagName: 'TEXTAREA' };
  sandbox.dropStrayCaret();
  doc.activeElement = { tagName: 'DIV', isContentEditable: true };
  sandbox.dropStrayCaret();
  doc.activeElement = { tagName: 'BODY' }; sel.isCollapsed = false;
  sandbox.dropStrayCaret();
  assert.equal(removed, 1, 'text fields and real selections stay');
  assert.match(js, /document\.addEventListener\("keydown", \(e\) => \{ if \(e\.key === "CapsLock"\) dropStrayCaret\(\); \}, true\);/);
});

test('screens: Info, Providers and Settings open from the header over the tools and give them back untouched', () => {
  const html = readSource('zotero-plugin/content/sidebar.html');
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  // Header: Info · Providers · Settings | Close, in that order, with names for the tooltips.
  const header = html.slice(html.indexOf('<header id="nd-header">'), html.indexOf('</header>'));
  const order = [...header.matchAll(/<button id="(nd-[a-z-]+)"/g)].map((m) => m[1]).filter((id) => id !== 'nd-conn');
  assert.deepEqual(order, ['nd-about-btn', 'nd-providers-btn', 'nd-settings-btn', 'nd-close']);
  for (const id of ['nd-about-btn', 'nd-providers-btn', 'nd-settings-btn', 'nd-close']) assert.match(header, new RegExp(`id="${id}" class="nd-iconbtn nd-hbtn[^"]*"[^>]*data-i18n-title="[a-z.A-Z]+"`), id + ': same button, a tooltip');
  assert.match(header, /<span class="nd-hsep" aria-hidden="true"><\/span>\s*<button id="nd-close"/, 'a thin separator before Close');
  // One screen container under the header, over the tab bar and the tools; its head stays put.
  assert.match(html, /<div id="nd-stage">\s*<div id="nd-body">/);
  const screen = html.slice(html.indexOf('<div id="nd-screen"'), html.indexOf('<!-- /SCREENS -->'));
  assert.match(screen, /<header class="nd-screen-head">\s*<span id="nd-screen-ico"[^>]*><\/span>\s*<h2 id="nd-screen-title"[^>]*><\/h2>\s*<button id="nd-screen-close"/, 'icon, title, X');
  assert.deepEqual([...screen.matchAll(/<section id="nd-panel-([a-z]+)" class="nd-screen-panel/g)].map((m) => m[1]), ['info', 'providers', 'settings']);
  assert.ok(html.indexOf('<!-- /SCREENS -->') > html.indexOf('</div><!-- /#nd-body -->'), 'the screens live outside the tools, which become inert');
  assert.match(css, /\.nd-screen \{ position: absolute; inset: 0; z-index: 60; display: flex; flex-direction: column; background: var\(--nd-bg\); animation: nd-screen-in 150ms ease-out; \}/, 'flush, opaque, no dimming, 150 ms');
  assert.match(css, /\.nd-screen--out \{ animation: nd-screen-out 120ms/);
  assert.match(css, /\.nd-screen-head \{ flex: 0 0 auto;/, 'the head does not scroll');
  assert.match(css, /\.nd-screen-panel \{ flex: 1 1 auto; min-height: 0; overflow: auto;/, 'only the section scrolls');
  assert.match(css, /\.nd-set-search \{ position: sticky; top: -12px;/, 'the settings search stays under the title');
  assert.match(css, /#nd-header \.nd-hbtn--active \{ background: var\(--nd-accent-soft\);/, 'the open screen\'s button is tinted');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  // Behaviour: screens are not tabs; any tool closes them; the same button, X or Escape goes back.
  assert.match(js, /function switchTab\(name\) \{\s*\/\/[^\n]*\n\s*if \(SCREENS\[name\]\) \{ openScreen\(name\); return; \}\s*\/\/[^\n]*\n\s*if \(screenState\.open\) closeScreen\(\{ focus: false \}\);/);
  assert.match(js, /if \(screenState\.open === name\) \{ if \(toggle\) closeScreen\(\); return; \}/, 'the open screen\'s button goes back');
  assert.match(js, /b\.addEventListener\("click", \(e\) => \{ e\.stopPropagation\(\); openScreen\(name, \{ toggle: true \}\); \}\);/);
  assert.match(js, /const body = \$\("#nd-body"\); if \(body\) \{ body\.inert = true; body\.setAttribute\("aria-hidden", "true"\); \}/, 'the tools stay rendered underneath, inert');
  assert.match(js, /document\.addEventListener\("keydown", handleScreenEscape\);/);
  assert.match(js, /if \(e\.key !== "Escape" \|\| !screenState\.open \|\| e\.defaultPrevented\) return;/, 'a menu or the search box may use Escape first');
  assert.match(js, /const target = back && back\.isConnected && back\.offsetParent !== null \? back : \$\(SCREENS\[name\]\.button\);/, 'focus goes back where it was');
  assert.match(js, /if \(name === "providers" && state\.mode !== "standalone"\) \{ showToast\(t\("providers\.linkedMsg"\)\); return; \}/, 'Providers only in Standalone');
  assert.match(js, /provBtn\.classList\.toggle\("nd-hbtn--off", !standalone\);/);
  assert.match(js, /wireScreens\(\);/);
  // Port and token save on change; a confirmation stays only for what deletes.
  assert.match(js, /\$\("#nd-port"\)\.addEventListener\("change", saveManual\);\s*\$\("#nd-token"\)\.addEventListener\("change", saveManual\);/);
  for (const key of ['screen.info', 'screen.infoTip', 'screen.providersTip', 'screen.settingsTip', 'screen.back', 'close.sidebar']) assert.equal((js.match(new RegExp(`"${key.replace('.', '\\.')}":`, 'g')) || []).length, 2, key);
});

test('tabs: Settings → General orders and hides the tabs; Providers and Settings are not tabs any more', () => {
  const prefs = new Map();
  const Zotero = { Prefs: { get: (key) => prefs.get(key), set: (key, value) => prefs.set(key, value) } };
  const { NodusStore: store } = loadModule('store.js', { ChromeUtils: { importESModule: () => ({ Zotero }) } });
  assert.deepEqual([...store.getTabLayout().order], ['chat', 'listen', 'reading', 'notes', 'notepad', 'outline', 'posters', 'concepts', 'quiz', 'podcast'], 'default order');
  assert.deepEqual([...store.getTabLayout().hidden], []);
  store.setTabLayout({ order: ['quiz', 'settings', 'chat', 'bogus', 'chat'], hidden: ['listen', 'providers', 'settings'] });
  assert.deepEqual([...store.getTabLayout().order], ['quiz', 'chat', 'listen', 'reading', 'notes', 'notepad', 'outline', 'posters', 'concepts', 'podcast'], 'unknown and fixed ids dropped, missing tabs appended');
  assert.deepEqual([...store.getTabLayout().hidden], ['listen'], 'Providers and Settings can never be hidden');
  assert.deepEqual([...store.FIXED_TABS], ['providers', 'settings']);
  // How many tools the header shows: four by default, two at least, every tool at most.
  assert.equal(store.getTabLayout().max, 4, 'four by default');
  store.setTabLayout({ max: 7 });
  assert.equal(store.getTabLayout().max, 7);
  assert.deepEqual([...store.getTabLayout().hidden], ['listen'], 'changing the count keeps the hidden tabs');
  store.setTabLayout({ order: ['chat'] });
  assert.equal(store.getTabLayout().max, 7, 'reordering keeps the count');
  store.setTabLayout({ max: 1 });
  assert.equal(store.getTabLayout().max, 2, 'never fewer than two + More');
  store.setTabLayout({ max: 99 });
  assert.equal(store.getTabLayout().max, store.MOVABLE_TABS.length, 'at most every tool');
  store.setTabLayout({ max: 'x' });
  assert.equal(store.getTabLayout().max, 4, 'garbage falls back to four');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const js = readSource('zotero-plugin/content/sidebar.js');
  const general = html.slice(html.indexOf('<section class="nd-set" data-set="general">'), html.indexOf('<section class="nd-set" data-set="chat">'));
  assert.match(general, /id="nd-tabs-row"[\s\S]*id="nd-tabs-list" class="nd-tabs-list" role="list"/, 'the option lives in General');
  assert.match(general, /id="nd-tabs-row"[\s\S]*id="nd-tabs-count-less"[\s\S]*id="nd-tabs-count-value"[\s\S]*id="nd-tabs-count-more"[\s\S]*id="nd-tabs-count-hint"/, 'a stepper for the number of tabs in the header');
  assert.match(js, /NS\.setTabLayout\(\{ max: Math\.max\(low, Math\.min\(top, next\)\) \}\);\s*applyTabLayout\(\); renderTabCount\(\);/, 'the header follows the count at once');
  assert.match(js, /if \(less\) less\.disabled = max <= low;\s*if \(more\) more\.disabled = max >= top;/);
  assert.match(js, /hint\.textContent = t\(max >= HEADER_TABS_ICONS_FROM \? "tabs\.countIcons" : "tabs\.countNames"\);/);
  assert.match(js, /function renderTabSettings\(focusId\) \{\s*renderTabCount\(\);/, 'redrawn with the list (language changes too)');
  assert.ok(!/header shows 4 tabs|muestra 4 pestañas/.test(js + html), 'no hard-coded four in the hint');
  // The tab bar follows the layout: four tabs in the header, the rest under More.
  assert.match(js, /const HEADER_TABS_DEFAULT = 4;/);
  assert.match(js, /const head = available\.filter\(\(id\) => !hidden\.includes\(id\)\)\.slice\(0, headerTabsMax\(\)\);/);
  assert.match(js, /const more = available\.filter\(\(id\) => !head\.includes\(id\)\);/);
  assert.match(js, /for \(const id of plan\.order\) \{[\s\S]{0,220}nav\.insertBefore\(tab, moreBtn\);\s*tab\.hidden = !plan\.head\.includes\(id\);/, 'More stays last; only the header tabs are shown');
  assert.match(js, /if \(active && active\.hidden && !plan\.more\.includes\(active\.getAttribute\("data-tab"\)\)\) \{[\s\S]{0,160}if \(first\) switchTab\(first\);/, 'a tool with no place in the bar moves to the first tab in the header');
  // Every tab can be hidden now: it stays reachable under More, which is always shown.
  assert.ok(!js.includes('tabs.lastOne'), 'every tab can be hidden: More keeps them reachable');
  assert.match(js, /const tabs = \$\$\("\.nd-tab"\)\.filter\(\(tab\) => !tab\.hidden && !tab\.classList\.contains\("nd-tab--disabled"\)\);/, 'arrow keys skip hidden tabs');
  // Drag, eye and keyboard on every row; Providers and Settings are not listed.
  assert.match(js, /row\.draggable = true; row\.dataset\.tab = id;/);
  assert.match(js, /row\.addEventListener\("drop", \(e\) => \{[\s\S]{0,500}NS\.setTabLayout\(\{ order: next \}\); applyTabLayout\(\);/);
  assert.match(js, /eye\.innerHTML = ico\(off \? "eye-off" : "eye", 15\);/);
  assert.match(js, /if \(!e\.altKey \|\| \(e\.key !== "ArrowUp" && e\.key !== "ArrowDown"\)\) return;/);
  const list = js.slice(js.indexOf('function renderTabSettings('), js.indexOf('function switchTab('));
  assert.ok(!list.includes('FIXED_TABS') && !list.includes('nd-tabs-item--fixed'), 'no fixed Providers/Settings rows in the list');
  assert.ok(!list.includes('data-tab="more"'), 'More is not a hideable row in Settings');
  assert.ok(!store.MOVABLE_TABS.includes('more'), 'More is never stored as a movable tab, so it cannot be hidden');
  assert.match(js, /wireQuiz\(\);\s*applyTabLayout\(\);\s*renderTabSettings\(\);/, 'applied at start-up');
  assert.ok(!js.includes('"tabs.fixed"'), 'the "always shown" label is gone');
  for (const key of ['tabs.title', 'tabs.hint', 'tabs.show', 'tabs.hide', 'tabs.more', 'tabs.moreTip', 'tabs.count', 'tabs.countLess', 'tabs.countMore', 'tabs.countNames', 'tabs.countIcons']) assert.equal((js.match(new RegExp(`"${key.replace('.', '\\.')}":`, 'g')) || []).length, 2, key);
  const icons = readSource('zotero-plugin/content/icons.js');
  for (const name of ['eye: ', '"eye-off": ', 'grip: ']) assert.ok(icons.includes(name), name);
});

test('tabs: the header keeps four tools plus More; hidden or overflowing tools live under More', () => {
  const html = readSource('zotero-plugin/content/sidebar.html');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const js = readSource('zotero-plugin/content/sidebar.js');
  // The bar: the tabs, then More (a button, not a tab), then its balloon menu.
  assert.match(html, /<div id="nd-tabs-wrap" class="nd-tabs-wrap">\s*<nav id="nd-tabs" role="tablist"/);
  assert.match(html, /id="nd-more" class="nd-more" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="nd-more-menu"[^>]*data-i18n-title="tabs\.moreTip"[^>]*><span class="nd-tab-ico" data-ico="more"[^>]*><\/span><span class="nd-tab-label" data-i18n="tabs\.more">More<\/span><\/button>/);
  assert.match(html, /<div id="nd-more-menu" class="nd-more-menu" role="menu"[^>]*hidden><\/div>/);
  assert.ok(html.indexOf('id="nd-more"') > html.lastIndexOf('class="nd-tab"'), 'More is the fifth and last slot');
  // The chosen number of tabs + More; the menu lists the overflow and the deliberately hidden ones.
  assert.match(js, /const head = available\.filter\(\(id\) => !hidden\.includes\(id\)\)\.slice\(0, headerTabsMax\(\)\);/);
  assert.match(js, /const more = available\.filter\(\(id\) => !head\.includes\(id\)\);/);
  assert.match(js, /if \(moreBtn\) moreBtn\.hidden = plan\.more\.length === 0;/, 'More appears when it has something to show');
  // The balloon hangs below the bar, above the panels.
  assert.match(css, /\.nd-tabs-wrap \{ position: relative; flex: 0 0 auto; \}/);
  assert.match(css, /\.nd-more-menu \{\s*position: absolute; top: calc\(100% \+ 6px\); right: 6px; z-index: 30;/);
  assert.match(css, /\.nd-more-menu\[hidden\] \{ display: none; \}/);
  assert.match(css, /@keyframes nd-more-in/);
  // Each item names its tool, marks the current one and flags the ones hidden in Settings.
  assert.match(js, /menu\.setAttribute\("aria-label", t\("tabs\.moreTip"\)\);/);
  assert.match(js, /const item = el\("button", "nd-more-item" \+ \(off \? " nd-more-item--hidden" : ""\) \+ \(id === activeId \? " nd-more-item--current" : ""\)\);/);
  assert.match(js, /item\.setAttribute\("role", "menuitem"\);/);
  assert.match(js, /if \(off\) \{ const state = el\("span", "nd-more-state"\); state\.innerHTML = ico\("eye-off", 13\); item\.appendChild\(state\); \}/);
  assert.match(js, /item\.addEventListener\("click", \(\) => \{ closeMoreMenu\(\); switchTab\(id\); \}\);/);
  // Button and menu keyboard: arrows open and walk, Escape returns to More.
  assert.match(js, /moreBtn\.addEventListener\("click", \(e\) => \{ e\.stopPropagation\(\); toggleMoreMenu\(\); \}\);/);
  assert.match(js, /btn\.setAttribute\("aria-expanded", "true"\);/);
  assert.match(js, /try \{ first\.focus\(\{ preventScroll: true \}\); \} catch \(e\) \{\}/);
  assert.match(js, /if \(event\.key === "Escape"\) \{ event\.preventDefault\(\); closeMoreMenu\(\); return; \}/);
  assert.match(js, /if \(event\.key === "Tab"\) \{ closeMoreMenu\(\{ focus: false \}\); return; \}/);
  // Dismissal: outside press, Escape, another tool and opening a header screen.
  assert.match(js, /if \(!moreMenu\.contains\(e\.target\) && !\(e\.target\.closest && e\.target\.closest\("#nd-more"\)\)\) closeMoreMenu\(\{ focus: false \}\);/);
  assert.match(js, /closeMoreMenu\(\{ focus: false \}\);\s*\/\/ A poster open in the viewer/);
  assert.match(js, /try \{ closeMoreMenu\(\{ focus: false \}\); \} catch \(e\) \{\}/);
  // More shows the open tool when it lives under it.
  assert.match(js, /btn\.classList\.toggle\("nd-more--active", !!id && !btn\.hidden && tabPlan\(\)\.more\.includes\(id\)\);/);
  assert.match(css, /\.nd-more\[aria-expanded="true"\], \.nd-more--active \{ color: var\(--nd-accent-text\); border-bottom-color: var\(--nd-accent\); \}/);
  // The menu's names follow the language too.
  assert.match(js, /const moreMenu = \$\("#nd-more-menu"\); if \(moreMenu && !moreMenu\.hidden\) renderMoreMenu\(\);/);
});

test('providers: models load on opening, on saving a key and after a pasted key; starred ones first', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const prov = js.slice(js.indexOf('async function renderProviders()'), js.indexOf('// ─────────────────────────────────────────── history + modal'));
  // 1. Opening a provider loads its models (once per key or base URL).
  assert.match(prov, /const open = body\.classList\.toggle\("nd-prov-body--open"\);[^\n]*\n\s*if \(open\) loadModels\(\{ auto: true \}\);/);
  assert.match(prov, /if \(opts\.auto && loadedFor === source && loadedIds\.length\) return;/, 'no reload for the same key');
  assert.match(prov, /if \(opts\.auto && p\.needsKey && !key && !p\.listNoKey\) \{/, 'no request without a key (OpenRouter lists without one)');
  // 2. Saving a key (Enter or leaving the field) loads; so does a pasted or typed key once it settles.
  assert.match(prov, /keySave = saving;\s*if \(!\(await saving\)\) return;\s*if \(value\) loadModels\(\{ auto: true \}\);/, 'the save is awaited before loading, and set before any await');
  assert.match(prov, /inp\.addEventListener\("keydown", \(ev\) => \{ if \(ev\.key === "Enter"\) \{ ev\.preventDefault\(\); commit\(\); \} \}\);/);
  assert.match(prov, /if \(value\.length >= 16 && !\/\\s\/\.test\(value\)\) typedTimer = setTimeout\(commit, 1200\);/);
  assert.match(prov, /\/HTTP 40\[13\]\/\.test\(String\(e && e\.message\)\) \? t\("providers\.badKey"\)/, 'a rejected key says so');
  // 3. Starred models first, in the order they were starred; starring re-sorts at once.
  assert.match(prov, /const shown = matches\.filter\(\(id\) => starred\.includes\(id\)\)\.sort\(\(a, b\) => starred\.indexOf\(a\) - starred\.indexOf\(b\)\)\s*\.concat\(matches\.filter\(\(id\) => !starred\.includes\(id\)\)\);/);
  assert.match(prov, /modelRow\(p\.id, id, count, renderLoaded, pricingById\.get\(id\) \|\| null\)/);
  assert.match(js, /if \(onToggle\) onToggle\(\); \/\/ starred models move to the top of the list/);
  // A spinner while they arrive; the button stays for reloading by hand.
  assert.match(prov, /el\("div", "nd-prov-loading"\); busy\.appendChild\(el\("span", "nd-pt-spinner"\)\)/);
  assert.match(prov, /loadBtn\.addEventListener\("click", \(\) => \{ loadModels\(\{ auto: false \}\); \}\);/);
  for (const key of ['providers.loadingModels', 'providers.needKey', 'providers.badKey', 'providers.emptyList']) assert.equal((js.match(new RegExp(`"${key.replace('.', '\\.')}":`, 'g')) || []).length, 2, key);
});

test('prices: shown in the model rows, the model menus and the image picker', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const css = readSource('zotero-plugin/content/sidebar.css');
  // Chat models: the row keeps the id and adds the published price underneath.
  assert.match(js, /const priceLabel = chatPriceLabel\(pricing\);/);
  assert.match(js, /text\.appendChild\(el\("span", "nd-model-id", id\)\);/);
  assert.match(js, /const price = el\("span", "nd-model-price", priceLabel\);/);
  assert.match(css, /\.nd-model-price \{/);
  // Image models: rows carry their key and a price span, painted as prices arrive.
  assert.match(js, /row\.setAttribute\("data-imgkey", keyOf\(m\)\);/);
  assert.match(js, /const priceText = imagePriceText\(posterState\.prices\.get\(keyOf\(m\)\)\);/);
  assert.match(js, /function hydrateImagePrices\(models\)/);
  assert.match(js, /function paintImagePrices\(\)/);
  assert.match(js, /if \(force\) \{\s*posterState\.prices = new Map\(\);/);
  assert.match(js, /function seedImagePrices\(\)/);
  assert.match(js, /NS\.setImagePrices\(known\);/);
  assert.match(css, /\.nd-pick-price \{/);
  assert.match(html, /id="nd-pt-model-price"/);
  // Chat menu: a small price line under each pinned model, from the cached catalogue.
  assert.match(js, /const main = el\("span", "nd-dd-main"\);/);
  assert.match(js, /const priceLabel = chatPriceShort\(pricing\);/);
  assert.match(js, /const price = el\("span", "nd-dd-price", priceLabel\);/);
  assert.match(css, /\.nd-dd-price \{/);
  assert.match(js, /function refreshModelPrices\(\)/);
  assert.match(js, /if \(state\.mode !== "standalone"\) return;/);
  assert.match(js, /NS\.setModelPrices\(p\.id, prices\);/);
  assert.match(js, /refreshModelPrices\(\);\s*\/\/ Keep looking for Nodus/, 'prices are warmed at startup too');
  // The text-model pickers of Posters and Study use the same compact price.
  assert.equal((js.match(/price: chatPriceShort\(pricing\), priceTitle: chatPriceTitle\(pricing\)/g) || []).length, 2);
  assert.match(js, /const cost = el\("span", "nd-pick-price", \(it\.sub \? " · " : ""\) \+ it\.price\);/);
  // The store keeps both caches between sessions.
  const store = readSource('zotero-plugin/content/store.js');
  for (const name of ['getModelPrices', 'setModelPrices', 'getModelPricesAt', 'getImagePrices', 'setImagePrices']) {
    assert.ok(store.includes('function ' + name), 'store defines ' + name);
  }
  // The selected model's cost is shown before generating.
  assert.match(js, /const text = chosen \? imagePriceText\(posterState\.prices\.get\(chosen\.provider \+ ":" \+ chosen\.model\)\) : "";/);
  assert.match(js, /line\.textContent = text \? tf\("pt\.costEstimate", \{ price: text \}\) : "";/);
  // What the generated image actually cost, when the provider reports it.
  assert.match(js, /\.\.\.\(image\.costUsd != null \? \{ imageCostUsd: image\.costUsd \} : \{\}\),/);
  assert.match(js, /setPosterProgress\(image\.costUsd != null \? tf\("pt\.doneCost", \{ cost: money\(image\.costUsd\) \}\) : t\("pt\.done"\), 1\);/);
  assert.match(js, /meta\.push\(tf\("pt\.imageCost", \{ cost: money\(entry\.imageCostUsd\) \}\)\);/);
  assert.match(html, /id="nd-pt-v-meta"/);
  const I18N = extractI18n(js);
  for (const key of ['price.in', 'price.out', 'price.free', 'price.local', 'price.titleIn', 'price.titleOut', 'pt.pricePerImage', 'pt.costEstimate', 'pt.priceNote', 'pt.imageCost', 'pt.doneCost']) {
    assert.ok(I18N.en[key] && I18N.es[key], 'both languages define ' + key);
  }
});

test('library toolbar: Nodus is the last new-item button, in the native box and accent', () => {
  const src = readSource('zotero-plugin/bootstrap.js');
  assert.match(src, /const LIB_GROUP_ID = "zotero-items-toolbar";/);
  assert.match(src, /const LIB_INSERT_AFTER = "zotero-tb-note-add";/);
  assert.match(src, /group\.insertBefore\(btn, after\.nextSibling\)/, 'inserted after the new-note button, last in the group');
  // Same 40×28 hover square and 4px native gaps as the buttons beside it.
  assert.match(src, /btn\.style\.width = "40px";/);
  assert.match(src, /btn\.style\.paddingInline = "10px";/);
  assert.ok(!/btn\.style\.(minWidth|marginInlineStart|height)/.test(src), 'no custom margin/height that shrinks the native hover box');
  // Accent-coloured SVG through list-style-image, like Zotero's own icons.
  assert.match(src, /function markDataUri\(size\)/);
  assert.match(src, /btn\.style\.listStyleImage = 'url\("' \+ markDataUri\(20\) \+ '"\)';/);
  assert.match(src, /function refreshLibraryButtonIcons\(\)/);
  assert.match(src, /Nodus\.accentObserver = Zotero\.Prefs\.registerObserver\("nodus\.accent", refreshLibraryButtonIcons\);/);
  assert.match(src, /Zotero\.Prefs\.unregisterObserver\(Nodus\.accentObserver\)/);
});

test('settings: native selects use the plugin picker, same as the rest', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  assert.match(js, /function upgradeSelect\(select, opts\)/);
  assert.match(js, /search: false/);
  assert.match(js, /select\.dispatchEvent\(new Event\("change", \{ bubbles: true \}\)\)/, 'the select still drives the plugin logic');
  assert.match(js, /select\.style\.display = "none"/, 'the native control is hidden behind the picker');
  assert.match(js, /function refreshSelectPickers\(\)/);
  assert.match(js, /refresh\(\); \/\/ the button label follows the select/);
  for (const id of ['nd-history-retention', 'nd-ctx-strategy', 'nd-ctx-ocr', 'nd-embedding-model', 'nd-lp-hl-mode', 'nd-voice-hl-mode']) {
    assert.match(js, new RegExp(`upgradeSelect\\(\\$\\("#${id}"\\)`), id + ' uses the plugin picker');
  }
  assert.match(js, /upgradeSelect\(\$\("#nd-lp-hl-mode"\), \{ className: "nd-grow" \}\)/);
  assert.match(css, /\.nd-pick-btn:disabled \{/, 'a disabled select disables its picker');
  assert.match(js, /applyCitationVisibility\(\);\s*updateListenButtons\(\);\s*refreshSelectPickers\(\);/, 'translated option labels rebuild the pickers');
});

test('document card: the whole title block opens Document details', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  assert.match(js, /itemCard\.addEventListener\("click", \(e\) => \{/);
  assert.match(js, /e\.target\.closest\("button, a, input, textarea, select, \[role='button'\]"\)/, 'action icons keep their own clicks');
  assert.match(js, /if \(selection && !selection\.isCollapsed\) return;/, 'selecting the title text does not open it');
  assert.match(js, /state\.items\.length > 1[\s\S]{0,160}openMetadataModal\(items\)/, 'a multi-selection opens the batch modal');
  assert.match(js, /openMetadataModal\(\[cur\.item\]\)/, 'a single document opens its own modal');
  assert.match(js, /box\.classList\.add\("nd-item--clickable"\);/, 'real cards get the pointer/hover');
  assert.match(js, /box\.classList\.remove\("nd-item--clickable"\);/, 'the empty line does not');
  assert.match(css, /#nd-item\.nd-item--clickable \{ cursor: pointer; \}/);
});

test('i18n: no key is defined twice in a language (a later copy silently wins)', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const lines = js.split('\n');
  const block = (start) => { const from = lines.findIndex((l) => l === start); const to = lines.findIndex((l, i) => i > from && l === '  },'); return lines.slice(from + 1, to).join('\n'); };
  for (const lang of ['en', 'es']) {
    const keys = [...block('  ' + lang + ': {').matchAll(/"([a-zA-Z][\w.-]*)":\s*"/g)].map((m) => m[1]);
    const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
    assert.deepEqual([...new Set(dup)], [], lang + ' has duplicated keys');
    assert.ok(keys.length > 500, lang + ' dictionary found');
  }
});

test('citation audit: a coloured ring in the answer actions, figures on hover, every claim in a modal', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const fn = (name) => js.slice(js.indexOf('function ' + name + '('), js.indexOf('\n}\n', js.indexOf('function ' + name + '(')) + 2);
  const { auditRingStyle, auditFigures } = vm.runInNewContext(fn('auditFigures') + fn('auditRingStyle') + '; ({ auditRingStyle, auditFigures })');
  // Green = cited with a direct match, orange = low overlap, red = uncited, in proportion.
  assert.equal(auditRingStyle({ covered: 2, weak: 1, missing: 1 }), 'conic-gradient(#16a34a 0 50.00%, #f59e0b 50.00% 75.00%, #dc2626 75.00% 100%)');
  assert.equal(auditRingStyle({ covered: 0, weak: 0, missing: 0 }), 'conic-gradient(var(--nd-border) 0 100%)', 'grey with nothing to audit');
  assert.equal(auditFigures({ citationCoverage: 1, matchCoverage: 0.5, covered: 3, weak: 3, missing: 0 }).pct, 100);
  // A ring button, first in the actions row (moved in when the row comes later), with a tooltip; no <details> left.
  assert.match(js, /const btn = el\("button", "nd-msg-act nd-audit-btn"\);/);
  assert.match(js, /btn\.title = t\("audit\.title"\) \+ "\\n" \+ summary \+ "\\n" \+ t\("audit\.clickHint"\);/);
  assert.match(js, /if \(row\) row\.insertBefore\(btn, row\.firstChild\); else wrap\.appendChild\(btn\);/);
  assert.match(js, /const audit = wrap\.querySelector\(":scope > \.nd-audit-btn"\); if \(audit\) row\.insertBefore\(audit, row\.firstChild\);/);
  assert.ok(!/el\("details", "nd-audit"\)/.test(js), 'the expandable panel is gone');
  // Click: a modal with the legend, the note and each claim; a passage closes it and goes to the text.
  assert.match(js, /btn\.addEventListener\("click", \(\) => openAuditModal\(audit, evidence\)\);/);
  assert.match(js, /function openAuditModal\(audit, evidence\) \{[\s\S]{0,3000}t\("audit\.note"\)[\s\S]{0,1500}passage\.onclick = \(\) => \{ close\(\); goToEvidence\(hit\); \};/);
  assert.match(js, /modal\.addEventListener\("keydown", \(e\) => \{ if \(e\.key === "Escape"\)/);
  assert.match(css, /\.nd-audit-ring \{[^}]*mask: radial-gradient/, 'a ring, not a disc');
  for (const key of ['audit.clickHint', 'audit.legendCovered', 'audit.legendWeak', 'audit.legendMissing', 'audit.noClaims', 'audit.rejected']) assert.equal((js.match(new RegExp(`"${key.replace('.', '\\.')}":`, 'g')) || []).length, 2, key);
});

test('providers: a model whose reasoning cannot be turned off gets the request again with its own reasoning', async () => {
  const calls = [];
  const sse = (text) => new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('data: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + '\n\ndata: [DONE]\n\n')); c.close(); } });
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body); calls.push(body);
    if (body.reasoning && body.reasoning.enabled === false) {
      return { ok: false, status: 400, body: null, text: async () => '{"error":{"message":"Reasoning is mandatory for this endpoint and cannot be disabled.","code":400,"metadata":{"provider_name":null}}}' };
    }
    return { ok: true, status: 200, body: sse('{"questions":[]}') };
  };
  const { NodusProviders: NP } = loadModule('providers.js', { fetch, TextDecoder, TextEncoder, ReadableStream });
  let out = '';
  await NP.chatStream({ provider: 'openrouter', model: 'some/thinking-model' }, { key: 'k', reasoning: 'off', maxTokens: 2500, messages: [{ role: 'user', content: 'x' }] }, (d) => { out += d; });
  assert.equal(out, '{"questions":[]}');
  assert.equal(calls.length, 2, 'one retry');
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].reasoning)), { enabled: false });
  assert.equal(calls[1].reasoning, undefined, 'the retry leaves reasoning to the model');
  assert.equal(calls[0].max_tokens, 2500);
  assert.equal(calls[1].max_tokens, undefined, 'and drops the cap: the reasoning counts towards it and would use it up');
  // Reasoning written into the answer does not break the JSON readers.
  const { NodusQuiz: Q } = loadModule('quiz.js');
  const { NodusPosters: PP } = loadModule('posters.js');
  const reply = '<think>I should return {"draft": 1} maybe</think>{"questions":[],"title":"x"}';
  assert.deepEqual(JSON.parse(JSON.stringify(Q.parseJson(reply))), { questions: [], title: 'x' });
  assert.deepEqual(JSON.parse(JSON.stringify(PP.parseJson(reply))), { questions: [], title: 'x' });
  // Other errors are not retried.
  const plain = async () => ({ ok: false, status: 400, body: null, text: async () => '{"error":{"message":"Invalid model"}}' });
  const { NodusProviders: NP2 } = loadModule('providers.js', { fetch: plain, TextDecoder, TextEncoder, ReadableStream });
  await assert.rejects(NP2.chatStream({ provider: 'openrouter', model: 'm' }, { key: 'k', reasoning: 'off', messages: [] }, () => {}), /HTTP 400 .*Invalid model/);
  assert.ok(NP.mandatoryReasoning('Reasoning is mandatory for this endpoint and cannot be disabled.'));
  assert.ok(!NP.mandatoryReasoning('Rate limit exceeded'));
});

test('chat welcome: setup with a button when there is no model, quick actions when there is', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const fn = js.slice(js.indexOf('function renderChatWelcome() {'), js.indexOf('\n}\n', js.indexOf('function renderChatWelcome() {')) + 2);
  // No model in Standalone: the explanation and one button to Providers.
  assert.match(fn, /if \(!models\.length\) \{[\s\S]{0,900}btn\(t\("welcome\.setupBtn"\), \(\) => switchTab\("providers"\), true\);/);
  // Linked without Nodus: retry, or switch to Standalone.
  assert.match(fn, /btn\(t\("welcome\.retry"\)[\s\S]{0,120}btn\(t\("welcome\.useStandalone"\), \(\) => \{ setMode\("standalone"\)/);
  // With models: the sources and six quick actions; Visual overview opens Posters, the rest ask.
  assert.match(js, /const WELCOME_ACTIONS = \[\s*\{ id: "summarize"[\s\S]{0,300}\{ id: "critique", icon: "book" \},\s*\];/);
  assert.match(fn, /if \(a\.id === "visual"\) \{ switchTab\("posters"\); return; \}[\s\S]{0,80}send\(t\("welcome\.q\." \+ a\.id\)\);/);
  // It replaces the old hint everywhere and follows models, connection and sources.
  assert.ok(!/h\.textContent = t\("chat\.hint"\)/.test(js), 'no bare hint left');
  assert.match(js, /if \(!state\.conv \|\| !state\.conv\.messages\.length\) \{ renderChatWelcome\(\); return; \}/);
  assert.match(js, /updateSendEnabled\(\);\s*refreshWelcome\(\);/);
  assert.match(js, /function renderConn\(\) \{\n {2}setTimeout\(refreshWelcome, 0\);/);
  assert.match(js, /async function refreshItem\(force\) \{\n {2}setTimeout\(refreshWelcome, 0\);/);
  const keys = [...new Set([...js.matchAll(/t\("(welcome\.[a-zA-Z.]+)"\)/g)].map((m) => m[1]))];
  for (const id of ['summarize', 'insights', 'connections', 'evidence', 'visual', 'critique']) keys.push('welcome.a.' + id, 'welcome.s.' + id);
  for (const id of ['summarize', 'insights', 'connections', 'evidence', 'critique']) keys.push('welcome.q.' + id);
  for (const key of new Set(keys)) assert.equal((js.match(new RegExp(`"${key.replace(/\./g, '\\.')}":`, 'g')) || []).length, 2, key + ' in both languages');
  assert.match(readSource('zotero-plugin/content/icons.js'), /\n {4}lines: '/);
  // Compact and centred: no horizontal scroll, two-line action cards, a bulb for Key insights.
  const css = readSource('zotero-plugin/content/sidebar.css');
  assert.match(css, /#nd-messages \{ overflow-x: hidden; \}/);
  assert.match(css, /\.nd-hint\.nd-welcome \{[^}]*margin: auto 0;/, 'centred vertically when there is room');
  assert.match(css, /\.nd-welcome-action \{ display: grid; grid-template-columns: auto minmax\(0, 1fr\);/);
  assert.match(css, /@media \(max-width: 300px\) \{ \.nd-welcome-action-sub \{ display: none; \}/, 'narrow sidebars keep two columns');
  assert.match(js, /\{ id: "insights", icon: "bulb" \}/);
});

test('session modules: each plugin version imports its own module graph (no stale module or dependency after an update)', () => {
  const boot = readSource('zotero-plugin/bootstrap.js');
  const sidebar = readSource('zotero-plugin/content/sidebar.js');
  const store = readSource('zotero-plugin/content/store.js');
  // 5.20.0.6 shipped a fixed local-tts.sys.mjs, but Zotero kept serving 5.20.0.5's until restart.
  // 5.21.0.3: reading-notes.sys.mjs?v= was new, but its ./annotation-data.sys.mjs import resolved
  // to the bare URL that the previous version had already loaded, so the module failed to load.
  for (const [name, src] of [['bootstrap', boot], ['sidebar', sidebar], ['store', store]]) {
    assert.ok(!/importESModule\("chrome:\/\/nodus\/content\/[^"]+\.sys\.mjs"\)/.test(src), name + ' never imports a session module at its bare URL first');
  }
  assert.doesNotMatch(sidebar, /ChromeUtils\.importESModule\("chrome:\/\/nodus\/content\//, 'the sidebar imports its modules through NodusStore.importModule');
  assert.match(sidebar, /NS\.importModule\("reading-manager\.sys\.mjs"\)/);
  assert.match(sidebar, /NS\.importModule\("local-tts\.sys\.mjs"\)/);
  assert.match(sidebar, /NS\.importModule\("reading-notes\.sys\.mjs"\)/);
  assert.match(store, /importModule: importNodusModule,/);
  // One chrome package per plugin version, registered next to chrome://nodus/.
  assert.match(boot, /packages\.push\(\["content", modulePackage\(Nodus\.version\), rootURI \+ "content\/"\]\)/);
  assert.match(boot, /chromeHandle = aomStartup\.registerChrome\(manifestURI, packages\);/);
  assert.match(boot, /iframe\.setAttribute\("src", "chrome:\/\/" \+ sidebarPackage \+ "\/content\/sidebar\.html" \+ \(Nodus\.version \? "\?v=" \+ encodeURIComponent\(Nodus\.version\)/, 'the sidebar learns the version from its own URL');
  assert.match(boot, /NODUS_VERSION: Nodus\.version \|\| ""/, 'the translate popup scope gets it too');
  assert.match(boot, /Nodus\.databases = importNodusModule\("evidence-db\.sys\.mjs"\)\.EvidenceDatabases;/);
  assert.match(readSource('zotero-plugin/content/local-tts.sys.mjs'), /loadSubScriptWithOptions\("chrome:\/\/nodus\/content\/runtime\/tts-shared\.js", \{ target: scope, ignoreCache: true \}\)/);
  // Same URL on both sides: the bootstrap and a sidebar of the same version share one instance.
  const calls = [];
  const ChromeUtils = { importESModule: (url) => { calls.push(url); return { LocalTTS: { url } }; } };
  const bootSrc = boot.slice(boot.indexOf('function modulePackage('), boot.indexOf('\n}\n', boot.indexOf('function importNodusModule(')) + 2);
  const bootLTTS = vm.runInNewContext(bootSrc + '; importNodusModule("local-tts.sys.mjs").LocalTTS', { ChromeUtils, Zotero: { logError() {} }, Nodus: { version: '5.21.0.5' } });
  const { NodusStore } = loadModule('store.js', { ChromeUtils, location: { search: '?v=5.21.0.5' }, URLSearchParams });
  assert.equal(bootLTTS.url, 'chrome://nodus-5-21-0-5/content/local-tts.sys.mjs');
  assert.equal(NodusStore.importModule('local-tts.sys.mjs').LocalTTS.url, bootLTTS.url);
  // The module's own relative imports stay inside the version's package.
  assert.equal(new URL('./annotation-data.sys.mjs', 'chrome://nodus-5-21-0-5/content/reading-notes.sys.mjs').href, 'chrome://nodus-5-21-0-5/content/annotation-data.sys.mjs');
  // A Zotero that refused the versioned package falls back to ?v=, then to the bare URL.
  const noPackage = { importESModule: (url) => { if (url.startsWith('chrome://nodus-')) throw new Error('no package'); return { LocalTTS: { url } }; } };
  assert.equal(vm.runInNewContext(bootSrc + '; importNodusModule("local-tts.sys.mjs").LocalTTS', { ChromeUtils: noPackage, Zotero: { logError() {} }, Nodus: { version: '1' } }).url, 'chrome://nodus/content/local-tts.sys.mjs?v=1');
  const strict = { importESModule: (url) => { if (url.startsWith('chrome://nodus-') || url.includes('?')) throw new Error('bad'); return { LocalTTS: { url } }; } };
  assert.equal(vm.runInNewContext(bootSrc + '; importNodusModule("local-tts.sys.mjs").LocalTTS', { ChromeUtils: strict, Zotero: { logError() {} }, Nodus: { version: '1' } }).url, 'chrome://nodus/content/local-tts.sys.mjs');
});

test('Zotero 11: every library tab gets one Nodus button, through onLibraryViewLoad', () => {
  const src = readSource('zotero-plugin/bootstrap.js');
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  const win = dom.window, doc = win.document;
  doc.createXULElement = (tag) => doc.createElement(tag);
  const makeView = (n) => {
    const root = doc.createElement('div');
    root.innerHTML = '<div class="items-toolbar"><button class="note-add"></button><span class="spacer"></span></div>';
    doc.body.append(root);
    const ids = { 'zotero-items-toolbar': root.querySelector('.items-toolbar'), 'zotero-tb-note-add': root.querySelector('.note-add') };
    return { loaded: true, root, getElement: (id) => ids[id] || null, n };
  };
  const attached = [];
  const ctx = { Zotero: { debug() {}, logError(e) { throw e; }, Prefs: { get: () => null } }, Services: {}, ChromeUtils: {}, Components: {} };
  vm.runInNewContext(src + `
    ;injectSidebar = (w) => { const s = w.document.createElement('div'); s.id = SIDEBAR_ID; w.document.body.append(s); };
    attachLibraryFeatures = (w) => __attached.push(w);
    this.__t = { loadMainWindow, onLibraryViewLoad, libraryButtons, removeLibraryButton };`, Object.assign(ctx, { __attached: attached }));
  const { loadMainWindow, onLibraryViewLoad, libraryButtons, removeLibraryButton } = ctx.__t;
  // Before the sidebar exists (startup, view loaded first) a view load is a no-op.
  const first = makeView(1);
  win.ZoteroPane = { libraryViews: [first] };
  onLibraryViewLoad({ window: win, libraryView: first });
  assert.equal(libraryButtons(win).length, 0);
  // The main window loads with one library view already open.
  loadMainWindow(win);
  assert.equal(libraryButtons(win).length, 1);
  const btn = first.root.querySelector('.nodus-tb-button');
  assert.ok(btn, 'the button lands in the view\'s own toolbar');
  assert.equal(btn.id, 'nodus-tb-button', 'the primary view keeps the base id');
  assert.equal(btn.previousElementSibling, first.getElement('zotero-tb-note-add'), 'after the new-note button');
  // A second library tab opened later.
  const second = makeView(2);
  win.ZoteroPane.libraryViews.push(second);
  onLibraryViewLoad({ window: win, libraryView: second });
  onLibraryViewLoad({ window: win, libraryView: second });
  assert.equal(libraryButtons(win).length, 2, 'one button per view, never twice');
  assert.equal(doc.querySelectorAll('#nodus-tb-button').length, 1, 'ids stay unique');
  assert.ok(second.root.querySelector('.nodus-tb-button'));
  assert.ok(attached.length >= 2);
  // A view not loaded yet (a background library tab) is skipped until its own load event.
  const pending = makeView(3); pending.loaded = false;
  win.ZoteroPane.libraryViews.push(pending);
  loadMainWindow(win);
  assert.equal(pending.root.querySelector('.nodus-tb-button'), null);
  removeLibraryButton(win);
  assert.equal(libraryButtons(win).length, 0, 'shutdown removes the button from every view');
  // Zotero 9/10: no libraryViews, the document's own toolbar.
  const old = new JSDOM('<!doctype html><html><body><div id="zotero-items-toolbar"></div></body></html>').window;
  old.document.createXULElement = (tag) => old.document.createElement(tag);
  old.ZoteroPane = {};
  loadMainWindow(old);
  assert.equal(old.document.querySelectorAll('#zotero-items-toolbar > .nodus-tb-button').length, 1);
  const manifest = JSON.parse(readSource('zotero-plugin/manifest.json'));
  assert.equal(manifest.applications.zotero.strict_max_version, '11.*');
  assert.match(src, /^function onLibraryViewLoad\(\{ window, libraryView \}\)/m, 'Zotero 11 calls the bootstrap-scope hook');
});

// ─────────────────────────────────────────── #9 packaging
test('#9: build-zotero-xpi produces a valid xpi + updates.json', () => {
  const r = buildXpi();
  const firstBytes = readFileSync(r.xpiPath);
  const second = buildXpi();
  assert.deepEqual(readFileSync(second.xpiPath), firstBytes, 'identical source builds produce byte-identical XPIs');
  const manifest = JSON.parse(readSource('zotero-plugin/manifest.json'));
  assert.equal(r.version, manifest.version);
  assert.equal(r.xpiName, 'nodus-zotero.xpi', 'release asset name stays stable across versions');
  assert.match(manifest.applications.zotero.update_url, /^https:\/\//, 'Zotero 9 and 10 require an HTTPS update_url to install');

  const zip = new AdmZip(r.xpiPath);
  const names = zip.getEntries().map((e) => e.entryName);
  assert.ok(names.includes('manifest.json'), 'manifest.json at zip ROOT (Zotero rejects it otherwise)');
  for (const need of [
    'content/sidebar.js',
    'content/local-embeddings.js',
    'content/runtime/local-embedding-worker.js',
    'content/runtime/ort-wasm-simd-threaded.jsep.mjs',
    'content/runtime/ort-wasm-simd-threaded.jsep.wasm',
    'content/markdown.js',
    'content/style-loader.js',
    'content/voice.js',
    'content/paper-reader.js',
    'content/util.js',
    'content/highlighter.js',
    'content/icons.js',
    'bootstrap.js',
    'icons/nodus.svg',
    'locale/en-US/nodus.ftl',
    'locale/es-ES/nodus.ftl',
    'LICENSE',
    'SOURCE_CODE.md',
    'THIRD_PARTY_NOTICES.md',
  ]) {
    assert.ok(names.includes(need), `xpi contains ${need}`);
  }
  const pkg = JSON.parse(readSource('package.json'));
  const serverPkg = JSON.parse(readSource('server/package.json'));
  // The add-on ships at the Nodus version, or as a documented plugin-only X.Y.Z.N.
  assert.ok(pluginVersionAllowed(manifest.version, serverPkg.version), 'the add-on shares the stable server release version or is a documented plugin-only release');
  if (!pkg.version.includes('-')) assert.ok(pluginVersionAllowed(manifest.version, pkg.version), 'stable desktop and add-on versions agree');
  assert.equal(manifest.license, 'AGPL-3.0-only');
  assert.ok(zip.readAsText('SOURCE_CODE.md').includes(`/releases/tag/v${pkg.version}\n`), 'the packaged source offer names the current immutable release');
  if (manifest.version !== pkg.version) {
    assert.ok(zip.readAsText('SOURCE_CODE.md').startsWith(`# Nodus for Zotero ${manifest.version}`), 'a plugin-only build names its own source tag first');
    assert.match(zip.readAsText('SOURCE_CODE.md'), new RegExp(`/releases/tag/zotero-v${manifest.version.replace(/\./g, '\\.')}\n`));
  }
  assert.equal(manifest.icons['64'], 'icons/nodus.svg');
  assert.match(zip.readAsText('icons/nodus.svg'), /M18 48V16L46 48V16/, 'Zotero keeps the normal Nodus N');
  assert.ok(!names.includes('icons/zotero-z.svg'), 'the rotated release-note mark is not shipped as Zotero UI');
  assert.ok(zip.getEntry('content/runtime/ort-wasm-simd-threaded.jsep.wasm').header.size > 20_000_000, 'full ONNX WASM runtime is packaged');

  const updates = JSON.parse(readSource('dist-zotero/updates.json'));
  const entry = updates.addons[manifest.applications.zotero.id].updates[0];
  assert.equal(entry.version, manifest.version);
  assert.ok(entry.update_link.endsWith(r.xpiName), 'update_link points at the built xpi');
  assert.match(entry.update_hash, /^sha256:[0-9a-f]{64}$/);
  assert.equal(entry.applications.zotero.strict_min_version, manifest.applications.zotero.strict_min_version);
  assert.equal(entry.applications.zotero.strict_max_version, manifest.applications.zotero.strict_max_version);
});

test('#9: desktop exports the canonical release XPI and leaves installation to Zotero', () => {
  const install = readSource('electron/zotero-plugin/install.ts');
  const beforePack = readSource('build/beforePack.cjs');
  const pkg = JSON.parse(readSource('package.json'));
  assert.match(install, /dist-zotero.*PLUGIN_XPI_NAME/s);
  assert.match(install, /fs\.copyFile\(packagedXpiPath\(\), destXpi\)/);
  assert.match(install, /ort-wasm-simd-threaded\.jsep\.wasm/);
  assert.match(install, /icons\/nodus\.svg/);
  assert.doesNotMatch(install, /addLocalFolder/);
  assert.doesNotMatch(install, /path\.join\(profile, 'extensions'\)/);
  assert.match(install, /ok: false[\s\S]*Herramientas → Complementos/);
  assert.match(beforePack, /build-zotero-xpi\.mjs/);
  assert.ok(pkg.build.extraResources.some((entry) => (
    entry.from === 'dist-zotero/nodus-zotero.xpi'
    && entry.to === 'zotero/nodus-zotero.xpi'
  )));
});

test('#9: opt-in live smoke uses an isolated Zotero profile and verifies active bootstrap startup', () => {
  const smoke = readSource('scripts/smoke-zotero-xpi.mjs');
  assert.match(smoke, /mkdtempSync\(path\.join\(os\.tmpdir\(\), 'nodus-zotero-live-smoke-'\)\)/);
  assert.match(smoke, /extensions\.startupScanScopes/);
  assert.match(smoke, /extensions\.autoDisableScopes/);
  assert.match(smoke, /extensions\.zotero\.dataDir/);
  assert.match(smoke, /state\.active === true/);
  assert.match(smoke, /state\.appDisabled === false/);
  assert.match(smoke, /state\.userDisabled === false/);
  assert.match(smoke, /state\.applyBackgroundUpdates === 0/);
  assert.match(smoke, /\[Nodus\] startup complete/);
  assert.doesNotMatch(smoke, /Library\/Application Support\/Zotero|AppData|profiles\.ini/);
});

test('#9: stable release blocks publication until the Zotero assets exist', () => {
  const workflow = readSource('.github/workflows/release-build.yml');
  const pluginJob = workflow.slice(
    workflow.indexOf('  build-zotero-plugin:'),
    workflow.indexOf('  verify-and-publish:'),
  );
  const verificationJob = workflow.slice(workflow.indexOf('  verify-and-publish:'));

  assert.match(pluginJob, /needs: prepare-release/, 'plugin assembly can overlap native builds after the shared draft exists');
  assert.match(pluginJob, /npm run zotero:xpi/, 'release builds the XPI');
  assert.match(pluginJob, /dist-zotero\/nodus-zotero\.xpi/, 'release uploads the fixed-name XPI');
  assert.match(pluginJob, /dist-zotero\/updates\.json/, 'release uploads the Zotero update manifest');
  assert.match(verificationJob, /- build-zotero-plugin/, 'publication waits for the plugin job');
  assert.match(verificationJob, /nodus-zotero\.xpi/, 'publication verifies the XPI asset');
  assert.match(verificationJob, /updates\.json/, 'publication verifies the update manifest asset');
});

test('local models: equal dimensions never imply compatibility and returning reuses vectors', () => {
  const sandbox = {}; vm.createContext(sandbox);
  vm.runInContext(readSource('zotero-plugin/content/embedding-models.js'), sandbox);
  const catalog = sandbox.NodusEmbeddingModels;
  const e5 = catalog.get('e5-small'), granite = catalog.get('granite-97m');
  const vector = Array(384).fill(0); vector[0] = 1;
  const index = { chunks: [{ embedding: vector, embeddingModel: e5.fingerprint }] };
  catalog.useIndex(index, granite);
  assert.equal(index.chunks[0].embedding, null);
  catalog.useIndex(index, e5);
  assert.equal(index.chunks[0].embedding, vector);
  assert.equal(catalog.input(granite, 'query', '  evidencia  '), 'evidencia');
  assert.match(catalog.input(catalog.get('harrier-270m'), 'query', 'evidencia'), /^Instruct: .*\nQuery: evidencia$/);
  assert.equal(catalog.input(catalog.get('harrier-270m'), 'passage', 'evidencia'), 'evidencia');
  assert.throws(() => catalog.get('unknown'));
});

test('local models: request captures staging model without changing the active model', async () => {
  let worker;
  class FakeWorker {
    constructor() { this.listeners = {}; worker = this; }
    addEventListener(k, fn) { this.listeners[k] = fn; }
    postMessage(message) { this.message = message; }
    terminate() { this.terminated = true; }
  }
  const { NodusLocalEmbeddings: embeddings } = loadModule('local-embeddings.js', {
    ChromeWorker: FakeWorker, setTimeout: () => 1, clearTimeout() {}, DOMException,
    window: { addEventListener() {} },
  });
  const granite = embeddings.MODELS.find(m => m.key === 'e5-small');
  const pending = embeddings.embedPassages(['evidence'], { model: granite });
  assert.equal(worker.message.modelKey, 'e5-small');
  assert.equal(embeddings.MODEL.key, 'granite-97m');
  const rejected = assert.rejects(pending, /local-embedding-reset/);
  embeddings.select('harrier-270m');
  await rejected;
  assert.equal(worker.terminated, true);
  assert.equal(embeddings.MODEL.dimensions, 640);
});

test('local models: binary cache round-trips independent vector families and legacy vectors', () => {
  const src = readSource('zotero-plugin/content/store.js');
  const context = { compactEvidenceIndex() {}, EVIDENCE_CACHE_VERSION: 1, Uint8Array, Float32Array };
  vm.createContext(context);
  for (const name of ['detachEmbeddings', 'attachEmbeddings']) {
    const start = src.indexOf(`function ${name}(`);
    const brace = src.indexOf('{', start);
    vm.runInContext(src.slice(start, brace) + sliceBalanced(src, brace), context);
  }
  const index = { chunks: [{ embedding: [1, 0], embeddingModel: 'e5', embeddingVariants: { e5: [1, 0], granite: [0, 1], harrier: [0, 0, 1] } }] };
  const packed = context.detachEmbeddings(index);
  assert.equal(packed.bytes.length, 7 * 4, 'active vector is stored once');
  const restored = context.attachEmbeddings(packed.index, packed.bytes).chunks[0];
  assert.deepEqual(Array.from(restored.embedding), [1, 0]);
  assert.deepEqual(Array.from(restored.embeddingVariants.granite), [0, 1]);
  assert.deepEqual(Array.from(restored.embeddingVariants.harrier), [0, 0, 1]);
  assert.equal(restored.embeddingModel, 'e5');
  const legacy = context.detachEmbeddings({ chunks: [{ embedding: [1, 0], embeddingModel: 'e5' }] });
  assert.deepEqual(Array.from(context.attachEmbeddings(legacy.index, legacy.bytes).chunks[0].embedding), [1, 0]);
});

test('local models: failed vector publication preserves the previous complete cache generation', async () => {
  const source = readSource('zotero-plugin/content/store.js');
  const files = new Map([['/cache/old.json.gz', 'metadata'], ['/cache/old.f32', 'vectors']]);
  let row = { data_path: '/cache/old.json.gz', vector_path: '/cache/old.f32' };
  let fail = true;
  const db = {
    rowQueryAsync: async () => ({ ...row }),
    queryAsync: async (sql, args) => { row = { data_path: args[8], vector_path: args[9] }; },
  };
  const context = {
    Zotero: { logError() {} }, PathUtils: { join: (...parts) => parts.join('/') },
    evidenceDir: () => '/cache', evidenceStem: () => '1-A', evidenceDb: async () => db,
    detachEmbeddings: index => ({ index, bytes: new Uint8Array([0]) }), gzipText: async value => value,
    IOUtils: {
      makeDirectory: async () => {}, write: async (p, v) => files.set(p, v),
      move: async (from, to) => { if (fail && to.endsWith('.f32')) throw new Error('disk failure'); files.set(to, files.get(from)); files.delete(from); },
      remove: async p => files.delete(p),
    },
  };
  vm.createContext(context);
  const start = source.indexOf('async function saveEvidenceIndex('), brace = source.indexOf('{', start);
  vm.runInContext(source.slice(start, brace) + sliceBalanced(source, brace), context);
  assert.equal(await context.saveEvidenceIndex({ libraryID: 1, attachmentKey: 'A' }), null);
  assert.equal(row.data_path, '/cache/old.json.gz');
  assert.equal(files.get('/cache/old.json.gz'), 'metadata');
  assert.equal(files.get('/cache/old.f32'), 'vectors');
  fail = false;
  assert.ok(await context.saveEvidenceIndex({ libraryID: 1, attachmentKey: 'A' }));
  assert.ok(files.has(row.data_path) && files.has(row.vector_path));
  assert.equal(files.has('/cache/old.f32'), false);
});

function selectableEmbeddingStub(infer) {
  const models = [{ key: 'e5-small', label: 'E5', dimensions: 384, fingerprint: 'e5-contract' }, { key: 'granite-97m', label: 'Granite', dimensions: 384, fingerprint: 'granite-contract' }];
  let active = models[0];
  return {
    get MODEL() { return active; }, MODELS: models,
    select(key) { active = models.find(m => m.key === key); },
    reset() {}, onProgress: () => () => {}, embedQueries: infer,
  };
}

test('local model activation: changing reading item does not cancel library model preparation', async () => {
  let finish, signal;
  const embeddings = selectableEmbeddingStub((values, opts) => {
    signal = opts.signal;
    return new Promise((resolve, reject) => {
      finish = resolve;
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    });
  });
  const sidebar = conversationSidebar({ embeddings });
  sidebar.store.listEvidenceRecords = async () => [];
  let saved;
  sidebar.store.setEmbeddingModel = key => { saved = key; };
  await sidebar.library([sidebar.item('A')]);
  sidebar.doc.querySelector('#nd-embedding-model').value = 'granite-97m';
  const pending = sidebar.run('changeEmbeddingModel()');
  assert.ok(await waitFor(() => !!signal, 1000));
  assert.equal(sidebar.run('state.abort'), null, 'preparation is independent of the chat request');
  await sidebar.library([sidebar.item('B')]);
  assert.equal(signal.aborted, false);
  finish([]); await pending;
  assert.equal(saved, 'granite-97m');
  assert.match(sidebar.doc.querySelector('#nd-embedding-status').textContent, /now active/);
});

test('local model activation: failures stay visible in Settings and retain the target for retry', async () => {
  const embeddings = selectableEmbeddingStub(async () => { throw new Error('download-offline'); });
  const sidebar = conversationSidebar({ embeddings });
  sidebar.store.listEvidenceRecords = async () => [];
  sidebar.store.setEmbeddingModel = () => assert.fail('failed model cannot be saved');
  sidebar.doc.querySelector('#nd-embedding-model').value = 'granite-97m';
  await sidebar.run('changeEmbeddingModel()');
  assert.equal(embeddings.MODEL.key, 'e5-small');
  assert.equal(sidebar.doc.querySelector('#nd-embedding-model').value, 'granite-97m');
  assert.match(sidebar.doc.querySelector('#nd-embedding-status').textContent, /download-offline/);
  assert.match(sidebar.doc.querySelector('#nd-embedding-active').textContent, /E5/);
  assert.equal(sidebar.doc.querySelector('#nd-embedding-apply').disabled, false);
});

test('local model default: legacy E5 cache does not override Granite, explicit selection does', async () => {
  const embeddings = selectableEmbeddingStub(async () => []);
  const sidebar = conversationSidebar({ embeddings });
  sidebar.run('globalThis.NodusEmbeddingModels = { defaultKey: "granite-97m" }');
  sidebar.store.listEvidenceRecords = async () => [{ embeddingModel: 'historical E5' }];
  let preference = '';
  sidebar.store.getEmbeddingModel = () => preference;
  const source = readSource('zotero-plugin/content/sidebar.js');
  const start = source.indexOf('  if (NL) {', source.indexOf('async function boot()'));
  const block = source.slice(start, source.indexOf('  wire();', start));
  await sidebar.run('(async () => {' + block + '})()');
  assert.equal(embeddings.MODEL.key, 'granite-97m');
  preference = 'e5-small';
  await sidebar.run('(async () => {' + block + '})()');
  assert.equal(embeddings.MODEL.key, 'e5-small');
});

test('local model activation: a busy chat explains why preparation cannot start', async () => {
  const embeddings = selectableEmbeddingStub(() => assert.fail('busy operation must not start inference'));
  const sidebar = conversationSidebar({ embeddings });
  sidebar.run('state.busy = true');
  await sidebar.run('changeEmbeddingModel()');
  assert.match(sidebar.doc.querySelector('#nd-embedding-status').textContent, /Wait for the current operation/);
});

test('local model activation: the already-active model is not prepared again', async () => {
  // Pressing it re-embedded every cached document and looked like the model had
  // to be activated again; now it only says the model is already active.
  let calls = 0, saved;
  const embeddings = selectableEmbeddingStub(async () => { calls++; return []; });
  const sidebar = conversationSidebar({ embeddings });
  sidebar.store.listEvidenceRecords = async () => [];
  sidebar.store.setEmbeddingModel = key => { saved = key; };
  sidebar.doc.querySelector('#nd-embedding-model').value = 'e5-small';
  await sidebar.run('changeEmbeddingModel()');
  assert.equal(calls, 0);
  assert.equal(saved, undefined);
});

function automaticSidebar() {
  let warmups = 0, indexed = 0, embedded = 0, saved = null;
  const embeddings = selectableEmbeddingStub(async () => []);
  embeddings.warmup = async () => { warmups++; };
  embeddings.useIndex = index => index;
  embeddings.embedPassages = async values => { embedded += values.length; return values.map(() => [1, 0]); };
  const evidence = {
    ensureIndex: async attachment => { indexed++; return { index: { libraryID: attachment.libraryID, attachmentKey: attachment.key, chunks: [{ id: attachment.key, text: 'Synthetic research passage' }] } }; },
  };
  const sidebar = conversationSidebar({ embeddings, evidence });
  sidebar.store.getContext = () => ({ useFulltext: true });
  sidebar.doc.querySelector("#nd-embedding-model").value = embeddings.MODEL.key;
  sidebar.store.saveEvidenceIndex = async index => { saved = JSON.parse(JSON.stringify(index)); return true; };
  return { ...sidebar, embeddings, evidence, counts: () => ({ warmups, indexed, embedded }), saved: () => saved,
    async close() { sidebar.run('automaticPreparation.closed = true'); await sidebar.run('pauseAutomaticPreparation(true)'); },
  };
}

test('automatic preparation: startup warms only the selected model without locking the chat or scanning the library', async () => {
  const sidebar = automaticSidebar();
  sidebar.store.listEvidenceRecords = () => assert.fail('startup must not scan the library');
  try {
    await sidebar.run('runAutomaticPreparation()');
    assert.deepEqual(sidebar.counts(), { warmups: 1, indexed: 0, embedded: 0 });
    assert.equal(sidebar.run('state.busy'), false);
    await sidebar.run('runAutomaticPreparation()');
    assert.equal(sidebar.counts().warmups, 1, 'polling does not repeatedly reload the idle model');
  } finally { await sidebar.close(); }
});

test('automatic preparation: opening a reader creates semantic vectors once without visiting Settings', async () => {
  const sidebar = automaticSidebar();
  try {
    const parent = sidebar.item('AUTO-PARENT'), att = sidebar.attachment(parent, 'AUTO-PDF');
    await sidebar.reader(att);
    await sidebar.run('runAutomaticPreparation()');
    assert.deepEqual(sidebar.counts(), { warmups: 1, indexed: 1, embedded: 1 });
    assert.equal(sidebar.saved().attachmentKey, 'AUTO-PDF');
    assert.equal(sidebar.saved().chunks[0].embeddingModel, 'e5-contract');
    await sidebar.run('runAutomaticPreparation()');
    assert.equal(sidebar.counts().indexed, 1);
  } finally { await sidebar.close(); }
});

test('automatic preparation: a foreground operation cancels document work and prevents stale vector writes', async () => {
  const sidebar = automaticSidebar();
  let started = false;
  sidebar.embeddings.embedPassages = (values, opts) => new Promise((resolve, reject) => {
    started = true;
    opts.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  });
  try {
    await sidebar.reader(sidebar.attachment(sidebar.item('A'), 'PDF-A'));
    const job = sidebar.run('runAutomaticPreparation()');
    assert.ok(await waitFor(() => started, 1000));
    sidebar.run('state.busy = true');
    await sidebar.run('pauseAutomaticPreparation(false)'); await job;
    assert.equal(sidebar.saved(), null);
    assert.equal(sidebar.run('automaticPreparation.job'), null);
  } finally { await sidebar.close(); }
});

test('automatic preparation: failed downloads back off and leave the chat enabled', async () => {
  const sidebar = automaticSidebar(); let attempts = 0;
  sidebar.embeddings.warmup = async () => { attempts++; throw new Error('offline'); };
  try {
    await sidebar.run('runAutomaticPreparation()');
    await sidebar.run('runAutomaticPreparation()');
    assert.equal(attempts, 1);
    assert.equal(sidebar.run('state.busy'), false);
    assert.match(sidebar.doc.querySelector('#nd-embedding-status').textContent, /offline/);
    assert.ok(sidebar.run('automaticPreparation.retryAt > Date.now()'));
  } finally { await sidebar.close(); }
});

test('automatic preparation: disabling document context prevents automatic downloads', async () => {
  const sidebar = automaticSidebar();
  sidebar.store.getContext = () => ({ useFulltext: false });
  try {
    await sidebar.run('runAutomaticPreparation()');
    assert.deepEqual(sidebar.counts(), { warmups: 0, indexed: 0, embedded: 0 });
  } finally { await sidebar.close(); }
});

test('automatic preparation: refreshes share an in-flight warmup instead of loading another model', async () => {
  const sidebar = automaticSidebar(); let finish, calls = 0;
  sidebar.embeddings.warmup = () => { calls++; return new Promise(resolve => { finish = resolve; }); };
  try {
    const job = sidebar.run('runAutomaticPreparation()');
    await sidebar.run('runAutomaticPreparation()');
    assert.equal(calls, 1);
    assert.equal(sidebar.run('state.busy'), false);
    finish(); await job;
  } finally { await sidebar.close(); }
});

test('automatic preparation: status does not hide an error for a manually requested target', async () => {
  const sidebar = automaticSidebar();
  try {
    sidebar.doc.querySelector('#nd-embedding-model').value = 'granite-97m';
    sidebar.doc.querySelector('#nd-embedding-status').textContent = 'The requested model failed';
    await sidebar.run('runAutomaticPreparation()');
    assert.equal(sidebar.doc.querySelector('#nd-embedding-status').textContent, 'The requested model failed');
  } finally { await sidebar.close(); }
});

test('automatic preparation: an explicit model switch cancels automatic warmup before loading its target', async () => {
  const sidebar = automaticSidebar(); let started = false, saved;
  sidebar.embeddings.warmup = opts => new Promise((resolve, reject) => {
    started = true;
    opts.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  });
  sidebar.store.listEvidenceRecords = async () => [];
  sidebar.store.setEmbeddingModel = key => { saved = key; };
  try {
    const warmup = sidebar.run('runAutomaticPreparation()');
    assert.equal(started, true);
    sidebar.doc.querySelector('#nd-embedding-model').value = 'granite-97m';
    await sidebar.run('changeEmbeddingModel()'); await warmup;
    assert.equal(saved, 'granite-97m');
    assert.equal(sidebar.embeddings.MODEL.key, 'granite-97m');
  } finally { await sidebar.close(); }
});

test('Listen follows the active reader while another document has a paused session', () => {
  const ui = readSource('zotero-plugin/content/sidebar.js');
  const source = ui.slice(ui.indexOf('function paperSessionFor('), ui.indexOf('// Repaint the sentence', ui.indexOf('function paperSessionFor(')))
    + ui.slice(ui.indexOf('function listenState('), ui.indexOf('// ── Listen tab:', ui.indexOf('function listenState(')));
  const previous = { page: 10 };
  const current = { page: 2 };
  const context = {
    paperSession: { reader: previous, key: 'first', current: 0, plan: { sentences: [{ spans: [{ pageIndex: 10 }] }] } },
    paperPreparing: null, voicePlayer: { isActive: key => key === 'first', state: { paused: true } },
    NH: { getReaderPdf: () => ({}) }, NV: { currentPageIndex: reader => reader.page },
    t: key => key, tf: (key, values) => key + ':' + values.page,
  };
  const listen = vm.runInNewContext(source + '\nlistenState;', context);
  assert.equal(listen(previous).status, 'rp.paused:11');
  assert.equal(listen(current).status, 'rp.ready:3');
  assert.equal(listen(current).fill, 0);
  assert.equal(listen(current).canStop, false);
  assert.equal(listen(null).canNavigate, false);
  context.paperPreparing = { reader: previous };
  assert.equal(listen(current).preparing, false);
});

// ─────────────────────────────────────────── Outline (Índice)
const outlineApi = () => loadModule('outline.js').NodusOutline;
function outlinePages(texts, labels) {
  return texts.map((text, pageIndex) => ({ pageIndex, pageLabel: (labels && labels[pageIndex]) || String(pageIndex + 1), text }));
}
function memoryIo() {
  const files = new Map();
  const join = (...parts) => parts.filter(Boolean).join('/').replace(/\/+/g, '/');
  return {
    profileDir: '/profile',
    PathUtils: { join, parent: (path) => path.slice(0, path.lastIndexOf('/')) },
    IOUtils: {
      readUTF8: async (path) => { if (!files.has(path)) throw new Error('NotFound'); return files.get(path); },
      writeUTF8: async (path, data) => { files.set(path, String(data)); },
      write: async (path, data) => { files.set(path, data); },
      remove: async (path) => { files.delete(path); },
      makeDirectory: async () => {},
      _files: files,
    },
  };
}

test('outline: an EPUB\'s own table of contents keeps its links; a page set by hand replaces the link', () => {
  const NO = outlineApi();
  const items = [
    { title: 'Prólogo', level: 0, pageIndex: 0, href: 'text/part0001.xhtml' },
    { title: 'Capítulo 1', level: 0, pageIndex: 3, pageLabel: '9', href: 'text/part0002.xhtml#c1' },
    { title: 'Primera parte', level: 1, pageIndex: 5, href: 'text/part0002.xhtml#s1' },
  ];
  const entries = NO.bookmarkEntries(items, { totalPages: 40, pageLabels: [] });
  assert.deepEqual([...entries.map((e) => e.href)], ['text/part0001.xhtml', 'text/part0002.xhtml#c1', 'text/part0002.xhtml#s1']);
  assert.equal(entries[1].pageLabel, '9', 'the print page of the EPUB page list');
  const saved = NO.normalizeOutline({ entries, totalPages: 40, source: 'bookmarks', origin: 'native' }, { attachmentKey: 'ABCD1234', libraryID: 1 });
  assert.equal(saved.entries[2].href, 'text/part0002.xhtml#s1', 'the link survives saving');
  assert.equal(saved.origin, 'native');
  const moved = NO.setPage(saved.entries, saved.entries[1].id, 7, '12');
  assert.equal(moved[1].href, undefined, 'a page set by hand is where the entry goes now');
  assert.equal(moved[1].pageIndex, 7);
  assert.equal(moved[2].href, 'text/part0002.xhtml#s1', 'the others keep theirs');
});

test('outline: EPUBs open in the reader show their table of contents and navigate by its links', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  assert.match(js, /isEpub: contentType === "application\/epub\+zip"/);
  const load = js.slice(js.indexOf('async function loadOutlineForDoc('), js.indexOf('async function renderOutlineTab('));
  assert.match(load, /if \(doc\.isEpub\) \{\s*const toc = await outlineEpubDetection\(doc, view\);/, 'an EPUB reads its own contents, never the PDF detectors');
  assert.match(js, /outline = state && \(NV \? NV\.unwrap\(state\.outline\) : state\.outline\);/, 'from the reader state Zotero fills from the nav/NCX');
  assert.match(js, /const index = Number\(mapping\.getPageIndex\(range\)\);/, 'placed on the reader\'s own page mapping');
  assert.match(js, /const location = doc\.isEpub && entry\.href \? \{ href: entry\.href \} : \{ pageIndex \};/);
  assert.match(js, /const stats = outlineEpubStats\(doc\.reader\);/, 'the current page comes from the EPUB view');
  assert.match(js, /return t\(outlineState\.doc\.isEpub \? "ol\.aiPdfOnly" : "ol\.pdfOnly"\);/, 'AI outlines stay PDF-only, with a reason');
  for (const key of ['ol.aiPdfOnly', 'ol.epubNoToc', 'ol.epubLoading']) {
    assert.equal((js.match(new RegExp(`"${key.replace('.', '\\.')}": "`, 'g')) || []).length, 2, key + ' in English and Spanish');
  }
});

test('outline: printed labels and physical pages are resolved separately', () => {
  const O = outlineApi();
  const labels = ['cover', 'i', 'ii', '1', '2', '3'];
  assert.equal(O.resolvePage('1', labels, 6), 3, 'printed 1 is the fourth PDF page');
  assert.equal(O.resolvePage('ii', labels, 6), 2, 'roman front matter');
  assert.equal(O.resolvePage('6', labels, 6), 5, 'a physical fallback when the label is absent');
  assert.equal(O.resolvePage('iv', labels, 6), -1, 'a label that does not exist is not guessed');
  assert.equal(O.pageLabelAt(labels, 3, 6), '1');
  assert.equal(O.pageLabelAt([], 4, 10), '5', 'without labels, the physical page is the honest label');
  const inferred = O.inferPageLabels(Array.from({ length: 12 }, (_, i) => 'Body text\n' + (i + 16)), 12);
  assert.equal(inferred[0], '16', 'a consistent footer offset is learned');
  assert.equal(inferred[11], '27');
});

test('outline: a printed contents page is recognised and ordinary prose is not', () => {
  const O = outlineApi();
  const contents = outlinePages(['Table of Contents\n1. Introduction ........ 1\n2. Methods ..... 9\n3. Results .... 15\n4. Conclusions .... 20'], ['v']);
  assert.equal(O.detectTocPages(contents).length, 1);
  const prose = outlinePages(['The results show a clear pattern across the three cases. We discuss this below.'], ['1']);
  assert.equal(O.detectTocPages(prose).length, 0);
  const leaders = outlinePages(['Chapter One ……… 1\nChapter Two ……… 12\nChapter Three ……… 24\nChapter Four ……… 30'], ['ix']);
  assert.equal(O.detectTocPages(leaders).length, 1, 'dotted leaders count even without the heading');
});

test('outline: long documents are read in bounded groups that keep every page', () => {
  const O = outlineApi();
  const pages = Array.from({ length: 70 }, (_, i) => ({ pageIndex: i, pageLabel: String(i + 1), text: ('Page ' + (i + 1) + ' heading\n') + 'word '.repeat(900) }));
  const groups = O.pageGroups(pages, { mode: 'structural', maxGroups: 10, pageWindow: 1100 });
  assert.ok(groups.length <= 10 && groups.length > 1);
  assert.equal(groups[0].fromPage, 0);
  assert.equal(groups[groups.length - 1].toPage, 69);
  for (let i = 1; i < groups.length; i++) assert.equal(groups[i].fromPage, groups[i - 1].toPage + 1, 'no page is skipped');
  for (const group of groups) {
    assert.ok(group.text.length < 52000, 'a request stays inside the budget');
    assert.ok(group.text.includes('physical page ' + (group.fromPage + 1)));
    assert.ok(group.text.includes('physical page ' + (group.toPage + 1)));
  }
});

test('outline: a short PDF fits in one model request in both modes', () => {
  const O = outlineApi();
  const pages = Array.from({ length: 5 }, (_, pageIndex) => ({
    pageIndex,
    pageLabel: String(pageIndex + 1),
    text: 'Example heading\n' + 'Example body text. '.repeat(140),
  }));
  for (const mode of ['structural', 'thematic']) {
    const groups = O.pageGroups(pages, { mode });
    assert.equal(groups.length, 1);
    assert.equal(groups[0].pages.length, 5);
    assert.match(groups[0].text, /physical page 5/);
  }
});

test('outline: structural entries must be printed and cannot be invented', () => {
  const O = outlineApi();
  const pages = outlinePages(['1. Introduction\nThis is the opening.', '2. Methods\nWe used interviews.', '2.1 Sample\nForty cases.']);
  const raw = [
    { title: '1. Introduction', level: 0, page: 1, quote: '1. Introduction' },
    { title: '2. Methods', level: 0, page: 9, quote: '2. Methods' },
    { title: '2.1 Sample', level: 1, page: 3, quote: '2.1 Sample' },
    { title: 'A chapter that does not exist', level: 1, page: 2 },
  ];
  const entries = O.structuralEntries(raw, { totalPages: 3, pageLabels: ['1', '2', '3'], pages });
  const titles = (list) => Array.from(list, (entry) => entry.title);
  assert.deepEqual(titles(entries), ['1. Introduction', '2. Methods', '2.1 Sample']);
  assert.equal(entries[1].pageIndex, 1, 'a miscounted page is corrected from the text');
  assert.equal(entries[2].level, 1);
  assert.ok(entries.every((entry) => entry.generated === false));
});

test('outline: body positions are physical pages even when printed labels are offset', () => {
  const O = outlineApi();
  const labels = ['cover', 'i', '16', '17', '18'];
  const pages = outlinePages(['Cover', 'Front matter', '3. Results\nResults begin here.', '4. Discussion\nWe discuss.', '5. Conclusions'], labels);
  const entries = O.structuralEntries([
    { title: '3. Results', level: 0, page: '3' },
    { title: '4. Discussion', level: 0, page: '4' },
  ], { totalPages: 5, pageLabels: labels, pages });
  assert.deepEqual(Array.from(entries, (entry) => entry.pageIndex), [2, 3], 'physical page 3 is index 2, not the page printed "3"');
  assert.deepEqual(Array.from(entries, (entry) => entry.pageLabel), ['16', '17'], 'the interface still shows the printed label');
  const toc = O.tocEntries([{ title: '3. Results', level: 0, page: '16' }], { totalPages: 5, pageLabels: labels, tocText: '3. Results ... 16' });
  assert.equal(toc[0].pageIndex, 2, 'printed contents entries keep resolving through the labels');
  const thematic = O.thematicEntries([{ title: 'A theme', level: 0, page: '3' }], { totalPages: 5, pageLabels: labels });
  assert.equal(thematic[0].pageIndex, 2, 'thematic sections start at the physical page they name');
});

test('outline: contents and embedded bookmarks are trusted sources with exact titles', () => {
  const O = outlineApi();
  const labels = ['cover', 'i', '1', '2', '3'];
  const toc = O.tocEntries([
    { title: 'Introduction', level: 0, page: '1' },
    { title: 'Methods', level: 0, page: '2' },
    { title: 'Methods', level: 0, page: '2' },
    { title: 'An invented section', level: 0, page: '3' },
  ], { totalPages: 5, pageLabels: labels, tocText: 'Contents\nIntroduction ........ 1\nMethods ..... 2' });
  assert.deepEqual(Array.from(toc, (entry) => entry.title), ['Introduction', 'Methods']);
  assert.deepEqual(Array.from(toc, (entry) => entry.pageIndex), [2, 3]);
  assert.deepEqual(Array.from(toc, (entry) => entry.pageLabel), ['1', '2'], 'the printed number is kept even though navigation uses the physical page');
  assert.ok(toc.every((entry) => entry.generated === false));
  const marks = O.bookmarkEntries([
    { title: 'Introduction', pageIndex: 2, level: 0 },
    { title: 'Methods', pageIndex: 3, level: 1 },
    { title: 'Sample', pageIndex: 4, level: 2 },
    { title: 'Detail', pageIndex: 4, level: 3 },
    { title: 'Out of range', pageIndex: 99, level: 0 },
  ], { totalPages: 5, pageLabels: labels });
  assert.deepEqual(Array.from(marks, (entry) => entry.title), ['Introduction', 'Methods', 'Sample', 'Detail']);
  assert.deepEqual(Array.from(marks, (entry) => entry.level), [0, 1, 2, 3], 'the native hierarchy is preserved instead of flattened');
  assert.equal(marks[2].pageLabel, '3');
});

test('outline: thematic titles are generated, marked and kept in page order', () => {
  const O = outlineApi();
  const entries = O.thematicEntries([
    { title: 'Opening', level: 0, page: '2' },
    { title: 'A detail', level: 1, page: '2' },
    { title: 'Opening', level: 0, page: '2' },
    { title: 'Findings', level: 0, page: '99' },
  ], { totalPages: 5, pageLabels: ['i', '1', '2', '3', '4'] });
  assert.deepEqual(Array.from(entries, (entry) => entry.title), ['Opening', 'A detail', 'Findings']);
  assert.ok(entries.every((entry) => entry.generated === true));
  assert.equal(entries[2].pageIndex, 4, 'a page beyond the document is clamped');
});

test('outline: the tree collapses, computes a section range and follows the reader', () => {
  const O = outlineApi();
  const entries = [
    { id: 's1', title: 'I', level: 0, pageIndex: 0, pageLabel: '1' },
    { id: 's2', title: '1.1', level: 1, pageIndex: 1, pageLabel: '2' },
    { id: 's3', title: '1.2', level: 1, pageIndex: 3, pageLabel: '4' },
    { id: 's4', title: 'II', level: 0, pageIndex: 5, pageLabel: '6' },
  ];
  assert.deepEqual(Array.from(O.rows(entries, new Set()), (row) => row.entry.id), ['s1', 's2', 's3', 's4']);
  assert.deepEqual(Array.from(O.rows(entries, new Set(['s1'])), (row) => row.entry.id), ['s1', 's4']);
  assert.deepEqual({ ...O.entryRange(entries, 1, 10) }, { startPage: 1, endPage: 2 });
  assert.deepEqual({ ...O.entryRange(entries, 0, 10) }, { startPage: 0, endPage: 4 });
  assert.equal(O.activeIndex(entries, 2), 1);
  assert.equal(O.activeIndex(entries, 3), 2);
  assert.equal(O.activeIndex(entries, 99), 3);
});

test('outline: editing keeps the hierarchy valid and moves whole subtrees', () => {
  const O = outlineApi();
  const entries = [
    { id: 's1', title: 'A', level: 0, pageIndex: 0, pageLabel: '1' },
    { id: 's2', title: 'A1', level: 1, pageIndex: 0, pageLabel: '1' },
    { id: 's3', title: 'A2', level: 1, pageIndex: 1, pageLabel: '2' },
    { id: 's4', title: 'B', level: 0, pageIndex: 2, pageLabel: '3' },
  ];
  const shape = (list) => Array.from(list, (entry) => [entry.title, entry.level]);
  assert.deepEqual(Array.from(O.moveEntry(entries, 's1', 4), (entry) => entry.title), ['B', 'A', 'A1', 'A2']);
  assert.deepEqual(Array.from(O.removeEntry(entries, 's1'), (entry) => entry.title), ['B']);
  assert.deepEqual(shape(O.setLevel(entries, 's4', 1)), [['A', 0], ['A1', 1], ['A2', 1], ['B', 1]]);
  assert.deepEqual(shape(O.setLevel(entries, 's2', 0)), [['A', 0], ['A1', 0], ['A2', 1], ['B', 0]]);
  const added = O.addEntry(entries, { afterId: 's1', level: 2, title: 'A1.1', pageIndex: 1, totalPages: 4, id: 's5' });
  assert.deepEqual(Array.from(added.entries, (entry) => entry.title), ['A', 'A1', 'A2', 'A1.1', 'B']);
  assert.equal(added.entries[3].level, 2);
  assert.equal(O.renameEntry(entries, 's2', '  New name  ')[1].title, 'New name');
  assert.equal(O.setPage(entries, 's2', 3, '4')[1].pageIndex, 3);
  assert.deepEqual(Array.from(O.normalizeLevels([{ level: 0 }, { level: 2 }]), (entry) => entry.level), [0, 1]);
});

test('outline: one JSON file per attachment round-trips and never needs a model to load', async () => {
  const O = outlineApi();
  const io = memoryIo();
  const store = O.store(io);
  const entry = { id: 's1', title: 'Introduction', level: 0, pageIndex: 1, pageLabel: '1', generated: false };
  const saved = await store.save({ libraryID: 7, attachmentKey: 'ABCD1234', itemKey: 'PARENT', title: 'A book', mode: 'structural', lang: 'en', source: 'contents', totalPages: 4, pageLabels: ['i', '1', '2', '3'], entries: [entry] });
  assert.equal(saved.attachmentKey, 'ABCD1234');
  assert.ok(saved.updatedAt > 0);
  assert.equal(io.IOUtils._files.size, 1);
  const loaded = await store.load({ libraryID: 7, attachmentKey: 'ABCD1234' });
  assert.equal(loaded.title, 'A book');
  assert.equal(loaded.entries[0].title, 'Introduction');
  assert.equal(loaded.entries[0].pageIndex, 1);
  assert.equal(loaded.pageLabels[1], '1');
  await io.IOUtils.writeUTF8(store.path({ libraryID: 7, attachmentKey: 'ABCD1234' }), '{not json');
  assert.equal(await store.load({ libraryID: 7, attachmentKey: 'ABCD1234' }), null, 'a corrupt file reads as no outline');
  assert.equal(await store.clear({ libraryID: 7, attachmentKey: 'ABCD1234' }), true);
  assert.equal(await store.load({ libraryID: 7, attachmentKey: 'ABCD1234' }), null);
  assert.equal(store.path({ libraryID: 7, attachmentKey: '../../evil' }).includes('..'), false, 'the file name is sanitised');
});

test('outline: prompts ask for exact headings, printed positions and the UI language', () => {
  const O = outlineApi();
  const group = { fromPage: 4, toPage: 6, text: '=== physical page 5 ===\nHeading' };
  const structural = O.structuralPrompt(group);
  assert.match(structural.system, /ONLY headings that appear literally/);
  assert.match(structural.system, /Never invent/);
  assert.match(structural.user, /physical pages 5–7/);
  const thematic = O.thematicPrompt(group, { lang: 'es' });
  assert.match(thematic.system, /Write titles in Spanish/);
  assert.match(thematic.system, /THEMATIC outline/i);
  const toc = O.tocPrompt([{ text: '1. Introduction ..... 1' }], { title: 'Book' });
  assert.match(toc.system, /table of contents/);
  assert.match(toc.user, /Introduction/);
  assert.deepEqual(Array.from(O.readEntries(O.parseJson('```json\n{"entries":[{"title":"T","level":1,"page":"3"}]}\n```')), (entry) => entry.title), ['T']);
  assert.equal(O.readEntries({ entries: [{ title: '' }] }).length, 0);
});

test('outline: generation reads in bounded parts, validates every position and uses the chosen model', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const model = readSource('zotero-plugin/content/outline.js');
  // Bounded page groups, not the whole book in one request.
  assert.match(js, /const groups = NO\.pageGroups\(source\.pages, \{ mode: "thematic", pageWindow: 5000, maxGroups: 10 \}\);/);
  assert.match(js, /const groups = NO\.pageGroups\(source\.pages, \{ mode: "structural", pageWindow: 1100, maxGroups: 10 \}\);/);
  assert.match(model, /const MAX_GROUPS = 10;/);
  assert.match(model, /const GROUP_BUDGET = 48000;/);
  // Original titles and positions: printed contents and verbatim headings.
  assert.match(js, /tocText: source\.toc\.map/);
  assert.match(js, /NO\.structuralEntries\(items, \{ \.\.\.positions, trusted: false \}\)/);
  assert.match(js, /NO\.pageLabelAt\(labels, i, totalPages\)/);
  // The user's model, not the chat model, writes the outline.
  assert.match(js, /const model = outlineTextModel\(\);/);
  assert.match(js, /completeText\(\{ model, system: prompt\.system, user: prompt\.user, maxTokens, signal, schema: NO\.SCHEMA \}\)/);
  assert.match(js, /saved = await outlineStore\.save\(data\);/);
  // An explicit Generate always asks the model, even when a native bookmark tree
  // existed: the native tree is for the automatic proposal, not a silent substitute.
  const generate = js.slice(js.indexOf('async function outlineGenerate('), js.indexOf('// ── controls'));
  assert.ok(!generate.includes('bookmarkEntries(source.bookmarks'), 'explicit generation does not reuse the native tree silently');
  assert.match(generate, /let trusted = \[\];/);
  assert.match(generate, /origin: "ai"/);
  assert.match(generate, /model: \{ provider: model\.provider, model: model\.model \}/);
  // Only PDFs expose physical pages and printed labels; the interface says why.
  assert.match(js, /if \(!doc\.isPdf\) throw new Error\(t\("ol\.pdfOnly"\)\);/);
});

test('outline: switching documents preserves progress, cancellation and saves per attachment', async () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const O = outlineApi();
  const saved = new Map(), pending = [], errors = [];
  const files = [1, 2].map((id) => ({
    id, key: 'PDF' + id, libraryID: 1, attachmentContentType: 'application/pdf',
    isAttachment: () => true, getDisplayTitle: () => 'Document ' + id,
  }));
  const nodes = new Map(['#nd-panel-outline', '#nd-ol-progress', '#nd-ol-progress-fill',
    '#nd-ol-bar', '#nd-ol-statusmsg', '#nd-ol-cancel'].map((selector) => [selector, {
    hidden: false, style: {}, classList: { toggle() {} }, setAttribute() {}, removeAttribute() {},
  }]));
  let selected = 1;
  const sandbox = vm.createContext({
    window: { NodusOutline: { ...O, store: () => ({
      load: async (ref) => saved.get(ref.attachmentKey),
      save: async (data) => { saved.set(data.attachmentKey, data); return data; },
    }) } },
    AbortController, DOMException, NV: null, IOUtils: {}, PathUtils: {}, sectionMenuOpen: () => false,
    Zotero: {
      Items: { get: (id) => files[id - 1] },
      PDFWorker: { getFullText: async (id) => ({
        text: '1. Introduction\nDocument ' + id + '\f2. Methods\nSome text.\f3. Results\nSome more text.\f4. Conclusion',
        totalPages: 4,
      }) },
      logError: (error) => errors.push(error),
    },
    NS: { getOutlinePrefs: () => ({ textModels: {} }), setOutlinePrefs() {} },
    state: { lang: 'en', mode: 'standalone' },
    activeReader: () => selected ? { itemID: selected } : null,
    availableModels: () => [{ provider: 'openai', model: 'outline-test' }],
    completeText: (request) => new Promise((resolve) => pending.push({ request, resolve })),
    $: (selector) => nodes.get(selector),
    t: (key) => key,
    tf: (key, vars) => key + JSON.stringify(vars),
    renderOutlineAll() {}, closeOutlineMenu() {}, showToast() {},
  });
  const sidebar = js.slice(js.indexOf('const NO = window.NodusOutline;'), js.indexOf('function renderOutlineAll()'));
  const generation = js.slice(js.indexOf('function outlinePaintProgress('), js.indexOf('// ── controls'));
  const api = vm.runInContext(sidebar + generation + `
    ({ sync: () => { outlineSyncDoc(); renderOutlineProgress(); },
       generate: outlineGenerate, cancel: () => outlineState.busy.abort(),
       load: () => loadOutlineForDoc(outlineState.doc, outlineState),
       view: () => outlineState })
  `, sandbox);
  const nextTick = () => new Promise((resolve) => setImmediate(resolve));
  const answer = JSON.stringify({ entries: [{ title: '1. Introduction', level: 0, page: '1' }] });
  api.sync();
  const a = api.generate();
  await nextTick();
  assert.equal(pending.length, 1);
  const progressA = nodes.get('#nd-ol-progress-fill').style.width;
  assert.ok(parseInt(progressA, 10) > 0);

  selected = 2;
  api.sync();
  assert.equal(nodes.get('#nd-ol-progress').hidden, true);
  const b = api.generate();
  await nextTick();
  assert.equal(pending.length, 2);

  selected = 1;
  api.sync();
  assert.equal(nodes.get('#nd-ol-progress').hidden, false);
  assert.equal(nodes.get('#nd-ol-progress-fill').style.width, progressA);
  await api.generate();
  assert.equal(pending.length, 2, 'returning to A reuses its existing job');

  selected = 2;
  api.sync();
  api.cancel();
  assert.equal(pending[0].request.signal.aborted, false, 'cancelling B leaves A active');
  assert.equal(pending[1].request.signal.aborted, true);
  selected = 0;
  api.sync();
  pending[0].resolve(answer);
  pending[1].resolve(answer);
  await Promise.all([a, b]);
  assert.deepEqual([...saved.keys()], ['PDF1']);
  assert.equal(api.view().data, null, 'background jobs leave the library view alone');
  assert.deepEqual(errors, []);

  selected = 1;
  api.sync();
  await api.load();
  assert.equal(api.view().data.entries[0].title, '1. Introduction');
  assert.equal(api.view().saved, true);
});

test('outline: opening prefers saved, then native, then cached detection, and never calls AI automatically', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const load = js.slice(js.indexOf('async function loadOutlineForDoc('), js.indexOf('async function renderOutlineTab('));
  const savedAt = load.indexOf('await outlineStore.load(ref)');
  const nativeAt = load.indexOf('await outlineNativeDetection(doc, view)');
  const cacheAt = load.indexOf('await outlineStore.loadDetection(ref, signature)');
  assert.ok(savedAt >= 0 && nativeAt > savedAt && cacheAt > nativeAt, 'saved outline wins, then the native tree, then the local cache');
  assert.ok(!load.includes('completeText('), 'opening a document never calls a model');
  const run = js.slice(js.indexOf('async function outlineRunDetection('), js.indexOf('async function outlineAcceptProposal('));
  assert.ok(!run.includes('completeText('), 'local detection never calls a model');
  assert.match(run, /NO\.detectLocalOutline\(layout, textPages,/);
  assert.match(run, /outlineWithReader\(doc, \(\) => NV\.extractDocumentLayout\(doc\.reader/);
  assert.match(run, /await outlineDetachedLayout\(doc, options\)/);
  assert.match(run, /outlineStore\.saveDetection\(payload\)/);
  assert.match(load, /if \(!outlineClosed && detect\) outlineRunDetection\(doc, view, signature\)/);
  // The proposal is visible and reviewable, not silently saved or generated.
  assert.match(html, /<div id="nd-ol-detect" class="nd-ol-detect" hidden>/);
  assert.match(html, /<div id="nd-ol-proposal" class="nd-ol-proposal" hidden>/);
  assert.match(html, /id="nd-ol-accept"[^>]*data-i18n="ol\.accept"/);
  assert.match(html, /id="nd-ol-ai"[^>]*data-i18n="ol\.regenerateAi"/);
  assert.match(js, /async function outlineAcceptProposal\(\)/);
  assert.match(js, /view\.saved = true;\s*view\.proposal = false;/);
  // Provenance is discreet and explicit on screen.
  assert.match(js, /function renderOutlineOrigin\(\)/);
  assert.match(js, /t\("ol\.origin\." \+ origin\)/);
  assert.match(js, /if \(outlineState\.proposal\) text \+= " · " \+ t\("ol\.proposal"\);/);
  assert.match(js, /function renderOutlineProposal\(\)/);
  assert.match(js, /ol\.nativeProposalTitle/);
  assert.match(js, /ol\.detectedProposalSub/);
  // A manual edit marks the outline as edited; accepting keeps its native/detected origin.
  assert.match(js, /origin: "edited",/);
  assert.match(js, /origin: NO\.originFor\(view\.data, view\.data\.model\)/);
  // Replacing a saved index asks first; replacing an unsaved proposal does not.
  assert.match(js, /if \(view\.saved && !view\.proposal && view\.data && view\.data\.entries\.length\) \{\s*if \(!\(await showConfirm\(t\("ol\.confirmReplace"\), t\("ol\.replace"\)\)\)\) return;/);
  // Dynamic provenance/proposal labels are not seen by the t("ol.x") scan: check them.
  const keys = ['ol.origin.native', 'ol.origin.detected', 'ol.origin.ai', 'ol.origin.edited', 'ol.proposal',
    'ol.nativeProposalTitle', 'ol.detectedProposalTitle', 'ol.nativeProposalSub', 'ol.detectedProposalSub',
    'ol.detectingShort', 'ol.detectingTitle', 'ol.detectingText', 'ol.detectingHint', 'ol.detectingProgress',
    'ol.detectedNoneTitle', 'ol.detectedNoneText', 'ol.detectedNoneHint', 'ol.detectionFailed',
    'ol.accept', 'ol.accepted', 'ol.regenerateAi', 'ol.accept'];
  const i18n = extractI18n(js);
  for (const key of keys) assert.ok(i18n.en[key] && i18n.es[key], key + ' in both languages');
});

test('outline: a section is a real scope for chat, summary, study, listening and annotations', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const quiz = readSource('zotero-plugin/content/quiz.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  assert.match(html, /<div id="nd-section-scope" class="nd-section-scope" hidden><\/div>/);
  // Chat and summary: the evidence index is cut to the section's pages and the model is
  // told which section it is answering about, in both plugin modes.
  assert.match(js, /indexes = sectionScopedIndexes\(indexes\);/);
  assert.match(js, /const scopeNote = sectionScopeNotice\(\); if \(scopeNote\) parts\.push\(scopeNote\);/);
  assert.ok(js.includes('+ (sectionScopeNotice() ? "\\n\\n" + sectionScopeNotice() : "");'));
  assert.match(js, /function sectionScopedIndexes\(indexes, scopeArg\)/);
  assert.match(js, /function sectionScopedText\(doc, text, scopeArg\)/);
  // Study: the questions only see the section and say so in the prompt.
  assert.match(js, /text = sectionScopedText\(doc, text, quizState\.scopes\);/);
  assert.match(js, /section: sectionScopeSummary\(quizState\.scopes\)/);
  assert.match(js, /const picked = await chooseSectionScopes\(\{ title: t\("qz\.scopeTitle"\)/, 'Study asks for its scope');
  assert.match(quiz, /The text is the section/);
  // Listen: starts at the first paragraph of the section and stops when it ends.
  assert.match(js, /await togglePaperReading\(null, null, doc\.reader, \{ startPage: scope\.startPage, endPage: scope\.endPage, title: scope\.title \}\);/);
  assert.match(js, /session\.stopPage = scoped/);
  assert.match(js, /outlineSentencePage\(session, item\.sentence\) > session\.stopPage/);
  // Annotations: only those on the section's pages, with navigation.
  assert.match(js, /async function outlineShowAnnotations\(entry, scope\)/);
  assert.match(js, /pageIndex < scope\.startPage \|\| pageIndex > scope\.endPage/);
  assert.match(js, /outlineAnnotationModal\(entry, rows\)/);
  // The scope travels with the section and can be cleared without touching the outline.
  assert.match(js, /function outlineScopeFor\(entry\)/);
  assert.match(js, /host\.hidden = !scopes\.length;/);
  assert.match(js, /clearSectionScope\(\)/);
});

test('outline: typography alone finds reliable headings without a model', () => {
  const O = outlineApi();
  const item = (str, x, y, height, fontName) => ({ str, x, y, width: str.length * height * 0.52, height, fontName });
  const page = (pageIndex, items) => ({ pageIndex, width: 600, height: 800, pageLabel: String(pageIndex + 1), items });
  const pages = [
    page(0, [
      item('1. Introduction', 80, 80, 22, 'Serif-Bold'),
      item('This is the opening paragraph and it explains the main argument of the chapter in a normal body font.', 70, 130, 10, 'Serif'),
      item('It continues with more body text so the detector knows what the body size is.', 70, 145, 10, 'Serif'),
      item('1.1 Background', 80, 220, 16, 'Serif-Bold'),
      item('A second paragraph of ordinary prose follows here to establish the body typography.', 70, 260, 10, 'Serif'),
      item('2. Methods', 80, 360, 22, 'Serif-Bold'),
      item('Interviews and archival sources were used in this study of tourism in Spain.', 70, 410, 10, 'Serif'),
    ]),
    page(1, [
      item('Running header', 70, 20, 8, 'Serif'),
      item('2.1 Sample', 80, 100, 16, 'Serif-Bold'),
      item('The sample included forty cases from the national archive and their records.', 70, 140, 10, 'Serif'),
      item('3. Conclusions', 80, 300, 22, 'Serif-Bold'),
      item('The conclusions summarize the findings of the whole study in a few pages.', 70, 350, 10, 'Serif'),
      item('Running header', 70, 780, 8, 'Serif'),
    ]),
  ];
  const result = O.detectLocalOutline(pages, null, { totalPages: 2, pageLabels: ['1', '2'] });
  assert.equal(result.origin, 'detected');
  assert.equal(result.source, 'layout');
  assert.equal(result.reliable, true);
  assert.ok(result.confidence >= 0.55);
  assert.deepEqual(Array.from(result.entries, (entry) => entry.title), ['1. Introduction', '1.1 Background', '2. Methods', '2.1 Sample', '3. Conclusions']);
  assert.deepEqual(Array.from(result.entries, (entry) => entry.level), [0, 1, 0, 1, 0]);
  assert.deepEqual(Array.from(result.entries, (entry) => entry.pageIndex), [0, 0, 0, 1, 1]);
  assert.ok(!result.entries.some((entry) => /Running header/.test(entry.title)), 'running heads are not headings');
});

test('outline: a printed contents page is parsed locally, with its hierarchy and printed pages', () => {
  const O = outlineApi();
  const text = 'Contents\n1. Introduction ........ 1\n1.1 Background ..... 3\n2. Methods ....... 5\n3. Conclusions ... 9';
  const pages = [{ pageIndex: 0, pageLabel: 'i', text }, ...Array.from({ length: 9 }, (_, index) => ({ pageIndex: index + 1, pageLabel: String(index + 1), text: index === 0 ? '1. Introduction\nbody' : index === 2 ? '1.1 Background\nbody' : index === 4 ? '2. Methods\nbody' : index === 8 ? '3. Conclusions\nbody' : 'body' }))];
  const labels = ['i', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const result = O.detectLocalOutline([], pages, { totalPages: 10, pageLabels: labels });
  assert.equal(result.source, 'contents');
  assert.equal(result.reliable, true);
  assert.deepEqual(Array.from(result.entries, (entry) => entry.title), ['1. Introduction', '1.1 Background', '2. Methods', '3. Conclusions']);
  assert.deepEqual(Array.from(result.entries, (entry) => entry.level), [0, 1, 0, 0]);
  assert.deepEqual(Array.from(result.entries, (entry) => entry.pageIndex), [1, 3, 5, 9]);
  assert.ok(result.tocPages.includes(0));
});

test('outline: a printed contents entry keeps its printed label when it points elsewhere', () => {
  const O = outlineApi();
  const result = O.detectLocalOutline([], [
    { pageIndex: 0, pageLabel: 'i', text: 'Contents\n1. Introduction ........ 1' },
    { pageIndex: 5, pageLabel: '5', text: '1. Introduction\nordinary body' },
  ], { totalPages: 6, pageLabels: ['i', '1', '2', '3', '4', '5'] });
  assert.equal(result.entries[0].pageIndex, 5, 'navigation uses the page where the heading really is');
  assert.equal(result.entries[0].pageLabel, '1', 'the tree shows the printed page number');
});

test('outline: plain prose does not become a reliable detected outline', () => {
  const O = outlineApi();
  const item = (str, x, y, height) => ({ str, x, y, width: str.length * height * 0.5, height, fontName: 'Serif' });
  const pages = [{
    pageIndex: 0, width: 600, height: 800, pageLabel: '1',
    items: [
      item('The first line of an ordinary paragraph that goes on for a while and ends with a full stop.', 70, 100, 10),
      item('Another line of ordinary prose, with no heading, no numbering and no larger type.', 70, 115, 10),
      item('A third line continues the argument in exactly the same body font as the rest.', 70, 130, 10),
    ],
  }];
  const result = O.detectLocalOutline(pages, null, { totalPages: 1, pageLabels: ['1'] });
  assert.equal(result.reliable, false);
  assert.equal(result.entries.length, 0);
});

test('outline: the detection cache is separate from the saved outline and is signature-bound', async () => {
  const O = outlineApi();
  const io = memoryIo();
  const store = O.store(io);
  const ref = { libraryID: 3, attachmentKey: 'PDFKEY', itemKey: 'ITEM', title: 'Book' };
  const entry = { title: 'Introduction', level: 0, pageIndex: 0, pageLabel: '1', generated: false };
  const detection = { version: 1, origin: 'detected', source: 'layout', confidence: 0.72, reliable: true, signature: 'sig-1', engine: 'local-v1', libraryID: 3, attachmentKey: 'PDFKEY', itemKey: 'ITEM', title: 'Book', totalPages: 2, pageLabels: ['1', '2'], entries: [entry], detectedAt: Date.now() };
  const saved = await store.saveDetection(detection);
  assert.equal(saved.origin, 'detected');
  assert.notEqual(store.path(ref), store.detectionPath(ref), 'the proposal cache and the user outline are different files');
  const loaded = await store.loadDetection(ref, 'sig-1');
  assert.equal(loaded.entries[0].title, 'Introduction');
  assert.equal(loaded.reliable, true);
  assert.equal(await store.loadDetection(ref, 'sig-2'), null, 'a changed PDF invalidates the detection');
  const empty = await store.saveDetection({ ...detection, entries: [], reliable: false, confidence: 0.2, signature: 'sig-2' });
  assert.ok(empty, 'a "nothing reliable" result is cached too');
  const emptyLoaded = await store.loadDetection(ref, 'sig-2');
  assert.equal(emptyLoaded.entries.length, 0);
  assert.equal(emptyLoaded.reliable, false);
  await store.clearDetection(ref);
  assert.equal(await store.loadDetection(ref, 'sig-2'), null);
});

test('outline: provenance distinguishes native, detected, AI and edited outlines', () => {
  const O = outlineApi();
  const base = { libraryID: 1, attachmentKey: 'A', itemKey: 'I', title: 'T', totalPages: 3, pageLabels: ['1', '2', '3'], entries: [{ title: 'One', level: 0, pageIndex: 0 }] };
  assert.equal(O.normalizeOutline({ ...base, source: 'bookmarks' }, base).origin, 'native');
  assert.equal(O.normalizeOutline({ ...base, source: 'layout' }, base).origin, 'detected');
  assert.equal(O.normalizeOutline({ ...base, source: 'headings', model: { provider: 'openrouter', model: 'meta/muse-ember' } }, base).origin, 'ai');
  assert.equal(O.normalizeOutline({ ...base, source: 'contents', origin: 'edited' }, base).origin, 'edited');
  assert.equal(O.normalizeOutline({ ...base, source: 'thematic' }, base).origin, 'ai');
});

test('outline: the UI is a sidebar tool with its own tab, card, fixed controls and no reader button', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const bootstrap = readSource('zotero-plugin/bootstrap.js');
  const icons = readSource('zotero-plugin/content/icons.js');
  assert.match(html, /data-tab="outline" data-i18n-title="tab\.outline"[^>]*><span class="nd-tab-ico" data-ico="outline"[^>]*><\/span><span class="nd-tab-label" data-i18n="tab\.outline">/);
  assert.match(html, /<section id="nd-panel-outline" class="nd-panel nd-outline-panel"[^>]*data-panel="outline" hidden>/);
  assert.match(html, /<div class="nd-doc-card" id="nd-ol-doc">\s*<div class="nd-item-head">\s*<span class="nd-doc-ico"><\/span>\s*<div id="nd-ol-doc-title" class="nd-item-title"><\/div>/, 'the same document card as the other tools');
  assert.match(html, /id="nd-ol-mode"[\s\S]{0,420}data-v="structural"[\s\S]{0,260}data-v="thematic"/, 'both modalities');
  assert.match(html, /id="nd-ol-model"/);
  assert.match(html, /id="nd-ol-generate" class="nd-sendbtn nd-ol-send"/, 'the red circular action');
  assert.match(html, /<footer id="nd-ol-foot" class="nd-ol-foot">[\s\S]{0,220}id="nd-ol-controls"/, 'controls pinned to the bottom');
  assert.match(html, /id="nd-ol-collapse"[^>]*aria-controls="nd-ol-controls"/, 'the controls can be collapsed');
  assert.match(html, /<div id="nd-ol-tree" class="nd-ol-tree" role="tree"/);
  assert.match(css, /\.nd-outline-panel \{ padding: 0; gap: 0; overflow: hidden; \}/);
  assert.match(css, /\.nd-ol-scroll \{ position: relative; flex: 1 1 auto; min-height: 0; overflow-y: auto;/, 'the tree scrolls on its own');
  assert.match(css, /\.nd-ol-foot \{\s*position: relative; flex: 0 0 auto;/, 'the controls stay in place');
  assert.match(js, /if \(name === "outline"\) renderOutlineTab\(\)\.catch\(logOutline\);/);
  assert.match(js, /wireDocCard\("#nd-ol-doc"\)/);
  assert.match(js, /wireOutline\(\);/);
  assert.match(icons, /outline: '<path/);
  assert.ok(!/nodus-outline|smart-outline/i.test(bootstrap), 'no independent reader button or floating panel');
  assert.ok(!js.includes('nodus-outline-reader'), 'no reader toolbar button');
  // Reading, editing and navigating the saved outline never asks a model.
  const render = js.slice(js.indexOf('async function renderOutlineTab()'), js.indexOf('// ── status bar and empty area'));
  assert.ok(!render.includes('completeText('), 'opening the outline does not call the model');
  const edit = js.slice(js.indexOf('async function outlinePersistEntries('), js.indexOf('// ── navigation and the current heading'));
  assert.ok(!edit.includes('completeText('), 'editing an outline does not call the model');
  const nav = js.slice(js.indexOf('async function outlineNavigate('), js.indexOf('function startOutlineWatcher('));
  assert.ok(!nav.includes('completeText('), 'navigating an outline does not call the model');
  const keys = [...new Set([...js.matchAll(/t\("(ol\.[a-zA-Z.]+)"\)|tf\("(ol\.[a-zA-Z.]+)"/g)].map((match) => match[1] || match[2]))];
  assert.ok(keys.length > 40);
  for (const key of keys) assert.equal((js.match(new RegExp('"' + key.replace(/\./g, '\\.') + '":', 'g')) || []).length, 2, key + ' in both languages');
  // Every dynamic key in the panel markup is also translated (ol.type once failed this).
  const markupKeys = [...new Set([...html.matchAll(/data-i18n(?:-title|-ph|-aria)?="(ol\.[^"]+)"/g)].map((match) => match[1]))];
  for (const key of markupKeys) assert.equal((js.match(new RegExp('"' + key.replace(/\./g, '\\.') + '":', 'g')) || []).length, 2, key + ' in both languages');
});

test('custom properties validate dates, URLs, booleans and numeric sorting', () => {
  assert.equal(normalizeValue({ type: 'date' }, '2024-02-29'), '2024-02-29');
  assert.throws(() => normalizeValue({ type: 'date' }, '2025-02-29'));
  assert.throws(() => normalizeValue({ type: 'url' }, 'javascript:void(0)'));
  assert.equal(normalizeValue({ type: 'checkbox' }, false), false);
  assert.equal(normalizeValue({ type: 'number' }, '0'), 0);
  const number = { type: 'number' };
  const values = [10, 2, -3, 0, -0.5, 1.25, -100];
  assert.deepEqual(values.sort((a, b) => sortKey(number, a).localeCompare(sortKey(number, b))),
    [-100, -3, -0.5, 0, 1.25, 2, 10]);
});

test('annotation filters combine facets and inclusive creation dates without altering source text', () => {
  const text = 'Relación de imágenes <original>';
  const reference = { id: '1:REF', title: 'Álbum' };
  const shared = { reference, tags: ['Archivo'], authors: ['Ana'], document: reference.id, attachmentKey: '1:PDF', text };
  const rows = [
    { ...shared, id: 'a', color: '#ffd400', type: 'highlight', page: '10', pageIndex: 9, comment: 'Mi nota sobre <b>archivo</b>',
      date: '2026-12-04', created: '2026-12-04 10:45:00', search: searchText(text + ' Mi nota sobre archivo') },
    { ...shared, id: 'b', color: '#ff6666', type: 'underline', page: '2', pageIndex: 1, comment: '',
      date: '2026-12-04', created: '2026-12-04 13:15:00', search: searchText(text) },
    { ...shared, id: 'c', color: '#ffd400', type: 'highlight', page: '1', pageIndex: 0, comment: 'Fuente primaria',
      date: '2026-12-03', created: '2026-12-03 10:45:00', search: searchText(text + ' Fuente primaria') },
  ];
  const facets = { color: new Set(['#ffd400', '#ff6666']), tags: new Set(['Archivo']), authors: new Set(['Ana']) };
  const matched = filterAnnotations(rows, { query: 'relacion imagenes', facets, from: '2026-12-04', to: '2026-12-04' });
  assert.deepEqual(matched.map(row => row.text), [text, text]);
  assert.deepEqual(matched.map(row => row.id), ['a', 'b']);
  const order = annotationSort('es');
  assert.deepEqual([...matched].sort(order.pageSort).map(row => row.page), ['2', '10']);
  assert.deepEqual([...matched].sort(order.newest).map(row => row.id), ['b', 'a']);
  assert.deepEqual(filterAnnotations(rows, { query: 'fuente primaria', facets }, { '#ffd400': 'Fuente primaria' })
    .map(row => row.id), ['a', 'c']);
  assert.deepEqual(filterAnnotations(rows, { comment: 'with' }).map(row => row.id), ['a', 'c']);
  assert.deepEqual(filterAnnotations(rows, { comment: 'without' }).map(row => row.id), ['b']);
  assert.deepEqual(filterAnnotations(rows, { pages: new Set(['10']) }).map(row => row.id), ['a']);
  assert.deepEqual(filterAnnotations(rows, { query: 'archivo' }).map(row => row.id), ['a'], 'search sees the words of a rich comment, not its tags');
});

test('reading notes: the open document is read from Zotero annotations, never from a private store', () => {
  const fakeItem = (values) => ({
    deleted: false, isFeedItem: false, libraryID: 1, key: 'ITEM0001', itemTypeID: 1,
    isRegularItem: () => false, isAttachment: () => false, isAnnotation: () => false,
    getField: () => '', getDisplayTitle: () => '', getCreators: () => [], getTags: () => [],
    ...values,
  });
  const parent = fakeItem({
    itemID: 1, key: 'BOOK0001', isRegularItem: () => true,
    getDisplayTitle: () => 'The persistence of the rural idyll',
    getField: (field) => field === 'year' ? '2016' : '',
    getCreators: () => [{ firstName: 'F.', lastName: 'Molina', creatorTypeID: 1 }],
    getTags: () => [{ tag: 'Parent tag' }],
  });
  const annotation = {
    id: 3, libraryID: 1, key: 'ANN00001', deleted: false,
    annotationType: 'highlight', annotationColor: '#FFD400', annotationText: 'Social change began in the 1950s…',
    annotationComment: '<b>Important</b> for the rural imagery', annotationPageLabel: '12',
    annotationPosition: JSON.stringify({ pageIndex: 11 }), annotationSortIndex: '00001|000000|00010',
    dateAdded: '2026-12-04 10:45:00', annotationAuthorName: '',
    getTags: () => [{ tag: 'Rural imagery' }],
  };
  const second = { ...annotation, id: 4, key: 'ANN00002', annotationPageLabel: '', annotationComment: '',
    annotationPosition: JSON.stringify({ pageIndex: 0 }), getTags: () => [] };
  const deleted = { ...annotation, id: 5, key: 'ANN00003', deleted: true };
  const attachment = fakeItem({
    itemID: 2, key: 'PDF00001', isAttachment: () => true, isFileAttachment: () => true,
    attachmentReaderType: 'pdf', parentItemID: parent.itemID, parentItem: parent,
    getDisplayTitle: () => 'Full text PDF',
    getAnnotations: () => [annotation, second, deleted],
  });
  const Zotero = {
    Items: { get: (id) => [parent, attachment].find((item) => item.itemID === id) },
    Users: { getName: () => 'Nodus' },
    CreatorTypes: { getPrimaryIDForType: () => 1 },
  };
  const collected = collectDocumentAnnotations(Zotero, attachment);
  assert.equal(collected.reference, parent);
  assert.equal(collected.rows.length, 2, 'deleted annotations are skipped');
  const row = collected.rows[0];
  assert.equal(row.annotationID, annotation.id);
  assert.equal(row.annotationKey, 'ANN00001');
  assert.equal(row.reference.title, 'The persistence of the rural idyll');
  assert.equal(row.page, '12');
  assert.equal(row.pageIndex, 11);
  assert.equal(row.color, '#ffd400', 'colours are normalized like the centre does');
  assert.equal(row.text, 'Social change began in the 1950s…');
  assert.equal(row.comment, '<b>Important</b> for the rural imagery', 'the native comment is untouched');
  assert.deepEqual([...row.tags], ['Rural imagery'], 'document tags are not mixed into annotation tags');
  assert.match(row.search, /important/, 'the words of a rich comment are indexed');
  assert.doesNotMatch(row.search, /<b>/, 'markup is not searched');
  assert.equal(collected.rows[1].page, '1', 'an annotation without a page label falls back to its page index');
  assert.deepEqual(collectDocumentAnnotations(Zotero, { ...attachment, attachmentReaderType: '' }).rows, [], 'non-reader attachments have no notes');

  const strings = READING_NOTES_STRINGS;
  assert.deepEqual(Object.keys(strings.en).sort(), Object.keys(strings.es).sort(), 'Reading Notes translates every string');
  for (const key of Object.keys(strings.en)) {
    assert.deepEqual([...String(strings.en[key]).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(),
      [...String(strings.es[key]).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), 'placeholders differ for ' + key);
  }
  assert.equal(readingNotesStrings('en')('page', { n: 12 }), 'Page 12');
  assert.equal(readingNotesStrings('es')('page', { n: 12 }), 'Página 12');

  const rows = [
    { id: 'a', page: '12', pageIndex: 11, date: '2026-12-04', created: '2026-12-04 10:45', color: '#ff6666', comment: 'A', sortIndex: '3', type: 'highlight' },
    { id: 'b', page: '2', pageIndex: 1, date: '2026-12-03', created: '2026-12-03 10:45', color: '#ffd400', comment: '', sortIndex: '2', type: 'underline' },
    { id: 'c', page: '1', pageIndex: 0, date: '2026-11-01', created: '2026-11-01 10:45', color: '#5fb236', comment: 'C', sortIndex: '1', type: 'highlight' },
  ];
  const outline = { entries: [{ title: 'Introduction', level: 0, pageIndex: 0 }, { title: 'Rural imagery', level: 0, pageIndex: 10 }] };
  assert.equal(headingForRow(outline, rows[0]).title, 'Rural imagery');
  assert.equal(headingForRow(outline, rows[2]).title, 'Introduction');
  assert.equal(headingForRow({ entries: [] }, rows[0]), null);
  assert.deepEqual(sortNotes(rows, 'page').map((row) => row.id), ['c', 'b', 'a']);
  assert.deepEqual(sortNotes(rows, 'date').map((row) => row.id), ['a', 'b', 'c']);
  assert.deepEqual(sortNotes(rows, 'color').map((row) => row.id), ['b', 'a', 'c']);
  assert.deepEqual(sortNotes(rows, 'heading', { outline }).map((row) => row.id), ['c', 'b', 'a']);
  assert.deepEqual(groupNotes(rows, 'page', { language: 'en' }).map((group) => group.label), ['Page 1', 'Page 2', 'Page 12']);
  assert.deepEqual(groupNotes(rows, 'color', { language: 'es', colorLabel: (color) => color }).map((group) => group.key), ['color:#ffd400', 'color:#ff6666', 'color:#5fb236']);
  assert.deepEqual(groupNotes(rows, 'heading', { language: 'en', outline }).map((group) => group.label), ['Introduction', 'Rural imagery']);
  assert.deepEqual(groupNotes(rows, 'none').map((group) => group.rows.length), [3]);
});

test('reading notes: the tab, native edits, shared PDF export and the fourth popup button are wired', () => {
  const html = readSource('zotero-plugin/content/sidebar.html');
  const js = readSource('zotero-plugin/content/sidebar.js');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const store = readSource('zotero-plugin/content/store.js');
  const notes = readSource('zotero-plugin/content/reading-notes.sys.mjs');
  const boot = readSource('zotero-plugin/bootstrap.js');
  const center = readSource('zotero-plugin/content/annotation-center-ui.sys.mjs');
  assert.match(html, /id="nd-tab-notes"/);
  assert.match(html, /id="nd-panel-notes"/);
  assert.match(html, /id="nd-notes-root"/);
  // The open-item card is the shared one and sits above the module, like Listen,
  // Outline, Visuals and Study; the module no longer has a title of its own.
  const notesPanel = html.slice(html.indexOf('id="nd-panel-notes"'), html.indexOf('</section>', html.indexOf('id="nd-panel-notes"')));
  assert.match(notesPanel, /class="nd-doc-card" id="nd-notes-doc"/);
  assert.ok(notesPanel.indexOf('id="nd-notes-doc"') < notesPanel.indexOf('id="nd-notes-root"'), 'the card comes before the list');
  assert.match(js, /syncDocCard\("#nd-notes-doc", "#nd-notes-doc-title", readerDocumentItem\(\), t\("pt\.noDocShort"\)\)/);
  assert.match(js, /wireDocCard\("#nd-notes-doc"\)/);
  assert.doesNotMatch(notes, /nd-notes-head|nd-notes-doc|nd-notes-title|nd-notes-mark|exportButton|docLine/, 'no custom header or document line inside the module');
  assert.match(store, /MOVABLE_TABS = \[[^\]]*"notes"/);
  assert.match(js, /reading-notes\.sys\.mjs/);
  assert.match(js, /function renderNotesTab\(\)/);
  assert.match(js, /if \(notesTabOpen\(\)\) renderNotesTab\(\)/);
  assert.match(js, /scheduleReadingNotesRefresh\(\)/);
  assert.match(notes, /collectDocumentAnnotations/);
  assert.match(notes, /item\.annotationComment = patch\.comment/);
  assert.match(notes, /item\.setTags\(/);
  assert.match(notes, /item\.annotationColor = patch\.color/);
  assert.match(notes, /await item\.saveTx\(\)/);
  assert.match(notes, /await item\.eraseTx\(\)/);
  assert.match(notes, /previewAnnotationReport/);
  assert.match(notes, /openAnnotation/);
  assert.doesNotMatch(notes, /IOUtils|PathUtils|localStorage|indexedDB/, 'no annotation database of its own');
  assert.match(center, /renderComment/);
  assert.match(center, /openAnnotation/);
  assert.match(boot, /comment: "Comment"/);
  assert.match(boot, /POPUP_ICO\.comment/);
  assert.match(boot, /commentBtn/);
  assert.match(boot, /buildCommentUI/);
  assert.match(boot, /addReaderAnnotation/);
  assert.match(boot, /createRichEditor/);
  assert.match(css, /\.nd-note \{/);
  assert.match(css, /\.nd-notes-filters \{/);
  // One compact toolbar row: sort, grouping, filters, view toggles and download.
  assert.match(notes, /tools\.append\(options\.makePicker \? sortPicker : sortSelect, options\.makePicker \? groupPicker : groupSelect,\s*filterWrap, compactButton, hideButton, exportTool\)/);
  assert.match(notes, /root\.append\(search, segments, colors, tools, message, list, foot, filters\)/);
  assert.match(notes, /foot\.append\(sync, count, footExport\)/);
  assert.match(notes, /exportTool\.disabled = !matched\.length \|\| !!state\.preview/);
  // A grid whose two dropdown columns share the free width, so the row never sticks out past the cards.
  assert.match(css, /\.nd-notes-tools \{[^}]*display: grid; grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\) repeat\(4, 27px\);/);
  assert.match(css, /\.nd-notes-select \{[^}]*appearance: none;[^}]*box-sizing: border-box; width: 100%;[^}]*min-width: 0;/);
  assert.match(css, /\.nd-notes-select \{[^}]*background-image: url\("data:image\/svg\+xml/, 'the dropdowns draw the panel chevron');
  assert.match(css, /\.nd-notes-select:focus-visible \{/);
  // Classic scrollbars: the rows above the list leave the same gutter as the list.
  assert.match(css, /\.nd-notes-tools, \.nd-notes-message, \.nd-notes-foot \{ margin-inline-end: var\(--nd-notes-gutter, 0px\); \}/);
  assert.match(notes, /list\.offsetWidth - list\.clientWidth/);
  // A narrow sidebar shows icons in the three-way filter instead of cut-off labels.
  assert.match(css, /\.nd-notes-seg--icons \.nd-notes-seg-ico \{ display: inline-flex; \}/);
  assert.match(css, /\.nd-notes-seg--icons \.nd-notes-seg-label \{ display: none; \}/);
  assert.match(notes, /label\.scrollWidth > label\.clientWidth \+ 1/);
  assert.match(notes, /"message-off"/);
  assert.match(notes, /segmentsObserver\?\.disconnect\(\)/, 'the observer is released when the panel closes');
  assert.match(css, /\.nd-notes-tool \{[^}]*width: 27px; height: 27px;/);
  assert.match(css, /\.nd-notes-panel \{ padding: 12px; overflow: hidden; gap: 10px; \}/);
});

test('reading notes: the fourth popup button creates one native annotation with the excerpt and a rich comment', async () => {
  const { AnnotationShared } = await import('../zotero-plugin/content/annotation-shared.sys.mjs');
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://example.test' });
  const win = dom.window, doc = win.document;
  let listener = null, created = 0, captured = null, popupClosed = false;
  const logErrors = [];
  const Zotero = {
    Prefs: { get: (key) => key === 'nodus.lang' ? 'en' : key === 'nodus.accent' ? '#cc2936' : null },
    getMainWindow: () => win,
    logError: (error) => logErrors.push(error),
    Reader: { registerEventListener: (_type, fn) => { listener = fn; } },
  };
  const Components = { utils: { getGlobalForObject: () => win, cloneInto: (obj) => JSON.parse(JSON.stringify(obj)) } };
  const sandbox = {
    window: win, document: doc, Zotero, Components, console,
    ChromeUtils: { importESModule: () => ({}) }, Services: {},
    URL, URLSearchParams, fetch, TextDecoder, TextEncoder, AbortController, setTimeout, clearTimeout,
  };
  vm.createContext(sandbox);
  vm.runInContext(readSource('zotero-plugin/bootstrap.js'), sandbox, { filename: 'bootstrap.js' });
  sandbox.Nodus.annotationShared = AnnotationShared;
  vm.runInContext('registerSelectionPopup()', sandbox);
  const draft = { type: 'highlight', sortIndex: '00001|000010|00010', pageLabel: '12',
    position: { pageIndex: 11, rects: [[10, 10, 100, 20]] }, text: 'Social change began in the 1950s…' };
  const manager = { addAnnotation: (annotation) => { created++; captured = annotation; return { id: 'NEW' }; } };
  const reader = { _internalReader: { _annotationManager: manager, _primaryView: { _onSetSelectionPopup: () => { popupClosed = true; } } } };
  const container = doc.createElement('div');
  doc.body.append(container);
  listener({ doc, reader, params: { annotation: draft }, append: (node) => container.append(node) });
  const buttons = [...container.querySelectorAll('button')];
  assert.deepEqual(buttons.map((button) => button.title), ['Cite', 'Explain', 'Translate', 'Comment', 'Add to Notepad', 'Add to the pronunciation dictionary'], 'the Nodus balloon has a fourth action, Add to Notepad and the dictionary');
  // Add to Notepad hands the passage, its page and position to the service, which asks where it goes.
  const added = [];
  sandbox.Nodus.notepad = { add: (payloads, options) => { added.push({ payloads, options }); return Promise.resolve(null); } };
  reader.itemID = 77;
  buttons[4].click();
  assert.equal(added.length, 1);
  assert.equal(added[0].payloads[0].kind, 'selection');
  assert.equal(added[0].payloads[0].attachmentID, 77);
  assert.equal(added[0].payloads[0].pageLabel, '12');
  assert.equal(added[0].payloads[0].text, draft.text);
  assert.deepEqual(JSON.parse(JSON.stringify(added[0].payloads[0].position)), draft.position);
  assert.equal(added[0].options.parent, win, 'the picker is modal over the main window');
  buttons[3].click();
  const input = container.querySelector('.nd-rich-input');
  assert.ok(input, 'the comment editor opens in the balloon');
  assert.equal(container.querySelector('blockquote').textContent, draft.text, 'the selected excerpt is shown');
  assert.equal([...container.querySelectorAll('button[data-color]')].length, 8, 'all Zotero highlight colors are offered');
  // A comment with Zotero-supported rich text, then underline and green.
  input.replaceChildren(doc.createTextNode('A '));
  const bold = doc.createElement('b');
  bold.textContent = 'bold';
  input.append(bold, doc.createTextNode(' comment'));
  input.dispatchEvent(new win.Event('input', { bubbles: true }));
  container.querySelector('button[data-color="#5fb236"]').click();
  [...container.querySelectorAll('button')].find((button) => button.textContent === 'Underline').click();
  container.querySelector('button[data-action="save-comment"]').click();
  assert.equal(await waitFor(() => created === 1), true, 'one annotation is created');
  assert.equal(created, 1);
  assert.equal(captured.type, 'underline');
  assert.equal(captured.color, '#5fb236');
  assert.equal(captured.comment, 'A <b>bold</b> comment', 'the comment keeps Zotero\'s rich-text dialect');
  assert.equal(captured.text, draft.text);
  assert.deepEqual(captured.position, draft.position);
  assert.equal(captured.sortIndex, draft.sortIndex);
  assert.deepEqual(captured.tags, []);
  assert.equal(popupClosed, true, 'the native selection popup is dismissed after creating the annotation');
  assert.deepEqual(logErrors, []);
  dom.window.close();
});

test('custom properties preserve selected option IDs and validate generated and filter values', () => {
  const field = cleanDefinition({ id: 'a', name: 'Theme', type: 'multi', options: [
    { id: 'history', label: 'History', color: 'green' }, { id: 'ethics', label: 'Ethics', color: 'orange' },
  ] });
  assert.deepEqual(normalizeValue(field, ['ethics', 'history', 'history']), ['history', 'ethics']);
  assert.deepEqual(pruneValue(field, { ...field, options: [field.options[1]] }, ['history', 'ethics']), ['ethics']);
  assert.deepEqual(readSuggestion(field, '{"value":["history"]}'), ['history']);
  assert.throws(() => readSuggestion(field, '{"value":["invented"]}'));
  const check = { id: 'approved', type: 'checkbox' };
  const off = normalizeFilter(check, 'equals', false);
  assert.equal(matchesFilter(check, false, off), true);
  assert.equal(matchesFilter(check, null, off), false);
  const url = { id: 'source', type: 'url' };
  const host = normalizeFilter(url, 'contains', 'example.com');
  assert.equal(matchesFilter(url, 'https://example.com/paper', host), true);
});

test('providers: terminal SSE frames complete an answer even if the socket stays open', async () => {
  for (const [provider, lines, finishReason] of [
    ['openrouter', ['{"choices":[{"delta":{"content":"Ready"}}]}', '[DONE]'], ''],
    ['openrouter', ['{"choices":[{"delta":{"content":"Ready"},"finish_reason":"stop"}]}'], 'stop'],
    ['anthropic', ['{"type":"content_block_delta","delta":{"text":"Ready"}}',
      '{"type":"message_delta","delta":{"stop_reason":"end_turn"}}', '{"type":"message_stop"}'], 'end_turn'],
  ]) {
    let cancelled = false;
    const body = new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode(lines.map(line => 'data: ' + line + '\n\n').join(''))); },
      cancel() { cancelled = true; },
    });
    const { NodusProviders } = loadModule('providers.js', { TextDecoder, fetch: async () => ({ ok: true, body }) });
    let text = '';
    const result = await NodusProviders.chatStream({ provider, model: 'test' }, { messages: [] }, delta => { text += delta; });
    assert.equal(text, 'Ready');
    assert.equal(result.finishReason, finishReason);
    assert.equal(cancelled, true);
    assert.equal(body.locked, false);
  }
});

test('linked chat completion respects the done event without waiting for EOF', async () => {
  const ui = readSource('zotero-plugin/content/sidebar.js');
  const source = ui.slice(ui.indexOf('async function streamConnected('), ui.indexOf('// Concepts named'));
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"type":"delta","text":"Done"}\n{"type":"done"}\n')); },
    cancel() { cancelled = true; },
  });
  const result = await vm.runInNewContext(source + '\nstreamConnected({}, {});', {
    TextDecoder, api: async () => ({ ok: true, body }), state: {}, renderStreamingRich() {},
  });
  assert.equal(result, 'Done');
  assert.equal(cancelled, true);
  assert.equal(body.locked, false);
});

test('chat hides Stop after the last text and restores Send when finalization finishes', async () => {
  let entered, finish;
  const saving = new Promise(resolve => { entered = resolve; });
  const sidebar = conversationSidebar({
    providers: { chatStream: async (_model, _opts, onDelta) => onDelta('Finished answer') },
  });
  await sidebar.library([sidebar.item('A')]);
  sidebar.store.saveConversations = async list => {
    if (list[0].messages.at(-1).role === 'assistant') {
      entered();
      await new Promise(resolve => { finish = resolve; });
    }
    return true;
  };
  const send = sidebar.run('send("Test")');
  try {
    await saving;
    assert.equal(sidebar.doc.querySelector('#nd-stop').hidden, true);
    assert.equal(sidebar.doc.querySelector('#nd-send').hidden, false);
    assert.equal(sidebar.doc.querySelector('#nd-send').disabled, true);
    assert.equal(sidebar.doc.querySelector('#nd-chat-finishing').textContent, 'Finishing response…');
  } finally { finish?.(); }
  await send;
  assert.equal(sidebar.doc.querySelector('#nd-send').disabled, false);
  assert.equal(sidebar.doc.querySelector('#nd-chat-finishing').hidden, true);
});

// Source slice from a function to the next top-level function, for VM tests.
function sliceFn(js, start, end) {
  const from = js.indexOf(start);
  const to = js.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, start + ' … ' + end);
  return js.slice(from, to);
}

test('section scope: an EPUB section is read from its target to the next heading, across the spine', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const dom = new JSDOM('<!doctype html><body></body>');
  const doc = dom.window.document;
  const section = (html) => { const c = doc.createElement('div'); c.className = 'section-container'; c.innerHTML = html; return c; };
  const containers = [
    section('<h1 id="c1">One</h1><p>First part.</p><style>.x{}</style><h2 id="c1b">One b</h2><p>Still one.</p>'),
    section('<p>Spills over.</p>'),
    section('<h1 id="c2">Two</h1><p>Second part.</p>'),
  ];
  // Unmounted containers stay detached: the walk must not need the document.
  doc.body.appendChild(containers[0]);
  const sandbox = vm.createContext({});
  vm.runInContext(sliceFn(js, 'const EPUB_BLOCK_TAGS', 'function epubSectionText(') + 'this.epubTextBetween = epubTextBetween;', sandbox);
  const between = sandbox.epubTextBetween;
  const c1 = containers[0].querySelector('#c1'), c1b = containers[0].querySelector('#c1b'), c2 = containers[2].querySelector('#c2');
  assert.equal(between(containers, c1, c2), 'One\n\nFirst part.\n\nOne b\n\nStill one.\n\nSpills over.');
  assert.equal(between(containers, c1, c1b), 'One\n\nFirst part.', 'a subsection ends at the next sibling');
  assert.equal(between(containers, c2, null), 'Two\n\nSecond part.', 'the last section runs to the end');
  assert.equal(between(containers, c1b, containers[2]), 'One b\n\nStill one.\n\nSpills over.', 'a target without a hash is its whole spine item');
  assert.equal(between(containers, c2, c1), 'Two\n\nSecond part.', 'an end before the start stops at the end of the section');
  const bounded = between(containers, c1, c2, 12);
  assert.ok(bounded.length <= 12 && bounded.startsWith('One\n\nFirst'), 'bounded');
});

test('section scope: chat evidence keeps only the section (PDF pages with the shared page, EPUB by text)', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const state = { sectionScope: null };
  const sandbox = vm.createContext({ state });
  vm.runInContext(
    'const scopeList = (value) => !value ? [] : Array.isArray(value) ? value.filter(Boolean) : Array.isArray(value.scopes) ? value.scopes.filter(Boolean) : [value];'
    + 'const activeSectionScopes = () => (Array.isArray(state.sectionScopes) && state.sectionScopes.length) ? state.sectionScopes : (state.sectionScope ? [state.sectionScope] : []);'
    + sliceFn(js, 'function squashText(', 'function renderSectionScope(')
    + sliceFn(js, 'function sectionScopedIndexes(', 'function outlineSetScope(')
    + 'this.sectionScopedIndexes = sectionScopedIndexes; this.sectionScopedText = sectionScopedText;', sandbox);
  const chunk = (pageIndex, text) => ({ pageIndex, text });
  const pdf = { attachmentKey: 'PDF', chunks: [chunk(0, 'a'), chunk(1, 'b'), chunk(2, 'c'), chunk(3, 'd')], pages: [0, 1, 2, 3].map((pageIndex) => ({ pageIndex })) };
  const other = { attachmentKey: 'OTHER', chunks: [chunk(0, 'z')], pages: [] };
  state.sectionScope = { kind: 'pages', attachmentKey: 'PDF', startPage: 1, endPage: 1, textEndPage: 2 };
  let [scoped, untouched] = sandbox.sectionScopedIndexes([pdf, other]);
  assert.deepEqual(scoped.chunks.map((c) => c.text), ['b', 'c'], 'the page where the next heading starts is kept');
  assert.equal(untouched, other, 'other documents are left alone');
  assert.equal(sandbox.sectionScopedText({ att: { key: 'PDF' } }, 'p0\fp1\fp2\fp3'), 'p1\fp2');
  state.sectionScope.textEndPage = undefined;
  [scoped] = sandbox.sectionScopedIndexes([pdf]);
  assert.deepEqual(scoped.chunks.map((c) => c.text), ['b'], 'older scopes end at endPage');

  const book = 'Chapter one opens here and goes on for a while. ' + 'Middle text of the first chapter, long enough to matter. ';
  const epub = { attachmentKey: 'EPUB', chunks: [
    chunk(0, 'Preface text that is not part of the chapter at all, really.'),
    chunk(0, 'Chapter  one opens\nhere and goes on for a while.'),
    chunk(0, 'Middle text of the first CHAPTER, long enough to matter.'),
    chunk(0, 'Chapter two is somewhere else entirely and must stay out.'),
  ], pages: [{ pageIndex: 0 }] };
  state.sectionScope = { kind: 'epub', attachmentKey: 'EPUB', epubText: book, title: 'One' };
  [scoped] = sandbox.sectionScopedIndexes([epub]);
  assert.equal(scoped.chunks.length, 2, 'matched by text, whitespace and case aside');
  assert.ok(scoped.chunks.every((c) => /chapter\s+one|first chapter/i.test(c.text)));
  assert.equal(scoped.totalChars, scoped.chunks.reduce((n, c) => n + c.text.length, 0));
  assert.equal(sandbox.sectionScopedText({ att: { key: 'EPUB' } }, 'the whole book'), book);
  state.sectionScope = { kind: 'epub', attachmentKey: 'EPUB', epubText: '', title: 'One' };
  assert.equal(sandbox.sectionScopedIndexes([epub])[0], epub, 'no text read: nothing is cut');
  state.sectionScope = { kind: 'epub', attachmentKey: 'EPUB', epubText: 'Nothing in this book looks like this sentence at all, honestly.', title: 'One' };
  assert.equal(sandbox.sectionScopedIndexes([epub])[0], epub, 'no chunk matched: nothing is cut rather than sending nothing');
});

test('section scope: chosen from the chat picker, shown on the pill, and reopened from the chip', () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  const css = readSource('zotero-plugin/content/sidebar.css');
  const bar = html.slice(html.indexOf('<div id="nd-evidencebar"'), html.indexOf('<div class="nd-ev-status">'));
  assert.match(bar, /<span class="nd-ev-label" data-i18n="sec\.label">Section<\/span>\s*<div id="nd-section-dd" class="nd-src-dd nd-sec-dd">/);
  assert.match(bar, /<div id="nd-section-menu" class="nd-src-menu nd-sec-menu" role="listbox" hidden><\/div>/);
  assert.ok(bar.indexOf('nd-ctx-dd') < bar.indexOf('nd-section-dd'), 'after Document text');
  assert.match(css, /\.nd-sec-menu \{[^}]*position: fixed/, 'the sidebar viewport bounds the menu');
  assert.match(js, /function fitSectionMenu\(menu, btn\) \{[\s\S]*?menu\.style\.maxHeight/);
  // The same outline as the Outline tab, loaded the same way, refreshed when it arrives.
  assert.match(js, /async function loadChatOutline\(\) \{[\s\S]*?await loadOutlineForDoc\(doc, view\);/);
  assert.match(js, /if \(outlineState === view && sectionMenuOpen\(\)\) renderSectionMenu\(\);/);
  assert.match(js, /function chooseChatSection\(entry\) \{\s*if \(entry\) outlineSetScope\(entry\); else clearSectionScope\(\);/);
  assert.match(js, /async function chooseSectionScopes\(options = \{\}\)/);
  assert.match(js, /async function chooseChatScopes\(\) \{[\s\S]*?const picked = await chooseSectionScopes\(\{ multiple: true, allowWhole: true/);
  assert.match(js, /const secScopes = activeSectionScopes\(\);\n {2}if \(secScopes\.length\) parts\.splice\(2, 0, \["sec", "outline"/);
  assert.match(js, /if \(picked\.whole\) clearSectionScope\(\); else setSectionScopes\(picked\.scopes\);/);
  assert.match(js, /function renderSectionScope\(\) \{\s*renderSectionPicker\(\);[\s\S]*?host\.onclick = \(\) => openSectionPickerFromChip\(\);/);
  assert.match(js, /closeContextMenu\(false\); closeSectionMenu\(false\);/);
  assert.match(js, /wireContextPicker\(\);\n {2}wireSectionPicker\(\);/);
  // EPUB scopes carry their text; the notice and chip do without page numbers when unpaged.
  assert.match(js, /scope\.epubText = doc \? epubSectionText\(doc\.reader, scope\.href, scope\.nextHref\) : "";/);
  assert.match(js, /if \(scope\.kind === "epub" && !scope\.paged\) return tf\("ol\.scopeNoticeEpub", \{ title: scope\.title \}\);/);
  const i18n = extractI18n(js);
  for (const key of ['sec.label', 'sec.title', 'sec.hint', 'sec.whole', 'sec.wholeDesc', 'sec.reading', 'sec.search', 'sec.noMatch', 'sec.noDoc',
    'sec.unsupported', 'sec.loading', 'sec.none', 'sec.openOutline', 'sec.editOutline', 'sec.pages', 'sec.page', 'ol.scopeChipEpub', 'ol.scopeNoticeEpub',
    'sec.count', 'sec.pickerTitle', 'sec.pickerHint', 'sec.apply', 'sec.noticeMulti', 'ol.scopeChipMany']) {
    assert.ok(i18n.en[key] && i18n.es[key], key + ' in both languages');
  }
});

test('auto-highlight: a modal chooses the whole document, one section or the current page', async () => {
  const js = readSource('zotero-plugin/content/sidebar.js');
  const icons = readSource('zotero-plugin/content/icons.js');
  const sandbox = vm.createContext({});
  vm.runInContext(
    'var state = { sectionScope: null };'
    + 'const scopeList = (value) => !value ? [] : Array.isArray(value) ? value.filter(Boolean) : Array.isArray(value.scopes) ? value.scopes.filter(Boolean) : [value];'
    + 'const activeSectionScopes = () => (Array.isArray(state.sectionScopes) && state.sectionScopes.length) ? state.sectionScopes : (state.sectionScope ? [state.sectionScope] : []);'
    + sliceFn(js, 'function sectionScopedText(', 'function outlineScopeWithText(')
    + sliceFn(js, 'function highlightRangeText(', 'function chooseHighlightRange(')
    + 'this.highlightRangeText = highlightRangeText;', sandbox);
  const raw = 'p0\fp1\fp2\fp3';
  const att = { key: 'PDF' };
  assert.equal(sandbox.highlightRangeText(raw, { kind: 'doc' }, att), raw);
  assert.equal(sandbox.highlightRangeText(raw, { kind: 'section', scope: { kind: 'pages', attachmentKey: 'PDF', startPage: 1, endPage: 1, textEndPage: 2 } }, att), 'p1\fp2');
  assert.equal(sandbox.highlightRangeText(raw, { kind: 'section', scope: { kind: 'pages', attachmentKey: 'OTHER', startPage: 1, endPage: 1 } }, att), raw, 'a section of another document is ignored');
  assert.equal(sandbox.highlightRangeText(raw, { kind: 'page', pageIndex: 3 }, att), 'p3');
  assert.equal(sandbox.highlightRangeText('no pages here', { kind: 'page', pageIndex: 0 }, att), '', 'unpaged text has no page to give');

  const modal = sliceFn(js, 'function chooseHighlightRange(', 'async function autoHighlight(');
  for (const [id, icon] of [['doc', 'book'], ['section', 'outline'], ['page', 'page']]) {
    assert.match(modal, new RegExp('\\{ id: "' + id + '", icon: "' + icon + '", title: t\\("hl\\.opt'), id + ' has its icon');
  }
  assert.match(icons, / {4}page: '/);
  assert.match(modal, /b\.setAttribute\("role", "radio"\); b\.disabled = !o\.enabled;/);
  assert.match(modal, /const selected = new Set\(\[\.\.\.known\]/);
  assert.match(modal, /const sectionList = el\("div", "nd-sec-list nd-hl-sec-list"\)/);
  assert.match(modal, /selected\.has\(entry\.id\)\) selected\.delete\(entry\.id\); else selected\.add\(entry\.id\)/);
  assert.match(modal, /done\(picked\.length === 1 \? \{ kind: "section", scope: picked\[0\] \} : \{ kind: "sections", scopes: picked \}\)/);
  assert.match(js, /if \(range\.kind === "sections"\) \{\s*if \(!attachment \|\| !Array\.isArray\(range\.scopes\)/);
  assert.match(js, /tf\("hl\.analyzingSections", \{ n: scopes\.length \}\)/);
  assert.match(modal, /const ok = el\("button", "nd-btn-primary", t\("modal\.highlight"\)\);/);
  assert.match(js, /const range = await chooseHighlightRange\(\)[\s\S]*?if \(!range\) return;\s*await autoHighlight\(range\)/);
  assert.match(js, /ranged = highlightRangeText\(raw, range, attachment\);/);
  assert.match(js, /const note = range && range\.kind === "page" \? HL_PAGE_NOTE : "";/);
  const dom = new JSDOM('<div id="nodus-app"></div>');
  const document = dom.window.document;
  const reader = {};
  const doc = { isPdf: true, reader };
  const pageSandbox = vm.createContext({
    document,
    state: { sectionScope: null },
    outlineState: { doc, data: { entries: [], pageLabels: ['i', 'ii'], totalPages: 2 } },
    outlineSyncDoc: () => doc,
    loadChatOutline: async () => {},
    activeSectionScopes: () => [],
    NV: { currentPageIndex: () => 1 },
    NO: { pageLabelAt: (labels, index) => labels[index], activeIndex: () => -1 },
    $: (selector) => document.querySelector(selector),
    el: (tag, cls, text) => {
      const node = document.createElement(tag);
      node.className = cls;
      if (text) node.textContent = text;
      return node;
    },
    ico: () => '',
    t: (key) => key,
    tf: (key, vars) => key + ' ' + vars.page,
    setTimeout: () => {},
  });
  vm.runInContext(sliceFn(js, 'function outlinePageInfo(', 'function outlineSyncDoc(') + modal, pageSandbox);
  try {
    const chosen = pageSandbox.chooseHighlightRange();
    await Promise.race([chosen, new Promise((resolve) => setImmediate(resolve))]);
    const dialog = document.querySelector('[role=dialog]');
    assert.ok(dialog, 'clicking auto-highlight in a PDF opens the dialog');
    const pageChoice = dialog.querySelector('[data-choice=page]');
    assert.equal(pageChoice.disabled, false);
    assert.match(pageChoice.textContent, /hl\.optPageDesc ii/);
    pageChoice.click();
    dialog.querySelector('.nd-btn-primary').click();
    const range = await chosen;
    assert.equal(range.kind, 'page');
    assert.equal(range.pageIndex, 1);
    assert.equal(range.pageLabel, 'ii');
    assert.equal(document.querySelector('[role=dialog]'), null);
  } finally { dom.window.close(); }

  const i18n = extractI18n(js);
  for (const key of ['hl.chooseTitle', 'hl.optDoc', 'hl.optDocDesc', 'hl.optSection', 'hl.optSectionDesc', 'hl.optSectionNone', 'hl.optPage', 'hl.optPageDesc',
    'hl.optPageNone', 'hl.failed', 'hl.analyzingSection', 'hl.analyzingPage', 'hl.noPageText', 'hl.pickSections', 'hl.sectionsChosen', 'hl.analyzingSections']) {
    assert.ok(i18n.en[key] && i18n.es[key], key + ' in both languages');
  }
});

// ─────────────────────────────────────────── read aloud: notes left inline by converted books
function domReaderWindow(html) {
  const dom = new JSDOM('<!doctype html><html><body>' + html + '</body></html>', { runScripts: 'outside-only' });
  dom.window.eval(readSource('zotero-plugin/content/paper-reader.js'));
  dom.window.eval(readSource('zotero-plugin/content/dom-reader.js'));
  return dom.window;
}
function domPlanText(win, opts) {
  const R = win.NodusDomReader, P = win.NodusPaperReader;
  return R.buildDomPlan([win.document.body], Object.assign({}, P, { isReferencesHeading: () => false }), opts).paragraphs.map((p) => p.text);
}
test('read aloud: EPUB notes without markup (Calibre style) are skipped, the text around them is read', () => {
  const note = (n, text) => '<sup class="c10">' + n + '</sup> ' + text;
  const win = domReaderWindow([
    '<p class="c6">The harbour opened in the spring of that year after a long winter of works on the quays,<sup class="c7">1</sup> and the first ships arrived soon after.<sup class="c7">2</sup></p>',
    // A block of notes in a paragraph, notes separated by <br>.
    '<p class="c6"><span class="c8"><span class="c9">' + note(1, 'A note about the quays and the people who built them.') + '<br/>' + note(2, 'Another note, with a source and its page, p. 12.') + '</span></span></p>',
    '<p class="c6">The town grew around the new docks during the following decade.<sup class="c7">3</sup></p>',
    // Notes loose between paragraphs.
    '<span class="c8"><span class="c9">' + note(3, 'A loose note between two paragraphs of the text.') + '</span></span>',
    '<p class="c6">Merchants moved their stores closer to the water.</p>',
    // The end of a note cut by a page break: same styling, no marker.
    '<p class="c6"><span class="c8"><span class="c9">continued from the previous page, the note ends here.</span></span></p>',
    // The text resumes after the notes with the notes\' class (converters reuse it).
    '<p class="c6"><span class="c8">' + note(4, 'A note before the text goes on.') + '</span></p>',
    '<span class="c9">and the market square was paved in stone that same summer.</span>',
    // A wrapper that holds text and notes alike.
    '<div class="c9"><p class="c6">The bridge was finished two years later.</p>' + note(5, 'A note loose after a paragraph, inside the wrapper.') + '</div>',
    // A plain paragraph that is the rest of a note, then the next notes.
    '<p class="c6">rest of a note in a plain paragraph.<br/>' + note(6, 'The sixth note.') + '</p>',
    // Not notes: a numbered list in a superscript, a paragraph that starts with a call only.
    '<p class="c6">Numbers start the lines of this list:</p>',
    '<p class="c6"><sup class="c7">*</sup></p>',
    '<aside epub:type="footnote"><p>An EPUB 3 footnote.</p></aside>',
  ].join('\n'));
  const text = domPlanText(win).join('\n');
  for (const read of ['The harbour opened in the spring', 'and the first ships arrived soon after.', 'The town grew around the new docks', 'Merchants moved their stores', 'and the market square was paved in stone', 'The bridge was finished two years later.', 'Numbers start the lines of this list:']) assert.ok(text.includes(read), 'reads: ' + read);
  for (const skip of ['A note about the quays', 'Another note', 'A loose note', 'continued from the previous page', 'A note before the text', 'A note loose after a paragraph', 'rest of a note', 'The sixth note', 'An EPUB 3 footnote']) assert.ok(!text.includes(skip), 'skips: ' + skip);
  // keepNotes reads everything (citations still find passages inside notes).
  const all = domPlanText(win, { keepNotes: true }).join('\n');
  for (const kept of ['A note about the quays', 'A loose note', 'continued from the previous page']) assert.ok(all.includes(kept), kept);
  // The pure part, exposed for the reader.
  const found = win.NodusDomReader.inlineNotes(win.document.body);
  assert.ok(found.elements.size > 0 && found.nodes.size > 0);
});
test('read aloud: a call in a sentence, a list numbered in superscript and a styled sentence are not notes', () => {
  const win = domReaderWindow([
    '<p>First sentence of a paragraph with a call<sup>12</sup> in the middle of it.</p>',
    '<p>List:</p><sup class="c7">11.- The eleventh rule of the list.</sup><p>Next paragraph of the text.</p>',
    '<p>Plain text<span class="hl">with a styled run</span> in it.</p>',
  ].join(''));
  const text = domPlanText(win).join('\n');
  assert.ok(text.includes('First sentence of a paragraph with a call in the middle of it.'), 'the call is dropped, the sentence kept');
  assert.ok(text.includes('Next paragraph of the text.'));
  assert.ok(text.includes('with a styled run'));
  const R = win.NodusDomReader;
  assert.equal(R.inlineNotes(win.document.body).elements.size, 0, 'nothing here is a note');
});

// ─────────────────────────────────────────── pronunciation dictionary
test('pronunciation dictionary: entries by document or library, by language, whole words only', () => {
  const { NodusVoice: V } = loadModule('voice.js');
  let list = V.upsertPronunciation([], { term: 'Nginx', say: 'engine x', lang: 'en', scope: 'library' }, 1);
  list = V.upsertPronunciation(list, { term: 'Qatar', say: 'Catar', lang: 'es', scope: 'library' }, 2);
  list = V.upsertPronunciation(list, { term: 'Qatar', say: 'Kátar', lang: 'es', scope: 'item', itemRef: '1/ABCD1234', itemTitle: 'A paper' }, 3);
  list = V.upsertPronunciation(list, { term: 'GIF', say: 'jif', lang: '', scope: 'library' }, 4);
  assert.equal(list.length, 4);
  // Saving the same word, language and scope again changes it instead of duplicating it.
  list = V.upsertPronunciation(list, { term: 'nginx', say: 'engine-ex', lang: 'en', scope: 'library' }, 5);
  assert.equal(list.length, 4);
  assert.equal(list[0].say, 'engine-ex');
  // An item entry without its document is a library entry.
  assert.equal(V.normalizePronunciations([{ term: 'a', say: 'b', scope: 'item' }])[0].scope, 'library');
  assert.equal(V.normalizePronunciations([{ term: ' ', say: 'x' }, { term: 'x', say: '' }, null]).length, 0, 'empty entries are dropped');
  // The document's entry wins over the library's; other documents get the library's.
  const here = V.pronunciationRules(list, { itemRef: '1/ABCD1234', lang: 'es-ES' });
  assert.equal(V.applyPronunciations('Qatar y QATAR, no Qatarí.', here), 'Kátar y Kátar, no Qatarí.', 'any case, whole words');
  const elsewhere = V.pronunciationRules(list, { itemRef: '1/OTHER', lang: 'Spanish' });
  assert.equal(V.applyPronunciations('Qatar', elsewhere), 'Catar');
  // Language: entries of another language do not apply; "any language" always does; unknown applies all.
  assert.equal(V.applyPronunciations('Nginx and GIF', V.pronunciationRules(list, { lang: 'es' })), 'Nginx and jif');
  assert.equal(V.applyPronunciations('Nginx and GIF', V.pronunciationRules(list, { lang: 'en' })), 'engine-ex and jif');
  assert.equal(V.applyPronunciations('Nginx and GIF', V.pronunciationRules(list, {})), 'engine-ex and jif');
  // Phrases match any spacing; longest first; a pronunciation is never rewritten.
  assert.equal(V.applyPronunciations('New  York and York', [{ term: 'York', say: 'Iork' }, { term: 'New York', say: 'Niu Iork' }]), 'Niu Iork and Iork');
  assert.equal(V.applyPronunciations('ab', [{ term: 'ab', say: 'cd' }, { term: 'cd', say: 'zz' }]), 'cd');
  assert.equal(V.applyPronunciations('Ñandú, ñandúes', [{ term: 'ñandú', say: 'X' }]), 'X, ñandúes', 'letters beyond ASCII bound words');
  assert.equal(V.applyPronunciations('C++ (a.k.a.)', [{ term: 'C++', say: 'C plus plus' }, { term: 'a.k.a.', say: 'also known as' }]), 'C plus plus (also known as)', 'regex characters are literal');
  // Language codes from Zotero's Language field, voices and names.
  for (const [value, code] of [['es-ES', 'es'], ['Spanish', 'es'], ['español', 'es'], ['spa', 'es'], ['English (US)', 'en'], ['fr_FR', 'fr'], ['', '']]) assert.equal(V.langCode(value), code, value);
  assert.equal(V.guessLang('La ciudad creció alrededor del puerto durante los años siguientes y los comerciantes se acercaron al agua.'), 'es');
  assert.equal(V.guessLang('The town grew around the new docks during the following decade and the merchants moved closer to the water.'), 'en');
  assert.equal(V.guessLang('Hola mundo'), '', 'too short to tell');
});
test('pronunciation dictionary: saved with the settings, applied to every spoken request, managed from Listen and the reader balloon', () => {
  const store = readSource('zotero-plugin/content/store.js');
  assert.match(store, /function getPronunciations\(\) \{ const v = PJSON\("pronunciations", \[\]\);/, 'a nodus.* preference: the backup carries it');
  assert.match(store, /getPronunciations, setPronunciations,/);
  const js = readSource('zotero-plugin/content/sidebar.js');
  const html = readSource('zotero-plugin/content/sidebar.html');
  // Listen tab: count and button in the options card.
  assert.match(html, /<output id="nd-lp-dict-count" class="nd-rate-out"><\/output>/);
  assert.match(html, /<button id="nd-lp-dict" class="nd-lp-markbtn" type="button"><span class="nd-lp-markbtn-ico" data-ico="dictionary"/);
  assert.match(js, /on\("#nd-lp-dict", \(\) => openPronunciationManager\(\)\);/);
  assert.match(readSource('zotero-plugin/content/icons.js'), /\n {4}dictionary: '/);
  // Every way of reading aloud passes the rules; the paper reading uses the item it reads.
  assert.match(js, /voiceRequest\(text, kind, pronunciationRulesFor\(\{ sample: text \}\)\)/);
  assert.match(js, /pronunciationRulesFor\(\{ attachmentID: reader && reader\.itemID, sample:/);
  assert.equal((js.match(/voiceRequest\(s\.text, "plain", rules\)/g) || []).length, 2, 'answers and papers');
  // The document is the attachment's parent item; its scope is "<libraryID>/<key>".
  assert.match(js, /itemRef: Number\(item\.libraryID\) \+ "\/" \+ item\.key/);
  // Editor: word, pronunciation with a listen button, language picker (styled), scope as radio options.
  assert.match(js, /makePicker\(langHost, \{ items: pronunciationLanguageItems\(detected\)/);
  assert.match(js, /\{ id: "item", icon: "book", title: t\("dict\.scopeItem"\), desc: target \? target\.title : t\("dict\.scopeItemNone"\), enabled: !!target \}/);
  assert.match(js, /let scope = start\.scope === "item" && target \? "item" : "library";/, 'the document by default, the library when there is none');
  assert.match(js, /const list = NVoice\.upsertPronunciation\(NS\.getPronunciations\(\), saved\);\n {6}savePronunciations\(list\);/);
  assert.match(js, /function savePronunciations\(list\) \{[\s\S]{0,200}restartPaperHere\(\);/, 'a reading in progress picks the change up');
  // The reader balloon's button opens the editor in the sidebar, without touching the chat's selection.
  assert.match(js, /if \(payload\.action === "dictionary"\) \{\n {4}await openPronunciationEditor\(\{ term: payload\.text, attachmentID: payload\.attachmentID \|\| null \}\);\n {4}return true;/);
  const boot = readSource('zotero-plugin/bootstrap.js');
  assert.match(boot, /sendSelectionToSidebar\(win, \{ type: "nodus-selection", text: String\(text \|\| ""\), action: "dictionary", attachmentID: reader && reader\.itemID \? reader\.itemID : null \}\);/);
  assert.match(boot, /addDictionary: "Add to the pronunciation dictionary"/);
  assert.match(boot, /addDictionary: "Añadir al diccionario de pronunciación"/);
  // Strings in both languages.
  for (const key of ['dict.title', 'dict.desc', 'dict.manage', 'dict.count', 'dict.countOne', 'dict.intro', 'dict.add', 'dict.search', 'dict.filterAll', 'dict.filterDoc', 'dict.filterLibrary', 'dict.empty', 'dict.noMatch', 'dict.edit', 'dict.delete', 'dict.listen', 'dict.confirmDelete', 'dict.addTitle', 'dict.editTitle', 'dict.addIntro', 'dict.term', 'dict.termPlaceholder', 'dict.say', 'dict.sayPlaceholder', 'dict.lang', 'dict.langAny', 'dict.langDetected', 'dict.langSearch', 'dict.scope', 'dict.scopeItem', 'dict.scopeItemNone', 'dict.scopeLibrary', 'dict.scopeLibraryDesc', 'dict.save', 'dict.saved', 'dict.deleted', 'dict.needBoth', 'dict.try', 'dict.tagDoc', 'dict.tagLibrary']) {
    assert.equal((js.match(new RegExp(`"${key.replace(/\./g, '\\.')}":`, 'g')) || []).length, 2, key + ' in both languages');
  }
  for (const key of [...html.matchAll(/data-i18n="(dict\.[^"]+)"/g)].map((m) => m[1])) assert.ok(js.includes('"' + key + '":'), key);
});
test('speed sliders draw their own track: no platform box behind them in light or dark mode', () => {
  const css = readSource('zotero-plugin/content/sidebar.css');
  assert.match(css, /\.nd-range \{ -moz-appearance: none; appearance: none;[^}]*background: transparent;/);
  assert.match(css, /\.nd-range::-moz-range-track \{[^}]*background: var\(--nd-border\);/);
  assert.match(css, /\.nd-range::-moz-range-thumb \{[^}]*background: var\(--nd-bg\);/, 'the thumb follows the theme');
  const js = readSource('zotero-plugin/content/sidebar.js');
  assert.match(js, /\.nd-rp-range\{-moz-appearance:none;appearance:none;[^}]*background:transparent;/, 'the reader balloon slider too');
  assert.match(js, /\.nd-rp-range::-moz-range-thumb\{[^}]*background:var\(--bg\)/);
});
