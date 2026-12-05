/** Which positions along a numbered ruler get a label, so numbers never overlap. */

const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]

/** Smallest round interval at which labels `minGap` apart fit beside cells of `cellSize` (same unit). */
export function labelStep(cellSize: number, minGap: number): number {
  return STEPS.find(step => step * cellSize >= minGap) ?? STEPS[STEPS.length - 1]
}

/**
 * The numbers to print for positions `from`..`to` (counted from one, inclusive).
 * The first and the last position are always labelled; a regular label that
 * would crowd either of them is left out.
 */
export function rulerLabels(from: number, to: number, cellSize: number, minGap: number): number[] {
  if (to < from) return []
  const step = labelStep(cellSize, minGap)
  const labels = [from]
  for (let n = Math.ceil((from + 1) / step) * step; n < to; n += step) {
    if ((n - from) * cellSize >= minGap && (to - n) * cellSize >= minGap) labels.push(n)
  }
  if (to > from) labels.push(to)
  return labels
}

/** 10 for a line after every tenth position, 5 after every fifth, otherwise 1. `position` is counted from one. */
export function lineWeight(position: number): 1 | 5 | 10 {
  return position % 10 === 0 ? 10 : position % 5 === 0 ? 5 : 1
}
