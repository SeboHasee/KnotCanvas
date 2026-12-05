import { t } from '../i18n'
import { log } from '../logging/logger'
import { browserPlatform } from './browser'
import type { Platform } from './types'

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core')
  return core.invoke<T>(command, args)
}

/**
 * Desktop (Tauri) host. Saving goes through one native command that shows the
 * save dialog and writes the file atomically; the webview never receives a path.
 * File picking and storage use the webview's own implementations.
 *
 * Confirmations call the dialog plugin's `message` command directly. The plugin
 * also replaces `window.confirm` with an asynchronous version of that call, so
 * `window.confirm` returns a Promise in this build and must not be used.
 */
export const desktopPlatform: Platform = {
  ...browserPlatform,
  kind: 'desktop',

  async saveFile({ suggestedName, data, filterName, extensions }) {
    const { invoke: invokeRaw } = await import('@tauri-apps/api/core')
    const bytes = new Uint8Array(await new Blob([data]).arrayBuffer())
    const saved = await invokeRaw<boolean>('save_file', bytes, {
      headers: {
        'x-suggested-name': encodeURIComponent(suggestedName),
        'x-filter-name': encodeURIComponent(filterName),
        'x-extensions': extensions.join(','),
      },
    })
    return saved ? 'saved' : 'cancelled'
  },

  async confirm(message) {
    const answer = await invoke<string>('plugin:dialog|message', {
      message, title: t('app.name'), kind: 'warning', buttons: 'OkCancel',
    })
    return answer === 'Ok'
  },

  guardUnsavedChanges(isDirty, message) {
    let active = true
    let unlisten: (() => void) | undefined
    void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      // Tauri waits for this handler before it closes the window.
      const stop = await getCurrentWindow().onCloseRequested(async event => {
        if (!isDirty()) return
        let close = false
        try {
          close = await desktopPlatform.confirm(message)
        } catch (error) {
          // Never trap the user in the window: recovery data already holds the latest edit.
          log.error('close confirmation failed', error)
          close = true
        }
        if (!close) event.preventDefault()
      })
      if (active) unlisten = stop
      else stop()
    })
    return () => { active = false; unlisten?.() }
  },

  appendLog: lines => invoke<void>('append_log', { lines }),

  openLogFolder: () => invoke<void>('open_log_folder'),
}
