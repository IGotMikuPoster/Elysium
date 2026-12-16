import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import {
  changeHighlights,
  highlightQuote,
  highlightSegments,
  maxHighlights,
  maxNoteChars,
  maxQuoteChars,
  readHighlights,
} from '../src/highlights.ts'
import { highlightColors } from '../src/shared.ts'

const article = {
  title: 'After dark',
  url: 'https://reader.test/sky',
  author: '',
  words: 11,
  blocks: [
    { kind: 'heading', parts: [{ text: 'Watching 🌙' }] },
    {
      kind: 'paragraph',
      parts: [
        { text: 'Mark ' },
        { text: 'the stars', style: 'bold' },
        { text: ' on a ' },
        { text: 'map.', href: 'https://reader.test/map' },
      ],
    },
    { kind: 'quote', parts: [{ text: 'Then wait.' }] },
  ],
}
const range = (startBlock, startOffset, endBlock, endOffset) => ({
  startBlock,
  startOffset,
  endBlock,
  endOffset,
})
const highlight = (selection, color = 'Gold') => ({
  ...selection,
  id: randomUUID(),
  color,
  note: '',
})
const first = highlight(range(0, 0, 0, 8))
const across = highlight(range(0, 9, 2, 4), 'Mint')
const last = highlight(range(2, 4, 2, 10), 'Sky')

test('quotes retain exact offsets across formatted passages, links and block boundaries', () => {
  assert.equal(highlightQuote(article, first), 'Watching')
  assert.equal(highlightQuote(article, range(1, 2, 1, 22)), 'rk the stars on a ma')
  assert.equal(highlightQuote(article, across), '🌙\nMark the stars on a map.\nThen')
  assert.equal(highlightQuote(article, last), ' wait.')
  const pair = { blocks: [{ parts: [{ text: '\ud83c' }, { text: '\udf19' }] }] }
  assert.equal(highlightQuote(pair, range(0, 0, 0, 2)), '🌙')
})

test('quote boundaries reject wrong types, split emoji, blank text and invalid positions', () => {
  for (const invalid of [
    null,
    undefined,
    {},
    range(0, 0, 0, 10),
    range(0, 10, 1, 3),
    range(0, 8, 0, 9),
    range(1, 4, 1, 4),
    range(1, 4, 1, 3),
    range(1, 0, 0, 9),
    range(-1, 1, 1, 5),
    range(1, 0, 3, 5),
    range(0, 12, 1, 5),
    range(0, 4, 2, 11),
    range(0, -1, 1, 5),
    range(0, 4, 1, -1),
    range(1, 2.5, 1, 5),
    range('0', 0, 1, 5),
    range(0, 2, NaN, 1),
    range(0, 2, 2, Infinity),
    range(0, 11, 1, 0),
  ]) {
    assert.equal(highlightQuote(article, invalid), '')
    assert.equal(readHighlights(article, [highlight(invalid)]), undefined)
  }
  assert.equal(highlightQuote({ blocks: [{ parts: [{ text: '\u200B' }] }] }, range(0, 0, 0, 1)), '')
})

test('quote length includes the newline separating adjacent blocks', () => {
  const part = 'a'.repeat(maxQuoteChars - 2)
  const long = { blocks: [{ parts: [{ text: part }] }, { parts: [{ text: 'ab' }] }] }
  assert.equal(highlightQuote(long, range(0, 0, 1, 1)), part + '\na')
  assert.equal(highlightQuote(long, range(0, 0, 1, 2)), '')
})

test('older article records load with no highlights and new records rebuild only supported fields', () => {
  assert.deepEqual(readHighlights(article, undefined), [])
  assert.deepEqual(readHighlights(article, []), [])
  const input = [{ ...last, note: 'First\r\n\tSecond 🌙', quote: 'made up' }, first, across]
  const records = readHighlights(article, input)
  assert.deepEqual(records, [first, across, { ...last, note: 'First\n\tSecond 🌙' }])
  assert.equal(input[0].quote, 'made up')
  assert.notEqual(records[0], first)
  for (const color of highlightColors)
    assert.deepEqual(readHighlights(article, [{ ...first, color }]), [{ ...first, color }])
})

test('damaged highlight lists fail as a whole without dropping a note', () => {
  const invalid = [null, 1, 'text', {}, [null], [[]], [first, { ...last, id: first.id }]]
  for (const id of [null, 1, 'x', '0'.repeat(36), '00000000-0000-0000-0000-000000000000'])
    invalid.push([first, { ...last, id }])
  for (const color of ['gold', 'Blue', null, {}, '']) invalid.push([first, { ...last, color }])
  for (const note of [
    undefined,
    null,
    2,
    [],
    '\0',
    '\u009F',
    'a\u202eb',
    '\ud800',
    'a'.repeat(maxNoteChars + 1),
  ])
    invalid.push([first, { ...last, note }])
  for (const raw of invalid) assert.equal(readHighlights(article, raw), undefined)
  const note = 'a'.repeat(maxNoteChars)
  assert.equal(readHighlights(article, [{ ...first, note }])[0].note, note)
})

test('touching ranges can share a block while overlaps and enclosing ranges are rejected', () => {
  const neighbors = [first, across, last]
  assert.deepEqual(readHighlights(article, neighbors), neighbors)
  for (const entry of [
    highlight(range(0, 9, 2, 4)),
    highlight(range(1, 0, 1, 4)),
    highlight(range(0, 1, 2, 8)),
    highlight(range(0, 7, 0, 11)),
    highlight(range(2, 1, 2, 10)),
    highlight(range(1, 0, 2, 0)),
  ]) {
    assert.equal(readHighlights(article, [entry, across]), undefined)
    assert.match(
      changeHighlights(article, [across], { type: 'add', draft: entry }, randomUUID()).error,
      /overlap/i,
    )
  }
})

test('add assigns the supplied ID, edit preserves offsets and delete removes just that ID', () => {
  const initial = Object.freeze([Object.freeze(first), Object.freeze(last)])
  const add = changeHighlights(
    article,
    initial,
    { type: 'add', draft: { ...across, id: last.id } },
    across.id,
  )
  assert.deepEqual(add.highlights, [first, across, last])
  const edit = changeHighlights(
    article,
    add.highlights,
    {
      type: 'edit',
      id: across.id,
      color: 'Rose',
      note: 'Look up',
      startOffset: 0,
    },
    randomUUID(),
  )
  assert.deepEqual(edit.highlights, [first, { ...across, color: 'Rose', note: 'Look up' }, last])
  const remove = changeHighlights(article, edit.highlights, { type: 'delete', id: across.id }, randomUUID())
  assert.deepEqual(remove.highlights, initial)
  assert.deepEqual(add.highlights, [first, across, last])
})

test('stale or invalid edits leave the existing passages untouched', () => {
  const before = [first, last]
  for (const change of [
    undefined,
    null,
    {},
    { type: 'clear' },
    { type: 'add' },
    { type: 'add', draft: [] },
    { type: 'edit', id: across.id, color: 'Gold', note: '' },
    { type: 'delete', id: across.id },
    { type: 'edit', id: first.id, color: 'Purple', note: '' },
    { type: 'edit', id: last.id, color: 'Gold', note: '\0' },
  ])
    assert.ok(changeHighlights(article, before, change, randomUUID()).error)
  for (const newId of [undefined, first.id, 'bad'])
    assert.ok(changeHighlights(article, before, { type: 'add', draft: across }, newId).error)
  assert.deepEqual(before, [first, last])
})

test('the per-article limit includes every highlight but still allows edits and deletion', () => {
  const long = { blocks: [{ parts: [{ text: 'x'.repeat(maxHighlights + 1) }] }] }
  const all = Array.from({ length: maxHighlights }, (_, i) => highlight(range(0, i, 0, i + 1)))
  const extra = highlight(range(0, maxHighlights, 0, maxHighlights + 1))
  assert.deepEqual(readHighlights(long, all), all)
  assert.equal(readHighlights(long, [...all, extra]), undefined)
  assert.match(changeHighlights(long, all, { type: 'add', draft: extra }, randomUUID()).error, /up to/)
  const edit = changeHighlights(
    long,
    all,
    { type: 'edit', id: all[0].id, color: 'Gold', note: 'Revisit' },
    randomUUID(),
  )
  assert.equal(edit.highlights[0].note, 'Revisit')
  const remove = changeHighlights(long, all, { type: 'delete', id: all[0].id }, randomUUID())
  assert.equal(remove.highlights.length, maxHighlights - 1)
})

test('block intervals are ordered, linked to the same highlight and clipped by the renderer', () => {
  const segment = ({ id, color }, start, end) => ({ id, color, start, end })
  assert.deepEqual(highlightSegments([]), new Map())
  assert.deepEqual(
    highlightSegments([first, across, last]),
    new Map([
      [0, [segment(first, 0, 8), segment(across, 9, Infinity)]],
      [1, [segment(across, 0, Infinity)]],
      [2, [segment(across, 0, 4), segment(last, 4, 10)]],
    ]),
  )
  const boundary = highlight(range(1, 1, 2, 0))
  assert.deepEqual(highlightSegments([boundary]), new Map([[1, [segment(boundary, 1, Infinity)]]]))
})

test('highlight search preserves original spellings and finds text after Unicode expansions', async () => {
  const { highlightMatch, highlightSearchText } = await import('../src/highlights.ts')
  for (const [text, needle, result] of [
    ['🪐   Cafe\u0301 garden', 'cafe', 'Cafe\u0301'],
    ['  The İris   garden', 'GARDEN', 'garden'],
    ['At the ridge,\n in the fog', 'RIDGE, in', 'ridge,\n in'],
    ['First ﬂight', 'fl', 'ﬂ'],
    ['Observatory', 'vatory', 'vatory'],
  ]) {
    const { start, end } = highlightMatch(text, needle)
    assert.equal(text.slice(start, end), result)
  }
  assert.equal(highlightMatch('Sea', '   '), undefined)
  assert.equal(highlightMatch('Sea', 'river'), undefined)
  assert.equal(highlightSearchText('  Blue    Héights  '), 'blue heights')
})
