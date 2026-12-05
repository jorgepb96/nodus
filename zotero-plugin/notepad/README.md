# Notepad (Nodus for Zotero)

Notepad is the writing tool of Nodus for Zotero (Spanish interface: *Cuaderno*). It edits
Zotero notes and Notepad's own advanced documents with the BlockNote editor and the editor
components of Nodus Research, inside Zotero. It lives in two places that share one engine:
the **Notepad tab** of the Nodus sidebar and its own **window**. This page describes how it
is built and what it does not do, for whoever maintains it.

## Files

| File | Role |
| --- | --- |
| `zotero-plugin/notepad/src/` | The React app: explorer, document view, editor, panels, picker, exporters, importers. Bundled by esbuild; never part of the desktop app's build, and left out of the XPI (only the bundle ships). |
| `zotero-plugin/notepad/src/shim/` | Answers the reused editor components' imports of the desktop app's icons and translations. Any other desktop import fails the build. |
| `zotero-plugin/notepad/src/noteHtml.ts` | Zotero note HTML ⇄ BlockNote blocks. The note is the source of truth. |
| `zotero-plugin/notepad/src/links.ts` | Notes linked to several references (Zotero's "Related"). |
| `zotero-plugin/content/notepad-service.sys.mjs` | `NotepadService`, the session module: views and the one-writer rule, the hand-over between sidebar and window, the pinned document, "Add to Notepad", advanced documents on disk, history, drafts, the Zotero menus, PDF printing, notes restored from a backup. |
| `zotero-plugin/content/notepad.html`, `notepad-boot.js` | The page (sidebar frame, window and picker), and the script that puts Zotero and the service on it and loads the bundle from the plugin version's chrome package. |
| `zotero-plugin/notepad/build.mjs` | The bundle into `content/runtime/notepad/` (main.js, main.css, lazy chunks for KaTeX and Word, `LICENSES.txt`). Run by `scripts/build-zotero-xpi.mjs`. |
| `zotero-plugin/notepad/test.mjs` | Note conversion round trips, Markdown mode, citation numbering, exports, imports and a typecheck of the sources (`tsconfig.json` here). `scripts/test-zotero-plugin.mjs` imports it, so it runs with the plugin suite. |

## Entry points

- The Notepad tab of the sidebar (movable and hideable like the other tabs), and its
  window: Tools → Notepad, a collection's context menu (opens with that collection), the
  expand button of the sidebar tab.
- "Add to Notepad": the reader's selection popup, the annotation context menu, the item
  context menu, Reading Notes, the Annotation Manager (per annotation and for the
  selection), Research Canvas (selected cards), Chat (per answer and for the selected
  passage), Concepts, Visuals (per poster), Outline (per section) and the Translation
  Center (per translation). Each one calls `NotepadService.add(payloads, { parent })`. The
  picker asks for the target (the open document, the pinned one, a new child or
  standalone note, a new advanced document, an existing note) and the insertion mode.
  The note open in Notepad is never replaced by an addition.

## Storage

- **Zotero notes stay in Zotero.** Notepad reads a note's HTML, edits it as blocks and
  writes Zotero's note schema back. What BlockNote cannot represent is kept as raw HTML;
  a note that would not survive the round trip opens read-only, with "Edit a copy".
- **Advanced documents** (bibliography settings, comments, manuscript composition) are
  JSON files under `<Zotero data>/nodus-notepad/docs/`, written atomically with a `.bak`.
  Images go to `assets/`, versions to `history/`, unsaved edits to `drafts/` (crash
  recovery), additions to a closed document to `inbox/`, deleted documents to `trash/`
  for 30 days.
- One view writes a document at a time; the other follows. A note changed elsewhere
  (Zotero's editor, sync) while it has unsaved edits shows a conflict banner: reload,
  keep a copy, or keep mine. Nothing is overwritten silently.

## Notes for several references

A standalone note is not under any item. It appears in **All notes**, and the strip under
its header links it to any number of references. For a Zotero note the links are Zotero's
own "Related" relations, added both ways as Zotero's item pane does, so Zotero shows and
syncs them. For an advanced document they are its `links`. A linked note is listed under
**Item notes** of each of its references, is found by their titles, authors and years, and
appears under their collections when the explorer filters by collection.

## Backup

Settings → Backup has two Notepad sections:

- **Notepad documents**: the `nodus-notepad` folder (advanced documents, images,
  versions, drafts, inbox, trash).
- **Zotero notes**: every note of every user and group library that is not in the trash,
  one JSON per note (HTML, parent, collections, tags, related items, embedded images).
  On restore, Notepad puts back each note that is missing, with its original key, under
  its parent or in its collections. A note that is still in Zotero is never overwritten:
  if its text differs, the backed-up text becomes a version in its history ("Version from
  a restored backup"), where it can be restored.

## Export and import

| Format | What it is |
| --- | --- |
| Word (.docx) | Citations are Zotero fields (`ADDIN ZOTERO_ITEM CSL_CITATION`) and the bibliography a `ZOTERO_BIBL` field; the style and note type travel as `ZOTERO_PREF_n` document properties. The Zotero Word plugin can refresh and edit them. With a note style, citations go into Word footnotes. |
| PDF | The HTML export printed by Zotero's own Gecko engine (A4, page numbers). |
| HTML | One standalone file: images embedded, formulas as MathML, notes and bibliography. |
| Markdown | Footnotes as `[^n]`, citations and the bibliography as text, images in a `figures/` folder. |
| LaTeX | biblatex with a `.bib` written by Zotero's BibTeX translator; figures in `<name>-figures/`. |
| JSON | The document as Notepad stores it, for re-import. |

Import reads Markdown, HTML, plain text and Notepad JSON into a new note or advanced
document.

## Limitations

- **Word**: citation fields are editable with the Zotero plugin for **Word**. LibreOffice
  keeps Zotero citations as reference marks, not Word fields, so its Zotero plugin cannot
  edit the citations of an exported .docx. Cross-references are bookmarks and links, not
  Word `REF` fields: their numbers do not update in Word. Comments are not exported. A
  note inside a note is written in brackets in the outer note.
- **PDF**: no running headers, no per-section page styles; the page size is A4.
- **LaTeX**: biblatex's `authoryear` or `verbose-note` stands in for the CSL style; the
  bibliography follows biblatex, not the CSL style chosen in Notepad.
- **Markdown**: citations are text, not Pandoc citation keys.
- **Notes for several references**: Zotero relates items of one library only.
- **Restored notes**: embedded images come back as new image attachments (new keys).
  Citations in notes keep their Zotero URIs; when a library has another local ID on
  the new computer, a citation still shows its stored text and data, but "Show item"
  may not find the item until the library is synced.
- **Comments and manuscript composition** exist in advanced documents only: a Zotero
  note has no place to keep them.
- **AI** uses only the providers configured in Nodus for Zotero, works only on a
  selection that holds no citation, source passage or reference, and shows its proposal
  for review before anything changes.

## Licences

The bundle reuses the BlockNote packages and the editor components of Nodus Research,
with KaTeX (MIT) for formulas, `docx` (MIT) and `@xmldom/xmldom` (MIT) for Word export,
React (MIT) and their dependencies, all unmodified. The build lists every bundled package
with its version, licence and full licence text in `content/runtime/notepad/LICENSES.txt`
inside the plugin; the licences are MIT, BSD-3-Clause and MPL-2.0. Citations are
formatted by Zotero's own citeproc-js.

## Verification

`node --test scripts/test-zotero-plugin.mjs scripts/test-zotero-backup.mjs` on Node 22
(the plugin suite runs `zotero-plugin/notepad/test.mjs` too), `node scripts/build-zotero-xpi.mjs`,
then the live check in a disposable Zotero profile:
`node scripts/smoke-zotero-xpi.mjs --notepad-smoke --shots-dir <dir>`. It opens the sidebar
tab and the window on synthetic notes, answers the picker of Add to Notepad, checks that a
note opened and left alone is not rewritten, writes PDF, Word, HTML and Markdown exports,
restores Zotero notes from a backup, and quits Zotero normally.
