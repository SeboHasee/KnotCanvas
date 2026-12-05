/**
 * Size of a chart saved as a picture. Everything is in pixels. The numbers are
 * drawn in bands outside the knots, so they never cover a knot.
 */
import type { ChartMode } from './chart.ts';

/** A bitmap larger than this is not made: browsers refuse or run out of memory well before their hard limits. */
export const IMAGE_LIMITS = { side: 8192, area: 36_000_000 } as const;
/** Knot lines narrower than this merge into a grey film. */
export const MIN_LINE_CELL = 4;
/** Lines after every fifth knot closer together than this cannot be counted. */
export const MIN_COUNT_CELL = 2;
export const DEFAULT_CHART_CELL = 20;
export const MAX_CHART_CELL = 64;

export type ImageLayers = { numbers: boolean; knotLines: boolean; countLines: boolean; mode: ChartMode };
export type Gutter = { left: number; top: number; right: number; bottom: number };
export type ImageProblem = 'codesTooSmall' | 'linesTooSmall' | 'tooLarge';
export type ImagePlan = {
  cell: number;
  gutter: Gutter;
  width: number;
  height: number;
  /** Largest knot size the limits allow for this chart. */
  maxCell: number;
  /** Smallest knot size at which everything asked for is readable. */
  minCell: number;
  /** Why the picture cannot be saved as asked. Nothing is ever left out to make it fit. */
  problems: ImageProblem[];
};

/** Smallest knot, in pixels, that holds a readable code of `length` characters. */
export function minCodeCell(length: number): number {
  return length > 1 ? 18 : 12;
}

/** Bands around the knots for the numbers; `rows` decides how wide the side bands are. */
export function imageGutter(rows: number, numbers: boolean): Gutter {
  if (!numbers) return { left: 0, top: 0, right: 0, bottom: 0 };
  const side = String(rows).length * 8 + 24;
  return { left: side, top: 46, right: side, bottom: 24 };
}

function size(columns: number, rows: number, cell: number, gutter: Gutter) {
  return { width: columns * cell + gutter.left + gutter.right, height: rows * cell + gutter.top + gutter.bottom };
}

function fits(width: number, height: number): boolean {
  return width <= IMAGE_LIMITS.side && height <= IMAGE_LIMITS.side && width * height <= IMAGE_LIMITS.area;
}

export function planChartImage(columns: number, rows: number, codeLength: number, layers: ImageLayers, requested: number): ImagePlan {
  if (!Number.isSafeInteger(columns) || !Number.isSafeInteger(rows) || columns < 1 || rows < 1) throw new RangeError('Nothing to draw');
  const gutter = imageGutter(rows, layers.numbers);
  let maxCell = 0;
  for (let cell = MAX_CHART_CELL; cell >= 1; cell--) {
    const { width, height } = size(columns, rows, cell, gutter);
    if (fits(width, height)) { maxCell = cell; break; }
  }
  const minCell = Math.max(1, layers.mode === 'color' ? 0 : minCodeCell(codeLength), layers.knotLines ? MIN_LINE_CELL : 0, layers.countLines ? MIN_COUNT_CELL : 0);
  const cell = Math.min(MAX_CHART_CELL, Math.max(1, Math.round(requested) || 1));
  const problems: ImageProblem[] = [];
  if (cell > maxCell) problems.push('tooLarge');
  if (layers.mode !== 'color' && cell < minCodeCell(codeLength)) problems.push('codesTooSmall');
  if ((layers.knotLines && cell < MIN_LINE_CELL) || (layers.countLines && cell < MIN_COUNT_CELL)) problems.push('linesTooSmall');
  return { cell, gutter, ...size(columns, rows, cell, gutter), maxCell, minCell, problems };
}
