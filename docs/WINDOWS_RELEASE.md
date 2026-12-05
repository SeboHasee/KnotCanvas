# Windows release

## Current status

As of the [Windows CI run of 5 December 2026](https://github.com/SeboHasee/KnotCanvas/actions/runs/47513269290) (commit `d632711`):

- **Passed on the Windows runner:** Rust format, lint and unit tests; installer and portable ZIP build; silent install; executable, uninstaller and Start menu shortcut present; **the installed application starts**, shows a window titled "KnotCanvas", stays running and initialises WebView2 in the user profile.
- **Passed for the installed application:** editor rendering, desktop platform detection, palette editing, unsaved-change tracking, opening and cancelling the native save dialog, recovery after a restart, and silent uninstall.
- **Passed for the portable application:** ZIP layout, launch, and WebView2 data-folder creation beside the executable.
- **Failed:** the portable editor's UI Automation check timed out with no accessible descendants. The cause is not confirmed. The harness previously acquired its window provider once before the webview was ready; it now reacquires the current window/provider on each query and records window identity and exception details on failure. This change needs a Windows run.
- **Not yet confirmed on Windows:** portable editor interaction, save-dialog handling, recovery after a restart, and the final check that portable mode writes nothing to the user profile.
- **Passed on Linux:** the editor checks against a Linux build, in normal and portable mode.

The [installer and portable ZIP artifact](https://github.com/SeboHasee/KnotCanvas/actions/runs/47513269290/artifacts/15929792339) is available. The installer passed its automated smoke checks; the portable ZIP has not passed them all. This is not a published release.

The release workflow will not publish while the smoke test fails. When a run fails, the `smoke-diagnostics` artifact holds screenshots and process lists from the runner.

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
3. Editor check through Windows UI Automation (`scripts/ui-check-windows.ps1`), the interface screen readers use; the application is started normally and nothing is injected into it: the canvas is present, the desktop platform layer is active, pressing **+ Add** updates the status bar and marks the project unsaved, **Save project** opens a native Windows dialog and closing that dialog saves nothing, and after the application is stopped and started again the added colour is still there.
4. Silent uninstall; the executable is gone.
5. Portable ZIP: the same launch and editor checks; data appears in `KnotCanvasData` and nothing appears in the user profile.

What it does not cover: writing a file through the Save dialog, the Open dialog, drawing on the canvas, the unsaved-changes prompt on close, printing, the WebView2 bootstrapper (runners already have WebView2), Windows 10, SmartScreen, and the two start-up error messages.

## Manual checklist

Run once per release candidate on a real Windows 11 PC, using the files from the release page. Record the version, date and result in the release notes.

1. Download the installer. Note any SmartScreen prompt. Install.
2. Start KnotCanvas from the Start menu. The editor appears.
3. Paint a few cells, add a colour, undo and redo.
4. **Save project** opens a Windows save dialog. Save to Documents. The status bar says the project was saved.
5. Save again over the same file. Windows asks before replacing it.
6. **Open project** opens a Windows dialog; open the saved file.
7. Import an image and convert it.
8. Export SVG, CSV and PNG; open each file.
9. **Print / PDF** opens a print dialog.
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
- Confirmation prompts use the webview's built-in dialogs.
- No file association for `.knotcanvas`.
