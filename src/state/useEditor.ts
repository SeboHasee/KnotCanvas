import { useCallback, useEffect, useRef, useState } from 'react'
import { createPattern } from '../engine/pattern'
import type { Pattern } from '../engine/pattern'
import { convertImage } from '../engine/conversion'
import type { ConversionOptions } from '../engine/conversion'
import { exportCsv, exportSvg, parseProject, serializeProject } from '../engine/project'
import { DEFAULT_CONSTRUCTION, parseConstruction } from '../engine/construction'
import type { ConstructionSettings } from '../engine/construction'
import { PROJECT_MIME_TYPE, decodeProjectFile, encodeProjectFile } from '../engine/projectFile'
import type { ProjectDocument } from '../engine/projectFile'
import { MAX_AXIS, MAX_NAME_LENGTH, MAX_PROJECT_FILE_BYTES, dimensionsAllowed, nextColorId, safeFileName } from '../editor/tools'
import { t } from '../i18n'
import type { Platform, SaveRequest } from '../platform'

const RECOVERY_KEY = 'knotcanvas-recovery-v1'
// Construction settings are recovered beside the version 1 pattern so older recovery data stays readable.
const RECOVERY_CONSTRUCTION_KEY = 'knotcanvas-recovery-construction-v1'
const HISTORY_LIMIT = 50

export type Tool = 'pencil' | 'fill' | 'eyedropper'
export type SourceImage = { image: HTMLImageElement; name: string }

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
  } catch {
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
  const [past, setPast] = useState<ProjectDocument[]>([])
  const [future, setFuture] = useState<ProjectDocument[]>([])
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
  const [algorithm, setAlgorithm] = useState<ConversionOptions['algorithm']>('median-cut')
  const [dithering, setDithering] = useState<ConversionOptions['dithering']>('none')
  const [source, setSource] = useState<SourceImage | null>(null)
  const [showInstructions, setShowInstructions] = useState(false)
  const [dirty, setDirty] = useState(false)
  const dirtyRef = useRef(dirty)

  useEffect(() => { dirtyRef.current = dirty }, [dirty])

  const snapshot = useCallback((): ProjectDocument => (
    { pattern: patternRef.current, construction: constructionRef.current }
  ), [])

  /**
   * Apply a candidate pattern and, optionally, construction settings. Unless
   * `trusted`, the candidate is first checked against the project limits by
   * serializing it; a failing candidate is rejected and reported.
   */
  const update = useCallback((next: Pattern, history = true, nextConstruction?: ConstructionSettings, trusted = false) => {
    if (!trusted) {
      try {
        serializeProject(next)
      } catch (error) {
        setMessage(t('msg.changeRejected', { reason: reason(error, t('msg.invalidProject')) }))
        return false
      }
    }
    if (history) {
      const current = snapshot()
      setPast(previous => [...previous.slice(-(HISTORY_LIMIT - 1)), current])
      setFuture([])
    }
    patternRef.current = next
    setPattern(next)
    if (nextConstruction) {
      constructionRef.current = nextConstruction
      setConstructionState(nextConstruction)
    }
    setDirty(true)
    return true
  }, [snapshot])

  const restore = useCallback((target: ProjectDocument) => {
    patternRef.current = target.pattern
    constructionRef.current = target.construction
    setPattern(target.pattern)
    setConstructionState(target.construction)
    setWidth(target.pattern.width)
    setHeight(target.pattern.height)
    setDirty(true)
  }, [])

  const undo = useCallback(() => {
    if (!past.length) return
    const current = snapshot()
    setFuture(next => [...next, current])
    setPast(past.slice(0, -1))
    restore(past[past.length - 1])
  }, [past, restore, snapshot])

  const redo = useCallback(() => {
    if (!future.length) return
    const current = snapshot()
    setPast(next => [...next, current])
    setFuture(future.slice(0, -1))
    restore(future[future.length - 1])
  }, [future, restore, snapshot])

  useEffect(() => {
    if (recoveryBlocked) return
    const timer = setTimeout(() => {
      try {
        platform.storage.set(RECOVERY_KEY, serializeProject(pattern))
        platform.storage.set(RECOVERY_CONSTRUCTION_KEY, JSON.stringify(construction))
      } catch {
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
    if (!update(next, true, nextConstruction)) return false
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
      if (patternRef.current === current.pattern && constructionRef.current === current.construction) setDirty(false)
      setMessage(t(platform.kind === 'desktop' ? 'msg.savedDesktop' : 'msg.savedBrowser'))
    } catch (error) {
      setMessage(t('msg.saveFailed', { reason: reason(error) }))
    }
  }, [platform, snapshot])

  const exportFile = useCallback(async (build: () => SaveRequest | Promise<SaveRequest>) => {
    try {
      const result = await platform.saveFile(await build())
      if (result === 'saved' && platform.kind === 'desktop') setMessage(t('msg.exported'))
    } catch (error) {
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

  const confirmReplacement = useCallback(() => platform.confirm(t('confirm.replace')), [platform])

  const createNew = useCallback(async () => {
    if (!dimensionsAllowed(width, height)) { setMessage(t('msg.dimensionLimits')); return }
    if (await confirmReplacement()) replace(createPattern(width, height))
  }, [confirmReplacement, height, replace, width])

  const openProject = useCallback(async () => {
    const file = await platform.pickFile('.knotcanvas,application/json,application/zip')
    if (!file || !await confirmReplacement()) return
    try {
      if (file.size > MAX_PROJECT_FILE_BYTES) throw new Error(t('msg.fileTooLarge'))
      const opened = await decodeProjectFile(new Uint8Array(await file.blob.arrayBuffer()))
      const next = opened.pattern
      if (next.width > MAX_AXIS || next.height > MAX_AXIS) throw new Error(t('msg.projectTooLarge'))
      if (replace(next, opened.construction)) setMessage(t(opened.sourceVersion === 1 ? 'msg.openedMigrated' : 'msg.opened'))
    } catch (error) {
      setMessage(t('msg.openFailed', { reason: reason(error) }))
    }
  }, [confirmReplacement, platform, replace])

  const importImage = useCallback(async () => {
    const file = await platform.pickFile('image/*')
    if (!file) return
    const url = URL.createObjectURL(file.blob)
    const image = new Image()
    image.onload = () => { setSource({ image, name: file.name }); URL.revokeObjectURL(url) }
    image.onerror = () => { URL.revokeObjectURL(url); setMessage(t('msg.imageUndecodable')) }
    image.src = url
  }, [platform])

  const convert = useCallback(async () => {
    if (!source) return
    if (!dimensionsAllowed(width, height) || !Number.isSafeInteger(colors) || colors < 2 || colors > 256) {
      setMessage(t('msg.conversionLimits'))
      return
    }
    if (!await confirmReplacement()) return
    try {
      const { image, name } = source
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) throw new Error(t('msg.canvasUnavailable'))
      // Fit the image inside the target, preserving its aspect ratio.
      const scale = Math.min(width / image.width, height / image.height)
      context.drawImage(image, (width - image.width * scale) / 2, (height - image.height * scale) / 2, image.width * scale, image.height * scale)
      const result = convertImage(context.getImageData(0, 0, width, height).data, width, height, { width, height, maxColors: colors, algorithm, dithering })
      const converted = { ...createPattern(width, height, name.slice(0, MAX_NAME_LENGTH) || t('app.convertedName')), ...result }
      if (replace(converted)) setMessage(t('msg.converted'))
    } catch (error) {
      setMessage(t('msg.conversionFailed', { reason: reason(error) }))
    }
  }, [algorithm, colors, confirmReplacement, dithering, height, replace, source, width])

  const rename = useCallback((name: string) => {
    const current = patternRef.current
    update({ ...current, name: name.trim() ? name : t('app.defaultPatternName') })
  }, [update])

  const addColor = useCallback(() => {
    const current = patternRef.current
    const id = nextColorId(current.palette.map(color => color.id))
    const name = t('app.newColorName', { number: current.palette.length + 1 })
    if (update({ ...current, palette: [...current.palette, { id, name, hex: '#865cf5' }] })) setSelected(id)
  }, [update])

  const editColor = useCallback((id: string, change: { hex?: string; name?: string }) => {
    const current = patternRef.current
    const patch = change.name !== undefined && !change.name.trim() ? { ...change, name: t('app.defaultColorName') } : change
    update({ ...current, palette: current.palette.map(color => color.id === id ? { ...color, ...patch } : color) })
  }, [update])

  const setStartingDirection = useCallback((startingDirection: Pattern['startingDirection']) => {
    update({ ...patternRef.current, startingDirection })
  }, [update])

  const setConstruction = useCallback((change: Partial<ConstructionSettings>) => {
    try {
      const next = parseConstruction({ ...constructionRef.current, ...change })
      update(patternRef.current, true, next, true)
    } catch (error) {
      setMessage(t('msg.changeRejected', { reason: reason(error) }))
    }
  }, [update])

  /**
   * Replace the cell array; `history` is false for the later samples of one stroke.
   * Painting only rearranges palette IDs the pattern already uses, so it cannot
   * break a project limit and skips the full-project check that other edits get.
   */
  const applyCells = useCallback((cells: string[], history: boolean) => {
    const current = patternRef.current
    if (cells.length !== current.cells.length) return false
    return update({ ...current, cells }, history, undefined, true)
  }, [update])

  const replaceRecovery = useCallback(async () => {
    if (await platform.confirm(t('confirm.replaceRecovery'))) setRecoveryBlocked(false)
  }, [platform])

  const zoomBy = useCallback((delta: number) => {
    setZoom(value => Math.min(400, Math.max(25, value + delta)))
  }, [])

  return {
    pattern, patternRef, construction, selected, tool, zoom, showGrid, cursor, message, width, height, colors, algorithm,
    dithering, source, showInstructions, dirty, recoveryBlocked,
    canUndo: past.length > 0, canRedo: future.length > 0,
    setSelected, setTool, setShowGrid, setCursor, setWidth, setHeight, setColors, setAlgorithm, setDithering,
    setShowInstructions, zoomBy, undo, redo, save, exportSvgFile, exportCsvFile, exportPngFile, print,
    createNew, openProject, importImage, convert, rename, addColor, editColor, setStartingDirection, setConstruction,
    applyCells, replaceRecovery,
  }
}

export type Editor = ReturnType<typeof useEditor>
