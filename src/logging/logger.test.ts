import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LOG_CAPACITY, captureGlobalErrors, formatEntry, log, logEntries, logText, resetLog, setLogSink } from './logger.ts'

const quiet = <T>(run: () => T): T => {
  const saved = { info: console.info, warn: console.warn, error: console.error }
  console.info = console.warn = console.error = () => {}
  try { return run() } finally { Object.assign(console, saved) }
}

test('entries are kept in order and capped', () => {
  resetLog()
  quiet(() => { for (let i = 0; i < LOG_CAPACITY + 10; i++) log.info(`event ${i}`) })
  const entries = logEntries()
  assert.equal(entries.length, LOG_CAPACITY)
  assert.equal(entries[0].event, 'event 10')
  assert.equal(entries.at(-1)!.event, `event ${LOG_CAPACITY + 9}`)
})

test('details are described on one line', () => {
  resetLog()
  quiet(() => {
    log.warn('object', { width: 3 })
    log.error('failure', new Error('broken\nbadly'))
    log.info('long', 'x'.repeat(5000))
  })
  const [object, failure, long] = logEntries()
  assert.equal(object.details, '{"width":3}')
  assert.match(failure.details!, /^Error: broken/)
  assert.ok(long.details!.length <= 2001)
  for (const line of logText().trim().split('\n')) assert.match(line, /^\d{4}-\d\d-\d\dT[^ ]+ (INFO |WARN |ERROR) /)
  assert.equal(formatEntry({ time: 'T', level: 'warn', event: 'e', details: 'a\nb' }), 'T WARN  e a | b')
})

test('errors reach the sink at once, other entries are batched', async () => {
  resetLog()
  const received: string[][] = []
  setLogSink(lines => { received.push(lines) })
  quiet(() => { log.info('one'); log.info('two') })
  assert.equal(received.length, 0)
  quiet(() => log.error('three'))
  assert.equal(received.length, 1)
  assert.equal(received[0].length, 3)
  quiet(() => log.info('four'))
  await new Promise(resolve => setTimeout(resolve, 400))
  assert.equal(received.length, 2)
  assert.match(received[1][0], /INFO {2}four$/)
  resetLog()
})

test('a failing sink never throws into the caller', async () => {
  resetLog()
  setLogSink(() => { throw new Error('disk full') })
  quiet(() => log.error('still fine'))
  setLogSink(() => Promise.reject(new Error('disk full')))
  quiet(() => log.error('still fine'))
  await new Promise(resolve => setTimeout(resolve, 10))
  resetLog()
})

test('global errors and rejections are captured until stopped', () => {
  resetLog()
  const listeners = new Map<string, (event: unknown) => void>()
  const target = {
    addEventListener: (type: string, listener: (event: unknown) => void) => { listeners.set(type, listener) },
    removeEventListener: (type: string) => { listeners.delete(type) },
  } as unknown as Window
  const stop = captureGlobalErrors(target)
  quiet(() => {
    listeners.get('error')!({ error: new Error('boom') })
    listeners.get('unhandledrejection')!({ reason: 'nope' })
  })
  assert.deepEqual(logEntries().map(entry => entry.event), ['uncaught error', 'unhandled promise rejection'])
  stop()
  assert.equal(listeners.size, 0)
  resetLog()
})
