import type { Platform } from './types'

/** Browser host: file inputs, downloads, localStorage and browser dialogs. */
export const browserPlatform: Platform = {
  kind: 'browser',

  storage: {
    get: key => localStorage.getItem(key),
    set: (key, value) => localStorage.setItem(key, value),
  },

  pickFile(accept) {
    return new Promise(resolve => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = accept
      input.addEventListener('change', () => {
        const file = input.files?.[0]
        resolve(file ? { name: file.name, size: file.size, text: () => file.text(), blob: file } : null)
      })
      input.addEventListener('cancel', () => resolve(null))
      input.click()
    })
  },

  saveFile({ suggestedName, data, mimeType }) {
    const url = URL.createObjectURL(new Blob([data], { type: mimeType }))
    const link = document.createElement('a')
    link.href = url
    link.download = suggestedName
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return Promise.resolve('saved')
  },

  confirm: message => Promise.resolve(window.confirm(message)),

  print: () => window.print(),

  guardUnsavedChanges(isDirty) {
    const warn = (event: BeforeUnloadEvent) => { if (isDirty()) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  },
}
