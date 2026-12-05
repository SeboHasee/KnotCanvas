# KnotCanvas

KnotCanvas is an alpha-pattern grid editor built with React, TypeScript, Vite and Tauri 2. Create a blank grid or convert a local image, edit its colors, inspect alternating row color runs, and save the result. The same editor runs in a browser and as a Windows desktop application.

The Windows installer and portable ZIP are built by GitHub Actions; see [Windows release](docs/WINDOWS_RELEASE.md). Builds are not code-signed. Until a Windows build has passed the manual checklist in that document, treat the desktop application as untested on real hardware.

Development follows [Plan.md](Plan.md). Licensed under the [MIT License](LICENSE).

## Run locally

Use the Node.js version in `.nvmrc` (Node 24; 22.18 or later also works) and npm:

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. Other available commands:

```sh
npm test          # unit tests using node:test
npm run lint      # oxlint
npm run build     # TypeScript build check and Vite production build
npm run preview   # serve an existing production build locally
```

Desktop development additionally needs Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your system:

```sh
npm run tauri dev             # desktop window with hot reload
npm run tauri build           # installer for the current platform
cargo test --manifest-path src-tauri/Cargo.toml
```

You do not need any of this to use KnotCanvas on Windows; download a build instead.

## Current workflow

1. Set width and height and choose **New blank pattern**, or choose an image: the pattern then follows the knot resolution, colors and dithering you set, as you change them. Press **Finish adjusting** when it looks right ([image conversion](docs/IMAGE_CONVERSION.md)).
2. Select or add a palette color; use Brush, Fill or Pick on the canvas. Undo and redo are available during the session.
3. Use **Save project** to write a `.knotcanvas` file: a download in the browser, a Windows save dialog in the desktop application. The file is a small ZIP archive ([format](docs/PROJECT_FORMAT.md)). Open it later using **Open project**; older JSON project files still open and are converted when you save.
4. In **Construction**, choose whether the base strings run top-to-bottom or left-to-right of the design and which edge you start knotting from. A bracelet drawn 40 cells long and 9 cells high is then 9 base strings and 40 knot rows.
5. Use **Chart, print and PDF** for the whole numbered working chart as one connected page to zoom into and save as a one-page PDF, or to print it on one sheet or on tiled A4 or US Letter sheets with a color key, row checklist and masks ([chart and print](docs/CHART_AND_PRINT.md)). SVG and CSV export the plain design; PNG exports the artwork or a numbered chart. The chart shows visible colors in working order; it is not a verified knotting instruction.
6. If something does not work, use **Save debug log** or **Open log folder** in the sidebar and attach the log to a bug report ([debugging](docs/DEBUGGING.md)).

The app attempts local-storage recovery, but it depends on the browser profile (or, on the desktop, the application's webview data folder) and its storage policy; it is not a backup. Keep saved project files. Image and project processing occurs locally; there is no application backend or upload implementation in this repository. In a browser, browser behavior, extensions and hosting still affect privacy.

The editor limits new patterns, image conversions, opened projects and recovery to 4,096 cells per axis and 250,000 cells total. Project serialization, SVG and CSV also limit total cells, but do not impose the editor's per-axis limit. Renames, palette edits and whole-pattern replacements are checked against these limits before they are applied. Other project and browser storage limits still apply; see the [product specification](docs/PRODUCT_SPECIFICATION.md). Color runs describe visible grid colors, not complete working-thread or physical knotting instructions.

Existing project files can be valid project data yet be rejected by the editor if either axis exceeds 4,096 cells. Oversized recovery is retained and automatic recovery writes are blocked until the user explicitly chooses to replace it. Supporting wider or taller patterns in the editor would require future work such as a tiled canvas.

## Documentation

- [Development and release plan](Plan.md)
- [Product specification](docs/PRODUCT_SPECIFICATION.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Project file format](docs/PROJECT_FORMAT.md)
- [Alpha pattern engine](docs/ALPHA_PATTERN_ENGINE.md)
- [Construction model (draft specification)](docs/CONSTRUCTION_MODEL.md)
- [Windows release](docs/WINDOWS_RELEASE.md)
- [Image conversion](docs/IMAGE_CONVERSION.md)
- [Numbered chart, working guide and print](docs/CHART_AND_PRINT.md)
- [Test strategy](docs/TEST_STRATEGY.md)
- [Debugging and logs](docs/DEBUGGING.md)
