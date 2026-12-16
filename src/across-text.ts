import { acrossTextLimit } from './across-model.ts'
import { webURL } from './shared.ts'

const omit =
  'script,style,noscript,template,object,embed,iframe,canvas,svg,picture,audio,video,source,img,form,input,button,select,textarea,output,datalist,[contenteditable],[role~="textbox" i],[role~="searchbox" i],[hidden],[aria-hidden="true" i]'
const maxNodes = 20000

function displayOf(node: HTMLElement) {
  if (node instanceof HTMLFormElement || node.isContentEditable || node.matches(omit)) return
  const style = getComputedStyle(node)
  const mask = style.getPropertyValue('-webkit-text-security')
  if (
    style.display === 'none' ||
    style.visibility !== 'visible' ||
    style.opacity === '0' ||
    style.contentVisibility === 'hidden' ||
    (mask && mask !== 'none')
  )
    return
  return style.display
}

// Called in the isolated page preload. No query enters the page and only
// ordinary text nodes contribute to a sample. Leave form contents, frames,
// shadow trees, selections and scroll positions alone.
export function samplePageText() {
  const body = document.body
  if (
    window !== window.top ||
    !webURL(location.href) ||
    !body ||
    document.designMode === 'on' ||
    body.isContentEditable ||
    !displayOf(document.documentElement)
  )
    return

  const blocks: string[] = []
  const pieces: string[] = []
  let remaining = acrossTextLimit
  let visited = 0
  let truncated = false

  function boundary() {
    if (!pieces.length) return
    const text = pieces
      .join('')
      .replace(/[\s\p{Cc}\p{Bidi_Control}]+/gu, ' ')
      .trim()
    if (text) blocks.push(text)
    pieces.length = 0
  }

  function walk(node: Node, depth: number) {
    if (++visited > maxNodes || depth > 96) {
      truncated = true
      return
    }
    if (node instanceof Text) {
      // Charge whitespace against the budget too. Read only the bounded prefix
      // even if the whole page is stored in a single large text node.
      if (node.length > remaining) truncated = true
      const text = node.substringData(0, remaining)
      pieces.push(text)
      remaining -= text.length
      return
    }
    if (!(node instanceof HTMLElement)) return
    const display = displayOf(node)
    if (!display) {
      boundary()
      return
    }
    const block = node.localName === 'br' || !['inline', 'contents', 'ruby', 'ruby-base'].includes(display)
    if (block) boundary()
    const collapsed = node instanceof HTMLDetailsElement && !node.open
    for (const child of node.childNodes) {
      if (truncated) break
      if (collapsed && !(child instanceof HTMLElement && child.localName === 'summary')) {
        if (++visited > maxNodes) truncated = true
        continue
      }
      walk(child, depth + 1)
      if (collapsed) break
    }
    if (block) boundary()
  }

  walk(body, 0)
  boundary()
  const text = blocks.join('\n')
  return {
    text: text.slice(0, acrossTextLimit).toWellFormed(),
    truncated: truncated || text.length > acrossTextLimit,
  }
}
