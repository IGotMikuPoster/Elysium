import {
  defaultTabLayout,
  type BookmarkBarMode,
  type Panel,
  type Split,
  type Tab,
  type TabLayout,
} from './shared.ts'

export const CHROME_HEIGHT = 92
export const BOOKMARK_BAR_HEIGHT = 34
export function showsBookmarks(
  mode: BookmarkBarMode,
  home: boolean,
  split: boolean,
  panel: Panel | null,
  fullscreen: boolean,
) {
  if (fullscreen) return false
  if (panel === 'bar') return true
  if (panel && panel !== 'find' && panel !== 'picker') return false
  return mode === 'always' || (mode === 'home' && home && !split)
}
export const FIND_HEIGHT = 42
export const PANE_BAR = 38
export const GUTTER = 12

export const MIN_RAIL = 200
export const MAX_RAIL = 400
export const COMPACT_RAIL = 56
export const MIN_CONTENT = 560

function railWidth(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return defaultTabLayout.width
  return Math.max(MIN_RAIL, Math.min(MAX_RAIL, Math.round(value)))
}

export function readTabLayout(raw: unknown): TabLayout {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...defaultTabLayout }
  const saved = raw as Partial<TabLayout>
  return {
    vertical: typeof saved.vertical === 'boolean' ? saved.vertical : defaultTabLayout.vertical,
    side: saved.side === 'left' || saved.side === 'right' ? saved.side : defaultTabLayout.side,
    compact: typeof saved.compact === 'boolean' ? saved.compact : defaultTabLayout.compact,
    width: railWidth(saved.width),
  }
}

// Constrain the visible rail without changing the preferred width when the window shrinks.
export function railLayout(windowWidth: number, layout: TabLayout) {
  const available = Number.isFinite(windowWidth) ? Math.max(0, Math.round(windowWidth)) : 0
  const max = Math.min(MAX_RAIL, Math.max(0, available - MIN_CONTENT))
  let width = 0
  if (layout.vertical) {
    width =
      layout.compact || max < MIN_RAIL
        ? Math.min(COMPACT_RAIL, available)
        : Math.min(railWidth(layout.width), max)
  }
  return { width, offset: layout.side === 'right' ? 0 : width, content: available - width, max }
}

export function clampRatio(value: number) {
  return Number.isFinite(value) ? Math.min(0.72, Math.max(0.28, value)) : 0.5
}

// Use the same pixel boundary in Chromium and the two native views, including at odd widths.
export function panes(
  width: number,
  height: number,
  finding: boolean,
  split: Split | null,
  layout: TabLayout = defaultTabLayout,
  bookmarks = false,
) {
  const { offset, content } = railLayout(width, layout)
  const y =
    CHROME_HEIGHT +
    (bookmarks ? BOOKMARK_BAR_HEIGHT : 0) +
    (finding ? FIND_HEIGHT : 0) +
    (split ? PANE_BAR : 0)
  const base = { x: offset, y, width: content, height: Math.max(0, height - y) }
  if (!split) return [base]
  const gutter = Math.min(GUTTER, content)
  const left = Math.round((content - gutter) * clampRatio(split.ratio))
  return [
    { ...base, width: left },
    { ...base, x: offset + left + gutter, width: content - left - gutter },
  ]
}

// Keep pinned tabs together, even when a tab is dragged past the other group.
export function moveTab<T extends { id: number; pinned: boolean }>(items: T[], from: number, to: number) {
  const start = items.findIndex((tab) => tab.id === from)
  const end = items.findIndex((tab) => tab.id === to)
  if (start < 0 || end < 0 || start === end) return
  const [tab] = items.splice(start, 1)
  const boundary = items.filter((item) => item.pinned).length
  items.splice(tab.pinned ? Math.min(boundary, end) : Math.max(boundary, end), 0, tab)
}

export type Point = { x: number; y: number }
export type Camera = Point & { scale: number }
export const CARD = { width: 256, height: 128 }
const stride = { x: CARD.width + 66, y: CARD.height + 28 }

export function zoomAround(camera: Camera, point: Point, amount: number): Camera {
  const scale = Math.min(2, Math.max(0.08, camera.scale * amount))
  return {
    x: point.x - (point.x - camera.x) * (scale / camera.scale),
    y: point.y - (point.y - camera.y) * (scale / camera.scale),
    scale,
  }
}

export function fitCanvas(points: Point[], width: number, height: number): Camera {
  if (!points.length) return { x: width / 2, y: height / 2, scale: 1 }
  const left = Math.min(...points.map((p) => p.x))
  const top = Math.min(...points.map((p) => p.y))
  const spanX = Math.max(...points.map((p) => p.x)) + CARD.width - left
  const spanY = Math.max(...points.map((p) => p.y)) + CARD.height - top
  const scale = Math.max(0.08, Math.min(1, (width - 72) / spanX, (height - 72) / spanY))
  return {
    x: (width - spanX * scale) / 2 - left * scale,
    y: (height - spanY * scale) / 2 - top * scale,
    scale,
  }
}

// Place each branch on its own row, then pack independent trees into a grid.
// IDs are monotonic. A parent always predates its child, regardless of tab order.
export function arrange(tabs: Pick<Tab, 'id' | 'parent'>[], aspect: number) {
  const children = new Map<number, number[]>(tabs.map((tab) => [tab.id, []]))
  const roots: number[] = []
  for (const tab of tabs) {
    if (tab.parent && tab.parent < tab.id && children.has(tab.parent)) children.get(tab.parent)!.push(tab.id)
    else roots.push(tab.id)
  }
  const trees = roots.map((root) => {
    const cells = new Map<number, Point>()
    let rows = 0,
      cols = 0
    function place(id: number, col: number): number {
      cols = Math.max(cols, col + 1)
      const ys = children.get(id)!.map((child) => place(child, col + 1))
      const row = ys.length ? (ys[0] + ys[ys.length - 1]) / 2 : rows++
      cells.set(id, { x: col, y: row })
      return row
    }
    place(root, 0)
    return { cells, rows, cols }
  })
  const area = trees.reduce((count, tree) => count + tree.rows * tree.cols, 0)
  const columns = Math.max(1, Math.ceil(Math.sqrt((area * aspect * stride.y) / stride.x)))
  const positions = new Map<number, Point>()
  let x = 0,
    y = 0,
    height = 0
  for (const tree of trees) {
    if (x && x + tree.cols > columns) {
      x = 0
      y += height
      height = 0
    }
    for (const [id, point] of tree.cells)
      positions.set(id, { x: (x + point.x) * stride.x, y: (y + point.y) * stride.y })
    height = Math.max(height, tree.rows)
    x += tree.cols
  }
  return positions
}
