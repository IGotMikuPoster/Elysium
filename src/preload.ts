import { contextBridge, ipcRenderer } from 'electron'
import { prepareWallpaper } from './wallpaper-prepare.ts'
import type { Bridge } from './shared.ts'

// Suppress the switcher's keys here so Chromium still delivers Ctrl up
// to before-input-event. Only the local browser shell receives these events.
let cycling = false
window.addEventListener(
  'keydown',
  (event) => {
    if (!event.ctrlKey || event.key === 'Control') cycling = false
    if (event.ctrlKey && event.key === 'Tab' && !event.altKey && !event.metaKey) {
      if (event.target instanceof Element && event.target.closest('.hotkey-panel, .hotkey-record')) return
      cycling = true
    }
    if (!cycling) return
    event.preventDefault()
    event.stopImmediatePropagation()
  },
  true,
)
window.addEventListener(
  'keyup',
  (event) => {
    if (event.key === 'Control') cycling = false
  },
  true,
)
window.addEventListener('blur', () => {
  cycling = false
})

const bridge: Bridge = {
  state: () => ipcRenderer.invoke('state'),
  peek: (id, action) => ipcRenderer.invoke('peek', id, action),
  sites: (id, request) => ipcRenderer.invoke('sites', id, request),
  media: (id, request) => ipcRenderer.invoke('media', id, request),
  across: (id, request) => ipcRenderer.invoke('across', id, request),
  saved: (id, request) => ipcRenderer.invoke('saved', id, request),
  capture: (id, request) => ipcRenderer.invoke('capture', id, request),
  print: (id, request) => ipcRenderer.invoke('print', id, request),
  cleanup: (id, request) => ipcRenderer.invoke('cleanup', id, request),
  memoryUsage: () => ipcRenderer.invoke('memoryUsage'),
  memory: (space, request) => ipcRenderer.invoke('memory', space, request),
  async wallpaper(id, request) {
    if (request?.type === 'save' || request?.type === 'remove')
      return ipcRenderer.invoke('wallpaper', id, request)
    if (request?.type !== 'choose') return { error: 'Unknown request.' }
    const result = await ipcRenderer.invoke('wallpaper', id, { type: 'choose' })
    if (!result.ticket || !result.bytes) return result
    try {
      const prepared = await prepareWallpaper(result.bytes)
      return await ipcRenderer.invoke('wallpaper', id, { type: 'stage', ticket: result.ticket, ...prepared })
    } catch {
      return { error: 'This picture could not be prepared. Choose a different still image.' }
    }
  },
  trail: (id, request) => ipcRenderer.invoke('trail', id, request),
  hidden: (id, value) => ipcRenderer.invoke('hidden', id, value),
  pick: (id, value) => ipcRenderer.invoke('pick', id, value),
  hotkeys: (id, value) => ipcRenderer.invoke('hotkeys', id, value),
  toolbar: (id, value) => ipcRenderer.invoke('toolbar', id, value),
  engines: (id, request) => ipcRenderer.invoke('engines', id, request),
  themes: (space, request) => ipcRenderer.invoke('themes', space, request),
  history: (space, request) => ipcRenderer.invoke('history', space, request),
  tabGroups: (space, request) => ipcRenderer.invoke('tabGroups', space, request),
  bookmarkBar: (space, tab, request) => ipcRenderer.invoke('bookmarkBar', space, tab, request),
  bookmarks: (request) => ipcRenderer.invoke('bookmarks', request),
  reading: (request) => ipcRenderer.invoke('reading', request),
  searchData: (id, panel) => ipcRenderer.invoke('searchData', id, panel),
  send: (command) => ipcRenderer.send('command', command),
  vault: (command) => ipcRenderer.invoke('vault', command),
  onState: (listener) => {
    const receive = (_event: unknown, state: Parameters<typeof listener>[0]) => listener(state)
    ipcRenderer.on('state', receive)
    return () => {
      ipcRenderer.removeListener('state', receive)
    }
  },
  onSignal: (listener) => {
    const receive = (_event: unknown, signal: Parameters<typeof listener>[0]) => listener(signal)
    ipcRenderer.on('signal', receive)
    return () => {
      ipcRenderer.removeListener('signal', receive)
    }
  },
}
contextBridge.exposeInMainWorld('elysium', bridge)
