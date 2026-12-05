/**
 * Everything the editor needs from its host. The UI must not touch file inputs,
 * downloads, localStorage, dialogs or window lifecycle directly; it goes through
 * this interface so the browser build and the desktop build share one editor.
 */
export interface SaveRequest {
  suggestedName: string
  data: string | Blob
  mimeType: string
  /** Human-readable file type shown in a native save dialog. */
  filterName: string
  /** Extensions without the dot, e.g. `['knotcanvas']`. */
  extensions: string[]
}

export interface PickedFile {
  name: string
  size: number
  text(): Promise<string>
  blob: Blob
}

export interface KeyValueStorage {
  /** Returns null when the key is absent. Throws when storage is unavailable. */
  get(key: string): string | null
  /** Throws when the value cannot be stored. */
  set(key: string, value: string): void
}

export interface Platform {
  readonly kind: 'browser' | 'desktop'
  readonly storage: KeyValueStorage
  /** Ask the user for one file. Resolves null when cancelled. */
  pickFile(accept: string): Promise<PickedFile | null>
  /** Save data to a user-chosen location. `cancelled` means nothing was written. */
  saveFile(request: SaveRequest): Promise<'saved' | 'cancelled'>
  /** Ask an OK/Cancel question. Resolves true for OK; rejects when no dialog can be shown. */
  confirm(message: string): Promise<boolean>
  print(): void
  /** Warn before the window closes while `isDirty()` is true. Returns an unsubscribe function. */
  guardUnsavedChanges(isDirty: () => boolean, message: string): () => void
  /** Append finished log lines to a persistent log file. Absent where there is none (browser). */
  readonly appendLog?: (lines: string[]) => Promise<void>
  /** Show the folder holding the log files. Absent where there is none (browser). */
  readonly openLogFolder?: () => Promise<void>
}
