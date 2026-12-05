import { convertImageIndexed } from '../engine/conversion'
import type { IndexedConversionResult } from '../engine/conversion'
import type { ConversionRequest, ConversionResponse } from '../engine/conversion.worker'
import { log } from '../logging/logger'

export type ConversionJob = Omit<ConversionRequest, 'id'>
export type ConversionOutput = { result: IndexedConversionResult; ms: number; mode: 'worker' | 'main' }

/** Convert on the calling thread. Blocks until done. */
export function convertNow(job: ConversionJob): ConversionOutput {
  const started = performance.now()
  const result = convertImageIndexed(job.rgba, job.sourceWidth, job.sourceHeight, job.options)
  return { result, ms: Math.round(performance.now() - started), mode: 'main' }
}

/**
 * Converts in a background worker, one job at a time. A new job cancels the
 * one in progress, whose promise then resolves to null. If the worker cannot
 * be started or fails, jobs run on the calling thread instead.
 */
export function createPreviewConverter() {
  let worker: Worker | null = null
  let workerUnavailable = false
  let active: { id: number; settle: (output: ConversionOutput | null) => void } | null = null
  let lastId = 0

  function cancel() {
    if (!active) return
    active.settle(null)
    active = null
    // The only way to stop a conversion that is already running.
    worker?.terminate()
    worker = null
  }

  function run(job: ConversionJob): Promise<ConversionOutput | null> {
    cancel()
    if (!worker && !workerUnavailable) {
      try {
        worker = new Worker(new URL('../engine/conversion.worker.ts', import.meta.url), { type: 'module' })
      } catch (error) {
        workerUnavailable = true
        log.warn('conversion worker could not be started; converting on the main thread', error)
      }
    }
    const current = worker
    if (!current) return Promise.resolve().then(() => convertNow(job))
    return new Promise((resolve, reject) => {
      const id = ++lastId
      const started = performance.now()
      active = { id, settle: resolve }
      current.onmessage = (event: MessageEvent<ConversionResponse>) => {
        if (active?.id !== id || event.data.id !== id) return
        active = null
        if ('error' in event.data) reject(new Error(event.data.error))
        else resolve({ result: event.data.result, ms: Math.round(performance.now() - started), mode: 'worker' })
      }
      current.onerror = event => {
        workerUnavailable = true
        log.warn('conversion worker failed; converting on the main thread', event.message)
        current.terminate()
        if (worker === current) worker = null
        if (active?.id !== id) return
        active = null
        try { resolve(convertNow(job)) } catch (error) { reject(error) }
      }
      current.postMessage({ id, ...job } satisfies ConversionRequest)
    })
  }

  return { run, cancel, dispose: cancel }
}
