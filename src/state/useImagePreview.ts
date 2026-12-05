import { useCallback, useEffect, useRef, useState } from 'react'
import type { ConversionOptions, IndexedConversionResult } from '../engine/conversion'
import { createPattern } from '../engine/pattern'
import type { Pattern } from '../engine/pattern'
import { placeImage, workingScale } from '../editor/imageFit'
import type { FitMode } from '../editor/imageFit'
import { MAX_NAME_LENGTH, withoutExtension } from '../editor/tools'
import { t } from '../i18n'
import { log } from '../logging/logger'
import { createPreviewConverter } from './previewConverter'
import type { ConversionJob, ConversionOutput } from './previewConverter'

/** Longest side of the copy of the image that conversions read from. */
const MAX_SOURCE_SIDE = 2048
/** Wait this long after the last change, so dragging a slider converts a few times rather than on every step. */
const SETTLE_MS = 40

export type SourceImage = {
  image: HTMLImageElement
  name: string
  /** The image, reduced once to a size that is quick to redraw. */
  bitmap: HTMLCanvasElement
}
export type PreviewSettings = {
  width: number
  height: number
  fit: FitMode
  colors: number
  algorithm: NonNullable<ConversionOptions['algorithm']>
  dithering: NonNullable<ConversionOptions['dithering']>
}
export type Preview = { source: SourceImage; key: string; pattern: Pattern; ms: number; mode: ConversionOutput['mode'] }

export function previewKey(settings: PreviewSettings): string {
  return [settings.width, settings.height, settings.fit, settings.colors, settings.algorithm, settings.dithering].join('|')
}

export function createSource(image: HTMLImageElement, name: string): SourceImage {
  const scale = Math.min(1, MAX_SOURCE_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
  const bitmap = document.createElement('canvas')
  bitmap.width = Math.max(1, Math.round(image.naturalWidth * scale))
  bitmap.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = bitmap.getContext('2d')
  if (!context) throw new Error(t('msg.canvasUnavailable'))
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, bitmap.width, bitmap.height)
  return { image, name, bitmap }
}

/** Draw the image at a whole multiple of the knot grid; the engine averages each block into one knot. */
function buildJob(source: SourceImage, settings: PreviewSettings): ConversionJob {
  const scale = workingScale(settings.width, settings.height)
  const surface = document.createElement('canvas')
  surface.width = settings.width * scale
  surface.height = settings.height * scale
  const context = surface.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error(t('msg.canvasUnavailable'))
  context.imageSmoothingQuality = 'high'
  const place = placeImage(source.bitmap.width, source.bitmap.height, surface, settings.fit)
  context.drawImage(source.bitmap, place.x, place.y, place.width, place.height)
  return {
    rgba: context.getImageData(0, 0, surface.width, surface.height).data,
    sourceWidth: surface.width,
    sourceHeight: surface.height,
    options: {
      width: settings.width, height: settings.height, maxColors: settings.colors,
      algorithm: settings.algorithm, dithering: settings.dithering, sampling: 'area',
    },
  }
}

function toPattern(source: SourceImage, result: IndexedConversionResult): Pattern {
  const name = withoutExtension(source.name).slice(0, MAX_NAME_LENGTH) || t('app.convertedName')
  const ids = result.palette.map(color => color.id)
  return {
    ...createPattern(result.width, result.height, name),
    cells: Array.from(result.indices, index => ids[index]),
    palette: result.palette,
  }
}

/**
 * Keeps a converted preview of `source` up to date with `settings`.
 * `settings` is null while the entered values are not usable.
 */
export function useImagePreview(source: SourceImage | null, settings: PreviewSettings | null) {
  const [converter] = useState(createPreviewConverter)
  const [latest, setPreview] = useState<Preview | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const settingsRef = useRef(settings)
  const loggedRef = useRef<SourceImage | null>(null)
  // Callers of `current` waiting for the conversion in progress.
  const waiters = useRef<{ key: string; resolve: (preview: Preview | null) => void }[]>([])
  const settle = useCallback((made: Preview | null) => {
    const waiting = waiters.current
    waiters.current = []
    for (const waiter of waiting) waiter.resolve(made?.key === waiter.key ? made : null)
  }, [])
  const key = settings && previewKey(settings)
  // A preview of an image that has since been replaced is never shown.
  const preview = latest?.source === source ? latest : null

  useEffect(() => { settingsRef.current = settings }, [settings])
  useEffect(() => () => converter.dispose(), [converter])

  useEffect(() => {
    const current = settingsRef.current
    if (!source || !key || !current) {
      converter.cancel()
      setPending(false)
      return
    }
    let superseded = false
    setPending(true)
    setError(null)
    const timer = setTimeout(async () => {
      try {
        const output = await converter.run(buildJob(source, current))
        if (superseded || !output) return
        const made: Preview = { source, key, pattern: toPattern(source, output.result), ms: output.ms, mode: output.mode }
        setPreview(made)
        settle(made)
        setError(null)
        setPending(false)
        // One line per image: dragging a slider would otherwise fill the log.
        if (loggedRef.current !== source) {
          loggedRef.current = source
          log.info('image preview ready', { width: current.width, height: current.height, colors: output.result.palette.length, ms: output.ms, mode: output.mode })
        }
      } catch (failure) {
        if (superseded) return
        log.error('image preview failed', failure)
        setError(failure instanceof Error ? failure.message : t('msg.unknownError'))
        setPending(false)
        settle(null)
      }
    }, SETTLE_MS)
    return () => { superseded = true; clearTimeout(timer); settle(null) }
  }, [attempt, converter, key, settle, source])

  /** Convert again with the same settings, after a failure. */
  const retry = useCallback(() => setAttempt(count => count + 1), [])

  /**
   * The preview for the current settings, waiting for it if it is still being made.
   * Resolves null when there is none: nothing to convert, the conversion failed, or the settings changed meanwhile.
   */
  const current = useCallback((): Promise<Preview | null> => {
    if (!source || !key) return Promise.resolve(null)
    if (preview?.key === key) return Promise.resolve(preview)
    if (!pending) return Promise.resolve(null)
    return new Promise(resolve => waiters.current.push({ key, resolve }))
  }, [key, pending, preview, source])

  return { preview, pending, error, key, current, retry }
}
