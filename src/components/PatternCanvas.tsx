import { useEffect, useRef, useState } from 'react'
import type { PointerEvent, RefObject } from 'react'
import { drawLine, floodFill } from '../editor/tools'
import type { Point } from '../editor/tools'
import { t } from '../i18n'
import type { Editor } from '../state/useEditor'

/** Both sides of the padding around the canvas, in CSS pixels. */
const AREA_PADDING = 96

type Props = { editor: Editor; canvasRef: RefObject<HTMLCanvasElement | null> }

/** Draws the pattern and turns pointer input into brush, fill and pick edits. */
export function PatternCanvas({ editor, canvasRef }: Props) {
  const { view: pattern, previewing, patternRef, showGrid, zoom, tool, selected, applyCells, setSelected, setCursor } = editor
  const areaRef = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ width: 0, height: 0 })
  const painting = useRef(false)
  const strokeStarted = useRef(false)
  const lastCell = useRef<Point | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    const cell = Math.max(1, Math.min(16, Math.floor(4096 / Math.max(pattern.width, pattern.height))))
    canvas.width = pattern.width * cell
    canvas.height = pattern.height * cell
    const palette = new Map(pattern.palette.map(color => [color.id, color.hex]))
    for (let y = 0; y < pattern.height; y++) {
      for (let x = 0; x < pattern.width; x++) {
        context.fillStyle = palette.get(pattern.cells[y * pattern.width + x]) ?? '#ffffff'
        context.fillRect(x * cell, y * cell, cell, cell)
      }
    }
    if (showGrid && cell >= 4) {
      context.strokeStyle = 'rgba(0,0,0,.2)'
      context.lineWidth = 1
      context.beginPath()
      for (let x = 0; x <= pattern.width; x++) { context.moveTo(x * cell + .5, 0); context.lineTo(x * cell + .5, canvas.height) }
      for (let y = 0; y <= pattern.height; y++) { context.moveTo(0, y * cell + .5); context.lineTo(canvas.width, y * cell + .5) }
      context.stroke()
    }
  }, [canvasRef, pattern, showGrid])

  useEffect(() => {
    const element = areaRef.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setArea({ width: element.clientWidth, height: element.clientHeight }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // A preview fills the available space, so changing the resolution changes the detail and not the size on screen.
  const fitted = previewing && area.width > 0
    ? Math.max(1, Math.min((area.width - AREA_PADDING) / pattern.width, (area.height - AREA_PADDING) / pattern.height))
    : 16 * zoom / 100

  function paint(event: PointerEvent<HTMLCanvasElement>) {
    // A preview is not the pattern yet, so it cannot be drawn on.
    if (previewing) return
    const current = patternRef.current
    const rect = event.currentTarget.getBoundingClientRect()
    const x = Math.floor((event.clientX - rect.left) / rect.width * current.width)
    const y = Math.floor((event.clientY - rect.top) / rect.height * current.height)
    if (x < 0 || y < 0 || x >= current.width || y >= current.height) { lastCell.current = null; return }
    setCursor({ x: x + 1, y: y + 1 })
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

  return <div className="canvas-area" ref={areaRef}>
    <canvas ref={canvasRef} aria-label={t('canvas.label')} className={previewing ? 'previewing' : undefined}
      style={{ width: `${pattern.width * fitted}px`, height: `${pattern.height * fitted}px` }}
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
}
