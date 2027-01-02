# FolioOffice

Private, offline-first Android office suite for Word (DOCX), Excel (XLSX), PowerPoint (PPTX), PDF viewing, and document scanning — with no account required.

## Key Features
- **Offline Document Editing**: Create and edit DOCX, XLSX, PPTX, and CSV files locally via `ranuts/document` (based on ONLYOFFICE), with local **Save** (IndexedDB + Android storage), separate-file **Save As** / PDF export via per-format URI tracking (`ACTION_CREATE_DOCUMENT`), and Excel cell commit + silent 20s / background auto-recovery into Recent.
- **Two-Row Wrapped Mobile Toolbar & Touch Selection**: Docked two-row bottom editor toolbar keeps all controls (`⋯` ribbon toggle, `🔍` zoom, `▤ Slides` toggle in PowerPoint, formatting, and `Type`) visible on screen without horizontal overflow, alongside unified zoomed-out (`width=720`) layouts, keyboard-safe `⋮ More` menu dismissal, touch double-tap word selection, and press-and-hold paragraph selection.
- **Mobile Type Box & Scrollable Excel Grid**: Choose **Manual** (default) or **Automatic** Type box opening in Settings. Includes a unified theme-aware `#fx-type` box for Word and PowerPoint (**B / I / U**, font size controls, font family selector, **Done** / tap-outside commit, and picture insertion) and a scrollable `A1+` Excel `#fx-grid` box with formula-bar mode, syntax hints, 52+ formula auto-suggestions, tap/drag range picking (`A1:A100`), automatic closing parentheses, and auto-hide when menus open.
- **PDF Viewing & Recent Swipe/Delete Gestures**: Open PDFs from `+ → Read PDF` in the zoomable viewer with the most recent 10 PDFs logged automatically into **Recent** (newest first, with size and format badge). Swipe right with live action hints to pin/unpin, or swipe left (or long-press for the Material You action sheet) to permanently delete linked files from storage with confirmation.
- **Scan to PDF**: Capture multi-page scans with Google ML Kit Document Scanner (requires Google Play services and a one-time on-device model download).
- **Centered Nav Pill, Circular `+` & Settings Sliders**: Material You bento home screen with an offline Quote of the Day (with 5-tap / long-press easter egg), breathing green Online status indicator, full-viewport swipe between **Home** and **Recent**, centered nav bar with circular `+` creation button beside it, touch-scrubbable **Appearance** (**System**, **Light**, **Dark**, **Dynamic** Monet) and **Type box opening** controls, and customizable **Ribbon size** & **Side panel size** sliders (70%–160%) in Settings.
- **Fast Offline Startup & In-App Updater**: Skips the 15-second offline Service Worker controller wait on local assets, caches static WASM/JS bundles cleanly while keeping APK size trimmed, displays live `ConnectivityManager` Online/Offline status, and supports GitHub Releases update checks with in-app APK installation.

## Privacy & Permissions
All document editing, scanning, and PDF reading run **100% locally on-device**. The WebView restricts requests strictly to local bundled assets (`appassets.androidplatform.net`) and blocks all external network traffic (`403` for any non-appassets host).

- `INTERNET` and `ACCESS_NETWORK_STATE` permissions are used solely for the live Online/Offline status pill and GitHub Releases update checks/downloads.
- `REQUEST_INSTALL_PACKAGES` is used only when you choose to download and install an app update APK from GitHub Releases.

## Installation
Download the latest signed APK from [GitHub Releases](https://github.com/Shadow0004/FolioOffice/releases) (or from GitHub Actions build artifacts).

Each release includes `SHA256SUMS.txt` so you can verify the APK checksum before installing:
```sh
sha256sum -c SHA256SUMS.txt
```

## Version & Branches
- Current version: **v0.5.2**
- `main`: FolioOffice Android suite
- `tauri-superdoc`: Folio Write (Word-only Tauri v2 + SuperDoc editor)

## License
GNU Affero General Public License v3.0 ([AGPL-3.0](LICENSE)).
