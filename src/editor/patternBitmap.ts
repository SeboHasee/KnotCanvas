import type { Pattern } from '../engine/pattern.ts'

/** Largest side of the bitmap in pixels; larger patterns get smaller knots. */
const MAX_BITMAP_SIDE = 4096

/**
 * Paint the plain pattern onto a canvas: one square per knot and, optionally, a
 * light line around each knot. This is the picture the editor shows under its
 * numbers and marks, and, without the lines, the picture the artwork PNG saves.
 */
export function drawPattern(canvas: HTMLCanvasElement, pattern: Pattern, knotLines: boolean): boolean {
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
  if (knotLines && size >= 4) {
    context.strokeStyle = 'rgba(0,0,0,.2)'
    context.lineWidth = 1
    context.beginPath()
    for (let x = 0; x <= pattern.width; x++) { context.moveTo(x * size + .5, 0); context.lineTo(x * size + .5, canvas.height) }
    for (let y = 0; y <= pattern.height; y++) { context.moveTo(0, y * size + .5); context.lineTo(canvas.width, y * size + .5) }
    context.stroke()
  }
  return true
}
