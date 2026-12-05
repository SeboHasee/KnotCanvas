import { test } from 'node:test'
import assert from 'node:assert/strict'
import { labelStep, lineWeight, rulerLabels } from './rulers.ts'

test('labelStep widens the interval as cells shrink', () => {
  assert.equal(labelStep(32, 28), 1)
  assert.equal(labelStep(16, 28), 2)
  assert.equal(labelStep(8, 28), 5)
  assert.equal(labelStep(4, 28), 10)
  assert.equal(labelStep(1, 28), 50)
  assert.equal(labelStep(0.001, 28), 5000)
})

test('rulerLabels always identifies the first and last position without crowding', () => {
  assert.deepEqual(rulerLabels(1, 6, 32, 28), [1, 2, 3, 4, 5, 6])
  assert.deepEqual(rulerLabels(1, 43, 4, 28), [1, 10, 20, 30, 43])
  assert.deepEqual(rulerLabels(1, 77, 8, 28), [1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 77])
  assert.deepEqual(rulerLabels(31, 62, 5, 9), [31, 34, 36, 38, 40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60, 62])
  assert.deepEqual(rulerLabels(5, 5, 4, 28), [5])
  assert.deepEqual(rulerLabels(5, 4, 4, 28), [])
  for (const [count, cell] of [[4096, 1], [250, 3], [12, 40], [2, 2]]) {
    const labels = rulerLabels(1, count, cell, 28)
    assert.equal(labels[0], 1)
    assert.equal(labels.at(-1), count)
    for (let i = 1; i < labels.length; i++) assert.ok((labels[i] - labels[i - 1]) * cell >= Math.min(28, (count - 1) * cell), `${count} ${cell}`)
  }
})

test('lineWeight marks every fifth and tenth position', () => {
  assert.deepEqual([1, 4, 5, 9, 10, 15, 20].map(lineWeight), [1, 1, 5, 1, 10, 5, 10])
})
