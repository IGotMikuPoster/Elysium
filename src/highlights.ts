import {
  highlightColors,
  type Article,
  type Highlight,
  type HighlightChange,
  type HighlightColor,
  type HighlightRange,
} from './shared.ts'

export const maxHighlights = 200
export const maxNoteChars = 2000
export const maxQuoteChars = 4000

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
type Result = { highlights: Highlight[] } | { error: string }
type Segment = { id: string; color: HighlightColor; start: number; end: number }

// DOM Range offsets are UTF-16 indices within the combined text of a block.
// Quote from the saved article itself, regardless of inline formatting or links.
export function highlightQuote(article: Article, range: HighlightRange): string {
  if (!range) return ''
  const { startBlock, startOffset, endBlock, endOffset } = range
  if (
    ![startBlock, startOffset, endBlock, endOffset].every(Number.isSafeInteger) ||
    startBlock < 0 ||
    startBlock > endBlock ||
    endBlock >= article.blocks.length ||
    startOffset < 0 ||
    endOffset < 0
  )
    return ''

  // Avoid flattening a long paragraph once per highlight when opening the list.
  let quote = ''
  for (let i = startBlock; i <= endBlock; i++) {
    const start = i === startBlock ? startOffset : 0
    const end = i === endBlock ? endOffset : Infinity
    if (start > end) return ''
    if (i !== startBlock) quote += '\n'
    let offset = 0
    for (const { text } of article.blocks[i].parts) {
      if (offset >= end) break
      if (offset + text.length > start) {
        quote += text.slice(Math.max(0, start - offset), end - offset)
        if (quote.length > maxQuoteChars) return ''
      }
      offset += text.length
    }
    if (start > offset || (i === endBlock && end > offset) || quote.length > maxQuoteChars) return ''
  }
  return quote.isWellFormed() && /[^\s\p{Cf}]/u.test(quote) ? quote : ''
}

function validate(article: Article, raw: unknown): Result {
  if (!Array.isArray(raw)) return { error: 'Could not read the highlights.' }
  if (raw.length > maxHighlights)
    return { error: 'An article can have up to ' + maxHighlights + ' highlights.' }
  const highlights: Highlight[] = []
  const ids = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { error: 'Invalid highlight.' }
    const { id, color, note, startBlock, startOffset, endBlock, endOffset } = item
    if (typeof id !== 'string' || !uuid.test(id) || ids.has(id)) return { error: 'Invalid highlight ID.' }
    if (!highlightColors.includes(color)) return { error: 'Choose a highlight color.' }
    if (typeof note !== 'string' || note.length > maxNoteChars)
      return { error: 'Use a note of up to ' + maxNoteChars + ' characters.' }
    const normalized = note.replace(/\r\n?/g, '\n')
    if (!normalized.isWellFormed() || /[\x00-\x08\x0b-\x1f\x7f-\x9f\p{Bidi_Control}]/u.test(normalized))
      return { error: 'Remove control characters from the note.' }
    const range = { startBlock, startOffset, endBlock, endOffset }
    if (!highlightQuote(article, range))
      return { error: 'Select a passage of up to ' + maxQuoteChars + ' characters.' }
    ids.add(id)
    highlights.push({ id, ...range, color, note: normalized })
  }
  highlights.sort((a, b) => a.startBlock - b.startBlock || a.startOffset - b.startOffset)
  for (let i = 1; i < highlights.length; i++) {
    const previous = highlights[i - 1]
    const next = highlights[i]
    if (
      next.startBlock < previous.endBlock ||
      (next.startBlock === previous.endBlock && next.startOffset < previous.endOffset)
    )
      return {
        error:
          'This passage overlaps an existing highlight. Select a different passage or edit that highlight.',
      }
  }
  return { highlights }
}

export function readHighlights(article: Article, raw: unknown): Highlight[] | undefined {
  // Articles saved before highlights have no highlights field.
  if (raw === undefined) return []
  const result = validate(article, raw)
  if ('highlights' in result) return result.highlights
}

export function changeHighlights(
  article: Article,
  highlights: Highlight[],
  change: HighlightChange,
  newId: string,
): Result {
  switch (change?.type) {
    case 'add':
      if (!change.draft || typeof change.draft !== 'object' || Array.isArray(change.draft))
        return { error: 'Select a passage to highlight.' }
      return validate(article, [...highlights, { ...change.draft, id: newId }])
    case 'edit':
    case 'delete': {
      const index = highlights.findIndex((item) => item.id === change.id)
      if (index < 0) return { error: 'This highlight no longer exists.' }
      const next = highlights.slice()
      if (change.type === 'delete') next.splice(index, 1)
      else next[index] = { ...next[index], color: change.color, note: change.note }
      return validate(article, next)
    }
    default:
      return { error: 'Unknown highlight action.' }
  }
}

// The renderer clips each half-open interval to its passage's text.
export function highlightSegments(highlights: Highlight[]): Map<number, Segment[]> {
  const segments = new Map<number, Segment[]>()
  for (const { id, color, startBlock, startOffset, endBlock, endOffset } of highlights) {
    for (let i = startBlock; i <= endBlock; i++) {
      const start = i === startBlock ? startOffset : 0
      const end = i === endBlock ? endOffset : Infinity
      if (start >= end) continue
      const block = segments.get(i) ?? []
      block.push({ id, color, start, end })
      segments.set(i, block)
    }
  }
  return segments
}

// Both Reader and the library use the same local, accent-insensitive search.
const fold = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
export const highlightSearchText = (text: string) => fold(text).replace(/\s+/gu, ' ').trim()

// Locate a match in the original spelling, including combining marks. Only
// allocate an offset map when a displayed row actually contains the query.
export function highlightMatch(text: string, query: string) {
  const needle = highlightSearchText(query)
  if (!needle) return
  const index = highlightSearchText(text).indexOf(needle)
  if (index < 0) return
  let folded = 0,
    offset = 0,
    start = 0
  let space = true
  for (const char of text) {
    const part = fold(char)
    const whitespace = /^\s+$/u.test(part)
    if (part && !(whitespace && space)) {
      if (folded >= index + needle.length) return { start, end: offset }
      const next = folded + (whitespace ? 1 : part.length)
      if (folded <= index && index < next) start = offset
      folded = next
      space = whitespace
    }
    offset += char.length
  }
  return { start, end: offset }
}
