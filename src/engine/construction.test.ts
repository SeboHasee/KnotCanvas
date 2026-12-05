import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Pattern } from './pattern.ts';
import { generateInstructions } from './pattern.ts';
import { DEFAULT_CONSTRUCTION, designCellForKnot, knottingSize, knottingView, parseConstruction, type ConstructionSettings } from './construction.ts';

// A 3 × 2 design with six distinct cells:
//   a b c
//   d e f
function design(startingDirection: Pattern['startingDirection'] = 'forward'): Pattern {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  return {
    id: 'p', name: 'P', width: 3, height: 2, cells: ids,
    palette: ids.map(id => ({ id, name: id.toUpperCase(), hex: '#000' })),
    startingDirection,
  };
}
const settings = (baseStringAxis: ConstructionSettings['baseStringAxis'], buildFrom: ConstructionSettings['buildFrom']): ConstructionSettings =>
  ({ ...DEFAULT_CONSTRUCTION, baseStringAxis, buildFrom });
const rows = (pattern: Pattern) =>
  Array.from({ length: pattern.height }, (_, y) => pattern.cells.slice(y * pattern.width, (y + 1) * pattern.width).join(''));

test('columns axis: base strings equal width; start is the design as drawn', () => {
  const view = knottingView(design(), settings('columns', 'start'));
  assert.deepEqual(knottingSize(design(), settings('columns', 'start')), { baseStrings: 3, knotRows: 2 });
  assert.deepEqual(rows(view), ['abc', 'def']);
});

test('columns axis from the end is the design turned 180 degrees', () => {
  assert.deepEqual(rows(knottingView(design(), settings('columns', 'end'))), ['fed', 'cba']);
});

test('rows axis: base strings equal height; left column first is a clockwise quarter turn', () => {
  const view = knottingView(design(), settings('rows', 'start'));
  assert.deepEqual(knottingSize(design(), settings('rows', 'start')), { baseStrings: 2, knotRows: 3 });
  assert.deepEqual(rows(view), ['da', 'eb', 'fc']);
});

test('rows axis from the end is an anticlockwise quarter turn', () => {
  assert.deepEqual(rows(knottingView(design(), settings('rows', 'end'))), ['cf', 'be', 'ad']);
});

test('a bracelet 40 long and 9 wide is 9 base strings and 40 knot rows', () => {
  assert.deepEqual(knottingSize({ width: 40, height: 9 }, settings('rows', 'start')), { baseStrings: 9, knotRows: 40 });
});

test('every orientation is a rotation: each design cell is knotted exactly once and handedness is kept', () => {
  for (const axis of ['columns', 'rows'] as const) {
    for (const from of ['start', 'end'] as const) {
      const construction = settings(axis, from);
      const { baseStrings, knotRows } = knottingSize(design(), construction);
      const seen = new Set<string>();
      for (let row = 0; row < knotRows; row++) {
        for (let string = 0; string < baseStrings; string++) {
          const { x, y } = designCellForKnot(design(), construction, row, string);
          assert.ok(x >= 0 && x < 3 && y >= 0 && y < 2, `${axis}/${from} in range`);
          seen.add(`${x},${y}`);
        }
      }
      assert.equal(seen.size, 6, `${axis}/${from} covers every cell once`);
      // Moving one string right then one row down must turn the same way as in the design
      // (a mirror image would flip the sign of this cross product).
      const origin = designCellForKnot(design(), construction, 0, 0);
      const right = designCellForKnot(design(), construction, 0, 1);
      const down = designCellForKnot(design(), construction, 1, 0);
      const cross = (right.x - origin.x) * (down.y - origin.y) - (right.y - origin.y) * (down.x - origin.x);
      assert.equal(cross, 1, `${axis}/${from} is not mirrored`);
    }
  }
});

test('all eight combinations of axis, direction and first-row travel give the expected first knots', () => {
  const expected: Record<string, string[]> = {
    'columns/start/forward': ['abc', 'fed'], 'columns/start/backward': ['cba', 'def'],
    'columns/end/forward': ['fed', 'abc'], 'columns/end/backward': ['def', 'cba'],
    'rows/start/forward': ['da', 'be', 'fc'], 'rows/start/backward': ['ad', 'eb', 'cf'],
    'rows/end/forward': ['cf', 'eb', 'ad'], 'rows/end/backward': ['fc', 'be', 'da'],
  };
  for (const [key, order] of Object.entries(expected)) {
    const [axis, from, direction] = key.split('/') as [ConstructionSettings['baseStringAxis'], ConstructionSettings['buildFrom'], Pattern['startingDirection']];
    const instructions = generateInstructions(knottingView(design(direction), settings(axis, from)));
    assert.deepEqual(instructions.map(row => row.knots.map(knot => knot.colorId).join('')), order, key);
  }
});

test('parseConstruction accepts valid settings and returns a clean copy', () => {
  assert.deepEqual(parseConstruction({ ...DEFAULT_CONSTRUCTION }), DEFAULT_CONSTRUCTION);
  const full = { baseStringAxis: 'rows', buildFrom: 'end', knotAspectRatio: 1.25, technique: { id: 'multi-colour', settings: { straightEdges: true, maxCarry: 6, note: 'x' } } };
  const parsed = parseConstruction(full);
  assert.deepEqual(parsed, full);
  assert.notEqual(parsed.technique, full.technique);
});

test('parseConstruction rejects malformed settings', () => {
  const base = { ...DEFAULT_CONSTRUCTION };
  for (const bad of [
    null, [], {}, { ...base, extra: 1 },
    { ...base, baseStringAxis: 'diagonal' }, { ...base, buildFrom: 'middle' },
    { ...base, knotAspectRatio: 0 }, { ...base, knotAspectRatio: 11 }, { ...base, knotAspectRatio: Number.NaN }, { ...base, knotAspectRatio: '1' },
    { ...base, technique: 'x' }, { ...base, technique: { id: 'Bad ID', settings: {} } }, { ...base, technique: { id: 'ok' } },
    { ...base, technique: { id: 'ok', settings: { nested: {} } } }, { ...base, technique: { id: 'ok', settings: { 'bad key': 1 } } },
    { ...base, technique: { id: 'ok', settings: { long: 'x'.repeat(257) } } },
  ]) {
    assert.throws(() => parseConstruction(bad), JSON.stringify(bad));
  }
});
