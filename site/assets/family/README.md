# Sources of the family screenshots and icons

Screenshots of the other Nodus apps, converted to WebP for the family pages
Folders sit under `site/assets/family/` (`site/imago/`, `site/link/`, `site/reader/`, `site/presenter/`, `site/drift/`, `site/zotero-plugin/`
and the front page). Each comes from the app's own repository.

| Folder | Source |
|---|---|
| `imago/` | `jorgepb96/nodus-imago` · `docs/screenshots/readme-*.png` (1280 px wide). The photographs shown are by Jean Laurent and his studio from public collections; rights for each are listed in that repository's `docs/screenshots/README.md`. |
| `link/` | `jorgepb96/nodus-mobile` · `docs/mobile-0.1.0/appstore/screenshots/iphone-en-*.png` (600 px wide). Example vault content. |
| `reader/` | `jorgepb96/nodus-reader` · `design/screens/iPhone-*.png` (600 px wide). Public-domain and published book titles only. |
| `presenter/` | `jorgepb96/nodus-presenter` · `Screenshots/iphone-*.png` and `iphone16promax-{dark-estudio,light-docencia}.png` (600 px wide). Demo presentation. |
| `drift/` | `jorgepb96/nodus-drift` · `screenshots/{01-home,02-mix,03-saved,04-meditation-controls,08-sound-library}.png` (600 px wide). |
| `zotero/` | `jorgepb96/nodus-for-zotero` · `scripts/smoke-zotero-xpi.mjs --readme-shots --chat-model lmstudio:qwen/qwen3-4b-2507` (1280 px wide, the Translation Center cropped to 16:10). Zotero 10 on a throwaway profile with a made-up article and references; the chat answer comes from the local model. |

App icons in `site/assets/family/icons/` come from each app's asset catalogue
(`AppIcon`), resized to 256 px: Imago `build/icon.png`, Link
`ios/Nodus/Assets.xcassets/AppIcon.appiconset/icon-1024.png`, Reader
`design/icon/AppIcon-Dark.png`, Presenter
`App/Assets.xcassets/AppIcon.appiconset/icon-dark.png`, Drift
`ios/NodusDrift/Assets.xcassets/AppIcon.appiconset/AppIcon.png`. The Nodus for Zotero icon
is the N of that repository's README banner (`docs/screenshots/readme-banner.jpg`) on a
rounded tile.
