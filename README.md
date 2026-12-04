# KnotCanvas

KnotCanvas is a browser-based alpha-pattern grid editor built with React, TypeScript, and Vite. Create a blank grid or convert a local image, edit its colors, inspect alternating row color runs, and download the result. It is not currently a packaged Windows desktop application.

## Run locally

Use a recent Node.js release with TypeScript type-stripping support (for example Node 24) and npm:

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. Other available commands:

```sh
npm test          # engine tests using node:test
npm run lint      # oxlint
npm run build     # TypeScript build check and Vite production build
npm run preview   # serve an existing production build locally
```

## Current workflow

1. Set width and height and choose **New blank pattern**, or choose an image and convert it with the dimensions, palette and dithering options.
2. Select or add a palette color; use Brush, Fill or Pick on the canvas. Undo and redo are available during the session.
3. Use **Save project** to download a `.knotcanvas` file. This is versioned JSON, **not a ZIP archive**. Open it later using **Open project**.
4. Export SVG, CSV or PNG, or use **Print / PDF** for the browser's print dialog. PDF depends on the browser's print-to-PDF capability; it is not a professional PDF export.

The app attempts localStorage recovery, but it is dependent on the browser profile and its storage policy; it is not a backup. Keep downloaded project files. Image and project processing in the application occurs locally in the browser; there is no application backend or upload implementation in this repository. Browser behavior, extensions and hosting still affect privacy.

The editor limits new patterns, image conversions, opened projects and recovery to 4,096 cells per axis and 250,000 cells total. Project serialization, SVG and CSV also limit total cells, but do not impose the editor's per-axis limit. Changes are checked by serialization before application; this runs on the main thread and can slow large edits. Other project and browser storage limits still apply; see the [product specification](docs/PRODUCT_SPECIFICATION.md). Color runs describe visible grid colors, not complete working-thread or physical knotting instructions.

Existing version-1 files can be valid project data yet be rejected by the editor if either axis exceeds 4,096 cells. Oversized recovery is retained and automatic recovery writes are blocked until the user explicitly chooses to replace it. Supporting wider or taller patterns in the editor would require future work such as a tiled canvas.

## Documentation

- [Product specification](docs/PRODUCT_SPECIFICATION.md)
- [Architecture and project format](docs/ARCHITECTURE.md)
- [Alpha pattern engine](docs/ALPHA_PATTERN_ENGINE.md)
- [Image conversion](docs/IMAGE_CONVERSION.md)
- [Test strategy](docs/TEST_STRATEGY.md)
