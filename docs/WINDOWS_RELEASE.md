# Windows release

## Current status

The [Windows CI run of 5 December 2026](https://github.com/SeboHasee/KnotCanvas/actions/runs/47514723326) (commit `a6a3e3c`) passed every automated check for both the installer and the portable ZIP: build, install, launch, editor interaction, native save dialog, recovery after restart, uninstall, and portable mode writing nothing to the user profile.

A user then found on Windows that **New blank pattern**, **Convert to pattern** and **Open project** did nothing, and that the close prompt did not stop the window closing. The smoke test had not pressed any of them. The cause was a missing dialog permission; it is described in [DEBUGGING.md](DEBUGGING.md#findings-image-import-and-new-blank-pattern-did-nothing-on-windows-010-ci-builds). The fix also extends the smoke test to answer the native confirmation, choose and convert an image, and check the log file. Its result on the Windows runner is shown by the CI run of the fixing commit; the close prompt is still checked manually only.

The [next Windows run](https://github.com/SeboHasee/KnotCanvas/actions/runs/47518066130) built and launched the installer and showed the replacement confirmation, but its UI Automation test timed out locating the Cancel button despite the button appearing in the application's accessibility tree. The confirmation lookup has since been adjusted; the new test and the image conversion and portable checks remain to be verified on Windows.

The [following run](https://github.com/SeboHasee/KnotCanvas/actions/runs/47519107082) found an element named Cancel, but it did not support the requested Invoke pattern. The managed UI Automation API has no legacy-accessibility pattern, so the smoke test now falls back to a Win32 button click and then the keyboard (Escape or Enter), and records candidate control details. The exact accessibility provider behavior and the remaining Windows checks still need verification.

The [next run](https://github.com/SeboHasee/KnotCanvas/actions/runs/47521572529) built both packages and passed the installed editor's recovery and New blank pattern Cancel/OK checks. It then failed in the smoke test's filename-field lookup, before choosing the test image: the lookup required automation ID `1148` and control type Edit on the same element. The test now also searches the edit inside that filename container and falls back to the named filename edit; the Open button has a name-based fallback too. Failures print native-dialog control IDs, types and supported patterns, and the temporary image is removed on both success and failure. Image conversion, log assertions and the extended portable check still await a passing Windows run.

The [next run](https://github.com/SeboHasee/KnotCanvas/actions/runs/47522394638) still timed out on the filename field: the dialog exposed its native Edit and Open Button as panes without UI Automation patterns. The smoke test now falls back to their native window handles to set the filename and click Open. The remaining image conversion and portable checks still need verification on a Windows runner.

[CI run 47525113128](https://github.com/SeboHasee/KnotCanvas/actions/runs/47525113128) (commit `cf837ea`) then passed the whole smoke test for the installer and the portable ZIP, and the user confirmed on Windows that image import works.

[CI run 47529784323](https://github.com/SeboHasee/KnotCanvas/actions/runs/47529784323) (commit `65f0deb`) then passed with the knot resolution controls and the background worker, which confirmed that the worker starts in WebView2.

Since then the image conversion was changed so that the pattern follows the image settings without a Convert button ([IMAGE_CONVERSION.md](IMAGE_CONVERSION.md)), and the numbered chart, the working guide and the print preview were added ([CHART_AND_PRINT.md](CHART_AND_PRINT.md)). The smoke test was changed to match. That work was checked in Chromium, including printing the preview to PDF; it has not yet run in WebView2 on Windows, and nothing was printed on paper.

After that the grid was split into knot lines and counting lines, the PNG export gained a numbered chart, and the chart view was changed to open as one connected chart with a one-page PDF that the application writes itself ([CHART_AND_PRINT.md](CHART_AND_PRINT.md)). The smoke test was changed to match. This was checked in Chromium and the PDFs with Poppler; it awaits a Windows run.

This is not a published release.

The release workflow will not publish while the smoke test fails. When a run fails, the `smoke-diagnostics` artifact holds screenshots, process lists and the application log from the runner.

## What is built

`.github/workflows/windows-build.yml` runs on a GitHub Windows runner and produces:

| File | What it is |
| --- | --- |
| `KnotCanvas-Setup-x64.exe` | NSIS installer. Installs for the current user without administrator rights, creates a Start menu shortcut and an uninstaller, and runs the embedded WebView2 bootstrapper when the runtime is missing (needs internet in that case). |
| `KnotCanvas-Portable-x64.zip` | A `KnotCanvas` folder with `KnotCanvas.exe`, the `KnotCanvas.portable` marker, a README and the licence. |
| `SHA256SUMS.txt` | SHA-256 checksums of both files. |

MSI is deferred past 1.0.

## How to get a build

- **Every pull-request commit:** the CI workflow runs the Windows build and smoke test. Runs started by the coding agent wait for approval in the Actions tab. The files are attached to the workflow run as an artifact named `KnotCanvas-<version>-windows-x64` (Actions tab → the run → Artifacts). Artifacts expire and need a GitHub login.
- **A release:** push a tag that matches the version, for example `v0.1.0`, or run **Windows release** manually from the Actions tab. The workflow builds, smoke-tests, verifies the checksums and publishes a GitHub pre-release. It refuses to overwrite an existing release.

The manual **Run workflow** button only appears once the workflow file is on the repository's default branch. Pushing a tag works from any branch.

To release a new version: change `version` in `package.json` and in `src-tauri/Cargo.toml` (CI fails if they differ), run `npm install` and `cargo check` so both lock files follow, commit, then tag.

## Portable mode

Portable mode is switched on by the `KnotCanvas.portable` file beside the executable.

- Webview data, which holds settings and recovery, goes to `KnotCanvasData` beside the executable.
- If that folder cannot be created or written, KnotCanvas shows the reason and exits. It does not fall back to the user profile.
- WebView2 must already be installed. If it is not, KnotCanvas shows a message with the download address and exits.
- Project files are saved wherever the user chooses.
- Only one KnotCanvas runs at a time. Starting the portable copy while the installed copy is open focuses the open one.

## Signing

Builds are **not code-signed**. SmartScreen may warn on first run. This is documented in the release notes and the portable README.

Two different keys exist and must not be confused:

- **Authenticode certificate:** identifies the publisher to Windows and SmartScreen. Not configured. When one is available it is supplied through protected repository secrets and never committed.
- **Tauri updater key:** signs update packages for automatic updates. Automatic updates are deferred past 1.0, but the key pair must be generated and stored safely before the first public release so later versions can be trusted by earlier ones. Not generated yet.

## Automated smoke test

`scripts/smoke-test-windows.ps1` runs on the runner after every build:

1. Silent install; the executable, uninstaller and Start menu shortcut exist.
2. Plain launch: the process stays running and WebView2 data appears in the user profile.
3. Editor check through Windows UI Automation (`scripts/ui-check-windows.ps1`), the interface screen readers use; the application is started normally and nothing is injected into it: the canvas is present, the desktop platform layer is active, pressing **+ Add** updates the status bar and marks the project unsaved, **Save project** opens a native Windows dialog and closing that dialog saves nothing, after the application is stopped and started again the added colour is still there, **New blank pattern** shows a native confirmation where Cancel keeps the pattern and OK replaces it, an image chosen through the native Open dialog loads and becomes the pattern without anything else being pressed, the knot resolution controls and the colour key are shown, **Finish adjusting** keeps the pattern, **Chart, print and PDF** opens the connected chart with its one-page PDF and row checklist buttons and closes again, and the log file contains the start-up and conversion entries and shows that the conversion ran in the background worker.
4. Silent uninstall; the executable is gone.
5. Portable ZIP: the same launch and editor checks; data appears in `KnotCanvasData` and nothing appears in the user profile.

What it does not cover: writing a file through the Save dialog, opening a project, drawing on the canvas, the print dialog and anything on paper, the unsaved-changes prompt on close, printing, the WebView2 bootstrapper (runners already have WebView2), Windows 10, SmartScreen, and the two start-up error messages.

## Manual checklist

Run once per release candidate on a real Windows 11 PC, using the files from the release page. Record the version, date and result in the release notes.

1. Download the installer. Note any SmartScreen prompt. Install.
2. Start KnotCanvas from the Start menu. The editor appears.
3. Paint a few cells, add a colour, undo and redo.
4. **Save project** opens a Windows save dialog. Save to Documents. The status bar says the project was saved.
5. Save again over the same file. Windows asks before replacing it.
6. **Open project** opens a Windows dialog; open the saved file.
7. **New blank pattern** asks first; Cancel keeps the pattern, OK replaces it. Import an image: a thumbnail appears and the image becomes the pattern. Drag **Knot resolution**: the pattern, palette and counts follow, and the height keeps the image's proportions. Save without pressing anything else and reopen the file: it matches the canvas. **Finish adjusting** keeps the pattern at the same size on screen. Draw on it, press **Adjust image again**: it asks first. **Cancel adjustment** restores the earlier pattern. **Open log folder** opens a folder containing `knotcanvas.log`; **Save debug log** saves a text file.
8. Export SVG, CSV and PNG; open each file.
9. **Chart, print and PDF** opens one connected chart: zoom to a single knot, move to the last row, save the one-page PDF and open it in a PDF reader (one page, last row and numbers present). Save a numbered PNG. Choose **Print tiled sheets**: it shows paper-sized pages. Switch between A4 and US Letter and the page types. **Print / Save as PDF** opens the print dialog with the same pages; save a PDF and print one working-chart sheet and one swatch-scaled template sheet at 100%: nothing is cut off and the bar on the template measures 100 mm.
10. Make an edit and close the window. KnotCanvas asks before closing. Cancel keeps it open.
11. Close and restart. The last pattern is recovered.
12. Start KnotCanvas a second time while it is open. The existing window comes to the front.
13. Disconnect from the internet and start KnotCanvas. It works.
14. Uninstall from Windows Settings. Saved project files are still in Documents.
15. Portable: extract the ZIP to Documents and run `KnotCanvas.exe`. A `KnotCanvasData` folder appears beside it after an edit.
16. Portable, unwritable: copy the extracted folder somewhere read-only (for example a write-protected USB drive) and run it. It explains the problem and exits.

Separately, in a clean Windows VM **without** WebView2:

17. Run the installer with internet access. WebView2 is installed and KnotCanvas starts.
18. In a second clean VM, run the portable build. It explains that WebView2 is missing and exits.

## Known limitations of 0.1.0

- Unsigned.
- Save always asks for a location; there is no save-in-place, autosave to file, or recent-files list yet (M2).
- Recovery is the webview's local storage, not a crash-safe journal.
- Confirmation prompts use the native OK/Cancel message box; the buttons are not labelled with the action.
- No file association for `.knotcanvas`.
