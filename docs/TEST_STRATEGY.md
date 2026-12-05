# Test strategy

## Existing automated coverage

`npm test` invokes Node's built-in test runner with `--experimental-strip-types` over `src/**/*.test.ts`:

- `engine/pattern.test.ts`: creation, validation, alternating traversal, runs, reconstruction, counts and malformed input.
- `engine/conversion.test.ts`: transparency, nearest and area-averaged resizing, palette bounds/determinism, quantizers, dithering, agreement of the indexed and ID results, and invalid input.
- `engine/project.test.ts`: JSON round trips and validation/bounds, SVG escaping, CSV content and spreadsheet-formula protection.
- `engine/zip.test.ts`: round trips, determinism, interoperability with Python's `zipfile` in both directions, and rejection of path traversal, duplicates, encryption, unknown compression, oversize entries, decompression bombs, wrong sizes, bad checksums and truncation.
- `engine/projectFile.test.ts`: version 2 layout and round trip, migration of a saved version 1 fixture without loss, detection by content, limits, newer-version and unknown-feature refusal, and twenty kinds of malformed file.
- `engine/construction.test.ts`: all eight orientation combinations with hand-written expectations, that each is a rotation and not a mirror, and settings validation.
- `engine/chart.test.ts`: colour codes, the working chart of a hand-labelled asymmetric design in all four orientations, the first knots and row directions in all eight combinations, the mapping between design and maker coordinates, runs in working order, single-row and single-column patterns, and the progress signature.
- `engine/chartPdf.test.ts`, `engine/chartImage.test.ts`, `editor/viewPrefs.test.ts`: the one-page chart PDF (one page for every shape, page limit, corner knots in all orientations, numbers, arrows, line layers), the size and limits of the chart PNG, and the stored view choices.
- `engine/printLayout.test.ts`: page and chart areas for A4 and Letter, division into sheets with overlap so that every position is new work on exactly one sheet, the sheet limit, and pagination.
- `editor/rulers.test.ts`: label intervals and labels that always include the first and last position without crowding.
- `editor/imageFit.test.ts`: knot resolution from either side within the limits, pixels sampled per knot, and crop/margin/stretch placement.
- `editor/tools.test.ts`: dimension limits, flood fill, line drawing, palette IDs, file-name cleaning, aspect matching for imported images and extension removal.
- `logging/logger.test.ts`: entry formatting and length cap, the ring buffer, sink batching and immediate error flush, tolerance of a failing sink, and capture of uncaught errors.
- `editor/history.test.ts`: cell differences, choice of entry kind, undo and redo across cell, settings and document steps, one step per brush stroke, refusal to apply a step to the wrong pattern, and the step-count and memory bounds.
- `i18n/i18n.test.ts`: lookup, placeholders, locale fallback and well-formed strings.

`cargo test` in `src-tauri` covers the desktop shell: file-name and extension validation, atomic writes, portable-mode folder resolution including the unwritable case, and the log file (UTC timestamps, line cleaning and limits, rotation).

`scripts/smoke-test.mjs` starts a built desktop executable and checks that the editor renders, the desktop platform layer is active, an edit updates the UI, the native save command is reachable and rejects invalid input, and recovery is written. It drives the app through WebDriver (`tauri-driver`) on Linux. On Windows, `scripts/smoke-test-windows.ps1` does a silent install, a plain launch check, an editor check, uninstall and a portable-mode run; its editor check is `scripts/ui-check-windows.ps1`, which uses Windows UI Automation to press buttons and read the window, including opening and cancelling the native save dialog, restarting to see recovery, answering the native confirmation for *New blank pattern* with Cancel and OK, choosing an image through the native Open dialog and converting it, and checking the log file. Whether it passes on the runner is recorded in [Windows release](WINDOWS_RELEASE.md#current-status).

CI (`.github/workflows/ci.yml`) runs the unit tests, lint and web build on Linux, and the Rust checks, Windows build and smoke test on a Windows runner, for every pull-request commit and every push to `main`.

There are no React component tests, so the image adjustment (automatic conversion, one undo step, cancel, waiting before a save), the canvas overlay and the print preview are covered only by the Windows UI check and by manual browser checks. Those checks, and the PDF check of the print preview, are described in [IMAGE_CONVERSION.md](IMAGE_CONVERSION.md) and [CHART_AND_PRINT.md](CHART_AND_PRINT.md#how-it-was-checked). The close prompt, writing through the Save dialog, and printing are not automated. The presence of tests does not by itself establish that they pass in a particular environment.

## Commands

From the repository root, with recent Node and npm installed:

```sh
npm ci
npm test
npm run lint
npm run build
npm run preview
cargo test --manifest-path src-tauri/Cargo.toml
```

`npm run build` runs `tsc -b` and `vite build`; `preview` serves an already-built bundle. `npm run dev` starts the development server. Run the relevant commands after changes and report actual results, including failures; do not infer passing status from the existence of tests or `dist`.

## Manual browser checks

1. Create a small grid, paint a fast multi-cell stroke and check that sampled points are connected; fill a region, pick a color and check undo/redo and keyboard shortcuts.
2. Add and edit colors, including in a project with existing `color-N` IDs, and check new IDs are unique. Switch first-row direction and compare displayed runs to both spatial rows and alternating traversal.
3. Import a transparent, non-square image; drag the knot resolution and watch the pattern, palette and counts follow; save without pressing anything else and reopen the file: it matches the canvas. Enter an invalid size and save: it asks before using the last valid pattern. Switch off **Keep image proportions** and try the three fit choices. Draw on the pattern: the adjustment ends. **Adjust image again** asks first. **Cancel adjustment** restores the earlier pattern. Undo goes back one adjustment at a time.
4. Switch **How knots are shown** through its three settings; zoom and scroll: the rulers stay in place and the brush paints the knot under the pointer. Follow a knot row, tick rows, change the base-string direction: the ticks are set aside with a message, and return when the change is undone.
5. Open **Chart, print and PDF** for a pattern larger than one sheet: zoom and move the connected chart, save the one-page PDF and open it; then choose **Print tiled sheets** and check sheet numbers, repeated strings, arrows and the colour key; print to PDF on A4 and Letter.
4. Download and reopen a project, then reload to check localStorage recovery in the same profile. Test unavailable storage or unreadable recovery and verify the warning/opt-in replacement behavior. Recovery is profile-dependent, not a backup.
5. Inspect SVG, CSV, PNG as artwork and as numbered chart in design and maker view, and the browser print view/print-to-PDF. Browser PDF is not a professional export. Check untrusted project rejection and CSV formula-like color names.
6. Exercise boundaries carefully: check creation, conversion, open and recovery at and above 4,096 cells per axis and 250,000 total. Verify project validation separately enforces the total, but not the per-axis limit. Check the 4,096-color palette limit, 24 MiB file-input and 8 Mi code-unit parser limits, and 256-code-unit name inputs. Check that a name or palette change beyond a limit is rejected without changing the pattern, and that save failures are reported. A project whose version 1 JSON form would exceed 8 Mi code units can be edited and saved, but recovery reports that it could not be written.
7. With disposable data, confirm a valid version-1 project above the per-axis limit is rejected by the editor. Put the same project in recovery and verify it remains untouched and automatic recovery writes are blocked until explicit replacement.

## Manual Windows checks

The per-release-candidate checklist for a real Windows 11 PC, and the clean-VM checks for a missing WebView2 runtime, are in [Windows release](WINDOWS_RELEASE.md).

## Gaps and next steps

There are no component-level UI, accessibility, browser compatibility or performance tests. GitHub runners already have WebView2 and run Windows Server, so they cannot show behaviour on a clean Windows 10 or 11 PC. Measure paint latency and memory use on representative large inputs. The construction engine does not exist yet; its validation rules and fixture requirements are in [CONSTRUCTION_MODEL.md](CONSTRUCTION_MODEL.md), and no physical validation has been done.
