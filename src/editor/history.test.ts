import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_CONSTRUCTION } from '../engine/construction.ts'
import type { Pattern } from '../engine/pattern.ts'
import type { ProjectDocument } from '../engine/projectFile.ts'
import {
  EMPTY_HISTORY, HISTORY_BYTE_BUDGET, HISTORY_LIMIT, amend, diffCells, entryCost, entryFor, record, redo, undo,
} from './history.ts'
import type { History } from './history.ts'

const palette = [{ id: 'a', name: 'A', hex: '#000000' }, { id: 'b', name: 'B', hex: '#ffffff' }, { id: 'c', name: 'C', hex: '#ff0000' }]

function doc(rows: string[], change: Partial<Pattern> = {}): ProjectDocument {
  const pattern: Pattern = {
    id: 'p', name: 'Test', width: rows[0].length, height: rows.length, cells: rows.join('').split(''),
    palette, startingDirection: 'forward', ...change,
  }
  return { pattern, construction: DEFAULT_CONSTRUCTION }
}

const withCells = (document: ProjectDocument, rows: string[]): ProjectDocument =>
  ({ ...document, pattern: { ...document.pattern, cells: rows.join('').split('') } })

/** Apply a sequence of documents as edits, returning the history and the final document. */
function edit(documents: ProjectDocument[]): { history: History; current: ProjectDocument } {
  let history = EMPTY_HISTORY
  for (let i = 1; i < documents.length; i++) history = record(history, entryFor(documents[i - 1], documents[i])!)
  return { history, current: documents.at(-1)! }
}

test('diffCells records only the changed positions and their values', () => {
  const change = diffCells('aaabbb'.split(''), 'acabba'.split(''))!
  assert.deepEqual([...change.indices], [1, 5])
  assert.deepEqual([...change.before].map(n => change.ids[n]), ['a', 'b'])
  assert.deepEqual([...change.after].map(n => change.ids[n]), ['c', 'a'])
  assert.equal(diffCells(['a', 'b'], ['a', 'b']), null)
  assert.throws(() => diffCells(['a'], ['a', 'b']), /length/)
})

test('entryFor picks the smallest kind of entry', () => {
  const start = doc(['aa', 'bb'])
  assert.equal(entryFor(start, start), null)
  assert.equal(entryFor(start, withCells(start, ['aa', 'bb'])), null, 'equal cells in a new array are no change')
  assert.equal(entryFor(start, withCells(start, ['ca', 'bb']))!.kind, 'cells')

  const renamed = { ...start, pattern: { ...start.pattern, name: 'Other' } }
  const settings = entryFor(start, renamed)!
  assert.equal(settings.kind, 'settings')
  assert.equal('cells' in (settings as Extract<typeof settings, { kind: 'settings' }>).before.pattern, false, 'a settings entry holds no cells')
  assert.equal(entryFor(start, { ...start, construction: { ...DEFAULT_CONSTRUCTION, buildFrom: 'end' } })!.kind, 'settings')

  assert.equal(entryFor(start, doc(['aaa', 'bbb']))!.kind, 'document', 'a resize replaces the document')
  assert.equal(entryFor(start, doc(['bb', 'aa'], { name: 'Other' }))!.kind, 'document', 'cells and settings together')
})

test('undo and redo walk through cell, settings and document edits', () => {
  const first = doc(['aaa', 'aaa'])
  const painted = withCells(first, ['aba', 'aca'])
  const renamed = { ...painted, pattern: { ...painted.pattern, name: 'Renamed' } }
  const turned = { ...renamed, construction: { ...DEFAULT_CONSTRUCTION, baseStringAxis: 'rows' as const } }
  const replaced = doc(['cc'], { id: 'q' })
  const steps = [first, painted, renamed, turned, replaced]
  let { history, current } = edit(steps)

  for (let i = steps.length - 2; i >= 0; i--) {
    const step = undo(history, current)!
    ;({ history, document: current } = step)
    assert.deepEqual(current, steps[i], `undo to step ${i}`)
  }
  assert.equal(undo(history, current), null)
  assert.equal(history.future.length, 4)

  for (let i = 1; i < steps.length; i++) {
    const step = redo(history, current)!
    ;({ history, document: current } = step)
    assert.deepEqual(current, steps[i], `redo to step ${i}`)
  }
  assert.equal(redo(history, current), null)
})

test('undo does not modify the document it is given', () => {
  const first = doc(['aa'])
  const painted = withCells(first, ['ab'])
  const { history } = edit([first, painted])
  const before = structuredClone(painted)
  undo(history, painted)
  assert.deepEqual(painted, before)
})

test('a settings step keeps cells painted after it was recorded', () => {
  // rename, then paint, then undo both: the rename must not bring old cells back.
  const first = doc(['aa'])
  const renamed = { ...first, pattern: { ...first.pattern, name: 'Renamed' } }
  const painted = withCells(renamed, ['ab'])
  let { history, current } = edit([first, renamed, painted])
  ;({ history, document: current } = undo(history, current)!)
  assert.deepEqual(current, renamed)
  ;({ history, document: current } = redo(history, current)!)
  ;({ history, document: current } = undo(history, current)!)
  ;({ history, document: current } = undo(history, current)!)
  assert.deepEqual(current, first)
})

test('a new edit discards what was undone', () => {
  const first = doc(['aa'])
  const second = withCells(first, ['ab'])
  let { history, current } = edit([first, second])
  ;({ history, document: current } = undo(history, current)!)
  history = record(history, entryFor(current, withCells(current, ['ca']))!)
  assert.equal(history.future.length, 0)
  assert.equal(history.past.length, 1)
})

test('amend grows one stroke into a single step', () => {
  const base = doc(['aaaa'])
  const sample1 = withCells(base, ['baaa'])
  const sample2 = withCells(base, ['bbaa'])
  const sample3 = withCells(base, ['bbba'])
  let history = record(EMPTY_HISTORY, entryFor(base, sample1)!)
  history = amend(history, entryFor(base, sample2))
  history = amend(history, entryFor(base, sample3))
  assert.equal(history.past.length, 1)
  const step = undo(history, sample3)!
  assert.deepEqual(step.document, base)
  assert.deepEqual(redo(step.history, step.document)!.document, sample3)

  assert.equal(amend(history, null).past.length, 0, 'a stroke that changed nothing leaves no step')
})

test('applying a step to a pattern it was not made for is refused', () => {
  const first = doc(['aa'])
  const { history } = edit([first, withCells(first, ['ab'])])
  assert.throws(() => undo(history, withCells(first, ['ac'])), /does not match/)
})

test('history is bounded by step count', () => {
  let history = EMPTY_HISTORY
  let current = doc(['aa'])
  for (let i = 0; i < HISTORY_LIMIT + 25; i++) {
    const next = withCells(current, [i % 2 ? 'aa' : 'ab'])
    history = record(history, entryFor(current, next)!)
    current = next
  }
  assert.equal(history.past.length, HISTORY_LIMIT)
  // The steps that remain still undo correctly.
  for (let i = 0; i < HISTORY_LIMIT; i++) ({ history, document: current } = undo(history, current)!)
  assert.deepEqual(current.pattern.cells, ['a', 'b'])
})

test('history is bounded by memory and always keeps the newest step', () => {
  const size = 250_000
  // Each document differs from the last in both cells and settings, like a newly opened project.
  const whole = (number: number): ProjectDocument => ({
    pattern: {
      id: `p${number}`, name: 'P', width: 500, height: 500, cells: Array<string>(size).fill(number % 2 ? 'b' : 'a'),
      palette, startingDirection: 'forward',
    },
    construction: DEFAULT_CONSTRUCTION,
  })
  let history = EMPTY_HISTORY
  let current = whole(0)
  const cost = entryCost(entryFor(current, whole(1))!)
  const fits = Math.floor(HISTORY_BYTE_BUDGET / cost)
  assert.ok(fits >= 1 && fits < HISTORY_LIMIT, 'the test needs entries big enough to hit the budget first')
  for (let i = 1; i <= fits + 5; i++) {
    const next = whole(i)
    history = record(history, entryFor(current, next)!)
    current = next
  }
  assert.equal(history.past.length, fits)
  assert.equal(undo(history, current)!.document.pattern.id, `p${fits + 4}`)

  // A full-canvas fill is far cheaper than a document copy.
  const filled = { ...current, pattern: { ...current.pattern, cells: Array<string>(size).fill('c') } }
  assert.ok(entryCost(entryFor(current, filled)!) < cost)
})
