import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_VIEW, parseChartPlace, parseViewPrefs } from './viewPrefs.ts'

test('the editor starts with knot lines and numbers, without counting lines', () => {
  assert.deepEqual(DEFAULT_VIEW, { knotLines: true, countLines: false, numbers: true, mode: 'color' })
  assert.deepEqual(parseViewPrefs(null), DEFAULT_VIEW)
})

test('stored choices are read back independently of each other', () => {
  for (const knotLines of [true, false]) {
    for (const countLines of [true, false]) {
      for (const numbers of [true, false]) {
        const prefs = { knotLines, countLines, numbers, mode: 'codes' as const }
        assert.deepEqual(parseViewPrefs(JSON.stringify(prefs)), prefs)
      }
    }
  }
})

test('unreadable or partial choices fall back per choice', () => {
  assert.deepEqual(parseViewPrefs('not json'), DEFAULT_VIEW)
  assert.deepEqual(parseViewPrefs('[1]'), DEFAULT_VIEW)
  assert.deepEqual(parseViewPrefs('{"countLines":true,"knotLines":"yes","mode":"rainbow"}'), { ...DEFAULT_VIEW, countLines: true })
})

test('a stored chart place is used only for the chart it belongs to', () => {
  const place = { cell: 20, x: 340, y: 1200.5, fitted: false }
  const text = JSON.stringify({ key: 'p1|12|300', ...place })
  assert.deepEqual(parseChartPlace(text, 'p1|12|300'), place)
  assert.equal(parseChartPlace(text, 'p1|300|12'), null)
  assert.equal(parseChartPlace(null, 'p1|12|300'), null)
  assert.equal(parseChartPlace('not json', 'p1|12|300'), null)
  for (const broken of [{ cell: 0 }, { cell: -4 }, { x: null }, { y: 'far' }, { fitted: 1 }]) {
    assert.equal(parseChartPlace(JSON.stringify({ key: 'k', ...place, ...broken }), 'k'), null)
  }
})
