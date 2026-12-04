# Product specification: current implementation

## Scope

KnotCanvas is a client-side web application for designing a rectangular grid of visible alpha-pattern colors. It runs in a browser, not as an implemented Windows installer or native desktop app. The repository has no desktop wrapper, Windows packaging, signing, installer, or update mechanism.

## Implemented

- A new white grid defaults to 24 × 32; dimensions can be set for a new pattern or image conversion. New, open and conversion operations ask for confirmation before replacing the current pattern and can be undone in the current session.
- A canvas shows the pattern, optional grid lines, zoom from 25% to 400%, dimensions, knot count, palette size and pointer coordinates. Grid lines are only drawn when the internal canvas cell size is at least four pixels.
- Brush connects sampled pointer positions with a line of painted cells, Fill replaces a four-connected region, and Pick selects a cell's color. Palette colors can be added, selected, renamed and edited; new colors use the first available short sequential `color-N` ID, avoiding existing IDs. There is no palette deletion control. Undo/redo is in-memory, with up to 50 prior snapshots normally retained for new edits.
- Image import uses the browser's image decoder. Conversion creates an editable grid using dimensions, a 2–256 color maximum, median cut or k-means, and optional dithering. See [image conversion](IMAGE_CONVERSION.md).
- Construction view shows alternating row directions and color runs. The UI shows base-string count and within-row color changes; the engine also computes counts per color. These are counts, not thread-length estimates or complete working-thread/physical instructions.
- Save downloads version 1 JSON with a `.knotcanvas` extension; Open validates and loads it. Export offers SVG, CSV, canvas PNG and browser Print / PDF. Print uses browser printing, including a print-to-PDF destination if available, not a professional PDF generator.
- Keyboard shortcuts outside editable inputs: Ctrl/Cmd+S save, Ctrl/Cmd+O open, Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z redo, B brush, G fill, I pick, and +/− zoom.

## Persistence and limits

The app attempts to write recovery to localStorage 500 ms after a pattern change and attempts to restore it on startup. Recovery depends on the same browser profile and available storage; clearing site data, private browsing, quota or browser policies can remove or block it. If reading recovery fails, the app leaves that recovery data untouched until the user explicitly chooses to replace it. A warning is shown when a recovery write fails. A downloaded project is the portable backup; local recovery is not cloud sync.

The editor accepts positive integer dimensions of up to **4,096 cells per axis** and **250,000 cells total** for new patterns, conversion, open and recovery. The project layer separately enforces the total-cell limit but not the editor's per-axis limit. The palette Add button is disabled at 4,096 entries, matching project validation. Project validation also limits text fields to 256 UTF-16 code units and the serialized JSON string to 8,388,608 UTF-16 code units. The project-name and color-name inputs have a 256-code-unit maximum; conversion truncates the image-derived name to that length. Open checks a separate 24 MiB (25,165,824-byte) file limit before parsing; the parser retains the 8 Mi UTF-16 code-unit limit.

This is a compatibility limitation: an existing version-1 file can pass project validation but be rejected by the editor when either axis exceeds 4,096 cells. Recovery exceeding the editor's axis limit is treated as unreadable: its stored data is retained and automatic recovery writes remain blocked unless the user explicitly chooses **Replace unreadable recovery**. Future support for wider or taller patterns would need a tiled canvas and associated limit changes; it is not implemented.

The editor serializes candidate pattern changes before applying them and rejects changes that fail project validation or serialization, reporting an error. This prevents edits that violate project serialization limits; it does not guarantee browser downloads or recovery storage will succeed. Validation and serialization run on the main thread for each change and can slow editing, especially for large patterns. Save reports caught errors in the status message; recovery also reports write failures. SVG/CSV use project validation but their button handlers do not catch export errors. Browser storage limits can also prevent recovery. PNG uses the rendered canvas instead. Large inputs can still be slow or exhaust browser memory.

PNG captures the current canvas, including grid lines when drawn; SVG is a cell-only vector grid, and CSV includes the spatial grid, palette and directional runs. The instruction print view contains row runs rather than a professionally paginated chart.

## Security and privacy

Application code reads selected files and processes images, projects and recovery locally in the browser; no application server, account, telemetry or network upload is implemented. This is not a guarantee about the hosting environment, browser, extensions or the user's handling of downloaded files. Project input is schema- and size-validated; SVG text is escaped and CSV fields are quoted with formula-like values prefixed to reduce spreadsheet formula injection. Treat files from untrusted sources with care.

## Not implemented / next steps

There is no Windows packaging, native file integration, professional PDF layout, cloud sync, working-thread tracking, physical knot planning, or material-length calculation. Useful next steps include handling export errors consistently, exercising browser workflows in automated tests, and designing real thread-aware instructions before presenting them as fabrication guidance.
