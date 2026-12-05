import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent, PointerEvent } from 'react'
import type { ChartGrid, ChartMode } from '../engine/chart'
import { SCREEN_RULERS, chartBitmap, codesShown, drawChartArea, drawRulers } from '../editor/chartCanvas'
import type { ChartPlace as Place } from '../editor/viewPrefs'
import { t } from '../i18n'

const MAX_CELL = 64
/** Knot size a jump to a row zooms in to, when the chart is shown smaller: large enough to read a code. */
const READABLE_CELL = 20
const GUTTER_TOP = 24

// Where each chart was last looked at, so reopening it returns to the work and not to the overview.
const places = new Map<string, Place>()

type Props = {
  grid: ChartGrid
  mode: ChartMode
  knotLines: boolean
  countLines: boolean
  /** Identifies the chart whose place is remembered. */
  memoryKey: string
  /** The place kept from an earlier run of the application, and where to keep the current one. */
  savedPlace?: (key: string) => Place | null
  onPlace?: (key: string, place: Place) => void
}

/**
 * The whole chart as one connected drawing that can be zoomed from the overall
 * shape down to a single knot and panned. The numbers stay at the edges while
 * the chart moves under them. Only the knots in view are drawn.
 */
export function ChartViewer({ grid, mode, knotLines, countLines, memoryKey, savedPlace, onPlace }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [first] = useState<Place>(() => places.get(memoryKey) ?? savedPlace?.(memoryKey) ?? { cell: 1, x: 0, y: 0, fitted: true })
  const place = useRef<Place>(first)
  const keep = useRef(0)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const frame = useRef(0)
  const [shown, setShown] = useState({ cell: first.cell, fitted: first.fitted })
  const [hover, setHover] = useState<{ column: number; row: number } | null>(null)
  const [marked, setMarked] = useState<number | null>(null)
  const [rowText, setRowText] = useState('')
  const bitmap = useMemo(() => chartBitmap(grid), [grid])
  const gutterLeft = String(grid.rows).length * 8 + 26

  const viewport = useCallback(() => {
    const wrap = wrapRef.current
    return { width: Math.max(1, (wrap?.clientWidth ?? 1) - gutterLeft), height: Math.max(1, (wrap?.clientHeight ?? 1) - GUTTER_TOP) }
  }, [gutterLeft])
  const fitCell = useCallback(() => {
    const view = viewport()
    return Math.min(MAX_CELL, (view.width - 16) / grid.columns, (view.height - 16) / grid.rows)
  }, [grid.columns, grid.rows, viewport])

  const draw = useCallback(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    const width = wrap.clientWidth
    const height = wrap.clientHeight
    const ratio = window.devicePixelRatio || 1
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
    }
    const context = canvas.getContext('2d')
    if (!context) return
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.fillStyle = '#2a2a33'
    context.fillRect(0, 0, width, height)
    const { cell, x, y } = place.current
    const view = viewport()
    const originX = gutterLeft - x
    const originY = GUTTER_TOP - y
    const range = {
      column0: Math.max(0, Math.floor(x / cell)), column1: Math.min(grid.columns - 1, Math.floor((x + view.width) / cell)),
      row0: Math.max(0, Math.floor(y / cell)), row1: Math.min(grid.rows - 1, Math.floor((y + view.height) / cell)),
    }
    context.save()
    context.beginPath()
    context.rect(gutterLeft, GUTTER_TOP, view.width, view.height)
    context.clip()
    drawChartArea(context, grid, bitmap, { x: originX, y: originY, cell, range, mode, knotLines, countLines })
    context.strokeStyle = '#000000'
    context.lineWidth = 1
    context.strokeRect(Math.round(originX) + .5, Math.round(originY) + .5, Math.round(grid.columns * cell), Math.round(grid.rows * cell))
    if (marked !== null && marked < grid.rows) {
      context.strokeStyle = '#ffd166'
      context.lineWidth = 2
      context.strokeRect(originX, originY + marked * cell, grid.columns * cell, Math.max(2, cell))
    }
    context.restore()
    drawRulers(context, grid, {
      x: originX, y: originY, cell, range, theme: SCREEN_RULERS, fontSize: 11,
      gutter: { left: gutterLeft, top: GUTTER_TOP, right: 0, bottom: 0 }, bounds: { left: 0, top: 0, right: width, bottom: height },
    })
  }, [bitmap, countLines, grid, gutterLeft, knotLines, marked, mode, viewport])

  /** Move to a new place, kept inside the chart; a chart smaller than the window is centred. */
  const moveTo = useCallback((next: Partial<Place>) => {
    const view = viewport()
    const fit = fitCell()
    const target = { ...place.current, ...next }
    if (target.fitted || target.cell <= fit) { target.cell = fit; target.fitted = true }
    target.cell = Math.min(MAX_CELL, target.cell)
    const clamp = (value: number, content: number, size: number) => content <= size ? -(size - content) / 2 : Math.min(content - size, Math.max(0, value))
    target.x = clamp(target.x, grid.columns * target.cell, view.width)
    target.y = clamp(target.y, grid.rows * target.cell, view.height)
    place.current = target
    places.set(memoryKey, target)
    // Kept for the next run too, once the chart has stopped moving.
    if (onPlace) {
      clearTimeout(keep.current)
      keep.current = window.setTimeout(() => onPlace(memoryKey, target), 400)
    }
    setShown(current => current.cell === target.cell && current.fitted === target.fitted ? current : { cell: target.cell, fitted: target.fitted })
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(draw)
  }, [draw, fitCell, grid.columns, grid.rows, memoryKey, onPlace, viewport])

  /** Zoom by `factor`, keeping the knot at (`px`, `py`) of the chart area where it is. */
  const zoomAt = useCallback((factor: number, px?: number, py?: number) => {
    const view = viewport()
    const { cell, x, y } = place.current
    const anchorX = px ?? view.width / 2
    const anchorY = py ?? view.height / 2
    const next = Math.min(MAX_CELL, Math.max(fitCell(), cell * factor))
    moveTo({ cell: next, fitted: false, x: (x + anchorX) / cell * next - anchorX, y: (y + anchorY) / cell * next - anchorY })
  }, [fitCell, moveTo, viewport])

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    moveTo({})
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => moveTo({}))
    observer.observe(wrap)
    return () => { observer.disconnect(); cancelAnimationFrame(frame.current) }
  }, [moveTo])

  // The wheel zooms on the knot under the pointer; it must not scroll the page behind.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = canvas.getBoundingClientRect()
      zoomAt(event.deltaY < 0 ? 1.25 : .8, event.clientX - rect.left - gutterLeft, event.clientY - rect.top - GUTTER_TOP)
    }
    canvas.addEventListener('wheel', wheel, { passive: false })
    return () => canvas.removeEventListener('wheel', wheel)
  }, [gutterLeft, zoomAt])

  function pointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (drag.current) {
      moveTo({ x: place.current.x - (event.clientX - drag.current.x), y: place.current.y - (event.clientY - drag.current.y) })
      drag.current = { x: event.clientX, y: event.clientY }
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    const { cell, x, y } = place.current
    const column = Math.floor((event.clientX - rect.left - gutterLeft + x) / cell)
    const row = Math.floor((event.clientY - rect.top - GUTTER_TOP + y) / cell)
    const inside = event.clientX - rect.left >= gutterLeft && event.clientY - rect.top >= GUTTER_TOP && column >= 0 && row >= 0 && column < grid.columns && row < grid.rows
    setHover(current => !inside ? null : current?.column === column && current.row === row ? current : { column, row })
  }

  function keyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    const step = 80
    const moves: Record<string, () => void> = {
      ArrowLeft: () => moveTo({ x: place.current.x - step }), ArrowRight: () => moveTo({ x: place.current.x + step }),
      ArrowUp: () => moveTo({ y: place.current.y - step }), ArrowDown: () => moveTo({ y: place.current.y + step }),
      '+': () => zoomAt(1.25), '=': () => zoomAt(1.25), '-': () => zoomAt(.8), 0: () => moveTo({ fitted: true }),
    }
    const move = moves[event.key]
    if (move) { event.preventDefault(); move() }
  }

  function goToRow(event: FormEvent) {
    event.preventDefault()
    const row = Math.round(Number(rowText))
    if (!Number.isFinite(row) || row < 1 || row > grid.rows) return
    const cell = Math.max(place.current.cell, Math.min(MAX_CELL, READABLE_CELL))
    setMarked(row - 1)
    // Keep the columns in view where they are and bring the row to the middle.
    moveTo({ cell, fitted: false, x: place.current.x / place.current.cell * cell, y: (row - .5) * cell - viewport().height / 2 })
  }

  useEffect(() => { cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(draw) }, [draw])
  // Closing the chart before the place was kept must not lose it.
  useEffect(() => () => {
    clearTimeout(keep.current)
    const last = places.get(memoryKey)
    if (last) onPlace?.(memoryKey, last)
  }, [memoryKey, onPlace])

  const color = hover ? grid.colorAt(hover.column, hover.row) : null
  const codesHidden = mode !== 'color' && !codesShown(grid, mode, shown.cell)
  return <div className="chart-viewer">
    <div className="viewer-bar">
      <button onClick={() => zoomAt(.8)} aria-label={t('tool.zoomOut')}>−</button>
      <span className="zoom-value" aria-live="polite">{shown.fitted ? t('tool.zoomFitted') : `${Math.round(shown.cell / 16 * 100)}%`}</span>
      <button onClick={() => zoomAt(1.25)} aria-label={t('tool.zoomIn')}>+</button>
      <button className={shown.fitted ? 'active' : ''} onClick={() => moveTo({ fitted: true })} title={t('viewer.fitTitle')}>{t('tool.fit')}</button>
      <form className="viewer-row" onSubmit={goToRow}>
        <label>{t('viewer.goToRow')} <input type="number" min="1" max={grid.rows} value={rowText} onChange={event => setRowText(event.target.value)} /></label>
        <button type="submit">{t('viewer.go')}</button>
      </form>
      <span className="viewer-info" role="status">{hover && color
        ? t('viewer.knot', { row: hover.row + 1, string: hover.column + 1, code: color.code, name: color.name })
        : codesHidden ? t('canvas.zoomForCodes') : t('viewer.hint')}</span>
    </div>
    <div className="viewer-area" ref={wrapRef}>
      <canvas ref={canvasRef} tabIndex={0} role="img" aria-label={t('viewer.label', { strings: grid.columns, rows: grid.rows })}
        onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: event.clientX, y: event.clientY } }}
        onPointerMove={pointerMove}
        onPointerUp={() => { drag.current = null }}
        onPointerCancel={() => { drag.current = null }}
        onPointerLeave={() => setHover(null)}
        onKeyDown={keyDown} />
    </div>
  </div>
}
