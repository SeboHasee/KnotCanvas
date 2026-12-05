# Image conversion

## Browser workflow

Choose a local image supported by the browser's decoder. A thumbnail and the image's pixel size appear, and the pattern height is set to match the image's aspect ratio at the current width (within the limits); **Choose another image** and **Remove image** change or drop it. Then set width, height, maximum colors (2–256), quantizer and dithering, then select **Convert to pattern** and confirm replacement. The image is decoded locally with an `Image` and drawn centered into a target-sized canvas, scaled to fit while preserving aspect ratio. Empty margins and transparent pixels become white when composited by the conversion engine. Browser canvas scaling occurs before the engine sees the pixels, so browser resampling can affect the result. The original image is not saved in the project.

The output is an ordinary editable pattern with a generated palette. The UI accepts positive dimensions up to 4,096 cells per axis and 250,000 cells total; project persistence, SVG and CSV enforce the total-cell limit but not the UI's per-axis limit. The converted pattern is checked against the project limits before it is applied. Other project and browser storage limits still apply. Large images or target grids may be slow or exhaust memory.

## Engine pipeline

`convertImage` takes a `Uint8ClampedArray` of RGBA pixels, source dimensions and options. It validates dimensions, buffer length, palette limit, algorithm, dithering and background color. For direct engine calls it samples the source with nearest-neighbor resizing, then composites alpha over an opaque background (white by default; `#RGB` or `#RRGGBB` can be supplied programmatically). In the UI the canvas is already target-sized, so the engine's resizing step does not resize the original image itself.

The engine builds a histogram and generates at most the requested number of colors. Median cut partitions color boxes using channel ranges and weighted counts; k-means uses deterministic farthest-color initialization and up to 32 weighted iterations. If the number of distinct colors is already within the limit, they are used directly. Duplicate candidate colors are removed. Pixels are assigned to the nearest palette color by squared RGB distance, with no dithering, ordered 4 × 4 Bayer dithering, or Floyd–Steinberg error diffusion. Results for the same engine inputs are deterministic; the final palette can contain fewer colors than requested.

Conversion is **synchronous on the browser main thread**, not a worker or background job. The button shows *Converting…* and is disabled while it runs, and the status bar reports the resulting number of colours; there is no progress reporting or cancellation. Image loading, decoding failures and conversion timing are logged (see [DEBUGGING.md](DEBUGGING.md)). The UI does not expose a background-color option, crop tool or live conversion preview.

## Privacy and next steps

The implemented workflow processes the selected image locally and does not upload it to an application backend. Browser, host and extensions can have their own behavior. Future work could add worker-based processing, cancellation/progress, explicit background/crop controls and browser-level conversion tests.
