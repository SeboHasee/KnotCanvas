import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_SHEETS, chartArea, fitCell, layoutTiles, pageSize, paginate, paginateByLines, spans, type TileOptions,
} from './printLayout.ts'

const options = (change: Partial<TileOptions> = {}): TileOptions => (
  { paper: 'a4', orientation: 'portrait', cellWidth: 5, cellHeight: 5, overlap: 2, ...change }
)

test('page and chart areas for A4 and Letter in both orientations', () => {
  assert.deepEqual(pageSize({ paper: 'a4', orientation: 'portrait' }), { width: 210, height: 297 })
  assert.deepEqual(pageSize({ paper: 'letter', orientation: 'landscape' }), { width: 279.4, height: 215.9 })
  assert.deepEqual(chartArea({ paper: 'a4', orientation: 'portrait' }), { width: 172, height: 226 })
  assert.deepEqual(chartArea({ paper: 'a4', orientation: 'portrait' }, 8), { width: 172, height: 218 })
  const letter = chartArea({ paper: 'letter', orientation: 'landscape' })
  assert.ok(Math.abs(letter.width - 241.4) < 1e-9 && Math.abs(letter.height - 144.9) < 1e-9)
})

test('spans cover every position once as new work and repeat only the overlap', () => {
  assert.deepEqual(spans(10, 34, 2), [{ from: 0, to: 9, repeated: 0 }])
  assert.deepEqual(spans(34, 34, 2), [{ from: 0, to: 33, repeated: 0 }])
  assert.deepEqual(spans(35, 34, 2), [{ from: 0, to: 33, repeated: 0 }, { from: 32, to: 34, repeated: 2 }])
  assert.deepEqual(spans(7, 3, 2), [{ from: 0, to: 2, repeated: 0 }, { from: 3, to: 5, repeated: 0 }, { from: 6, to: 6, repeated: 0 }])
  assert.deepEqual(spans(5, 0.4, 2).length, 5)
  assert.throws(() => spans(0, 10, 2), RangeError)
  for (const [total, perSheet, overlap] of [[1, 1, 0], [77, 34, 2], [4096, 68.8, 2], [250, 46, 3], [101, 5, 2], [9, 4, 2], [500, 34.4, 0]]) {
    const result = spans(total, perSheet, overlap)
    let next = 0
    for (const span of result) {
      // The new work of each sheet starts exactly where the previous sheet ended.
      assert.equal(span.from + span.repeated, next, `${total} ${perSheet} ${overlap}`)
      assert.ok(span.to - span.from + 1 <= Math.max(1, Math.floor(perSheet)))
      assert.ok(span.to >= span.from + span.repeated, 'every sheet shows new work')
      assert.ok(span.repeated === 0 || span.repeated === overlap)
      next = span.to + 1
    }
    assert.equal(next, total)
    assert.equal(result[0].repeated, 0)
  }
})

test('small, wide, tall and multi-page patterns', () => {
  const small = layoutTiles(24, 32, options())
  assert.deepEqual([small.columns, small.rows, small.sheets, small.tiles.length], [1, 1, 1, 1])
  assert.deepEqual(small.tiles[0], { index: 0, column: 0, row: 0, strings: { from: 0, to: 23, repeated: 0 }, rows: { from: 0, to: 31, repeated: 0 } })

  const wide = layoutTiles(200, 12, options())
  assert.deepEqual([wide.columns, wide.rows], [7, 1])
  assert.equal(wide.tiles.at(-1)!.strings.to, 199)

  const tall = layoutTiles(9, 400, options({ paper: 'letter' }))
  assert.equal(tall.columns, 1)
  assert.equal(tall.tiles.at(-1)!.rows.to, 399)
  assert.equal(tall.tiles.length, tall.rows)

  const both = layoutTiles(77, 120, options())
  assert.deepEqual([both.columns, both.rows, both.sheets], [3, 3, 9])
  // Counted across, then down.
  assert.deepEqual(both.tiles.map(tile => [tile.index, tile.column, tile.row]).slice(0, 4), [[0, 0, 0], [1, 1, 0], [2, 2, 0], [3, 0, 1]])
  assert.deepEqual(both.tiles[4].strings, { from: 32, to: 65, repeated: 2 })
  assert.deepEqual(both.tiles[4].rows, { from: 43, to: 87, repeated: 2 })
  assert.equal(layoutTiles(77, 120, options({ reserve: 8 })).tiles[4].rows.to, 83)

  const landscape = layoutTiles(77, 120, options({ orientation: 'landscape' }))
  assert.ok(landscape.columns < both.columns && landscape.rows > both.rows)

  const scaled = layoutTiles(40, 40, options({ cellWidth: 8, cellHeight: 3 }))
  assert.deepEqual([scaled.columns, scaled.rows], [2, 1])
  assert.throws(() => layoutTiles(4, 4, options({ cellWidth: 0 })), RangeError)
})

test('a guide that needs too many sheets is counted but not laid out', () => {
  const huge = layoutTiles(4096, 61, options({ cellWidth: 15, cellHeight: 15, overlap: 0 }))
  assert.ok(huge.sheets > MAX_SHEETS)
  assert.equal(huge.tiles.length, 0)
  assert.equal(huge.sheets, huge.columns * huge.rows)
})

test('fitCell, paginate and paginateByLines', () => {
  assert.equal(fitCell(100, 50, { width: 200, height: 150 }), 2)
  assert.equal(fitCell(10, 100, { width: 200, height: 150 }), 1.5)
  assert.deepEqual(paginate([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]])
  assert.deepEqual(paginate([], 4), [[]])
  assert.deepEqual(paginate([1], 0), [[1]])
  assert.deepEqual(paginateByLines([1, 1, 1, 1, 1], 2), [0, 2, 4])
  assert.deepEqual(paginateByLines([3, 1, 5, 9, 1, 1], 4), [0, 2, 3, 4])
  assert.deepEqual(paginateByLines([], 4), [])
})
