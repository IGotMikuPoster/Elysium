import { ipcRenderer } from 'electron'
import { previewClick } from './peek-target.ts'
import { webURL } from './shared.ts'

// Handle the gesture before a page's click handlers, including links containing images or icons.
if (process.isMainFrame)
  window.addEventListener(
    'click',
    (event) => {
      if (!previewClick(event) || window !== window.top || document.designMode === 'on') return
      for (const element of event.composedPath()) {
        if (!(element instanceof HTMLElement)) continue
        if (element.isContentEditable || element.matches('button, input, select, textarea, label')) return
        if (!(element instanceof HTMLAnchorElement || element instanceof HTMLAreaElement)) continue
        if (element.hasAttribute('download') || !element.getAttribute('href')?.trim()) return
        const url = element.href
        if (!webURL(url)) return
        event.preventDefault()
        event.stopImmediatePropagation()
        ipcRenderer.send('peek-link', url)
        return
      }
    },
    true,
  )
