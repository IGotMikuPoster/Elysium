import { ipcRenderer } from 'electron'
import { Readability } from '@mozilla/readability'
import { articleFrom, maxArticleChars } from './reading.ts'
import { webURL, type Block, type Passage } from './shared.ts'

const omit =
  'script,style,noscript,template,object,embed,iframe,canvas,svg,picture,audio,video,source,img,nav,form,input,button,select,textarea,[contenteditable],[role="textbox"],[role="navigation"],[hidden],[aria-hidden="true"]'

// Build an inert document. Copy article structure and text without scripts, form state or resource URLs.
function articleDocument() {
  const target = document.implementation.createHTMLDocument(document.title)
  const base = target.createElement('base')
  base.href = document.baseURI
  target.head.append(base)
  for (const meta of document.querySelectorAll('head meta[name],head meta[property]')) {
    if (
      meta instanceof HTMLMetaElement &&
      meta.content.length <= 512 &&
      /title|author|site_name/.test(meta.name || meta.getAttribute('property') || '')
    ) {
      const item = target.createElement('meta')
      for (const key of ['name', 'property', 'content'])
        if (meta.hasAttribute(key)) item.setAttribute(key, meta.getAttribute(key)!.slice(0, 512))
      target.head.append(item)
    }
  }
  let visited = 0,
    length = 0
  function walk(source: Node, parent: Node, depth: number) {
    if (depth > 100 || ++visited > 45000) throw new Error('Article DOM too large')
    if (source.nodeType === Node.TEXT_NODE) {
      const text = source.nodeValue || ''
      length += text.length
      if (length > maxArticleChars * 3) throw new Error('Article too long')
      parent.appendChild(target.createTextNode(text))
    } else if (source instanceof HTMLElement && !source.isContentEditable && !source.matches(omit)) {
      const style = getComputedStyle(source)
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.opacity === '0' ||
        style.contentVisibility === 'hidden'
      )
        return
      const tag = source.localName
      const copy = target.createElement(
        tag.includes('-') || tag === 'link' || tag === 'meta' || tag === 'base' ? 'div' : tag,
      )
      for (const key of ['class', 'id', 'role', 'rel', 'itemprop', 'dir']) {
        const attr = source.getAttribute(key)
        if (attr) copy.setAttribute(key, attr.slice(0, 200))
      }
      if (source instanceof HTMLAnchorElement && source.hasAttribute('href') && webURL(source.href))
        copy.setAttribute('href', source.href)
      parent.appendChild(copy)
      for (const child of source.childNodes) walk(child, copy, depth + 1)
    }
  }
  for (const node of document.body.childNodes) walk(node, target.body, 0)
  return target
}

function blocks(root: Node) {
  const output: Block[] = []
  const boundaries: Record<string, Block['kind']> = {
    p: 'paragraph',
    h1: 'heading',
    h2: 'heading',
    h3: 'subheading',
    h4: 'subheading',
    h5: 'subheading',
    h6: 'subheading',
    blockquote: 'quote',
    li: 'item',
    pre: 'code',
    figcaption: 'caption',
    tr: 'paragraph',
  }
  let parts: Passage[] = []
  let kind: Block['kind'] = 'paragraph'
  function flush() {
    if (parts.length && parts.some((part) => part.text.trim())) output.push({ kind, parts })
    parts = []
  }
  function visit(node: Node, href?: string, style?: Passage['style']) {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.textContent ?? ''
      const text = kind === 'code' ? value : value.replace(/\s+/g, ' ')
      if (!text || (!parts.length && !text.trim())) return
      const last = parts[parts.length - 1]
      if (last && last.href === href && last.style === style) last.text += text
      else parts.push({ text, href, style })
      return
    }
    if (!(node instanceof Element) || node.matches(omit)) return
    const tag = node.localName
    const prev = kind
    const next = boundaries[tag]
    const boundary = next || ['div', 'section', 'article', 'figure'].includes(tag)
    if (boundary) flush()
    if (next && !(tag === 'p' && ['quote', 'item'].includes(prev))) kind = next
    if (tag === 'a') {
      const value = node.getAttribute('href')
      if (value && webURL(value)) href = value
    }
    if (['b', 'strong'].includes(tag)) style = 'bold'
    if (['em', 'i'].includes(tag)) style = 'italic'
    if (tag === 'code' && kind !== 'code') style = 'code'
    if (tag === 'br') parts.push({ text: '\n' })
    if ((tag === 'td' || tag === 'th') && parts.length) parts.push({ text: ' · ' })
    for (const child of node.childNodes) visit(child, href, style)
    if (boundary) flush()
    kind = prev
  }
  visit(root)
  flush()
  return output
}

function extract(url: string) {
  if (
    window !== window.top ||
    location.href !== url ||
    !webURL(url) ||
    !document.body ||
    document.designMode === 'on' ||
    document.body.isContentEditable
  )
    return
  const copy = articleDocument()
  const heading = copy.querySelector('article h1, main h1, h1')?.textContent?.trim()
  const parsed = new Readability<Node>(copy, {
    charThreshold: 220,
    maxElemsToParse: 45000,
    disableJSONLD: true,
    serializer: (node) => node,
  }).parse()
  if (!parsed?.content) return
  const title = parsed.title || heading || document.title
  const body = blocks(parsed.content)
  if (
    body[0]?.kind === 'heading' &&
    body[0].parts
      .map((part) => part.text)
      .join('')
      .trim() === title
  )
    body.shift()
  return articleFrom({ url, title, author: parsed.byline || '', blocks: body }, url)
}

if (process.isMainFrame)
  ipcRenderer.on('reader-extract', (_event, token: string, url: string) => {
    let article
    try {
      article = extract(url)
    } catch {
      /* A page may be too complex or have changed during extraction. */
    }
    ipcRenderer.send('reader-result', token, article)
  })
