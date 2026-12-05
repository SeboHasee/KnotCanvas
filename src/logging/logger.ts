/**
 * Small diagnostic log. Entries are kept in memory (the most recent
 * `LOG_CAPACITY`), mirrored to the developer console and handed to an optional
 * sink, which the desktop build uses to append them to a log file.
 *
 * Log what happened, never pattern content or file contents.
 */
export type LogLevel = 'info' | 'warn' | 'error'
export type LogEntry = { time: string; level: LogLevel; event: string; details?: string }
export type LogSink = (lines: string[]) => Promise<void> | void

export const LOG_CAPACITY = 500
const MAX_DETAILS = 2000
const FLUSH_DELAY_MS = 250

const entries: LogEntry[] = []
let sink: LogSink | undefined
let pending: string[] = []
let timer: ReturnType<typeof setTimeout> | undefined

function describe(details: unknown): string | undefined {
  if (details === undefined) return undefined
  let text: string
  if (details instanceof Error) text = `${details.name}: ${details.message}${details.stack ? `\n${details.stack}` : ''}`
  else if (typeof details === 'string') text = details
  else {
    try { text = JSON.stringify(details) ?? String(details) } catch { text = String(details) }
  }
  return text.length > MAX_DETAILS ? `${text.slice(0, MAX_DETAILS)}…` : text
}

/** One line per entry; line breaks inside details are escaped so a line is always one entry. */
export function formatEntry(entry: LogEntry): string {
  const details = entry.details ? ` ${entry.details.replace(/\r?\n/g, ' | ')}` : ''
  return `${entry.time} ${entry.level.toUpperCase().padEnd(5)} ${entry.event}${details}`
}

function flush(): void {
  if (timer) clearTimeout(timer)
  timer = undefined
  if (!sink || pending.length === 0) return
  const lines = pending
  pending = []
  try {
    void Promise.resolve(sink(lines)).catch(error => console.warn('KnotCanvas: log sink failed', error))
  } catch (error) {
    console.warn('KnotCanvas: log sink failed', error)
  }
}

function write(level: LogLevel, event: string, details?: unknown): void {
  const entry: LogEntry = { time: new Date().toISOString(), level, event, details: describe(details) }
  entries.push(entry)
  if (entries.length > LOG_CAPACITY) entries.splice(0, entries.length - LOG_CAPACITY)
  const consoleMethod = level === 'error' ? console.error : level === 'warn' ? console.warn : console.info
  consoleMethod(`KnotCanvas: ${event}`, ...(entry.details ? [entry.details] : []))
  if (sink) {
    pending.push(formatEntry(entry))
    // Errors are written at once: the app may be about to stop.
    if (level === 'error') flush()
    else timer ??= setTimeout(flush, FLUSH_DELAY_MS)
  }
}

export const log = {
  info: (event: string, details?: unknown) => write('info', event, details),
  warn: (event: string, details?: unknown) => write('warn', event, details),
  error: (event: string, details?: unknown) => write('error', event, details),
}

/** Also route new entries to `next`, for example a log file. Pass undefined to stop. */
export function setLogSink(next: LogSink | undefined): void {
  if (timer) clearTimeout(timer)
  timer = undefined
  pending = []
  sink = next
}

/** Everything still in memory, oldest first, as text suitable for a bug report. */
export function logText(): string {
  return entries.map(formatEntry).join('\n') + '\n'
}

export function logEntries(): readonly LogEntry[] {
  return entries
}

type EventTarget = Pick<Window, 'addEventListener' | 'removeEventListener'>

/** Record uncaught errors and unhandled promise rejections. Returns a function that stops it. */
export function captureGlobalErrors(target: EventTarget): () => void {
  const onError = (event: ErrorEvent) => {
    log.error('uncaught error', event.error ?? `${event.message} (${event.filename}:${event.lineno}:${event.colno})`)
  }
  const onRejection = (event: PromiseRejectionEvent) => log.error('unhandled promise rejection', event.reason)
  target.addEventListener('error', onError)
  target.addEventListener('unhandledrejection', onRejection)
  return () => {
    target.removeEventListener('error', onError)
    target.removeEventListener('unhandledrejection', onRejection)
  }
}

/** Forget all entries and the sink. For tests. */
export function resetLog(): void {
  entries.length = 0
  setLogSink(undefined)
}
