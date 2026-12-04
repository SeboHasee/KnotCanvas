import { browserPlatform } from './browser'
import type { Platform } from './types'

/**
 * Desktop (Tauri) host. Saving goes through one native command that shows the
 * save dialog and writes the file atomically; the webview never receives a path.
 * File picking, storage and confirm use the webview's own implementations, which
 * are native on Windows.
 */
export const desktopPlatform: Platform = {
  ...browserPlatform,
  kind: 'desktop',

  async saveFile({ suggestedName, data, filterName, extensions }) {
    const { invoke } = await import('@tauri-apps/api/core')
    const bytes = new Uint8Array(await new Blob([data]).arrayBuffer())
    const saved = await invoke<boolean>('save_file', bytes, {
      headers: {
        'x-suggested-name': encodeURIComponent(suggestedName),
        'x-filter-name': encodeURIComponent(filterName),
        'x-extensions': extensions.join(','),
      },
    })
    return saved ? 'saved' : 'cancelled'
  },

  guardUnsavedChanges(isDirty, message) {
    let active = true
    let unlisten: (() => void) | undefined
    void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      const stop = await getCurrentWindow().onCloseRequested(event => {
        if (isDirty() && !window.confirm(message)) event.preventDefault()
      })
      if (active) unlisten = stop
      else stop()
    })
    return () => { active = false; unlisten?.() }
  },
}
