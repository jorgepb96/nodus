// Full backup of Nodus for Zotero: what goes into the zip, how it is laid out, and how a
// backup made on one computer lands on another. Pure: no Zotero, no files; tested in Node.
//
// Layout of the zip:
//   manifest.json                     format, versions, sections, libraries, counts
//   items.json                        every Zotero item the data refers to, by library and key,
//                                     with the files that mention it
//   README.txt                        the same, for a person
//   settings/prefs.json               every nodus.* preference, without keys or tokens
//   <section>/<root>/<path>           the files, as they are on disk; <root> is "profile"
//                                     (the Zotero profile) or "data" (the Zotero data directory)
//
// API keys, tokens and sign-ins never enter a backup (they live in the system's password
// store), nor do downloaded models, runtimes and voices, nor logs and temporary files.

export const FORMAT = "nodus-zotero-backup";
export const FORMAT_VERSION = 1;
export const PREFS_ENTRY = "settings/prefs.json";

/**
 * Every place the plugin keeps data. A source is one file or one directory under a root.
 * `skip` names subpaths never copied (models, runtimes, logs). `sqlite` names a database
 * inside a directory that must be copied through SQLite, not as a raw file.
 */
export const SECTIONS = [
  { id: "settings", icon: "gear", prefs: true, sources: [] },
  { id: "chats", icon: "message", sources: [{ root: "profile", path: "nodus-zotero-conversations.json" }] },
  { id: "concepts", icon: "bulb", sources: [{ root: "profile", path: "nodus-zotero-concepts.json" }] },
  { id: "visuals", icon: "image", sources: [{ root: "profile", path: "nodus-zotero-posters", dir: true }] },
  { id: "podcasts", icon: "waveform", sources: [{ root: "profile", path: "nodus-zotero-podcasts", dir: true }] },
  { id: "quizzes", icon: "exam", sources: [{ root: "profile", path: "nodus-zotero-quiz", dir: true }] },
  { id: "outlines", icon: "outline", sources: [{ root: "profile", path: "nodus-zotero-outlines", dir: true }] },
  { id: "narration", icon: "volume", sources: [{ root: "profile", path: "nodus-zotero-audio", dir: true }] },
  { id: "canvas", icon: "canvas", sources: [{ root: "data", path: "nodus-canvas", dir: true }] },
  // Advanced documents, their images, versions, drafts and inbox. Zotero notes are in Zotero.
  { id: "notepad", icon: "pencil", sources: [{ root: "data", path: "nodus-notepad", dir: true }] },
  // Zotero's own notes (every library). They live in Zotero's database, so the backup
  // writes one JSON per note; on restore Notepad puts back the ones that are missing.
  { id: "notes", icon: "notes", zoteroNotes: true, sources: [{ root: "data", path: "nodus-notepad-notes", dir: true }] },
  { id: "reading", icon: "book", sources: [{ root: "data", path: "nodus-reading.json" }] },
  { id: "properties", icon: "sliders", sources: [{ root: "data", path: "nodus-custom-properties.json" }] },
  { id: "citations", icon: "link", sources: [{ root: "data", path: "nodus-citations.json" }] },
  { id: "translations", icon: "languages", sources: [
    { root: "data", path: "nodus-translations", dir: true },
    { root: "profile", path: "nodus-zotero-translate/queue.json" },
    { root: "profile", path: "nodus-zotero-translate/jobs", dir: true },
  ] },
  { id: "semantic", icon: "search", sources: [
    { root: "profile", path: "nodus-zotero-evidence", dir: true, sqlite: "nodus-evidence.sqlite" },
    { root: "profile", path: "nodus-zotero-indexes", dir: true },
  ] },
];
export const SECTION_IDS = SECTIONS.map((s) => s.id);
export const section = (id) => SECTIONS.find((s) => s.id === id) || null;

/** Never in a backup: what is downloaded again or rebuilt, and what is only for this run. */
export const EXCLUDED = [
  { root: "profile", path: "nodus-zotero-tts", why: "models" },
  { root: "profile", path: "nodus-zotero-translate/runtime", why: "models" },
  { root: "profile", path: "nodus-zotero-translate/interpreter", why: "models" },
  { root: "profile", path: "nodus-zotero-translate/home", why: "models" },
  { root: "profile", path: "nodus-zotero-translate/driver", why: "models" },
  { root: "profile", path: "nodus-zotero-translate/logs", why: "logs" },
  { root: "profile", path: "nodus-zotero-citations", why: "cache" },
];

/** Temporary and journal files are not data. */
export function skipFile(name) {
  const n = String(name || "");
  return !n || n === ".DS_Store" || n === "Thumbs.db" || n.endsWith(".") || /\.(tmp|part|partial|lock|crdownload)$/i.test(n)
    || /-(wal|shm|journal)$/i.test(n) || /^\.~|~$/.test(n);
}

const SAFE_PART = /^[^/\\\0]+$/;
/** The zip path of a file: <section>/<root>/<relative path>. */
export function entryName(sectionId, root, rel) {
  const parts = String(rel).split("/");
  if (!section(sectionId) || !["profile", "data"].includes(root) || !parts.every((p) => SAFE_PART.test(p) && p !== "." && p !== "..")) throw new Error("BACKUP_BAD_PATH");
  return sectionId + "/" + root + "/" + parts.join("/");
}

/**
 * Where a zip entry may go back to: only inside one of its section's declared sources.
 * Returns { section, root, rel, source } or null for anything else (a crafted backup
 * cannot write elsewhere).
 */
export function placeEntry(name) {
  const parts = String(name || "").split("/");
  if (parts.length < 3 || parts.some((p) => !SAFE_PART.test(p) || p === "." || p === "..")) return null;
  const [sectionId, root, ...relParts] = parts;
  const sec = section(sectionId);
  if (!sec || !["profile", "data"].includes(root)) return null;
  const rel = relParts.join("/");
  for (const source of sec.sources) {
    if (source.root !== root) continue;
    if (rel === source.path && !source.dir) return { section: sectionId, root, rel, source };
    if (source.dir && rel.startsWith(source.path + "/")) {
      if (skipFile(relParts[relParts.length - 1])) return null;
      return { section: sectionId, root, rel, source };
    }
  }
  return null;
}

// ───────────────────────────── preferences
const SECRET_PREF = /(^|\.)(key|keys|apikey|api_key|token|tokens|secret|secrets|password|passwords|oauth|credential|credentials|auth|session)(\.|$)/i;
const SECRET_FIELD = /^(api[-_]?key|apikeys?|token|access[-_]?token|refresh[-_]?token|id[-_]?token|secret|client[-_]?secret|password|authorization|bearer|cookie)$/i;

/** A preference name (after "nodus.") that may hold a key or a token. */
export function isSecretPref(name) { return SECRET_PREF.test(String(name || "").replace(/^nodus\./, "")); }

/** Removes key-like fields from a JSON value, at any depth. */
export function scrubSecrets(value, depth = 0) {
  if (depth > 40 || value == null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => scrubSecrets(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SECRET_FIELD.test(k) && (typeof v === "string" || v == null)) continue;
    out[k] = scrubSecrets(v, depth + 1);
  }
  return out;
}

/**
 * Preferences for the backup: [{name, type, value}] → the same list without secrets.
 * A string holding JSON is scrubbed field by field.
 */
export function exportablePrefs(list) {
  const out = [];
  for (const p of list || []) {
    if (!p || typeof p.name !== "string" || !p.name.startsWith("nodus.") || isSecretPref(p.name)) continue;
    if (!["string", "number", "boolean"].includes(p.type)) continue;
    let value = p.value;
    if (p.type === "string" && /^\s*[[{]/.test(value)) {
      try { const parsed = JSON.parse(value); const clean = scrubSecrets(parsed); if (JSON.stringify(clean) !== JSON.stringify(parsed)) value = JSON.stringify(clean); } catch (e) {}
    }
    out.push({ name: p.name, type: p.type, value });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Preferences from a backup that may be applied: the same filter again, never trusted. */
export function importablePrefs(doc) {
  const list = doc && Array.isArray(doc.prefs) ? doc.prefs : [];
  return exportablePrefs(list.filter((p) => p && typeof p.value === p.type && (p.type !== "number" || Number.isInteger(p.value))));
}

// ───────────────────────────── Zotero items the data refers to
const KEY = /^[A-Z0-9]{8}$/;
const NAME_REF = /^(\d{1,9})-([A-Z0-9]{8})(?=$|[.\-_])/;
const STRING_REFS = /(^|[:,])(\d{1,9}):([A-Z0-9]{8})(?=$|[,:])/g;

// ───────────────────────────── Zotero notes
export const NOTES_DIR = "nodus-notepad-notes";
export const NOTE_FORMAT = "nodus-zotero-note";
/** Where one backed-up note goes: nodus-notepad-notes/<libraryID>-<KEY>.json (remapped like any item file). */
export function noteRel(libraryID, key) {
  if (!Number.isInteger(Number(libraryID)) || !KEY.test(String(key || ""))) throw new Error("BACKUP_BAD_NOTE");
  return NOTES_DIR + "/" + Number(libraryID) + "-" + key + ".json";
}
/**
 * What restoring a backed-up note does, given the item with its key in Zotero now
 * ({ isNote, html } or null). A note is never overwritten: when Zotero's note differs,
 * the backed-up text goes into the note's history in Notepad, where it can be restored.
 *   create   the note is missing: recreate it with its key
 *   same     Zotero has the same text
 *   history  Zotero's note differs: keep it, offer the backup as a version
 *   copy     the key now belongs to another kind of item: recreate it with a new key
 *   skip     not a backed-up note
 */
export function noteRestoreAction(record, current) {
  if (!record || record.format !== NOTE_FORMAT || typeof record.html !== "string" || !KEY.test(String(record.key || "")) || !Number.isInteger(Number(record.libraryID))) return "skip";
  if (!current) return "create";
  if (current.isNote === false) return "copy";
  return current.html === record.html ? "same" : "history";
}

/** A file named after an item ("1-ABCD2345.json", "1-ABCD2345-….f32"). */
export function refFromName(fileName) {
  const m = NAME_REF.exec(String(fileName || ""));
  return m ? { libraryID: Number(m[1]), key: m[2] } : null;
}

/** Every {libraryID, key} a JSON value mentions: objects with both, and "1:ABCD2345" strings. */
export function refsFromJson(value, out = [], depth = 0) {
  if (depth > 60 || value == null) return out;
  if (typeof value === "string") {
    if (value.length < 4000) for (const m of value.matchAll(STRING_REFS)) out.push({ libraryID: Number(m[2]), key: m[3] });
    return out;
  }
  if (typeof value !== "object") return out;
  if (Array.isArray(value)) { for (const v of value) refsFromJson(v, out, depth + 1); return out; }
  const lib = value.libraryID ?? value.libraryId;
  for (const k of ["key", "itemKey", "attachmentKey", "parentKey"]) {
    if (Number.isInteger(Number(lib)) && Number(lib) > 0 && typeof value[k] === "string" && KEY.test(value[k])) out.push({ libraryID: Number(lib), key: value[k] });
  }
  for (const v of Object.values(value)) refsFromJson(v, out, depth + 1);
  return out;
}

export const refId = (r) => r.libraryID + ":" + r.key;

/** Collects references by item: { "1:KEY": { libraryID, key, files: Set } }. */
export function createRefIndex() {
  const items = new Map();
  return {
    add(refs, file) {
      for (const r of refs) {
        if (!r || !Number.isInteger(r.libraryID) || !KEY.test(r.key)) continue;
        const id = refId(r);
        if (!items.has(id)) items.set(id, { libraryID: r.libraryID, key: r.key, files: new Set() });
        items.get(id).files.add(file);
      }
    },
    libraries() { return [...new Set([...items.values()].map((r) => r.libraryID))].sort((a, b) => a - b); },
    list() { return [...items.values()].map((r) => ({ libraryID: r.libraryID, key: r.key, files: [...r.files].sort() })).sort((a, b) => a.libraryID - b.libraryID || a.key.localeCompare(b.key)); },
  };
}

// ───────────────────────────── libraries from one Zotero to another
/**
 * The libraryID of each library in the backup on this computer. The personal library is
 * matched to the personal library, a group to the same group (by its Zotero group ID).
 * `here` = { userLibraryID, groupLibraryID(groupID) → id | null }.
 * Returns { map: {from: to}, missing: [library] } — a library with no match keeps its id.
 */
export function libraryMap(libraries, here) {
  const map = {}, missing = [];
  for (const lib of libraries || []) {
    const from = Number(lib.libraryID);
    if (!Number.isInteger(from)) continue;
    let to = null;
    if (lib.type === "user") to = here.userLibraryID;
    else if (lib.type === "group" && lib.groupID != null) to = here.groupLibraryID(Number(lib.groupID));
    if (to == null) { missing.push(lib); continue; }
    if (to !== from) map[from] = to;
  }
  return { map, missing };
}
export const isIdentity = (map) => !map || !Object.keys(map).length;

/** A file name moved to its library on this computer ("7-KEY.json" → "3-KEY.json"). */
export function remapName(fileName, map) {
  if (isIdentity(map)) return fileName;
  return String(fileName).replace(NAME_REF, (all, lib, key) => (map[lib] != null ? map[lib] + "-" + key : all));
}

/** A JSON value with every library reference moved; the input is not changed. */
export function remapJson(value, map, depth = 0) {
  if (isIdentity(map) || depth > 60 || value == null) return value;
  if (typeof value === "string") {
    if (value.length > 4000) return value;
    return value.replace(STRING_REFS, (all, pre, lib, key) => (map[lib] != null ? pre + map[lib] + ":" + key : all));
  }
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => remapJson(v, map, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k] = remapJson(v, map, depth + 1);
  for (const field of ["libraryID", "libraryId"]) {
    const lib = value[field];
    const hasKey = ["key", "itemKey", "attachmentKey", "parentKey", "itemKeys", "keys"].some((k) => value[k] != null);
    if (hasKey && Number.isInteger(Number(lib)) && map[Number(lib)] != null) out[field] = typeof lib === "string" ? String(map[Number(lib)]) : map[Number(lib)];
  }
  return out;
}

// ───────────────────────────── manifest
export function buildManifest({ createdAt, pluginVersion, zoteroVersion, platform, sections, libraries, items, prefs, excluded }) {
  return {
    format: FORMAT, formatVersion: FORMAT_VERSION,
    createdAt: new Date(createdAt || Date.now()).toISOString(),
    plugin: { id: "nodus-zotero@nodus.app", version: String(pluginVersion || "") },
    zotero: { version: String(zoteroVersion || ""), platform: String(platform || "") },
    layout: "<section>/<root>/<path>; root is 'profile' (Zotero profile) or 'data' (Zotero data directory)",
    sections: (sections || []).map((s) => ({ id: s.id, files: s.files | 0, bytes: s.bytes || 0 })),
    libraries: libraries || [],
    items: items | 0,
    prefs: prefs | 0,
    excluded: excluded || ["API keys, tokens and sign-ins", "downloaded models, runtimes and voices", "logs and temporary files"],
  };
}

/** Throws unless `doc` is a backup this version can read. */
export function checkManifest(doc) {
  if (!doc || doc.format !== FORMAT) throw new Error("BACKUP_NOT_NODUS");
  if (!Number.isInteger(doc.formatVersion) || doc.formatVersion > FORMAT_VERSION) throw new Error("BACKUP_TOO_NEW");
  if (!Array.isArray(doc.sections)) throw new Error("BACKUP_CORRUPT");
  return doc;
}

export function readme(manifest) {
  const lines = [
    "Nodus for Zotero backup",
    "Created " + manifest.createdAt + " with Nodus for Zotero " + manifest.plugin.version + " on Zotero " + manifest.zotero.version + ".",
    "",
    "Restore it from Nodus → Settings → Backup → Import. Zotero restarts to put everything back.",
    "",
    "manifest.json        what is inside and where it came from",
    "items.json           the Zotero items this data refers to (library + item key), with the files that mention each",
    "settings/prefs.json  the plugin's preferences, without API keys or tokens",
    "<section>/profile/   files from the Zotero profile folder",
    "<section>/data/      files from the Zotero data directory",
    "",
    "Sections:",
    ...manifest.sections.map((s) => "  " + s.id.padEnd(14) + (s.id === "settings" ? s.files + " preferences" : s.files + (s.files === 1 ? " file, " : " files, ") + formatBytes(s.bytes))),
    "",
    "Not included: " + manifest.excluded.join("; ") + ".",
  ];
  return lines.join("\n") + "\n";
}

/** Bytes as text for people. */
export function formatBytes(n, lang = "en") {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = Math.max(0, Number(n) || 0), i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return new Intl.NumberFormat(lang, { maximumFractionDigits: v < 10 && i ? 1 : 0 }).format(v) + " " + units[i];
}
