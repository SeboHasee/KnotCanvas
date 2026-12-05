import { test } from 'node:test'
import assert from 'node:assert/strict'
import { IMAGE_LIMITS, imageGutter, minCodeCell, planChartImage, type ImageLayers } from './chartImage.ts'

const layers = (change: Partial<ImageLayers> = {}): ImageLayers => ({ numbers: true, knotLines: true, countLines: false, mode: 'color', ...change })

test('numbers get bands outside the knots and none when switched off', () => {
  const numbered = planChartImage(40, 30, 1, layers(), 20)
  assert.deepEqual(numbered.problems, [])
  assert.ok(numbered.gutter.left > 0 && numbered.gutter.top > 0 && numbered.gutter.right > 0 && numbered.gutter.bottom > 0)
  assert.equal(numbered.width, 40 * 20 + numbered.gutter.left + numbered.gutter.right)
  assert.equal(numbered.height, 30 * 20 + numbered.gutter.top + numbered.gutter.bottom)
  const plain = planChartImage(40, 30, 1, layers({ numbers: false }), 20)
  assert.deepEqual(plain.gutter, { left: 0, top: 0, right: 0, bottom: 0 })
  assert.deepEqual([plain.width, plain.height], [800, 600])
  assert.ok(imageGutter(4096, true).left > imageGutter(9, true).left)
})

test('a picture over the limits is reported, never cropped or thinned out', () => {
  const wide = planChartImage(4096, 61, 1, layers(), 20)
  assert.deepEqual(wide.problems, ['tooLarge'])
  assert.ok(wide.maxCell >= 1 && wide.maxCell < 20)
  const atMax = planChartImage(4096, 61, 1, layers({ knotLines: false }), wide.maxCell)
  assert.deepEqual(atMax.problems, [])
  assert.ok(atMax.width <= IMAGE_LIMITS.side && atMax.width * atMax.height <= IMAGE_LIMITS.area)
  const square = planChartImage(500, 500, 2, layers({ mode: 'colorCodes' }), 64)
  assert.ok(square.problems.includes('tooLarge'))
  assert.ok(square.maxCell * 500 <= Math.sqrt(IMAGE_LIMITS.area))
})

test('codes and knot lines need knots large enough to show them', () => {
  assert.deepEqual(planChartImage(20, 20, 1, layers({ mode: 'codes' }), 8).problems, ['codesTooSmall'])
  assert.deepEqual(planChartImage(20, 20, 1, layers({ mode: 'colorCodes' }), minCodeCell(1)).problems, [])
  assert.deepEqual(planChartImage(20, 20, 2, layers({ mode: 'colorCodes' }), minCodeCell(1)).problems, ['codesTooSmall'])
  assert.deepEqual(planChartImage(20, 20, 1, layers(), 2).problems, ['linesTooSmall'])
  assert.deepEqual(planChartImage(20, 20, 1, layers({ knotLines: false, countLines: true }), 2).problems, [])
  assert.deepEqual(planChartImage(20, 20, 1, layers({ knotLines: false, countLines: true }), 1).problems, ['linesTooSmall'])
  assert.equal(planChartImage(20, 20, 2, layers({ mode: 'codes' }), 30).minCell, minCodeCell(2))
  // 4,096 knots wide cannot hold readable codes in a bitmap: both problems are reported.
  const huge = planChartImage(4096, 61, 1, layers({ mode: 'colorCodes' }), minCodeCell(1))
  assert.deepEqual(huge.problems, ['tooLarge'])
  assert.ok(huge.maxCell < huge.minCell)
})
