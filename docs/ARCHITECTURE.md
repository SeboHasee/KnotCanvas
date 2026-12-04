# Architecture

## Runtime and modules

`src/main.tsx` mounts the React application; `src/App.tsx` owns editor state, the canvas, browser file APIs, local recovery and UI actions. `src/style.css` defines the workspace and print layout. Vite builds the client bundle. There is no application backend or Windows desktop packaging in this repository.

The mostly browser-independent TypeScript engine is split into:

| Module | Responsibility |
| --- | --- |
| `src/engine/pattern.ts` | Pattern validation, row traversal, run generation, reconstruction and material counts. |
| `src/engine/conversion.ts` | RGBA sampling, alpha compositing, quantization and dithering to palette IDs. |
| `src/engine/project.ts` | Versioned JSON parsing/serialization and SVG/CSV export. |

The UI draws the grid onto a canvas and uses pointer coordinates to paint, flood-fill or sample cells. The brush rasterizes a line between sampled pointer cells; painting a continuous stroke normally creates one undo history entry. Before applying a candidate pattern update, the UI calls `serializeProject` and rejects failures, preventing edits that violate project serialization constraints. This per-change validation and serialization runs on the main thread and may slow editing large patterns; drawing and cell-array work also run there. Undo/redo uses in-memory snapshots.

## Data flow and format

A pattern has an ID, name, positive integer width and height, a row-major `cells` array of palette IDs, palette entries (`id`, `name`, `hex`), and a `startingDirection` of `forward` or `backward`. The engine validates unique IDs, hex colors and references. When adding a palette color, the UI chooses the first unused short sequential ID of the form `color-N`. Coordinates inside the engine are zero-based; the UI and CSV display one-based positions.

Save serializes a strict object shaped as `{ "version": 1, "pattern": ... }` and downloads it with a `.knotcanvas` extension. **It is JSON, not ZIP**, and does not embed the original image, undo history or other assets. Open rejects unknown versions, extra object keys, malformed data and excessive sizes. There is no migration implementation.

The editor permits up to 4,096 cells per axis and 250,000 total when creating, converting, opening or recovering a pattern. The project layer enforces the total-cell limit but does not impose the editor's per-axis limit. The palette Add button is disabled at the project layer's 4,096-color limit. The project layer also limits text fields to 256 UTF-16 code units and the JSON string to 8 × 1024 × 1024 UTF-16 code units. The UI bounds project and color name inputs at 256 and truncates image-derived names. Open first checks a 24 MiB byte limit, then the parser applies the 8 Mi code-unit limit. Serialization, SVG and CSV share pattern validation. Save catches and reports errors, while the SVG/CSV button handlers do not catch them.

Consequently, a valid existing version-1 project with either axis above 4,096 is rejected by the editor even though the project parser accepts it. The same axis check on recovery blocks automatic writes and retains the stored recovery rather than overwriting it; the user can explicitly choose to replace it. Future support for such dimensions needs a tiled canvas and related limit changes.

## Storage, exports and trust boundaries

Recovery is serialized to the `knotcanvas-recovery-v1` localStorage key after a 500 ms debounce and read on startup. It is browser-profile and storage-policy dependent, not a durable backup. A failed read blocks automatic overwrite until the user explicitly opts to replace the unreadable recovery. Downloaded JSON files are the portable persistence mechanism.

SVG emits one rectangle per cell, escaping the title and validating colors. CSV contains grid, palette and directional run sections, quotes fields and prefixes formula-like text. PNG is exported from the canvas and may include the displayed grid. Print invokes `window.print()` after opening the instructions view; PDF output depends on the browser and is not a professional PDF export.

The app processes chosen files locally and contains no implemented network upload or backend. Browser storage, hosting, extensions and exported files remain outside that guarantee. File input and project schema limits are not a complete security boundary against all resource exhaustion.

## Next steps

Surface export failures consistently, add browser integration coverage, and investigate reducing main-thread serialization, conversion and rendering costs. A Windows wrapper/installer would be separate future work.
