import { ipcRenderer } from 'electron'
import { samplePageText } from './across-text.ts'

// This isolated preload receives no search phrase, other tabs or browser state.
if (process.isMainFrame)
  ipcRenderer.on('across-sample', (_event, key: string, url: string) => {
    let sample
    try {
      if (location.href === url && window === window.top) sample = samplePageText()
    } catch {
      // A document can be torn down while the panel is opening.
    }
    ipcRenderer.send('across-response', key, sample)
  })
