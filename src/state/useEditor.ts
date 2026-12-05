import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import type { PreviewSettings, SourceImage } from './useImagePreview'

const RECOVERY_KEY = 'knotcanvas-recovery-v1'
// Construction settings are recovered beside the version 1 pattern so older recovery data stays readable.
const RECOVERY_CONSTRUCTION_KEY = 'knotcanvas-recovery-construction-v1'

export type Tool = 'pencil' | 'fill' | 'eyedropper'
export type { SourceImage }

/** Knots across for a newly chosen image; enough to recognise a picture, small enough to knot. */
const DEFAULT_KNOT_WIDTH = 48

/**
 * How much of a candidate is checked against the project limits before it is applied.
 * `document`: everything, for a replaced pattern. `settings`: everything but the
 * cells, for edits that keep them. `none`: edits that cannot break a limit.
 */
type Check = 'document' | 'settings' | 'none'
type UpdateOptions = { check: Check; construction?: ConstructionSettings; stroke?: 'start' | 'continue' }

function colorsAllowed(colors: number): boolean {
  return Number.isSafeInteger(colors) && colors >= 2 && colors <= 256
}

/** True when every cell has the same color, so replacing the pattern loses no drawing. */
function isBlank(pattern: Pattern): boolean {
  return pattern.cells.every(cell => cell === pattern.cells[0])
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
  const [showGrid, setShowGrid] = useState(true)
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
  // The preview settings last applied to the pattern, and the pattern that produced.
  const [appliedKey, setAppliedKey] = useState<string | null>(null)
  const convertedRef = useRef<Pattern | null>(null)
  const knotsRef = useRef(knots)
  const [busy, setBusy] = useState(false)
  const [showInstructions, setShowInstructions] = useState(false)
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
  // The preview takes over the canvas while its settings differ from what the pattern was converted with.
  // It stays while a value is being typed, and gives way to the pattern once the two match again.
  const settingsApplied = imagePreview.key !== null && imagePreview.key === appliedKey
  const shown = imagePreview.preview && !settingsApplied && imagePreview.preview.key !== appliedKey ? imagePreview.preview : null
  const previewing = shown !== null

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
  }, [setHistory, show, snapshot])

  const step = useCallback((move: typeof undoStep) => {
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
  }, [setHistory, show, snapshot])

  // While a preview covers the canvas a step through the history would change a pattern that cannot be seen.
  const undo = useCallback(() => { if (!previewing) step(undoStep) }, [previewing, step])
  const redo = useCallback(() => { if (!previewing) step(redoStep) }, [previewing, step])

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

  const save = useCallback(async () => {
    try {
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
  }, [platform, snapshot])

  const exportFile = useCallback(async (build: () => SaveRequest | Promise<SaveRequest>) => {
    try {
      const result = await platform.saveFile(await build())
      if (result === 'saved' && platform.kind === 'desktop') setMessage(t('msg.exported'))
    } catch (error) {
      log.error('export failed', error)
      setMessage(t('msg.exportFailed', { reason: reason(error) }))
    }
  }, [platform])

  const exportSvgFile = useCallback(() => exportFile(() => ({
    suggestedName: 'pattern.svg', data: exportSvg(patternRef.current), mimeType: 'image/svg+xml',
    filterName: t('file.svgFilter'), extensions: ['svg'],
  })), [exportFile])

  const exportCsvFile = useCallback(() => exportFile(() => ({
    suggestedName: 'pattern.csv', data: exportCsv(patternRef.current), mimeType: 'text/csv',
    filterName: t('file.csvFilter'), extensions: ['csv'],
  })), [exportFile])

  const exportPngFile = useCallback((canvas: HTMLCanvasElement | null) => exportFile(async () => {
    const blob = canvas && await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error(t('msg.canvasUnavailable'))
    return { suggestedName: 'pattern.png', data: blob, mimeType: 'image/png', filterName: t('file.pngFilter'), extensions: ['png'] }
  }), [exportFile])

  const print = useCallback(() => {
    setShowInstructions(true)
    setTimeout(() => platform.print(), 100)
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
    image.onload = () => {
      URL.revokeObjectURL(url)
      if (!image.naturalWidth || !image.naturalHeight) {
        log.warn('image has no size')
        setMessage(t('msg.imageUndecodable'))
        return
      }
      try {
        // Start from the image's proportions at the resolution last used.
        const size = resolutionFor(image.naturalWidth, image.naturalHeight, { width: knotsRef.current.width >= 1 ? knotsRef.current.width : DEFAULT_KNOT_WIDTH })
        setSource(createSource(image, file.name))
        setKnots(size)
        setLockAspectState(true)
        setAppliedKey(null)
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
  }, [platform])

  const clearImage = useCallback(() => {
    setSource(null)
    setAppliedKey(null)
  }, [])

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

  /** Put the previewed conversion into the pattern as one undo step. */
  const convert = useCallback(async () => {
    if (!source || busy) return
    if (!previewSettings) { setMessage(t('msg.conversionLimits')); return }
    // Nothing is lost when the pattern is blank or is still the last conversion, so those are replaced without asking.
    const current = patternRef.current
    if (current !== convertedRef.current && !isBlank(current) && !await confirmReplacement('convert image')) return
    setBusy(true)
    try {
      const ready = await imagePreview.current()
      if (!ready) {
        // A changed setting simply restarts the preview; a failed conversion is worth saying.
        if (imagePreview.error) setMessage(t('msg.conversionFailed', { reason: imagePreview.error }))
        return
      }
      if (replace(ready.pattern)) {
        convertedRef.current = ready.pattern
        setAppliedKey(ready.key)
        log.info('image converted', {
          width: ready.pattern.width, height: ready.pattern.height, colors: ready.pattern.palette.length,
          algorithm, dithering, fit: previewSettings.fit, ms: ready.ms, mode: ready.mode,
        })
        setMessage(t('msg.converted', { colors: ready.pattern.palette.length }))
      }
    } catch (error) {
      log.error('conversion failed', error)
      setMessage(t('msg.conversionFailed', { reason: reason(error) }))
    } finally {
      setBusy(false)
    }
  }, [algorithm, busy, confirmReplacement, dithering, imagePreview, previewSettings, replace, source])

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
    update({ ...current, name: name.trim() ? name : t('app.defaultPatternName') }, { check: 'settings' })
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
    update({ ...patternRef.current, startingDirection }, { check: 'settings' })
  }, [update])

  const setConstruction = useCallback((change: Partial<ConstructionSettings>) => {
    try {
      const next = parseConstruction({ ...constructionRef.current, ...change })
      update(patternRef.current, { check: 'none', construction: next })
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

  const zoomBy = useCallback((delta: number) => {
    setZoom(value => Math.min(400, Math.max(25, value + delta)))
  }, [])

  return {
    pattern, patternRef, construction, selected, tool, zoom, showGrid, cursor, message, width, height, colors, algorithm,
    dithering, source, busy, showInstructions, dirty, recoveryBlocked, hasLogFolder: Boolean(platform.openLogFolder),
    // What the canvas shows: the image preview while there is one, otherwise the pattern.
    view: shown?.pattern ?? pattern, previewing, previewPending: imagePreview.pending, previewError: imagePreview.error,
    previewMs: imagePreview.preview?.ms ?? null, knots, knotsAllowed, colorsAllowed: colorsAllowed(colors), lockAspect, fit,
    setKnotWidth, setKnotHeight, setLockAspect, setFit,
    canUndo: history.past.length > 0 && !previewing, canRedo: history.future.length > 0 && !previewing,
    setSelected, setTool, setShowGrid, setCursor, setWidth, setHeight, setColors, setAlgorithm, setDithering,
    setShowInstructions, zoomBy, undo, redo, save, exportSvgFile, exportCsvFile, exportPngFile, print,
    createNew, openProject, importImage, clearImage, convert, saveDebugLog, openLogFolder, rename, addColor, editColor, setStartingDirection, setConstruction,
    applyCells, replaceRecovery,
  }
}

export type Editor = ReturnType<typeof useEditor>
