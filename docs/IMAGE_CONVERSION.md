# Image conversion

## Workflow

1. Choose a local image the webview can decode (PNG, JPEG, GIF, WebP, BMP), from **Image to alpha** or **Import image** in the sidebar. A thumbnail and the image's pixel size appear.
2. The canvas switches to a **live preview** of the image as knots. A banner says it is not in the pattern yet; the drawing tools, undo, zoom and PNG export are off while it shows, and the preview is scaled to fill the canvas area.
3. Adjust the settings in the same panel. Every change updates the preview:
   - **Knot resolution**: a slider (8–200 knots wide) and exact **Knots wide** / **Knots high** fields (up to the limits below). The first image starts at 48 knots wide; later images start at the width last used.
   - **Keep image proportions** (on by default): setting one side sets the other from the image. Switched off, both sides are free and **If proportions differ** chooses between cropping the image to fill the grid, showing all of it with white margins, or stretching it.
   - **Colors** (2–256), **Palette** (median cut or k-means) and **Dithering** (none, Floyd–Steinberg, ordered).
4. **Convert to pattern** puts the preview into the pattern as one undo step. The image stays loaded: changing a setting afterwards shows a new preview, and converting again replaces the pattern with it.

**Remove image** drops the image and the preview. **New blank pattern** and **Open project** do too.

The resolution here is separate from **Dimensions**, which only sizes a new blank pattern.

### When it asks first

Converting replaces the whole pattern. It asks for confirmation unless nothing would be lost: the pattern is blank (every cell the same colour), or it is still exactly the result of the previous conversion. A pattern that was drawn on, opened or recovered is confirmed first. Undo restores the previous pattern either way.

### Limits

Up to 4,096 knots per side and 250,000 in total, and 2–256 colours. Values outside the limits are marked, explained beside the field, and not previewed; the last valid preview stays on the canvas. With the proportions kept, a side that would break a limit is reduced to fit.

## How the preview is made

`src/state/useImagePreview.ts` keeps the preview in step with the settings.

- When the image is chosen it is drawn once onto a canvas no larger than 2,048 pixels on its longer side. Conversions read from that copy, so a large photo is not rescaled on every change.
- For each conversion the copy is drawn onto a working surface that is a whole multiple of the knot grid (up to 8 × 8 pixels per knot, about one million pixels in total), placed according to the fit setting. With the proportions kept the grid differs from the image by less than one knot and the image is stretched to it exactly.
- The engine then averages each block of pixels into one knot (`sampling: "area"`), which gives steadier colours than taking a single pixel. Transparent pixels and margins are composited over white first.
- The conversion runs in a **background worker** (`src/engine/conversion.worker.ts`), started 40 ms after the last change. A newer change cancels the conversion in progress by ending the worker and starting another, so only the latest settings are ever shown. The window stays responsive throughout.
- If the worker cannot be started or fails, conversion runs on the main thread instead and the log says so. The window then freezes for the length of each conversion.
- **Convert to pattern** uses the finished preview. Pressed while a preview is still being made, it waits for it; the button shows *Converting…*.

### Speed

Measured in Chromium on the build machine with a 1,200 × 900 noisy test image, which is a hard case because almost every knot has its own colour:

| Resolution | Settings | Time |
| --- | --- | --- |
| 48 × 36 to 90 × 68 | median cut, 8 colours | 15–20 ms |
| 560 × 420 (235,200 knots) | median cut, 16 colours | about 0.5 s |
| 560 × 420 | k-means, 256 colours | about 10 s |

So the preview follows the slider at the sizes people knot. Near the maximum size it lags, most of all with k-means and many colours; the panel shows *Updating the preview…* meanwhile. Drawing a very large preview on the canvas also costs up to about 0.2 s per update on the main thread. These figures have not been measured in WebView2 on Windows.

## Engine pipeline

`convertImageIndexed` takes a `Uint8ClampedArray` of RGBA pixels, source dimensions and options, and returns palette indexes per cell; `convertImage` returns the same result as palette IDs. It validates dimensions, buffer length, palette limit, algorithm, dithering, sampling and background colour. Source pixels are composited over an opaque background (white by default; `#RGB` or `#RRGGBB` can be supplied programmatically) and reduced either by nearest-neighbour sampling (the default for direct calls) or by averaging every pixel a cell covers.

The engine builds a histogram and generates at most the requested number of colours. Median cut partitions colour boxes using channel ranges and weighted counts; k-means uses deterministic farthest-colour initialisation and up to 32 weighted iterations. If the number of distinct colours is already within the limit, they are used directly. Duplicate candidate colours are removed. Cells are assigned to the nearest palette colour by squared RGB distance, with no dithering, ordered 4 × 4 Bayer dithering, or Floyd–Steinberg error diffusion. Results for the same inputs are deterministic; the final palette can contain fewer colours than requested.

The engine was reworked for the live preview (typed pixel storage, cached box ranges in median cut, one palette lookup per distinct colour without dithering). Its output was compared with the previous implementation on 192 combinations of size, quantiser, colour count and dithering and is identical.

## Not included

The original image is not saved in the project. There is no crop rectangle, no choice of background colour for transparency or margins, no before/after split view, no progress bar, and no correction for knots that are not square. Colour matching is plain RGB distance.

## Privacy

The image is decoded and converted locally and is not uploaded. The log records its type, byte size, pixel size and conversion settings, not its name or contents (see [DEBUGGING.md](DEBUGGING.md)).
