# Interactive web demo

[Try Aligner Tracker](https://alecbytes.github.io/Aligner-Tray-Tracker/) on the repository's GitHub Pages site. This is a disposable sample. Use fictional values only. Refresh or choose **Reset Demo** to start over on tray 9 of 24, day 3, with a seven-day schedule and a 22-hour daily goal.

## How it works

- `npm run build:demo` selects a separate Expo Router root in `demo/routes` and exports a single web entry under the repository path. Normal app builds keep their existing routes and database provider.
- The demo uses the generic React Native screens, tray artwork, timestamp calculations, SQLite repositories and migrations. Each document opens Expo SQLite `:memory:` and seeds eight complete trays plus the current one using local calendar dates. No treatment changes survive a reload.
- The export excludes dotenv and inherited public variables, disables cloud and purchases, and resolves the notification hook to a no-op. No production providers, sign-in, analytics, notification prompts or companion startup run. Theme previews use the local theme provider.
- [Expo SQLite for SDK 57](https://docs.expo.dev/versions/v57.0.0/sdk/sqlite/) needs WASM and SharedArrayBuffer. Pages lacks configurable isolation headers. Our small service worker adds COOP and COEP within `/Aligner-Tray-Tracker/` and does no offline caching. The first uncontrolled visit registers it and navigates once with a retry marker before SQLite opens. Deep reloads return to the root through the worker or Pages' custom 404.
- Expo's worker initializes browser file-system support even for an in-memory database. Browser storage infrastructure and the worker registration may remain. Blocking site storage, workers, isolation or WASM can prevent startup. The demo offers retry guidance on initialization failure or timeout.

## Manual deployment

Use Node 22.13.0 and npm from the repository root. Run each step only after the previous one succeeds.

```powershell
npm.cmd ci
npm.cmd run validate
npm.cmd run build:demo
python -m http.server 8152 --bind 127.0.0.1 --directory dist
```

Open [the local export](http://127.0.0.1:8152/Aligner-Tray-Tracker/) in a fresh browser profile. Stop the server after testing. To republish, use a **fresh temporary clone** of the dedicated output branch. Check that it contains only the prior generated site before replacing its tracked files.

```powershell
$site = Join-Path $env:TEMP ("aligner-pages-" + [guid]::NewGuid())
git clone --single-branch --branch gh-pages https://github.com/AlecBytes/Aligner-Tray-Tracker.git $site
git -C $site ls-files
git -C $site rm -r -- .
Get-ChildItem -LiteralPath dist/Aligner-Tray-Tracker -Force | Copy-Item -Destination $site -Recurse -Force
git -C $site add -f -- .nojekyll 404.html index.html favicon.ico isolate.js _expo assets metadata.json
git -C $site diff --cached --stat
git -C $site commit -m "Refresh Aligner Tracker demo"
git -C $site push origin gh-pages
```

In **Settings → Pages**, select **Deploy from a branch**, **gh-pages**, **/(root)**. Keep `.nojekyll` and all assets including `assets/node_modules`. Publishing is manual. Merging source changes to main does not update the site.

## Browser checks and limits

Verified December 13, 2026 in headless desktop Chrome 158 on Windows. The live Pages build (gh-pages commit `a1c23b8`) passed a fresh visit at 390 × 844 with isolation enabled, SharedArrayBuffer available and HTTP 200 for the worker and WASM. The migrated sample opened, OUT elapsed time advanced, IN resumed, plan edits changed 24 to 26 trays, and advancing to tray 10 started OUT. Statistics loaded. Refresh there and Reset Demo after another toggle each restored tray 9 of 24 IN. No third-party requests appeared. The first database choice worked, so no sql.js adapter or alternate host was needed.

Local checks also covered 320 × 568 and desktop layouts, plan history, edit-time navigation, a theme preview, graph values, deep refresh and the blocked-worker error. Physical iPhone Safari, other Safari versions, Firefox, Edge and Android browsers remain untested. Use one demo tab at a time because the Expo worker may contend for browser storage.

Check the public URL independently after each deployment. In a fresh profile verify `crossOriginIsolated === true`, `typeof SharedArrayBuffer === 'function'`, successful worker and WASM requests, and no third-party requests. Toggle OUT and IN, check advancing timers, save a new tray count, advance a tray, inspect statistics, refresh from a nested page, then test Reset Demo after another change.

The generic graph views show exact values instead of native charts. Help describes the full app. Setup, retainer mode, purchases, backup, notifications and device integrations are outside the demo. Short screens can scroll. Visual polish and native parity are deferred.
