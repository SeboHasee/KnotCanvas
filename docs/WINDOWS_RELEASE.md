# Windows release

## Current status

As of the first Windows CI run (4 December 2026):

- **Passed on the Windows runner:** Rust format, lint and unit tests; installer and portable ZIP build; silent install; executable, uninstaller and Start menu shortcut present.
- **Failed:** the WebDriver launch check. `msedgedriver` started the installed application but could not attach to its WebView2 (`DevToolsActivePort file doesn't exist`). The cause is not known. It may be the test harness, or the application may not be starting correctly on Windows.
- **Not yet run on Windows:** the plain launch check, the screenshots and the portable-mode checks. They were added after that run, and the following run was waiting for workflow approval.
- **Passed on Linux only:** the same WebDriver checks against a Linux build, in normal and portable mode.

Until a Windows run is green, do not assume the application starts on Windows. The release workflow will not publish while the smoke test fails. When a run fails, the `smoke-diagnostics` artifact holds screenshots and process lists from the runner.

## What is built

`.github/workflows/windows-build.yml` runs on a GitHub Windows runner and produces:

| File | What it is |
| --- | --- |
| `KnotCanvas-Setup-x64.exe` | NSIS installer. Installs for the current user without administrator rights, creates a Start menu shortcut and an uninstaller, and runs the embedded WebView2 bootstrapper when the runtime is missing (needs internet in that case). |
| `KnotCanvas-Portable-x64.zip` | A `KnotCanvas` folder with `KnotCanvas.exe`, the `KnotCanvas.portable` marker, a README and the licence. |
| `SHA256SUMS.txt` | SHA-256 checksums of both files. |

MSI is deferred past 1.0.

## How to get a build

- **Every push:** the CI workflow runs the Windows build and smoke test. The files are attached to the workflow run as an artifact named `KnotCanvas-<version>-windows-x64` (Actions tab → the run → Artifacts). Artifacts expire and need a GitHub login.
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
2. Launch through WebDriver (`tauri-driver` with a matching `msedgedriver`): the canvas renders, the desktop platform layer is active, adding a colour updates the UI, the native save command is reachable and rejects invalid input, recovery is written.
3. Silent uninstall; the executable is gone.
4. Portable ZIP: same WebDriver checks; data appears in `KnotCanvasData` and nothing appears in the user profile.

What it does not cover: native Save and Open dialogs, the unsaved-changes prompt on close, printing, the WebView2 bootstrapper (runners already have WebView2), Windows 10, SmartScreen, and the two start-up error messages.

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
- The project format is still version-1 JSON.
- Recovery is the webview's local storage, not a crash-safe journal.
- Confirmation prompts use the webview's built-in dialogs.
- No file association for `.knotcanvas`.
