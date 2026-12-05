/**
 * Draws a chart grid on a canvas: the knots, their codes, the two kinds of
 * lines and the numbered bands. The chart PNG, the connected chart in the print
 * preview and the one-sheet print all use this, so they show the same thing.
 */
import type { ChartGrid, ChartMode } from '../engine/chart.ts'
import { MIN_LINE_CELL, minCodeCell } from '../engine/chartImage.ts'
import type { Gutter, ImageLayers, ImagePlan } from '../engine/chartImage.ts'
import { lineWeight, rulerLabels } from './rulers.ts'

export type CellRange = { column0: number; column1: number; row0: number; row1: number }
export type RulerTheme = { background: string; text: string; tick: string; edge: string }
export const PAPER_RULERS: RulerTheme = { background: '#ffffff', text: '#000000', tick: '#555555', edge: '#000000' }
export const SCREEN_RULERS: RulerTheme = { background: '#1a1a23', text: '#d6d6e3', tick: '#6c6c7d', edge: '#3b3b48' }

/** The chart at one pixel per knot. Scaled up without smoothing it is exact at any size. */
export function chartBitmap(grid: ChartGrid): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = grid.columns
  canvas.height = grid.rows
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable')
  const image = context.createImageData(grid.columns, grid.rows)
  const rgb = new Map<string, [number, number, number]>()
  for (let row = 0; row < grid.rows; row++) {
    for (let column = 0; column < grid.columns; column++) {
      const { hex } = grid.colorAt(column, row)
      let color = rgb.get(hex)
      if (!color) {
        const value = hex.length === 4 ? hex.slice(1).split('').map(part => part + part).join('') : hex.slice(1)
        color = [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)]
        rgb.set(hex, color)
      }
      image.data.set([color[0], color[1], color[2], 255], (row * grid.columns + column) * 4)
    }
  }
  context.putImageData(image, 0, 0)
  return canvas
}

export type AreaOptions = {
  /** Top-left corner of knot (0, 0) on the canvas, and the size of one knot. */
  x: number
  y: number
  cell: number
  range: CellRange
  mode: ChartMode
  knotLines: boolean
  countLines: boolean
}

/** Whether codes are drawn at this knot size. Below it a knot cannot hold a readable code. */
export function codesShown(grid: ChartGrid, mode: ChartMode, cell: number): boolean {
  return mode !== 'color' && cell >= minCodeCell(grid.codeLength)
}

/** Draw the knots in `range` with the chosen layers. Returns what was drawn, so nothing is left out unnoticed. */
export function drawChartArea(context: CanvasRenderingContext2D, grid: ChartGrid, bitmap: CanvasImageSource, options: AreaOptions) {
  const { x, y, cell, range, mode } = options
  const { column0, column1, row0, row1 } = range
  if (column1 < column0 || row1 < row0) return { codes: false, knotLines: false }
  const px = (column: number) => Math.round(x + column * cell)
  const py = (row: number) => Math.round(y + row * cell)
  const left = px(column0)
  const top = py(row0)
  const right = px(column1 + 1)
  const bottom = py(row1 + 1)
  const codes = codesShown(grid, mode, cell)
  const knotLines = options.knotLines && cell >= MIN_LINE_CELL

  if (codes && mode === 'codes') {
    context.fillStyle = '#ffffff'
    context.fillRect(left, top, right - left, bottom - top)
  } else {
    context.imageSmoothingEnabled = cell < 1
    context.drawImage(bitmap, column0, row0, column1 - column0 + 1, row1 - row0 + 1, left, top, right - left, bottom - top)
  }
  if (codes) {
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const size = Math.min(22, cell * (grid.codeLength > 1 ? .44 : .62))
    context.font = `600 ${size}px system-ui, sans-serif`
    for (let row = row0; row <= row1; row++) {
      for (let column = column0; column <= column1; column++) {
        const color = grid.colorAt(column, row)
        context.fillStyle = mode === 'codes' || color.light ? '#16161d' : '#ffffff'
        context.fillText(color.code, x + (column + .5) * cell, y + (row + .5) * cell + .5)
      }
    }
  }
  const stroke = (weights: readonly (1 | 5 | 10)[], style: string, width: number) => {
    context.strokeStyle = style
    context.lineWidth = width
    context.beginPath()
    for (let column = column0; column < column1 + 1; column++) {
      if (column + 1 === grid.columns || !weights.includes(lineWeight(column + 1))) continue
      context.moveTo(px(column + 1) + .5, top); context.lineTo(px(column + 1) + .5, bottom)
    }
    for (let row = row0; row < row1 + 1; row++) {
      if (row + 1 === grid.rows || !weights.includes(lineWeight(row + 1))) continue
      context.moveTo(left, py(row + 1) + .5); context.lineTo(right, py(row + 1) + .5)
    }
    context.stroke()
  }
  // A knot line is drawn after every knot; the counting lines replace it after every fifth and tenth only when they are on.
  const fine = mode === 'codes' && codes ? 'rgba(0,0,0,.32)' : 'rgba(0,0,0,.24)'
  if (knotLines) stroke(options.countLines ? [1] : [1, 5, 10], fine, 1)
  if (options.countLines) {
    // Each weight is drawn once its lines are far enough apart to be told from one another.
    for (const weight of [5, 10] as const) {
      if (weight * cell < 8) continue
      const strong = Math.max(1, Math.round(cell / 16))
      // A light halo under each dark line keeps it visible on dark and light knots alike.
      stroke([weight], 'rgba(255,255,255,.55)', (weight === 10 ? 2 : 1) * strong + 2)
      stroke([weight], weight === 10 ? 'rgba(0,0,0,.92)' : 'rgba(0,0,0,.6)', (weight === 10 ? 2 : 1) * strong)
    }
  }
  return { codes, knotLines }
}

export type RulerOptions = {
  x: number
  y: number
  cell: number
  range: CellRange
  /** The bands in canvas coordinates: where the canvas edge is on each side that has numbers. */
  bounds: { left: number; top: number; right: number; bottom: number }
  gutter: Gutter
  theme: RulerTheme
  fontSize: number
}

/** Numbers along the sides of the grid, with a mark for the way each knot row is worked in the maker view. */
export function drawRulers(context: CanvasRenderingContext2D, grid: ChartGrid, options: RulerOptions) {
  const { x, y, cell, range, bounds, gutter, theme, fontSize } = options
  const innerLeft = bounds.left + gutter.left
  const innerTop = bounds.top + gutter.top
  const innerRight = bounds.right - gutter.right
  const innerBottom = bounds.bottom - gutter.bottom
  context.fillStyle = theme.background
  if (gutter.top) context.fillRect(bounds.left, bounds.top, bounds.right - bounds.left, gutter.top)
  if (gutter.bottom) context.fillRect(bounds.left, innerBottom, bounds.right - bounds.left, gutter.bottom)
  if (gutter.left) context.fillRect(bounds.left, bounds.top, gutter.left, bounds.bottom - bounds.top)
  if (gutter.right) context.fillRect(innerRight, bounds.top, gutter.right, bounds.bottom - bounds.top)
  context.font = `${fontSize}px system-ui, sans-serif`
  context.textBaseline = 'middle'
  context.lineWidth = 1

  const tick = (weight: 1 | 5 | 10) => weight === 10 ? 8 : weight === 5 ? 5 : 3
  const columns = rulerLabels(1, grid.columns, cell, fontSize * 2.8).filter(number => number - 1 >= range.column0 - 2 && number - 1 <= range.column1 + 2)
  const rows = rulerLabels(1, grid.rows, cell, fontSize * 1.5).filter(number => number - 1 >= range.row0 - 2 && number - 1 <= range.row1 + 2)

  context.save()
  context.beginPath()
  context.rect(innerLeft, bounds.top, innerRight - innerLeft, bounds.bottom - bounds.top)
  context.clip()
  context.strokeStyle = theme.tick
  context.beginPath()
  for (let column = range.column0; column <= range.column1; column++) {
    const weight = lineWeight(column + 1)
    if (cell < 4 && weight === 1) continue
    const px = Math.round(x + (column + 1) * cell) + .5
    if (gutter.top) { context.moveTo(px, innerTop); context.lineTo(px, innerTop - tick(weight)) }
    if (gutter.bottom) { context.moveTo(px, innerBottom); context.lineTo(px, innerBottom + tick(weight)) }
  }
  context.stroke()
  context.fillStyle = theme.text
  context.textAlign = 'center'
  for (const number of columns) {
    // The first and the last number stay within the chart's width, so a knot narrower than its number does not push it out of the band.
    const half = context.measureText(String(number)).width / 2
    let centre = x + (number - .5) * cell
    if (number === grid.columns) centre = Math.min(centre, x + grid.columns * cell - half)
    if (number === 1) centre = Math.max(centre, x + half)
    if (gutter.top) context.fillText(String(number), centre, innerTop - 14)
    if (gutter.bottom) context.fillText(String(number), centre, innerBottom + 15)
  }
  context.restore()

  context.save()
  context.beginPath()
  context.rect(bounds.left, innerTop, bounds.right - bounds.left, innerBottom - innerTop)
  context.clip()
  context.strokeStyle = theme.tick
  context.beginPath()
  for (let row = range.row0; row <= range.row1; row++) {
    const weight = lineWeight(row + 1)
    if (cell < 4 && weight === 1) continue
    const py = Math.round(y + (row + 1) * cell) + .5
    if (gutter.left) { context.moveTo(innerLeft, py); context.lineTo(innerLeft - tick(weight), py) }
    if (gutter.right) { context.moveTo(innerRight, py); context.lineTo(innerRight + tick(weight), py) }
  }
  context.stroke()
  context.fillStyle = theme.text
  for (const number of rows) {
    // Likewise the first and the last row number stay within the chart's height.
    const half = fontSize / 2 + 1
    let py = y + (number - .5) * cell + .5
    if (number === grid.rows) py = Math.min(py, y + grid.rows * cell - half)
    if (number === 1) py = Math.max(py, y + half)
    if (gutter.left) { context.textAlign = 'right'; context.fillText(String(number), innerLeft - 12, py) }
    if (gutter.right) { context.textAlign = 'left'; context.fillText(String(number), innerRight + 12, py) }
  }
  // The way each labelled knot row is worked: an arrow on the side where it starts.
  const arrow = Math.max(2, Math.min(4, cell * .4))
  for (const number of cell >= 6 ? Array.from({ length: range.row1 - range.row0 + 1 }, (_, index) => range.row0 + index + 1) : rows) {
    const direction = grid.directionOf(number - 1)
    if (!direction) break
    const py = y + (number - .5) * cell
    const forward = direction === 'forward'
    if (forward ? !gutter.left : !gutter.right) continue
    const tip = forward ? innerLeft - 1.5 : innerRight + 1.5
    const back = forward ? tip - arrow * 1.5 : tip + arrow * 1.5
    context.beginPath()
    context.moveTo(back, py - arrow); context.lineTo(tip, py); context.lineTo(back, py + arrow)
    context.closePath()
    context.fill()
  }
  context.restore()

  // The corners stay empty, and a line separates the numbers from the knots.
  context.fillStyle = theme.background
  if (gutter.left && gutter.top) context.fillRect(bounds.left, bounds.top, gutter.left, gutter.top)
  if (gutter.right && gutter.top) context.fillRect(innerRight, bounds.top, gutter.right, gutter.top)
  if (gutter.left && gutter.bottom) context.fillRect(bounds.left, innerBottom, gutter.left, gutter.bottom)
  if (gutter.right && gutter.bottom) context.fillRect(innerRight, innerBottom, gutter.right, gutter.bottom)
  context.strokeStyle = theme.edge
  context.beginPath()
  if (gutter.left) { context.moveTo(innerLeft - .5, innerTop); context.lineTo(innerLeft - .5, innerBottom) }
  if (gutter.right) { context.moveTo(innerRight + .5, innerTop); context.lineTo(innerRight + .5, innerBottom) }
  if (gutter.top) { context.moveTo(innerLeft, innerTop - .5); context.lineTo(innerRight, innerTop - .5) }
  if (gutter.bottom) { context.moveTo(innerLeft, innerBottom + .5); context.lineTo(innerRight, innerBottom + .5) }
  context.stroke()
}

/**
 * The whole chart as a picture, numbers in bands outside the knots. `caption`
 * names the two ways of counting and is written above the numbers.
 * Layers too small to show at `plan.cell` are left out; the caller checks for that first and says so.
 */
export function renderChartImage(
  grid: ChartGrid, plan: Pick<ImagePlan, 'cell' | 'gutter' | 'width' | 'height' | 'problems'>, layers: ImageLayers, caption: string, scale = 1,
): HTMLCanvasElement {
  if (plan.problems.length > 0) throw new Error('The chart cannot be drawn at this size')
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(plan.width * scale)
  canvas.height = Math.round(plan.height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable')
  // `scale` draws the same layout with more pixels, for print.
  context.scale(scale, scale)
  const { gutter, cell } = plan
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, plan.width, plan.height)
  const range = { column0: 0, column1: grid.columns - 1, row0: 0, row1: grid.rows - 1 }
  drawChartArea(context, grid, chartBitmap(grid), { x: gutter.left, y: gutter.top, cell, range, mode: layers.mode, knotLines: layers.knotLines, countLines: layers.countLines })
  if (layers.numbers) {
    drawRulers(context, grid, {
      x: gutter.left, y: gutter.top, cell, range, gutter, theme: PAPER_RULERS, fontSize: 12,
      bounds: { left: 0, top: 0, right: plan.width, bottom: plan.height },
    })
    context.fillStyle = '#000000'
    context.font = '12px system-ui, sans-serif'
    context.textAlign = 'left'
    context.textBaseline = 'middle'
    context.fillText(caption, 6, 11, plan.width - 12)
  }
  return canvas
}
