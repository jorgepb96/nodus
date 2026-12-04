# SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
# SPDX-License-Identifier: AGPL-3.0-only
"""BabelDOC driver for the Translation Center of Nodus for Zotero.

Nodus for Zotero runs this script with the private Python environment it installs from
requirements-babeldoc.lock. It speaks JSON lines on stdout, one object per line:

    --self-check                 {"type":"self-check","ok":true,"babeldoc":"0.8.1",...}
    --prepare                    downloads BabelDOC's layout model (and, with --fonts,
                                 every font); progress lines, then {"type":"done"}
    --info <pdf>                 page count, characters per page, a text sample,
                                 scanned-page detection, the PDF's own outline
    --thumbnail <pdf> <png> [w] [page]
                                 renders one page (0-based, default the first) to a PNG
    --translate                  reads ONE job (JSON) from stdin and translates it;
                                 progress / usage lines, then "done" or "error"

The job arrives on stdin, never on the command line, so the API key is not visible in
the process list. Everything BabelDOC caches (layout model, fonts, its translation cache)
lives under the HOME the plugin gives this process, never in the user's own ~/.cache.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import sys
import threading
import time
import traceback
from pathlib import Path

PROTOCOL = 1
_out_lock = threading.Lock()


def emit(obj: dict) -> None:
    line = json.dumps(obj, ensure_ascii=False)
    with _out_lock:
        sys.stdout.write(line + "\n")
        sys.stdout.flush()


def fail(code: str, message: str = "") -> None:
    emit({"type": "error", "code": code, "message": str(message)[:2000]})


def quiet_logging() -> None:
    import logging

    logging.basicConfig(level=logging.WARNING, stream=sys.stderr, format="%(levelname)s %(name)s: %(message)s")
    for name in ("httpx", "httpcore", "openai", "peewee", "pdfminer", "babeldoc"):
        logging.getLogger(name).setLevel(logging.WARNING)


def restrict_asset_sources() -> None:
    """Fetch BabelDOC's assets only from its official GitHub and Hugging Face repositories.

    BabelDOC races several mirrors for the fastest; every file is still checked against the
    SHA3-256 pinned in the (hash-locked) babeldoc wheel, whichever source served it.
    """
    from babeldoc.assets import embedding_assets_metadata as meta

    for table in ("FONT_METADATA_URL", "FONT_URL_BY_UPSTREAM", "CMAP_URL_BY_UPSTREAM", "DOC_LAYOUT_ONNX_MODEL_URL"):
        mapping = getattr(meta, table, None)
        if isinstance(mapping, dict):
            for key in list(mapping):
                if key not in ("github", "huggingface"):
                    mapping.pop(key, None)
    try:
        import babeldoc.assets.assets as assets

        for table in ("FONT_METADATA_URL", "FONT_URL_BY_UPSTREAM", "CMAP_URL_BY_UPSTREAM", "DOC_LAYOUT_ONNX_MODEL_URL"):
            mapping = getattr(assets, table, None)
            if isinstance(mapping, dict):
                for key in list(mapping):
                    if key not in ("github", "huggingface"):
                        mapping.pop(key, None)
    except Exception:  # noqa: BLE001
        pass


# ───────────────────────────── commands


def cmd_self_check() -> int:
    import platform

    import babeldoc
    import onnxruntime
    import pymupdf

    version = getattr(babeldoc, "__version__", None)
    if not version:
        from babeldoc.const import __version__ as version  # type: ignore[no-redef]
    from babeldoc.format.pdf import high_level  # noqa: F401  (imports the native core)

    emit({
        "type": "self-check", "ok": True, "protocol": PROTOCOL, "babeldoc": version,
        "python": platform.python_version(), "onnxruntime": onnxruntime.__version__,
        "pymupdf": pymupdf.VersionBind, "platform": sys.platform, "machine": platform.machine(),
    })
    return 0


def _cache_folder() -> Path:
    from babeldoc.const import CACHE_FOLDER

    return Path(CACHE_FOLDER)


def cmd_prepare(fonts: bool) -> int:
    restrict_asset_sources()
    from babeldoc.assets import assets

    emit({"type": "progress", "phase": "layout-model", "fraction": 0.05})
    path = assets.get_doclayout_onnx_model_path()
    emit({"type": "progress", "phase": "layout-model", "fraction": 0.6})
    try:
        from tiktoken import encoding_for_model

        encoding_for_model("gpt-4o")
    except Exception as error:  # noqa: BLE001  (only used for statistics)
        emit({"type": "warning", "code": "TIKTOKEN_UNAVAILABLE", "message": str(error)[:300]})
    if fonts:
        emit({"type": "progress", "phase": "fonts", "fraction": 0.65})
        assets.run_coro(assets.download_all_fonts_async())
        assets.run_coro(assets.download_all_cmaps_async())
    emit({"type": "done", "layoutModel": str(path), "cache": str(_cache_folder())})
    return 0


def cmd_info(pdf: str) -> int:
    import pymupdf

    doc = pymupdf.open(pdf)
    try:
        if doc.needs_pass:
            fail("PDF_ENCRYPTED", "The PDF is password protected.")
            return 2
        chars, blocks, scanned, sample = [], [], [], []
        budget = 6000
        for index, page in enumerate(doc):
            text = page.get_text("text") or ""
            compact = re.sub(r"\s+", " ", text).strip()
            chars.append(len(compact))
            # Text blocks ≈ the paragraphs BabelDOC sends: requests follow them more than characters.
            blocks.append(sum(1 for b in page.get_text("blocks") if len(b) > 6 and b[6] == 0 and str(b[4]).strip()))
            if len(compact) < 25 and page.get_images(full=False):
                scanned.append(index)
            if budget > 0 and compact:
                take = compact[: min(budget, 2500)]
                sample.append(take)
                budget -= len(take)
        toc = []
        for level, title, page_no, *_ in doc.get_toc(simple=True)[:400]:
            toc.append({"level": int(level) - 1, "title": str(title)[:200], "pageIndex": max(0, int(page_no) - 1)})
        meta = doc.metadata or {}
        emit({
            "type": "info", "pages": doc.page_count, "chars": chars, "blocks": blocks, "scannedPages": scanned,
            "sample": "\n".join(sample)[:6000], "toc": toc, "title": meta.get("title") or "",
            "bytes": os.path.getsize(pdf),
        })
    finally:
        doc.close()
    return 0


def cmd_thumbnail(pdf: str, png: str, width: int, page_index: int = 0) -> int:
    import pymupdf

    doc = pymupdf.open(pdf)
    try:
        if doc.page_count < 1:
            fail("PDF_EMPTY", "The PDF has no pages.")
            return 2
        if page_index < 0 or page_index >= doc.page_count:
            fail("PAGE_OUT_OF_RANGE", str(page_index))
            return 2
        page = doc[page_index]
        zoom = max(0.1, min(4.0, width / max(1.0, page.rect.width)))
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
        tmp = png + ".tmp"
        pix.save(tmp, output="png")
        os.replace(tmp, png)
        emit({"type": "thumbnail", "path": png, "width": pix.width, "height": pix.height, "pages": doc.page_count})
    finally:
        doc.close()
    return 0


# ───────────────────────────── alignment of the translated text

# BabelDOC's typesetter keeps each paragraph's box and its first-line indent, but always
# sets the lines ragged-right. Before the translated PDF is saved, every translated
# paragraph takes the alignment of the paragraph it replaces: justified, centred or
# right-aligned. BabelDOC writes text as runs "1 0 0 1 x y Tm <codes> Tj" (one glyph per
# run, or a whole line per run, depending on the document). Aligning moves runs along x
# and, inside a multi-glyph run, adds space after each word with a TJ array (works with
# any font, unlike Tw); nothing else on the page changes.
_TEXT_OP = re.compile(
    rb"/(?P<font>[^\s/<>\[\]()]+)\s+(?P<size>[\d.]+)\s+Tf"
    rb"|1\s+0\s+0\s+1\s+(?P<x>-?[\d.]+)\s+(?P<y>-?[\d.]+)\s+Tm\s*(?P<str><[0-9A-Fa-f\s]*>|\((?:\\.|[^\\)])*\))\s*Tj"
)
ALIGN_JUSTIFY, ALIGN_CENTER, ALIGN_RIGHT, ALIGN_LEFT = "justify", "center", "right", "left"


def _ink_edges(line):
    """Left and right edge of a line's visible glyphs. MuPDF's line box includes a trailing
    space, so a line ending in a hyphen would look short of the margin."""
    xs = [(ch["bbox"][0], ch["bbox"][2]) for span in line.get("spans", ()) for ch in span.get("chars", ()) if ch.get("c", "").strip()]
    if not xs:
        return line["bbox"][0], line["bbox"][2]
    return min(x for x, _ in xs), max(x for _, x in xs)


def _source_paragraphs(page) -> list[dict]:
    """Paragraphs of the original page with their alignment, in top-left coordinates."""
    blocks = []
    for block in page.get_text("rawdict").get("blocks", []):
        lines = []
        for l in block.get("lines", []):
            if "".join(ch.get("c", "") for s in l.get("spans", []) for ch in s.get("chars", [])).strip():
                left, right = _ink_edges(l)
                lines.append({"x0": left, "x1": right, "size": max((s.get("size", 0) for s in l.get("spans", [])), default=0)})
        if lines:
            blocks.append({"bbox": tuple(block["bbox"]), "lines": lines})
    return _classify_paragraphs(blocks)


def _classify_paragraphs(blocks: list[dict]) -> list[dict]:
    """blocks: [{"bbox", "lines": [{"x0", "x1", "size"}]}], edges of the visible glyphs."""
    out = []
    for block in blocks:
        lines = block["lines"]
        x0 = min(l["x0"] for l in lines)
        x1 = max(l["x1"] for l in lines)
        size = max(l["size"] for l in lines) or 10
        tol = max(1.5, size * 0.18)
        align = ALIGN_LEFT
        body = lines[:-1]
        flush_right = sum(1 for l in body if x1 - l["x1"] <= tol)
        flush_left = sum(1 for l in body if l["x0"] - x0 <= tol)
        if len(lines) >= 3 and flush_right >= 0.75 * len(body) and flush_left >= 0.6 * len(body):
            align = ALIGN_JUSTIFY
        if align == ALIGN_LEFT and len(lines) >= 2:
            centred = all(abs(((l["x0"] + l["x1"]) / 2) - ((x0 + x1) / 2)) <= tol for l in lines)
            ragged_left = max(l["x0"] for l in lines) - x0 > 2 * tol
            right = all(x1 - l["x1"] <= tol for l in lines)
            if centred and ragged_left:
                align = ALIGN_CENTER
            elif right and ragged_left:
                align = ALIGN_RIGHT
        out.append({
            # The box BabelDOC typesets into (line boxes, trailing spaces included).
            "bbox": block["bbox"], "align": align, "size": size, "tol": tol,
            "ink": (x0, x1), "full": bool(body) and flush_right == len(body),
        })
    # A paragraph too short to tell (two lines, or one carried over from the previous page)
    # is justified when its full lines reach the margins of a justified column on the page.
    columns = [p["ink"] for p in out if p["align"] == ALIGN_JUSTIFY]
    for p in out:
        if p["align"] == ALIGN_LEFT and p["full"] and any(
            abs(p["ink"][0] - c0) <= p["tol"] and abs(p["ink"][1] - c1) <= p["tol"] for c0, c1 in columns
        ):
            p["align"] = ALIGN_JUSTIFY
    return out


def _source_for(box, sources):
    """The original paragraph that overlaps the translated one the most."""
    best, best_area = None, 0.0
    for src in sources:
        sx0, sy0, sx1, sy1 = src["bbox"]
        w = min(box[2], sx1) - max(box[0], sx0)
        h = min(box[3], sy1) - max(box[1], sy0)
        if w <= 0 or h <= 0:
            continue
        area = w * h
        if area > best_area:
            best, best_area = src, area
    own = max(1e-6, (box[2] - box[0]) * (box[3] - box[1]))
    return best if best is not None and best_area >= 0.3 * own else None


def _glyph_index(page):
    """Every glyph MuPDF drew, in drawing order per span, and its position → (span, index).

    MuPDF merges consecutive runs into one span, so a run is located by its first glyph
    and takes as many glyphs as its string encodes.
    """
    import pymupdf

    spans, where = [], {}
    inverse = ~page.transformation_matrix
    for span in page.get_texttrace():
        chars = []
        for ch in span.get("chars", ()):
            code, origin, bbox = ch[0], ch[2], ch[3]
            p = pymupdf.Point(origin[0], origin[1]) * inverse
            q = pymupdf.Point(bbox[2], origin[1]) * inverse
            chars.append((chr(code) if code > 0 else "", p.x, max(0.0, q.x - p.x), p.y))
        for i, c in enumerate(chars):
            where.setdefault((round(c[1], 1), round(c[3], 1)), (len(spans), i))
        spans.append(chars)
    return spans, where


def _literal_length(raw: bytes) -> int:
    """Bytes a PDF literal string encodes (escapes: \\n, \\(, \\ddd up to three digits)."""
    body, n, i = raw[1:-1], 0, 0
    while i < len(body):
        if body[i:i + 1] == b"\\" and i + 1 < len(body):
            i += 1
            if body[i:i + 1].isdigit():
                digits = 0
                while i < len(body) and digits < 3 and body[i:i + 1].isdigit():
                    i += 1
                    digits += 1
            else:
                i += 1
        else:
            i += 1
        n += 1
    return n


def _runs(data: bytes, index) -> list[dict]:
    spans, where = index
    runs, size = [], 0.0
    for m in _TEXT_OP.finditer(data):
        if m.group("font") is not None:
            size = float(m.group("size"))
            continue
        x, y = float(m.group("x")), float(m.group("y"))
        hit = where.get((round(x, 1), round(y, 1)))
        if hit is None or not size:
            continue
        chars_all = spans[hit[0]][hit[1]:]
        raw = m.group("str")
        hexa = re.sub(rb"\s+", b"", raw[1:-1]) if raw.startswith(b"<") else None
        chosen, bpc = None, None
        if hexa is not None:
            for width in (2, 1):
                if len(hexa) % (2 * width):
                    continue
                n = len(hexa) // (2 * width)
                part = chars_all[:n]
                if len(part) == n and n and all(abs(c[3] - y) <= 0.3 * size for c in part):
                    chosen, bpc = part, width
                    break
        else:
            n = _literal_length(raw)
            part = chars_all[:n]
            if n and len(part) == n and all(abs(c[3] - y) <= 0.3 * size for c in part):
                chosen = part
        if not chosen:
            continue
        runs.append({
            "x": x, "y": y, "size": size, "chars": chosen, "hex": hexa, "bpc": bpc,
            "xspan": m.span("x"), "tail": (m.start("str"), m.end()),
        })
    return runs


def _run_right(run):
    for text, x, adv, _y in reversed(run["chars"]):
        if text.strip():
            return x + adv
    return run["x"]


def _lines_of(runs: list[dict]) -> list[list[dict]]:
    lines, cur = [], []
    for r in runs:
        if cur:
            prev = cur[-1]
            same_row = abs(r["y"] - prev["y"]) <= 0.25 * max(r["size"], prev["size"])
            end = prev["chars"][-1][1] + prev["chars"][-1][2]
            gap = r["x"] - end
            if not same_row or gap < -0.5 * prev["size"] or gap > 2.5 * prev["size"]:
                lines.append(cur)
                cur = []
        cur.append(r)
    if cur:
        lines.append(cur)
    return lines


def _line_right(line):
    for r in reversed(line):
        if any(t.strip() for t, *_ in r["chars"]):
            return _run_right(r)
    return line[0]["x"]


def _paragraphs_of(lines):
    paras, cur = [], []
    for line in lines:
        if cur:
            prev = cur[-1]
            size = max(r["size"] for r in line)
            psize = max(r["size"] for r in prev)
            step = prev[0]["y"] - line[0]["y"]
            first_left = cur[0][0]["x"]
            left = cur[1][0]["x"] if len(cur) > 1 else line[0]["x"]
            same_column = abs(line[0]["x"] - left) <= max(2.0, 0.3 * size) or (len(cur) == 1 and 0 < first_left - line[0]["x"] <= 6 * size)
            if abs(size - psize) > 0.6 or not (0.8 * size <= step <= 2.4 * size) or not same_column:
                paras.append(cur)
                cur = []
        cur.append(line)
    if cur:
        paras.append(cur)
    return paras


def _justify_line(line, target_right, edits) -> bool:
    """Spread the line's slack over its inner spaces. edits: id(run) → {"dx", "gaps"}."""
    size = max(r["size"] for r in line)
    slack = target_right - _line_right(line)
    if slack <= 0.2:
        return False
    # Inner spaces: not leading, not trailing, one per run of spaces.
    flat = [(ri, ci, t) for ri, r in enumerate(line) for ci, (t, *_rest) in enumerate(r["chars"])]
    last_ink = max((i for i, (_ri, _ci, t) in enumerate(flat) if t.strip()), default=-1)
    first_ink = min((i for i, (_ri, _ci, t) in enumerate(flat) if t.strip()), default=0)
    spaces = [i for i in range(first_ink + 1, last_ink) if flat[i][2] == " " and flat[i - 1][2] != " "]
    if not spaces or slack / len(spaces) > 0.9 * size:
        return False  # a line this short ends a thought: leave it ragged
    for ri, r in enumerate(line):
        inner = [flat[i][1] for i in spaces if flat[i][0] == ri and flat[i][1] < len(r["chars"]) - 1]
        if inner and (r["hex"] is None or r["bpc"] not in (1, 2)):
            return False  # a string we cannot split safely: leave the whole line as it is
    extra = slack / len(spaces)
    count = 0
    for ri, r in enumerate(line):
        gaps = []
        for ci in range(len(r["chars"])):
            gi = next((k for k, (a, b, _t) in enumerate(flat) if a == ri and b == ci), None)
            if gi in spaces:
                if ci < len(r["chars"]) - 1:
                    gaps.append(ci)
        edit = {"dx": extra * count, "gaps": gaps, "extra": extra}
        count += sum(1 for i in spaces if flat[i][0] == ri)
        if edit["dx"] or gaps:
            edits[id(r)] = edit
    return True


def _rewrite(data: bytes, runs: list[dict], edits: dict) -> bytes:
    parts, last = [], 0
    for r in runs:
        e = edits.get(id(r))
        if not e:
            continue
        xs, xe = r["xspan"]
        parts.append(data[last:xs])
        parts.append(("%.6f" % (r["x"] + e["dx"])).encode("ascii"))
        last = xe
        if e["gaps"]:
            ts, te = r["tail"]
            parts.append(data[last:ts])
            step = 2 * r["bpc"]
            hexa = r["hex"].decode("ascii")
            pieces, start = [], 0
            kern = -e["extra"] / r["size"] * 1000.0
            for ci in e["gaps"]:
                end = (ci + 1) * step
                pieces.append("<" + hexa[start:end] + ">")
                pieces.append("%.4f" % kern)
                start = end
            pieces.append("<" + hexa[start:] + ">")
            parts.append(("[" + " ".join(pieces) + "] TJ").encode("ascii"))
            last = te
    parts.append(data[last:])
    return b"".join(parts)


def align_like_source(translated, original) -> dict:
    """Give each translated paragraph the alignment of the original one. Returns counts."""
    import pymupdf

    stats = {"pages": 0, "justified": 0, "centred": 0, "right": 0, "skipped_pages": 0}
    for number in range(min(len(translated), len(original))):
        page, src_page = translated[number], original[number]
        try:
            sources = [s for s in _source_paragraphs(src_page) if s["align"] != ALIGN_LEFT]
            if not sources:
                continue
            glyphs = _glyph_index(page)
            to_top = page.transformation_matrix
            for xref in page.get_contents():
                data = translated.xref_stream(xref)
                if not data:
                    continue
                runs = _runs(data, glyphs)
                if not runs:
                    continue
                edits = {}
                for para in _paragraphs_of(_lines_of(runs)):
                    xs = [r["x"] for line in para for r in line]
                    ys = [r["y"] for line in para for r in line]
                    a = pymupdf.Point(min(xs), max(ys)) * to_top
                    b = pymupdf.Point(max(_line_right(line) for line in para), min(ys)) * to_top
                    src = _source_for((min(a.x, b.x), min(a.y, b.y), max(a.x, b.x), max(a.y, b.y)), sources)
                    if src is None or (src["align"] == ALIGN_JUSTIFY and len(para) < 2):
                        continue
                    s0 = pymupdf.Point(src["bbox"][0], src["bbox"][1]) * ~to_top
                    s1 = pymupdf.Point(src["bbox"][2], src["bbox"][3]) * ~to_top
                    x0, x1 = min(s0.x, s1.x), max(s0.x, s1.x)
                    rights = [_line_right(line) for line in para]
                    changed = False
                    if src["align"] == ALIGN_JUSTIFY:
                        target = max(max(rights), x1) if max(rights) <= x1 + 1.0 else max(rights)
                        for line in para[:-1]:
                            changed = _justify_line(line, target, edits) or changed
                    else:
                        for line, right in zip(para, rights):
                            left = line[0]["x"]
                            dx = (x0 + x1) / 2 - (left + right) / 2 if src["align"] == ALIGN_CENTER else x1 - right
                            if abs(dx) > 0.2:
                                changed = True
                                for r in line:
                                    edits[id(r)] = {"dx": dx, "gaps": [], "extra": 0}
                    if changed:
                        stats[{ALIGN_JUSTIFY: "justified", ALIGN_CENTER: "centred", ALIGN_RIGHT: "right"}[src["align"]]] += 1
                if edits:
                    translated.update_stream(xref, _rewrite(data, runs, edits))
            stats["pages"] += 1
        except Exception:  # noqa: BLE001 — alignment is cosmetic; never lose a translation over it
            stats["skipped_pages"] += 1
            sys.stderr.write(traceback.format_exc())
    return stats


def install_alignment_hook() -> None:
    """Align the translated text as soon as BabelDOC's writer opens the translated PDF.

    Mono, side-by-side and interleaved outputs are all built from that document.
    """
    from babeldoc import rust_writer_service

    service = rust_writer_service.WriterFileService
    if getattr(service, "_nodus_aligned", False):
        return
    opened = service.open_translated

    def open_translated(self, path):
        opened(self, path)
        try:
            import pymupdf

            with pymupdf.open(self.creator.original_pdf_path) as original:
                stats = align_like_source(self.translated, original)
            emit({"type": "notice", "code": "ALIGNED", "stats": stats})
        except Exception:  # noqa: BLE001
            sys.stderr.write(traceback.format_exc())

    service.open_translated = open_translated
    service._nodus_aligned = True


# ───────────────────────────── translation

_THINK = re.compile(r"<think>[\s\S]*?</think>\s*", re.IGNORECASE)
# A model that cannot run without reasoning answers 400 to "reasoning off" (OpenRouter:
# "Reasoning is mandatory for this endpoint and cannot be disabled").
_REASONING_REQUIRED = re.compile(r"reasoning[^.]{0,80}(mandatory|required|cannot be disabled)", re.IGNORECASE)
# After this many failed requests in a row with no success in between, the provider is
# not going to answer: stop instead of writing a PDF full of untranslated paragraphs.
MAX_FAILURES_IN_A_ROW = 12


class ProviderFatal(Exception):
    """A provider error that no retry will fix (bad key, unknown model, no credit...)."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def classify_provider_error(error: Exception) -> tuple[str, bool]:
    """(code, fatal) for an exception raised by the OpenAI client.

    BabelDOC catches every error per paragraph and keeps the original text, so a request
    that can never succeed would otherwise end as an "untranslated translation".
    """
    status = getattr(error, "status_code", None)
    name = type(error).__name__
    if status in (401, 403) or "Authentication" in name or "PermissionDenied" in name:
        return "PROVIDER_AUTH", True
    if status == 402:
        return "PROVIDER_CREDITS", True
    if status == 404 or "NotFound" in name:
        return "PROVIDER_MODEL_NOT_FOUND", True
    if status in (400, 413, 422) or "BadRequest" in name or "UnprocessableEntity" in name:
        return "PROVIDER_REJECTED", True
    if status == 429 or "RateLimit" in name:
        return "PROVIDER_RATE_LIMIT", False
    if "APIConnection" in name or "ConnectError" in name or "Timeout" in name:
        return "PROVIDER_UNREACHABLE", False
    return "PROVIDER_ERROR", False


def error_detail(error: Exception) -> str:
    body = getattr(error, "body", None)
    if isinstance(body, dict):
        inner = body.get("error") if isinstance(body.get("error"), dict) else body
        message = inner.get("message") if isinstance(inner, dict) else None
        if message:
            return str(message)[:600]
    return (type(error).__name__ + ": " + str(error))[:600]


def make_translator(job: dict):
    from babeldoc.translator.translator import OpenAITranslator

    class NodusTranslator(OpenAITranslator):
        """BabelDOC's OpenAI-compatible translator with the plugin's request options.

        extra_body carries the provider-specific switch that turns reasoning off (or to its
        lowest level) so translation does not pay for hidden thinking; it is part of the
        cache key, like every option that changes the output. Reasoning blocks some local
        models still print are removed from the answer.
        """

        def __init__(self, *args, extra_body=None, headers=None, **kwargs):
            super().__init__(*args, **kwargs)
            self._nodus_headers = dict(headers or {})
            self._nodus_lock = threading.Lock()
            self.nodus_fatal: ProviderFatal | None = None
            self.nodus_failures_in_a_row = 0
            self.nodus_last_error = ""
            self.nodus_reasoning_fallback = False
            # What the provider itself reports, response by response: the reasoning
            # tokens inside the completion and, where it bills per response (OpenRouter's
            # usage.cost), the exact amount charged.
            self.nodus_responses = 0
            self.nodus_reasoning = 0
            self.nodus_billed = 0.0
            self.nodus_billed_calls = 0
            for key, value in (extra_body or {}).items():
                self.extra_body[key] = value
                self.add_cache_impact_parameters("nodus-" + key, json.dumps(value, sort_keys=True))

        def _nodus_call(self, call, text, rate_limit_params):
            if self.nodus_fatal is not None:
                raise self.nodus_fatal
            if self._nodus_headers:
                with self._nodus_lock:
                    if self._nodus_headers:
                        self.client = self.client.with_options(default_headers=self._nodus_headers)
                        self._nodus_headers = {}
            sent_with_fallback = self.nodus_reasoning_fallback
            try:
                out = call(text, rate_limit_params or {})
            except Exception as error:  # noqa: BLE001
                detail = error_detail(error)
                # The model insists on reasoning: keep it, at its lowest level, and retry.
                # Requests run in parallel, so several can fail this way before the
                # switch; each one sent with the old body is simply sent again.
                if not sent_with_fallback and "reasoning" in self.extra_body and _REASONING_REQUIRED.search(detail):
                    with self._nodus_lock:
                        if not self.nodus_reasoning_fallback:
                            self.nodus_reasoning_fallback = True
                            self.extra_body["reasoning"] = {"effort": "minimal", "exclude": True}
                            self.add_cache_impact_parameters("nodus-reasoning", json.dumps(self.extra_body["reasoning"], sort_keys=True))
                            emit({"type": "notice", "code": "REASONING_REQUIRED", "message": detail})
                    return self._nodus_call(call, text, rate_limit_params)
                code, fatal = classify_provider_error(error)
                with self._nodus_lock:
                    self.nodus_failures_in_a_row += 1
                    self.nodus_last_error = detail
                    if fatal and self.nodus_fatal is None:
                        self.nodus_fatal = ProviderFatal(code, detail)
                    elif self.nodus_failures_in_a_row >= MAX_FAILURES_IN_A_ROW and self.nodus_fatal is None:
                        self.nodus_fatal = ProviderFatal(code, detail)
                raise
            with self._nodus_lock:
                self.nodus_failures_in_a_row = 0
            return _THINK.sub("", out) if isinstance(out, str) else out

        def update_token_count(self, response):
            super().update_token_count(response)
            usage = getattr(response, "usage", None)
            details = getattr(usage, "completion_tokens_details", None)
            reasoning = getattr(details, "reasoning_tokens", None) if details is not None else None
            billed = getattr(usage, "cost", None) if usage is not None else None
            if billed is None and usage is not None:
                billed = (getattr(usage, "model_extra", None) or {}).get("cost")
            with self._nodus_lock:
                self.nodus_responses += 1
                if isinstance(reasoning, (int, float)) and reasoning > 0:
                    self.nodus_reasoning += int(reasoning)
                if isinstance(billed, (int, float)) and billed >= 0:
                    self.nodus_billed += float(billed)
                    self.nodus_billed_calls += 1

        def do_llm_translate(self, text, rate_limit_params: dict = None):
            return self._nodus_call(super().do_llm_translate, text, rate_limit_params)

        def do_translate(self, text, rate_limit_params: dict = None):
            return self._nodus_call(super().do_translate, text, rate_limit_params)

    model = job["model"]
    return NodusTranslator(
        lang_in=job.get("langIn") or "en",
        lang_out=job["langOut"],
        model=model,
        base_url=job.get("baseUrl") or None,
        api_key=job.get("apiKey") or "local",
        ignore_cache=not job.get("reuseCache", True),
        send_temperature=job.get("sendTemperature", True),
        extra_body=job.get("extraBody") or {},
        headers=job.get("headers") or {},
    )


def academic_prompt(job: dict) -> str | None:
    custom = (job.get("systemPrompt") or "").strip()
    return custom or None


async def run_translation(job: dict) -> int:
    restrict_asset_sources()
    from babeldoc.docvision.doclayout import DocLayoutModel
    from babeldoc.format.pdf import high_level
    from babeldoc.format.pdf.translation_config import TranslationConfig, WatermarkOutputMode
    from babeldoc.translator.translator import set_translate_rate_limiter

    high_level.init()
    if job.get("alignLikeSource", True):
        install_alignment_hook()
    translator = make_translator(job)
    qps = max(1, min(20, int(job.get("qps") or 4)))
    workers = max(1, min(32, int(job.get("workers") or qps)))
    set_translate_rate_limiter(qps)
    emit({"type": "progress", "stage": "Load layout model", "phase": "analysis", "overall": 0.0})
    layout = DocLayoutModel.load_onnx()

    output_dir = Path(job["outputDir"])
    output_dir.mkdir(parents=True, exist_ok=True)
    working_dir = Path(job.get("workingDir") or output_dir / "work")
    working_dir.mkdir(parents=True, exist_ok=True)
    fmt = job.get("format") or "mono"
    pages = job.get("pages") or None
    ocr_mode = job.get("ocrMode") or None
    config = TranslationConfig(
        input_file=job["input"],
        font=None,
        pages=pages,
        output_dir=str(output_dir),
        translator=translator,
        term_extraction_translator=translator,
        debug=False,
        lang_in=job.get("langIn") or "en",
        lang_out=job["langOut"],
        no_dual=fmt == "mono",
        no_mono=fmt != "mono",
        qps=qps,
        doc_layout_model=layout,
        use_side_by_side_dual=fmt == "bilingual",
        use_alternating_pages_dual=fmt == "interleaved",
        dual_translate_first=bool(job.get("translatedFirst")),
        report_interval=0.5,
        watermark_output_mode=WatermarkOutputMode.NoWatermark,
        working_dir=str(working_dir),
        custom_system_prompt=academic_prompt(job),
        pool_max_workers=workers,
        term_pool_max_workers=max(1, min(workers, 4)),
        auto_extract_glossary=bool(job.get("terminology", True)),
        only_include_translated_page=bool(pages) and bool(job.get("onlySelectedPages", True)),
        ocr_mode=ocr_mode if ocr_mode in ("auto", "on", "off") else None,
        metadata_extra_data=json.dumps({"producer": "Nodus for Zotero"}),
    )
    getattr(layout, "init_font_mapper", lambda _c: None)(config)

    last_emit = 0.0
    last_usage = 0.0
    started = time.monotonic()

    def usage() -> dict:
        # Term extraction runs on this same translator, so its counters already hold
        # every request; BabelDOC's term_extraction_token_usage is a subset of them.
        return {
            "type": "usage",
            "total": translator.token_count.value,
            "prompt": translator.prompt_token_count.value,
            "completion": translator.completion_token_count.value,
            "cachedPrompt": translator.cache_hit_prompt_token_count.value,
            "reasoning": translator.nodus_reasoning,
            "responses": translator.nodus_responses,
            "billed": round(translator.nodus_billed, 8),
            "billedCalls": translator.nodus_billed_calls,
            "requests": translator.translate_call_count,
            "cacheHits": translator.translate_cache_call_count,
        }

    def stop_if_fatal() -> None:
        fatal = translator.nodus_fatal
        if fatal is None:
            return
        emit(usage())
        fail(fatal.code, str(fatal))
        # BabelDOC's worker threads would keep the process alive: leave at once.
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(3)

    watchdog_stop = threading.Event()

    def watchdog() -> None:
        # Events can pause for a long stage; check between them too.
        while not watchdog_stop.wait(1.0):
            stop_if_fatal()

    threading.Thread(target=watchdog, name="nodus-fatal-watchdog", daemon=True).start()

    result = None
    async for event in high_level.async_translate(config):
        stop_if_fatal()
        kind = event.get("type")
        now = time.monotonic()
        if kind in ("progress_start", "progress_update", "progress_end"):
            if kind == "progress_update" and now - last_emit < 0.4:
                continue
            last_emit = now
            emit({
                "type": "progress", "event": kind, "stage": event.get("stage"),
                "current": event.get("stage_current"), "total": event.get("stage_total"),
                "stageProgress": event.get("stage_progress"), "overall": event.get("overall_progress"),
                "part": event.get("part_index"), "parts": event.get("total_parts"),
                "elapsed": round(now - started, 1),
            })
            if now - last_usage > 2.0:
                last_usage = now
                emit(usage())
        elif kind == "error":
            emit(usage())
            fail("BABELDOC_ERROR", str(event.get("error")))
            return 3
        elif kind == "finish":
            result = event.get("translate_result")
            break
    watchdog_stop.set()
    stop_if_fatal()
    emit(usage())
    if result is None:
        fail("BABELDOC_NO_RESULT", "BabelDOC finished without a result.")
        return 3
    mono = getattr(result, "mono_pdf_path", None) or getattr(result, "no_watermark_mono_pdf_path", None)
    dual = getattr(result, "dual_pdf_path", None) or getattr(result, "no_watermark_dual_pdf_path", None)
    output = mono if fmt == "mono" else dual
    if not output or not Path(output).exists():
        fail("BABELDOC_NO_OUTPUT", "BabelDOC did not write the requested PDF.")
        return 3
    emit({
        "type": "done", "output": str(output), "seconds": round(time.monotonic() - started, 1),
        "chars": getattr(result, "total_valid_character_count", None),
        "textTokens": getattr(result, "total_valid_text_token_count", None),
    })
    return 0


def cmd_translate() -> int:
    raw = sys.stdin.readline()
    try:
        job = json.loads(raw)
    except json.JSONDecodeError:
        fail("BAD_JOB", "The job could not be read.")
        return 2
    for key in ("input", "outputDir", "langOut", "model"):
        if not job.get(key):
            fail("BAD_JOB", "Missing " + key)
            return 2
    try:
        return asyncio.run(run_translation(job))
    except KeyboardInterrupt:
        fail("CANCELLED", "")
        return 130
    except Exception as error:  # noqa: BLE001
        name = type(error).__name__
        message = str(error)
        code = "BABELDOC_ERROR"
        if "Authentication" in name or " 401" in message:
            code = "PROVIDER_AUTH"
        elif "RateLimit" in name or " 429" in message:
            code = "PROVIDER_RATE_LIMIT"
        elif "NotFound" in name or " 404" in message:
            code = "PROVIDER_MODEL_NOT_FOUND"
        elif "APIConnection" in name or "ConnectError" in name or "Timeout" in name:
            code = "PROVIDER_UNREACHABLE"
        elif "Scanned" in name or "scanned" in message.lower():
            code = "SCANNED_PDF"
        elif "Encrypt" in name or "password" in message.lower():
            code = "PDF_ENCRYPTED"
        sys.stderr.write(traceback.format_exc())
        fail(code, name + ": " + message)
        return 3


def main(argv: list[str]) -> int:
    quiet_logging()
    if not argv:
        fail("BAD_ARGS", "No command")
        return 2
    command = argv[0]
    try:
        if command == "--self-check":
            return cmd_self_check()
        if command == "--prepare":
            return cmd_prepare("--fonts" in argv[1:])
        if command == "--info" and len(argv) >= 2:
            return cmd_info(argv[1])
        if command == "--thumbnail" and len(argv) >= 3:
            return cmd_thumbnail(argv[1], argv[2], int(argv[3]) if len(argv) > 3 else 360, int(argv[4]) if len(argv) > 4 else 0)
        if command == "--translate":
            return cmd_translate()
    except Exception as error:  # noqa: BLE001
        sys.stderr.write(traceback.format_exc())
        fail("DRIVER_ERROR", type(error).__name__ + ": " + str(error))
        return 3
    fail("BAD_ARGS", "Unknown command " + command)
    return 2


if __name__ == "__main__":
    if sys.platform in ("darwin", "win32"):
        import multiprocessing as mp

        mp.set_start_method("spawn", force=True)
    sys.exit(main(sys.argv[1:]))
