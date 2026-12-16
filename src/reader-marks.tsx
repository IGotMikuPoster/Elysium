import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import { highlightQuote, maxQuoteChars } from './highlights.ts'
import type { Article, Highlight, HighlightColor, HighlightRange } from './shared.ts'

export type Match = { start: number; end: number; index: number }
export type Segment = { start: number; end: number; id: string; color: HighlightColor }

// Split inline text where either saved highlights or transient Find results
// start and end. Leave the enclosing strong, code and link elements intact.
export function markedText(
  text: string,
  offset: number,
  hits: Match[] | undefined,
  marks: Segment[] | undefined,
  selected: number,
  active?: string,
) {
  if (!hits && !marks) return text
  const pieces: ReactNode[] = []
  const end = offset + text.length
  let h = 0,
    m = 0
  for (let pos = offset; pos < end;) {
    while (hits?.[h] && hits[h].end <= pos) h++
    while (marks?.[m] && marks[m].end <= pos) m++
    const hit = hits?.[h],
      mark = marks?.[m]
    const next = Math.min(
      end,
      hit ? (pos < hit.start ? hit.start : hit.end) : Infinity,
      mark ? (pos < mark.start ? mark.start : mark.end) : Infinity,
    )
    let piece: ReactNode = text.slice(pos - offset, next - offset)
    if (hit && hit.start <= pos)
      piece = (
        <mark key={pos} data-selected={hit.index === selected}>
          {piece}
        </mark>
      )
    if (mark && mark.start <= pos)
      piece = (
        <span key={pos} data-highlight={mark.id} data-color={mark.color} data-current={mark.id === active}>
          {piece}
        </span>
      )
    pieces.push(piece)
    pos = next
  }
  return pieces
}

type Picked = { range: HighlightRange; x: number; y: number; issue?: string }

function endpoint(article: HTMLElement, node: Node, offset: number, end: boolean) {
  if (!article.contains(node)) return
  // Browsers can place the trailing caret immediately after a paragraph.
  if (node === article) {
    const block = article.children[offset - (end ? 1 : 0)]
    if (!block?.hasAttribute('data-block')) return
    return { index: Number(block.getAttribute('data-block')), offset: end ? block.textContent.length : 0 }
  }
  const block = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-block]')
  if (!block) return
  const prefix = document.createRange()
  prefix.selectNodeContents(block)
  prefix.setEnd(node, offset)
  return { index: Number(block.dataset.block), offset: prefix.toString().length }
}

function pick(area: HTMLElement, article: Article, highlights: Highlight[]): Picked | undefined {
  const selection = window.getSelection()
  const body = area.querySelector('article')
  if (!body || !selection || selection.isCollapsed || selection.rangeCount !== 1) return
  const selected = selection.getRangeAt(0)
  const start = endpoint(body, selected.startContainer, selected.startOffset, false)
  const end = endpoint(body, selected.endContainer, selected.endOffset, true)
  if (!start || !end) return
  const length = (index: number) => article.blocks[index].parts.reduce((n, p) => n + p.text.length, 0)
  if (start.index < end.index && start.offset === length(start.index)) {
    start.index++
    start.offset = 0
  }
  if (end.index > start.index && end.offset === 0) end.offset = length(--end.index)
  const range = {
    startBlock: start.index,
    startOffset: start.offset,
    endBlock: end.index,
    endOffset: end.offset,
  }
  if (start.index === end.index && start.offset >= end.offset) return
  const viewport = area.getBoundingClientRect()
  const rect = Array.from(selected.getClientRects()).findLast(
    (box) => box.width && box.bottom > viewport.top && box.top < viewport.bottom,
  )
  if (!rect) return
  let issue: string | undefined
  if (!highlightQuote(article, range)) issue = 'Select up to ' + maxQuoteChars + ' characters of text.'
  else if (
    highlights.some(
      (item) =>
        (item.endBlock > start.index || (item.endBlock === start.index && item.endOffset > start.offset)) &&
        (item.startBlock < end.index || (item.startBlock === end.index && item.startOffset < end.offset)),
    )
  )
    issue = 'This selection already includes a highlight.'
  return { range, x: rect.left + rect.width / 2, y: rect.bottom, issue }
}

export function usePassage(
  area: RefObject<HTMLElement | null>,
  article: Article,
  highlights: Highlight[],
  enabled: boolean,
) {
  const [picked, setPicked] = useState<Picked>()
  useEffect(() => {
    const node = area.current
    if (!enabled || !node) {
      setPicked(undefined)
      return
    }
    let frame = 0
    let selecting = false
    const start = () => {
      selecting = true
      cancelAnimationFrame(frame)
      setPicked(undefined)
    }
    const finish = () => {
      if (!selecting) return
      selecting = false
      update()
    }
    const update = () => {
      if (selecting) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setPicked(pick(node, article, highlights)))
    }
    node.addEventListener('pointerdown', start)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    window.addEventListener('blur', finish)
    document.addEventListener('selectionchange', update)
    window.addEventListener('resize', update)
    node.addEventListener('scroll', update)
    return () => {
      cancelAnimationFrame(frame)
      node.removeEventListener('pointerdown', start)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      window.removeEventListener('blur', finish)
      document.removeEventListener('selectionchange', update)
      window.removeEventListener('resize', update)
      node.removeEventListener('scroll', update)
    }
  }, [enabled, article, area, highlights])
  return picked
}
