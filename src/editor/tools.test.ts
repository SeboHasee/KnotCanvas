import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dimensionsAllowed, drawLine, floodFill, matchAspect, nextColorId, safeFileName, withoutExtension } from './tools.ts'

const grid = (rows: string[]) => rows.join('').split('')
const show = (cells: string[], width: number) =>
  Array.from({ length: cells.length / width }, (_, y) => cells.slice(y * width, (y + 1) * width).join(''))

test('dimensionsAllowed enforces per-axis and total limits', () => {
  assert.equal(dimensionsAllowed(500, 500), true)
  assert.equal(dimensionsAllowed(4096, 61), true)
  assert.equal(dimensionsAllowed(4097, 1), false)
  assert.equal(dimensionsAllowed(501, 500), false)
  assert.equal(dimensionsAllowed(0, 5), false)
  assert.equal(dimensionsAllowed(1.5, 5), false)
})

test('floodFill replaces only the four-connected region', () => {
  const cells = grid(['aab', 'aba', 'baa'])
  assert.deepEqual(show(floodFill(cells, 3, 3, 0, 'c')!, 3), ['ccb', 'cba', 'baa'])
  assert.equal(floodFill(cells, 3, 3, 0, 'a'), null)
  assert.deepEqual(cells, grid(['aab', 'aba', 'baa']))
})

test('floodFill does not wrap across row edges', () => {
  const cells = grid(['ba', 'ab'])
  assert.deepEqual(show(floodFill(cells, 2, 2, 1, 'c')!, 2), ['bc', 'ab'])
})

test('drawLine connects both end points', () => {
  const cells = grid(['....', '....', '....'])
  assert.deepEqual(show(drawLine(cells, 4, { x: 0, y: 0 }, { x: 3, y: 2 }, '#')!, 4), ['#...', '.##.', '...#'])
  assert.deepEqual(show(drawLine(cells, 4, { x: 3, y: 1 }, { x: 0, y: 1 }, '#')!, 4), ['....', '####', '....'])
  assert.deepEqual(show(drawLine(cells, 4, { x: 2, y: 2 }, { x: 2, y: 2 }, '#')!, 4), ['....', '....', '..#.'])
  assert.equal(drawLine(grid(['##']), 2, { x: 0, y: 0 }, { x: 1, y: 0 }, '#'), null)
})

test('nextColorId picks the first unused sequential ID', () => {
  assert.equal(nextColorId([]), 'color-1')
  assert.equal(nextColorId(['color-1', 'color-3', 'other']), 'color-2')
})

test('safeFileName strips characters Windows rejects', () => {
  assert.equal(safeFileName('a/b:c*?"<>|\\d', 'pattern'), 'a_b_c_______d')
  assert.equal(safeFileName('', 'pattern'), 'pattern')
})

test('matchAspect keeps the width and the image proportions', () => {
  assert.deepEqual(matchAspect(800, 600, 40), { width: 40, height: 30 })
  assert.deepEqual(matchAspect(600, 800, 30), { width: 30, height: 40 })
  assert.deepEqual(matchAspect(1, 1, 0), { width: 1, height: 1 })
  assert.deepEqual(matchAspect(0, 100, 24), { width: 24, height: 24 })
})

test('matchAspect shrinks results that break a limit', () => {
  for (const [imageWidth, imageHeight, width] of [[100, 100, 4096], [1, 10_000, 48], [10_000, 1, 4096], [3000, 2000, 1000]]) {
    const result = matchAspect(imageWidth, imageHeight, width)
    assert.ok(dimensionsAllowed(result.width, result.height), `${imageWidth}×${imageHeight} at ${width}: ${JSON.stringify(result)}`)
  }
  const square = matchAspect(100, 100, 4096)
  assert.equal(square.width, square.height)
})

test('withoutExtension drops only the last extension', () => {
  assert.equal(withoutExtension('cat.photo.png'), 'cat.photo')
  assert.equal(withoutExtension('.hidden'), '.hidden')
  assert.equal(withoutExtension('plain'), 'plain')
})
