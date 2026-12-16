import type { BrowserWindow, WebContents } from 'electron'
import { webURL, FULLSCREEN_BAR_HEIGHT, type FullscreenState } from './shared.ts'

type Target = { id: number; space: string; url: string; contents?: WebContents }
type Mode = {
  space: string
  id: number
  screen: FullscreenState
  document?: { contents: WebContents; resumeBrowser: boolean }
}
type Frame = { requestingUrl?: string; isMainFrame: boolean }

// Exit through the top document, which also owns the fullscreen iframe when a
// player is embedded. The isolated world avoids using a site's JS overrides.
function exitDocument(contents: WebContents) {
  if (contents.isDestroyed()) return
  // A player can expand inside an already expanded container. Each call pops
  // only one element. Stop if the document makes no progress.
  void contents
    .executeJavaScriptInIsolatedWorld(437, [
      {
        code: `(async () => {
        const seen = new Set()
        while (document.fullscreenElement && !seen.has(document.fullscreenElement)) {
          seen.add(document.fullscreenElement)
          await document.exitFullscreen()
        }
      })()`,
      },
    ])
    .catch(() => {
      /* The document can disappear on close or navigation. */
    })
}

function origin(url: string) {
  return webURL(url)?.origin ?? ''
}

export class Fullscreen {
  private host: BrowserWindow
  private target: () => Target | null
  private refresh: () => void
  private focus: () => void
  private mode?: Mode
  private pending?: { contents: WebContents; origin: string }
  private timer?: ReturnType<typeof setTimeout>
  private held = false
  private edgeSource?: WebContents
  private admission?: ReturnType<typeof setTimeout>

  constructor(host: BrowserWindow, target: () => Target | null, refresh: () => void, focus: () => void) {
    this.host = host
    this.target = target
    this.refresh = refresh
    this.focus = focus
    host.on('leave-full-screen', () => {
      if (this.mode) this.exit()
    })
    host.on('focus', () => this.reveal())
    host.on('blur', () => this.clearAdmission())
  }

  get snapshot() {
    return this.mode?.screen ?? null
  }
  get inset() {
    return this.mode ? (this.mode.screen.bar ? FULLSCREEN_BAR_HEIGHT : 0) : undefined
  }

  // Chromium requires user activation. Never grant automatic-fullscreen,
  // keyboardLock, pointerLock, or a request from a detached/background view.
  canRequest(contents: WebContents | null, permission: string, frame: Frame) {
    if (
      permission !== 'fullscreen' ||
      !contents ||
      contents.isDestroyed() ||
      !this.host.isFocused() ||
      !contents.isFocused()
    )
      return false
    const here = this.target()
    if (here?.contents !== contents || !origin(here.url)) return false
    const source = origin(frame.requestingUrl ?? '')
    return !!source && (!frame.isMainFrame || source === origin(contents.getURL()))
  }
  request(contents: WebContents, permission: string, frame: Frame) {
    if (!this.canRequest(contents, permission, frame)) return false
    const source = origin(frame.requestingUrl!)
    if (this.mode?.document)
      return this.mode.document.contents === contents && this.mode.screen.origin === source
    if (this.pending) return false
    this.pending = { contents, origin: source }
    // A withdrawn request may never produce an enter event.
    this.admission = setTimeout(() => this.clearAdmission(), 3000)
    return true
  }
  private clearAdmission() {
    this.pending = undefined
    clearTimeout(this.admission)
  }

  watch(contents: WebContents) {
    contents.on('enter-html-full-screen', () => {
      const entry = this.pending
      if (entry?.contents === contents) this.clearAdmission()
      const here = this.target()
      if (
        !entry ||
        entry.contents !== contents ||
        here?.contents !== contents ||
        !this.host.isFocused() ||
        !contents.isFocused()
      ) {
        exitDocument(contents)
        return
      }
      this.enter(here, entry.origin, {
        contents,
        resumeBrowser: this.mode?.document?.resumeBrowser ?? !!this.mode,
      })
    })
    contents.on('leave-html-full-screen', () => {
      if (this.mode?.document?.contents !== contents) return
      const here = this.target()
      if (this.mode.document.resumeBrowser && here?.contents === contents) this.enter(here, origin(here.url))
      else this.exit({ documentEnded: true })
    })
    contents.on('did-start-navigation', (event) => {
      if (!event.isMainFrame || event.isSameDocument) return
      if (this.pending?.contents === contents) this.clearAdmission()
      if (this.mode?.document?.contents === contents) this.exit()
    })
    contents.once('destroyed', () => {
      if (this.pending?.contents === contents) this.clearAdmission()
      if (this.mode?.document?.contents === contents) this.exit({ focus: false, documentEnded: true })
    })
  }
  private onMouse = (_event: Electron.Event, input: Electron.MouseInputEvent) => {
    if (this.mode && !this.mode.screen.bar && input.type === 'mouseMove' && input.y >= 0 && input.y <= 2)
      this.reveal()
  }
  private watchEdge(contents?: WebContents) {
    if (this.edgeSource === contents) return
    this.edgeSource?.off('before-mouse-event', this.onMouse)
    this.edgeSource = contents
    contents?.on('before-mouse-event', this.onMouse)
  }

  private scheduleHide(ms: number) {
    clearTimeout(this.timer)
    if (this.held) return
    this.timer = setTimeout(() => {
      if (!this.mode || this.held) return
      this.mode.screen.bar = false
      this.refresh()
    }, ms)
  }
  reveal() {
    if (!this.mode) return
    this.mode.screen.bar = true
    this.scheduleHide(3500)
    this.refresh()
  }
  hover(inside: boolean) {
    if (!this.mode?.screen.bar || typeof inside !== 'boolean') return
    this.held = inside
    this.scheduleHide(1400)
  }

  private enter(here: Target, source: string, document?: Mode['document']) {
    this.mode = {
      space: here.space,
      id: here.id,
      document,
      screen: { kind: document ? 'page' : 'browser', origin: source, bar: true },
    }
    this.held = false
    this.watchEdge(here.contents ?? this.host.webContents)
    if (!this.host.isFullScreen()) this.host.setFullScreen(true)
    this.reveal()
    this.focus()
  }
  toggle() {
    if (this.mode) return this.exit()
    const here = this.target()
    if (here) this.enter(here, origin(here.url))
  }
  exit({ focus = true, documentEnded = false } = {}) {
    this.clearAdmission()
    const prev = this.mode
    if (!prev) return
    this.mode = undefined
    clearTimeout(this.timer)
    this.held = false
    this.watchEdge()
    if (!documentEnded && prev.document) exitDocument(prev.document.contents)
    if (this.host.isFullScreen()) this.host.setFullScreen(false)
    this.refresh()
    if (focus) this.focus()
  }
  // Called before laying out native views. Browser fullscreen follows regular tab
  // changes. Page fullscreen is owned by just the requesting document.
  sync() {
    if (!this.mode && !this.pending) return
    const here = this.target()
    if (this.pending && this.pending.contents !== here?.contents) this.clearAdmission()
    const prev = this.mode
    if (!prev) return
    if (!here || here.space !== prev.space || (prev.document && here.contents !== prev.document.contents)) {
      this.exit({ focus: false })
      return
    }
    this.watchEdge(here.contents ?? this.host.webContents)
    const source = origin(here.url)
    if (!prev.document && (here.id !== prev.id || source !== prev.screen.origin)) {
      prev.id = here.id
      prev.screen.origin = source
      prev.screen.bar = true
      this.scheduleHide(3500)
    }
  }
  dispose() {
    clearTimeout(this.timer)
    this.clearAdmission()
    this.watchEdge()
    this.mode = undefined
  }
}
