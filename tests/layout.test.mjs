import test from 'node:test'
import assert from 'node:assert/strict'
import { arrange, CARD, clampRatio, fitCanvas, moveTab, panes, zoomAround } from '../src/workspace.ts'

test('panes cover odd and even widths without colliding with browser controls', () => {
  for (const width of [800, 801, 1366, 2371])
    for (const ratio of [-1, 0, 0.4, 0.5, 0.61, 1, 2, NaN]) {
      const [left, right] = panes(width, 688, true, { ids: [2, 4], ratio })
      assert.equal(left.y, 172)
      assert.equal(left.height + left.y, 688)
      assert.equal(left.width + 12, right.x)
      assert.equal(right.width + right.x, width)
      assert.ok(left.width >= 220 && right.width >= 220)
      assert.equal(left.width, Math.round((width - 12) * clampRatio(ratio)))
    }
  assert.deepEqual(panes(800, 540, false, null), [{ x: 0, y: 92, width: 800, height: 448 }])
})

test('dragging cannot displace pinned tabs across the pin boundary', () => {
  const tabs = [1, 2, 3, 4, 5].map((id) => ({ id, pinned: id <= 2 }))
  moveTab(tabs, 1, 4)
  moveTab(tabs, 5, 2)
  assert.deepEqual(
    tabs.map((tab) => tab.id),
    [2, 1, 5, 3, 4],
  )
  moveTab(tabs, 3, 4)
  moveTab(tabs, 2, 999)
  assert.deepEqual(
    tabs.map((tab) => tab.id),
    [2, 1, 5, 4, 3],
  )
})

test('a tree and disconnected or reordered tabs always get distinct, visible positions', () => {
  const tabs = [
    { id: 7, parent: 1 },
    { id: 4, parent: 3 },
    { id: 3, parent: 2 },
    { id: 2, parent: 1 },
    { id: 8, parent: 999 },
    { id: 1 },
    { id: 5 },
    { id: 6, parent: 5 },
  ]
  const positions = arrange(tabs, 1.67)
  const points = [...positions.values()]
  assert.equal(positions.size, tabs.length)
  for (const a of points)
    for (const b of points) {
      if (a !== b) assert.ok(Math.abs(a.x - b.x) >= CARD.width || Math.abs(a.y - b.y) >= CARD.height)
    }
  for (const tab of tabs)
    if (positions.has(tab.parent)) assert.ok(positions.get(tab.id).x > positions.get(tab.parent).x)
  const view = fitCanvas(points, 820, 348)
  for (const point of points) {
    assert.ok(point.x * view.scale + view.x >= 0 && point.y * view.scale + view.y >= 0)
    assert.ok(
      (point.x + CARD.width) * view.scale + view.x <= 820 &&
        (point.y + CARD.height) * view.scale + view.y <= 348,
    )
  }
})

test('zoom keeps the cursor fixed on the same board coordinate', () => {
  const camera = { x: 246, y: -190, scale: 0.7 }
  const cursor = { x: 490, y: 303 }
  for (const amount of [0.01, 0.75, 1, 1.5, 1000]) {
    const next = zoomAround(camera, cursor, amount)
    assert.ok(next.scale >= 0.08 && next.scale <= 2)
    for (const axis of ['x', 'y'])
      assert.ok(
        Math.abs((cursor[axis] - camera[axis]) / camera.scale - (cursor[axis] - next[axis]) / next.scale) <
          1e-8,
      )
  }
})
