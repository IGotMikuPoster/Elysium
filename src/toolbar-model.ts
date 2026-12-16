const commonTools = [
  'spaces',
  'tabs',
  'switcher',
  'previousTab',
  'across',
  'groups',
  'media',
  'memory',
  'cleanup',
  'split',
  'capture',
  'print',
  'bookmarks',
  'history',
  'trail',
  'downloads',
  'engines',
  'themes',
  'commands',
  'find',
  'copyLink',
  'fullscreen',
  'mute',
  'reopen',
  'duplicate',
  'verticalTabs',
] as const
const regularTools = [...commonTools, 'saved', 'readingList', 'vault', 'wallpaper'] as const
const privateTools = [...commonTools, 'privateOptions'] as const
export type ToolbarItem = (typeof regularTools)[number] | (typeof privateTools)[number]

export const maxToolbar = 12
export const defaultToolbar: ToolbarItem[] = ['split', 'vault', 'bookmarks', 'history', 'media', 'downloads']
export const toolbarPresets: { name: string; items: ToolbarItem[] }[] = [
  { name: 'Classic', items: [...defaultToolbar] },
  { name: 'Focus', items: ['commands', 'fullscreen'] },
  {
    name: 'Research',
    items: ['tabs', 'across', 'split', 'readingList', 'bookmarks', 'copyLink', 'capture', 'print', 'saved'],
  },
  { name: 'Media', items: ['media', 'mute', 'fullscreen', 'capture', 'downloads'] },
]

export function toolbarAllowed(id: unknown, privateMode: boolean): id is ToolbarItem {
  const tools: readonly unknown[] = privateMode ? privateTools : regularTools
  return tools.includes(id)
}

export function validToolbar(value: unknown, privateMode: boolean): value is ToolbarItem[] {
  if (!Array.isArray(value) || value.length > maxToolbar) return false
  const seen = new Set<ToolbarItem>()
  for (const id of value) {
    if (!toolbarAllowed(id, privateMode) || seen.has(id)) return false
    seen.add(id)
  }
  return true
}

export function readToolbar(value: unknown): ToolbarItem[] {
  return validToolbar(value, false) ? [...value] : [...defaultToolbar]
}

export function privateToolbar(items: readonly ToolbarItem[]): ToolbarItem[] {
  return items.map((id) => (id === 'vault' ? 'privateOptions' : id)).filter((id) => toolbarAllowed(id, true))
}

export function moveToolbar(
  items: readonly ToolbarItem[],
  fromIndex: number,
  toIndex: number,
): ToolbarItem[] {
  const next = [...items]
  const inRange = (index: number) => Number.isInteger(index) && index >= 0 && index < items.length
  if (inRange(fromIndex) && inRange(toIndex)) {
    const [item] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, item)
  }
  return next
}

// Keep room for the address field as the window grows beyond its minimum width.
export function toolbarCapacity(width: number) {
  const extra = Number.isFinite(width) ? Math.max(0, width - 800) : 0
  return Math.min(maxToolbar, 6 + Math.floor(extra / 60))
}

export function splitToolbar(items: readonly ToolbarItem[], width: number) {
  const capacity = toolbarCapacity(width)
  const count = items.length > capacity ? capacity - 1 : items.length
  return { visible: items.slice(0, count), overflow: items.slice(count) }
}
