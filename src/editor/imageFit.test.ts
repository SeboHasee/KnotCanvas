import { test } from 'node:test'
import assert from 'node:assert/strict'
import { placeImage, resolutionFor, workingScale } from './imageFit.ts'
import { dimensionsAllowed } from './tools.ts'

test('resolutionFor follows the image proportions from either side', () => {
  assert.deepEqual(resolutionFor(2000, 1125, { width: 77 }), { width: 77, height: 43 })
  assert.deepEqual(resolutionFor(2000, 1125, { height: 18 }), { width: 32, height: 18 })
  assert.deepEqual(resolutionFor(600, 800, { height: 40 }), { width: 30, height: 40 })
})

test('resolutionFor stays inside the editor limits', () => {
  for (const side of [{ width: 4096 }, { height: 4096 }, { width: 900 }, { height: 900 }]) {
    const size = resolutionFor(1600, 900, side)
    assert.ok(dimensionsAllowed(size.width, size.height), JSON.stringify(size))
  }
})

test('workingScale samples several pixels per knot without an oversized surface', () => {
  assert.equal(workingScale(32, 18), 8)
  assert.equal(workingScale(200, 112), 6)
  assert.equal(workingScale(500, 500), 2)
  assert.equal(workingScale(4096, 61), 2)
  assert.equal(workingScale(2000, 125), 2)
  assert.equal(workingScale(1000, 250), 2)
  assert.equal(workingScale(4096, 60), 2)
})

test('placeImage crops, letterboxes or stretches', () => {
  const surface = { width: 100, height: 100 }
  assert.deepEqual(placeImage(200, 100, surface, 'stretch'), { x: 0, y: 0, width: 100, height: 100 })
  assert.deepEqual(placeImage(200, 100, surface, 'fit'), { x: 0, y: 25, width: 100, height: 50 })
  assert.deepEqual(placeImage(200, 100, surface, 'fill'), { x: -50, y: 0, width: 200, height: 100 })
  assert.deepEqual(placeImage(100, 200, surface, 'fill'), { x: 0, y: -50, width: 100, height: 200 })
})
