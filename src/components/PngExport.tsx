import { useEffect, useMemo, useRef, useState } from 'react'
import { chartGrid } from '../engine/chart'
import type { ChartMode, ChartView } from '../engine/chart'
import { DEFAULT_CHART_CELL, IMAGE_LIMITS, MAX_CHART_CELL, MIN_COUNT_CELL, MIN_LINE_CELL, minCodeCell, planChartImage } from '../engine/chartImage'
import type { ImageLayers, ImageProblem } from '../engine/chartImage'
import { renderChartImage } from '../editor/chartCanvas'
import { drawPattern } from '../editor/patternBitmap'
import { t } from '../i18n'
import type { MessageKey } from '../i18n'
import type { Editor } from '../state/useEditor'

const DETAIL = { width: 460, height: 260 } as const
const PROBLEMS: Record<ImageProblem, MessageKey> = { tooLarge: 'png.tooLarge', codesTooSmall: 'png.codesTooSmall', linesTooSmall: 'png.linesTooSmall' }

/**
 * Choose what a PNG shows and see it before saving: the plain artwork, or the
 * numbered chart as drawn or as worked. The choices start from the editor's
 * view and never change it.
 */
export function PngExport({ editor }: { editor: Editor }) {
  const { chart, pattern, closePngExport, exportPng, exportChartPdf } = editor
  const [kind, setKind] = useState<'artwork' | 'chart'>('chart')
  const [view, setView] = useState<ChartView>('design')
  const [layers, setLayers] = useState<ImageLayers>({
    numbers: true, knotLines: editor.showKnotLines, countLines: editor.showCountLines, mode: editor.chartMode,
  })
  const grid = useMemo(() => chartGrid(chart, view), [chart, view])
  const [cell, setCell] = useState(() => {
    const first = planChartImage(grid.columns, grid.rows, grid.codeLength, layers, DEFAULT_CHART_CELL)
    return Math.max(1, Math.min(first.maxCell, Math.max(DEFAULT_CHART_CELL, first.minCell)))
  })
  const [saving, setSaving] = useState(false)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const wholeRef = useRef<HTMLCanvasElement>(null)
  const detailRef = useRef<HTMLCanvasElement>(null)
  const plan = useMemo(() => planChartImage(grid.columns, grid.rows, grid.codeLength, layers, cell), [cell, grid, layers])
  const blocked = kind === 'chart' && plan.problems.length > 0
  // Readable codes or lines need knots larger than the limits allow: no knot size can fix that.
  const impossible = plan.maxCell < plan.minCell
  const usable = Math.min(plan.maxCell, Math.max(plan.minCell, plan.cell))

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') closePngExport() }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [closePngExport])

  // The preview is the picture that will be saved, drawn the same way, shortly after the last change.
  useEffect(() => {
    const timer = setTimeout(() => {
      const whole = wholeRef.current
      const detail = detailRef.current
      if (!whole || !detail) return
      let image: HTMLCanvasElement | null = null
      if (kind === 'artwork') {
        image = document.createElement('canvas')
        if (!drawPattern(image, pattern)) image = null
      } else if (plan.problems.length === 0) {
        image = renderChartImage(grid, plan, layers, t(view === 'maker' ? 'png.captionMaker' : 'png.captionDesign'))
      }
      setSize(image ? { width: image.width, height: image.height } : null)
      for (const canvas of [whole, detail]) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
      if (!image) return
      const box = whole.parentElement!
      const scale = Math.min(1, (box.clientWidth - 8) / image.width, (box.clientHeight - 8) / image.height)
      whole.width = Math.max(1, Math.round(image.width * scale))
      whole.height = Math.max(1, Math.round(image.height * scale))
      const wholeContext = whole.getContext('2d')
      if (wholeContext) { wholeContext.imageSmoothingQuality = 'high'; wholeContext.drawImage(image, 0, 0, whole.width, whole.height) }
      detail.width = Math.min(DETAIL.width, image.width)
      detail.height = Math.min(DETAIL.height, image.height)
      detail.getContext('2d')?.drawImage(image, 0, 0, detail.width, detail.height, 0, 0, detail.width, detail.height)
    }, 120)
    return () => clearTimeout(timer)
  }, [grid, kind, layers, pattern, plan, view])

  const save = async () => {
    setSaving(true)
    try {
      if (await exportPng(kind === 'artwork' ? { kind } : { kind, view, layers, cell: plan.cell })) closePngExport()
    } finally {
      setSaving(false)
    }
  }
  const savePdf = async () => {
    setSaving(true)
    try {
      if (await exportChartPdf({ mode: layers.mode, knotLines: layers.knotLines, countLines: layers.countLines, key: true })) closePngExport()
    } finally {
      setSaving(false)
    }
  }
  const check = (name: 'numbers' | 'knotLines' | 'countLines', label: MessageKey) => (
    <label className="check"><input type="checkbox" checked={layers[name]} onChange={event => setLayers({ ...layers, [name]: event.target.checked })} /> {t(label)}</label>
  )

  return <section className="print-preview" role="dialog" aria-label={t('png.title')}>
    <aside className="print-controls">
      <h2>{t('png.title')}</h2>
      <p className="hint">{t('png.intro')}</p>
      <label className="check"><input type="radio" name="png-kind" checked={kind === 'chart'} onChange={() => setKind('chart')} /> {t('png.chart')}</label>
      <label className="check"><input type="radio" name="png-kind" checked={kind === 'artwork'} onChange={() => setKind('artwork')} /> {t('png.artwork')}</label>
      <p className="hint">{t(kind === 'chart' ? 'png.chartHint' : 'png.artworkHint')}</p>
      {kind === 'chart' && <>
        <h4>{t('png.counting')}</h4>
        <label>{t('png.view')} <select value={view} onChange={event => setView(event.target.value as ChartView)}>
          <option value="design">{t('png.viewDesign')}</option>
          <option value="maker">{t('png.viewMaker')}</option>
        </select></label>
        <p className="hint">{t(view === 'design' ? 'png.viewDesignHint' : 'png.viewMakerHint', { strings: chart.baseStrings, rows: chart.knotRows })}</p>
        <h4>{t('png.layers')}</h4>
        {check('numbers', 'png.numbers')}
        {check('knotLines', 'tool.knotLines')}
        {check('countLines', 'tool.countLines')}
        <div className="fields">
          <label>{t('print.style')} <select value={layers.mode} onChange={event => setLayers({ ...layers, mode: event.target.value as ChartMode })}>
            <option value="color">{t('tool.modeColor')}</option>
            <option value="colorCodes">{t('tool.modeColorCodes')}</option>
            <option value="codes">{t('tool.modeCodes')}</option>
          </select></label>
          <label>{t('png.cell')} <input type="number" min="1" max={MAX_CHART_CELL} step="1" value={cell || ''} aria-invalid={blocked}
            onChange={event => setCell(Number(event.target.value))} /></label>
        </div>
        {plan.problems.map(problem => <p key={problem} className="hint warning" role="alert">{t(PROBLEMS[problem], {
          cell: plan.cell, max: plan.maxCell, side: IMAGE_LIMITS.side.toLocaleString(),
          // Each message names what its own layer needs, not the largest need of all of them.
          min: problem === 'codesTooSmall' ? minCodeCell(grid.codeLength) : layers.knotLines ? MIN_LINE_CELL : MIN_COUNT_CELL,
        })}</p>)}
        {blocked && <>
          {!impossible && <button className="wide" onClick={() => setCell(usable)}>{t('png.useCell', { cell: usable })}</button>}
          {impossible && <p className="hint warning">{t('png.impossible', { max: plan.maxCell, min: plan.minCell })}</p>}
          {impossible && layers.mode !== 'color' && <button className="wide" onClick={() => setLayers({ ...layers, mode: 'color' })}>{t('png.codesOff')}</button>}
          <button className="wide" onClick={savePdf} disabled={saving}>{t('png.pdfInstead')}</button>
        </>}
      </>}
      <p className="hint" role="status">{size ? t('png.size', { width: size.width.toLocaleString(), height: size.height.toLocaleString() }) : t('png.noSize')}</p>
      <button className="wide primary" onClick={save} disabled={blocked || saving}>{t('png.save')}</button>
      <button className="wide" onClick={closePngExport}>{t('png.close')}</button>
      <p className="hint">{t('png.note')}</p>
    </aside>
    <div className="png-preview">
      <h4>{t('png.whole')}</h4>
      <div className="png-whole"><canvas ref={wholeRef} role="img" aria-label={t('png.whole')} /></div>
      <h4>{t('png.detail')}</h4>
      <div className="png-detail"><canvas ref={detailRef} role="img" aria-label={t('png.detail')} /></div>
    </div>
  </section>
}
