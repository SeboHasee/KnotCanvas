import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_VIEW, parseViewPrefs } from './viewPrefs.ts'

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
