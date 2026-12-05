# Product specification: current implementation

## Scope

KnotCanvas is an application for designing a rectangular grid of visible alpha-pattern colors. It runs in a browser and, wrapped with Tauri 2, as a Windows desktop application with an installer and a portable ZIP built by GitHub Actions ([Windows release](WINDOWS_RELEASE.md)). Builds are unsigned and there is no update mechanism. The desktop build has automated smoke tests; it has not been through the manual checklist on a real Windows PC.

## Implemented

- A new white grid defaults to 24 × 32; dimensions can be set for a new pattern, and separately as the knot resolution of an image conversion. New and open ask for confirmation before replacing the current pattern; choosing an image asks once unless the project is an untouched new pattern. All three can be undone in the current session.
- A canvas shows the pattern, optional knot lines, counting lines after every fifth and tenth knot and numbered rulers (three separate switches, remembered locally), zoom from 25% to 400%, dimensions, knot count, palette size and pointer coordinates. Knot lines are only drawn when the internal canvas cell size is at least four pixels.
- Brush connects sampled pointer positions with a line of painted cells, Fill replaces a four-connected region, and Pick selects a cell's color. Palette colors can be added, selected, renamed and edited; new colors use the first available short sequential `color-N` ID, avoiding existing IDs. There is no palette deletion control. Undo/redo is in-memory and is lost when the application closes. It keeps up to 200 steps, fewer when the steps are very large; one brush stroke is one step.
- Image import uses the browser's image decoder. While an image is adjusted the pattern follows the knot resolution, a 2–256 color maximum, median cut or k-means, and optional dithering as they change; finishing the adjustment leaves an ordinary editable grid. See [image conversion](IMAGE_CONVERSION.md).
- Construction settings per project: whether base strings run along the design's columns or rows, which edge is knotted first, and the first knot row's direction. Base-string and knot-row counts follow these settings, and they are saved, recovered and undoable.
- A counted chart is shared by the canvas, the working guide and the print preview: numbered rulers, colour codes, a row-following guide with ticked rows, one connected chart to zoom and pan with a one-page vector PDF, and printed pages (the whole chart on one sheet, or overview, working chart over numbered sheets, colour key, row checklist, masks). It lists knot rows in working order for the chosen orientation, with alternating directions, and shows base-string count, knot rows, knots per colour and within-row color changes. It is not a knotting instruction. See [chart and print](CHART_AND_PRINT.md).
- Save writes a version 2 project file (a ZIP archive, see [PROJECT_FORMAT.md](PROJECT_FORMAT.md)) with a `.knotcanvas` extension, as a browser download or through the Windows save dialog on the desktop. Open validates and loads version 2 files and older version 1 JSON files; the older file is not modified. The desktop application always asks where to save. Export offers SVG and CSV of the plain design, PNG as plain artwork or as a numbered chart, a one-page PDF of the whole working chart that the application writes itself, and sheets printed through the system print dialog, including its print-to-PDF destination if available.
- Keyboard shortcuts outside editable inputs: Ctrl/Cmd+S save, Ctrl/Cmd+O open, Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z redo, B brush, G fill, I pick, and +/− zoom.

## Persistence and limits

The app attempts to write recovery to localStorage 500 ms after a pattern change and attempts to restore it on startup. Recovery depends on the same browser profile and available storage; clearing site data, private browsing, quota or browser policies can remove or block it. If reading recovery fails, the app leaves that recovery data untouched until the user explicitly chooses to replace it. A warning is shown when a recovery write fails. A downloaded project is the portable backup; local recovery is not cloud sync.

The editor accepts positive integer dimensions of up to **4,096 cells per axis** and **250,000 cells total** for new patterns, conversion, open and recovery. The project layer separately enforces the total-cell limit but not the editor's per-axis limit. The palette Add button is disabled at 4,096 entries, matching project validation. Project validation also limits text fields to 256 UTF-16 code units and the serialized JSON string to 8,388,608 UTF-16 code units. The project-name and color-name inputs have a 256-code-unit maximum; conversion truncates the image-derived name to that length. Open checks a separate 24 MiB (25,165,824-byte) file limit before parsing; the parser retains the 8 Mi UTF-16 code-unit limit.

This is a compatibility limitation: an existing version-1 file can pass project validation but be rejected by the editor when either axis exceeds 4,096 cells. Recovery exceeding the editor's axis limit is treated as unreadable: its stored data is retained and automatic recovery writes remain blocked unless the user explicitly chooses **Replace unreadable recovery**. Future support for wider or taller patterns would need a tiled canvas and associated limit changes; it is not implemented.

Renaming, palette edits and whole-pattern replacements are checked against the project limits before they are applied, and rejected with an error if they fail. Brush and fill edits are not re-checked, because they cannot break a limit. None of this guarantees that a browser download or recovery write will succeed. Save and the SVG, CSV and PNG exports report caught errors in the status message; recovery also reports write failures. Browser storage limits can also prevent recovery. PNG is painted from the pattern on a separate canvas. Large inputs can still be slow or exhaust browser memory.

PNG is the whole pattern, as artwork or as a numbered chart with the chosen lines and codes; SVG is a cell-only vector grid, and CSV includes the spatial grid, palette and directional runs. The instruction print view contains row runs rather than a professionally paginated chart.

## Security and privacy

Application code reads selected files and processes images, projects and recovery locally; no application server, account, telemetry or network upload is implemented. This is not a guarantee about the hosting environment, browser, extensions or the user's handling of downloaded files. Project input is schema- and size-validated; SVG text is escaped and CSV fields are quoted with formula-like values prefixed to reduce spreadsheet formula injection. Treat files from untrusted sources with care.

## Desktop application

- One window; starting KnotCanvas again focuses the running one.
- Closing with unsaved changes asks for confirmation.
- Installed: per-user installation, recovery in the user's local application data.
- Portable: recovery and settings in `KnotCanvasData` beside the executable; refuses to start, with an explanation, when that folder is not writable or WebView2 is missing.
- All UI text comes from a translation table. English is the only language.

## Not implemented / next steps

There is no save-in-place or autosave to file, native recent-files list, file association, code signing, cloud sync, working-thread tracking, physical knot planning, or material-length calculation. The instructions view shows visible color runs and says so; it is not a knotting guide. The planned construction model is specified in draft in [CONSTRUCTION_MODEL.md](CONSTRUCTION_MODEL.md) and is not implemented. The order of further work is in [Plan.md](../Plan.md).
