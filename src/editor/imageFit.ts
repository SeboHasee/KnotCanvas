/** Pure sizing helpers for turning an image into a grid of knots. */
import { matchAspect } from './tools.ts'

/** What happens when the knot grid and the image have different proportions. */
export type FitMode = 'fill' | 'fit' | 'stretch'
export type Size = { width: number; height: number }
export type Placement = { x: number; y: number; width: number; height: number }

/** Roughly how many source pixels are sampled for one conversion. */
const WORKING_PIXELS = 1_000_000
const MAX_WORKING_SCALE = 8

/**
 * Knot dimensions with the image's proportions, keeping the side the user set
 * when the limits allow it.
 */
export function resolutionFor(imageWidth: number, imageHeight: number, side: { width: number } | { height: number }): Size {
  if ('width' in side) return matchAspect(imageWidth, imageHeight, side.width)
  const turned = matchAspect(imageHeight, imageWidth, side.height)
  return { width: turned.height, height: turned.width }
}

/**
 * Whole number of source pixels sampled per knot along each axis. Averaging a
 * block of pixels per knot gives smoother colors than picking one pixel.
 */
export function workingScale(width: number, height: number): number {
  return Math.max(1, Math.min(MAX_WORKING_SCALE, Math.floor(Math.sqrt(WORKING_PIXELS / (width * height)))))
}

/** Where to draw the image on a surface of the given size. Parts outside the surface are cropped. */
export function placeImage(imageWidth: number, imageHeight: number, surface: Size, fit: FitMode): Placement {
  if (fit === 'stretch') return { x: 0, y: 0, width: surface.width, height: surface.height }
  const scales = [surface.width / imageWidth, surface.height / imageHeight]
  const scale = fit === 'fill' ? Math.max(...scales) : Math.min(...scales)
  const width = imageWidth * scale
  const height = imageHeight * scale
  return { x: (surface.width - width) / 2, y: (surface.height - height) / 2, width, height }
}
