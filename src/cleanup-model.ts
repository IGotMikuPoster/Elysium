import { webURL, type MemoryStatus, type SleepTarget, type State, type Tab } from './shared.ts'

export type CleanupMode = 'duplicates' | 'idle' | 'others' | 'right' | 'all'
export type CleanupStatus = MemoryStatus | 'anchor' | 'keeper'
export type CleanupInput = Pick<State, 'tabs' | 'memory' | 'tabGroups' | 'active' | 'split'>
export type CleanupRow = {
  tab: Tab
  revision: number
  idleMinutes: number
  status: CleanupStatus
  selectable: boolean
  copies: number
  groupName?: string
}
export type CleanupRequest =
  | { type: 'review'; mode: CleanupMode; minutes: number; targets: SleepTarget[] }
  | { type: 'close'; token: string }
  | { type: 'undo' }
export type CleanupResult = { token?: string; count?: number; error?: string; message?: string }
export type CleanupState = { id: string; anchor: number; mode: CleanupMode; undo: number; busy: boolean }

export const maxCleanup = 100
const modes = new Set<CleanupMode>(['duplicates', 'idle', 'others', 'right', 'all'])
const thresholds = new Set([15, 30, 60, 120])
type Activity = CleanupInput['memory'][number]

function counter(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function fields(value: object, ...names: string[]) {
  return Reflect.ownKeys(value).length === names.length && names.every((key) => Object.hasOwn(value, key))
}

export function validCleanupRequest(value: unknown): value is CleanupRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const request = value as CleanupRequest
  if (request.type === 'undo') return fields(request, 'type')
  if (request.type === 'close')
    return (
      fields(request, 'type', 'token') &&
      typeof request.token === 'string' &&
      /^\S{1,128}$/.test(request.token)
    )
  if (request.type !== 'review' || !fields(request, 'type', 'mode', 'minutes', 'targets')) return false
  const { mode, minutes, targets } = request
  if (!modes.has(mode) || !thresholds.has(minutes) || !Array.isArray(targets)) return false
  if (
    !targets.length ||
    targets.length > maxCleanup ||
    Reflect.ownKeys(targets).length !== targets.length + 1
  )
    return false
  const ids = new Set<number>()
  for (const target of targets) {
    if (!target || typeof target !== 'object' || !fields(target, 'id', 'revision')) return false
    const { id, revision } = target
    if (!counter(id) || !id || ids.has(id) || !counter(revision)) return false
    ids.add(id)
  }
  return true
}

function protection(
  input: CleanupInput,
  tab: Tab,
  activity: Activity | undefined,
  anchor: number,
  validURL: boolean,
): CleanupStatus {
  // Memory saver can mark a parked tab as sleeping even if it is pinned,
  // belongs to a split or has a site rule. Check those protections separately.
  if (tab.id === input.active) return 'current'
  if (input.split?.ids.includes(tab.id)) return 'split'
  if (tab.pinned) return 'pinned'
  if (!tab.url) return 'new'
  if (!validURL || tab.error || !activity) return 'unavailable'
  if (tab.siteAwake) return 'site'
  if (activity.keepAwake) return 'kept'
  if (tab.audible) return 'playing'
  if (tab.loading) return 'loading'
  switch (activity.status) {
    case 'ready':
    case 'sleeping':
      if (tab.parked !== (activity.status === 'sleeping')) return 'unavailable'
      return tab.id === anchor ? 'anchor' : activity.status
    case 'download':
    case 'edited':
    case 'playing':
    case 'loading':
    case 'closing':
    case 'new':
    case 'site':
    case 'split':
    case 'pinned':
    case 'kept':
    case 'current':
      return activity.status
    default:
      return 'unavailable'
  }
}

const usableLive = new Set<MemoryStatus>([
  'ready',
  'current',
  'split',
  'pinned',
  'site',
  'kept',
  'playing',
  'download',
  'edited',
])

function keepOne(rows: CleanupRow[], activity: Map<number, Activity | undefined>) {
  // A protected tab can still be closing, loading or showing an error.
  // Only count copies that can stand in for the page we are about to close.
  const usable = rows.filter(({ tab }) => {
    const info = activity.get(tab.id)
    if (!info || tab.loading || tab.error) return false
    return tab.parked ? info.status === 'sleeping' : usableLive.has(info.status)
  })
  if (!usable.length || usable.some((row) => !row.selectable)) return
  // A tie goes to a loaded tab, then to the first tab in strip order.
  const keeper = usable.reduce((best, row) => {
    if (row.idleMinutes !== best.idleMinutes) return row.idleMinutes < best.idleMinutes ? row : best
    return best.tab.parked && !row.tab.parked ? row : best
  })
  keeper.status = 'keeper'
  keeper.selectable = false
}

export function cleanupRows(
  input: CleanupInput,
  mode: CleanupMode,
  anchor: number,
  minutes: number,
): CleanupRow[] {
  const index = input.tabs.findIndex((tab) => tab.id === anchor)
  if (index < 0 || !modes.has(mode) || (mode === 'idle' && !thresholds.has(minutes))) return []
  const activity = new Map<number, Activity | undefined>()
  for (const item of Array.isArray(input.memory) ? input.memory : []) {
    if (!item || !counter(item.id) || !item.id) continue
    const valid =
      !activity.has(item.id) &&
      counter(item.revision) &&
      counter(item.idleMinutes) &&
      typeof item.keepAwake === 'boolean'
    activity.set(item.id, valid ? item : undefined)
  }
  const names = new Map(input.tabGroups.map((group) => [group.id, group.name]))
  const copies = new Map<string, CleanupRow[]>()
  const rows = input.tabs.map((tab) => {
    const info = activity.get(tab.id)
    const validURL = typeof tab.url === 'string' && !!webURL(tab.url)
    const status = protection(input, tab, info, anchor, validURL)
    const row: CleanupRow = {
      tab,
      revision: info?.revision ?? 0,
      idleMinutes: info?.idleMinutes ?? 0,
      status,
      selectable: status === 'ready' || status === 'sleeping',
      copies: 1,
      groupName: tab.group ? names.get(tab.group) : undefined,
    }
    // Keep the exact original address. Cleaning tracking parameters, decoding
    // the path or dropping a fragment could merge different documents.
    if (validURL) {
      const group = copies.get(tab.url)
      if (group) group.push(row)
      else copies.set(tab.url, [row])
    }
    return row
  })

  const duplicates: CleanupRow[] = []
  for (const group of copies.values()) {
    if (group.length < 2) continue
    if (mode === 'duplicates') keepOne(group, activity)
    for (const row of group) {
      row.copies = group.length
      if (mode === 'duplicates') duplicates.push(row)
    }
  }
  switch (mode) {
    case 'duplicates':
      return duplicates
    case 'idle':
      return rows.filter((row) => row.idleMinutes >= minutes)
    case 'others':
      return rows.filter((row) => row.tab.id !== anchor)
    case 'right':
      return rows.slice(index + 1)
    case 'all':
      return rows
  }
}

function fold(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}

// Search after grouping so filtering a keeper out of view never changes the plan.
export function searchCleanup(rows: CleanupRow[], query: string): CleanupRow[] {
  const terms = fold(query).trim().split(/\s+/).filter(Boolean)
  if (!terms.length) return rows
  return rows.filter(({ tab, groupName }) => {
    let address = typeof tab.url === 'string' ? tab.url : ''
    if (address.includes('%')) {
      try {
        address += ' ' + decodeURI(address)
      } catch {
        // Keep malformed escape sequences searchable as typed.
      }
    }
    const text = fold([tab.title, address, groupName].join(' '))
    return terms.every((term) => text.includes(term))
  })
}
