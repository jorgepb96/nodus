"""Kokoro-82M backend: one quantized ONNX checkpoint plus the published voice pack.

`kokoro-onnx` runs the model on the CPU through ONNX Runtime and phonemizes English and
Spanish with espeak-ng (packaged by `espeakng-loader`), so no PyTorch or system espeak is
needed. The model is one 82M graph and every voice is a style vector in `voices-v1.0.bin`;
there is no per-voice download. Kokoro is fast enough that each fragment is synthesized
whole and written as WAV, like Phonon.
"""
from __future__ import annotations

import gc
import os
import pathlib
import re
import shutil
import tempfile
import time

# espeak-ng's bundled dylib has a build-time data path. Point it at the wheel's data
# before phonemizer (or any library constructor) initializes the native library.
#
# The dylib refuses a long data path (the userData environment path easily exceeds its
# internal buffer), so the wheel's data is copied to a short path in the system temporary
# directory. The copy is reused between runs, which makes it essential to tell a complete
# copy from an older or interrupted one: a half-copied tree can still contain `phontab`
# while missing the language files, and espeak then finds no voices at all, so every
# synthesis fails with `language "en-us" is not supported by the espeak backend`. The
# marker is written last and carries the layout version, so an old or partial tree is
# rebuilt instead of being trusted. Bump `ESPEAK_DATA_VERSION` when the copy changes.
ESPEAK_DATA_VERSION = "2"
ESPEAK_DATA_DIR = "nodus-espeak-ng-data"


def _espeak_data_ready(target):
    """True when the short copy is complete and up to date."""
    try:
        marker = (target / ".nodus-version").read_text(encoding="utf-8").strip()
        return (
            marker == ESPEAK_DATA_VERSION
            and (target / "phontab").is_file()
            and (target / "lang" / "gmw" / "en").is_file()
        )
    except OSError:
        return False


def _copy_espeak_data(source, target):
    """Replace `target` with a complete copy of `source`, then leave a version marker.

    The copy is built in a sibling directory and moved into place only once it is
    complete, so an interrupted run never leaves a tree that looks ready.
    """
    staging = pathlib.Path(tempfile.mkdtemp(prefix="nodus-espeak-", dir=str(target.parent)))
    data = staging / "data"
    try:
        shutil.copytree(source, data)
        (data / ".nodus-version").write_text(ESPEAK_DATA_VERSION, encoding="utf-8")
        shutil.rmtree(target, ignore_errors=True)
        try:
            os.replace(data, target)
        except OSError:
            # Another process may have installed a complete copy first.
            if not _espeak_data_ready(target):
                raise
    finally:
        shutil.rmtree(staging, ignore_errors=True)


def espeak_data_path():
    """A complete, short copy of espeak-ng's data; `None` when it cannot be prepared."""
    source = pathlib.Path(espeakng_loader.get_data_path())
    target = pathlib.Path(tempfile.gettempdir()) / ESPEAK_DATA_DIR
    if _espeak_data_ready(target):
        return str(target)
    lock = target.parent / (ESPEAK_DATA_DIR + ".lock")
    handle = None
    # Two engines (Nodus and the Zotero plugin) may start at once: one copies, the
    # other waits briefly and then uses the finished copy.
    for _ in range(120):
        try:
            handle = os.open(str(lock), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            break
        except FileExistsError:
            time.sleep(0.05)
            if _espeak_data_ready(target):
                return str(target)
            # A copy takes well under a second: a lock this old belongs to a process
            # that died while copying, and must not block every later start.
            try:
                if time.time() - lock.stat().st_mtime > 60:
                    lock.unlink()
            except OSError:
                pass
    try:
        if not _espeak_data_ready(target):
            _copy_espeak_data(source, target)
    finally:
        if handle is not None:
            os.close(handle)
            try:
                lock.unlink()
            except OSError:
                pass
    return str(target) if _espeak_data_ready(target) else None


try:
    import espeakng_loader  # noqa: F401  (fail at construction, not at the first sentence)

    _espeak_data = espeak_data_path()
    if _espeak_data:
        os.environ["ESPEAK_DATA_PATH"] = _espeak_data
        # phonemizer reads its own variable when it initializes espeak without a path
        # (the self-check does), so keep both in sync.
        os.environ["PHONEMIZER_ESPEAK_DATA_PATH"] = _espeak_data
    else:
        def espeak_data_path():  # noqa: F811 - the self-check reports a missing espeak install
            return None
except Exception:  # noqa: BLE001 - the self-check reports a missing espeak install
    def espeak_data_path():
        return None

LANGUAGES = ("es", "en")
MAX_CHUNK_CHARS = 360
DEFAULT_VOICE = "af_heart"


def _sentences(text):
    return [part.strip() for part in re.findall(r"[^.!?…]+[.!?…]+(?:[\"'”’)\]]+)?|[^.!?…]+$", text) if part.strip()]


def _hard_wrap(sentence, limit):
    if len(sentence) <= limit:
        return [sentence]
    out, line = [], ""
    for word in re.split(r"\s+", sentence):
        if not word:
            continue
        if len(word) > limit:
            if line:
                out.append(line)
                line = ""
            out.extend(word[i:i + limit] for i in range(0, len(word), limit))
            continue
        if line and len(line) + 1 + len(word) > limit:
            out.append(line)
            line = ""
        line = f"{line} {word}".strip()
    if line:
        out.append(line)
    return out


def chunk_text(text, limit=MAX_CHUNK_CHARS):
    """Sentence-aligned chunks under Kokoro's 509-token ceiling; never drops text."""
    clean = re.sub(r"\s+", " ", text).strip()
    if not clean:
        return []
    if len(clean) <= limit:
        return [clean]
    chunks, current = [], ""
    for sentence in _sentences(clean):
        for piece in _hard_wrap(sentence, limit):
            if current and len(current) + 1 + len(piece) > limit:
                chunks.append(current)
                current = ""
            current = f"{current} {piece}".strip()
    if current:
        chunks.append(current)
    return chunks


class KokoroBackend:
    name = "kokoro"
    device = "cpu"
    sample_rate = 24000

    def __init__(self):
        from kokoro_onnx import Kokoro  # noqa: F401  (fail at construction, not first synth)

        self._kokoro_cls = Kokoro
        self._kokoro = None
        self.model_path = None
        self.voices = set()
        self.device_name = "CPU · ONNX Runtime · int8"

    @property
    def loaded(self) -> bool:
        return self._kokoro is not None

    def load(self, model_path):
        directory = pathlib.Path(model_path)
        onnx = sorted(directory.glob("*.onnx"))
        pack = sorted(directory.glob("voices*.bin"))
        if not onnx:
            raise RuntimeError(f"no Kokoro ONNX model at {directory}")
        if not pack:
            raise RuntimeError(f"no Kokoro voice pack at {directory}")
        from kokoro_onnx.config import EspeakConfig

        data_path = espeak_data_path()
        self._kokoro = self._kokoro_cls(str(onnx[0]), str(pack[0]), espeak_config=EspeakConfig(
            data_path=data_path, lib_path=espeakng_loader.get_library_path()))
        self.voices = set(self._kokoro.get_voices())
        self.model_path = str(directory)
        self.sample_rate = 24000
        if DEFAULT_VOICE not in self.voices:
            raise RuntimeError("the Kokoro voice pack has no default voice")

    def unload(self):
        self._kokoro = None
        self.model_path = None
        self.voices = set()

    def release_memory(self):
        gc.collect()

    def supports_cloning(self) -> bool:
        return False

    def register_voice(self, name: str, path: str) -> None:
        raise RuntimeError("Kokoro voices are built into the voice pack")

    def clone_voice(self, name: str, pcm) -> None:
        raise RuntimeError("Kokoro cannot clone voices from a recording")

    def load_audio(self, path, sample_rate):
        raise RuntimeError("Kokoro does not use reference audio")

    def synth_fragment(self, text, prompt=None, *, lang="en", voice=None, check_cancel=None, **_):
        if self._kokoro is None:
            raise RuntimeError("no Kokoro model loaded")
        if check_cancel is not None:
            check_cancel()
        chosen = voice if voice in self.voices else DEFAULT_VOICE
        language = "es" if lang == "es" else ("en-gb" if chosen.startswith(("bf_", "bm_")) else "en-us")
        pieces = chunk_text(text)
        if not pieces:
            return [], {"steps": 0, "truncated": False}

        import numpy as np

        rendered = []
        rate = self.sample_rate
        for piece in pieces:
            if check_cancel is not None:
                check_cancel()
            audio, rate = self._kokoro.create(piece, voice=chosen, speed=1.0, lang=language)
            rendered.append(np.asarray(audio, dtype=np.float32))
        if not rendered:
            return np.zeros(0, dtype=np.float32), {"steps": 0, "truncated": False}
        gap = np.zeros(int(rate * 0.06), dtype=np.float32)
        joined = rendered[0]
        for part in rendered[1:]:
            joined = np.concatenate((joined, gap, part))
        return joined, {"steps": 0, "truncated": False}
