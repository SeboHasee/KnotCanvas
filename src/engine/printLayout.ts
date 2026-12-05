/**
 * Page layout of the printed working guide. Everything is in millimetres and
 * in maker coordinates: base strings across, knot rows down, both from zero.
 */

export type Paper = 'a4' | 'letter';
export type Orientation = 'portrait' | 'landscape';

export const PAPER_SIZES: Record<Paper, { width: number; height: number }> = {
  a4: { width: 210, height: 297 },
  letter: { width: 215.9, height: 279.4 },
};

/**
 * Space on every sheet that is not chart: margins, heading, footer, the lines
 * of explanation above a chart (`note`) and the numbered bands around the grid.
 */
export const SHEET = { margin: 10, header: 15, footer: 7, note: 17, rulerSide: 9, rulerEnd: 6 } as const;

export const MIN_CELL_MM = 2.5;
export const MAX_CELL_MM = 15;
/** More sheets than this are not laid out; the preview asks for a smaller cell size instead. */
export const MAX_SHEETS = 120;

export type PageSetup = { paper: Paper; orientation: Orientation };
export type TileOptions = PageSetup & {
  /** Printed size of one knot. */
  cellWidth: number;
  cellHeight: number;
  /** Strings and rows repeated from the neighbouring sheet, to line sheets up. */
  overlap: number;
  /** Extra height kept free above the chart, for a measurement bar. */
  reserve?: number;
};

export type Span = {
  /** First and last position drawn on the sheet, inclusive. */
  from: number;
  to: number;
  /** How many of the leading positions repeat the previous sheet and must not be knotted again. */
  repeated: number;
};

export type Tile = {
  /** Sheet number from zero, counted across and then down. */
  index: number;
  /** Position of the sheet in the grid of sheets. */
  column: number;
  row: number;
  strings: Span;
  rows: Span;
};

export type TileLayout = {
  tiles: Tile[];
  columns: number;
  rows: number;
  /** Size of the area the grid may use on one sheet. */
  area: { width: number; height: number };
  /** Total sheets needed, also when that is more than `MAX_SHEETS` and `tiles` is empty. */
  sheets: number;
};

export function pageSize(setup: PageSetup): { width: number; height: number } {
  const { width, height } = PAPER_SIZES[setup.paper];
  return setup.orientation === 'portrait' ? { width, height } : { width: height, height: width };
}

/** The part of a sheet left for the grid itself, after `reserve` more millimetres of height are set aside. */
export function chartArea(setup: PageSetup, reserve = 0): { width: number; height: number } {
  const page = pageSize(setup);
  return {
    width: page.width - 2 * SHEET.margin - 2 * SHEET.rulerSide,
    height: page.height - 2 * SHEET.margin - SHEET.header - SHEET.footer - SHEET.note - 2 * SHEET.rulerEnd - reserve,
  };
}

/** Cut `total` positions into runs of at most `perSheet`, each repeating `overlap` positions of the one before. */
export function spans(total: number, perSheet: number, overlap: number): Span[] {
  if (!Number.isSafeInteger(total) || total < 1) throw new RangeError('Nothing to lay out');
  const size = Math.max(1, Math.floor(perSheet));
  if (total <= size) return [{ from: 0, to: total - 1, repeated: 0 }];
  // A repeat only helps when a sheet still shows more new positions than repeated ones.
  const repeat = overlap > 0 && size > overlap * 2 ? Math.floor(overlap) : 0;
  const result: Span[] = [];
  for (let next = 0; next < total;) {
    const from = result.length === 0 ? 0 : next - repeat;
    const to = Math.min(total - 1, from + size - 1);
    result.push({ from, to, repeated: next - from });
    next = to + 1;
  }
  return result;
}

export function layoutTiles(baseStrings: number, knotRows: number, options: TileOptions): TileLayout {
  if (!(options.cellWidth > 0) || !(options.cellHeight > 0)) throw new RangeError('Cell size must be positive');
  const area = chartArea(options, options.reserve);
  const across = spans(baseStrings, area.width / options.cellWidth, options.overlap);
  const down = spans(knotRows, area.height / options.cellHeight, options.overlap);
  const sheets = across.length * down.length;
  const tiles: Tile[] = [];
  if (sheets <= MAX_SHEETS) {
    for (let row = 0; row < down.length; row++) {
      for (let column = 0; column < across.length; column++) {
        tiles.push({ index: tiles.length, column, row, strings: across[column], rows: down[row] });
      }
    }
  }
  return { tiles, columns: across.length, rows: down.length, area, sheets };
}

/** Largest cell size at which the whole chart fits the given area, for the overview. */
export function fitCell(columns: number, rows: number, area: { width: number; height: number }): number {
  return Math.min(area.width / columns, area.height / rows);
}

/** Split `items` into pages of at most `perPage`. Always returns at least one page. */
export function paginate<T>(items: readonly T[], perPage: number): T[][] {
  const size = Math.max(1, Math.floor(perPage));
  const pages: T[][] = [];
  for (let start = 0; start < items.length; start += size) pages.push(items.slice(start, start + size));
  return pages.length ? pages : [[]];
}

/**
 * Group consecutive items onto pages by how many lines each one needs.
 * Returns the index of the first item of every page. An item taller than a page gets a page to itself.
 */
export function paginateByLines(lines: readonly number[], linesPerPage: number): number[] {
  const starts: number[] = [];
  let used = Infinity;
  lines.forEach((count, index) => {
    if (used + count > linesPerPage) {
      starts.push(index);
      used = 0;
    }
    used += count;
  });
  return starts;
}
