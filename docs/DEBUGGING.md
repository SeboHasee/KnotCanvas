# Debugging and logs

## Where the log is

KnotCanvas writes a plain-text log on the desktop:

| Mode | File |
| --- | --- |
| Installed | `%LOCALAPPDATA%\io.github.sebohasee.knotcanvas\logs\knotcanvas.log` |
| Portable | `KnotCanvasData\logs\knotcanvas.log` beside `KnotCanvas.exe` |

In the app, **Open log folder** (left sidebar, under Help) opens that folder in Explorer. **Save debug log** saves the entries of the current session as `knotcanvas-debug-log.txt` wherever you choose; this works in the browser build too, where there is no log file.

When the file grows above 1 MiB it is renamed to `knotcanvas.old.log` and a new file is started, so at most about 2 MiB is kept.

## What is logged

One line per event: UTC time, level (`INFO`, `WARN`, `ERROR`), source and message, for example

```
2026-12-05T12:00:01.204Z INFO  native: KnotCanvas 0.1.0 started (installed, WebView2 131.0.2903.70, windows x86_64)
2026-12-05T12:00:14.880Z INFO  image loaded {"width":120,"height":80,"pattern":{"width":24,"height":16}}
2026-12-05T12:00:14.951Z INFO  image preview ready {"width":48,"height":32,"colors":8,"ms":16,"mode":"worker"}
2026-12-05T12:00:14.952Z INFO  image converted {"width":48,"height":32,"colors":8,"ms":16,"mode":"worker"}
2026-12-05T12:00:21.007Z INFO  image adjustment ended {"why":"finished","width":77,"height":43,"colors":8}
```

- **Native side** (`src-tauri/src/log.rs`): start-up with version, installed or portable mode, WebView2 version and OS; Rust panics.
- **Editor** (`src/logging/logger.ts`): start-up, every confirmation answer, new/open/save/export/print outcomes, the start, end and cancellation of an image adjustment and failures, image type, size and decoding problems, the first conversion of each image with its size, timing and whether it ran in the worker (`"mode":"worker"`) or on the main thread, a worker that could not be used, rejected edits, dropped undo history, recovery read/write problems, and any uncaught error or unhandled promise rejection.

Not logged: pattern cells, colours, project or image contents, or file names and paths chosen in dialogs. Error messages are logged as the system reports them, so in rare cases one may mention a file name.

The editor keeps the last 500 entries in memory and sends them to the native side in batches every 250 ms (errors immediately). If writing fails, the editor keeps working; logging never blocks or breaks an action.

## Reporting a problem

1. Reproduce the problem.
2. Press **Save debug log**, or **Open log folder** and take `knotcanvas.log`.
3. Attach the file to the issue, with what you did and what you expected.

## Findings: image import and New blank pattern did nothing on Windows (0.1.0 CI builds)

**Symptom.** In the desktop app, *New blank pattern*, *Convert to pattern* and *Open project* did nothing; drawing and the palette worked.

**Cause.** All three actions ask "Replace the current pattern?" first. The editor asked with `window.confirm`. In a Tauri app, `tauri-plugin-dialog` (2.9) replaces `window.confirm` with its own function that sends a `plugin:dialog|message` request to the native side and returns a *Promise*, not `true`/`false`. Two things then went wrong:

1. The window's capability file did not grant `dialog:allow-message`, so the request was refused and the promise rejected. The rejection was not caught and not shown, so the action stopped silently.
2. The unsaved-changes guard on close used `if (!window.confirm(...))`. A Promise is truthy, so the guard never stopped the window from closing.

The browser build was unaffected, which is why everything worked in development and in `npm run preview`.

**Fix.**

- `src-tauri/capabilities/main.json` grants `dialog:allow-message`.
- `src/platform/desktop.ts` calls `plugin:dialog|message` directly (OK/Cancel, warning icon) and awaits its answer, both for replacement prompts and for the close guard. If the dialog itself fails while closing, the failure is logged and the window closes; recovery already holds the latest edit.
- `useEditor` catches a failed confirmation, logs it and shows "Could not ask for confirmation: …" in the status bar instead of failing silently.
- `scripts/ui-check-windows.ps1` now presses *New blank pattern*, answers the native dialog with Cancel and then OK, chooses an image through the native Open dialog, converts it, and checks the log file. A missing permission now fails CI.

**Lesson.** Anything the webview asks the native side to do must be listed in the capability file, and every awaited host call must have a visible failure path. Grep for `window.confirm`, `window.alert` and `window.prompt` before using them in desktop code; on Tauri they are asynchronous.

## Findings: changing the knot resolution of an image took many steps (0.1.0, 5 December 2026)

**Report.** Image import worked, but the user wanted to set the knot resolution with the image and see it change immediately.

**What the debug log showed.** In 100 seconds the user converted the same image seven times, and each conversion needed a confirmation. To change the size they edited **Dimensions** and pressed **New blank pattern** three times, which is not needed for a conversion but was the only visible way to "apply" a size. After the width was changed from 32 to 77 the height stayed at 18, so a 2000 × 1125 image was converted at 77 × 18 with white margins; the height had to be corrected by hand to 44.

**Causes.** The resolution lived in a different panel from the image; the height followed the image only at the moment it was loaded; the result could only be seen by converting; and every conversion asked before replacing the pattern, including one that replaced the previous conversion of the same image.

**Changes.** Resolution controls beside the image with the proportions kept by default, a live preview on the canvas computed in a background worker, and a confirmation only when drawing would be lost. Details are in [IMAGE_CONVERSION.md](IMAGE_CONVERSION.md).

## Findings: the pattern was wrong until Convert was pressed (5 December 2026)

**Report.** After choosing an image and changing the resolution, "the pattern is wrong until I press the convert button".

**Cause.** The canvas and the status bar showed a separate preview pattern, while the document (palette, counts, instructions, save, SVG, CSV, print) was still the previous pattern until **Convert to pattern** replaced it. Two parts of the application showed different answers at the same time. The preview was also fitted to the window while the converted pattern returned to the editing zoom, so the picture changed size at the moment of converting.

**Change.** There is no separate preview any more. While an image is adjusted, each finished conversion becomes the pattern itself; see [IMAGE_CONVERSION.md](IMAGE_CONVERSION.md). The log line `image adjustment ended` records why an adjustment stopped (`finished`, `edited` or `history`), and `image adjustment cancelled` a cancellation.

**How it was checked.** In Chromium: an image was chosen, a slow conversion was started and five quick resolution changes followed, then **Save project** was pressed at once, without finishing the adjustment. The saved file was decoded and compared with the pixels of the canvas: same size, same palette, and 0 of 4,466 knots different.

## Other debugging aids

- Run `npm run tauri dev` to get the webview developer tools (right click → Inspect) in a debug build. Release builds have no developer tools.
- Every log entry is also printed to the developer-tools console.
- CI keeps screenshots, process lists and the application log in the `smoke-diagnostics` artifact when the Windows smoke test fails.
