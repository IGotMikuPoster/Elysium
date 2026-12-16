import { randomUUID } from 'node:crypto'
import type { WebContents, IpcMainEvent } from 'electron'
import {
  hideCSS,
  validOptions,
  type HiddenResult,
  type PickerState,
  type PickerAction,
} from './hide-model.ts'

const expired = { error: 'The page changed. Pick the element again.' }

// The page preload can suggest candidates and verify their identity. Only
// a button in browser chrome can commit one of them to the host's rules.
export class ElementPicker {
  readonly snapshot: PickerState
  readonly valid: () => boolean
  private wc: WebContents
  private changed: () => void
  private previewKey?: string
  private generation = 0
  private pending?: { token: string; finish: (valid: boolean) => void }
  private disposed = false

  constructor(wc: WebContents, host: string, current: () => boolean, changed: () => void) {
    this.wc = wc
    this.changed = changed
    this.snapshot = { id: randomUUID(), host, options: [], index: 0, preview: false, busy: false }
    this.valid = () => !this.disposed && !wc.isDestroyed() && current()
    wc.ipc.on('picked-element', this.picked)
    wc.ipc.on('picked-confirm', this.confirm)
  }

  begin(point?: { x: number; y: number }) {
    this.send({ action: 'begin', point })
  }

  private send(message: Record<string, unknown>) {
    if (!this.wc.isDestroyed()) this.wc.send('pick-element', { ...message, id: this.snapshot.id })
  }

  private picked = (event: IpcMainEvent, value: unknown) => {
    if (!this.valid() || event.senderFrame !== this.wc.mainFrame || !value || typeof value !== 'object')
      return
    const data = value as { id?: string; options?: unknown; error?: string }
    const state = this.snapshot
    if (data.id !== state.id || state.preview) return
    this.generation++
    this.pending?.finish(false)
    state.index = 0
    if (validOptions(data.options)) {
      state.options = data.options.map(({ selector, matches }) => ({ selector, matches }))
      state.error = undefined
    } else {
      state.options = []
      state.error = 'Pick a distinct page element outside forms and editors.'
    }
    this.changed()
  }

  private confirm = (event: IpcMainEvent, result: { id: string; token: string; valid: boolean }) => {
    if (!this.valid() || event.senderFrame !== this.wc.mainFrame || result?.id !== this.snapshot.id) return
    if (this.pending && result.token === this.pending.token) this.pending.finish(result.valid === true)
  }

  private verify(selector: string) {
    return new Promise<boolean>((resolve) => {
      const token = randomUUID()
      const finish = (ok: boolean) => {
        if (this.pending?.token !== token) return
        clearTimeout(timer)
        this.pending = undefined
        resolve(ok)
      }
      const timer = setTimeout(() => finish(false), 1800)
      this.pending = { token, finish }
      this.send({ action: 'verify', index: this.snapshot.index, selector, token })
    })
  }

  private clearPreview() {
    const key = this.previewKey
    this.previewKey = undefined
    this.snapshot.preview = false
    if (key && !this.wc.isDestroyed()) void this.wc.removeInsertedCSS(key).catch(() => {})
  }

  async run(request: unknown, save: (host: string, selector: string) => HiddenResult): Promise<HiddenResult> {
    if (!this.valid() || !request || typeof request !== 'object' || Array.isArray(request)) return expired
    const action = request as PickerAction
    const fields = action.type === 'select' || action.type === 'preview' ? 2 : 1
    if (!Object.hasOwn(action, 'type') || Object.keys(action).length !== fields) return expired
    const state = this.snapshot
    if (state.busy) return { error: 'Wait for the current change to finish.' }
    state.error = undefined
    if (action.type === 'retry') {
      this.clearPreview()
      state.options = []
      state.index = 0
      this.send({ action: 'retry' })
      this.changed()
      return {}
    }
    if (action.type === 'select' && Number.isInteger(action.index) && state.options[action.index]) {
      this.clearPreview()
      state.index = action.index
      this.send({ action: 'select', index: state.index })
      this.changed()
      return {}
    }
    const option = state.options[state.index]
    if (!option) return { error: 'Select an element on the page first.' }
    if (action.type === 'preview' && action.value === false) {
      this.clearPreview()
      this.send({ action: 'preview', value: false })
      this.changed()
      return {}
    }
    if (action.type !== 'save' && !(action.type === 'preview' && action.value === true && !state.preview))
      return expired
    const generation = this.generation
    const live = () => this.valid() && this.generation === generation
    state.busy = true
    this.changed()
    try {
      if (!(await this.verify(option.selector)) || !live()) return expired
      if (action.type === 'save') return save(state.host, option.selector)
      const key = await this.wc.insertCSS(hideCSS([option.selector]), { cssOrigin: 'user' })
      if (!live()) {
        if (!this.wc.isDestroyed()) void this.wc.removeInsertedCSS(key).catch(() => {})
        return expired
      }
      this.previewKey = key
      state.preview = true
      this.send({ action: 'preview', value: true })
      return {}
    } catch {
      return expired
    } finally {
      state.busy = false
      if (this.valid()) this.changed()
    }
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.pending?.finish(false)
    this.clearPreview()
    this.send({ action: 'end' })
    if (!this.wc.isDestroyed()) {
      this.wc.ipc.removeListener('picked-element', this.picked)
      this.wc.ipc.removeListener('picked-confirm', this.confirm)
    }
  }
}
