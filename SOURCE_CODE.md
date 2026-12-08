<!--
SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
SPDX-License-Identifier: AGPL-3.0-only
-->

# Corresponding source for Nodus

Nodus 5.22.0 is licensed exclusively under the GNU Affero General Public
License v3.0 (`AGPL-3.0-only`). The complete, unmodified license text is in
[`LICENSE`](LICENSE). Versions published through Nodus 3.2.7 remain available
under the MIT license that accompanied those releases.

The preferred form for modifying the official Nodus 5.22.0 release is available
from the immutable release tag and its source archives:

- Tag and release: https://github.com/jorgepb96/nodus/releases/tag/v5.22.0
- Source tree: https://github.com/jorgepb96/nodus/tree/v5.22.0
- Tar archive: https://github.com/jorgepb96/nodus/archive/refs/tags/v5.22.0.tar.gz
- ZIP archive: https://github.com/jorgepb96/nodus/archive/refs/tags/v5.22.0.zip

The source includes the desktop app, Nodus Server, build scripts, lockfile and
the material needed to rebuild the distributed work. Install the locked
dependencies with `npm ci`, then use the build commands in
[`README.md`](README.md), [`CONTRIBUTING.md`](CONTRIBUTING.md) and
[`server/README.md`](server/README.md).

The installers also carry Nodus for Zotero (`nodus-zotero.xpi`). Up to
5.21.0.17 it was built from this repository; it's now developed and released in
[jorgepb96/nodus-for-zotero](https://github.com/jorgepb96/nodus-for-zotero).
The XPI has its own `SOURCE_CODE.md`, which names the release tag of its
source.

## Modified network deployments

Anyone who modifies and deploys Nodus Server must provide the Corresponding
Source for the version users are actually interacting with. Set
`NODUS_SOURCE_URL` to a stable, public URL for that exact source. Official
unmodified builds default to the immutable Nodus version tag. The server shows
this URL in its web interface and returns it as `sourceCodeUrl` from its health
and about/capabilities responses.

Do not point a modified deployment at the official repository unless that
repository contains the complete source for the deployed modifications.
