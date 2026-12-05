# Architecture

## Runtime and modules

`src/main.tsx` mounts the React application. Vite builds the client bundle; Tauri 2 wraps the same bundle as a desktop application. There is no application backend.

| Module | Responsibility |
| --- | --- |
| `src/App.tsx` | Composes the layout and owns keyboard shortcuts. |
| `src/state/useEditor.ts` | The editor store: pattern, undo/redo, selection, tool, conversion options, messages, and every action the UI can perform. |
| `src/components/` | `PatternCanvas` (drawing and pointer input) and the top bar, sidebar, toolbar, status bar, inspector panels and the print preview. `chartOverlay.ts` draws the numbers, codes and guide marks above the pattern. Components hold no pattern state of their own. |
| `src/editor/tools.ts` | Pure helpers: flood fill, line drawing, limits, palette IDs, file-name cleaning. |
| `src/editor/history.ts` | Undo history as changes: changed cells, changed settings, or a replaced document. |
| `src/platform/` | The host interface. See below. |
| `src/logging/` | The session log: levels, a 500-entry ring buffer, a console mirror, capture of uncaught errors, and an optional sink that the desktop uses to write the log file. See [DEBUGGING.md](DEBUGGING.md). |
| `src/i18n/` | Translation layer. `en.ts` holds every UI string; `t(key, params)` looks them up. English is the only language so far. |
| `src-tauri/` | The desktop shell (Rust). See below. |

### Platform interface

UI code does not touch file inputs, downloads, `localStorage`, dialogs or window lifecycle directly. It uses the `Platform` interface in `src/platform/types.ts`, chosen once at start-up:

- `browser.ts`: file input, download link, `localStorage`, `window.confirm`, `window.print`, `beforeunload`.
- `desktop.ts`: inherits the browser behaviour, which the Windows webview implements natively, and replaces the rest. Saving calls the native `save_file` command. Confirmations call the dialog plugin's `message` command and await the answer: the plugin replaces `window.confirm` with an asynchronous function, so the browser call cannot be used synchronously on the desktop. The unsaved-changes guard listens for the window's close request and awaits the same dialog. Log entries go to the native `append_log` command; `open_log_folder` shows the log folder.

### Desktop shell

`src-tauri/src/main.rs` creates one window, registers the single-instance and dialog plugins, chooses the log folder, logs start-up and panics, and exposes three commands.

- `save.rs`: `save_file` receives bytes and a suggested name, shows the native save dialog and writes through a temporary file that is renamed over the target. The webview never supplies or receives a path.
- `log.rs`: `append_log` appends editor log lines to `knotcanvas.log` (line and length limits, control characters removed, rotation at 1 MiB); `open_log_folder` opens the folder in the system file manager. The webview never learns the folder's path.
- `startup.rs`: checks for WebView2 on Windows and resolves portable mode before any window exists. See [Windows release](WINDOWS_RELEASE.md).
- `capabilities/main.json`: the window may listen for events, destroy itself after a confirmed close, show a message/confirmation dialog, and call `save_file`, `append_log` and `open_log_folder`. Nothing else is granted; the file-system, shell and HTTP plugins are not included.
- `tauri.conf.json`: a content-security policy that allows only the app's own scripts and styles, `blob:`/`data:` images and the IPC endpoint.

The mostly browser-independent TypeScript engine is split into:

| Module | Responsibility |
| --- | --- |
| `src/engine/pattern.ts` | Pattern validation, row traversal, run generation, reconstruction and material counts. |
| `src/engine/conversion.ts` | RGBA sampling, alpha compositing, quantization and dithering to palette indexes or IDs. |
| `src/engine/conversion.worker.ts` | Runs the conversion in a background worker while an image is adjusted. |
| `src/engine/chart.ts` | The counted chart: colour, code and position of every knot in design and maker coordinates, runs per knot row, counts. |
| `src/engine/printLayout.ts` | Paper sizes and the division of a chart over sheets. |
| `src/engine/pdf.ts`, `src/engine/chartPdf.ts` | Dependency-free writer for a one-page vector PDF, and the layout of the whole working chart on that page. |
| `src/engine/chartImage.ts` | Size, number bands and limits of a chart saved as a picture. |
| `src/engine/project.ts` | Project limit checks, version 1 JSON parsing/serialization (still used for recovery) and SVG/CSV export. |
| `src/engine/projectFile.ts` | Project files: writes version 2, reads version 1 or 2 by content. See [PROJECT_FORMAT.md](PROJECT_FORMAT.md). |
| `src/engine/zip.ts` | Dependency-free ZIP reader/writer with entry-count, size and path limits. |
| `src/engine/construction.ts` | Construction settings and the mapping between knot positions and design cells. |

`PatternCanvas` draws the grid onto a canvas and uses pointer coordinates to paint, flood-fill or sample cells. The brush rasterizes a line between sampled pointer cells; painting a continuous stroke normally creates one undo history entry. Edits are checked against the project limits before they are applied, and rejected if they break one. The check matches the edit: a whole-pattern replacement (new, open, convert) is validated completely, once; renaming and palette edits are validated without reading the cells; brush and fill edits need no check because they only rearrange palette IDs the pattern already uses. No edit serializes the project. Each paint sample still copies the cell array and compares it with the start of the stroke, and drawing runs on the main thread.

**Image adjustment.** While an image is being adjusted (`editor.adjusting`), `useEditor` takes every finished conversion from `src/state/useImagePreview.ts` into the document, so the canvas, palette, counts, guide, saves and exports always see one pattern. The whole adjustment is one undo step: its history entry is recomputed against the document from before the image and replaces itself. Any other edit ends the adjustment before it is applied. Saving, exporting and printing first wait for the conversion in progress (`ready`). `src/state/previewConverter.ts` owns the worker, cancelling a conversion when a newer one is requested and falling back to the main thread if the worker fails. `src/editor/imageFit.ts` holds the sizing rules. See [IMAGE_CONVERSION.md](IMAGE_CONVERSION.md).

**Chart.** `useEditor` builds one chart per pattern and construction settings (`buildChart`). `PatternCanvas` draws the pattern on one canvas and, through `chartOverlay.ts`, the rulers, codes, heavier lines and the followed row on a second, window-sized canvas above it; only visible knots are drawn there. `src/editor/chartCanvas.ts` draws a chart grid (`chartGrid`: design or maker view) with its layers and numbered bands on a canvas; the chart PNG (`PngExport`), the connected chart (`ChartViewer`) and the one-sheet print use it. `PrintPreview` offers the connected chart with its one-page PDF (`chartPdf.ts`, written directly), the one-sheet print, and the same chart on paper-sized sheets laid out with `printLayout.ts`, each sheet an SVG in millimetres. The two kinds of grid lines, the numbers and the chart mode are view preferences (`src/editor/viewPrefs.ts`) stored through the platform, outside the document and its history. Row progress lives beside the document, keyed by pattern and chart signature. See [CHART_AND_PRINT.md](CHART_AND_PRINT.md).

Undo/redo stores changes, not copies. A brush stroke or fill stores the changed cell positions with their old and new colours; a rename, palette or construction edit stores the settings without cells; only a replaced pattern stores both documents. History keeps up to 200 steps within a budget of about 64 MiB and drops the oldest steps first. A step is applied only if the cells it expects are there; otherwise the history is cleared and the pattern is left alone. History is not saved in project files or recovery.

## Data flow and format

A pattern has an ID, name, positive integer width and height, a row-major `cells` array of palette IDs, palette entries (`id`, `name`, `hex`), and a `startingDirection` of `forward` or `backward`. The engine validates unique IDs, hex colors and references. When adding a palette color, the UI chooses the first unused short sequential ID of the form `color-N`. Coordinates inside the engine are zero-based; the UI and CSV display one-based positions.

Save encodes the pattern and its construction settings as a version 2 project file, a ZIP archive described in [PROJECT_FORMAT.md](PROJECT_FORMAT.md), and hands it to the platform: a download in the browser, a native save dialog on the desktop. It does not embed the original image or undo history. Open accepts version 1 JSON or version 2 ZIP, detected by content, and rejects unknown versions, unknown required features, malformed data and excessive sizes. Version 1 is migrated in memory.

Construction settings (base-string axis, starting edge) are part of the undoable document together with the pattern. Counts and the colour-run view are computed on the pattern as knotted (`knottingView`), not as drawn.

The editor permits up to 4,096 cells per axis and 250,000 total when creating, converting, opening or recovering a pattern. The project layer enforces the total-cell limit but does not impose the editor's per-axis limit. The palette Add button is disabled at the project layer's 4,096-color limit. The project layer also limits text fields to 256 UTF-16 code units and the JSON string to 8 × 1024 × 1024 UTF-16 code units. The UI bounds project and color name inputs at 256 and truncates image-derived names. Open first checks a 24 MiB byte limit, then the parser applies the 8 Mi code-unit limit. Serialization, SVG and CSV share pattern validation. Save and all exports catch and report errors in the status bar.

Consequently, a valid existing version-1 project with either axis above 4,096 is rejected by the editor even though the project parser accepts it. The same axis check on recovery blocks automatic writes and retains the stored recovery rather than overwriting it; the user can explicitly choose to replace it. Future support for such dimensions needs a tiled canvas and related limit changes.

## Storage, exports and trust boundaries

Recovery is serialized to the `knotcanvas-recovery-v1` local-storage key after a 500 ms debounce and read on startup. In a browser it depends on the profile and storage policy. On the desktop it lives in the webview data folder: under the user's local application data when installed, in `KnotCanvasData` beside the executable in portable mode. In neither case is it a durable backup. A failed read blocks automatic overwrite until the user explicitly opts to replace the unreadable recovery. Saved project files are the durable persistence mechanism.

SVG emits one rectangle per cell, escaping the title and validating colors. CSV contains grid, palette and directional run sections, quotes fields and prefixes formula-like text. PNG is painted from the current pattern on a new canvas, never copied from the screen: the artwork alone, or a numbered chart with chosen layers. The one-page chart PDF is written by `chartPdf.ts`. Printing sheets invokes `window.print()` on the preview; that PDF output depends on the browser.

The app processes chosen files locally and contains no implemented network upload or backend. In a browser, storage, hosting, extensions and exported files remain outside that guarantee. On the desktop the webview is limited by the capability file and content-security policy described above. File input and project schema limits are not a complete security boundary against all resource exhaustion.

## Next steps

See [Plan.md](../Plan.md). The remaining M2 changes are typed cell arrays in memory, save in place, autosave, recent files and a crash-safe recovery journal.
