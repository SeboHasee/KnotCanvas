/** Pure grid-editing helpers shared by the canvas. Cells are row-major palette IDs. */

export const MAX_CELLS = 250_000
export const MAX_AXIS = 4096
export const MAX_PALETTE = 4096
export const MAX_NAME_LENGTH = 256
export const MAX_PROJECT_FILE_BYTES = 24 * 1024 * 1024

export type Point = { x: number; y: number }

/** True when the dimensions fit the editor's per-axis and total-cell limits. */
export function dimensionsAllowed(width: number, height: number): boolean {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height) &&
    width >= 1 && height >= 1 && width <= MAX_AXIS && height <= MAX_AXIS &&
    width * height <= MAX_CELLS
}

/** Replace the four-connected region containing `index`. Returns null when nothing changes. */
export function floodFill(cells: readonly string[], width: number, height: number, index: number, colorId: string): string[] | null {
  const target = cells[index]
  if (target === undefined || target === colorId) return null
  const next = cells.slice()
  const stack = [index]
  next[index] = colorId
  while (stack.length) {
    const n = stack.pop()!
    const x = n % width
    const y = Math.floor(n / width)
    const neighbors = [x > 0 ? n - 1 : -1, x + 1 < width ? n + 1 : -1, y > 0 ? n - width : -1, y + 1 < height ? n + width : -1]
    for (const neighbor of neighbors) {
      if (neighbor >= 0 && next[neighbor] === target) { next[neighbor] = colorId; stack.push(neighbor) }
    }
  }
  return next
}

/** Paint a one-cell-wide line between two in-bounds cells. Returns null when nothing changes. */
export function drawLine(cells: readonly string[], width: number, from: Point, to: Point, colorId: string): string[] | null {
  const next = cells.slice()
  let changed = false
  let { x, y } = from
  const dx = Math.abs(to.x - x)
  const dy = Math.abs(to.y - y)
  const sx = x < to.x ? 1 : -1
  const sy = y < to.y ? 1 : -1
  let error = dx - dy
  while (true) {
    const index = y * width + x
    if (next[index] !== colorId) { next[index] = colorId; changed = true }
    if (x === to.x && y === to.y) break
    const twice = 2 * error
    if (twice > -dy) { error -= dy; x += sx }
    if (twice < dx) { error += dx; y += sy }
  }
  return changed ? next : null
}

/** First unused short sequential palette ID of the form `color-N`. */
export function nextColorId(existing: Iterable<string>): string {
  const ids = new Set(existing)
  let number = 1
  while (ids.has(`color-${number}`)) number++
  return `color-${number}`
}

/** Make a pattern name safe to use as a Windows file name. */
export function safeFileName(name: string, fallback: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_') || fallback
}

/**
 * Pattern dimensions with the image's proportions: keeps `width` when it can,
 * otherwise shrinks both sides until they fit the editor's limits.
 */
export function matchAspect(imageWidth: number, imageHeight: number, width: number): { width: number; height: number } {
  let w = Math.min(MAX_AXIS, Math.max(1, Math.round(Number.isFinite(width) ? width : 1)))
  if (!(imageWidth > 0) || !(imageHeight > 0)) return { width: w, height: w }
  let h = Math.max(1, Math.round(w * imageHeight / imageWidth))
  if (!dimensionsAllowed(w, h)) {
    const scale = Math.min(MAX_AXIS / h, MAX_AXIS / w, Math.sqrt(MAX_CELLS / (w * h)))
    w = Math.max(1, Math.floor(w * scale))
    h = Math.max(1, Math.floor(h * scale))
  }
  return { width: Math.min(w, MAX_AXIS), height: Math.min(h, MAX_AXIS) }
}

/** A file name without its last extension, for naming a converted pattern. */
export function withoutExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}
