import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildChart, chartGrid, checklistText } from '../engine/chart'
import type { ChartMode, ChartView } from '../engine/chart'
import { planChartImage } from '../engine/chartImage'
import type { ImageLayers } from '../engine/chartImage'
import { chartPdf } from '../engine/chartPdf'
import { renderChartImage } from '../editor/chartCanvas'
import { drawPattern } from '../editor/patternBitmap'
import { parseChartPlace, parseViewPrefs } from '../editor/viewPrefs'
import type { ChartPlace, ViewPrefs } from '../editor/viewPrefs'
import { createPattern } from '../engine/pattern'
import type { Pattern } from '../engine/pattern'
import type { ConversionOptions } from '../engine/conversion'
import { checkPattern, checkPatternSettings, exportCsv, exportSvg, parseProject, serializeProject } from '../engine/project'
import { DEFAULT_CONSTRUCTION, parseConstruction } from '../engine/construction'
import type { ConstructionSettings } from '../engine/construction'
import { PROJECT_MIME_TYPE, decodeProjectFile, encodeProjectFile } from '../engine/projectFile'
import type { ProjectDocument } from '../engine/projectFile'
import { EMPTY_HISTORY, amend, entryFor, record, redo as redoStep, undo as undoStep } from '../editor/history'
import type { History, HistoryEntry } from '../editor/history'
import { resolutionFor } from '../editor/imageFit'
import type { FitMode } from '../editor/imageFit'
import { MAX_AXIS, MAX_PROJECT_FILE_BYTES, dimensionsAllowed, nextColorId, safeFileName } from '../editor/tools'
import { t } from '../i18n'
import { log, logText } from '../logging/logger'
import type { Platform, SaveRequest } from '../platform'
import { createSource, useImagePreview } from './useImagePreview'
import type { Preview, PreviewSettings, SourceImage } from './useImagePreview'

const RECOVERY_KEY = 'knotcanvas-recovery-v1'
// Construction settings are recovered beside the version 1 pattern so older recovery data stays readable.
const RECOVERY_CONSTRUCTION_KEY = 'knotcanvas-recovery-construction-v1'
// Which knot rows the maker has ticked off. Kept apart from the pattern so editing cells does not disturb it.
const PROGRESS_KEY = 'knotcanvas-progress-v1'

export type Tool = 'pencil' | 'fill' | 'eyedropper'
// How the editor shows the pattern. Kept apart from the project: changing it is not an edit.
const VIEW_KEY = 'knotcanvas-view-v1'
// Where the connected chart was last looked at, for one chart: the one being worked from.
const CHART_PLACE_KEY = 'knotcanvas-chart-place-v1'
export type { ChartMode }
/** What a PNG shows: the plain design, or the numbered chart with the chosen layers at `cell` pixels per knot. */
export type PngRequest = { kind: 'artwork' } | { kind: 'chart'; view: ChartView; layers: ImageLayers; cell: number }
export type PdfRequest = { mode: ChartMode; knotLines: boolean; countLines: boolean; key: boolean }
/** `fit` shows the whole pattern; `manual` uses the zoom percentage. */
export type ZoomMode = 'fit' | 'manual'
type Progress = { patternId: string; signature: string; done: number[] }
/**
 * An image adjustment in progress. While it lasts the pattern follows the image
 * settings, and everything it changes is one undo step back to `base`.
 */
type Session = {
  base: ProjectDocument
  baseDirty: boolean
  /** The undo step of this session so far. */
  entry: HistoryEntry | null
  /** The undo and redo steps as they were when the session started, put back if it is cancelled. */
  history: History
  /** True until the first conversion of a newly chosen image, which names the pattern after it. */
  fresh: boolean
}
export type { SourceImage }

/** Knots across for a newly chosen image; enough to recognise a picture, small enough to knot. */
const DEFAULT_KNOT_WIDTH = 48

/**
 * How much of a candidate is checked against the project limits before it is applied.
 * `document`: everything, for a replaced pattern. `settings`: everything but the
 * cells, for edits that keep them. `none`: edits that cannot break a limit.
 */
type Check = 'document' | 'settings' | 'none'
type UpdateOptions = {
  check: Check
  construction?: ConstructionSettings
  stroke?: 'start' | 'continue'
  /** True for a change of name or orientation, which an image adjustment in progress keeps and carries on from. */
  keepsAdjustment?: boolean
}

function colorsAllowed(colors: number): boolean {
  return Number.isSafeInteger(colors) && colors >= 2 && colors <= 256
}

/**
 * True for an untouched new pattern: nothing drawn, and no name, palette or
 * construction setting changed. Only such a project is replaced without asking.
 */
function isPristine({ pattern, construction }: ProjectDocument): boolean {
  return pattern.cells.every(cell => cell === pattern.cells[0]) &&
    pattern.palette.length === 1 && pattern.palette[0].hex.toUpperCase() === '#FFFFFF' && pattern.palette[0].name === 'White' &&
    pattern.name === t('app.defaultPatternName') && pattern.startingDirection === 'forward' &&
    construction.baseStringAxis === DEFAULT_CONSTRUCTION.baseStringAxis && construction.buildFrom === DEFAULT_CONSTRUCTION.buildFrom &&
    construction.knotAspectRatio === null && construction.technique === null
}

function readProgress(platform: Platform): Progress | null {
  try {
    const saved = platform.storage.get(PROGRESS_KEY)
    const value: unknown = saved ? JSON.parse(saved) : null
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const { patternId, signature, done } = value as Record<string, unknown>
      if (typeof patternId === 'string' && typeof signature === 'string' && Array.isArray(done) &&
          done.length <= MAX_AXIS && done.every(row => Number.isSafeInteger(row) && row >= 0 && row < MAX_AXIS)) {
        return { patternId, signature, done: done as number[] }
      }
    }
  } catch (error) {
    log.warn('row progress unreadable', error)
  }
  return null
}

function reason(error: unknown, fallback = t('msg.unknownError')): string {
  return error instanceof Error ? error.message : fallback
}

function readRecovery(platform: Platform): ProjectDocument & { recoveryBlocked: boolean } {
  const blank = () => ({ pattern: createPattern(24, 32), construction: { ...DEFAULT_CONSTRUCTION } })
  try {
    const saved = platform.storage.get(RECOVERY_KEY)
    if (saved) {
      const pattern = parseProject(saved)
      if (pattern.width > MAX_AXIS || pattern.height > MAX_AXIS) throw new Error('Recovery exceeds the canvas limit.')
      const settings = platform.storage.get(RECOVERY_CONSTRUCTION_KEY)
      const construction = settings ? parseConstruction(JSON.parse(settings)) : { ...DEFAULT_CONSTRUCTION }
      return { pattern, construction, recoveryBlocked: false }
    }
  } catch (error) {
    log.warn('recovery data unreadable', error)
    return { ...blank(), recoveryBlocked: true }
  }
  return { ...blank(), recoveryBlocked: false }
}

/** Editor state and every action the UI can perform on it. */
export function useEditor(platform: Platform) {
  const [initial] = useState(() => readRecovery(platform))
  const [pattern, setPattern] = useState<Pattern>(initial.pattern)
  const [recoveryBlocked, setRecoveryBlocked] = useState(initial.recoveryBlocked)
  const patternRef = useRef(pattern)
  const [construction, setConstructionState] = useState<ConstructionSettings>(initial.construction)
  const constructionRef = useRef(construction)
  const [history, setHistoryState] = useState<History>(EMPTY_HISTORY)
  const historyRef = useRef(history)
  // The brush stroke in progress: the document it started from and the history entry it has produced so far.
  const strokeRef = useRef<{ base: ProjectDocument; entry: HistoryEntry } | null>(null)
  const [selected, setSelected] = useState(pattern.palette[0].id)
  const [tool, setTool] = useState<Tool>('pencil')
  const [zoom, setZoom] = useState(100)
  const [zoomMode, setZoomMode] = useState<ZoomMode>('manual')
  // The percentage at which the whole pattern fits, reported by the canvas.
  const fitPercentRef = useRef(100)
  const [view, setView] = useState<ViewPrefs>(() => {
    try { return parseViewPrefs(platform.storage.get(VIEW_KEY)) } catch { return parseViewPrefs(null) }
  })
  const [pngOpen, setPngOpen] = useState(false)
  // The knot row being followed, from zero, or null when the guide is not in use.
  const [followRow, setFollowRowState] = useState<number | null>(null)
  const [progress, setProgress] = useState<Progress | null>(() => readProgress(platform))
  const [printOpen, setPrintOpen] = useState(false)
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null)
  const [message, setMessage] = useState(initial.recoveryBlocked
    ? t('msg.recoveryUnreadable')
    : t(platform.kind === 'desktop' ? 'msg.recoveryDesktop' : 'msg.recoveryBrowser'))
  const [width, setWidth] = useState(pattern.width)
  const [height, setHeight] = useState(pattern.height)
  const [colors, setColors] = useState(8)
  const [algorithm, setAlgorithm] = useState<NonNullable<ConversionOptions['algorithm']>>('median-cut')
  const [dithering, setDithering] = useState<NonNullable<ConversionOptions['dithering']>>('none')
  const [source, setSource] = useState<SourceImage | null>(null)
  // The knot resolution of the image conversion. Separate from `width` and `height`, which size a new blank pattern.
  const [knots, setKnots] = useState({ width: DEFAULT_KNOT_WIDTH, height: DEFAULT_KNOT_WIDTH })
  const [lockAspect, setLockAspectState] = useState(true)
  const [fit, setFit] = useState<FitMode>('fill')
  const sessionRef = useRef<Session | null>(null)
  const [adjusting, setAdjusting] = useState(false)
  // The conversion last taken into the pattern, and the pattern as the adjustment last left it.
  const adoptedRef = useRef<Preview | null>(null)
  const convertedRef = useRef<Pattern | null>(null)
  const convertedLogRef = useRef<SourceImage | null>(null)
  const knotsRef = useRef(knots)
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const dirtyRef = useRef(dirty)

  useEffect(() => { dirtyRef.current = dirty }, [dirty])
  useEffect(() => { knotsRef.current = knots }, [knots])

  const knotsAllowed = dimensionsAllowed(knots.width, knots.height)
  // With the proportions kept the grid differs from the image by less than one knot, so it is stretched to fit exactly.
  const previewSettings = useMemo<PreviewSettings | null>(() => (
    knotsAllowed && colorsAllowed(colors)
      ? { width: knots.width, height: knots.height, fit: lockAspect ? 'stretch' : fit, colors, algorithm, dithering }
      : null
  ), [algorithm, colors, dithering, fit, knots, knotsAllowed, lockAspect])
  const imagePreview = useImagePreview(source, previewSettings)
  const previewRef = useRef(imagePreview)
  useEffect(() => { previewRef.current = imagePreview }, [imagePreview])
  // One chart for the canvas, the working guide and the printed pages.
  const chart = useMemo(() => buildChart(pattern, construction), [construction, pattern])

  const snapshot = useCallback((): ProjectDocument => (
    { pattern: patternRef.current, construction: constructionRef.current }
  ), [])

  const setHistory = useCallback((next: History) => {
    historyRef.current = next
    setHistoryState(next)
  }, [])

  const show = useCallback((target: ProjectDocument) => {
    patternRef.current = target.pattern
    constructionRef.current = target.construction
    setPattern(target.pattern)
    setConstructionState(target.construction)
    setDirty(true)
  }, [])

  /** Make `after` the document as part of the image adjustment in progress, keeping the whole adjustment one undo step. */
  const commitSession = useCallback((after: ProjectDocument) => {
    const session = sessionRef.current
    if (!session) return
    const entry = entryFor(session.base, after)
    const history = historyRef.current
    if (session.entry && history.past.at(-1) === session.entry) setHistory(amend(history, entry))
    else if (entry) setHistory(record(history, entry))
    session.entry = entry
    strokeRef.current = null
    convertedRef.current = after.pattern
    show(after)
  }, [setHistory, show])

  /** Stop following the image settings. The pattern stays as it is. */
  const endSession = useCallback((why: 'finished' | 'edited' | 'history') => {
    if (!sessionRef.current) return
    sessionRef.current = null
    setAdjusting(false)
    const current = patternRef.current
    log.info('image adjustment ended', { why, width: current.width, height: current.height, colors: current.palette.length })
    setMessage(t(why === 'finished' ? 'msg.adjustFinished' : why === 'edited' ? 'msg.adjustEndedByEdit' : 'msg.adjustEndedByUndo'))
  }, [])

  /**
   * Apply a candidate pattern and, optionally, construction settings, as one
   * undo step. A candidate that fails its check is rejected and reported.
   * `stroke: 'continue'` folds the change into the step of the brush stroke in
   * progress, so one stroke is one undo step.
   */
  const update = useCallback((next: Pattern, options: UpdateOptions) => {
    try {
      if (options.check === 'document') checkPattern(next)
      else if (options.check === 'settings') checkPatternSettings(next)
    } catch (error) {
      log.warn('change rejected', error)
      setMessage(t('msg.changeRejected', { reason: reason(error, t('msg.invalidProject')) }))
      return false
    }
    const before = snapshot()
    const after: ProjectDocument = { pattern: next, construction: options.construction ?? before.construction }
    if (sessionRef.current) {
      if (options.keepsAdjustment) { commitSession(after); return true }
      // Any other edit ends the adjustment, so a conversion still on its way cannot overwrite it.
      endSession('edited')
    }
    const stroke = strokeRef.current
    // Only extend a stroke whose step is still the newest one; an undo in between ends it.
    if (options.stroke === 'continue' && stroke && historyRef.current.past.at(-1) === stroke.entry) {
      const entry = entryFor(stroke.base, after)
      setHistory(amend(historyRef.current, entry))
      strokeRef.current = entry && { base: stroke.base, entry }
    } else {
      const entry = entryFor(before, after)
      if (!entry) return true
      setHistory(record(historyRef.current, entry))
      strokeRef.current = options.stroke ? { base: before, entry } : null
    }
    show(after)
    return true
  }, [commitSession, endSession, setHistory, show, snapshot])

  const step = useCallback((move: typeof undoStep) => {
    endSession('history')
    strokeRef.current = null
    let result
    try {
      result = move(historyRef.current, snapshot())
    } catch (error) {
      // The history no longer fits the pattern. Keep the pattern and drop the history rather than apply it wrongly.
      log.error('undo history could not be applied', error)
      setHistory(EMPTY_HISTORY)
      setMessage(t('msg.historyDropped'))
      return
    }
    if (!result) return
    setHistory(result.history)
    show(result.document)
    setWidth(result.document.pattern.width)
    setHeight(result.document.pattern.height)
  }, [endSession, setHistory, show, snapshot])

  const undo = useCallback(() => step(undoStep), [step])
  const redo = useCallback(() => step(redoStep), [step])

  useEffect(() => {
    if (recoveryBlocked) return
    const timer = setTimeout(() => {
      try {
        platform.storage.set(RECOVERY_KEY, serializeProject(pattern))
        platform.storage.set(RECOVERY_CONSTRUCTION_KEY, JSON.stringify(construction))
      } catch (error) {
        log.warn('recovery write failed', error)
        setMessage(t('msg.recoveryWriteFailed'))
      }
    }, 500)
    return () => clearTimeout(timer)
  }, [construction, pattern, platform, recoveryBlocked])

  useEffect(() => {
    if (!pattern.palette.some(color => color.id === selected)) setSelected(pattern.palette[0].id)
  }, [pattern, selected])

  useEffect(
    () => platform.guardUnsavedChanges(() => dirtyRef.current, t('confirm.closeUnsaved')),
    [platform],
  )

  /** Replace the whole document. New and converted patterns start from default construction settings. */
  const replace = useCallback((next: Pattern, nextConstruction: ConstructionSettings = { ...DEFAULT_CONSTRUCTION }) => {
    if (!update(next, { check: 'document', construction: nextConstruction })) return false
    setSelected(next.palette[0].id)
    setWidth(next.width)
    setHeight(next.height)
    return true
  }, [update])

  /**
   * Take a finished conversion into the pattern. Only the newest conversion is
   * ever delivered here, and only while the adjustment lasts.
   */
  const adopt = useCallback((made: Preview) => {
    const session = sessionRef.current
    if (!session || adoptedRef.current === made) return
    const current = snapshot()
    // A newly chosen image names the pattern and starts from default construction settings; later conversions keep both.
    const after: ProjectDocument = session.fresh
      ? { pattern: made.pattern, construction: { ...DEFAULT_CONSTRUCTION } }
      : {
        pattern: { ...made.pattern, id: current.pattern.id, name: current.pattern.name, startingDirection: current.pattern.startingDirection },
        construction: current.construction,
      }
    try {
      checkPattern(after.pattern)
    } catch (error) {
      log.warn('conversion rejected', error)
      setMessage(t('msg.changeRejected', { reason: reason(error, t('msg.invalidProject')) }))
      return
    }
    adoptedRef.current = made
    session.fresh = false
    commitSession(after)
    setWidth(after.pattern.width)
    setHeight(after.pattern.height)
    if (convertedLogRef.current !== made.source) {
      convertedLogRef.current = made.source
      log.info('image converted', {
        width: after.pattern.width, height: after.pattern.height, colors: after.pattern.palette.length, ms: made.ms, mode: made.mode,
      })
    }
  }, [commitSession, snapshot])

  useEffect(() => {
    if (adjusting && imagePreview.preview) adopt(imagePreview.preview)
  }, [adjusting, adopt, imagePreview.preview])

  /**
   * Make sure the pattern is what the image settings ask for before it is saved,
   * exported or printed. Waits for a conversion in progress. When the settings
   * cannot be converted, asks whether to use the last valid pattern instead.
   * Resolves false when nothing should be written.
   */
  const ready = useCallback(async (action: string) => {
    for (let attempt = 0; attempt < 40 && sessionRef.current; attempt++) {
      const preview = previewRef.current
      const failed = preview.key === null || (preview.error !== null && !preview.pending)
      if (failed) {
        try {
          const useLast = await platform.confirm(t(preview.key === null ? 'confirm.useLastValid' : 'confirm.useLastConverted'))
          log.info(`${action}: last valid pattern ${useLast ? 'accepted' : 'declined'}`)
          if (!useLast) setMessage(t('msg.nothingWritten'))
          return useLast
        } catch (error) {
          log.error(`${action}: confirmation dialog failed`, error)
          setMessage(t('msg.confirmFailed', { reason: reason(error) }))
          return false
        }
      }
      if (preview.preview?.key === preview.key) { adopt(preview.preview); return true }
      setMessage(t('msg.waitingForConversion'))
      const made = await preview.current()
      if (made) { adopt(made); return true }
      // The settings changed while waiting; look again once the editor has caught up.
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    if (sessionRef.current) { setMessage(t('msg.nothingWritten')); return false }
    return true
  }, [adopt, platform])

  const save = useCallback(async () => {
    try {
      if (!await ready('save')) return
      const current = snapshot()
      const bytes = await encodeProjectFile(current, __APP_VERSION__)
      const result = await platform.saveFile({
        suggestedName: `${safeFileName(current.pattern.name, t('file.fallbackName'))}.knotcanvas`,
        data: new Blob([bytes as BlobPart]),
        mimeType: PROJECT_MIME_TYPE,
        filterName: t('file.projectFilter'),
        extensions: ['knotcanvas'],
      })
      if (result === 'cancelled') return
      log.info('project saved')
      if (patternRef.current === current.pattern && constructionRef.current === current.construction) setDirty(false)
      setMessage(t(platform.kind === 'desktop' ? 'msg.savedDesktop' : 'msg.savedBrowser'))
    } catch (error) {
      log.error('save failed', error)
      setMessage(t('msg.saveFailed', { reason: reason(error) }))
    }
  }, [platform, ready, snapshot])

  /** Build and save an export from the pattern as it is once any conversion has finished. Resolves true when a file was written. */
  const exportFile = useCallback(async (build: () => SaveRequest | Promise<SaveRequest>) => {
    try {
      if (!await ready('export')) return false
      const result = await platform.saveFile(await build())
      if (result === 'saved' && platform.kind === 'desktop') setMessage(t('msg.exported'))
      return result === 'saved'
    } catch (error) {
      log.error('export failed', error)
      setMessage(t('msg.exportFailed', { reason: reason(error) }))
      return false
    }
  }, [platform, ready])

  const fileName = useCallback((suffix: string) => `${safeFileName(patternRef.current.name, t('file.fallbackName'))}${suffix}`, [])

  const exportSvgFile = useCallback(() => exportFile(() => ({
    suggestedName: 'pattern.svg', data: exportSvg(patternRef.current), mimeType: 'image/svg+xml',
    filterName: t('file.svgFilter'), extensions: ['svg'],
  })), [exportFile])

  const exportCsvFile = useCallback(() => exportFile(() => ({
    suggestedName: 'pattern.csv', data: exportCsv(patternRef.current), mimeType: 'text/csv',
    filterName: t('file.csvFilter'), extensions: ['csv'],
  })), [exportFile])

  /**
   * Save a PNG. Painted from the pattern itself, never copied from the screen, so the
   * whole pattern is saved whatever is scrolled into view, and it is right even before the editor has redrawn.
   */
  const exportPng = useCallback((request: PngRequest) => exportFile(async () => {
    let canvas: HTMLCanvasElement
    if (request.kind === 'artwork') {
      canvas = document.createElement('canvas')
      if (!drawPattern(canvas, patternRef.current)) throw new Error(t('msg.canvasUnavailable'))
    } else {
      const grid = chartGrid(buildChart(patternRef.current, constructionRef.current), request.view)
      const plan = planChartImage(grid.columns, grid.rows, grid.codeLength, request.layers, request.cell)
      // The pattern can only differ from the one the dialog showed if a conversion finished in between.
      if (plan.problems.length > 0) throw new Error(t('png.changed'))
      canvas = renderChartImage(grid, plan, request.layers, t(request.view === 'maker' ? 'png.captionMaker' : 'png.captionDesign'))
    }
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error(t('msg.canvasUnavailable'))
    log.info('png export', { kind: request.kind, width: canvas.width, height: canvas.height, bytes: blob.size })
    return {
      suggestedName: fileName(request.kind === 'artwork' ? '.png' : '-chart.png'), data: blob, mimeType: 'image/png',
      filterName: t('file.pngFilter'), extensions: ['png'],
    }
  }), [exportFile, fileName])

  /** Open the PNG choices. Waits for a conversion in progress, so the preview shows the pattern that will be saved. */
  const openPngExport = useCallback(async () => {
    if (await ready('export')) setPngOpen(true)
  }, [ready])
  const closePngExport = useCallback(() => setPngOpen(false), [])

  /** Save the whole working chart as one page of a vector PDF. */
  const exportChartPdf = useCallback((request: PdfRequest) => exportFile(async () => {
    const current = snapshot()
    const made = buildChart(current.pattern, current.construction)
    const started = performance.now()
    const bytes = await chartPdf(made, {
      ...request, name: current.pattern.name,
      labels: {
        title: t('print.working'),
        facts: t('pdf.facts', { baseStrings: made.baseStrings, knotRows: made.knotRows, knots: made.totalKnots.toLocaleString(), colors: made.used.length }),
        axes: t('pdf.axes'), key: t('print.key'), footer: t('print.footer', { name: current.pattern.name }),
      },
    })
    log.info('chart pdf', { baseStrings: made.baseStrings, knotRows: made.knotRows, bytes: bytes.length, ms: Math.round(performance.now() - started) })
    return {
      suggestedName: fileName('-chart.pdf'), data: new Blob([bytes as BlobPart]), mimeType: 'application/pdf',
      filterName: t('file.pdfFilter'), extensions: ['pdf'],
    }
  }), [exportFile, fileName, snapshot])

  /** Save the row checklist as a text file, apart from the chart, so it never adds pages to it. */
  const exportChecklist = useCallback(() => exportFile(() => {
    const current = snapshot()
    const made = buildChart(current.pattern, current.construction)
    return {
      suggestedName: fileName('-rows.txt'), mimeType: 'text/plain', filterName: t('file.logFilter'), extensions: ['txt'],
      data: checklistText(made, [t('print.footer', { name: current.pattern.name }), t('print.checklistNote')]),
    }
  }), [exportFile, fileName, snapshot])

  /** Open the print preview, which lays out exactly what will be printed. */
  const openPrintPreview = useCallback(async () => {
    if (await ready('print')) setPrintOpen(true)
  }, [ready])

  const closePrintPreview = useCallback(() => setPrintOpen(false), [])

  /** The place in the connected chart kept from an earlier run, if it belongs to this chart. */
  const chartPlace = useCallback((key: string) => {
    try { return parseChartPlace(platform.storage.get(CHART_PLACE_KEY), key) } catch { return null }
  }, [platform])
  /** Keep the place in the connected chart. A viewing choice like the others: not part of the project and not an edit. */
  const keepChartPlace = useCallback((key: string, place: ChartPlace) => {
    try {
      platform.storage.set(CHART_PLACE_KEY, JSON.stringify({ key, ...place }))
    } catch (error) {
      log.warn('chart place could not be stored', error)
    }
  }, [platform])

  /** Print the pages the preview shows. */
  const print = useCallback(() => {
    log.info('print requested')
    platform.print()
  }, [platform])

  /** Ask before the document is replaced. A dialog that cannot be shown counts as Cancel and is reported. */
  const confirmReplacement = useCallback(async (action: string) => {
    try {
      const confirmed = await platform.confirm(t('confirm.replace'))
      log.info(`${action}: replacement ${confirmed ? 'confirmed' : 'cancelled'}`)
      return confirmed
    } catch (error) {
      log.error(`${action}: confirmation dialog failed`, error)
      setMessage(t('msg.confirmFailed', { reason: reason(error) }))
      return false
    }
  }, [platform])

  const createNew = useCallback(async () => {
    if (!dimensionsAllowed(width, height)) { setMessage(t('msg.dimensionLimits')); return }
    if (!await confirmReplacement('new pattern')) return
    if (replace(createPattern(width, height))) {
      setSource(null)
      log.info('new pattern', { width, height })
      setMessage(t('msg.created', { width, height }))
    }
  }, [confirmReplacement, height, replace, width])

  const openProject = useCallback(async () => {
    const file = await platform.pickFile('.knotcanvas,application/json,application/zip')
    if (!file || !await confirmReplacement('open project')) return
    try {
      if (file.size > MAX_PROJECT_FILE_BYTES) throw new Error(t('msg.fileTooLarge'))
      const opened = await decodeProjectFile(new Uint8Array(await file.blob.arrayBuffer()))
      const next = opened.pattern
      if (next.width > MAX_AXIS || next.height > MAX_AXIS) throw new Error(t('msg.projectTooLarge'))
      if (replace(next, opened.construction)) {
        setSource(null)
        log.info('project opened', { bytes: file.size, width: next.width, height: next.height, sourceVersion: opened.sourceVersion })
        setMessage(t(opened.sourceVersion === 1 ? 'msg.openedMigrated' : 'msg.opened'))
      }
    } catch (error) {
      log.error('open failed', error)
      setMessage(t('msg.openFailed', { reason: reason(error) }))
    }
  }, [confirmReplacement, platform, replace])

  const importImage = useCallback(async () => {
    let file
    try {
      file = await platform.pickFile('image/*')
    } catch (error) {
      log.error('image picker failed', error)
      setMessage(t('msg.imageFailed', { reason: reason(error) }))
      return
    }
    if (!file) return
    log.info('image chosen', { type: file.blob.type || 'unknown', bytes: file.size })
    setMessage(t('msg.imageLoading', { name: file.name }))
    const url = URL.createObjectURL(file.blob)
    const image = new Image()
    image.onload = async () => {
      URL.revokeObjectURL(url)
      if (!image.naturalWidth || !image.naturalHeight) {
        log.warn('image has no size')
        setMessage(t('msg.imageUndecodable'))
        return
      }
      try {
        const prepared = createSource(image, file.name)
        // Asked once, here, and not again while the settings are adjusted. An untouched new pattern is replaced without asking.
        if (!sessionRef.current) {
          const before = snapshot()
          if (!isPristine(before) && !await confirmReplacement('import image')) { setMessage(t('msg.imageNotUsed')); return }
          sessionRef.current = { base: before, baseDirty: dirtyRef.current, entry: null, history: historyRef.current, fresh: true }
        } else {
          sessionRef.current.fresh = true
        }
        adoptedRef.current = null
        // Start from the image's proportions at the resolution last used.
        const size = resolutionFor(image.naturalWidth, image.naturalHeight, { width: knotsRef.current.width >= 1 ? knotsRef.current.width : DEFAULT_KNOT_WIDTH })
        setSource(prepared)
        setKnots(size)
        setLockAspectState(true)
        setAdjusting(true)
        // Show the whole pattern, so a change of resolution changes the detail and not the size on screen.
        setZoomMode('fit')
        log.info('image loaded', { width: image.naturalWidth, height: image.naturalHeight, pattern: size })
        setMessage(t('msg.imageReady', { name: file.name, width: size.width, height: size.height }))
      } catch (error) {
        log.error('image could not be prepared', error)
        setMessage(t('msg.imageFailed', { reason: reason(error) }))
      }
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      log.warn('image could not be decoded', { type: file.blob.type || 'unknown' })
      setMessage(t('msg.imageUndecodable'))
    }
    image.src = url
  }, [confirmReplacement, platform, snapshot])

  /** Forget the image. The pattern stays as it is. */
  const clearImage = useCallback(() => {
    endSession('finished')
    setSource(null)
  }, [endSession])

  /** Stop following the image settings and keep the pattern exactly as shown. Waits for a conversion in progress. */
  const finishAdjusting = useCallback(async () => {
    if (!sessionRef.current || busy) return
    setBusy(true)
    try {
      if (await ready('finish adjusting')) endSession('finished')
    } finally {
      setBusy(false)
    }
  }, [busy, endSession, ready])

  /** Put back the project as it was before the image was chosen, including its construction settings. */
  const cancelAdjusting = useCallback(() => {
    const session = sessionRef.current
    if (!session) return
    // Nothing else can have changed the history while the adjustment lasted, so it is put back whole, redo steps included.
    setHistory(session.history)
    sessionRef.current = null
    strokeRef.current = null
    setAdjusting(false)
    setSource(null)
    show(session.base)
    setDirty(session.baseDirty)
    setWidth(session.base.pattern.width)
    setHeight(session.base.pattern.height)
    log.info('image adjustment cancelled')
    setMessage(t('msg.adjustCancelled'))
  }, [setHistory, show])

  /** Follow the image settings again. Asks first when the pattern was changed by hand since the adjustment ended. */
  const resumeAdjusting = useCallback(async () => {
    if (!source || sessionRef.current) return
    if (patternRef.current !== convertedRef.current && !await confirmReplacement('adjust image')) return
    sessionRef.current = { base: snapshot(), baseDirty: dirtyRef.current, entry: null, history: historyRef.current, fresh: false }
    adoptedRef.current = null
    setAdjusting(true)
    setMessage(t('msg.adjustResumed'))
  }, [confirmReplacement, snapshot, source])

  /** Set one side of the knot resolution. With the proportions kept, the other side follows the image. */
  const setKnotSide = useCallback((side: 'width' | 'height', value: number) => {
    const usable = Number.isSafeInteger(value) && value >= 1
    setKnots(current => source && lockAspect && usable
      ? resolutionFor(source.image.naturalWidth, source.image.naturalHeight, side === 'width' ? { width: value } : { height: value })
      : { ...current, [side]: value })
  }, [lockAspect, source])
  const setKnotWidth = useCallback((value: number) => setKnotSide('width', value), [setKnotSide])
  const setKnotHeight = useCallback((value: number) => setKnotSide('height', value), [setKnotSide])

  const setLockAspect = useCallback((lock: boolean) => {
    setLockAspectState(lock)
    if (lock && source) setKnots(current => resolutionFor(source.image.naturalWidth, source.image.naturalHeight, { width: current.width }))
  }, [source])

  const saveDebugLog = useCallback(async () => {
    log.info('debug log saved by the user', { platform: platform.kind, version: __APP_VERSION__, userAgent: navigator.userAgent })
    try {
      await platform.saveFile({
        suggestedName: 'knotcanvas-debug-log.txt', data: logText(), mimeType: 'text/plain',
        filterName: t('file.logFilter'), extensions: ['txt'],
      })
    } catch (error) {
      log.error('saving the debug log failed', error)
      setMessage(t('msg.exportFailed', { reason: reason(error) }))
    }
  }, [platform])

  const openLogFolder = useCallback(async () => {
    try {
      await platform.openLogFolder?.()
    } catch (error) {
      log.error('opening the log folder failed', error)
      setMessage(t('msg.logFolderFailed', { reason: reason(error) }))
    }
  }, [platform])

  const rename = useCallback((name: string) => {
    const current = patternRef.current
    update({ ...current, name: name.trim() ? name : t('app.defaultPatternName') }, { check: 'settings', keepsAdjustment: true })
  }, [update])

  const addColor = useCallback(() => {
    const current = patternRef.current
    const id = nextColorId(current.palette.map(color => color.id))
    const name = t('app.newColorName', { number: current.palette.length + 1 })
    if (update({ ...current, palette: [...current.palette, { id, name, hex: '#865cf5' }] }, { check: 'settings' })) setSelected(id)
  }, [update])

  const editColor = useCallback((id: string, change: { hex?: string; name?: string }) => {
    const current = patternRef.current
    const patch = change.name !== undefined && !change.name.trim() ? { ...change, name: t('app.defaultColorName') } : change
    update({ ...current, palette: current.palette.map(color => color.id === id ? { ...color, ...patch } : color) }, { check: 'settings' })
  }, [update])

  const setStartingDirection = useCallback((startingDirection: Pattern['startingDirection']) => {
    update({ ...patternRef.current, startingDirection }, { check: 'settings', keepsAdjustment: true })
  }, [update])

  const setConstruction = useCallback((change: Partial<ConstructionSettings>) => {
    try {
      const next = parseConstruction({ ...constructionRef.current, ...change })
      update(patternRef.current, { check: 'none', construction: next, keepsAdjustment: true })
    } catch (error) {
      setMessage(t('msg.changeRejected', { reason: reason(error) }))
    }
  }, [update])

  /**
   * Replace the cell array; `newStroke` is false for the later samples of one stroke.
   * Painting only rearranges palette IDs the pattern already uses, so it cannot
   * break a project limit and needs no check.
   */
  const applyCells = useCallback((cells: string[], newStroke: boolean) => {
    const current = patternRef.current
    if (cells.length !== current.cells.length) return false
    return update({ ...current, cells }, { check: 'none', stroke: newStroke ? 'start' : 'continue' })
  }, [update])

  const replaceRecovery = useCallback(async () => {
    try {
      if (await platform.confirm(t('confirm.replaceRecovery'))) setRecoveryBlocked(false)
    } catch (error) {
      log.error('recovery confirmation failed', error)
      setMessage(t('msg.confirmFailed', { reason: reason(error) }))
    }
  }, [platform])

  /** Zoom in or out in steps. From the fitted view it continues from the size the pattern has on screen. */
  const zoomBy = useCallback((delta: number) => {
    const clamp = (value: number) => Math.min(400, Math.max(25, value))
    if (zoomMode === 'fit') {
      setZoom(clamp(Math.round(fitPercentRef.current / 25) * 25 + delta))
      setZoomMode('manual')
    } else {
      setZoom(value => clamp(value + delta))
    }
  }, [zoomMode])
  const zoomFit = useCallback(() => setZoomMode('fit'), [])
  const zoomActual = useCallback(() => { setZoom(100); setZoomMode('manual') }, [])

  /** Change how the pattern is shown. Not an edit: the pattern, its undo steps and its saved state are untouched. */
  const changeView = useCallback((change: Partial<ViewPrefs>) => setView(current => ({ ...current, ...change })), [])
  useEffect(() => {
    try {
      platform.storage.set(VIEW_KEY, JSON.stringify(view))
    } catch (error) {
      log.warn('view choices could not be stored', error)
    }
  }, [platform, view])
  const setShowKnotLines = useCallback((knotLines: boolean) => changeView({ knotLines }), [changeView])
  const setShowCountLines = useCallback((countLines: boolean) => changeView({ countLines }), [changeView])
  const setShowNumbers = useCallback((numbers: boolean) => changeView({ numbers }), [changeView])
  const setChartMode = useCallback((mode: ChartMode) => changeView({ mode }), [changeView])

  // Ticked rows belong to one pattern in one size and orientation, and are never shown on different knots.
  // They are kept while the chart differs, so undoing the change brings them back; ticking a row on the new chart replaces them.
  const progressFits = progress !== null && progress.patternId === pattern.id && progress.signature === chart.signature
  const rowsDone = useMemo(() => new Set(progressFits ? progress.done : []), [progress, progressFits])
  const progressFitted = useRef(progressFits)
  useEffect(() => {
    if (progressFitted.current && !progressFits && progress && progress.done.length > 0 && progress.patternId === pattern.id) {
      setMessage(t('msg.progressSetAside'))
    }
    progressFitted.current = progressFits
  }, [pattern.id, progress, progressFits])
  useEffect(() => {
    try {
      platform.storage.set(PROGRESS_KEY, JSON.stringify(progress))
    } catch (error) {
      log.warn('row progress could not be stored', error)
    }
  }, [platform, progress])

  const setFollowRow = useCallback((row: number | null) => {
    setFollowRowState(row === null ? null : Math.min(chart.knotRows - 1, Math.max(0, Math.round(row) || 0)))
  }, [chart.knotRows])
  const activeRow = followRow !== null && followRow < chart.knotRows ? followRow : null

  const setRowDone = useCallback((row: number, done: boolean) => {
    const rows = new Set(rowsDone)
    if (done) rows.add(row)
    else rows.delete(row)
    setProgress({ patternId: pattern.id, signature: chart.signature, done: [...rows].sort((a, b) => a - b) })
  }, [chart.signature, pattern.id, rowsDone])

  return {
    pattern, patternRef, construction, chart, selected, tool, zoom, zoomMode, fitPercentRef, cursor, message,
    showKnotLines: view.knotLines, showCountLines: view.countLines, showNumbers: view.numbers, chartMode: view.mode,
    width, height, colors, algorithm, dithering, source, busy, dirty, recoveryBlocked, printOpen, pngOpen,
    hasLogFolder: Boolean(platform.openLogFolder),
    // While `adjusting`, the pattern follows the image settings; `conversionPending` means the newest result is still being made.
    adjusting, conversionPending: adjusting && imagePreview.pending, conversionError: imagePreview.error,
    conversionMs: imagePreview.preview?.ms ?? null, retryConversion: imagePreview.retry,
    knots, knotsAllowed, colorsAllowed: colorsAllowed(colors), lockAspect, fit,
    activeRow, rowsDone,
    setKnotWidth, setKnotHeight, setLockAspect, setFit, setFollowRow, setRowDone,
    canUndo: history.past.length > 0, canRedo: history.future.length > 0,
    setSelected, setTool, setShowKnotLines, setShowCountLines, setShowNumbers, setChartMode, setCursor, setWidth, setHeight, setColors, setAlgorithm, setDithering,
    zoomBy, zoomFit, zoomActual, undo, redo, save, exportSvgFile, exportCsvFile, exportPng, openPngExport, closePngExport, exportChartPdf, exportChecklist,
    openPrintPreview, closePrintPreview, print, chartPlace, keepChartPlace,
    createNew, openProject, importImage, clearImage, finishAdjusting, cancelAdjusting, resumeAdjusting,
    saveDebugLog, openLogFolder, rename, addColor, editColor, setStartingDirection, setConstruction,
    applyCells, replaceRecovery,
  }
}

export type Editor = ReturnType<typeof useEditor>
