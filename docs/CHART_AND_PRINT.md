# Numbered chart, working guide and print

One chart is built from the pattern and its construction settings (`src/engine/chart.ts`). The canvas, the **Working guide** panel and every printed page read that chart, so a knot has the same position, colour code and row direction everywhere.

**What it is and is not.** The chart shows which colour is visible at each knot, and in which order the knots of a row are worked. It is a counted colour chart. It does not say how to tie the knots or switch threads; those instructions need the validated construction engine described in [CONSTRUCTION_MODEL.md](CONSTRUCTION_MODEL.md). Every printed page says so in its footer.

## Two ways of counting

| | Counted along | Used in |
| --- | --- | --- |
| **Design column / design row** | the picture as drawn, from its top-left corner | the canvas rulers, the status bar |
| **Base string / knot row** | the work as the maker sees it: knot row 1 at the top, base string 1 at the left | the working guide, the printed charts |

Both count from one. They are the same when the base strings run top to bottom and knotting starts at the top edge; otherwise the working chart is the design turned by 90° or 180° (never mirrored; see the orientation table in [CONSTRUCTION_MODEL.md](CONSTRUCTION_MODEL.md#orientation-mapping)). The status bar shows both for the knot under the pointer.

Base strings keep their numbers. A knot row that travels right to left starts at the highest string number and works down to 1; only the order of work changes.

## Colour codes

Every palette colour has a code: A, B, … Z, then AA, AB, and so on. The code follows the position in the palette, so it does not change while cells are edited, and no two colours share one however large the palette is. The same code is drawn in the knot, listed in the colour key and used in the row lists. Letters are used instead of pictorial symbols so that 256 colours stay distinguishable.

**How knots are shown** (toolbar, and separately for print):

- **Colors**: colour only.
- **Colors + codes**: the code on the colour, in black or white, whichever is readable.
- **Codes only**: black code on white, for black-and-white printing and for telling similar colours apart.

On screen, codes are drawn when a knot is at least 11 pixels wide; below that a note asks to zoom in.

## On the canvas

- **Numbers**: rulers along the top (design columns) and the left (design rows). They stay in place while the pattern is scrolled. Labels are thinned as knots get smaller so they never overlap; the first and last positions are always labelled.
- **Knot lines**: a fine line around every knot. On by default. They are drawn at the size shown, so they are as sharp on a 4,096-knot-long pattern as on a small one; below 4 pixels per knot they would run together and a note asks to zoom in.
- **Counting lines (5 / 10)**: a stronger line after every fifth knot and a heavier one after every tenth. Off by default.
- The two kinds of lines and the numbers are switched separately; every combination works, in colour and in **Codes only**. With counting lines alone the pattern shows blocks of five without an outline around each knot. With both off and numbers on, the picture is uninterrupted and can still be counted from the edges.
- These choices and the way knots are shown are remembered on this computer, apart from the project. Changing one is not an edit: it does not mark the project as changed and is not an undo step.
- **Fit** shows the whole pattern; **100%** is the editing size; **+** and **−** step from whichever is showing. Choosing an image switches to **Fit**, and finishing the adjustment keeps the view as it is.
- **Overview**: when the pattern is larger than the window, a small picture of the whole pattern appears in the corner with the visible part outlined.
- Numbers, codes, both kinds of lines and guide marks are drawn on a separate layer above the pattern. They do not move the knots under the pointer: the bands for the numbers keep their place when **Numbers** is off. The SVG and CSV exports and the artwork PNG never contain them; the chart PNG draws its own, as chosen when saving.

Only the visible knots are drawn on that layer, so its cost does not grow with the pattern.

## Working guide

The **Working guide** panel shows the number of base strings, knot rows and knots, and the colour key with the number of knots per colour. These are counts; no thread length is estimated.

**Follow a knot row** highlights one knot row across the canvas and dims the rest. The panel shows the row number, the side it starts on and the direction it travels, where it lies on the design, and its colour runs in working order with the string numbers they cover. **‹** and **›** move between rows. **This row is knotted** ticks the row and moves to the next one.

Ticked rows are kept apart from the pattern: painting cells does not disturb them. They belong to one pattern in one size and orientation. If the size, the base-string direction, the starting edge or the first-row direction changes, they are no longer shown and a message says so, because the same row number would then mean different knots. They come back if the change is undone, and are replaced as soon as a row is ticked on the changed chart. They are stored locally with the recovery data, not in the project file.

## PNG

**PNG…** (Export panel) opens the choices and a preview: the whole image, and its top-left corner at actual pixel size.

- **Artwork only**: the design as drawn, one square per knot, without numbers, codes or lines.
- **Numbered chart**: the pattern with **Include numbers** (on by default), **Knot lines**, **Counting lines** and the way knots are shown. The line choices and the codes start as the editor shows them; changing them here does not change the editor.
- **Numbered as**: *Design view* counts columns and rows as the editor's rulers do. *Maker view* counts base strings and knot rows as the working guide does, with knot row 1 at the top and an arrow beside each row on the side where it starts. A row worked right to left keeps its string numbers. A line at the top of the image says which view it is.

The numbers are in bands around the pattern and never cover a knot. The first and the last number stay within the band even when a knot is narrower than its number. The image is drawn from the whole current pattern, not copied from the screen: scrolling, zoom, the pointer, the followed row and the small overview are not in it. If an image adjustment is still converting, saving waits for the new pattern.

The knot size is set in pixels and the size of the image is shown. An image is at most 8,192 pixels per side and 36 million pixels. Codes need knots of at least 12 pixels (18 with two-letter codes), knot lines 4 and counting lines 2. If the choices do not fit, nothing is left out or cropped: the dialog says what does not fit and offers a knot size that does, saving without codes, or the one-page chart PDF.

## Chart, print and PDF

**Chart, print and PDF** (Export panel) offers three outputs. It opens on the first every time; the other two are chosen explicitly and one is never replaced by another.

| Output | What you get |
| --- | --- |
| **One connected chart (PDF)** | The whole working chart as one drawing, and a PDF of exactly one page. For working on screen. |
| **Print on one sheet** | The whole chart fitted to one sheet of paper, as small as that takes. |
| **Print tiled sheets** | Sheets at a readable knot size to assemble, with the masks and templates. |

### One connected chart

The whole chart in maker order: every base string and knot row in one drawing, with no page joins, repeated rows or registration marks. **Fit** shows the whole shape. The wheel, **+** and **−** zoom on the knot under the pointer, up to 64 pixels per knot; dragging and the arrow keys move the chart. String numbers stay along the top and row numbers down the left, with an arrow where each row starts. The bar names the knot under the pointer. **Go to knot row** brings a row to the middle, outlined, at a size where codes can be read. The place and zoom are remembered, so reopening the chart returns to the work and not to the overview: for every chart while the application runs, and for the chart last looked at after a restart, on this computer. It is a viewing choice, kept apart from the project.

**Save one-page chart PDF** writes the file directly; no print dialog is involved. The PDF has one page, as large as the chart needs at 5 mm per knot, with the chart numbered on all four sides, the row arrows, the first knot marked and, if chosen, the colour key beside the chart on the same page. It is a vector drawing: lines, numbers and codes stay sharp at any zoom. A PDF page can be at most 5,080 mm per side; a chart longer than that is drawn with smaller knots so that it is still one page (4,096 knots across come to about 1.2 mm per knot, to be zoomed on screen). Text uses the standard Helvetica font, which every PDF reader has; a character it does not have, in a pattern or colour name, is shown as a question mark.

**Save row checklist (text)** saves every knot row in working order as a separate text file, so it never adds pages to the chart.

### Print on one sheet

The complete chart, numbered on all four sides, fitted to one A4 or US Letter sheet. The sheet and the panel say how large a knot prints. Below 2.5 mm the panel warns that this is too small to work from. Codes and knot lines that could not be read at the fitted size are not drawn, and the panel says so. The sheet is marked *Fitted to the sheet — not to scale*.

### Print tiled sheets

The sheets at their real size. What is shown is what is printed: **Print / Save as PDF** opens the system print dialog on exactly these sheets. Choose **A4** or **US Letter**, portrait or landscape, and which pages to include.

| Pages | Content |
| --- | --- |
| **Pattern overview** | The whole design as drawn, fitted to one page and labelled *Overview — not to scale*; size, number of base strings, knot rows, knots and colours; how the working chart is turned; the first knot marked; the colour key when there are at most 24 colours. |
| **Counted working chart** | The chart in maker coordinates at the chosen knot size (2.5–15 mm, 5 mm by default). |
| **Color key** | Code, name and number of knots of every colour used, continued over as many pages as needed. |
| **Row checklist** | Every knot row in working order: tick box, row number, direction, then number of knots × colour code. |
| **Counting mask** | The chart without colour: grid, optional codes, centre lines and registration marks at the corners. |
| **Swatch-scaled template** | The mask drawn with the knot width and height you measured from your own swatch. |

### Sheets of a chart

A chart that does not fit one sheet at the chosen knot size is split over several sheets instead of being shrunk. Each sheet has:

- the sheet number and, for up to 24 × 12 sheets, a small map of all sheets with this one filled in; its position across and down is also given in words;
- the range of base strings and knot rows it shows, out of the totals;
- string numbers along the top and bottom and row numbers on both sides, counted over the whole chart;
- an arrow beside each row on the side where it starts, pointing the way it travels;
- a dot above the first knot of the piece;
- heavier lines after every fifth and tenth string and row, also counted over the whole chart, when **Counting lines** is on. Masks and templates always have them.

Neighbouring sheets repeat two strings or rows so they can be lined up. The repeated strings and rows are shaded on the later sheet and its heading says which they are and not to knot them again. Each knot is new work on exactly one sheet.

Up to 120 sheets are laid out per chart. Beyond that the chart is left out and a message asks for a smaller knot size or larger paper.

### Counting mask and swatch-scaled template

A **counting mask** only needs a readable grid; its knots are drawn square at the chosen knot size.

A **swatch-scaled template** is meant to match the real piece, which needs the width and the height of one knot: knot a swatch, then divide its width by its base strings and its height by its knot rows. Knots are usually not square. Each template sheet carries a bar that must measure 100 mm and says which knot size it was drawn with.

The template is called *swatch-scaled*, not *actual size*, on purpose. KnotCanvas cannot check your measurements or your printer. Print at 100% / Actual size, measure the bar, and compare the first rows with your work before relying on it.

### Printing

In the print dialog choose the same paper as in the preview and scale 100% or *Actual size*. The pages carry their own 10 mm margins; if the dialog offers margins, choose none.

## How it was checked

- `engine/chart.test.ts` uses a hand-labelled 4 × 3 design with no symmetry, in which every cell has its own name. The expected working charts for the four orientations were written out by hand from the orientation table, so a mirrored or wrongly turned chart fails. It checks all eight combinations of base-string direction, starting edge and first-row direction for the first knot, the last knot of row 1 and the first knot of row 2; that design and maker coordinates map onto each other for every cell; that runs on backward rows are in working order and agree with the existing instruction engine; and single-row and single-column patterns.
- `engine/printLayout.test.ts` checks that every string and row is new work on exactly one sheet, for small, wide, tall and multi-sheet patterns.
- The preview was printed to PDF in headless Chrome for a small, a wide, a tall and a multi-sheet pattern on A4 and US Letter in both orientations. Each PDF had exactly one page per sheet at the chosen paper size, and no heading, chart or list ran past its sheet.

- `engine/chartPdf.test.ts` writes the one-page PDF for 4 × 3, 300 × 12, 12 × 300, 200 × 150, 500 × 500, 4,096 × 61 and 61 × 4,096 knots and checks that each file has one page object and a page count of one, that the page is within the 5,080 mm limit and contains the whole grid, its numbers and the key, and that the cross-reference table points at the objects. On a design with four differently coloured corners it checks the corner knots in all four orientations, the first and last numbers on every side, and one arrow per row on the side where the row starts. It checks each combination of knot lines and counting lines, and that codes are drawn only when asked for.
- `engine/chartImage.test.ts` checks the bands for the numbers, the size limits, and that a size too small for codes or lines is reported instead of leaving them out. `editor/viewPrefs.test.ts` checks the defaults and that the three switches are stored independently.
- In headless Chromium, on a 40 × 30 design with four differently coloured corners: all four combinations of the two kinds of lines, with numbers on and off, in colour and codes-only, left the canvas where it was, did not mark the project as changed and added no undo step, and were still set after a reload. The saved chart PNG and artwork PNG had the four corner colours at the four corners, in design view and in maker view with the base strings turned and the first row reversed. A PNG and a PDF requested immediately after changing the knot resolution had the new size.
- The saved PDFs for 40 × 30, 500 × 500 and 4,096 × 61 knots were opened with Poppler (`pdfinfo`, `pdftoppm`): one page each, with the last row, its number and the colour key drawn at the far edge. The 500 × 500 file is 1.2 MB and took 0.7 s to write; the 4,096 × 61 file is 2 MB. The connected chart opened in under a second for both; thirty zoom steps to a single knot and a drag across the chart completed without errors, and the page's script memory was about 140 MB after the PDF was written. These are single runs on one machine, not a benchmark.
- One-sheet printing to PDF gave one A4 page for all three patterns; tiled printing still gave one page per sheet.
- After a later review, in headless Chromium: all sixteen combinations of knot lines, counting lines and numbers, in colour and codes-only, left the canvas at the same position, including switching **Numbers** (which before moved it by the width of the bands). A 4,096 × 61 pattern showed knot lines, counting lines and two-letter codes at 100%. Chart and artwork PNGs had the right corner colours in design view and in maker view with the base strings turned and the first row reversed. One-page PDFs for 40 × 30, 300 × 12, 12 × 300, 500 × 500, 4,096 × 61 and 61 × 4,096 knots were opened with MuPDF: one page each, the four corner knots in the right corners, first and last numbers present. One-sheet printing gave one A4 page for each; tiled printing gave 4, 12 and 9 pages for the first three. A place reached with **Go to knot row** was restored after reloading the application.

**Not checked:** exporting immediately after a change of knot resolution was not repeated in the later review; the one-page PDF in Adobe Reader or on Windows, saving it through the Windows save dialog, the connected chart in WebView2, touch screens, printing on paper, the Windows print dialog and PDF printer, measuring a printed sheet with a ruler, joining two sheets, and a maker following a row from a printed chart. The hand-written expectations are derived from the specification, not from a knotted piece.

## Limits

- The chart is rectangular, one knot per cell.
- At the largest pattern size (250,000 knots) with a 2.5 mm knot size the tiled preview takes several seconds to build, and printing its 48 chart sheets takes about a minute and produces a large PDF. The one-page PDF does not have this cost.
- The one-page PDF is for the screen. Its page is far larger than paper; printing it from a PDF reader shrinks or tiles it as that reader decides.
- The one-sheet print has no colour key; the tiled sheets and the one-page PDF do.
- The connected chart cannot be edited, and it does not show the ticked rows of the working guide.
- Paper sizes are A4 and US Letter. The overlap is fixed at two strings or rows.
- The overview map cannot be clicked to move the view.
- The print settings and the swatch measurements are remembered while the application runs, not in the project. The place in the connected chart is kept on this computer for one chart, the last one looked at.
