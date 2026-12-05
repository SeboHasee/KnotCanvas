/**
 * The whole working chart on one page of a vector PDF: every base string and
 * knot row in one connected drawing, numbered on all four sides. The page is as
 * large as the chart needs, so nothing is split, repeated or shrunk to fit paper.
 */
import type { Chart, ChartColor, ChartMode } from './chart.ts';
import { MAX_PAGE_MM, PdfPage, textWidth, writePdf } from './pdf.ts';
import { lineWeight, rulerLabels } from '../editor/rulers.ts';

/** Size of one knot on the page unless the chart is too large for a page at that size. */
export const PDF_CELL_MM = 5;
const MARGIN = 10;
const HEADER = 19;
const FOOTER = 8;
const RULER = { side: 9, end: 6 } as const;
const KEY = { gap: 8, column: 62, row: 6.5, title: 7 } as const;
const BLACK = '#000000';

export type ChartPdfOptions = {
  name: string;
  mode: ChartMode;
  knotLines: boolean;
  countLines: boolean;
  /** List the colours beside the chart, on the same page. */
  key: boolean;
  /** The words on the page, already in the user's language. */
  labels: { title: string; facts: string; axes: string; key: string; footer: string };
};

export type ChartPdfLayout = {
  cell: number;
  page: { width: number; height: number };
  grid: { x: number; y: number; width: number; height: number };
  key: { x: number; y: number; columns: number; perColumn: number } | null;
};

/** `textWidth` is the width of the longest line of text on the page, which the page is never narrower than. */
export function layoutChartPdf(chart: Chart, key: boolean, textWidth = 0): ChartPdfLayout {
  const fixedHeight = 2 * MARGIN + HEADER + 2 * RULER.end + FOOTER;
  const fixedWidth = 2 * MARGIN + 2 * RULER.side;
  const colors = key ? chart.used.length : 0;
  // The key's width depends on the chart's height and the knot size on both, so settle the size in a few rounds.
  let cell = PDF_CELL_MM;
  let perColumn = 0;
  let columns = 0;
  for (let round = 0; round < 6; round++) {
    perColumn = Math.max(8, Math.floor((chart.knotRows * cell - KEY.title) / KEY.row));
    columns = colors > 0 ? Math.ceil(colors / perColumn) : 0;
    const keyWidth = columns > 0 ? KEY.gap + columns * KEY.column : 0;
    const next = Math.min(PDF_CELL_MM, (MAX_PAGE_MM - fixedWidth - keyWidth) / chart.baseStrings, (MAX_PAGE_MM - fixedHeight) / chart.knotRows);
    if (!(next > 0)) throw new RangeError('The chart does not fit on one page');
    if (Math.abs(next - cell) < 1e-9) break;
    cell = next;
  }
  const width = chart.baseStrings * cell;
  const height = chart.knotRows * cell;
  const keyWidth = columns > 0 ? KEY.gap + columns * KEY.column : 0;
  const keyHeight = columns > 0 ? KEY.title + Math.min(colors, perColumn) * KEY.row : 0;
  const grid = { x: MARGIN + RULER.side, y: MARGIN + HEADER + RULER.end, width, height };
  return {
    cell,
    page: {
      // A narrow chart gets a page wide enough for the lines of text above and below it.
      width: Math.max(2 * MARGIN + textWidth, fixedWidth + width + keyWidth),
      height: fixedHeight + Math.max(height, keyHeight - 2 * RULER.end),
    },
    grid,
    key: columns > 0 ? { x: grid.x + width + RULER.side + KEY.gap, y: grid.y - RULER.end, columns, perColumn } : null,
  };
}

const clip = (text: string, length: number) => text.length > length ? `${text.slice(0, length - 1)}…` : text;

function drawKey(page: PdfPage, colors: readonly ChartColor[], layout: NonNullable<ChartPdfLayout['key']>, title: string) {
  page.text(layout.x, layout.y + 4, title, 'bold', 3.6);
  colors.forEach((color, index) => {
    const x = layout.x + Math.floor(index / layout.perColumn) * KEY.column;
    const y = layout.y + KEY.title + (index % layout.perColumn) * KEY.row;
    page.fillRect(x, y, 8, 5, color.hex);
    page.strokeRect(x, y, 8, 5, BLACK, .25);
    page.text(x + 4, y + 3.55, color.code, 'bold', 3, color.light ? BLACK : '#ffffff', 'center');
    page.text(x + 10, y + 3.6, clip(color.name, 24), 'regular', 3);
    page.text(x + KEY.column - 4, y + 3.6, color.count.toLocaleString('en-US'), 'regular', 2.8, '#333333', 'right');
  });
}

/** Draw the chart. Separate from writing the file so the drawing can be checked on its own. */
export function drawChartPage(chart: Chart, options: ChartPdfOptions): { page: PdfPage; layout: ChartPdfLayout } {
  const title = clip(`${options.labels.title} · ${options.name}`, 90);
  const footer = clip(options.labels.footer, 150);
  const layout = layoutChartPdf(chart, options.key, Math.max(
    textWidth(title, 'bold', 5), textWidth(options.labels.facts, 'regular', 2.9), textWidth(options.labels.axes, 'regular', 2.9), textWidth(footer, 'regular', 2.6),
  ));
  const { cell, grid } = layout;
  const page = new PdfPage(layout.page.width, layout.page.height);
  const { baseStrings, knotRows } = chart;
  const right = grid.x + grid.width;
  const bottom = grid.y + grid.height;
  const filled = options.mode !== 'codes';
  const codes = options.mode !== 'color';
  const scale = cell / PDF_CELL_MM;

  page.text(MARGIN, MARGIN + 5, title, 'bold', 5);
  page.text(MARGIN, MARGIN + 10.5, options.labels.facts, 'regular', 2.9);
  page.text(MARGIN, MARGIN + 15, options.labels.axes, 'regular', 2.9);

  page.fillRect(grid.x, grid.y, grid.width, grid.height, '#ffffff');
  const singleCodes = chart.used.every(color => color.code.length === 1);
  const fontSize = cell * (singleCodes ? .62 : .44);
  const dark: { x: number; y: number; text: string }[] = [];
  const light: { x: number; y: number; text: string }[] = [];
  for (let row = 0; row < knotRows; row++) {
    const y = grid.y + row * cell;
    let runStart = 0;
    let runColor = chart.colorAt(row, 0);
    for (let string = 0; string <= baseStrings; string++) {
      const color = string < baseStrings ? chart.colorAt(row, string) : null;
      if (color && codes) {
        (filled && !color.light ? light : dark).push({ x: grid.x + (string + .5) * cell, y: y + cell / 2 + fontSize * .36, text: color.code });
      }
      if (color === runColor) continue;
      if (filled) page.fillRect(grid.x + runStart * cell, y, (string - runStart) * cell, cell, runColor.hex);
      if (color) { runStart = string; runColor = color; }
    }
  }
  page.texts(dark, 'bold', fontSize, BLACK, 'center');
  page.texts(light, 'bold', fontSize, '#ffffff', 'center');

  // Lines between knots, counted over the whole chart: light for each, heavier after every fifth and tenth.
  const lines: Record<1 | 5 | 10, [number, number, number, number][]> = { 1: [], 5: [], 10: [] };
  for (let string = 1; string < baseStrings; string++) lines[lineWeight(string)].push([grid.x + string * cell, grid.y, grid.x + string * cell, bottom]);
  for (let row = 1; row < knotRows; row++) lines[lineWeight(row)].push([grid.x, grid.y + row * cell, right, grid.y + row * cell]);
  const knotLine = [filled ? '#555555' : '#777777', .1 * scale] as const;
  if (options.knotLines) page.lines(lines[1], ...knotLine);
  // Without counting lines every fifth and tenth line is an ordinary knot line; without either there are none.
  if (options.countLines) {
    page.lines(lines[5], BLACK, .28 * scale);
    page.lines(lines[10], BLACK, .6 * scale);
  } else if (options.knotLines) {
    page.lines([...lines[5], ...lines[10]], ...knotLine);
  }
  page.strokeRect(grid.x, grid.y, grid.width, grid.height, BLACK, Math.max(.2, .6 * scale));

  const numberSize = 2.5;
  const strings = rulerLabels(1, baseStrings, cell, 6).flatMap(number => {
    const x = grid.x + (number - .5) * cell;
    return [{ x, y: grid.y - 1.5, text: String(number) }, { x, y: bottom + 3.4, text: String(number) }];
  });
  page.texts(strings, 'regular', numberSize, BLACK, 'center');
  const rows = rulerLabels(1, knotRows, cell, 3.4);
  page.texts(rows.map(number => ({ x: grid.x - 3, y: grid.y + (number - .5) * cell + .9, text: String(number) })), 'regular', numberSize, BLACK, 'right');
  page.texts(rows.map(number => ({ x: right + 3, y: grid.y + (number - .5) * cell + .9, text: String(number) })), 'regular', numberSize, BLACK, 'left');

  // An arrow beside each knot row, on the side where the row starts, pointing the way it travels.
  const arrow = Math.min(1.7, cell * .42);
  for (let row = 0; row < knotRows; row++) {
    const y = grid.y + (row + .5) * cell;
    if (chart.directionOf(row) === 'forward') page.polygon([[grid.x - 2.1, y - arrow], [grid.x - .4, y], [grid.x - 2.1, y + arrow]], BLACK);
    else page.polygon([[right + 2.1, y - arrow], [right + .4, y], [right + 2.1, y + arrow]], BLACK);
  }
  const startString = chart.directionOf(0) === 'forward' ? 0 : baseStrings - 1;
  page.circle(grid.x + (startString + .5) * cell, grid.y - 4.9, .9, BLACK);

  if (layout.key) drawKey(page, chart.used, layout.key, options.labels.key);
  page.text(MARGIN, layout.page.height - MARGIN - 1, footer, 'regular', 2.6, '#444444');
  return { page, layout };
}

/** The bytes of a one-page PDF showing the whole working chart. */
export async function chartPdf(chart: Chart, options: ChartPdfOptions): Promise<Uint8Array> {
  return writePdf(drawChartPage(chart, options).page, options.name);
}
