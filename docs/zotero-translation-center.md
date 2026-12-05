# Translation Center (Nodus for Zotero)

The Translation Center translates PDFs and EPUBs from the Zotero library using the
starred models in Standalone mode. PDFs use BabelDOC 0.8.1 to preserve the layout.
EPUBs translate the text of the book’s XHTML sections into a new EPUB, preserving the
reading order, links, images and styles. The EPUB route supports a whole book or a
selection of sections and runs without the PDF engine. EPUB output contains the
translation. The PDF layouts are specific to PDF jobs.

## Files

| File | Role |
| --- | --- |
| `zotero-plugin/content/translation-service.sys.mjs` | Engine install, queue, jobs, translated documents, calibration. Lives for the whole Zotero session. |
| `zotero-plugin/content/translation-epub.sys.mjs` | EPUB package, spine inspection and text replacement through the existing provider client. |
| `zotero-plugin/content/translation-core.sys.mjs` | Pure helpers: settings, page ranges, progress, estimates, costs. Tested in Node. |
| `zotero-plugin/content/translation-center.{html,js,css}` | The window (Translate, Queue, Documents, Settings). It only observes the service and asks for actions. |
| `zotero-plugin/content/translation-strings.sys.mjs` | English and Spanish strings; the window follows the Nodus language. |
| `runtime/babeldoc/nodus_babeldoc.py` | The Python driver BabelDOC runs under. JSON lines on stdout. |
| `runtime/babeldoc/requirements-babeldoc.{in,lock}` | Hash-pinned dependencies. `lock.sh` regenerates and verifies them. |
| `scripts/test-zotero-translation.mjs` | Tests of the service, the core, the window and the driver. |

The queue runs in the service, not in the window: closing the window, switching
documents or going back to the library never stops a translation.

## Engine install

Nothing is installed until the user confirms in Settings. Everything goes under
`<Zotero profile>/nodus-zotero-translate/`:

1. python-build-standalone 3.12, the same build and SHA-256 as the other managed Python
   runtimes (`runtime/zotero-mcp/manifest.json`, copied into the XPI as
   `content/runtime/translate/python.json`).
2. A private virtual environment, filled with
   `pip install --require-hashes --no-deps --only-binary=:all: -r requirements-babeldoc.lock`.
3. `--prepare`: BabelDOC's layout model and fonts. The driver keeps only the official
   GitHub and Hugging Face sources, and BabelDOC checks every file against the SHA3-256
   pinned in its wheel.

The environment is shared with nothing, never touches a system Python, and is rebuilt
when the lock changes (its digest is stored with the install). `INSTALL_SIZES` in the
service holds the sizes shown in the confirmation, about 1.1 GB in total on macOS arm64.

To move to a new BabelDOC: change `requirements-babeldoc.in`, run `runtime/babeldoc/lock.sh`
(it fails if a pinned wheel is missing for macOS arm64 or Intel, Windows x64 or Linux
x64), update `INSTALL_SIZES`, and measure the estimate again (below).

## Driver protocol

`nodus_babeldoc.py` runs with `python -I -B`. Commands: `--self-check`, `--prepare
[--fonts]`, `--info <pdf>` (pages, characters and paragraphs per page, language,
scanned pages), `--thumbnail <pdf> <png> <width> [page]` and `--translate` (the job as
one JSON line on stdin, API key included; the key never goes on the command line or
into a file).

Events, one JSON object per line: `progress`, `usage`, `notice` (`REASONING_REQUIRED`,
`ALIGNED`), `warning`, `thumbnail`, `done` and `error`. The job log
(`logs/job-<id>.log`) records the start, BabelDOC's stderr, the alignment counts and a
usage summary.

### Provider errors

BabelDOC retries only rate limits and otherwise keeps the original text of a paragraph
whose request failed. Left alone, a wrong key or a model that does not exist would
produce a PDF that is still in the original language. The driver classifies every
error (`classify_provider_error`). Rejected requests, authentication, credit and
unknown-model errors stop the job at once. After twelve failures in a row of any other
kind the job also stops. A watchdog thread ends the process even while BabelDOC's
workers are busy.

Models that cannot turn reasoning off (OpenRouter answers 400 "Reasoning is mandatory")
get the lowest reasoning level instead, and the job is marked as reasoning so the queue
explains the higher cost.

### Alignment

BabelDOC keeps each paragraph's box and first-line indent but sets every line ragged
right. Before the output is saved (`WriterFileService.open_translated`), the driver
gives each translated paragraph the alignment of the original one:

- The original's alignment comes from the edges of its visible glyphs, not from
  MuPDF's line boxes, which include a trailing space. Otherwise a hyphenated line would
  look short of the margin. A paragraph too short to tell, such as two lines or one
  carried over from the previous page, is justified when its full lines reach the
  margins of a justified column on the same page.
- BabelDOC writes text as `1 0 0 1 x y Tm <codes> Tj`, one glyph per run or a whole line
  per run (1- or 2-byte codes). Justifying moves runs along x and, inside a multi-glyph
  run, adds space after each word with a `TJ` array, which works with any font
  (unlike `Tw`). Centred and right-aligned lines are only moved.
- A line whose slack would be more than 0.9 em per space is left ragged, because it ends
  a thought. A string that cannot be split safely leaves its whole line unchanged.
- Any error skips that page. Alignment never costs a translation.

The job option `alignLikeSource` (on by default) controls it.

## Estimates and cost

The estimate models BabelDOC's batching, measured on real runs: a translation request
carries about 600 characters or 3 paragraphs of a page, a terminology request about
1 300 characters or 8 paragraphs, and every request repeats about 400 tokens of
instructions (`ESTIMATE` in the core). It works page by page with the character and
paragraph counts from `--info`. Zotero's full-text index stands in, marked approximate,
before the engine is installed.

Each finished job teaches the next estimate for the same provider and model
(`learnCalibration`, stored in the `nodus.translationCalibration` pref): the ratio of
real to estimated prompt, answer and requests, the reasoning tokens per request, and
the ratio of the provider's bill to tokens × list price. The newest job weighs about
half. Jobs answered from the cache, or with fewer than five responses, teach nothing.
Only the BabelDOC part (requests and prompt) carries over to other models.

A cost appears only when the provider publishes prices for the model (OpenRouter,
OpenCode Go), or when the model is local or free. No price is ever guessed. During and
after a job, the queue shows the amount the provider billed when it reports one for
every response (OpenRouter's `usage.cost`), and tokens × published price otherwise.

When BabelDOC changes, re-measure: translate two or three documents whole and in page
ranges with the cache off, compare `usage` with `estimateTokens` and update `ESTIMATE`.
Then raise `ESTIMATE_VERSION` so stored calibrations are discarded. The real-run figures
in `scripts/test-zotero-translation.mjs` are counts only, never document text.

## Testing

```bash
node --test scripts/test-zotero-translation.mjs scripts/test-zotero-plugin.mjs
```

The driver tests run with the system `python3` when it is there (classification and
alignment are pure Python). The rest of the driver needs BabelDOC's environment: test
it from the Translation Center itself, on a copy of the documents.
