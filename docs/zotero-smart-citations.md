# Smart Citations (Nodus for Zotero)

Smart Citations links references in PDFs and EPUBs open in Zotero's reader with the user's Zotero
library, and marks each one by state. Everything runs on this computer: no AI, no model, no
API key, no external service. A search on the web or a PDF download happens only when the
user clicks the action that asks for it.

It is off by default. The reader's toolbar button (book and link icon) turns it on and holds
the essentials; Settings → Smart Citations holds the rest.

## States

| Colour | Meaning |
| --- | --- |
| Green | In an included library, with a PDF or EPUB attachment that opens (a stored file on disk, a linked file that exists, or one Zotero can download from its file sync). |
| Orange | In the library, with no attachment that opens. |
| Red | Identified with confidence (DOI, ISBN, or a full reference) and not in the included libraries. |
| Gray | Ambiguous, incomplete or unresolved: shown with its candidates; never linked on its own. |

A reference that cannot be identified is gray, never red. Gray and red can be hidden.

## Files

| File | Role |
| --- | --- |
| `zotero-plugin/content/citations-text.sys.mjs` | Pure text rules: normalisation, lines and layout of a page from Zotero's characters, headings, entry splitting, reference parsing, in-text citations, notes (ibid., op. cit., short forms). |
| `zotero-plugin/content/citations-match.sys.mjs` | Pure library index and matcher: evidence, levels, editions, homonyms, duplicates, free search. |
| `zotero-plugin/content/citations-doc.sys.mjs` | Pure document analysis: bibliography, footnotes, endnotes, in-text citations, note calls and Zotero's own overlays, to references and marks with their rects. |
| `zotero-plugin/content/citations-worker.mjs` | The analysis in a module ChromeWorker, so a long book never stalls the reader. |
| `zotero-plugin/content/citations-service.sys.mjs` | Session service: prefs, library index kept current through `Zotero.Notifier`, attachment availability, confirmed matches, analysis cache, actions. |
| `zotero-plugin/content/citations-reader.sys.mjs` | The reader: toolbar button and balloon, the drawing layer, hover and click, the popover. |
| `zotero-plugin/content/citations-epub.sys.mjs` | EPUB text ranges, local reference analysis and links to notes and bibliography entries. |
| `zotero-plugin/content/citations-strings.sys.mjs` | English and Spanish strings (the Nodus language, not Zotero's). |
| `zotero-plugin/content/sidebar.{html,js}` | The Settings card. |
| `scripts/test-zotero-citations.mjs` | Detection, parsing, matching, drawing and wiring tests over four synthetic documents. |

## EPUB analysis

Smart Citations reads the book’s XHTML text, including sections kept outside the current
view. It detects bibliography entries, calls to notes, in-text citations and identifiers.
Native links to notes and bibliography entries keep their navigation. The indicators use
text ranges, so their positions follow scrolling, pagination and changes in the reader’s
layout.

## How a PDF is analysed

1. The reader copies the characters of each page with `_ensureBasicPageData`, with Zotero's
   own overlays where it already has them. Pages near the reading position go first, then
   the end of the document (where reference lists usually are), then the rest; in a long
   document a first result is drawn after that first stage. Zotero's own citation detection
   (documents of up to 100 pages) arrives a little after the document opens: the analysis
   does not wait for it, and folds it in when it comes, within a few seconds.
   The basic page data has no italic or bold flags, only the font name, so the style is read
   from that name (`Georgia-Italic`, `TimesNewRomanPS-BoldItalicMT`, `CMTI10`…); titles are
   found by their italics.
2. The worker rebuilds lines, finds the running heads, footnote areas and section headings
   (bibliography and notes headings in English, Spanish, French, German and Italian), splits
   entries (numbered, hanging indent, paragraph ends) and parses each one.
3. In-text citations (author-year, narrative, numeric with lists and ranges, superscript
   note calls) are tied to entries of the same document: numbers by number, author-year by
   first author, year and suffix, calls to the footnote on the same or next page, an endnote
   section or a numbered list. Notes resolve ibid. to the previous reference, op. cit. and
   short forms to the last full reference by that author.
4. Zotero's own overlays are folded in: a native citation adds or confirms a link, a native
   reference that is really an endnote maps to that endnote, an internal link into a
   reference entry becomes a mark.
5. Each reference is matched against the library index. The result is cached per attachment
   (`<profile>/nodus-zotero-citations/`), keyed by engine version, the file's size and date,
   and the detection settings. A changed file or setting analyses again; a library change
   only re-resolves the states.

A document without a text layer is not analysable; an OCR layer, when the PDF has one, is
read like any other text.

## Matching

Identifiers first (DOI, ISBN-10/13), then title with author and year, then author, year and
container with volume or pages. Titles compare as words (case, accents, ligatures, dashes,
spaces folded) and subtitles may be missing on either side. A match is confirmed only when
the evidence is strong and no rival work fits as well. When two works fit (two editions of
the same title, two authors of the same surname), the reference is gray with both as
candidates; a year that differs from the item's (with no "original date" in Extra to explain
it) is never confirmed. Several items of the same work are one match, the rest shown as
duplicates. An author-year citation with no reference list behind it is at most a candidate.

Confirmed corrections are stored by a fingerprint of the reference text in
`<data>/nodus-citations.json`, with the item's library and key, so they hold in every
document that cites the same reference, and travel in a backup (section "citations").

## The reader

- The layer is one element per page, positioned in percent of the page box, with
  `pointer-events: none`. It is redrawn when pdf.js re-renders a page (zoom, rotation,
  resize), from a `MutationObserver` throttled to an animation frame. Rotation is handled per
  page.
- Hover and click are read from passive listeners on the PDF view; nothing is prevented or
  stopped, and a click with a text selection or a double click is ignored. Only the "icon"
  style adds small buttons, beside the text, that take the pointer.
- Where the reader recognises a citation or link itself, its own popup and click stay as
  they are; Smart Citations adds one line to that popup ("Nodus ›") that opens its popover.
- Turning it off stops the analysis and removes every layer, listener, popover and style it
  added. Disabling or removing the plugin does the same.

## Opening the cited page

"Open cited page" is offered only for a green reference whose match is reliable (manual,
DOI, ISBN or same year). The page is looked up among the attachment's page labels; when the
labels are only 1…N, the printed folio of that page is checked first. If neither confirms the
page, the document opens at its start and says so. The cited work opens in its own tab, so
the citing document stays where it was.

## Limitations

- Web snapshots and books without readable text cannot be analysed.
- Zotero's own citation detection exists only for documents of up to 100 pages; longer books
  rely on Smart Citations' engine alone.
- Reference parsing is heuristic: unusual styles may leave a reference gray rather than
  linked. Precision is preferred to coverage.
- Notes that cite with no author name (only a title, or "the author") are not resolved.
- A font whose name does not say it is italic (some embedded or Type 3 fonts) gives no
  italics; references that rely on an italic title may then stay gray.
- Custom colours apply to both light and dark themes.

## References studied

- Zotero's reader (AGPL-3.0): its pdf.js page data, citation and reference overlays, and
  popups. `rangeRects` in `citations-doc.sys.mjs` follows its `getRangeRects`.
- Reference Linker (`ottersem/zotero-reference-linker`, MIT) and Wiki Citations
  (`quinn-zilly/zotero-wiki-citations`, AGPL-3.0): read for their approach to detection and
  matching. No code was taken from either; both licences are compatible with AGPL-3.0.
