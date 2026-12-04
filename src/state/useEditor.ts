import { useCallback, useEffect, useRef, useState } from 'react'
import { createPattern } from '../engine/pattern'
import type { Pattern } from '../engine/pattern'
import { convertImage } from '../engine/conversion'
import type { ConversionOptions } from '../engine/conversion'
import { exportCsv, exportSvg, parseProject, serializeProject } from '../engine/project'
import { MAX_AXIS, MAX_NAME_LENGTH, MAX_PROJECT_FILE_BYTES, dimensionsAllowed, nextColorId, safeFileName } from '../editor/tools'
import { t } from '../i18n'
import type { Platform, SaveRequest } from '../platform'

const RECOVERY_KEY = 'knotcanvas-recovery-v1'
const HISTORY_LIMIT = 50

export type Tool = 'pencil' | 'fill' | 'eyedropper'
export type SourceImage = { image: HTMLImageElement; name: string }

function reason(error: unknown, fallback = t('msg.unknownError')): string {
  return error instanceof Error ? error.message : fallback
}

function readRecovery(platform: Platform): { pattern: Pattern; recoveryBlocked: boolean } {
  try {
    const saved = platform.storage.get(RECOVERY_KEY)
    if (saved) {
      const pattern = parseProject(saved)
      if (pattern.width > MAX_AXIS || pattern.height > MAX_AXIS) throw new Error('Recovery exceeds the canvas limit.')
      return { pattern, recoveryBlocked: false }
    }
  } catch {
    return { pattern: createPattern(24, 32), recoveryBlocked: true }
  }
  return { pattern: createPattern(24, 32), recoveryBlocked: false }
}

/** Editor state and every action the UI can perform on it. */
export function useEditor(platform: Platform) {
  const [initial] = useState(() => readRecovery(platform))
  const [pattern, setPattern] = useState<Pattern>(initial.pattern)
  const [recoveryBlocked, setRecoveryBlocked] = useState(initial.recoveryBlocked)
  const patternRef = useRef(pattern)
  const [past, setPast] = useState<Pattern[]>([])
  const [future, setFuture] = useState<Pattern[]>([])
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

  /** Apply a candidate pattern after checking it can be serialized. */
  const update = useCallback((next: Pattern, history = true) => {
    try {
      serializeProject(next)
    } catch (error) {
      setMessage(t('msg.changeRejected', { reason: reason(error, t('msg.invalidProject')) }))
      return false
    }
    if (history) {
      const current = patternRef.current
      setPast(previous => [...previous.slice(-(HISTORY_LIMIT - 1)), current])
      setFuture([])
    }
    patternRef.current = next
    setPattern(next)
    setDirty(true)
    return true
  }, [])

  const restore = useCallback((target: Pattern) => {
    patternRef.current = target
    setPattern(target)
    setWidth(target.width)
    setHeight(target.height)
    setDirty(true)
  }, [])

  const undo = useCallback(() => {
    if (!past.length) return
    const current = patternRef.current
    setFuture(next => [...next, current])
    setPast(past.slice(0, -1))
    restore(past[past.length - 1])
  }, [past, restore])

  const redo = useCallback(() => {
    if (!future.length) return
    const current = patternRef.current
    setPast(next => [...next, current])
    setFuture(future.slice(0, -1))
    restore(future[future.length - 1])
  }, [future, restore])

  useEffect(() => {
    if (recoveryBlocked) return
    const timer = setTimeout(() => {
      try {
        platform.storage.set(RECOVERY_KEY, serializeProject(pattern))
      } catch {
        setMessage(t('msg.recoveryWriteFailed'))
      }
    }, 500)
    return () => clearTimeout(timer)
  }, [pattern, platform, recoveryBlocked])

  useEffect(() => {
    if (!pattern.palette.some(color => color.id === selected)) setSelected(pattern.palette[0].id)
  }, [pattern, selected])

  useEffect(
    () => platform.guardUnsavedChanges(() => dirtyRef.current, t('confirm.closeUnsaved')),
    [platform],
  )

  const replace = useCallback((next: Pattern) => {
    if (!update(next)) return false
    setSelected(next.palette[0].id)
    setWidth(next.width)
    setHeight(next.height)
    return true
  }, [update])

  const save = useCallback(async () => {
    try {
      const current = patternRef.current
      const result = await platform.saveFile({
        suggestedName: `${safeFileName(current.name, t('file.fallbackName'))}.knotcanvas`,
        data: serializeProject(current),
        mimeType: 'application/json',
        filterName: t('file.projectFilter'),
        extensions: ['knotcanvas'],
      })
      if (result === 'cancelled') return
      if (patternRef.current === current) setDirty(false)
      setMessage(t(platform.kind === 'desktop' ? 'msg.savedDesktop' : 'msg.savedBrowser'))
    } catch (error) {
      setMessage(t('msg.saveFailed', { reason: reason(error) }))
    }
  }, [platform])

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
    const file = await platform.pickFile('.knotcanvas,application/json')
    if (!file || !await confirmReplacement()) return
    try {
      if (file.size > MAX_PROJECT_FILE_BYTES) throw new Error(t('msg.fileTooLarge'))
      const next = parseProject(await file.text())
      if (next.width > MAX_AXIS || next.height > MAX_AXIS) throw new Error(t('msg.projectTooLarge'))
      if (replace(next)) setMessage(t('msg.opened'))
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

  /** Replace the cell array; `history` is false for the later samples of one stroke. */
  const applyCells = useCallback((cells: string[], history: boolean) => (
    update({ ...patternRef.current, cells }, history)
  ), [update])

  const replaceRecovery = useCallback(async () => {
    if (await platform.confirm(t('confirm.replaceRecovery'))) setRecoveryBlocked(false)
  }, [platform])

  const zoomBy = useCallback((delta: number) => {
    setZoom(value => Math.min(400, Math.max(25, value + delta)))
  }, [])

  return {
    pattern, patternRef, selected, tool, zoom, showGrid, cursor, message, width, height, colors, algorithm,
    dithering, source, showInstructions, dirty, recoveryBlocked,
    canUndo: past.length > 0, canRedo: future.length > 0,
    setSelected, setTool, setShowGrid, setCursor, setWidth, setHeight, setColors, setAlgorithm, setDithering,
    setShowInstructions, zoomBy, undo, redo, save, exportSvgFile, exportCsvFile, exportPngFile, print,
    createNew, openProject, importImage, convert, rename, addColor, editColor, setStartingDirection,
    applyCells, replaceRecovery,
  }
}

export type Editor = ReturnType<typeof useEditor>
