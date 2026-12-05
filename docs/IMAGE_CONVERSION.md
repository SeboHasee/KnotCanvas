# Image conversion

## Workflow

1. Choose a local image the webview can decode (PNG, JPEG, GIF, WebP, BMP), from **Image to alpha** or **Import image** in the sidebar. A thumbnail and the image's pixel size appear.
2. An **image adjustment** starts. The image becomes the pattern at once, and from then on **the pattern follows the image settings by itself**: every change is converted and taken into the pattern, its palette, the counts, the working guide and everything that is saved, exported or printed. There is no Convert button. A banner above the canvas says whether the pattern is up to date, still updating, or held at the last valid settings.
3. Adjust the settings in the same panel:
   - **Knot resolution**: a slider (8–200 knots wide) and exact **Knots wide** / **Knots high** fields (up to the limits below). The first image starts at 48 knots wide; later images start at the width last used.
   - **Keep image proportions** (on by default): setting one side sets the other from the image. Switched off, both sides are free and **If proportions differ** chooses between cropping the image to fill the grid, showing all of it with white margins, or stretching it.
   - **Colors** (2–256), **Palette** (median cut or k-means) and **Dithering** (none, Floyd–Steinberg, ordered).
4. **Finish adjusting** ends the adjustment and keeps the pattern exactly as shown: the same knots at the same size on screen. It does not convert again. **Cancel adjustment** puts back the project as it was before the image was chosen, including its name and construction settings.

The resolution here is separate from **Dimensions**, which only sizes a new blank pattern.

### What ends an adjustment

- **Finish adjusting** or **Remove image**.
- Drawing on the pattern, or adding or editing a palette colour. The adjustment ends first, so a conversion still on its way cannot overwrite the edit.
- Undo or redo, **New blank pattern** and **Open project**.

Renaming the project and changing the construction settings do not end it; later conversions keep them.

After an adjustment has ended, the image stays loaded and **Adjust image again** starts a new one. If the pattern was changed by hand in between, it asks first, because the next conversion replaces those changes.

### Undo

One adjustment is one undo step, however many settings were tried: Undo goes back to the project from before the image.

### When it asks first

Once, when the image is chosen, and only if the current project is worth keeping: anything other than an untouched new pattern (nothing drawn, and name, palette and construction settings unchanged). Cancelling the file dialog, an image that cannot be read, or answering Cancel leaves the project untouched. It does not ask again while the settings are adjusted.

### Saving, exporting and printing during an adjustment

These wait for a conversion in progress, so what is written is always the pattern for the settings on screen. If the settings cannot be converted (a resolution or colour count outside the limits, or a failed conversion), the canvas shows the last valid pattern and the application asks whether to use that one; answering Cancel writes nothing. A failed conversion can be retried with **Try again**.

### Reopening

The image is not stored in the project or in the recovery data. A saved or recovered pattern opens complete, as an ordinary pattern; to change its resolution again, choose the image again. Recovery always holds a complete pattern, never one that is half converted.

### Limits

Up to 4,096 knots per side and 250,000 in total, and 2–256 colours. Values outside the limits are marked and explained beside the field, and the pattern stays at the last valid settings. With the proportions kept, a side that would break a limit is reduced to fit.

## How the conversion is made

`src/state/useImagePreview.ts` keeps a conversion in step with the settings; `useEditor` takes each finished one into the pattern while the adjustment lasts.

- When the image is chosen it is drawn once onto a canvas no larger than 2,048 pixels on its longer side. Conversions read from that copy, so a large photo is not rescaled on every change.
- For each conversion the copy is drawn onto a working surface that is a whole multiple of the knot grid (up to 8 × 8 pixels per knot, about one million pixels in total), placed according to the fit setting. With the proportions kept the grid differs from the image by less than one knot and the image is stretched to it exactly.
- The engine then averages each block of pixels into one knot (`sampling: "area"`), which gives steadier colours than taking a single pixel. Transparent pixels and margins are composited over white first.
- The conversion runs in a **background worker** (`src/engine/conversion.worker.ts`), started 40 ms after the last change. A newer change cancels the conversion in progress by ending the worker and starting another, so an older result can never replace a newer one. The window stays responsive throughout.
- If the worker cannot be started or fails, conversion runs on the main thread instead and the log says so. The window then freezes for the length of each conversion.
- The canvas keeps the last complete pattern while a conversion runs; it is never shown half converted.

### Speed

Measured in Chromium on the build machine with a 1,200 × 900 noisy test image, which is a hard case because almost every knot has its own colour:

| Resolution | Settings | Time |
| --- | --- | --- |
| 48 × 36 to 90 × 68 | median cut, 8 colours | 15–20 ms |
| 560 × 420 (235,200 knots) | median cut, 16 colours | about 0.5 s |
| 560 × 420 | k-means, 256 colours | about 10 s |

So the pattern follows the slider at the sizes people knot. Near the maximum size it lags, most of all with k-means and many colours; the panel shows *Updating the pattern…* meanwhile. Drawing a very large pattern on the canvas also costs up to about 0.2 s per update on the main thread. These figures have not been measured in WebView2 on Windows.

## Engine pipeline

`convertImageIndexed` takes a `Uint8ClampedArray` of RGBA pixels, source dimensions and options, and returns palette indexes per cell; `convertImage` returns the same result as palette IDs. It validates dimensions, buffer length, palette limit, algorithm, dithering, sampling and background colour. Source pixels are composited over an opaque background (white by default; `#RGB` or `#RRGGBB` can be supplied programmatically) and reduced either by nearest-neighbour sampling (the default for direct calls) or by averaging every pixel a cell covers.

The engine builds a histogram and generates at most the requested number of colours. Median cut partitions colour boxes using channel ranges and weighted counts; k-means uses deterministic farthest-colour initialisation and up to 32 weighted iterations. If the number of distinct colours is already within the limit, they are used directly. Duplicate candidate colours are removed. Cells are assigned to the nearest palette colour by squared RGB distance, with no dithering, ordered 4 × 4 Bayer dithering, or Floyd–Steinberg error diffusion. Results for the same inputs are deterministic; the final palette can contain fewer colours than requested.

The engine was reworked for live conversion (typed pixel storage, cached box ranges in median cut, one palette lookup per distinct colour without dithering). Its output was compared with the previous implementation on 192 combinations of size, quantiser, colour count and dithering and is identical.

## Not included

The original image is not saved in the project. There is no crop rectangle, no choice of background colour for transparency or margins, no before/after split view, no progress bar, and no correction for knots that are not square. Colour matching is plain RGB distance.

## Privacy

The image is decoded and converted locally and is not uploaded. The log records its type, byte size, pixel size and conversion settings, not its name or contents (see [DEBUGGING.md](DEBUGGING.md)).
