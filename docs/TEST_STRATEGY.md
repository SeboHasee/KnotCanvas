# Test strategy

## Existing automated coverage

`npm test` invokes Node's built-in test runner with `--experimental-strip-types` over `src/engine/*.test.ts`; use a Node version supporting that flag (for example Node 24). The repository currently has three engine test files:

- `pattern.test.ts`: creation, validation, alternating traversal, runs, reconstruction, counts and malformed input.
- `conversion.test.ts`: transparency, resizing, palette bounds/determinism, quantizers, dithering and invalid input.
- `project.test.ts`: JSON round trips and validation/bounds, SVG escaping, CSV content and spreadsheet-formula protection.

These are engine tests, not browser UI or end-to-end tests. Their presence does not by itself establish that they pass in a particular environment.

## Commands

From the repository root, with recent Node and npm installed:

```sh
npm ci
npm test
npm run lint
npm run build
npm run preview
```

`npm run build` runs `tsc -b` and `vite build`; `preview` serves an already-built bundle. `npm run dev` starts the development server. Run the relevant commands after changes and report actual results, including failures; do not infer passing status from the existence of tests or `dist`.

## Manual browser checks

1. Create a small grid, paint a fast multi-cell stroke and check that sampled points are connected; fill a region, pick a color and check undo/redo and keyboard shortcuts.
2. Add and edit colors, including in a project with existing `color-N` IDs, and check new IDs are unique. Switch first-row direction and compare displayed runs to both spatial rows and alternating traversal.
3. Import a transparent, non-square image; compare conversion options, check white margins, edit the result and confirm replacement/undo.
4. Download and reopen a project, then reload to check localStorage recovery in the same profile. Test unavailable storage or unreadable recovery and verify the warning/opt-in replacement behavior. Recovery is profile-dependent, not a backup.
5. Inspect SVG, CSV, PNG with grid on/off, and the browser print view/print-to-PDF. Browser PDF is not a professional export. Check untrusted project rejection and CSV formula-like color names.
6. Exercise boundaries carefully: check creation, conversion, open and recovery at and above 4,096 cells per axis and 250,000 total. Verify project validation separately enforces the total, but not the per-axis limit. Check the 4,096-color palette limit, 24 MiB file-input and 8 Mi code-unit parser limits, and 256-code-unit name inputs. Using a disposable near-limit project, check that a change exceeding serialization limits is rejected without changing the pattern, and that save failures are reported.
7. With disposable data, confirm a valid version-1 project above the per-axis limit is rejected by the editor. Put the same project in recovery and verify it remains untouched and automatic recovery writes are blocked until explicit replacement.

## Gaps and next steps

There are no automated UI, accessibility, browser compatibility, performance or Windows installer tests in the repository. Add browser integration tests for pointer editing, recovery, downloads, conversion and print; cover per-axis, total-cell, text and file-size boundaries and error handling. Measure the main-thread cost of per-change serialization and memory use on representative large inputs. Actual physical validation of alpha construction guidance remains future work.
