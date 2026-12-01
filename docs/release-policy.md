# Release policy

This is the procedure for preparing and publishing every Nodus release, including
hotfixes. [Release notes and GitHub descriptions](release-notes-authoring.md)
covers how the notes are written and generated, and
[CONTRIBUTING.md](../CONTRIBUTING.md#publishing-releases) covers the release
workflows.

## 1. Choose the version (SemVer)

- **Major (x.0.0):** changes that are incompatible with earlier versions, or a
  major architectural restructuring.
- **Minor (0.x.0):** new features that are compatible with earlier versions, for
  example Nodus Scriptor.
- **Patch (0.0.x):** bug fixes and small compatible adjustments.

## 2. Update every version identifier

Update the version and its slugs and references in every place that records it.
The previous release preparation commit lists those files. The desktop app, Nodus
Server and the browser extension share one version number.

## 3. Write the What's New modal

- Write the modal in every language available in the interface.
- Use the three current sections: **New features**, **Enhancements**, **Fixes**.
- Register each new main feature in the section that matches it.

## 4. Write the release notes

- Use clear, direct and concise language for each feature or fix. Avoid
  metaphors and figurative expressions. Add detail only when a feature needs it.
- Document only the final features and fixes that ship for the first time.
  Leave out intermediate adjustments and successive corrections made before
  they were released.

## 5. Publish and merge

- Confirm that the modal is fully translated into every language.
- Open the issue and the pull request in English.
- Merge into `main` as soon as CI finishes green.

## 6. Deploy the release

Monitor the process and start the publication workflow for the release
immediately after the merge. Make sure every check passes.

## Plugin-only Zotero releases

Nodus for Zotero can ship on its own when only the plugin changes and it keeps
working with the current Nodus desktop app and server. No Nodus release is
made: no installers, no What's New modal and no change to the desktop version.

1. **Version.** Use `X.Y.Z.N`, where `X.Y.Z` is the current Nodus version and
   `N` counts plugin-only releases on top of it (`5.19.1.1`, `5.19.1.2`, …).
   Zotero installs each one as an update, and the next Nodus release
   (`5.20.0`) is newer still. Set it in `zotero-plugin/manifest.json` only.
2. **Notes.** Write `docs/zotero-plugin-releases/X.Y.Z.N.md` in English, with
   the same rules as the release notes above. Say which Nodus version it works
   with.
3. **Publish.** Open the issue and the pull request in English and merge when CI
   is green. Then push the annotated tag `zotero-vX.Y.Z.N` («Nodus for Zotero
   X.Y.Z.N») on the merge commit. The *Zotero plugin release* workflow tests and
   packages the plugin and publishes a GitHub release with the XPI and its
   `updates.json`. It never marks that release as Latest, so desktop downloads
   and app updates keep pointing at the Nodus release. It then adds the new
   plugin version to the `updates.json` of the Latest Nodus release, the feed
   every installed plugin reads, so Zotero's Tools → Plugins → Check for Updates
   offers it. Only that feed file changes.
4. **Next Nodus release.** When preparing it, set the plugin manifest back to the
   exact Nodus version (`5.19.1.1` → `5.20.0`, not `5.20.0.1`). The release build
   stops if they differ. Plugin changes already published in a plugin-only
   release are not repeated in the Nodus release notes.
