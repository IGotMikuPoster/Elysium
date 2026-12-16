import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge } from './shared.ts'

const bridge: Bridge = {
  state: () => ipcRenderer.invoke('state'),
  sites: (id, request) => ipcRenderer.invoke('sites', id, request),
  across: (id, request) => ipcRenderer.invoke('across', id, request),
  saved: (id, request) => ipcRenderer.invoke('saved', id, request),
  capture: (id, request) => ipcRenderer.invoke('capture', id, request),
  print: (id, request) => ipcRenderer.invoke('print', id, request),
  memoryUsage: () => ipcRenderer.invoke('memoryUsage'),
  memory: (space, request) => ipcRenderer.invoke('memory', space, request),
  themes: (space, request) => ipcRenderer.invoke('themes', space, request),
  history: (space, request) => ipcRenderer.invoke('history', space, request),
  tabGroups: (space, request) => ipcRenderer.invoke('tabGroups', space, request),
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
