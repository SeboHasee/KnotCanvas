import type { Pattern } from '../engine/pattern.ts'

/** Largest side of the bitmap in pixels; larger patterns get smaller knots. */
const MAX_BITMAP_SIDE = 4096

/**
 * Paint the plain pattern onto a canvas: one square per knot and nothing else.
 * This is the picture the editor shows under its lines, numbers and marks, and
 * the picture the artwork PNG saves.
 */
export function drawPattern(canvas: HTMLCanvasElement, pattern: Pattern): boolean {
  const context = canvas.getContext('2d')
  if (!context) return false
  const size = Math.max(1, Math.min(16, Math.floor(MAX_BITMAP_SIDE / Math.max(pattern.width, pattern.height))))
  canvas.width = pattern.width * size
  canvas.height = pattern.height * size
  const palette = new Map(pattern.palette.map(color => [color.id, color.hex]))
  for (let y = 0; y < pattern.height; y++) {
    for (let x = 0; x < pattern.width; x++) {
      context.fillStyle = palette.get(pattern.cells[y * pattern.width + x]) ?? '#ffffff'
      context.fillRect(x * size, y * size, size, size)
    }
  }
  return true
}
