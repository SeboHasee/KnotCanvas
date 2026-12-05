import type { ChartMode } from '../engine/chart.ts'

/** How the editor shows the pattern. These are viewing choices; they are not part of the project. */
export type ViewPrefs = {
  /** A fine line around every knot. */
  knotLines: boolean
  /** A stronger line after every fifth knot and a heavier one after every tenth. */
  countLines: boolean
  /** Numbered rulers along the edges. */
  numbers: boolean
  mode: ChartMode
}

export const DEFAULT_VIEW: ViewPrefs = { knotLines: true, countLines: false, numbers: true, mode: 'color' }

/** Read stored choices. Anything missing or unreadable falls back to the default for that choice. */
export function parseViewPrefs(text: string | null): ViewPrefs {
  let value: unknown = null
  try { value = text ? JSON.parse(text) : null } catch { value = null }
  const stored = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
  const flag = (name: 'knotLines' | 'countLines' | 'numbers') => typeof stored[name] === 'boolean' ? stored[name] : DEFAULT_VIEW[name]
  const mode = stored.mode === 'color' || stored.mode === 'colorCodes' || stored.mode === 'codes' ? stored.mode : DEFAULT_VIEW.mode
  return { knotLines: flag('knotLines'), countLines: flag('countLines'), numbers: flag('numbers'), mode }
}

/** Where the connected chart was last looked at: knot size in pixels and the chart position at the top-left of the view. */
export type ChartPlace = { cell: number; x: number; y: number; fitted: boolean }

/** The stored place, if it belongs to the chart identified by `key`. Anything else gives null, and the chart opens fitted. */
export function parseChartPlace(text: string | null, key: string): ChartPlace | null {
  let value: unknown = null
  try { value = text ? JSON.parse(text) : null } catch { value = null }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { key: storedKey, cell, x, y, fitted } = value as Record<string, unknown>
  if (storedKey !== key || typeof fitted !== 'boolean') return null
  if (typeof cell !== 'number' || typeof x !== 'number' || typeof y !== 'number' || !(cell > 0) || ![cell, x, y].every(Number.isFinite)) return null
  return { cell, x, y, fitted }
}
