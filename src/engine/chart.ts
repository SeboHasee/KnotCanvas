/**
 * The counted chart of a pattern: every knot's colour, code and position, as
 * drawn (design columns and rows) and as worked (base strings and knot rows).
 * The editor, the working guide and the printed pages all read this, so they
 * cannot disagree. It describes visible colours only, not how to tie the knots.
 */
import { designCellForKnot, knotForDesignCell, knottingSize, type ConstructionSettings } from './construction.ts';
import { validatePatternSettings, type Direction, type Pattern } from './pattern.ts';

export type ChartColor = {
  /** Position in the palette. */
  index: number;
  id: string;
  name: string;
  hex: string;
  /** Short code shown in cells, the colour key and the row guide. Follows the palette position, so it is stable while the pattern is edited. */
  code: string;
  /** Number of knots of this colour. */
  count: number;
  /** True when dark text is readable on this colour. */
  light: boolean;
};

/** How knots are identified on a chart: by colour, by colour and code, or by code alone. */
export type ChartMode = 'color' | 'colorCodes' | 'codes';
/** `design`: columns and rows as drawn. `maker`: base strings and knot rows as worked. */
export type ChartView = 'design' | 'maker';

/** A chart seen one way: a plain grid of colours with numbered columns and rows. */
export type ChartGrid = {
  view: ChartView;
  columns: number;
  rows: number;
  /** Colour at `column`, `row`, both from zero. */
  colorAt(column: number, row: number): ChartColor;
  /** The way a row is worked. Null in the design view, where rows are not knot rows. */
  directionOf(row: number): Direction | null;
  /** Longest colour code in use, in characters. */
  codeLength: number;
};

export type GuideRun = {
  color: ChartColor;
  length: number;
  /** First and last base string of the run, counted from one, in the order they are worked. */
  from: number;
  to: number;
};

export type GuideRow = {
  /** Knot row, counted from one. */
  number: number;
  direction: Direction;
  /** The side of the chart where this row starts. */
  startSide: 'left' | 'right';
  runs: GuideRun[];
};

export type Chart = {
  baseStrings: number;
  knotRows: number;
  totalKnots: number;
  /** Colour changes inside knot rows, summed over the chart. */
  colorChanges: number;
  /** One entry per palette colour, in palette order. */
  colors: ChartColor[];
  /** The colours that occur in the chart. */
  used: ChartColor[];
  /** True when a knot row lies along a design row, false when it lies along a design column. */
  rowsAlongDesignRows: boolean;
  /** Changes when the size or the orientation of the chart changes, so row progress cannot be carried onto different knots. */
  signature: string;
  /** Colour of the knot in `row` on `string`, both from zero as the maker sees the work. */
  colorAt(row: number, string: number): ChartColor;
  /** Colour of design cell `(x, y)`, from zero. */
  colorAtDesign(x: number, y: number): ChartColor;
  designCell(row: number, string: number): { x: number; y: number };
  knotFor(x: number, y: number): { row: number; string: number };
  directionOf(row: number): Direction;
  /** The colour runs of one knot row in the order they are worked. */
  row(row: number): GuideRow;
};

/** A, B, … Z, AA, AB, …: a distinct code for every palette position, however large the palette. */
export function colorCode(index: number): string {
  let code = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    code = String.fromCharCode(65 + (n - 1) % 26) + code;
  }
  return code;
}

function isLight(hex: string): boolean {
  const value = hex.length === 4
    ? hex.slice(1).split('').map(part => part + part).join('')
    : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map(offset => parseInt(value.slice(offset, offset + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 >= 140;
}

export function buildChart(pattern: Pattern, construction: ConstructionSettings): Chart {
  const ids = validatePatternSettings(pattern);
  const { width, height, cells } = pattern;
  const { baseStrings, knotRows } = knottingSize(pattern, construction);
  const colors: ChartColor[] = pattern.palette.map((color, index) => (
    { index, id: color.id, name: color.name, hex: color.hex, code: colorCode(index), count: 0, light: isLight(color.hex) }
  ));
  const byId = new Map(colors.map(color => [color.id, color]));
  // A knot row runs along the design's rows when the base strings follow its columns, and along its columns otherwise.
  const alongRows = construction.baseStringAxis === 'columns';
  let colorChanges = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const id = cells[y * width + x];
      const color = byId.get(id);
      if (!color || !ids.has(id)) throw new Error(`Cell ${y * width + x} references an unknown palette color: ${String(id)}`);
      color.count++;
      const previous = alongRows ? (x > 0 ? cells[y * width + x - 1] : id) : (y > 0 ? cells[(y - 1) * width + x] : id);
      if (previous !== id) colorChanges++;
    }
  }
  const colorAtDesign = (x: number, y: number) => byId.get(cells[y * width + x])!;
  const designCell = (row: number, string: number) => designCellForKnot(pattern, construction, row, string);
  const colorAt = (row: number, string: number) => {
    const { x, y } = designCell(row, string);
    return colorAtDesign(x, y);
  };
  const directionOf = (row: number): Direction => (
    row % 2 === 0 ? pattern.startingDirection : pattern.startingDirection === 'forward' ? 'backward' : 'forward'
  );
  const row = (index: number): GuideRow => {
    if (!Number.isSafeInteger(index) || index < 0 || index >= knotRows) throw new RangeError('Knot row out of range');
    const direction = directionOf(index);
    const runs: GuideRun[] = [];
    for (let position = 0; position < baseStrings; position++) {
      const string = direction === 'forward' ? position : baseStrings - 1 - position;
      const color = colorAt(index, string);
      const last = runs.at(-1);
      if (last && last.color === color) {
        last.length++;
        last.to = string + 1;
      } else {
        runs.push({ color, length: 1, from: string + 1, to: string + 1 });
      }
    }
    return { number: index + 1, direction, startSide: direction === 'forward' ? 'left' : 'right', runs };
  };
  return {
    baseStrings,
    knotRows,
    totalKnots: cells.length,
    colorChanges,
    colors,
    used: colors.filter(color => color.count > 0),
    rowsAlongDesignRows: alongRows,
    signature: [baseStrings, knotRows, construction.baseStringAxis, construction.buildFrom, pattern.startingDirection].join('|'),
    colorAt,
    colorAtDesign,
    designCell,
    knotFor: (x, y) => knotForDesignCell(pattern, construction, x, y),
    directionOf,
    row,
  };
}

/** The chart as drawn (`design`) or as worked (`maker`). Both read the same colours, so they cannot disagree. */
export function chartGrid(chart: Chart, view: ChartView): ChartGrid {
  const codeLength = chart.used.reduce((longest, color) => Math.max(longest, color.code.length), 1);
  if (view === 'maker') {
    return {
      view, columns: chart.baseStrings, rows: chart.knotRows, codeLength,
      colorAt: (column, row) => chart.colorAt(row, column),
      directionOf: row => chart.directionOf(row),
    };
  }
  return {
    view,
    columns: chart.rowsAlongDesignRows ? chart.baseStrings : chart.knotRows,
    rows: chart.rowsAlongDesignRows ? chart.knotRows : chart.baseStrings,
    codeLength,
    colorAt: (column, row) => chart.colorAtDesign(column, row),
    directionOf: () => null,
  };
}

/**
 * The row checklist as plain text: one line per knot row in working order,
 * with the direction of travel and the colour runs as count × code.
 */
export function checklistText(chart: Chart, heading: string[]): string {
  const lines = [...heading, ''];
  for (const color of chart.used) lines.push(`${color.code} = ${color.name} (${color.count})`);
  lines.push('');
  const digits = String(chart.knotRows).length;
  for (let index = 0; index < chart.knotRows; index++) {
    const row = chart.row(index);
    const runs = row.runs.map(run => `${run.length}x${run.color.code}`).join(' ');
    lines.push(`[ ] ${String(row.number).padStart(digits)} ${row.direction === 'forward' ? '->' : '<-'} ${runs}`);
  }
  return lines.join('\r\n') + '\r\n';
}
