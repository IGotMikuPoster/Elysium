import { builtins, engineFor, searchURL, type SearchEngine } from './search-engines.ts'
import { navigateTo, siteURL, type State, type Engine, type Bookmark, type SearchData } from './shared.ts'
import { instantAnswer } from './answers.ts'

function caption(provider: SearchEngine) {
  return (
    'Search ' +
    provider.name +
    (provider.id.startsWith('custom-') ? ' · ' + new URL(provider.template).host : '')
  )
}

export const scopes = ['@tabs', '@bookmarks', '@history'] as const
type Category = 'tab' | 'bookmark' | 'history' | 'shortcut'
export type Choice = {
  kind: Category | 'open' | 'web' | 'answer' | 'prefix'
  title: string
  caption: string
  value: string
  badge: string
  id?: number
  engine?: Engine
}
type Source = Bookmark & { id?: number; spaceName?: string; groupName?: string }
type Candidate = { key: string; host: string; title: string; score: number; item: Choice }
type Context = Pick<State, 'tabs' | 'prefs' | 'active' | 'space' | 'spaces' | 'tabGroups'>
const labels = { tab: 'Switch tab', bookmark: 'Bookmark', history: 'History', shortcut: 'Shortcut' }
const scores = { tab: 100, bookmark: 60, shortcut: 40, history: 20 }
const indexes = new WeakMap<Bookmark[], { space: string; rows: Candidate[] }>()

function fold(value: string) {
  const lower = value.toLowerCase()
  return /[^\x00-\x7f]/.test(lower) ? lower.normalize('NFD').replace(/\p{M}/gu, '') : lower
}

function candidate(entry: Source, kind: Category): Candidate {
  const url = new URL(entry.url)
  const address = url.host + (url.pathname === '/' ? '' : url.pathname)
  const title = fold(entry.title)
  const favorite = kind === 'bookmark' && entry.favorite
  const extra =
    kind === 'bookmark'
      ? (entry.folder?.join('/') ?? '') + ' ' + (entry.note ?? '')
      : [entry.spaceName, entry.groupName].join(' ')
  return {
    key: title + ' ' + fold(address + ' ' + extra),
    host: url.hostname.replace(/^www\./, ''),
    title,
    score: scores[kind] + (favorite ? 12 : 0),
    item: {
      kind,
      id: entry.id,
      value: entry.url,
      title: entry.title || url.host,
      caption: address,
      badge: entry.spaceName
        ? 'Switch · ' + entry.spaceName
        : entry.groupName
          ? 'Switch · ' + entry.groupName
          : favorite
            ? 'Favorite'
            : labels[kind],
    },
  }
}

// Each focus receives an immutable snapshot. Release the index with the snapshot.
function bookmarkIndex(bookmarks: Bookmark[], space: string) {
  const cached = indexes.get(bookmarks)
  if (cached?.space === space) return cached.rows
  const rows = bookmarks.map((entry) => candidate(entry, 'bookmark'))
  indexes.set(bookmarks, { space, rows })
  return rows
}

function localResults(query: string, state: Context, data: SearchData, filter?: Category): Choice[] {
  if (query.length > 256) return []
  const privateMode = state.space === 'private'
  const words = fold(query).split(/\s+/).filter(Boolean).slice(0, 12)
  const ranked: { score: number; item: Choice }[] = []
  const current = state.tabs.find((tab) => tab.id === state.active)?.url

  function consider({ item, key, host, title, score }: Candidate) {
    if (!filter && item.value === current) return
    for (const word of words) {
      if (!key.includes(word)) return
      if (host === word || title === word) score += 60
      else if (host.startsWith(word) || title.startsWith(word)) score += 35
    }
    // Keep only visible rows. Equal scores retain their original order.
    if (ranked.length === 7 && score <= ranked[6].score) return
    if (filter !== 'tab') {
      const duplicate = ranked.findIndex((row) => row.item.value === item.value)
      if (duplicate >= 0) {
        if (ranked[duplicate].score >= score) return
        ranked.splice(duplicate, 1)
      }
    }
    ranked.push({ score, item })
    ranked.sort((a, b) => b.score - a.score)
    if (ranked.length > 7) ranked.pop()
  }

  if (!filter || filter === 'tab') {
    const names = new Map(state.tabGroups?.map((g) => [g.id, g.name]))
    for (const tab of state.tabs)
      if (tab.id !== state.active && tab.url)
        consider(candidate({ ...tab, groupName: tab.group ? names.get(tab.group) : undefined }, 'tab'))
    if (!privateMode) for (const tab of data.otherTabs) consider(candidate(tab, 'tab'))
  }
  if (!filter || filter === 'bookmark')
    for (const row of bookmarkIndex(data.bookmarks ?? state.prefs.bookmarks, state.space)) consider(row)
  if (!filter && query && state.prefs.links && !state.prefs.favoriteShortcuts)
    for (const entry of state.prefs.shortcuts) consider(candidate(entry, 'shortcut'))
  if (!privateMode && (!filter || filter === 'history'))
    for (const entry of data.history) consider(candidate(entry, 'history'))
  return ranked.map(({ item }) => ({ ...item }))
}

export function suggestions(input: string, state: Context, data: SearchData): Choice[] {
  const text = input.trim()
  const token = text.split(/\s+/, 1)[0].toLowerCase()
  const rest = text.slice(token.length).trim()
  if (text.startsWith('@')) {
    const scope = scopes.find((scope) => scope === token)
    if (scope)
      return localResults(
        rest,
        state,
        data,
        scope === '@tabs' ? 'tab' : scope === '@bookmarks' ? 'bookmark' : 'history',
      )
    if (!rest && scopes.some((scope) => scope.startsWith(token)))
      return scopes
        .filter((scope) => scope.startsWith(token))
        .map((scope) => ({
          kind: 'prefix',
          title: scope,
          caption: 'Search ' + scope.slice(1) + ' locally',
          badge: 'Filter',
          value: scope + ' ',
        }))
  }
  const { engine, customEngines } = state.prefs
  if (text.startsWith('!')) {
    const options = [...builtins, ...customEngines].filter((item) => item.alias.startsWith(token))
    if (rest) {
      const provider = options.find((item) => item.alias === token)
      if (!provider) return []
      const value = searchURL(provider, rest)
      if (!value) return []
      return [
        {
          kind: 'web',
          title: rest,
          caption: caption(provider),
          engine: provider.id,
          badge: token,
          value,
        },
      ]
    }
    return options
      .sort((a, b) => Number(b.alias === token) - Number(a.alias === token))
      .map((item) => ({
        kind: 'prefix',
        title: item.alias,
        caption: caption(item),
        engine: item.id,
        badge: 'Use once',
        value: item.alias + ' ',
      }))
  }
  const rows: Choice[] = []
  const answer = instantAnswer(text)
  if (answer)
    rows.push({
      kind: 'answer',
      title: answer.label,
      caption: text,
      badge: 'Use result',
      value: answer.value,
    })
  if (text.startsWith('=')) return rows
  const website = siteURL(text)
  const destination = text && navigateTo(text, engine, customEngines)
  if (destination) {
    if (website && !answer)
      rows.push({
        kind: 'open',
        title: website.href,
        caption: 'Open address',
        badge: 'Go',
        value: website.href,
      })
    else {
      const provider = engineFor(engine, customEngines)
      if (provider) {
        const value = website ? searchURL(provider, text) : destination
        if (value)
          rows.push({
            kind: 'web',
            title: text,
            caption: caption(provider),
            badge: 'Search',
            engine,
            value,
          })
      }
    }
  } else if (text) return rows
  return [...rows, ...localResults(text, state, data)].slice(0, 7)
}
