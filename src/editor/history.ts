/**
 * Undo history stored as changes instead of copies of the whole pattern.
 * A brush stroke costs memory in proportion to the cells it touched.
 */
import type { ConstructionSettings } from '../engine/construction.ts'
import type { Pattern } from '../engine/pattern.ts'
import type { ProjectDocument } from '../engine/projectFile.ts'

export const HISTORY_LIMIT = 200
/** Approximate memory budget for all entries together. The newest entry is always kept. */
export const HISTORY_BYTE_BUDGET = 64 * 1024 * 1024

/** The cells that differ between two grids of the same size. */
export type CellChange = {
  /** Changed positions in the row-major cell array, ascending. */
  indices: Uint32Array
  /** The palette IDs that occur in this change. */
  ids: string[]
  /** For each changed position, the index into `ids` of its value before and after. */
  before: Uint32Array
  after: Uint32Array
}

/** Everything in a document except the cells. */
type Settings = { pattern: Omit<Pattern, 'cells'>; construction: ConstructionSettings }

export type HistoryEntry =
  | { kind: 'cells'; change: CellChange }
  | { kind: 'settings'; before: Settings; after: Settings }
  | { kind: 'document'; before: ProjectDocument; after: ProjectDocument }

export type History = { readonly past: readonly HistoryEntry[]; readonly future: readonly HistoryEntry[] }

export const EMPTY_HISTORY: History = Object.freeze({ past: [], future: [] })

/** Compare two cell arrays of equal length. Returns null when they hold the same values. */
export function diffCells(before: readonly string[], after: readonly string[]): CellChange | null {
  if (before.length !== after.length) throw new Error('Cell arrays differ in length')
  let count = 0
  for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) count++
  if (count === 0) return null
  const change: CellChange = {
    indices: new Uint32Array(count), ids: [], before: new Uint32Array(count), after: new Uint32Array(count),
  }
  const positions = new Map<string, number>()
  const position = (id: string) => {
    let found = positions.get(id)
    if (found === undefined) {
      found = change.ids.length
      change.ids.push(id)
      positions.set(id, found)
    }
    return found
  }
  let n = 0
  for (let i = 0; i < before.length; i++) {
    if (before[i] === after[i]) continue
    change.indices[n] = i
    change.before[n] = position(before[i])
    change.after[n] = position(after[i])
    n++
  }
  return change
}

function settingsOf(document: ProjectDocument): Settings {
  const { cells: _cells, ...pattern } = document.pattern
  return { pattern, construction: document.construction }
}

function settingsEqual(a: ProjectDocument, b: ProjectDocument): boolean {
  const p = a.pattern
  const q = b.pattern
  return a.construction === b.construction && p.id === q.id && p.name === q.name && p.width === q.width &&
    p.height === q.height && p.palette === q.palette && p.startingDirection === q.startingDirection
}

/**
 * The smallest entry that turns `before` into `after`, or null when nothing
 * changed. Palettes and construction settings are compared by identity, so an
 * edit must create new objects for what it changes, as the editor does.
 */
export function entryFor(before: ProjectDocument, after: ProjectDocument): HistoryEntry | null {
  const sameSize = before.pattern.width === after.pattern.width && before.pattern.height === after.pattern.height &&
    before.pattern.cells.length === after.pattern.cells.length
  if (!sameSize) return { kind: 'document', before, after }
  const change = before.pattern.cells === after.pattern.cells ? null : diffCells(before.pattern.cells, after.pattern.cells)
  if (settingsEqual(before, after)) return change ? { kind: 'cells', change } : null
  if (change) return { kind: 'document', before, after }
  return { kind: 'settings', before: settingsOf(before), after: settingsOf(after) }
}

/** Rough size of an entry in bytes, for the memory budget. */
export function entryCost(entry: HistoryEntry): number {
  if (entry.kind === 'cells') return entry.change.indices.length * 12 + entry.change.ids.length * 64
  if (entry.kind === 'settings') return (entry.before.pattern.palette.length + entry.after.pattern.palette.length) * 128 + 512
  return (entry.before.pattern.cells.length + entry.after.pattern.cells.length) * 8 +
    (entry.before.pattern.palette.length + entry.after.pattern.palette.length) * 128 + 512
}

function trim(past: HistoryEntry[]): HistoryEntry[] {
  let start = Math.max(0, past.length - HISTORY_LIMIT)
  let bytes = 0
  for (let i = past.length - 1; i >= start; i--) {
    bytes += entryCost(past[i])
    if (bytes > HISTORY_BYTE_BUDGET && i < past.length - 1) { start = i + 1; break }
  }
  return start === 0 ? past : past.slice(start)
}

/** Add a new step. Anything that had been undone can no longer be redone. */
export function record(history: History, entry: HistoryEntry): History {
  return { past: trim([...history.past, entry]), future: [] }
}

/**
 * Replace the newest step, for a brush stroke that is still growing. A null
 * entry removes the step, for a stroke that ended up changing nothing.
 */
export function amend(history: History, entry: HistoryEntry | null): History {
  const past = history.past.slice(0, -1)
  return { past: entry ? trim([...past, entry]) : past, future: [] }
}

function applyCells(document: ProjectDocument, change: CellChange, values: Uint32Array, expected: Uint32Array): ProjectDocument {
  const cells = document.pattern.cells.slice()
  for (let n = 0; n < change.indices.length; n++) {
    const index = change.indices[n]
    if (cells[index] !== change.ids[expected[n]]) throw new Error('History does not match the current pattern')
    cells[index] = change.ids[values[n]]
  }
  return { ...document, pattern: { ...document.pattern, cells } }
}

function apply(document: ProjectDocument, entry: HistoryEntry, direction: 'undo' | 'redo'): ProjectDocument {
  const undo = direction === 'undo'
  if (entry.kind === 'document') return undo ? entry.before : entry.after
  if (entry.kind === 'settings') {
    const target = undo ? entry.before : entry.after
    return { pattern: { ...target.pattern, cells: document.pattern.cells }, construction: target.construction }
  }
  return undo
    ? applyCells(document, entry.change, entry.change.before, entry.change.after)
    : applyCells(document, entry.change, entry.change.after, entry.change.before)
}

export type HistoryStep = { history: History; document: ProjectDocument }

/** Step back. Returns null when there is nothing to undo. */
export function undo(history: History, current: ProjectDocument): HistoryStep | null {
  const entry = history.past.at(-1)
  if (!entry) return null
  const document = apply(current, entry, 'undo')
  return { history: { past: history.past.slice(0, -1), future: [...history.future, entry] }, document }
}

/** Step forward again. Returns null when there is nothing to redo. */
export function redo(history: History, current: ProjectDocument): HistoryStep | null {
  const entry = history.future.at(-1)
  if (!entry) return null
  const document = apply(current, entry, 'redo')
  return { history: { past: [...history.past, entry], future: history.future.slice(0, -1) }, document }
}
