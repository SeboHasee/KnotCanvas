export type PaletteColor = {
  id: string;
  name: string;
  hex: string;
};

export type Pattern = {
  id: string;
  name: string;
  width: number;
  height: number;
  cells: string[];
  palette: PaletteColor[];
  startingDirection: 'forward' | 'backward';
};

export type Direction = Pattern['startingDirection'];

export type Knot = {
  x: number;
  y: number;
  colorId: string;
  colorName: string;
  transition: boolean;
};

export type Run = {
  colorId: string;
  colorName: string;
  length: number;
  startX: number;
  endX: number;
};

export type InstructionRow = {
  direction: Direction;
  knots: Knot[];
  runs: Run[];
};

export type Materials = {
  baseStrings: number;
  totalKnots: number;
  colorCounts: Record<string, number>;
  colorChanges: number;
};

function assertDimensions(width: unknown, height: unknown): asserts width is number {
  if (!Number.isSafeInteger(width) || (width as number) <= 0 ||
      !Number.isSafeInteger(height) || (height as number) <= 0) {
    throw new Error('Pattern width and height must be positive safe integers');
  }
  if ((width as number) * (height as number) > 0xffffffff) {
    throw new Error('Pattern dimensions exceed the maximum array length');
  }
}

function assertNonEmptyString(value: unknown, field: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${field} must be a non-empty string`);
  }
}

function directionForRow(start: Direction, y: number): Direction {
  return y % 2 === 0 ? start : start === 'forward' ? 'backward' : 'forward';
}

/** Create a blank, single-color pattern. Cells are stored in row-major order. */
export function createPattern(width: number, height: number, name = 'Untitled Pattern'): Pattern {
  assertDimensions(width, height);
  assertNonEmptyString(name, 'Pattern name');
  const id = globalThis.crypto?.randomUUID?.() ??
    `pattern-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const color: PaletteColor = { id: 'color-1', name: 'White', hex: '#FFFFFF' };
  return {
    id,
    name,
    width,
    height,
    cells: Array(width * height).fill(color.id),
    palette: [color],
    startingDirection: 'forward',
  };
}

/**
 * Validate everything except the contents of the cell array and return the
 * palette IDs. Enough for an edit that keeps the cells and every palette ID.
 */
export function validatePatternSettings(pattern: Pattern): Set<string> {
  if (pattern === null || typeof pattern !== 'object' || Array.isArray(pattern)) {
    throw new Error('Pattern must be an object');
  }
  assertNonEmptyString(pattern.id, 'Pattern id');
  assertNonEmptyString(pattern.name, 'Pattern name');
  assertDimensions(pattern.width, pattern.height);
  if (pattern.startingDirection !== 'forward' && pattern.startingDirection !== 'backward') {
    throw new Error('Pattern startingDirection must be forward or backward');
  }
  if (!Array.isArray(pattern.palette) || pattern.palette.length === 0) {
    throw new Error('Pattern palette must be a non-empty array');
  }
  const ids = new Set<string>();
  for (const [index, color] of pattern.palette.entries()) {
    if (color === null || typeof color !== 'object' || Array.isArray(color)) {
      throw new Error(`Palette color ${index} must be an object`);
    }
    assertNonEmptyString(color.id, `Palette color ${index} id`);
    assertNonEmptyString(color.name, `Palette color ${index} name`);
    if (typeof color.hex !== 'string' || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color.hex)) {
      throw new Error(`Palette color ${index} hex must be a #RGB or #RRGGBB color`);
    }
    if (ids.has(color.id)) throw new Error(`Duplicate palette color id: ${color.id}`);
    ids.add(color.id);
  }
  if (!Array.isArray(pattern.cells) || pattern.cells.length !== pattern.width * pattern.height) {
    throw new Error('Pattern cells length must equal width × height');
  }
  return ids;
}

/** Throw when a pattern cannot be interpreted as a complete alpha pattern. */
export function validatePattern(pattern: Pattern): void {
  const ids = validatePatternSettings(pattern);
  for (let i = 0; i < pattern.cells.length; i++) {
    if (typeof pattern.cells[i] !== 'string' || !ids.has(pattern.cells[i])) {
      throw new Error(`Cell ${i} references an unknown palette color: ${String(pattern.cells[i])}`);
    }
  }
}

/** Return rows in knotting order; a transition is a color change within a row. */
export function generateInstructions(pattern: Pattern): InstructionRow[] {
  validatePattern(pattern);
  const palette = new Map(pattern.palette.map(color => [color.id, color]));
  const rows: InstructionRow[] = [];
  for (let y = 0; y < pattern.height; y++) {
    const direction = directionForRow(pattern.startingDirection, y);
    const knots: Knot[] = [];
    const runs: Run[] = [];
    for (let position = 0; position < pattern.width; position++) {
      const x = direction === 'forward' ? position : pattern.width - 1 - position;
      const colorId = pattern.cells[y * pattern.width + x];
      const color = palette.get(colorId)!;
      const transition = position > 0 && knots[position - 1].colorId !== colorId;
      knots.push({ x, y, colorId, colorName: color.name, transition });
      if (position === 0 || transition) {
        runs.push({ colorId, colorName: color.name, length: 1, startX: x, endX: x });
      } else {
        const run = runs[runs.length - 1];
        run.length++;
        run.endX = x;
      }
    }
    rows.push({ direction, knots, runs });
  }
  return rows;
}

/** Reconstruct row-major cells from rows in their actual knotting order. */
export function reconstructPattern(pattern: Pattern, rows: InstructionRow[]): string[] {
  validatePattern(pattern);
  if (!Array.isArray(rows) || rows.length !== pattern.height) {
    throw new Error('Instruction rows length must equal pattern height');
  }
  const palette = new Map(pattern.palette.map(color => [color.id, color]));
  const cells = new Array<string>(pattern.width * pattern.height);
  for (let y = 0; y < pattern.height; y++) {
    const row = rows[y];
    const direction = directionForRow(pattern.startingDirection, y);
    if (!row || typeof row !== 'object' || row.direction !== direction) {
      throw new Error(`Instruction row ${y} must have direction ${direction}`);
    }
    if (!Array.isArray(row.knots) || row.knots.length !== pattern.width) {
      throw new Error(`Instruction row ${y} must have ${pattern.width} knots`);
    }
    let previousColorId: string | undefined;
    for (let position = 0; position < pattern.width; position++) {
      const knot = row.knots[position];
      const x = direction === 'forward' ? position : pattern.width - 1 - position;
      if (!knot || typeof knot !== 'object' || knot.x !== x || knot.y !== y) {
        throw new Error(`Instruction row ${y} knot ${position} has invalid coordinates`);
      }
      const color = palette.get(knot.colorId);
      if (!color) throw new Error(`Instruction row ${y} knot ${position} references an unknown palette color`);
      if (knot.colorName !== color.name) {
        throw new Error(`Instruction row ${y} knot ${position} has an invalid color name`);
      }
      if (knot.transition !== (position > 0 && previousColorId !== knot.colorId)) {
        throw new Error(`Instruction row ${y} knot ${position} has an invalid transition`);
      }
      cells[y * pattern.width + x] = knot.colorId;
      previousColorId = knot.colorId;
    }
  }
  return cells;
}

/** Count one base string per column and color changes within each row. */
export function calculateMaterials(pattern: Pattern): Materials {
  validatePattern(pattern);
  const colorCounts: Record<string, number> = Object.fromEntries(
    pattern.palette.map(color => [color.id, 0]),
  );
  let colorChanges = 0;
  for (let y = 0; y < pattern.height; y++) {
    for (let x = 0; x < pattern.width; x++) {
      const colorId = pattern.cells[y * pattern.width + x];
      colorCounts[colorId]++;
      if (x > 0 && pattern.cells[y * pattern.width + x - 1] !== colorId) colorChanges++;
    }
  }
  return {
    baseStrings: pattern.width,
    totalKnots: pattern.cells.length,
    colorCounts,
    colorChanges,
  };
}
