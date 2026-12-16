import { webURL, type Tab, type TabGroup } from './shared.ts'

const qualifiers = new Map<string, (tab: Tab) => boolean>([
  ['is:pinned', (tab) => tab.pinned],
  ['is:playing', (tab) => tab.audible && !tab.muted],
  ['is:muted', (tab) => tab.muted],
  ['is:sleeping', (tab) => tab.parked],
  ['is:grouped', (tab) => !!tab.group],
])

function fold(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}

function address(raw: string) {
  const url = webURL(raw)
  if (!url) return ''
  const path = url.host + url.pathname
  if (!path.includes('%')) return path
  try {
    return path + ' ' + decodeURI(path)
  } catch {
    return path
  }
}

// Filter the original strip, including collapsed groups and tabs with identical URLs.
export function filterTabs(tabs: readonly Tab[], groups: readonly TabGroup[], input: string): Tab[] {
  const terms = fold(input).trim()
  if (!terms) return tabs.slice()

  const checks: ((tab: Tab) => boolean)[] = []
  const words: string[] = []
  for (const term of terms.split(/\s+/)) {
    const check = qualifiers.get(term)
    if (check) checks.push(check)
    else words.push(term)
  }
  const names = new Map(groups.map((group) => [group.id, group.name]))
  return tabs.filter((tab) => {
    if (!checks.every((check) => check(tab))) return false
    if (!words.length) return true
    // A page without a title can fall back to its full URL, including the query.
    const title = tab.title === tab.url ? '' : tab.title
    const group = tab.group && names.get(tab.group)
    const text = fold([title, address(tab.url), group].join(' '))
    return words.every((word) => text.includes(word))
  })
}
