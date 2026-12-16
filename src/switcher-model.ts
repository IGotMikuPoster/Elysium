export type SwitchOrder = 'ordered' | 'recent'
export type SwitchMode = SwitchOrder | 'instant'
export type SwitcherState = {
  id: string
  ids: number[]
  selected: number
  held: boolean
  order: SwitchOrder
}
export type SwitchAction =
  | { type: 'open'; tab: number }
  | { type: 'cancel' }
  | { type: 'page'; step: 1 | -1 }
  | { type: 'order'; value: SwitchOrder }
export type SwitchStep = 'next' | 'previous' | 'up' | 'down' | 'first' | 'last' | 'pageNext' | 'pagePrevious'

export const switchColumns = 4
export const switchPageSize = switchColumns * 2

export function readSwitchMode(value: unknown): SwitchMode {
  return value === 'instant' || value === 'recent' ? value : 'ordered'
}

export function validSwitchAction(value: unknown): value is SwitchAction {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.hasOwn(value, 'type'))
    return false
  const action = value as SwitchAction
  const count = Reflect.ownKeys(value).length
  if (action.type === 'cancel') return count === 1
  if (count !== 2) return false
  switch (action.type) {
    case 'open':
      return Object.hasOwn(action, 'tab') && Number.isSafeInteger(action.tab) && action.tab > 0
    case 'page':
      return Object.hasOwn(action, 'step') && (action.step === 1 || action.step === -1)
    case 'order':
      return Object.hasOwn(action, 'value') && (action.value === 'ordered' || action.value === 'recent')
    default:
      return false
  }
}

// Track only tabs actually used in this Space. A highlighted card, a new
// background tab and a restored sleeping tab must not become previous tabs.
export class RecentTabs {
  private visits = new Map<string, number[]>()

  observe(space: string, ids: readonly number[], active: number) {
    const live = new Set(ids)
    const recent = (this.visits.get(space) ?? []).filter((id) => id !== active && live.has(id))
    if (live.has(active)) recent.unshift(active)
    if (recent.length) this.visits.set(space, recent)
    else this.remove(space)
  }

  remove(space: string) {
    this.visits.delete(space)
  }

  order(space: string, ids: readonly number[], active: number, order: SwitchOrder): number[] {
    if (order === 'ordered') return ids.slice()
    const remaining = new Set(ids)
    const result: number[] = []
    if (remaining.delete(active)) result.push(active)
    for (const id of this.visits.get(space) ?? []) if (remaining.delete(id)) result.push(id)
    // The remaining tabs have never been activated here. Preserve strip order.
    for (const id of remaining) result.push(id)
    return result
  }

  previous(space: string, ids: readonly number[], active: number): number | undefined {
    const live = new Set(ids)
    return this.visits.get(space)?.find((id) => id !== active && live.has(id))
  }
}

// Move the highlight in the frozen list. Only committing a selection should
// activate a page or update recent order.
export function moveSwitch({ ids, selected }: SwitcherState, step: SwitchStep): number {
  const index = ids.indexOf(selected)
  if (index < 0) return selected
  const count = ids.length
  switch (step) {
    case 'next':
      return ids[(index + 1) % count]
    case 'previous':
      return ids[(index + count - 1) % count]
    case 'first':
      return ids[0]
    case 'last':
      return ids[count - 1]
    case 'up': {
      // The final row can be short. Wrap to the last cell in this column.
      const last = index + Math.floor((count - 1 - index) / switchColumns) * switchColumns
      return ids[index < switchColumns ? last : index - switchColumns]
    }
    case 'down':
      return ids[index + switchColumns] ?? ids[index % switchColumns]
    case 'pageNext': {
      const next = index - (index % switchPageSize) + switchPageSize
      return next >= count ? selected : ids[Math.min(index + switchPageSize, count - 1)]
    }
    case 'pagePrevious':
      return ids[index - switchPageSize] ?? selected
  }
}
