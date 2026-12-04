import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMaterials,
  createPattern,
  generateInstructions,
  reconstructPattern,
  validatePattern,
  type InstructionRow,
  type Pattern,
} from './pattern.ts';

function sample(startingDirection: Pattern['startingDirection'] = 'forward'): Pattern {
  return {
    id: 'pattern',
    name: 'Example',
    width: 4,
    height: 3,
    cells: ['a', 'a', 'b', 'a', 'b', 'b', 'a', 'a', 'a', 'b', 'b', 'b'],
    palette: [
      { id: 'a', name: 'Red', hex: '#f00' },
      { id: 'b', name: 'Blue', hex: '#0000ff' },
      { id: 'unused', name: 'Black', hex: '#000000' },
    ],
    startingDirection,
  };
}

test('createPattern creates independent, valid blank patterns', () => {
  const first = createPattern(2, 3);
  const second = createPattern(2, 3, 'Custom');
  validatePattern(first);
  validatePattern(second);
  assert.notEqual(first.id, second.id);
  assert.equal(first.name, 'Untitled Pattern');
  assert.equal(second.name, 'Custom');
  assert.deepEqual(first.cells, Array(6).fill(first.palette[0].id));
  first.cells[0] = 'changed';
  assert.notEqual(first.cells[0], second.cells[0]);
});

for (const start of ['forward', 'backward'] as const) {
  test(`instructions round-trip with ${start} start`, () => {
    const pattern = sample(start);
    const rows = generateInstructions(pattern);
    assert.deepEqual(rows.map(row => row.direction), start === 'forward'
      ? ['forward', 'backward', 'forward']
      : ['backward', 'forward', 'backward']);
    for (let y = 0; y < pattern.height; y++) {
      const expectedXs = rows[y].direction === 'forward' ? [0, 1, 2, 3] : [3, 2, 1, 0];
      assert.deepEqual(rows[y].knots.map(knot => knot.x), expectedXs);
      assert.deepEqual(rows[y].knots.map(knot => knot.colorId),
        expectedXs.map(x => pattern.cells[y * pattern.width + x]));
    }
    assert.deepEqual(reconstructPattern(pattern, rows), pattern.cells);
  });
}

test('runs and transitions follow actual direction and reset each row', () => {
  const rows = generateInstructions(sample());
  assert.deepEqual(rows[1].knots, [
    { x: 3, y: 1, colorId: 'a', colorName: 'Red', transition: false },
    { x: 2, y: 1, colorId: 'a', colorName: 'Red', transition: false },
    { x: 1, y: 1, colorId: 'b', colorName: 'Blue', transition: true },
    { x: 0, y: 1, colorId: 'b', colorName: 'Blue', transition: false },
  ]);
  assert.deepEqual(rows[1].runs, [
    { colorId: 'a', colorName: 'Red', length: 2, startX: 3, endX: 2 },
    { colorId: 'b', colorName: 'Blue', length: 2, startX: 1, endX: 0 },
  ]);
  assert.equal(rows[2].knots[0].transition, false);
});

test('materials count colors and within-row changes including unused colors', () => {
  const pattern = sample();
  assert.deepEqual(calculateMaterials(pattern), {
    baseStrings: 4,
    totalKnots: 12,
    colorCounts: { a: 6, b: 6, unused: 0 },
    colorChanges: 4,
  });
  pattern.startingDirection = 'backward';
  assert.equal(calculateMaterials(pattern).colorChanges, 4);
});

test('single-column patterns alternate without transitions', () => {
  const pattern = sample('backward');
  pattern.width = 1;
  pattern.cells = ['a', 'b', 'a'];
  const rows = generateInstructions(pattern);
  assert.deepEqual(rows.map(row => row.direction), ['backward', 'forward', 'backward']);
  assert.deepEqual(rows.flatMap(row => row.knots.map(knot => knot.transition)), [false, false, false]);
  assert.deepEqual(reconstructPattern(pattern, rows), pattern.cells);
  assert.equal(calculateMaterials(pattern).colorChanges, 0);
});

test('validation rejects malformed dimensions, colors, cells and directions', () => {
  for (const [width, height] of [[0, 1], [1, -1], [1.5, 1], [Infinity, 1], [65536, 65536]]) {
    assert.throws(() => createPattern(width, height), /width|dimensions/i);
  }
  assert.throws(() => validatePattern(null as unknown as Pattern), /object/i);
  assert.throws(() => validatePattern({ ...sample(), startingDirection: 'sideways' } as unknown as Pattern), /direction/i);
  assert.throws(() => validatePattern({ ...sample(), cells: ['missing'] }), /length/i);
  const badRef = sample();
  badRef.cells[2] = 'missing';
  assert.throws(() => validatePattern(badRef), /unknown palette color/i);
  assert.throws(() => generateInstructions(badRef), /unknown palette color/i);
  assert.throws(() => calculateMaterials(badRef), /unknown palette color/i);
  assert.throws(() => validatePattern({ ...sample(), palette: [] }), /palette/i);
  assert.throws(() => validatePattern({ ...sample(), palette: [sample().palette[0], sample().palette[0]] }), /duplicate/i);
  assert.throws(() => validatePattern({ ...sample(), palette: [{ id: 'a', name: 'Red', hex: 'red' }] }), /hex/i);
  const sparse = sample();
  delete sparse.cells[0];
  assert.throws(() => validatePattern(sparse), /unknown palette color/i);
});

test('reconstruction rejects malformed rows, coordinates, colors and metadata', () => {
  const pattern = sample();
  const rows = generateInstructions(pattern);
  assert.throws(() => reconstructPattern(pattern, []), /rows length/i);
  const mutate = (change: (rows: InstructionRow[]) => void, message: RegExp) => {
    const changed = structuredClone(rows);
    change(changed);
    assert.throws(() => reconstructPattern(pattern, changed), message);
  };
  mutate(rows => { rows[1].direction = 'forward'; }, /direction/i);
  mutate(rows => { rows[1].knots.reverse(); }, /coordinates/i);
  mutate(rows => { rows[0].knots.pop(); }, /knots/i);
  mutate(rows => { rows[0].knots[0].colorId = 'missing'; }, /unknown palette/i);
  mutate(rows => { rows[0].knots[0].colorName = 'wrong'; }, /color name/i);
  mutate(rows => { rows[0].knots[0].transition = true; }, /transition/i);
});

test('special object-property color IDs are counted as ordinary IDs', () => {
  const pattern = createPattern(2, 1);
  pattern.palette = [{ id: '__proto__', name: 'Special', hex: '#fff' }];
  pattern.cells = ['__proto__', '__proto__'];
  assert.deepEqual(calculateMaterials(pattern).colorCounts, { ['__proto__']: 2 });
  assert.deepEqual(reconstructPattern(pattern, generateInstructions(pattern)), pattern.cells);
});
