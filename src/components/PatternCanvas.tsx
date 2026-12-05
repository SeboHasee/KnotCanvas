import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { drawLine, floodFill } from '../editor/tools'
import type { Point } from '../editor/tools'
import { t } from '../i18n'
import type { Editor } from '../state/useEditor'
import { MIN_CODE_CELL, RULER, drawOverlay } from './chartOverlay'
import { drawPattern } from '../editor/patternBitmap'
import { MIN_LINE_CELL } from '../engine/chartImage'

/** Both sides of the padding around the canvas, in CSS pixels. */
const AREA_PADDING = 96
/** Largest knot size the fitted view uses, so a tiny pattern is not blown up beyond 400%. */
const MAX_FIT_CELL = 64
const MAP_SIZE = 150

type Props = { editor: Editor }

/**
 * Draws the pattern and turns pointer input into brush, fill and pick edits.
 * Numbers, codes and guide marks are drawn on a separate layer above the
 * pattern, so they never move a knot under the pointer or end up in an export.
 */
export function PatternCanvas({ editor }: Props) {
  const {
    pattern, patternRef, chart, showKnotLines, showCountLines, showNumbers, chartMode, zoom, zoomMode, fitPercentRef, tool, selected, activeRow, cursor,
    applyCells, setSelected, setCursor,
  } = editor
  const painting = useRef(false)
  const strokeStarted = useRef(false)
  const lastCell = useRef<Point | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const mapRef = useRef<HTMLCanvasElement>(null)
  const [area, setArea] = useState({ width: 0, height: 0 })
  const [overflowing, setOverflowing] = useState(false)

  useEffect(() => {
    const element = areaRef.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setArea({ width: element.clientWidth, height: element.clientHeight }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Size of one knot on screen. The fitted view shows the whole pattern whatever its resolution.
  const fitCell = area.width > 0
    ? Math.max(1, Math.min(MAX_FIT_CELL, (area.width - AREA_PADDING) / pattern.width, (area.height - AREA_PADDING) / pattern.height))
    : 16
  const cell = zoomMode === 'fit' ? fitCell : 16 * zoom / 100
  useEffect(() => { fitPercentRef.current = fitCell / 16 * 100 }, [fitCell, fitPercentRef])

  useEffect(() => {
    if (canvasRef.current) drawPattern(canvasRef.current, pattern)
  }, [pattern])

  const redraw = useCallback(() => {
    const frame = frameRef.current
    const scroller = areaRef.current
    const overlay = overlayRef.current
    const canvas = canvasRef.current
    if (!frame || !scroller || !overlay || !canvas) return
    const width = frame.clientWidth
    const height = frame.clientHeight
    const ratio = window.devicePixelRatio || 1
    if (overlay.width !== Math.round(width * ratio) || overlay.height !== Math.round(height * ratio)) {
      overlay.width = Math.round(width * ratio)
      overlay.height = Math.round(height * ratio)
    }
    const context = overlay.getContext('2d')
    if (!context) return
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    // The bands for the numbers keep their place when the numbers are off, so switching them never moves a knot.
    const offsetX = RULER.left
    const offsetY = RULER.top
    drawOverlay(context, {
      width, height,
      viewport: { x: offsetX, y: offsetY, width: scroller.clientWidth, height: scroller.clientHeight },
      originX: offsetX + canvas.offsetLeft - scroller.scrollLeft,
      originY: offsetY + canvas.offsetTop - scroller.scrollTop,
      cell, columns: pattern.width, rows: pattern.height,
    }, { chart, mode: chartMode, showKnotLines, showCountLines, showNumbers, activeRow, cursor })

    // The overview: the whole pattern, with the part that is on screen outlined.
    const overflow = scroller.scrollWidth > scroller.clientWidth + 1 || scroller.scrollHeight > scroller.clientHeight + 1
    setOverflowing(overflow)
    const map = mapRef.current
    const mapContext = map?.getContext('2d')
    if (!map || !mapContext || !overflow) return
    const scale = Math.min(MAP_SIZE / pattern.width, MAP_SIZE / pattern.height)
    map.width = Math.max(1, Math.round(pattern.width * scale))
    map.height = Math.max(1, Math.round(pattern.height * scale))
    mapContext.imageSmoothingEnabled = false
    mapContext.drawImage(canvas, 0, 0, map.width, map.height)
    const shownLeft = Math.max(0, (scroller.scrollLeft - canvas.offsetLeft) / cell)
    const shownTop = Math.max(0, (scroller.scrollTop - canvas.offsetTop) / cell)
    const shownRight = Math.min(pattern.width, (scroller.scrollLeft + scroller.clientWidth - canvas.offsetLeft) / cell)
    const shownBottom = Math.min(pattern.height, (scroller.scrollTop + scroller.clientHeight - canvas.offsetTop) / cell)
    mapContext.lineWidth = 2
    mapContext.strokeStyle = '#ffffff'
    mapContext.strokeRect(shownLeft * scale + 1, shownTop * scale + 1, Math.max(2, (shownRight - shownLeft) * scale - 2), Math.max(2, (shownBottom - shownTop) * scale - 2))
    mapContext.lineWidth = 1
    mapContext.strokeStyle = '#16161d'
    mapContext.strokeRect(shownLeft * scale + 2.5, shownTop * scale + 2.5, Math.max(1, (shownRight - shownLeft) * scale - 5), Math.max(1, (shownBottom - shownTop) * scale - 5))
  }, [activeRow, cell, chart, chartMode, cursor, pattern.height, pattern.width, showCountLines, showKnotLines, showNumbers])

  // Redrawn after the pattern itself, whenever anything it shows changes, and while panning.
  useEffect(() => { redraw() }, [area, pattern, redraw])
  useEffect(() => {
    const scroller = areaRef.current
    if (!scroller) return
    let frame = 0
    const onScroll = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(redraw) }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => { scroller.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame) }
  }, [redraw])

  // Bring the followed row into view.
  useEffect(() => {
    const scroller = areaRef.current
    const canvas = canvasRef.current
    if (activeRow === null || !scroller || !canvas) return
    const { x, y } = chart.designCell(activeRow, 0)
    if (chart.rowsAlongDesignRows) {
      const top = canvas.offsetTop + y * cell
      if (top < scroller.scrollTop || top + cell > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = top - scroller.clientHeight / 2
    } else {
      const left = canvas.offsetLeft + x * cell
      if (left < scroller.scrollLeft || left + cell > scroller.scrollLeft + scroller.clientWidth) scroller.scrollLeft = left - scroller.clientWidth / 2
    }
    // Deliberately only when the row changes: zooming or editing must not move the view.
  }, [activeRow])

  function paint(event: PointerEvent<HTMLCanvasElement>) {
    const current = patternRef.current
    const rect = event.currentTarget.getBoundingClientRect()
    const x = Math.floor((event.clientX - rect.left) / rect.width * current.width)
    const y = Math.floor((event.clientY - rect.top) / rect.height * current.height)
    if (x < 0 || y < 0 || x >= current.width || y >= current.height) { lastCell.current = null; return }
    if (cursor?.x !== x + 1 || cursor.y !== y + 1) setCursor({ x: x + 1, y: y + 1 })
    if (!painting.current) return
    const index = y * current.width + x
    if (tool === 'eyedropper') { setSelected(current.cells[index]); painting.current = false; return }
    let cells: string[] | null
    if (tool === 'fill') {
      cells = floodFill(current.cells, current.width, current.height, index, selected)
      painting.current = false
    } else {
      cells = drawLine(current.cells, current.width, lastCell.current ?? { x, y }, { x, y }, selected)
      lastCell.current = { x, y }
    }
    if (cells && applyCells(cells, !strokeStarted.current)) strokeStarted.current = true
  }

  const codesHidden = chartMode !== 'color' && cell < MIN_CODE_CELL
  const linesHidden = showKnotLines && cell < MIN_LINE_CELL
  return <div className="canvas-frame" ref={frameRef}>
    <div className="canvas-area" ref={areaRef}>
      <canvas ref={canvasRef} aria-label={t('canvas.label')}
        style={{ width: `${pattern.width * cell}px`, height: `${pattern.height * cell}px` }}
        onPointerDown={event => {
          event.currentTarget.setPointerCapture(event.pointerId)
          painting.current = true
          strokeStarted.current = false
          lastCell.current = null
          paint(event)
        }}
        onPointerMove={paint}
        onPointerUp={() => { painting.current = false }}
        onPointerCancel={() => { painting.current = false }}
        onPointerLeave={() => setCursor(null)} />
    </div>
    <canvas ref={overlayRef} className="chart-overlay" aria-hidden="true" />
    {showNumbers && <span className="ruler-caption">{t('canvas.rulers')}</span>}
    {(codesHidden || linesHidden) && <span className="canvas-note">{t(codesHidden ? 'canvas.zoomForCodes' : 'canvas.zoomForLines')}</span>}
    <canvas ref={mapRef} className="overview-map" hidden={!overflowing} role="img" aria-label={t('canvas.overview')} />
  </div>
}
