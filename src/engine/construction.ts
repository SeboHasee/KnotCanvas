import { validatePattern, type Pattern } from './pattern.ts';

/**
 * How a design grid is physically knotted. Image width is never assumed to be
 * the number of base strings; see docs/CONSTRUCTION_MODEL.md.
 */
export type ConstructionSettings = {
  /** `columns`: base strings run along the design's columns. `rows`: along its rows. */
  baseStringAxis: 'columns' | 'rows';
  /** Which end of the base-string axis is knotted first: top/left (`start`) or bottom/right (`end`). */
  buildFrom: 'start' | 'end';
  /** Width ÷ height of one knot, measured from a swatch. Null until calibrated. */
  knotAspectRatio: number | null;
  /** Construction technique and its options. Null until a validated technique exists. */
  technique: { id: string; settings: Record<string, string | number | boolean> } | null;
};

export const DEFAULT_CONSTRUCTION: ConstructionSettings = Object.freeze({
  baseStringAxis: 'columns',
  buildFrom: 'start',
  knotAspectRatio: null,
  technique: null,
});

const MAX_TECHNIQUE_SETTINGS = 32;
const MAX_TEXT = 256;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

/** Return a clean copy of valid construction settings; throw on anything else. */
export function parseConstruction(value: unknown): ConstructionSettings {
  if (!isRecord(value) || !hasExactKeys(value, ['baseStringAxis', 'buildFrom', 'knotAspectRatio', 'technique'])) {
    throw new Error('Invalid construction settings');
  }
  const { baseStringAxis, buildFrom, knotAspectRatio, technique } = value;
  if (baseStringAxis !== 'columns' && baseStringAxis !== 'rows') throw new Error('Invalid base-string axis');
  if (buildFrom !== 'start' && buildFrom !== 'end') throw new Error('Invalid construction direction');
  if (knotAspectRatio !== null &&
      (typeof knotAspectRatio !== 'number' || !Number.isFinite(knotAspectRatio) || knotAspectRatio < 0.1 || knotAspectRatio > 10)) {
    throw new Error('Knot aspect ratio must be between 0.1 and 10');
  }
  let cleanTechnique: ConstructionSettings['technique'] = null;
  if (technique !== null) {
    if (!isRecord(technique) || !hasExactKeys(technique, ['id', 'settings']) ||
        typeof technique.id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(technique.id) ||
        !isRecord(technique.settings) || Object.keys(technique.settings).length > MAX_TECHNIQUE_SETTINGS) {
      throw new Error('Invalid construction technique');
    }
    const settings: Record<string, string | number | boolean> = {};
    for (const [key, setting] of Object.entries(technique.settings)) {
      const valid = typeof setting === 'boolean' ||
        (typeof setting === 'number' && Number.isFinite(setting)) ||
        (typeof setting === 'string' && setting.length <= MAX_TEXT);
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(key) || !valid) throw new Error('Invalid construction technique setting');
      settings[key] = setting as string | number | boolean;
    }
    cleanTechnique = { id: technique.id, settings };
  }
  return { baseStringAxis, buildFrom, knotAspectRatio, technique: cleanTechnique };
}

/** Number of base strings and knot rows for a design under the given settings. */
export function knottingSize(pattern: Pick<Pattern, 'width' | 'height'>, construction: ConstructionSettings): { baseStrings: number; knotRows: number } {
  return construction.baseStringAxis === 'columns'
    ? { baseStrings: pattern.width, knotRows: pattern.height }
    : { baseStrings: pattern.height, knotRows: pattern.width };
}

/**
 * Design cell shown by the knot in knot row `row` on base string `string`,
 * both counted from zero as the maker sees the work (first row at the top,
 * first string on the left).
 *
 * Each orientation is a rotation of the design, never a mirror image, so the
 * finished piece shows the design the right way round when turned back.
 */
export function designCellForKnot(pattern: Pick<Pattern, 'width' | 'height'>, construction: ConstructionSettings, row: number, string: number): { x: number; y: number } {
  const { width, height } = pattern;
  if (construction.baseStringAxis === 'columns') {
    return construction.buildFrom === 'start'
      ? { x: string, y: row }                              // as drawn
      : { x: width - 1 - string, y: height - 1 - row };    // turned 180°
  }
  return construction.buildFrom === 'start'
    ? { x: row, y: height - 1 - string }                   // left column first: turned 90° clockwise
    : { x: width - 1 - row, y: string };                   // right column first: turned 90° anticlockwise
}

/** The inverse of `designCellForKnot`: the knot row and base string, from zero, that show design cell `(x, y)`. */
export function knotForDesignCell(pattern: Pick<Pattern, 'width' | 'height'>, construction: ConstructionSettings, x: number, y: number): { row: number; string: number } {
  const { width, height } = pattern;
  if (construction.baseStringAxis === 'columns') {
    return construction.buildFrom === 'start'
      ? { row: y, string: x }
      : { row: height - 1 - y, string: width - 1 - x };
  }
  return construction.buildFrom === 'start'
    ? { row: x, string: height - 1 - y }
    : { row: width - 1 - x, string: y };
}

/**
 * The design as it is knotted: one row per knot row, one column per base
 * string. The palette, name and first-row direction are unchanged.
 */
export function knottingView(pattern: Pattern, construction: ConstructionSettings): Pattern {
  validatePattern(pattern);
  if (construction.baseStringAxis === 'columns' && construction.buildFrom === 'start') return pattern;
  const { baseStrings, knotRows } = knottingSize(pattern, construction);
  const cells = Array.from<string>({ length: baseStrings * knotRows });
  for (let row = 0; row < knotRows; row++) {
    for (let string = 0; string < baseStrings; string++) {
      const { x, y } = designCellForKnot(pattern, construction, row, string);
      cells[row * baseStrings + string] = pattern.cells[y * pattern.width + x];
    }
  }
  return { ...pattern, width: baseStrings, height: knotRows, cells };
}
