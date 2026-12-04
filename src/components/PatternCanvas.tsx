import { useEffect, useRef } from 'react'
import type { PointerEvent, RefObject } from 'react'
import { drawLine, floodFill } from '../editor/tools'
import type { Point } from '../editor/tools'
import { t } from '../i18n'
import type { Editor } from '../state/useEditor'

type Props = { editor: Editor; canvasRef: RefObject<HTMLCanvasElement | null> }

/** Draws the pattern and turns pointer input into brush, fill and pick edits. */
export function PatternCanvas({ editor, canvasRef }: Props) {
  const { pattern, patternRef, showGrid, zoom, tool, selected, applyCells, setSelected, setCursor } = editor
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

  function paint(event: PointerEvent<HTMLCanvasElement>) {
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

  return <div className="canvas-area">
    <canvas ref={canvasRef} aria-label={t('canvas.label')}
      style={{ width: `${pattern.width * 16 * zoom / 100}px`, height: `${pattern.height * 16 * zoom / 100}px` }}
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
