#!/bin/sh
# Regenerate the hash-pinned lock of the Translation Center (Nodus for Zotero), then check
# it against every platform it serves: macOS 14+ on Apple silicon, macOS 13+ on Intel,
# Windows x64 and Linux x64. uv resolves; the plugin installs with pip
# (--require-hashes --no-deps --only-binary=:all:). Platform-specific pins live in
# requirements-babeldoc.in.
set -eu
cd "$(dirname "$0")"
uv pip compile requirements-babeldoc.in --universal --python-version 3.12 --generate-hashes \
  --only-binary :all: --emit-index-url --index-url https://pypi.org/simple -o requirements-babeldoc.lock
# Needs `packaging` in the interpreter that runs it. Reads only the index pages.
python3 ../ming-tts/verify_locks.py babeldoc
