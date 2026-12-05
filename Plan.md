# KnotCanvas — development and release plan

This is the approved plan. It replaces the original eight-phase draft. Status lines are updated as milestones land; anything not marked done is not implemented.

## Goal

KnotCanvas 1.0 is a Windows desktop application for designing alpha patterns and turning them into knotting guidance that has been validated against a documented construction model. The user downloads an installer, runs it and starts working. No Node.js, Rust, terminal or manual build is involved.

1.0 supports bracelets and grid-based wall pieces using the validated techniques. It does not claim to support every form of macramé or every knot structure.

## Decisions

| # | Topic | Decision |
| --- | --- | --- |
| 1 | 1.0 scope | The cut in [Scope](#scope-of-10) is accepted. |
| 2 | First construction technique | Multi-colour switching. Two-colour is a separate pluggable technique that follows; it is never a special case inside the first one. The specification describes both from the start. |
| 3 | Intended projects | Bracelets and large wall pieces. Construction orientation is an explicit project setting. |
| 4 | Portable build | Small and dependent on the installed WebView2 Evergreen Runtime, with a start-up check. See [Portable build](#portable-build). |
| 5 | Code signing | 1.0 ships unsigned unless a suitable certificate is affordable and practical. The pipeline stays ready for signing. |
| 6 | Licence | MIT. Bundled fonts, icons and other assets must have compatible licences. |
| 7 | Language | English first. All UI text goes through the translation layer. German is the likely second language. |
| 8 | Manual testing | One short checklist on a real Windows 11 machine per release candidate. No requests to test intermediate builds. |

## Rules

1. **Specification before construction code.** No construction-engine code is written until `docs/CONSTRUCTION_MODEL.md` is accepted and golden fixtures transcribed independently from published tutorials exist.
2. **Data model before construction code.** M2 freezes the project data model. M3 builds on it.
3. **Every milestone from M1 onward produces a downloadable Windows pre-release.** Milestones are progressively more capable applications, not code checkpoints.
4. **Reconstruction is necessary, not sufficient.** The simulator validates the actual sequence of thread introductions, knots, switches, parking and finishing. A grid that reconstructs correctly is never presented as a verified knotting guide unless the sequence itself passes validation.
5. **No physical claims without physical evidence.** Documentation and UI state plainly what has not been knotted by a person.
6. **Colour runs are not knotting instructions** and are never labelled as such.
7. **Existing projects are never silently discarded.** Migration and recovery are tested with saved fixtures.
8. **Failed checks are fixed or reported precisely.** They are not hidden.
9. **No secrets in the repository.** Signing keys live in protected CI secrets only.

What automation can and cannot do: a coding agent can write code, workflows and tests, and can read CI results. It cannot run a Windows executable itself, supply a signing certificate, or confirm behaviour on a clean Windows machine. Those gaps are covered by CI smoke tests and the manual checklist, and are reported as open until someone has done them.

## Scope of 1.0

**In:** NSIS installer, portable ZIP, native file handling, the construction guide for validated techniques, the conversion studio, calibration-based material estimates, real PDF export.

**Deferred past 1.0:** MSI, automatic updates, realistic textile preview, template library, layer opacity, TIFF and SVG import, system-font text.

**Scale:** 2,000 × 2,000 cells is an editor stress target, not a promise that four million physical knots can be comfortably edited or made.

## Milestones

| | Deliverable | Status |
| --- | --- | --- |
| M0 | Foundations: engineering track and construction specification | Engineering done. Specification drafted; fixtures open. |
| M1 | Installable skeleton | Not complete. Installer and portable ZIP passed the automated Windows checks in CI run 47514723326. User testing then found that confirmations (New blank pattern, Convert, Open) did nothing on the desktop because of a missing dialog permission; this is fixed, the smoke test now covers it, and a log file was added for future debugging ([DEBUGGING.md](docs/DEBUGGING.md)). Both builds are downloadable from CI and passed the extended smoke test in run 47525113128. Image import then gained knot resolution controls and a background worker (passed in run 47529784323), and after that automatic conversion, the numbered chart and the print preview, not yet run on Windows. No release is published. See [Windows release](docs/WINDOWS_RELEASE.md#current-status). |
| M2 | Data model v2 and native files | In progress. Done: ZIP project format with limits, construction settings per project, version 1 migration with a saved fixture, save and open in the editor. Also done: undo history stored as changes, and edits no longer serialize the project to be checked. Open: typed cell arrays in memory, save in place, autosave, recent files, recovery journal. The data model is not yet declared frozen. |
| M3 | Construction engine v1 | Not started. Blocked on M0 fixtures and M2. |
| M4 | Editor | Not started |
| M5 | Conversion studio | Not started |
| M6 | Materials and calibration | Not started |
| M7 | PDF export, text tool, chart symbols | Not started |
| M8 | Release hardening | Not started |

### M0 — Foundations

Two tracks run in parallel.

**Track A, engineering**

- MIT licence, pinned Node version, one version number shared by `package.json`, `Cargo.toml` and the Tauri configuration.
- CI for tests, lint and build.
- `App.tsx` split into a state store, a canvas component and panels.
- One platform interface for files, storage, dialogs and window lifecycle, with a browser and a desktop implementation. The web build stays the fast test target.
- A translation layer; no hard-coded UI strings.

**Track B, construction specification**

- `docs/CONSTRUCTION_MODEL.md`: both techniques, project settings, state, steps, validation rules, open questions.
- Golden fixtures transcribed by hand from published tutorials, with their sources, by someone other than the engine's author where possible.

Exit: CI green; specification accepted; at least one fixture per technique.

### M1 — Installable skeleton

- Tauri 2 wrapper with deny-by-default capabilities, a strict content-security policy and single-instance handling.
- Windows workflow that builds the NSIS installer and the portable ZIP, writes SHA-256 checksums and publishes a pre-release. Triggered by a `v*` tag or manually.
- Smoke test on the runner: silent install, launch, WebDriver check that the editor renders and responds, portable-mode check, silent uninstall.

Exit: the user downloads and installs 0.1.0 with the current editor inside.

### M2 — Data model v2 and native files

- Typed index arrays replace string-ID cell arrays.
- Command or tile-diff history replaces 50 whole-pattern snapshots.
- The per-edit full-serialization check is removed.
- ZIP project format designed once, covering layers, construction settings, calibration and knotting progress. Only source data is stored; flattened grids and instructions are derived.
- Every project carries the construction settings listed in [Project settings](#project-settings).
- v1 JSON and v2 ZIP are told apart by content. v1 is migrated automatically.
- ZIP reading is guarded by entry-count, size and path limits.
- ZIP handling is TypeScript so the web build reads the same files. Rust does atomic writes, backups, the recovery journal and recent files.
- Save in place, Save As, autosave, recent projects.

Exit: data model frozen and documented; v1 fixtures migrate without loss.

### M3 — Construction engine v1

- Technique interface with declared preconditions, state transitions and validation.
- Multi-colour switching implemented as the first technique.
- Independent simulator that replays steps and enforces every rule in the specification.
- Construction guide view. Until a technique passes validation against its fixtures, the UI shows colour runs only.
- Two-colour technique follows as a second, separate implementation.

Exit: all golden fixtures pass; the simulator rejects each class of invalid sequence in tests.

### M4 — Editor

- Tiled viewport rendering, pan and fit-to-screen.
- Selection, move, copy and paste; line, rectangle and ellipse; mirror, rotate, resize; symmetry drawing.
- Layers with visibility, lock and order only.

### M5 — Conversion studio

- Conversion in a worker with cancel: done early. The pattern follows the image settings while an image is adjusted, with knot resolution controls beside the image ([image conversion](docs/IMAGE_CONVERSION.md)). Open: progress display, faster k-means at large sizes.
- Crop and background controls with a before/after view.
- Perceptual (OKLab) colour matching.
- Knot aspect ratio applied so converted images are not stretched.
- Knottability feedback: colour switches per row, longest carry, isolated single knots; despeckle, minimum run length and a colours-per-row limit.
- Convert to a palette restricted to the user's own threads.

### M6 — Materials and calibration

- Thread records with user-entered manufacturer data. Catalogues are imported by the user as CSV, not shipped.
- Length estimates come only from the user's calibration swatch. No built-in consumption constants.

### M7 — PDF export, text tool, chart symbols

- Done early, through the print dialog: a print preview with overview, counted working chart split over numbered sheets, colour key, row checklist, counting mask and swatch-scaled template, on A4 and US Letter; colour codes for black-and-white printing; numbered rulers and a row-following guide on screen ([chart and print](docs/CHART_AND_PRINT.md)). Not yet printed on paper or checked on Windows.
- Open: a PDF written by the application itself instead of the print dialog; pictorial symbols as an alternative to letter codes; other paper sizes.
- Text tool using bundled open-licence bitmap fonts.
- Knotting mode: follow-along view with per-row progress saved in the project.

### M8 — Release hardening

- Authenticode signing if a certificate is available; otherwise a documented SmartScreen notice.
- Updater key generated and stored before the first public release, even though updating ships later.
- Manual checklist on Windows 11; WebView2-missing case in a clean VM.
- Release notes; migration tests with saved v1 fixtures.

## Project settings

Every project stores these from M2 onward. Image width is never assumed to equal the number of base strings.

- Base-string axis and number of base strings.
- Direction of construction.
- Row traversal direction.
- Knot aspect ratio, calibrated from a physical sample.
- Construction technique and its settings.

## Portable build

Tauri's Windows bundle targets are NSIS and MSI. The portable ZIP is a separately designed and tested format with these properties:

- No installation and no administrator rights.
- Requires the Microsoft Edge WebView2 Evergreen Runtime already present on the PC.
- Stores settings and recovery data in a `KnotCanvasData` folder beside the executable.
- Checks for WebView2 on start-up and explains how to install it when missing.
- Never falls back to the user profile. If the folder is not writable, the app says so and stops.

## Release pipeline

- **WebView2:** the installer embeds the bootstrapper (about 1.8 MB) and installs the runtime when needed.
- **Signing:** two separate keys. Authenticode affects SmartScreen. The Tauri updater key signs update artefacts.
- **Testing:** CI and automated smoke tests run on every relevant change. One manual checklist per release candidate. GitHub-hosted runners already have WebView2, so the missing-runtime case needs a clean VM.

Details and the checklist are in [docs/WINDOWS_RELEASE.md](docs/WINDOWS_RELEASE.md).

## Definition of done for 1.0

- `KnotCanvas-Setup-x64.exe` and `KnotCanvas-Portable-x64.zip` on the GitHub Releases page with SHA-256 checksums.
- Release notes, installation instructions and known limitations.
- Manual checklist completed and recorded for that build.
- Every technique offered in the construction guide has passed simulator validation against independent fixtures, and the documentation says whether it has been physically knotted.
