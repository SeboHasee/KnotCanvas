/** Runs image conversion off the UI thread so the editor stays responsive while settings change. */
import { convertImageIndexed } from './conversion.ts'
import type { ConversionOptions, IndexedConversionResult } from './conversion.ts'

export type ConversionRequest = {
  id: number
  rgba: Uint8ClampedArray
  sourceWidth: number
  sourceHeight: number
  options: ConversionOptions
}
export type ConversionResponse = { id: number; result: IndexedConversionResult } | { id: number; error: string }

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<ConversionRequest>) => void) | null
  postMessage(message: ConversionResponse, transfer?: Transferable[]): void
}

scope.onmessage = event => {
  const { id, rgba, sourceWidth, sourceHeight, options } = event.data
  try {
    const result = convertImageIndexed(rgba, sourceWidth, sourceHeight, options)
    scope.postMessage({ id, result }, [result.indices.buffer])
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
}
