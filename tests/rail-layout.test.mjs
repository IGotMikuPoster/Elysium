import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultTabLayout } from '../src/shared.ts'
import {
  COMPACT_RAIL,
  GUTTER,
  MAX_RAIL,
  MIN_CONTENT,
  MIN_RAIL,
  panes,
  railLayout,
  readTabLayout,
} from '../src/workspace.ts'

const expanded = Object.freeze({ vertical: true, side: 'left', compact: false, width: 260 })

test('legacy and malformed tab settings recover independently without mutating defaults', () => {
  assert.deepEqual(defaultTabLayout, { vertical: false, side: 'left', compact: false, width: 260 })
  for (const raw of [undefined, null, [], {}, 1, 'vertical', false]) {
    const layout = readTabLayout(raw)
    assert.deepEqual(layout, defaultTabLayout)
    assert.notEqual(layout, defaultTabLayout)
  }
  assert.deepEqual(readTabLayout({ vertical: 'true', side: 'right', compact: true, width: '310' }), {
    ...defaultTabLayout,
    side: 'right',
    compact: true,
  })
  assert.deepEqual(readTabLayout({ vertical: true, side: 'bottom', compact: 1, width: 211.5, extra: 7 }), {
    ...expanded,
    width: 212,
  })
  for (const width of [NaN, Infinity, -Infinity, null, false, [390], {}])
    assert.deepEqual(readTabLayout({ ...expanded, width }), expanded)
})

test('the rail clamps saved widths to whole pixels and honors a narrower viewport temporarily', () => {
  assert.equal(readTabLayout({ width: -25 }).width, MIN_RAIL)
  assert.equal(readTabLayout({ width: 4000 }).width, MAX_RAIL)
  assert.deepEqual(railLayout(1279, expanded), { width: 260, content: 1019, offset: 260, max: 400 })
  assert.deepEqual(railLayout(801, expanded), { width: 241, content: 560, offset: 241, max: 241 })
  assert.deepEqual(railLayout(760, expanded), { width: 200, content: 560, offset: 200, max: 200 })
  assert.deepEqual(railLayout(759, expanded), { width: 56, content: 703, offset: 56, max: 199 })
  assert.equal(railLayout(1279, expanded).width, expanded.width)
  assert.equal(railLayout(1279, { ...expanded, width: 700 }).width, MAX_RAIL)
  assert.equal(railLayout(1279, { ...expanded, width: 2 }).width, MIN_RAIL)
})

test('horizontal tabs and compact rails reserve only their actual footprint', () => {
  const horizontal = { ...expanded, vertical: false, compact: true, side: 'right' }
  assert.deepEqual(railLayout(801, horizontal), { width: 0, content: 801, offset: 0, max: 241 })
  const split = { ids: [1, 2], ratio: 0.6 }
  assert.deepEqual(panes(801, 540, true, split, horizontal), panes(801, 540, true, split))
  const compact = { ...expanded, compact: true }
  assert.deepEqual(panes(1279, 700, false, null, compact), [{ x: 56, y: 92, width: 1223, height: 608 }])
  assert.deepEqual(panes(1279, 700, true, null, { ...compact, side: 'right' }), [
    { x: 0, y: 134, width: 1223, height: 566 },
  ])
  assert.deepEqual(panes(1279, 700, false, null, { ...expanded, side: 'right' }), [
    { x: 0, y: 92, width: 1019, height: 608 },
  ])
})

test('split panes match content geometry on either side at odd widths, with and without Find', () => {
  for (const width of [759, 760, 800, 801, 819, 820, 959, 960, 1281, 1584])
    for (const compact of [false, true])
      for (const finding of [false, true])
        for (const side of ['left', 'right']) {
          const layout = { ...expanded, width: 301, side, compact }
          const reserved = compact || width < 760 ? COMPACT_RAIL : Math.min(301, width - MIN_CONTENT)
          const content = width - reserved
          for (const [ratio, expected] of [
            [-1, 0.28],
            [0.44, 0.44],
            [0.5, 0.5],
            [1, 0.72],
            [NaN, 0.5],
          ]) {
            const split = { ids: [1, 2], ratio }
            const [first, second] = panes(width, 761, finding, split, layout)
            assert.equal(first.x, side === 'left' ? reserved : 0)
            assert.equal(first.width, Math.round((content - GUTTER) * expected))
            assert.equal(first.width + GUTTER + second.width, content)
            assert.equal(second.x, first.x + first.width + GUTTER)
            assert.equal(second.x + second.width, side === 'right' ? width - reserved : width)
            assert.equal(first.y, finding ? 172 : 130)
            assert.equal(first.y, second.y)
            assert.equal(first.height, second.height)
            assert.equal(first.y + first.height, 761)
          }
        }
})

test('tiny window measurements cannot create negative bounds or push a pane beyond content', () => {
  for (const width of [NaN, Infinity, -20, 0, 1, 55, 56, 57, 67, 68, 69, 559])
    for (const side of ['left', 'right']) {
      const layout = { ...expanded, side }
      const rail = railLayout(width, layout)
      const available = Number.isFinite(width) ? Math.max(0, width) : 0
      assert.equal(rail.width, Math.min(COMPACT_RAIL, available))
      assert.equal(rail.width + rail.content, available)
      const pair = panes(width, 20, true, { ids: [1, 2], ratio: 0.5 }, layout)
      for (const pane of pair) {
        assert.ok(pane.width >= 0)
        assert.equal(pane.height, 0)
        assert.ok(pane.x >= rail.offset)
        assert.ok(pane.x + pane.width <= rail.offset + rail.content)
      }
    }
})
