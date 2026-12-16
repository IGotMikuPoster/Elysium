// Only tool actions are configurable. Keep navigation, ordinary typing,
// text editing and the shortcut editor itself available in every layout.
export const hotkeyDefaults = {
  spaces: 'Ctrl Shift E',
  saved: 'Ctrl Shift O',
  tabs: 'Ctrl Space',
  across: 'Ctrl Shift F',
  groups: 'Ctrl Shift G',
  media: 'Ctrl Shift I',
  memory: 'Ctrl Shift U',
  cleanup: 'Ctrl Alt W',
  split: 'Ctrl Shift S',
  capture: 'Ctrl Shift X',
  print: 'Ctrl P',
  reader: 'F9',
  readingList: 'Ctrl Shift L',
  bookmarks: 'Ctrl B',
  history: 'Ctrl H',
  trail: 'Ctrl Alt H',
  downloads: 'Ctrl J',
  sites: 'Ctrl Shift Y',
  blocker: '',
  vault: 'Ctrl Shift P',
  wallpaper: '',
  engines: '',
  themes: 'Ctrl ,',
  toolbar: 'Ctrl Alt T',
  verticalTabs: 'Ctrl Alt V',
  compactTabs: 'Ctrl Alt B',
  filterTabs: 'Ctrl Shift A',
  duplicate: '',
  switcher: '',
  previousTab: '',
} as const

export type HotkeyId = keyof typeof hotkeyDefaults
// A missing entry inherits the default. An empty string explicitly disables it.
export type Hotkeys = Partial<Record<HotkeyId, string>>
const ids = Object.keys(hotkeyDefaults) as HotkeyId[]

export const hotkeyNames: Record<HotkeyId, string> = {
  spaces: 'Spaces',
  saved: 'Saved sessions',
  tabs: 'Tab canvas',
  across: 'Find across tabs',
  groups: 'Tab groups',
  media: 'Media controls',
  memory: 'Memory saver',
  cleanup: 'Tab cleanup',
  split: 'Split view',
  capture: 'Page capture',
  print: 'Print',
  reader: 'Reader mode',
  readingList: 'Reading list',
  bookmarks: 'Bookmarks',
  history: 'History',
  trail: 'Tab history',
  downloads: 'Downloads',
  sites: 'Site controls',
  blocker: 'Ad blocker',
  vault: 'Passwords',
  wallpaper: 'New tab background',
  engines: 'Search engines',
  themes: 'Customize',
  toolbar: 'Customize toolbar',
  verticalTabs: 'Vertical tabs',
  compactTabs: 'Compact sidebar',
  filterTabs: 'Search tabs',
  duplicate: 'Duplicate tab',
  switcher: 'Tab switcher',
  previousTab: 'Last used tab',
}

export const hotkeyGroups: { name: string; ids: HotkeyId[] }[] = [
  {
    name: 'Tabs',
    ids: [
      'tabs',
      'switcher',
      'previousTab',
      'filterTabs',
      'groups',
      'duplicate',
      'split',
      'verticalTabs',
      'compactTabs',
      'cleanup',
    ],
  },
  { name: 'Workspace', ids: ['spaces', 'saved', 'across', 'media', 'memory'] },
  { name: 'Library', ids: ['bookmarks', 'history', 'downloads', 'readingList', 'vault'] },
  { name: 'Page tools', ids: ['trail', 'reader', 'capture', 'print', 'sites', 'blocker'] },
  { name: 'Browser', ids: ['engines', 'themes', 'wallpaper', 'toolbar'] },
]

const allowed = new Set([
  'Ctrl B',
  'Ctrl H',
  'Ctrl J',
  'Ctrl P',
  'Ctrl Space',
  'Ctrl ,',
  'F1',
  'F2',
  'F4',
  'F7',
  'F8',
  'F9',
  'F10',
  'F12',
])
for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
  // Preserve the fixed actions, plus paste as plain text and redo.
  if (!'BCDHMNRTVWZ'.includes(letter)) allowed.add('Ctrl Shift ' + letter)
  if (letter !== 'K') allowed.add('Ctrl Alt ' + letter)
}

function isId(id: unknown): id is HotkeyId {
  return typeof id === 'string' && Object.hasOwn(hotkeyDefaults, id)
}

export function binding(map: Hotkeys, id: string): string {
  if (!isId(id)) return ''
  return Object.hasOwn(map, id) ? (map[id] ?? '') : hotkeyDefaults[id]
}

export function keyLabel(map: Hotkeys, id: string): string {
  return binding(map, id).replaceAll(' ', ' + ')
}

export function hotkeyFor(map: Hotkeys, chord: string): HotkeyId | undefined {
  if (!allowed.has(chord)) return undefined
  return ids.find((id) => binding(map, id) === chord)
}

export function checkBinding(
  map: Hotkeys,
  id: HotkeyId,
  chord: string,
): { error?: string; conflict?: HotkeyId } {
  if (!isId(id)) return { error: 'Choose a browser tool.' }
  if (chord === '') return {}
  if (!allowed.has(chord)) return { error: 'This shortcut is reserved. Try a different combination.' }
  const conflict = hotkeyFor(map, chord)
  return conflict && conflict !== id ? { conflict } : {}
}

export function validHotkeys(value: unknown): value is Hotkeys {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return false
  for (const id of Reflect.ownKeys(value)) {
    if (!isId(id)) return false
    const field = Object.getOwnPropertyDescriptor(value, id)
    if (!field?.enumerable || typeof field.value !== 'string') return false
  }
  // Include inherited defaults in the collision check. Two tools may swap
  // shortcuts in a single save, independent of the order of the edits.
  const seen = new Set<string>()
  for (const id of ids) {
    const chord = binding(value, id)
    if (!chord) continue
    if (!allowed.has(chord) || seen.has(chord)) return false
    seen.add(chord)
  }
  return true
}

export function readHotkeys(value: unknown): Hotkeys {
  const result: Hotkeys = {}
  if (validHotkeys(value)) {
    for (const id of ids) {
      const chord = binding(value, id)
      if (chord !== hotkeyDefaults[id]) result[id] = chord
    }
  }
  return result
}

// Use the typed character in both Chromium and Electron. Callers discard
// composition, Meta and AltGraph events before recording or dispatching.
export function recordKey(key: string, ctrl: boolean, alt: boolean, shift: boolean): string {
  if (typeof key !== 'string') return ''
  let name: string
  if (key === ' ' || key === 'Space' || key === 'Spacebar') name = 'Space'
  else if (/^[!-~]$/.test(key) || /^f(?:[1-9]|1\d|2[0-4])$/i.test(key)) name = key.toUpperCase()
  else if (
    /^(?:Tab|Home|End|Enter|Escape|Delete|Insert|Backspace|PageUp|PageDown|Arrow(?:Left|Right|Up|Down))$/.test(
      key,
    )
  )
    name = key
  else return ''
  return (ctrl ? 'Ctrl ' : '') + (alt ? 'Alt ' : '') + (shift ? 'Shift ' : '') + name
}
