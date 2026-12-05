# Backup (Nodus for Zotero)

Settings → Backup writes everything the plugin keeps into one zip and puts it back, on the
same computer or another one. Everything runs locally.

## Files

| File | Role |
| --- | --- |
| `zotero-plugin/content/backup-zip.sys.mjs` | Zip writer and reader with no dependency: deflate from the platform, CRC-32, ZIP64 when needed, one entry at a time. |
| `zotero-plugin/content/backup-core.sys.mjs` | Pure rules: the sections and their sources, what is skipped, secret filtering, the Zotero item index, library remapping, the manifest. Tested in Node. |
| `zotero-plugin/content/backup-service.sys.mjs` | `BackupService`: summary, export, inspect, stage, and `applyPending()` at startup. |
| `zotero-plugin/content/sidebar.{html,js,css}` | The Backup card in Settings. |
| `scripts/test-zotero-backup.mjs` | Format, rules and wiring tests. |
| `scripts/smoke-zotero-xpi.mjs --backup-smoke` | The live round trip, through a real restart. |

## What goes in

| Section | Source |
| --- | --- |
| settings | every user-set `extensions.zotero.nodus.*` preference, without keys or tokens |
| chats | `<profile>/nodus-zotero-conversations.json` |
| concepts | `<profile>/nodus-zotero-concepts.json` |
| visuals | `<profile>/nodus-zotero-posters/` |
| podcasts | `<profile>/nodus-zotero-podcasts/` |
| quizzes | `<profile>/nodus-zotero-quiz/` |
| outlines | `<profile>/nodus-zotero-outlines/` |
| narration | `<profile>/nodus-zotero-audio/` |
| canvas | `<data>/nodus-canvas/` |
| reading | `<data>/nodus-reading.json` |
| properties | `<data>/nodus-custom-properties.json` |
| translations | `<data>/nodus-translations/`, `<profile>/nodus-zotero-translate/queue.json` and `jobs/` |
| semantic | `<profile>/nodus-zotero-evidence/` (the SQLite file through `VACUUM INTO`), `<profile>/nodus-zotero-indexes/` |

`<profile>` is the Zotero profile folder, `<data>` the Zotero data directory. A new place where
the plugin stores data must be added to `SECTIONS` or `EXCLUDED`; a test fails otherwise.

Never included: API keys, tokens and sign-ins (they are in the system password store and are
never read), downloaded models, runtimes and voices (`nodus-zotero-tts/`, the translation
runtime, interpreter and home), logs, temporary and SQLite journal files. Notes and annotations
that Nodus writes are Zotero items and travel with Zotero.

## Layout of the zip

```
manifest.json                  format, versions, sections, libraries
items.json                     each Zotero item the data refers to (library + key, title, year,
                               DOI) with the zip files that mention it
README.txt                     the same, for a person
settings/prefs.json
<section>/<profile|data>/<path as on disk>
```

Item references come from file names (`1-ABCD2345.json`) and from JSON content
(`{ libraryID, key }`, `"1:ABCD2345"`).

## Import

1. `inspect()` reads the manifest and `items.json` and reports how many items exist in this
   Zotero and which group libraries are missing.
2. `stage()` unpacks the chosen sections into `<profile>/nodus-backup-pending/`. An entry is
   written only if it falls inside one of its section's declared sources.
3. Zotero restarts. `bootstrap.js` calls `applyPending()` before any part of the plugin opens
   these files. Each source present in the backup replaces the one on disk; the old one is moved
   to `nodus-backup-replaced/<time>/` (only the last restore is kept). Preferences are filtered
   again before they are set.

Libraries: the personal library maps to the personal library, a group to the same Zotero group
ID. When IDs differ, file names, JSON references and the semantic index rows are rewritten. The
semantic index stores absolute paths, so its rows are always pointed at this profile.

## Verification

```bash
node --test scripts/test-zotero-backup.mjs
```

```bash
npm run zotero:xpi && node scripts/smoke-zotero-xpi.mjs --backup-smoke --shots-dir /tmp/backup-shots
```

The live check writes synthetic data in every section plus a model, a runtime, a log and a
temporary file. It exports and checks that no key, model, runtime or log is in the zip, wipes
and changes the data, opens the import panel, stages the backup, and then restarts Zotero. After
the restart every file must be back byte for byte, the preferences restored without the key, and
the semantic index rows pointing at this profile.
