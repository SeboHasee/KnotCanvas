import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildChart, colorCode } from './chart.ts'
import { DEFAULT_CONSTRUCTION, knotForDesignCell, knottingView, type ConstructionSettings } from './construction.ts'
import { calculateMaterials, generateInstructions, type Pattern } from './pattern.ts'

/**
 * A hand-labelled 4 × 3 design with no symmetry: every cell has its own colour,
 * named after its design column and row, so a mirrored or mis-rotated chart cannot pass.
 *
 *   c1r1 c2r1 c3r1 c4r1
 *   c1r2 c2r2 c3r2 c4r2
 *   c1r3 c2r3 c3r3 c4r3
 */
function labelled(start: Pattern['startingDirection'] = 'forward'): Pattern {
  const palette = []
  const cells = []
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 4; x++) {
      const id = `c${x + 1}r${y + 1}`
      palette.push({ id, name: id, hex: '#102030' })
      cells.push(id)
    }
  }
  return { id: 'p', name: 'Labelled', width: 4, height: 3, cells, palette, startingDirection: start }
}

const settings = (baseStringAxis: ConstructionSettings['baseStringAxis'], buildFrom: ConstructionSettings['buildFrom']): ConstructionSettings => (
  { ...DEFAULT_CONSTRUCTION, baseStringAxis, buildFrom }
)

/** The chart as the maker sees it: knot rows from the top, base strings from the left. */
const grid = (pattern: Pattern, construction: ConstructionSettings) => {
  const chart = buildChart(pattern, construction)
  return Array.from({ length: chart.knotRows }, (_, row) => (
    Array.from({ length: chart.baseStrings }, (_, string) => chart.colorAt(row, string).name).join(' ')
  ))
}

test('colour codes are distinct and follow the palette position', () => {
  assert.deepEqual([0, 1, 25, 26, 27, 51, 52, 701, 702].map(colorCode), ['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA'])
  assert.equal(new Set(Array.from({ length: 4096 }, (_, index) => colorCode(index))).size, 4096)
})

test('the maker sees the design as drawn or turned, never mirrored, in all four orientations', () => {
  assert.deepEqual(grid(labelled(), settings('columns', 'start')), [
    'c1r1 c2r1 c3r1 c4r1',
    'c1r2 c2r2 c3r2 c4r2',
    'c1r3 c2r3 c3r3 c4r3',
  ])
  // Turned 180°: the bottom-right design cell is the first knot.
  assert.deepEqual(grid(labelled(), settings('columns', 'end')), [
    'c4r3 c3r3 c2r3 c1r3',
    'c4r2 c3r2 c2r2 c1r2',
    'c4r1 c3r1 c2r1 c1r1',
  ])
  // Left column first, turned 90° clockwise: 3 base strings and 4 knot rows.
  assert.deepEqual(grid(labelled(), settings('rows', 'start')), [
    'c1r3 c1r2 c1r1',
    'c2r3 c2r2 c2r1',
    'c3r3 c3r2 c3r1',
    'c4r3 c4r2 c4r1',
  ])
  // Right column first, turned 90° anticlockwise.
  assert.deepEqual(grid(labelled(), settings('rows', 'end')), [
    'c4r1 c4r2 c4r3',
    'c3r1 c3r2 c3r3',
    'c2r1 c2r2 c2r3',
    'c1r1 c1r2 c1r3',
  ])
})

test('all eight combinations give the expected first knot, corners and row directions', () => {
  // [axis, from, first row direction, first knot worked, last knot of row 1, first knot of row 2]
  const cases: [ConstructionSettings['baseStringAxis'], ConstructionSettings['buildFrom'], Pattern['startingDirection'], string, string, string][] = [
    ['columns', 'start', 'forward', 'c1r1', 'c4r1', 'c4r2'],
    ['columns', 'start', 'backward', 'c4r1', 'c1r1', 'c1r2'],
    ['columns', 'end', 'forward', 'c4r3', 'c1r3', 'c1r2'],
    ['columns', 'end', 'backward', 'c1r3', 'c4r3', 'c4r2'],
    ['rows', 'start', 'forward', 'c1r3', 'c1r1', 'c2r1'],
    ['rows', 'start', 'backward', 'c1r1', 'c1r3', 'c2r3'],
    ['rows', 'end', 'forward', 'c4r1', 'c4r3', 'c3r3'],
    ['rows', 'end', 'backward', 'c4r3', 'c4r1', 'c3r1'],
  ]
  for (const [axis, from, start, first, last, next] of cases) {
    const chart = buildChart(labelled(start), settings(axis, from))
    const label = `${axis} ${from} ${start}`
    const rowOne = chart.row(0)
    assert.equal(rowOne.number, 1, label)
    assert.equal(rowOne.direction, start, label)
    assert.equal(rowOne.startSide, start === 'forward' ? 'left' : 'right', label)
    assert.equal(rowOne.runs.at(0)!.color.name, first, label)
    assert.equal(rowOne.runs.at(-1)!.color.name, last, label)
    const rowTwo = chart.row(1)
    assert.notEqual(rowTwo.direction, start, label)
    assert.equal(rowTwo.runs[0].color.name, next, label)
    // Base strings keep their numbers: a row travelling left starts at the highest number.
    assert.equal(rowOne.runs[0].from, start === 'forward' ? 1 : chart.baseStrings, label)
    assert.equal(rowTwo.runs[0].from, start === 'forward' ? chart.baseStrings : 1, label)
  }
})

test('design and maker coordinates map onto each other for every cell', () => {
  for (const axis of ['columns', 'rows'] as const) {
    for (const from of ['start', 'end'] as const) {
      const pattern = labelled()
      const construction = settings(axis, from)
      const chart = buildChart(pattern, construction)
      const seen = new Set<string>()
      for (let row = 0; row < chart.knotRows; row++) {
        for (let string = 0; string < chart.baseStrings; string++) {
          const { x, y } = chart.designCell(row, string)
          assert.deepEqual(chart.knotFor(x, y), { row, string })
          assert.deepEqual(knotForDesignCell(pattern, construction, x, y), { row, string })
          assert.equal(chart.colorAt(row, string), chart.colorAtDesign(x, y))
          seen.add(`${x},${y}`)
        }
      }
      assert.equal(seen.size, 12)
    }
  }
})

test('runs follow the working order on backward rows and agree with the instruction engine', () => {
  const pattern: Pattern = {
    id: 'p', name: 'Runs', width: 5, height: 2, startingDirection: 'forward',
    palette: [{ id: 'r', name: 'Red', hex: '#FF0000' }, { id: 'w', name: 'White', hex: '#FFFFFF' }, { id: 'u', name: 'Unused', hex: '#000' }],
    cells: ['r', 'r', 'w', 'w', 'w', 'r', 'w', 'w', 'r', 'r'],
  }
  const chart = buildChart(pattern, DEFAULT_CONSTRUCTION)
  const describe = (row: number) => chart.row(row).runs.map(run => `${run.length}${run.color.code}:${run.from}-${run.to}`)
  assert.deepEqual(describe(0), ['2A:1-2', '3B:3-5'])
  assert.deepEqual(describe(1), ['2A:5-4', '2B:3-2', '1A:1-1'])
  assert.equal(chart.row(1).startSide, 'right')
  assert.deepEqual(chart.used.map(color => [color.code, color.count]), [['A', 5], ['B', 5]])
  assert.equal(chart.colors[2].code, 'C')
  assert.equal(chart.colors[0].light, false)
  assert.equal(chart.colors[1].light, true)
  for (const axis of ['columns', 'rows'] as const) {
    for (const from of ['start', 'end'] as const) {
      const construction = settings(axis, from)
      const turned = buildChart(pattern, construction)
      const view = knottingView(pattern, construction)
      const expected = generateInstructions(view)
      for (let row = 0; row < turned.knotRows; row++) {
        assert.deepEqual(
          turned.row(row).runs.map(run => [run.color.id, run.length]),
          expected[row].runs.map(run => [run.colorId, run.length]),
        )
      }
      const materials = calculateMaterials(view)
      assert.equal(turned.colorChanges, materials.colorChanges)
      assert.equal(turned.baseStrings, materials.baseStrings)
      assert.equal(turned.totalKnots, materials.totalKnots)
    }
  }
})

test('single-row and single-column charts', () => {
  const row: Pattern = {
    id: 'p', name: 'Row', width: 3, height: 1, startingDirection: 'backward',
    palette: [{ id: 'a', name: 'A', hex: '#111111' }, { id: 'b', name: 'B', hex: '#EEEEEE' }], cells: ['a', 'b', 'b'],
  }
  const across = buildChart(row, DEFAULT_CONSTRUCTION)
  assert.deepEqual([across.baseStrings, across.knotRows], [3, 1])
  assert.deepEqual(across.row(0).runs.map(run => [run.color.code, run.length, run.from, run.to]), [['B', 2, 3, 2], ['A', 1, 1, 1]])
  const along = buildChart(row, settings('rows', 'start'))
  assert.deepEqual([along.baseStrings, along.knotRows], [1, 3])
  // One base string: the knot rows are still design columns, although each is a single cell.
  assert.equal(along.rowsAlongDesignRows, false)
  assert.equal(across.rowsAlongDesignRows, true)
  assert.deepEqual([0, 1, 2].map(index => along.row(index).runs[0].color.code), ['A', 'B', 'B'])
  assert.deepEqual([0, 1, 2].map(index => along.row(index).direction), ['backward', 'forward', 'backward'])
  assert.equal(along.colorChanges, 0)
  assert.throws(() => along.row(3), RangeError)
})

test('the signature changes with size and orientation but not with painted cells', () => {
  const pattern = labelled()
  const base = buildChart(pattern, DEFAULT_CONSTRUCTION).signature
  const repainted = { ...pattern, cells: pattern.cells.map(() => 'c1r1') }
  assert.equal(buildChart(repainted, DEFAULT_CONSTRUCTION).signature, base)
  assert.notEqual(buildChart(pattern, settings('rows', 'start')).signature, base)
  assert.notEqual(buildChart(pattern, settings('columns', 'end')).signature, base)
  assert.notEqual(buildChart(labelled('backward'), DEFAULT_CONSTRUCTION).signature, base)
  assert.throws(() => buildChart({ ...pattern, cells: pattern.cells.map(() => 'missing') }, DEFAULT_CONSTRUCTION), /unknown palette color/)
})

test('the design and maker grids read the same knots in every orientation', async () => {
  const { chartGrid } = await import('./chart.ts')
  for (const axis of ['columns', 'rows'] as const) {
    for (const from of ['start', 'end'] as const) {
      const chart = buildChart(labelled('backward'), settings(axis, from))
      const design = chartGrid(chart, 'design')
      assert.deepEqual([design.columns, design.rows], [4, 3])
      assert.deepEqual([design.colorAt(0, 0).name, design.colorAt(3, 0).name, design.colorAt(0, 2).name, design.colorAt(3, 2).name], ['c1r1', 'c4r1', 'c1r3', 'c4r3'])
      assert.equal(design.directionOf(0), null)
      const maker = chartGrid(chart, 'maker')
      assert.deepEqual([maker.columns, maker.rows], [chart.baseStrings, chart.knotRows])
      for (let row = 0; row < maker.rows; row++) {
        for (let string = 0; string < maker.columns; string++) {
          const { x, y } = chart.designCell(row, string)
          assert.equal(maker.colorAt(string, row), design.colorAt(x, y))
        }
      }
      // A row worked right to left keeps its string numbers: only the direction differs.
      assert.deepEqual([maker.directionOf(0), maker.directionOf(1)], ['backward', 'forward'])
    }
  }
  assert.equal(chartGrid(buildChart(labelled(), settings('rows', 'start')), 'maker').colorAt(0, 0).name, 'c1r3')
})

test('the row checklist lists every knot row in working order', async () => {
  const { checklistText } = await import('./chart.ts')
  const pattern: Pattern = {
    id: 'p', name: 'Two', width: 3, height: 2, startingDirection: 'forward',
    palette: [{ id: 'a', name: 'Red', hex: '#ff0000' }, { id: 'b', name: 'Blue', hex: '#0000ff' }],
    cells: ['a', 'a', 'b', 'a', 'b', 'b'],
  }
  const lines = checklistText(buildChart(pattern, DEFAULT_CONSTRUCTION), ['Two']).split('\r\n')
  assert.deepEqual(lines, ['Two', '', 'A = Red (3)', 'B = Blue (3)', '', '[ ] 1 -> 2xA 1xB', '[ ] 2 <- 2xB 1xA', ''])
})
