# Project file format

A `.knotcanvas` file is one project. There are two versions. KnotCanvas tells them apart by content, never by file name.

| Version | Container | Written by | Read by |
| --- | --- | --- | --- |
| 1 | One JSON document | KnotCanvas before format version 2 | All versions |
| 2 | ZIP archive | Current KnotCanvas | Current KnotCanvas |

**Status of version 2:** implemented for the parts listed under [Entries](#entries). The parts under [Reserved](#reserved) are designed but not written or read yet. The plan requires the data model to be frozen before the construction engine is built (M2 before M3); until M2 is declared complete, the reserved parts may still change. The implemented parts will stay readable.

## Principles

- **Only source data is stored.** Flattened grids, colour runs, instructions and material estimates are derived when needed and never saved.
- **Old files are never silently dropped.** Version 1 opens in every version and is migrated in memory. The original file is not modified; saving writes version 2.
- **Newer files fail clearly.** A file with a higher `formatVersion`, or one that requires a feature this build does not know, is refused with a message asking the user to update. It is never opened partially.
- **Files are untrusted input.** Every limit below is enforced before or during reading.

## Version 2

### Detection

A file is treated as version 2 when it starts with the ZIP local-file signature `50 4B 03 04`. Otherwise it must be UTF-8 text whose first non-space character is `{`, and is parsed as version 1.

### Container rules

Standard ZIP with these restrictions. The reader rejects anything else.

- Compression method 0 (stored) or 8 (deflate) only.
- No encryption, no ZIP64, no multi-disk archives.
- At most 64 entries; each at most 32 MiB uncompressed; at most 64 MiB uncompressed in total.
- Entry names are relative paths of at most 128 characters, using only `A–Z a–z 0–9 . _ -` and `/` as separator. No leading `/`, no empty, `.` or `..` segments, no backslashes, no duplicates.
- Sizes and CRC-32 in the central directory must match the data. Inflation stops as soon as an entry exceeds its declared size.
- Entries are only ever read into memory. Nothing is extracted to disk.

KnotCanvas additionally refuses to open any project file larger than 24 MiB.

The writer uses a fixed timestamp, so the same project always produces the same bytes.

### Entries

| Entry | Required | Content |
| --- | --- | --- |
| `mimetype` | yes | The ASCII text `application/vnd.knotcanvas.project+zip`. First entry, stored uncompressed, so the type is readable at byte offset 38. |
| `manifest.json` | yes | Identity and compatibility. |
| `design.json` | yes | Dimensions, palette and the layer list. |
| `construction.json` | yes | How the design is knotted. |
| `cells/<layer-id>.bin` | one per layer | Cell data. |

Unknown entries are ignored when reading and are **not preserved** when the project is saved again.

All JSON is UTF-8, at most 2 MiB per document, with exactly the fields listed. Text fields are at most 256 UTF-16 code units.

#### `manifest.json`

```json
{
  "format": "knotcanvas",
  "formatVersion": 2,
  "requires": [],
  "app": { "name": "KnotCanvas", "version": "0.1.0" },
  "id": "0c0e…",
  "name": "My bracelet"
}
```

- `requires` lists optional features a reader must understand to open the file correctly, for example `"layers"` once multiple layers exist. A reader refuses the file if it does not know every listed feature. The current build knows none, and writes an empty list.
- `app` records what wrote the file. It is informational.
- `id` and `name` are the project's identifier and display name; both are non-empty.

#### `design.json`

```json
{
  "width": 40,
  "height": 9,
  "palette": [ { "id": "color-1", "name": "White", "hex": "#FFFFFF" } ],
  "layers": [ { "id": "layer-1", "name": "Layer 1", "visible": true, "locked": false, "cells": "cells/layer-1.bin" } ]
}
```

- `width` and `height` are positive integers with `width × height ≤ 250,000`. The editor additionally limits each axis to 4,096.
- `palette` has 1 to 4,096 entries with unique non-empty `id`s, non-empty names and `#RGB` or `#RRGGBB` colours.
- `layers` is ordered bottom to top. The current build reads and writes exactly one layer. More than one layer will come with the `layers` feature.

#### `cells/<layer-id>.bin`

`width × height` unsigned 16-bit little-endian integers in row-major order (left to right, then top to bottom). Each value is an index into `palette`. `0xFFFF` means "no colour" and is reserved for layers above the bottom one; in the bottom layer every value must be a valid palette index.

#### `construction.json`

```json
{
  "baseStringAxis": "rows",
  "buildFrom": "start",
  "firstRowDirection": "right",
  "knotAspectRatio": null,
  "technique": null
}
```

| Field | Values | Meaning |
| --- | --- | --- |
| `baseStringAxis` | `columns`, `rows` | Whether base strings run along the design's columns (top to bottom) or rows (left to right). The number of base strings is `width` or `height` accordingly; it is derived, not stored. |
| `buildFrom` | `start`, `end` | Which edge is knotted first: top or bottom for `columns`, left or right for `rows`. |
| `firstRowDirection` | `right`, `left` | Direction of travel of the first knot row as the maker sees the work. Later rows alternate. |
| `knotAspectRatio` | number from 0.1 to 10, or `null` | Width ÷ height of one knot, measured from a swatch. `null` means not calibrated. No default is claimed to be physically correct. |
| `technique` | `null`, or `{ "id": "...", "settings": { ... } }` | Construction technique and its options. `id` is lowercase letters, digits and hyphens. `settings` holds up to 32 string, number or boolean values. `null` until a validated technique exists. |

The exact mapping from these settings to "which design cell is knot `r` on base string `s`" is defined in [CONSTRUCTION_MODEL.md](CONSTRUCTION_MODEL.md) and implemented in `src/engine/construction.ts`.

### Reserved

Designed so the format does not need a second redesign, but **not implemented**. Their final shape is fixed when the milestone that needs them lands.

| Entry | Feature name | Milestone | Purpose |
| --- | --- | --- | --- |
| more than one layer in `design.json` | `layers` | M4 | Layer visibility, lock and order. |
| `calibration.json` | none (optional data) | M6 | Swatch measurements: knots, rows, measured size and thread used. |
| `threads.json` | none (optional data) | M6 | Per-colour thread records entered by the user. |
| `progress.json` | none (optional data) | M7 | Knotting-mode progress, such as completed knot rows. |
| `assets/…` | none (optional data) | M5 | The imported source image and its crop. |
| `preview.png` | none (optional data) | M2 | Thumbnail for a recent-files list. |

Optional data can be ignored by an older reader without showing a wrong design, so it does not need a `requires` entry. It is, however, lost if an older build saves the project again.

## Version 1

A single JSON object, at most 8 Mi UTF-16 code units:

```json
{ "version": 1, "pattern": { "id": "…", "name": "…", "width": 3, "height": 2,
  "cells": ["a", "a", "b", "b", "a", "a"],
  "palette": [ { "id": "a", "name": "Red", "hex": "#f00" } ],
  "startingDirection": "forward" } }
```

`cells` are palette IDs in row-major order. Unknown fields and other versions are rejected.

### Migration to version 2

| Version 1 | Version 2 |
| --- | --- |
| `pattern.id`, `pattern.name` | `manifest.id`, `manifest.name` |
| `width`, `height`, `palette` | `design.json`, unchanged, including unused colours and their order |
| `cells` (IDs) | `cells/layer-1.bin` (palette indices) |
| `startingDirection` `forward` / `backward` | `firstRowDirection` `right` / `left` |
| (implicit) | `baseStringAxis: "columns"`, `buildFrom: "start"`, `knotAspectRatio: null`, `technique: null` |

The defaults reproduce version 1 behaviour exactly. Migration loses nothing: the original version 1 text can be regenerated from the migrated project, and a test does this with a saved fixture (`src/engine/fixtures/v1-heart.knotcanvas`).

## Not covered yet

- The editor still holds cells as an array of palette IDs in memory and converts when saving. Typed arrays in memory are a later M2 step.
- Crash recovery is not a project file. It is version 1 JSON plus the construction settings in the webview's local storage.
- CSV export lists colour runs along the design's rows and does not follow `baseStringAxis`.
