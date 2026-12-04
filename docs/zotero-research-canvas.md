# Research Canvas (Nodus for Zotero)

Research Canvas is an infinite visual workspace inside Nodus for Zotero. Zotero items,
annotations and notes go on the canvas next to free notes, text, images, files, links,
YouTube videos, shapes, drawings, checklists and groups, joined by labelled connections.
Everything runs locally: no AI, no API keys, no server. The only network use is optional
and best-effort: link previews, YouTube titles and thumbnails, and remote images copied
into the canvas. This page describes how it is built, for whoever maintains it.

## Files

| File | Role |
| --- | --- |
| `zotero-plugin/content/canvas-core.sys.mjs` | Pure core: document format, model with undo/redo, geometry, connections, templates, search, URLs, Markdown, JSON Canvas, backups, thumbnails. Tested in Node. |
| `zotero-plugin/content/canvas-render.sys.mjs` | Card HTML, connection SVG, icons and the export SVG. The screen and every export use the same card markup. |
| `zotero-plugin/content/canvas-sources.sys.mjs` | Zotero side: library tree, rows for a scope, filters, card caches, the notifier, opening a source. |
| `zotero-plugin/content/canvas-store.sys.mjs` | `CanvasService`, the session module: storage, history, assets, the window, the picker, the Zotero menus, Add to Canvas. |
| `zotero-plugin/content/canvas-strings.sys.mjs` | English and Spanish strings; the window follows `nodus.lang`, never Zotero's locale. |
| `zotero-plugin/content/research-canvas.{html,css}` | The window. |
| `zotero-plugin/content/canvas-{ui,engine,explorer,inspector,app}.js` | Window scripts sharing `window.RC`: controls and the HTML sanitizer; the canvas engine; the source explorer; the inspector; the shell that ties them together. |
| `zotero-plugin/content/canvas-picker.{html,js}` | The small modal window behind every "Add to Research Canvas". |
| `zotero-plugin/content/canvas-style-loader.js` | Loads the window's stylesheet with the plugin version in the URL. |
| `scripts/test-zotero-canvas.mjs` | Tests of the core, the renderer, the strings and the wiring. |
| `scripts/smoke-zotero-xpi.mjs --canvas-smoke` | The live check in a disposable Zotero profile (see Verification). |

## Entry points

- A button in the library toolbar (after Translate) and one in the reader toolbar. The
  reader button opens the canvas with the open document as the explorer's scope.
- Tools → Research Canvas, and a collection's context menu (opens with that collection).
- "Add to Research Canvas" in the item context menu, the reader's annotation context menu,
  Reading Notes (per annotation), the Annotation Manager (per annotation and for the
  selection), Chat (per answer), Concepts (per concept) and Visuals (per poster). Each one
  goes through `CanvasService.addToCanvas(payloads, { parent })`, which asks for a canvas in
  the picker (or a new one) and can add without opening the window.

There is no Research Canvas section in the Nodus sidebar.

## Zotero stays the source of truth

A Zotero card stores `{ libraryID, key }` and a display cache (title, authors, year,
passage, comment, colour, page, note HTML). The cache is refreshed from Zotero when the
canvas opens, when the Zotero notifier reports a change, and on demand. Annotation
text, comments and notes are never copied anywhere else, and the canvas never writes to
Zotero: removing a card removes the card only. A source deleted in Zotero keeps its card
with its last cache, marked "Source unavailable". Canvas comments are separate from
Zotero comments and live only in the canvas.

## Storage

Under the Zotero data directory, in `nodus-canvas/`:

```
index.json                    names, folders, archive flag, stats, thumbnails
canvases/<id>.json            one document per canvas (+ .bak, the previous good write)
assets/<id>/<asset>           pasted and dropped images and files, link previews
history/<id>/<time>.json      restorable versions, one every 4 minutes at most, 30 kept
```

Writes are serialized per canvas and go through a temporary file; a canvas that fails to
parse is recovered from its `.bak`. The window saves 700 ms after the last change and on
close. Panel widths and visibility, the window geometry and the last canvas are Zotero
prefs (`nodus.canvasLayout`, `nodus.canvasWindow`, `nodus.canvasLast`); user-defined
relation types are in `nodus.canvasRelations`.

## Safety

The window is privileged chrome, so anything that becomes HTML is cleaned first.

- `RC.sanitize` keeps formatting only: no scripts, handlers, styles, images or embeds, and
  only `http(s)`, `mailto` and `zotero` links.
- `CanvasModel` takes a `clean` hook. The window passes the sanitizer, which runs on every
  element when a canvas loads and on every element a step touches, before the step is
  recorded or announced. Imported backups, JSON Canvas files, pasted HTML, Nodus payloads
  and Zotero notes all pass through it.
- `normalizeDocument` drops ids that are not `[\w-]`, style values that could leave an
  attribute, and asset names with path parts. JSON Canvas ids are mapped to safe ids.

## Export and import

PNG, SVG and PDF cover the whole canvas, the selection or one group, on a transparent,
white or canvas background. The SVG is one document with the card styles inlined and every
picture as a data URL; PNG draws that SVG onto a canvas element; PDF embeds the PNG with
pdf-lib (the copy the plugin already bundles for annotation reports). Inline `<svg>`
inside a `foreignObject` must carry `xmlns`, or the XML parser reads it as XHTML and the
shape disappears from the export.

The native backup (`.json`) holds the canvas and its assets and restores as a new canvas.

JSON Canvas 1.0 (the `.canvas` format of Obsidian) is supported both ways, with these
limits, reported to the user on export or import:

- rotation is dropped;
- canvas comments are left out;
- freehand drawings are left out;
- shapes become text nodes;
- Zotero cards become text with a `zotero://` link back to the item;
- connections with a free end are left out;
- dashes, opacity, orthogonal routes and arrowheads other than none/arrow are simplified;
- files next to a `.canvas` that cannot be found become marked file cards;
- links to headings or blocks inside a file point to the whole file;
- unknown node types are skipped.

## Why a custom engine

The canvas is a small DOM + SVG engine with no dependency. These were studied first:

| Library | Licence | Why not |
| --- | --- | --- |
| tldraw | tldraw SDK licence | Production use needs a licence key and shows a watermark without a paid one; not a fit for an AGPL plugin anyone can rebuild. |
| Excalidraw | MIT | Needs React and its own scene model and hand-drawn look; rich HTML cards and Zotero-linked cards would fight it. |
| React Flow (xyflow) | MIT | Needs React; built for node graphs rather than free-form boards with drawing. |
| Konva, Fabric.js | MIT | Canvas 2D: rich text editing, selection of text and accessible HTML cards would all be rebuilt by hand. |
| JointJS (core) | MPL-2.0 | Compatible with AGPL, but diagram-centred and heavy for this. |

A DOM + SVG engine gives editable rich text, native text selection and the same markup for
the screen and for exports. Performance comes from a spatial index that renders only what
is in view, level-of-detail classes at low zoom, a minimap drawn on a canvas element, and
one transaction per drag.

## Verification

```bash
node --test scripts/test-zotero-canvas.mjs
```

```bash
npm run zotero:xpi && node scripts/smoke-zotero-xpi.mjs --canvas-smoke --shots-dir /tmp/canvas-shots
```

The live check uses a disposable profile and synthetic sources. It opens the real window,
adds items, annotations, a note, a free note and a video through Add to Canvas, checks that
injected HTML is cleaned, that the toolbar fits at 1440 and 1100 px, connects and
undoes, writes PNG, SVG and PDF, removes a card and checks the Zotero annotation is
untouched, deletes a note in Zotero and waits for "Source unavailable", round-trips a
backup, opens the gallery, switches to Spanish, and checks the reader button. The
captures go to `--shots-dir`.
