# Interactive web demo

[Try Aligner Tracker](https://alecbytes.github.io/Aligner-Tray-Tracker/demo) on the repository's GitHub Pages site. This is a disposable sample. Use fictional values only. Refresh or choose **Reset Demo** to start over on tray 9 of 24, day 3, with a seven-day schedule and a 22-hour daily goal.

## How it works

- `npm run build:demo` selects a separate Expo Router root in `demo/routes` and exports a single web entry under the repository path. Normal app builds keep their existing routes and database provider.
- The demo uses the generic React Native screens, tray artwork, timestamp calculations, SQLite repositories and migrations. Each document opens Expo SQLite `:memory:` and seeds eight complete trays plus the current one using local calendar dates. No treatment changes survive a reload.
- The export excludes dotenv and inherited public variables, disables cloud and purchases, and resolves the notification hook to a no-op. No production providers, sign-in, analytics, notification prompts or companion startup run. Theme previews use the local theme provider.
- [Expo SQLite for SDK 57](https://docs.expo.dev/versions/v57.0.0/sdk/sqlite/) needs WASM and SharedArrayBuffer. Pages lacks configurable isolation headers. Our small service worker adds COOP and COEP within `/Aligner-Tray-Tracker/` and does no offline caching. The first uncontrolled visit registers it and navigates once to `/demo` with a temporary tab-only sessionStorage retry marker before SQLite opens. The worker serves revalidated `demo.html` at `/demo` without redirecting through the repository root. The project root, legacy `/tracker` links and deep reloads return to `/demo`.
- Expo SQLite 57 initializes its persistent file pool even when opening an in-memory database. On web demo builds only, Metro substitutes Expo's own MemoryVFS for that pool. Each tab runs independent SQLite without taking exclusive browser file handles. Check the worker import in `metro.config.js` when upgrading Expo SQLite. The service worker registration may remain. Blocking site storage, workers, isolation or WASM can prevent startup. The demo offers retry guidance on initialization failure or timeout.

## Trying the menu

The tracker and menu follow the reference images in `screenshots/ios`. The demo substitutes a browser presentation for the tracker while keeping the app's treatment and retainer controllers. The bell opens Notifications. The Menu button opens the grouped list. Scroll down for Help and Reset App.

- **Statistics → Graphs** shows Wear Time, Goal Progress and Tray Progress for 7 days, 30 days or the full treatment. Scroll sideways to see older bars. Choose a bar to read its value or scroll down for exact figures. Tray durations cover only the selected range.
- **Edit In/Out Times** groups past days into expandable weeks. Choose an event to correct it, or choose Add Missing Time and select IN or OUT before setting both times. The demo uses the browser's local date and time controls and the app's correction rules.
- **Notifications** stores reminder preferences in the sample database without requesting permission or sending alerts.
- **Share Progress** builds Brief, Summary and Detailed previews from the statistics snapshot. Copy progress uses the clipboard on request.
- **Themes** applies one of the six app palettes locally. **Cloud Backup** explains the iOS feature with no sign-in or upload.
- **Retainer Mode** completes the example treatment, keeps its history and switches to retainer tracking. Turning it off opens setup. The menu changes to show completed treatment statistics and plan history.
- **Reset App** clears this session after confirmation and opens setup. The separate **Reset Demo** link always restores the original example.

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
git -C $site add -f -- .nojekyll 404.html index.html demo.html favicon.ico isolate.js _expo assets metadata.json
git -C $site diff --cached --stat
git -C $site commit -m "Refresh Aligner Tracker demo"
git -C $site push origin gh-pages
```

In **Settings → Pages**, select **Deploy from a branch**, **gh-pages**, **/(root)**. Keep `.nojekyll` and all assets including `assets/node_modules`. Publishing is manual. Merging source changes to main does not update the site.

## Browser checks and limits

Verified December 13, 2026 in headless desktop Chrome 158 on Windows. The initial Pages build (gh-pages commit `a1c23b8`) passed a fresh visit at 390 × 844 with isolation enabled, SharedArrayBuffer available and HTTP 200 for the worker and WASM. The migrated sample opened, OUT elapsed time advanced, IN resumed, plan edits changed 24 to 26 trays, and advancing to tray 10 started OUT. Statistics loaded. Refresh there and Reset Demo after another toggle each restored tray 9 of 24 IN. No third-party requests appeared. The first database choice worked, so no sql.js adapter or alternate host was needed.

Local checks also covered 320 × 568 and desktop layouts, plan history, edit-time navigation, a theme preview, graph values, deep refresh and the blocked-worker error. The owner confirmed that the web demo passed iOS testing. The device model, browser and OS version were not recorded. Desktop Safari, Firefox, Edge and Android browsers remain untested.

Check the public URL independently after each deployment. Reopen `/demo` in an existing profile too. Confirm that the worker serves the document at `/demo` without a redirect to the project root. Open two tabs in the same browser profile, mark one OUT and verify the other starts IN. In a fresh profile verify `crossOriginIsolated === true`, `typeof SharedArrayBuffer === 'function'`, successful worker and WASM requests, and no third-party requests. Toggle OUT and IN, check advancing timers, save a new tray count, advance a tray, inspect statistics, refresh from a nested page, then test Reset Demo after another change.

The updated layout was checked locally at 320 × 568, 390 × 844 and 1366 × 768. Checks included IN and OUT states, plan editing, saved reminder preferences, progress previews, theme changes, nested history navigation, entering and leaving retainer tracking, setup and both reset paths. Chrome checks also covered the three charts across all three ranges, a time correction, a missing period, and canceling and confirming tray changes.

Browser controls approximate the iOS typography and glass effects. The charts use browser controls and the shared graph model. Some secondary screens, including Help and setup, retain the generic React Native layout. Help describes the full app. Purchases, account access, cloud operations, alert delivery and companion integrations are unavailable.
