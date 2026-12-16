import { validSelector } from './hide-model.ts'

export type PickerTarget = { node: HTMLElement; selector: string }

const field = 'form,input,select,textarea,option,[contenteditable],[role="textbox"]'
const root = 'html,body,main,[role="main"]'
const container = 'main,[role="main"],input[type="password" i]'
const identifier = (value: string) => /^[a-zA-Z_][a-zA-Z0-9_-]{0,47}$/.test(value) && !/\d{5}/.test(value)

export function eligibleElement(node: HTMLElement) {
  return (
    node.isConnected &&
    !node.isContentEditable &&
    !node.closest(field) &&
    !node.matches(root) &&
    !node.querySelector(container)
  )
}

function unique(node: HTMLElement, selector: string) {
  if (!validSelector(selector)) return false
  const found = node.ownerDocument.querySelectorAll(selector)
  return found.length === 1 && found[0] === node
}

// Use a sibling index only to narrow repeated or anonymous parts of a path.
// Never base a site-wide rule on a bare position such as div:nth-of-type(2).
function segment(node: HTMLElement, name: string) {
  let position = 1
  let checked = 0
  for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
    if (++checked > 2000) return
    if (sibling.localName === node.localName && ++position > 999) return
  }
  return name + ':nth-of-type(' + position + ')'
}

function selectorFor(target: HTMLElement) {
  let suffix = ''
  let node: HTMLElement | null = target
  for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
    const tag = node.localName
    if (node.matches(root)) break
    const id = node.id
    if (identifier(id)) {
      const anchored = tag + '#' + id + suffix
      if (unique(target, anchored)) return anchored
    }

    let name = tag
    let included = 0
    const classes = node.classList
    for (let i = 0; i < Math.min(8, classes.length) && included < 2; i++) {
      const item = classes[i]
      if (!identifier(item)) continue
      included++
      name += '.' + item
      if (unique(target, name + suffix)) return name + suffix
    }

    const part = segment(node, name)
    if (!part) break
    if (included && unique(target, part + suffix)) return part + suffix
    suffix = ' > ' + part + suffix
    if (suffix.length >= 240) break
  }
}

export function pickerTargets(start: HTMLElement) {
  const targets: PickerTarget[] = []
  let node: HTMLElement | null = start
  for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
    if (!eligibleElement(node)) break
    const selector = selectorFor(node)
    if (selector) targets.push({ node, selector })
  }
  return targets
}

export function stillMatches(target: PickerTarget, doc: Document) {
  return (
    target.node.ownerDocument === doc && eligibleElement(target.node) && unique(target.node, target.selector)
  )
}
