import { ipcRenderer } from 'electron'

// Isolated main-frame preload. Send a one-bit signal, never the field, its contents or a key.
if (process.isMainFrame) {
  function edited() {
    window.removeEventListener('input', edited, true)
    window.removeEventListener('change', edited, true)
    ipcRenderer.send('document-edited')
  }
  window.addEventListener('input', edited, true)
  window.addEventListener('change', edited, true)
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) edited()
  })
}
