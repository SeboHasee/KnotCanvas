import type { Chart } from '../engine/chart'
import { lineWeight, rulerLabels } from '../editor/rulers'
import type { ChartMode } from '../engine/chart'
import { MIN_LINE_CELL } from '../engine/chartImage'

/** Width of the row-number band and height of the column-number band, in CSS pixels. */
export const RULER = { left: 38, top: 22 } as const
/** Codes are drawn in cells at least this large; smaller cells cannot hold a readable letter. */
export const MIN_CODE_CELL = 11
const LABEL_GAP = 30

export type OverlayView = {
  /** Size of the overlay in CSS pixels. */
  width: number
  height: number
  /** The scrolling viewport inside the overlay. */
  viewport: { x: number; y: number; width: number; height: number }
  /** Top-left corner of the pattern inside the overlay, and the size of one knot. */
  originX: number
  originY: number
  cell: number
  columns: number
  rows: number
}

export type OverlayOptions = {
  chart: Chart
  mode: ChartMode
  /** A fine line around every knot. */
  showKnotLines: boolean
  /** A stronger line after every fifth knot and a heavier one after every tenth. */
  showCountLines: boolean
  showNumbers: boolean
  /** Knot row being followed, from zero. */
  activeRow: number | null
  /** Design cell under the pointer, from one. */
  cursor: { x: number; y: number } | null
}

/** The design cells of one knot row, as a rectangle in design coordinates (inclusive). */
function rowBand(chart: Chart, row: number) {
  const first = chart.designCell(row, 0)
  const last = chart.designCell(row, chart.baseStrings - 1)
  return { x0: Math.min(first.x, last.x), x1: Math.max(first.x, last.x), y0: Math.min(first.y, last.y), y1: Math.max(first.y, last.y) }
}

/**
 * Draw everything that lies over the pattern without being part of it: codes,
 * the line around each knot, the lines after every fifth and tenth knot, the followed row and the numbered
 * rulers. Only the visible knots are drawn, so the cost does not grow with the pattern.
 */
export function drawOverlay(context: CanvasRenderingContext2D, view: OverlayView, options: OverlayOptions) {
  const { chart, mode, showKnotLines, showCountLines, showNumbers, activeRow, cursor } = options
  const { viewport, originX, originY, cell, columns, rows } = view
  context.clearRect(0, 0, view.width, view.height)

  const x0 = Math.max(0, Math.floor((viewport.x - originX) / cell))
  const x1 = Math.min(columns - 1, Math.floor((viewport.x + viewport.width - originX) / cell))
  const y0 = Math.max(0, Math.floor((viewport.y - originY) / cell))
  const y1 = Math.min(rows - 1, Math.floor((viewport.y + viewport.height - originY) / cell))
  const left = originX + x0 * cell
  const top = originY + y0 * cell
  const right = originX + (x1 + 1) * cell
  const bottom = originY + (y1 + 1) * cell
  const visible = x1 >= x0 && y1 >= y0

  context.save()
  context.beginPath()
  context.rect(viewport.x, viewport.y, viewport.width, viewport.height)
  context.clip()

  if (visible) {
    const codes = mode !== 'color' && cell >= MIN_CODE_CELL
    if (codes && mode === 'codes') {
      // Black-and-white chart: the colours are covered and only the codes identify the knots.
      context.fillStyle = '#ffffff'
      context.fillRect(left, top, right - left, bottom - top)
    }
    // A fine line around every knot, drawn here at the size shown so it is as sharp on a large pattern as on a small one.
    if (showKnotLines && cell >= MIN_LINE_CELL) {
      context.strokeStyle = codes && mode === 'codes' ? 'rgba(0,0,0,.28)' : 'rgba(0,0,0,.2)'
      context.lineWidth = 1
      context.beginPath()
      for (let x = x0; x <= x1 + 1; x++) { context.moveTo(Math.round(originX + x * cell) + .5, top); context.lineTo(Math.round(originX + x * cell) + .5, bottom) }
      for (let y = y0; y <= y1 + 1; y++) { context.moveTo(left, Math.round(originY + y * cell) + .5); context.lineTo(right, Math.round(originY + y * cell) + .5) }
      context.stroke()
    }
    if (codes) {
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const color = chart.colorAtDesign(x, y)
          context.fillStyle = mode === 'codes' || color.light ? '#16161d' : '#ffffff'
          const size = Math.min(15, cell * (color.code.length > 1 ? .46 : .62))
          context.font = `600 ${size}px system-ui, sans-serif`
          context.fillText(color.code, originX + (x + .5) * cell, originY + (y + .5) * cell + .5)
        }
      }
    }

    if (showCountLines && cell >= 3) {
      // A light halo under each dark line keeps it visible on dark and light knots alike.
      for (const weight of [5, 10] as const) {
        for (const [style, lineWidth] of [['rgba(255,255,255,.5)', weight === 10 ? 3.5 : 2.5], [weight === 10 ? 'rgba(0,0,0,.9)' : 'rgba(0,0,0,.55)', weight === 10 ? 1.5 : 1]] as const) {
          context.strokeStyle = style
          context.lineWidth = lineWidth
          context.beginPath()
          for (let x = x0; x <= x1; x++) {
            if (lineWeight(x + 1) !== weight || x + 1 === columns) continue
            const px = Math.round(originX + (x + 1) * cell) + .5
            context.moveTo(px, top); context.lineTo(px, bottom)
          }
          for (let y = y0; y <= y1; y++) {
            if (lineWeight(y + 1) !== weight || y + 1 === rows) continue
            const py = Math.round(originY + (y + 1) * cell) + .5
            context.moveTo(left, py); context.lineTo(right, py)
          }
          context.stroke()
        }
      }
    }

    if (activeRow !== null) {
      const band = rowBand(chart, activeRow)
      const bx = originX + band.x0 * cell
      const by = originY + band.y0 * cell
      const bw = (band.x1 - band.x0 + 1) * cell
      const bh = (band.y1 - band.y0 + 1) * cell
      // Dim every knot outside the followed row.
      context.fillStyle = 'rgba(20,20,27,.5)'
      context.beginPath()
      context.rect(originX, originY, columns * cell, rows * cell)
      context.rect(bx, by, bw, bh)
      context.fill('evenodd')
      context.strokeStyle = '#ffd166'
      context.lineWidth = 2
      context.strokeRect(bx, by, bw, bh)
      // A marker on the knot the row starts with.
      const start = chart.designCell(activeRow, chart.directionOf(activeRow) === 'forward' ? 0 : chart.baseStrings - 1)
      context.fillStyle = '#ffd166'
      context.beginPath()
      context.arc(originX + (start.x + .5) * cell, originY + (start.y + .5) * cell, Math.max(3, Math.min(7, cell * .3)), 0, Math.PI * 2)
      context.fill()
      context.strokeStyle = '#16161d'
      context.lineWidth = 1
      context.stroke()
    }
  }
  context.restore()

  if (!showNumbers) return
  const band = activeRow === null ? null : rowBand(chart, activeRow)
  context.fillStyle = '#1a1a23'
  context.fillRect(0, 0, view.width, RULER.top)
  context.fillRect(0, 0, RULER.left, view.height)
  context.font = '11px system-ui, sans-serif'
  context.textBaseline = 'middle'

  // Column numbers along the top.
  context.save()
  context.beginPath()
  context.rect(RULER.left, 0, view.width - RULER.left, RULER.top)
  context.clip()
  if (visible) {
    if (band && !chart.rowsAlongDesignRows) {
      context.fillStyle = 'rgba(255,209,102,.35)'
      context.fillRect(originX + band.x0 * cell, 0, cell, RULER.top)
    }
    if (cursor) {
      context.fillStyle = 'rgba(166,138,251,.45)'
      context.fillRect(originX + (cursor.x - 1) * cell, 0, cell, RULER.top)
    }
    context.strokeStyle = '#6c6c7d'
    context.lineWidth = 1
    context.beginPath()
    for (let x = x0; x <= x1; x++) {
      const weight = lineWeight(x + 1)
      if (cell < 4 && weight === 1) continue
      const px = Math.round(originX + (x + 1) * cell) + .5
      context.moveTo(px, RULER.top); context.lineTo(px, RULER.top - (weight === 10 ? 9 : weight === 5 ? 6 : 3))
    }
    context.stroke()
    context.fillStyle = '#d6d6e3'
    context.textAlign = 'center'
    for (const n of rulerLabels(1, columns, cell, LABEL_GAP)) {
      if (n - 1 < x0 - 2 || n - 1 > x1 + 2) continue
      context.fillText(String(n), originX + (n - .5) * cell, 8)
    }
  }
  context.restore()

  // Row numbers down the left.
  context.save()
  context.beginPath()
  context.rect(0, RULER.top, RULER.left, view.height - RULER.top)
  context.clip()
  if (visible) {
    if (band && chart.rowsAlongDesignRows) {
      context.fillStyle = 'rgba(255,209,102,.35)'
      context.fillRect(0, originY + band.y0 * cell, RULER.left, cell)
    }
    if (cursor) {
      context.fillStyle = 'rgba(166,138,251,.45)'
      context.fillRect(0, originY + (cursor.y - 1) * cell, RULER.left, cell)
    }
    context.strokeStyle = '#6c6c7d'
    context.lineWidth = 1
    context.beginPath()
    for (let y = y0; y <= y1; y++) {
      const weight = lineWeight(y + 1)
      if (cell < 4 && weight === 1) continue
      const py = Math.round(originY + (y + 1) * cell) + .5
      context.moveTo(RULER.left, py); context.lineTo(RULER.left - (weight === 10 ? 9 : weight === 5 ? 6 : 3), py)
    }
    context.stroke()
    context.fillStyle = '#d6d6e3'
    context.textAlign = 'right'
    for (const n of rulerLabels(1, rows, cell, 16)) {
      if (n - 1 < y0 - 2 || n - 1 > y1 + 2) continue
      context.fillText(String(n), RULER.left - 11, originY + (n - .5) * cell + .5)
    }
  }
  context.restore()

  context.fillStyle = '#1a1a23'
  context.fillRect(0, 0, RULER.left, RULER.top)
  context.strokeStyle = '#3b3b48'
  context.lineWidth = 1
  context.beginPath()
  context.moveTo(RULER.left - .5, 0); context.lineTo(RULER.left - .5, view.height)
  context.moveTo(0, RULER.top - .5); context.lineTo(view.width, RULER.top - .5)
  context.stroke()
}
