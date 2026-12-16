import type { Input } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  moveSwitch,
  RecentTabs,
  validSwitchAction,
  type SwitchMode,
  type SwitchStep,
  type SwitcherState,
} from './switcher-model.ts'

type Hooks = {
  reveal: () => void
  changed: () => void
  finish: (id?: number) => void
}
type Key = Pick<Input, 'type' | 'key' | 'control' | 'alt' | 'shift' | 'meta'>
const moves = new Map<string, SwitchStep>([
  ['arrowleft', 'previous'],
  ['arrowright', 'next'],
  ['arrowup', 'up'],
  ['arrowdown', 'down'],
  ['home', 'first'],
  ['end', 'last'],
  ['pageup', 'pagePrevious'],
  ['pagedown', 'pageNext'],
])

// One Ctrl hold is a single selection. Delay the panel so quick taps
// never cover the page or attach intermediate (possibly sleeping) tabs.
export class TabSwitcher {
  private recent = new RecentTabs()
  private active = 0
  private space = ''
  private ids: number[] = []
  private hooks: Hooks
  private view?: SwitcherState
  private timer?: ReturnType<typeof setTimeout>
  previous?: number

  constructor(hooks: Hooks) {
    this.hooks = hooks
  }

  get snapshot() {
    return this.timer ? undefined : this.view
  }

  get cycling() {
    return this.view?.held === true
  }

  get pending() {
    return !!this.timer
  }

  remove(space: string) {
    this.recent.remove(space)
  }

  // Title, audio and network updates leave selection alone. A structural
  // change or activation invalidates the entire gesture, including its timer.
  sync(space: string, ids: number[], active: number) {
    if (
      this.active === active &&
      this.space === space &&
      this.ids.length === ids.length &&
      this.ids.every((id, i) => id === ids[i])
    )
      return
    this.reset()
    this.active = active
    this.space = space
    this.ids = ids
    this.recent.observe(space, ids, active)
    this.previous = this.recent.previous(space, ids, active)
  }

  reset() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.view = undefined
  }

  open(mode: SwitchMode) {
    if (this.view) return
    const order = mode === 'recent' ? 'recent' : 'ordered'
    this.view = {
      id: randomUUID(),
      ids: this.recent.order(this.space, this.ids, this.active, order),
      selected: this.active,
      held: false,
      order,
    }
  }

  private finish(tab?: number) {
    const view = this.view
    if (!view || (tab !== undefined && !view.ids.includes(tab))) return
    const visible = !!this.snapshot
    this.reset()
    if (visible || (tab !== undefined && tab !== this.active)) this.hooks.finish(tab)
  }

  private move(step: SwitchStep) {
    if (!this.view) return
    this.view.selected = moveSwitch(this.view, step)
    if (this.snapshot) this.hooks.changed()
  }

  cycle(mode: SwitchMode, reverse: boolean) {
    if (!this.view) {
      if (this.ids.length < 2) return
      this.open(mode)
      this.timer = setTimeout(() => {
        this.timer = undefined
        this.hooks.reveal()
      }, 180)
    }
    if (!this.view) return
    this.view.held = true
    this.move(reverse ? 'previous' : 'next')
  }

  action(id: unknown, action: unknown) {
    const view = this.snapshot
    if (!view || id !== view.id || !validSwitchAction(action)) return
    switch (action.type) {
      case 'open':
        return this.finish(action.tab)
      case 'cancel':
        return this.finish()
      case 'page':
        return this.move(action.step === 1 ? 'pageNext' : 'pagePrevious')
      case 'order':
        view.order = action.value
        view.ids = this.recent.order(this.space, this.ids, this.active, view.order)
        this.hooks.changed()
    }
  }

  input(input: Key) {
    const view = this.view
    if (!view) return false
    const key = input.key.toLowerCase()
    if (input.type === 'keyUp') {
      if (view.held && key === 'control') {
        this.finish(view.selected)
        return true
      }
      return false
    }
    if (input.type !== 'keyDown') return false
    if (key === 'escape') {
      this.finish()
      return true
    }
    if (key === 'tab' && input.control && !input.alt && !input.meta) {
      this.cycle(view.order, input.shift)
      return true
    }
    if (key === 'enter' && view.held) {
      this.finish(view.selected)
      return true
    }
    const step = moves.get(key)
    if (step && !input.alt && !input.meta && (!input.control || view.held)) {
      this.move(step)
      return true
    }
    // Ordinary Tab and Enter still reach the dialog's buttons in manual mode.
    // While cycling, keep other chords away from the hidden source tab.
    return view.held && key !== 'shift' && key !== 'control'
  }
}
