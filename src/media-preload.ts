import { ipcRenderer } from 'electron'
import { createMediaController } from './media-document.ts'
import type { MediaOperation, MediaReply } from './media-model.ts'

// Only inspect a document when the browser requests its own media controls.
if (process.isMainFrame) {
  let controller: ReturnType<typeof createMediaController> | undefined
  ipcRenderer.on('media-request', async (_event, key: string, url: string, operation: MediaOperation) => {
    const current = () =>
      window === window.top &&
      location.href === url &&
      (location.protocol === 'http:' || location.protocol === 'https:')
    const unavailable: MediaReply = { players: [], error: 'This page is unavailable.' }
    let reply = unavailable
    try {
      if (current()) {
        controller ??= createMediaController(document)
        const result = await controller(operation)
        if (current()) reply = result
      }
    } catch {
      // The document can be replaced while a play request is pending.
    }
    ipcRenderer.send('media-response', key, reply)
  })
}
