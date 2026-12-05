// Full backup of Nodus for Zotero: export every piece of plugin data into one zip, and put
// a zip back. What goes in, and the layout, are in backup-core.sys.mjs.
//
// Import happens in two steps. stage() checks the zip and unpacks the chosen sections into
// <profile>/nodus-backup-pending/. applyPending() runs when Zotero starts, before any part
// of the plugin opens its files, and moves the staged files into place. What it replaces is
// moved aside to nodus-backup-replaced/<time>/ (the last restore only), never deleted.

import * as core from "./backup-core.sys.mjs";
import { ZipWriter, openZip } from "./backup-zip.sys.mjs";

const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");

const PENDING = "nodus-backup-pending";
const REPLACED = "nodus-backup-replaced";
const PREF_BRANCH = "extensions.zotero.";
const LAST_RESTORE = "nodus.backupLastRestore";
const LAST_EXPORT = "nodus.backupLastExport";
const FLUSH_BYTES = 8 * 1024 * 1024;
const JSON_SCAN_LIMIT = 48 * 1024 * 1024;

function roots() { return { profile: PathUtils.profileDir, data: Zotero.DataDirectory.dir }; }
function absPath(root, rel) { return PathUtils.join(roots()[root], ...String(rel).split("/")); }
const pendingDir = () => PathUtils.join(PathUtils.profileDir, PENDING);
const baseName = (p) => String(p).split(/[\\/]/).pop();

async function exists(path) { try { return await IOUtils.exists(path); } catch (e) { return false; } }

/** Files under a directory, recursively: [{ abs, rel, size, mtime }]. */
async function walk(dir, rel, out) {
  let children = [];
  try { children = await IOUtils.getChildren(dir); } catch (e) { return out; }
  for (const child of children.sort()) {
    const name = baseName(child);
    let info;
    try { info = await IOUtils.stat(child); } catch (e) { continue; }
    if (info.type === "directory") await walk(child, rel + "/" + name, out);
    else if (info.type === "regular" && !core.skipFile(name)) out.push({ abs: child, rel: rel + "/" + name, size: info.size, mtime: info.lastModified });
  }
  return out;
}

/** Every file of a section that exists on this computer. */
async function sectionFiles(sec) {
  const files = [];
  for (const source of sec.sources) {
    const path = absPath(source.root, source.path);
    let info;
    try { info = await IOUtils.stat(path); } catch (e) { continue; }
    if (source.dir && info.type === "directory") {
      for (const f of await walk(path, source.path, [])) files.push({ ...f, root: source.root, source });
    } else if (!source.dir && info.type === "regular") {
      files.push({ abs: path, rel: source.path, size: info.size, mtime: info.lastModified, root: source.root, source });
    }
  }
  return files;
}

// ───────────────────────────── Zotero notes
/** Every note of every user and group library (not in the trash), as backup "files" built on demand. */
async function noteFiles(sec) {
  const source = sec.sources[0];
  const out = [];
  for (const library of Zotero.Libraries.getAll()) {
    if (!["user", "group"].includes(library.libraryType)) continue;
    const search = new Zotero.Search();
    search.libraryID = library.libraryID;
    search.addCondition("itemType", "is", "note");
    search.addCondition("deleted", "false");
    const items = await Zotero.Items.getAsync(await search.search());
    for (const item of items) {
      if (!item || item.deleted || (item.parentItem && item.parentItem.deleted)) continue;
      out.push({
        root: source.root, rel: core.noteRel(item.libraryID, item.key), source,
        size: (item.getNote() || "").length, mtime: Date.parse(String(item.dateModified).replace(" ", "T") + "Z") || Date.now(),
        build: () => noteBytes(item),
      });
    }
  }
  return out;
}
function base64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
/** One note as JSON: its HTML, where it sits (parent, collections), tags, related items and embedded images. */
async function noteBytes(item) {
  const related = [];
  try {
    for (const uri of item.getRelationsByPredicate(Zotero.Relations.relatedItemPredicate) || []) {
      const id = Zotero.URI.getURIItemID(uri);
      const other = id ? Zotero.Items.get(id) : null;
      if (other) related.push({ libraryID: other.libraryID, key: other.key });
    }
  } catch (e) {}
  const images = [];
  for (const id of item.getAttachments ? item.getAttachments() : []) {
    const att = Zotero.Items.get(id);
    if (!att || att.attachmentLinkMode !== Zotero.Attachments.LINK_MODE_EMBEDDED_IMAGE) continue;
    try {
      const path = await att.getFilePathAsync();
      if (path) images.push({ key: att.key, contentType: att.attachmentContentType || "", data: base64(await IOUtils.read(path)) });
    } catch (e) {}
  }
  const record = {
    format: core.NOTE_FORMAT, version: 1, libraryID: item.libraryID, key: item.key,
    parentKey: item.parentKey || null, dateAdded: item.dateAdded, dateModified: item.dateModified,
    title: item.getNoteTitle() || "", html: item.getNote() || "",
    collectionKeys: (item.getCollections() || []).map((id) => { const c = Zotero.Collections.get(id); return c ? c.key : null; }).filter(Boolean),
    tags: (item.getTags() || []).map((t) => ({ tag: t.tag, type: t.type || 0 })),
    related, images,
  };
  return new TextEncoder().encode(JSON.stringify(record));
}

// ───────────────────────────── preferences
function readPrefs() {
  const branch = Services.prefs.getBranch(PREF_BRANCH);
  const out = [];
  for (const name of branch.getChildList("nodus.")) {
    if (!branch.prefHasUserValue(name)) continue;
    try {
      const type = branch.getPrefType(name);
      if (type === branch.PREF_STRING) out.push({ name, type: "string", value: branch.getStringPref(name) });
      else if (type === branch.PREF_INT) out.push({ name, type: "number", value: branch.getIntPref(name) });
      else if (type === branch.PREF_BOOL) out.push({ name, type: "boolean", value: branch.getBoolPref(name) });
    } catch (e) {}
  }
  return out;
}
function writePrefs(list) {
  const branch = Services.prefs.getBranch(PREF_BRANCH);
  let n = 0;
  for (const p of core.importablePrefs({ prefs: list })) {
    const set = () => {
      if (p.type === "string") branch.setStringPref(p.name, p.value);
      else if (p.type === "number") branch.setIntPref(p.name, p.value);
      else branch.setBoolPref(p.name, p.value);
    };
    try { set(); n++; } catch (e) { try { branch.clearUserPref(p.name); set(); n++; } catch (x) { Zotero.logError(x); } }
  }
  return n;
}

// ───────────────────────────── semantic index database
/** A consistent copy of a SQLite database that may be open: VACUUM INTO, else a plain copy. */
async function sqliteSnapshot(src) {
  const out = PathUtils.join(PathUtils.tempDir, "nodus-backup-" + Date.now() + "-" + baseName(src));
  let db = null;
  try {
    db = new Zotero.DBConnection(src);
    await db.queryAsync("VACUUM INTO ?", [out]);
  } catch (e) {
    Zotero.debug("[Nodus backup] VACUUM INTO failed, copying the file: " + e);
    await IOUtils.remove(out, { ignoreAbsent: true });
    await IOUtils.copy(src, out);
  } finally {
    if (db) { try { await db.closeDatabase(true); } catch (e) {} }
  }
  return out;
}
/** After a restore: the index rows point at this computer's files and libraries. */
async function fixEvidenceDatabase(path, dir, map) {
  if (!(await exists(path))) return;
  const db = new Zotero.DBConnection(path);
  try {
    const rows = await db.queryAsync("SELECT library_id, attachment_key, data_path, vector_path FROM evidence_indexes");
    await db.executeTransaction(async () => {
      for (const r of rows || []) {
        const lib = Number(r.library_id);
        const to = map && map[lib] != null ? Number(map[lib]) : lib;
        await db.queryAsync("UPDATE evidence_indexes SET library_id=?, data_path=?, vector_path=? WHERE library_id=? AND attachment_key=?", [
          -to, PathUtils.join(dir, core.remapName(baseName(r.data_path), map)), PathUtils.join(dir, core.remapName(baseName(r.vector_path), map)), lib, String(r.attachment_key),
        ]);
      }
      await db.queryAsync("UPDATE evidence_indexes SET library_id = -library_id WHERE library_id < 0");
    });
  } catch (e) {
    Zotero.logError(e);
  } finally {
    try { await db.closeDatabase(true); } catch (e) {}
  }
}

// ───────────────────────────── Zotero items and libraries
function describeLibrary(libraryID) {
  const lib = Zotero.Libraries.get(libraryID);
  if (!lib) return { libraryID, type: "unknown", groupID: null, name: "" };
  const type = lib.libraryType;
  return { libraryID, type, groupID: type === "group" ? Zotero.Groups.getGroupIDFromLibraryID(libraryID) : null, name: lib.name || "" };
}
function describeItem(ref) {
  const out = { libraryID: ref.libraryID, key: ref.key, exists: false, files: ref.files };
  try {
    const item = Zotero.Items.getByLibraryAndKey(ref.libraryID, ref.key);
    if (!item) return out;
    out.exists = true;
    out.itemType = Zotero.ItemTypes.getName(item.itemTypeID);
    const top = item.isTopLevelItem() ? item : Zotero.Items.get(item.parentItemID) || item;
    if (top !== item) out.parentKey = top.key;
    out.title = top.getDisplayTitle ? top.getDisplayTitle() : top.getField("title");
    const date = top.isRegularItem && top.isRegularItem() ? top.getField("date", true, true) : "";
    if (date) out.year = String(date).slice(0, 4);
    const doi = top.isRegularItem && top.isRegularItem() ? top.getField("DOI") : "";
    if (doi) out.DOI = doi;
  } catch (e) {}
  return out;
}
function hereLibraries() {
  return {
    userLibraryID: Zotero.Libraries.userLibraryID,
    groupLibraryID: (groupID) => { try { return Zotero.Groups.getLibraryIDFromGroupID(groupID) || null; } catch (e) { return null; } },
  };
}

// ───────────────────────────── zip files on disk
async function zipFromFile(path, env) {
  const info = await IOUtils.stat(path);
  return openZip((offset, length) => IOUtils.read(path, { offset, maxBytes: length }), info.size, { env });
}
async function readJsonEntry(zip, name) {
  const entry = zip.find(name);
  if (!entry) return null;
  return JSON.parse(new TextDecoder().decode(await zip.readEntry(entry)));
}

let busy = null;
function guard(kind, fn) {
  if (busy) throw new Error("BACKUP_BUSY");
  busy = kind;
  return Promise.resolve().then(fn).finally(() => { busy = null; });
}

export const BackupService = {
  SECTIONS: core.SECTIONS,
  core,
  busy: () => busy,

  /** What each section holds on this computer: [{ id, files, bytes }]. */
  async summary() {
    const out = [];
    for (const sec of core.SECTIONS) {
      if (sec.prefs) { const prefs = core.exportablePrefs(readPrefs()); out.push({ id: sec.id, files: prefs.length, bytes: JSON.stringify(prefs).length, prefs: true }); continue; }
      const files = sec.zoteroNotes ? await noteFiles(sec) : await sectionFiles(sec);
      out.push({ id: sec.id, files: files.length, bytes: files.reduce((n, f) => n + f.size, 0) });
    }
    return out;
  },

  /**
   * Writes the backup to `path`. `sections` defaults to all; `env` is a window (deflate);
   * onProgress({ phase, section, done, total }) is called as files are written.
   */
  exportTo(path, { sections = core.SECTION_IDS, env, onProgress } = {}) {
    return guard("export", async () => {
      const chosen = core.SECTIONS.filter((s) => sections.includes(s.id));
      const tmp = path + ".part";
      await IOUtils.remove(tmp, { ignoreAbsent: true });
      await IOUtils.write(tmp, new Uint8Array(0));
      let pending = [], pendingLen = 0;
      const flush = async () => {
        if (!pendingLen) return;
        const all = new Uint8Array(pendingLen);
        let at = 0; for (const b of pending) { all.set(b, at); at += b.length; }
        pending = []; pendingLen = 0;
        await IOUtils.write(tmp, all, { mode: "append" });
      };
      const zip = new ZipWriter(async (bytes) => {
        if (bytes.length >= FLUSH_BYTES) { await flush(); await IOUtils.write(tmp, bytes, { mode: "append" }); return; }
        pending.push(bytes); pendingLen += bytes.length;
        if (pendingLen >= FLUSH_BYTES) await flush();
      }, { env });
      const refs = core.createRefIndex();
      const stats = [];
      let prefCount = 0;
      try {
        const plan = [];
        for (const sec of chosen) plan.push({ sec, files: sec.prefs ? [] : sec.zoteroNotes ? await noteFiles(sec) : await sectionFiles(sec) });
        const total = plan.reduce((n, p) => n + p.files.reduce((m, f) => m + f.size, 0), 0) || 1;
        let done = 0;
        for (const { sec, files } of plan) {
          const st = { id: sec.id, files: 0, bytes: 0 };
          if (sec.prefs) {
            const prefs = core.exportablePrefs(readPrefs());
            prefCount = prefs.length;
            const body = JSON.stringify({ prefs }, null, 2);
            await zip.add(core.PREFS_ENTRY, body);
            st.files = prefs.length; st.bytes = body.length;
          }
          for (const f of files) {
            const name = core.entryName(sec.id, f.root, f.rel);
            let bytes, snapshot = null;
            try {
              if (f.build) bytes = await f.build();
              else if (f.source.sqlite && baseName(f.rel) === f.source.sqlite) { snapshot = await sqliteSnapshot(f.abs); bytes = await IOUtils.read(snapshot); }
              else bytes = await IOUtils.read(f.abs);
            } catch (e) {
              Zotero.debug("[Nodus backup] skipped unreadable " + f.rel + ": " + e);
              done += f.size; continue;
            } finally {
              if (snapshot) await IOUtils.remove(snapshot, { ignoreAbsent: true }).catch(() => {});
            }
            const ref = core.refFromName(baseName(f.rel));
            if (ref) refs.add([ref], name);
            if (/\.json$/i.test(f.rel) && bytes.length <= JSON_SCAN_LIMIT) {
              try { refs.add(core.refsFromJson(JSON.parse(new TextDecoder().decode(bytes))), name); } catch (e) {}
            }
            await zip.add(name, bytes, { mtime: f.mtime });
            st.files++; st.bytes += bytes.length;
            done += f.size;
            if (onProgress) onProgress({ phase: "files", section: sec.id, done, total });
          }
          stats.push(st);
        }
        const libIDs = new Set(refs.libraries());
        libIDs.add(Zotero.Libraries.userLibraryID);
        const libraries = [...libIDs].sort((a, b) => a - b).map(describeLibrary);
        const items = refs.list().map(describeItem);
        await zip.add("items.json", JSON.stringify({ libraries, items }, null, 2));
        const manifest = core.buildManifest({
          createdAt: Date.now(), pluginVersion: BackupService.pluginVersion || "", zoteroVersion: Zotero.version, platform: Services.appinfo.OS || "",
          sections: stats, libraries, items: items.length, prefs: prefCount,
        });
        await zip.add("README.txt", core.readme(manifest));
        await zip.add("manifest.json", JSON.stringify(manifest, null, 2));
        if (onProgress) onProgress({ phase: "finish", done: total, total });
        await zip.finish();
        await flush();
        await IOUtils.remove(path, { ignoreAbsent: true });
        await IOUtils.move(tmp, path);
        const size = (await IOUtils.stat(path)).size;
        Zotero.Prefs.set(LAST_EXPORT, JSON.stringify({ at: Date.now(), size, sections: stats.map((s) => s.id) }));
        return { path, size, manifest };
      } catch (e) {
        await IOUtils.remove(tmp, { ignoreAbsent: true }).catch(() => {});
        throw e;
      }
    });
  },

  /** Reads a backup's manifest and says how it fits this Zotero. */
  async inspect(path, { env } = {}) {
    const zip = await zipFromFile(path, env);
    const manifest = core.checkManifest(await readJsonEntry(zip, "manifest.json"));
    const itemsDoc = (await readJsonEntry(zip, "items.json")) || { libraries: [], items: [] };
    const { map, missing } = core.libraryMap(itemsDoc.libraries || manifest.libraries, hereLibraries());
    let found = 0, total = 0;
    for (const it of itemsDoc.items || []) {
      total++;
      const lib = map[it.libraryID] != null ? map[it.libraryID] : it.libraryID;
      try { if (Zotero.Items.getByLibraryAndKey(lib, it.key)) found++; } catch (e) {}
    }
    const present = new Map();
    for (const e of zip.entries) {
      const sec = e.name === core.PREFS_ENTRY ? "settings" : (core.placeEntry(e.name) || {}).section;
      if (!sec) continue;
      const p = present.get(sec) || { files: 0, bytes: 0 };
      p.files++; p.bytes += e.size; present.set(sec, p);
    }
    const sections = manifest.sections.map((s) => ({ ...s, inZip: present.has(s.id) })).filter((s) => core.section(s.id));
    return { manifest, sections, libraries: { map, missing }, items: { total, found } };
  },

  /** Unpacks the chosen sections for the next start of Zotero. */
  stage(path, { sections, env, onProgress } = {}) {
    return guard("import", async () => {
      const zip = await zipFromFile(path, env);
      const manifest = core.checkManifest(await readJsonEntry(zip, "manifest.json"));
      const itemsDoc = (await readJsonEntry(zip, "items.json")) || { libraries: [] };
      const chosen = new Set((sections || core.SECTION_IDS).filter((id) => core.section(id)));
      const dir = pendingDir();
      await IOUtils.remove(dir, { recursive: true, ignoreAbsent: true });
      await IOUtils.makeDirectory(PathUtils.join(dir, "files"), { createAncestors: true });
      const wanted = zip.entries.filter((e) => !e.dir && (e.name === core.PREFS_ENTRY ? chosen.has("settings") : (() => { const p = core.placeEntry(e.name); return p && chosen.has(p.section); })()));
      const total = wanted.reduce((n, e) => n + e.size, 0) || 1;
      let done = 0, files = 0, prefs = [];
      const placed = new Set();
      try {
        for (const e of wanted) {
          const bytes = await zip.readEntry(e);
          if (e.name === core.PREFS_ENTRY) {
            prefs = core.importablePrefs(JSON.parse(new TextDecoder().decode(bytes)));
          } else {
            const target = PathUtils.join(dir, "files", ...e.name.split("/"));
            await IOUtils.makeDirectory(PathUtils.parent(target), { createAncestors: true, ignoreExisting: true });
            await IOUtils.write(target, bytes);
            placed.add(core.placeEntry(e.name).section);
            files++;
          }
          done += e.size;
          if (onProgress) onProgress({ phase: "files", done, total });
        }
        if (prefs.length) placed.add("settings");
        const { map, missing } = core.libraryMap(itemsDoc.libraries || manifest.libraries, hereLibraries());
        const plan = { createdAt: Date.now(), from: { createdAt: manifest.createdAt, plugin: manifest.plugin, zotero: manifest.zotero }, sections: [...placed], map, missing, prefs };
        await IOUtils.writeUTF8(PathUtils.join(dir, "plan.json"), JSON.stringify(plan));
        return { files, prefs: prefs.length, sections: [...placed], missingLibraries: missing };
      } catch (e) {
        await IOUtils.remove(dir, { recursive: true, ignoreAbsent: true }).catch(() => {});
        throw e;
      }
    });
  },

  async hasPending() { return exists(PathUtils.join(pendingDir(), "plan.json")); },
  async cancelPending() { await IOUtils.remove(pendingDir(), { recursive: true, ignoreAbsent: true }); },

  /**
   * Puts a staged backup in place. Called by bootstrap before any part of the plugin
   * opens its files; safe to call when nothing is staged.
   */
  async applyPending() {
    const dir = pendingDir();
    const planPath = PathUtils.join(dir, "plan.json");
    if (!(await exists(planPath))) return null;
    let plan;
    try { plan = JSON.parse(await IOUtils.readUTF8(planPath)); } catch (e) { Zotero.logError(e); await IOUtils.remove(dir, { recursive: true, ignoreAbsent: true }); return null; }
    const map = plan.map || {};
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const result = { at: Date.now(), sections: [], replaced: 0, from: plan.from || null, errors: 0 };
    // Only the last restore's replaced files are kept.
    for (const root of ["profile", "data"]) await IOUtils.remove(PathUtils.join(roots()[root], REPLACED), { recursive: true, ignoreAbsent: true }).catch(() => {});
    for (const id of plan.sections || []) {
      const sec = core.section(id);
      if (!sec || sec.prefs) continue;
      for (const source of sec.sources) {
        const staged = PathUtils.join(dir, "files", sec.id, source.root, ...source.path.split("/"));
        if (!(await exists(staged))) continue;
        const target = absPath(source.root, source.path);
        try {
          if (await exists(target)) {
            const aside = PathUtils.join(roots()[source.root], REPLACED, stamp, ...source.path.split("/"));
            await IOUtils.makeDirectory(PathUtils.parent(aside), { createAncestors: true, ignoreExisting: true });
            await IOUtils.move(target, aside);
            result.replaced++;
          }
          await IOUtils.makeDirectory(PathUtils.parent(target), { createAncestors: true, ignoreExisting: true });
          await IOUtils.move(staged, target);
          if (!core.isIdentity(map)) await remapTree(target, source, map);
          if (source.sqlite) await fixEvidenceDatabase(PathUtils.join(target, source.sqlite), target, map);
        } catch (e) { Zotero.logError(e); result.errors++; }
      }
      result.sections.push(id);
    }
    if (Array.isArray(plan.prefs) && plan.prefs.length) {
      writePrefs(plan.prefs);
      result.sections.push("settings");
    }
    await IOUtils.remove(dir, { recursive: true, ignoreAbsent: true }).catch(() => {});
    Zotero.Prefs.set(LAST_RESTORE, JSON.stringify(result));
    Zotero.debug("[Nodus backup] restored " + JSON.stringify(result));
    return result;
  },

  lastExport() { try { return JSON.parse(Zotero.Prefs.get(LAST_EXPORT) || "null"); } catch (e) { return null; } },
  lastRestore() { try { return JSON.parse(Zotero.Prefs.get(LAST_RESTORE) || "null"); } catch (e) { return null; } },
};

/** File names and JSON contents moved to this computer's libraries. */
async function remapTree(target, source, map) {
  const files = source.dir ? await walk(target, "", []) : [{ abs: target }];
  for (const f of files) {
    let path = f.abs;
    const name = baseName(path), renamed = core.remapName(name, map);
    if (renamed !== name) {
      const to = PathUtils.join(PathUtils.parent(path), renamed);
      try { await IOUtils.move(path, to, { noOverwrite: true }); path = to; } catch (e) { Zotero.logError(e); }
    }
    if (!/\.json$/i.test(path)) continue;
    try {
      const text = await IOUtils.readUTF8(path);
      const doc = JSON.parse(text);
      const moved = core.remapJson(doc, map);
      const out = JSON.stringify(moved);
      if (out !== JSON.stringify(doc)) await IOUtils.writeUTF8(path, out);
    } catch (e) {}
  }
}
