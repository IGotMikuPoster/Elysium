import { ipcRenderer } from 'electron'
import { eligibleElement, pickerTargets, stillMatches, type PickerTarget } from './picker-target.ts'

type Point = { x: number; y: number }
type Message = { id: string } & (
  | { action: 'begin'; point?: Point }
  | { action: 'select'; index: number }
  | { action: 'preview'; value: boolean }
  | { action: 'verify'; index: number; selector: string; token: string }
  | { action: 'retry' | 'end' }
)

// Inline properties work even on pages that prohibit authored style sheets.
// The outline lives in a closed shadow root, never on a site's own element.
function layer() {
  const surface = document.createElement('div')
  surface.setAttribute('aria-hidden', 'true')
  const style = surface.style
  style.setProperty('all', 'initial', 'important')
  for (const [key, value] of Object.entries({
    position: 'fixed',
    inset: '0',
    display: 'block',
    'z-index': '2147483647',
    'pointer-events': 'auto',
    overflow: 'hidden',
    cursor: 'crosshair',
  }))
    style.setProperty(key, value, 'important')
  const outline = document.createElement('div')
  Object.assign(outline.style, {
    position: 'absolute',
    display: 'none',
    pointerEvents: 'none',
    boxSizing: 'border-box',
    border: '2px solid #a48aff',
    borderRadius: '4px',
    backgroundColor: 'rgba(145, 114, 255, .18)',
    boxShadow: '0 0 0 1px #201637, inset 0 0 0 1px #201637',
  })
  surface.attachShadow({ mode: 'closed' }).append(outline)
  document.documentElement.append(surface)
  return { surface, outline }
}

function createPicker(id: string) {
  const { surface, outline } = layer()
  let targets: PickerTarget[] = []
  let index = 0
  let preview = false
  let hover: Point | undefined
  let frame = 0
  function elementAt({ x, y }: Point) {
    let node: Element | null | undefined = document.elementsFromPoint(x, y).find((node) => node !== surface)
    // SVG icons and paths belong to their enclosing HTML link or button.
    while (node && !(node instanceof HTMLElement)) node = node.parentElement
    return node && eligibleElement(node) ? node : undefined
  }
  function paint() {
    frame = 0
    const node = targets[index]?.node ?? (hover && elementAt(hover))
    const rect = !preview && node?.isConnected ? node.getBoundingClientRect() : undefined
    if (!rect?.width || !rect.height) {
      outline.style.display = 'none'
      return
    }
    Object.assign(outline.style, {
      display: 'block',
      left: rect.x + 'px',
      top: rect.y + 'px',
      width: rect.width + 'px',
      height: rect.height + 'px',
    })
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(paint)
  }
  const controller = new AbortController()
  const options = { signal: controller.signal, capture: true }
  window.addEventListener(
    'pointermove',
    (event) => {
      if (!event.isTrusted || preview || targets.length) return
      hover = { x: event.clientX, y: event.clientY }
      schedule()
    },
    options,
  )
  window.addEventListener('scroll', schedule, options)
  window.addEventListener('resize', schedule, options)
  return {
    id,
    pick(point: Point) {
      if (preview) return
      hover = undefined
      index = 0
      targets = []
      try {
        const node = elementAt(point)
        if (node) targets = pickerTargets(node)
      } catch {
        // A replaced document or unsupported node offers no valid targets.
      }
      schedule()
      ipcRenderer.send('picked-element', {
        id,
        options: targets.map(({ selector }) => ({ selector, matches: 1 })),
        error: targets.length ? undefined : 'Choose another element with a distinct ID or class.',
      })
    },
    select(next: number) {
      if (!targets[next]) return
      index = next
      // Selecting a larger or smaller container also clears the browser's
      // temporary preview sheet, so resume highlighting the new target.
      this.setPreview(false)
    },
    verify(next: number, selector: string) {
      const target = targets[index]
      return next === index && !!target && target.selector === selector && stillMatches(target, document)
    },
    setPreview(enabled: boolean) {
      preview = enabled
      surface.style.setProperty('cursor', enabled ? 'default' : 'crosshair', 'important')
      if (enabled) outline.style.display = 'none'
      schedule()
    },
    retry() {
      targets = []
      index = 0
      hover = undefined
      this.setPreview(false)
    },
    dispose() {
      controller.abort()
      cancelAnimationFrame(frame)
      surface.remove()
    },
  }
}

if (process.isMainFrame) {
  let picker: ReturnType<typeof createPicker> | undefined
  function end() {
    picker?.dispose()
    picker = undefined
  }
  window.addEventListener('pagehide', (event) => {
    if (event.isTrusted) end()
  })
  // Register before page listeners. While picking, stop clicks reaching
  // links, form handlers or the preview gesture. Wheel scrolling stays native.
  for (const type of [
    'pointerdown',
    'pointerup',
    'mousedown',
    'mouseup',
    'click',
    'dblclick',
    'auxclick',
    'contextmenu',
  ]) {
    window.addEventListener(
      type,
      (event) => {
        if (!picker || !event.isTrusted) return
        event.stopImmediatePropagation()
        event.preventDefault()
        if (type === 'click' && event instanceof MouseEvent && event.button === 0 && event.detail > 0)
          picker.pick({ x: event.clientX, y: event.clientY })
      },
      true,
    )
  }
  ipcRenderer.on('pick-element', (_event, message: Message) => {
    const { id, action } = message
    if (action === 'begin') {
      end()
      try {
        picker = createPicker(id)
        if (message.point) picker.pick(message.point)
      } catch {
        end()
        ipcRenderer.send('picked-element', { id, options: [], error: 'Cannot pick elements on this page.' })
      }
      return
    }
    if (action === 'verify') {
      let valid = false
      try {
        valid = picker?.id === id && picker.verify(message.index, message.selector)
      } catch {
        // A disappearing document cannot confirm that this is the same element.
      }
      ipcRenderer.send('picked-confirm', { id, token: message.token, valid })
      return
    }
    if (!picker || picker.id !== id) return
    switch (action) {
      case 'select':
        picker.select(message.index)
        break
      case 'preview':
        picker.setPreview(message.value)
        break
      case 'retry':
        picker.retry()
        break
      case 'end':
        end()
    }
  })
}
