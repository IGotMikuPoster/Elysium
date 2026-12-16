import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  EyeOff,
  MousePointer2,
  ArrowDown,
  ArrowLeftRight,
  PanelLeft,
  PanelTop,
  PanelLeftClose,
  ListFilter,
  ArrowUp,
  Bookmark,
  BookMarked,
  Star,
  CornerDownLeft,
  Copy,
  GitFork,
  Link2,
  Maximize,
  History,
  Pin,
  Orbit,
  VenetianMask,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Volume2,
  type LucideIcon,
} from 'lucide-react'
import { SiteIcon, panel, send } from './common.tsx'
import { binding } from './hotkey-model.ts'
import { shortcutQuery, type ToolEntry } from './toolbar-items.tsx'
import type { Command, Panel, State, Tab } from './shared.ts'

type Choice = {
  title: string
  command: Command
  badge?: string
  url?: string
  icon?: LucideIcon
  hint?: string
}

const hints: Partial<Record<Panel, string>> = {
  hotkeys: 'edit customize keyboard shortcuts hotkeys bindings keys remap',
  trail: 'back forward navigation pages visited branch previous next',
  toolbar: 'pin unpin toolbar buttons actions rearrange order icons layout tools',
  wallpaper: 'wallpaper picture local image photo customization',
  engines: 'keyword alias !bang shortcuts search provider default site template',
  themes: 'colors theme appearance settings palette custom create edit glow',
  capture: 'screenshot clip snapshot full page visible area crop redact copy save png image',
  print: 'printer preview save as PDF export paper page portrait landscape',
  across: 'search page text content phrase words loaded pages',
  saved: 'save restore workspace reopen tabs layout',
  media: 'audio video music playing play pause mute sound player speed seek podcast',
  switcher: 'cycle tabs ctrl tab recent order',
  cleanup: 'close tabs duplicate duplicates clean up inactive tidy other tabs to right bulk undo',
  memory: 'sleep tabs wake inactive RAM performance background unload',
  blocker: 'ads trackers protection',
  sites:
    'settings sound mute zoom reduce motion animations keep awake exceptions customize site icon favicon badge letter',
}

function choices(state: State, active: Tab, items: Record<string, ToolEntry>, query: string) {
  const paired = state.split?.ids.includes(active.id)
  const vertical = state.prefs.tabLayout.vertical
  const { hotkeys } = state.prefs
  const actions: Choice[] = [
    { title: 'New tab', icon: Plus, badge: 'Ctrl T', command: { type: 'new' } },
    {
      title: 'Settings',
      icon: Settings,
      hint: 'make default browser updates install choose windows',
      command: { type: 'panel', panel: 'settings' },
    },
    { title: 'Reopen closed tab', icon: RotateCcw, badge: 'Ctrl Shift T', command: { type: 'reopen' } },
    {
      title: 'Full screen',
      icon: Maximize,
      badge: 'F11',
      hint: 'fullscreen focus hide toolbar',
      command: { type: 'fullscreen' },
    },
    {
      title: state.space === 'private' ? 'End Private' : 'Open Private',
      icon: VenetianMask,
      badge: state.space === 'private' ? undefined : 'Ctrl Shift N',
      command: { type: state.space === 'private' ? 'endPrivate' : 'private' },
    },
    {
      title: vertical ? 'Use horizontal tabs' : 'Use vertical tabs',
      icon: vertical ? PanelTop : PanelLeft,
      badge: binding(hotkeys, 'verticalTabs'),
      hint: 'sidebar layout tab placement',
      command: { type: 'verticalTabs' },
    },
    {
      title: 'Search tabs',
      icon: ListFilter,
      badge: binding(hotkeys, 'filterTabs'),
      hint: 'filter tabs',
      command: { type: 'filterTabs' },
    },
    ...(vertical
      ? [
          {
            title: state.prefs.tabLayout.compact ? 'Expand sidebar' : 'Collapse sidebar',
            icon: PanelLeftClose,
            badge: binding(hotkeys, 'compactTabs'),
            hint: 'compact vertical tabs',
            command: { type: 'compactTabs' },
          } as Choice,
        ]
      : []),
    ...state.spaces
      .filter((space) => space.id !== state.space && space.id !== 'private')
      .map((space): Choice => ({
        title: space.name,
        badge: 'Switch Space',
        icon: Orbit,
        command: { type: 'chooseSpace', space: space.id },
      })),
    ...Object.entries(items)
      .filter(
        ([key]) =>
          (state.space !== 'private' || !['vault', 'readingList', 'saved', 'wallpaper'].includes(key)) &&
          (!['reader', 'print', 'capture'].includes(key) || (active.url && !active.error)),
      )
      .map(([name, [label, icon, fixed]]): Choice => ({
        title: name === 'split' && paired ? 'Exit split view' : label,
        icon,
        badge: fixed ?? binding(hotkeys, name),
        hint: hints[name as Panel],
        command: name === 'split' ? { type: 'toggleSplit' } : { type: 'panel', panel: name as Panel },
      })),
    {
      title: state.prefs.bookmarkBar === 'always' ? 'Hide bookmarks bar' : 'Show bookmarks bar',
      icon: PanelTop,
      badge: 'Ctrl Shift B',
      hint: 'favorites toolbar links',
      command: { type: 'toggleBookmarkBar' },
    },
    {
      title: 'Browse bookmark folders',
      icon: BookMarked,
      hint: 'bookmarks bar favorites search',
      command: { type: 'showBookmarks', view: 'all' },
    },
    { title: active.pinned ? 'Unpin tab' : 'Pin tab', icon: Pin, command: { type: 'pin', id: active.id } },
    {
      title: active.muted ? 'Unmute tab' : 'Mute tab',
      icon: Volume2,
      badge: 'Ctrl Shift M',
      command: { type: 'mute', id: active.id },
    },
    {
      title: 'Duplicate tab',
      icon: Copy,
      badge: binding(hotkeys, 'duplicate'),
      command: { type: 'duplicate', id: active.id },
    },
    { title: 'New linked tab', icon: GitFork, command: { type: 'branch', id: active.id } },
  ]
  actions.push({
    title: 'Hidden elements',
    icon: EyeOff,
    hint: 'ad blocker hide show restore custom site rules',
    command: { type: 'panel', panel: 'hidden' },
  })
  if (
    active.url &&
    !active.error &&
    state.prefs.adBlock &&
    !active.loading &&
    !state.prefs.allowedSites.includes(new URL(active.url).hostname)
  )
    actions.push({
      title: 'Hide an element',
      icon: MousePointer2,
      hint: 'ad blocker picker distraction cosmetic',
      command: { type: 'panel', panel: 'picker' },
    })
  if (active.url && !active.error)
    actions.push({
      title: state.prefs.bookmarks.some((item) => item.url === active.url && item.favorite)
        ? 'Remove page from favorites'
        : 'Add page to favorites',
      icon: Star,
      badge: 'Ctrl Shift D',
      hint: 'bookmarks bar shortcuts',
      command: { type: 'favoritePage' },
    })
  if (active.url && !active.error)
    actions.push({
      title: 'Copy clean link',
      badge: 'Ctrl Shift C',
      icon: Link2,
      hint: 'address share tracking parameters',
      command: { type: 'copyLink' },
    })
  if (state.previousTab)
    actions.push({
      title: 'Last used tab',
      icon: ArrowLeftRight,
      badge: binding(hotkeys, 'previousTab'),
      hint: 'previous switch back recent',
      command: { type: 'previousTab' },
    })
  if (paired) actions.push({ title: 'Swap sides', icon: ArrowLeftRight, command: { type: 'swap' } })
  const normalized = query.trim().toLowerCase()
  if (!normalized) return actions
  const names = new Map(state.tabGroups.map((g) => [g.id, g.name]))
  const pages: Choice[] = state.tabs
    .filter((tab) => tab.id !== active.id)
    .map((tab) => ({
      title: tab.title,
      url: tab.url,
      badge: (tab.group && names.get(tab.group)) || 'Switch tab',
      hint: 'switch tab',
      command: { type: 'select', id: tab.id },
    }))
  for (const tab of state.otherTabs)
    pages.push({
      title: tab.title,
      url: tab.url,
      badge: tab.spaceName,
      hint: [tab.groupName, 'switch tab space'].join(' '),
      command: { type: 'jumpTab', id: tab.id },
    })
  const saved = new Map(state.prefs.bookmarks.map((item) => [item.url, item]))
  const known = new Set([...state.tabs, ...state.otherTabs].map((tab) => tab.url))
  for (const entry of [...state.prefs.bookmarks, ...state.history]) {
    if (known.has(entry.url)) continue
    known.add(entry.url)
    const bookmark = saved.get(entry.url)
    pages.push({
      title: entry.title,
      url: entry.url,
      icon: bookmark ? Bookmark : History,
      badge: bookmark ? (bookmark.favorite ? 'Favorite' : 'Bookmark') : 'History',
      hint: bookmark ? [bookmark.folder?.join(' '), bookmark.note, 'bookmark'].join(' ') : undefined,
      command: { type: 'navigate', value: entry.url },
    })
  }
  const words = normalized.split(/\s+/)
  const keys = shortcutQuery(normalized)
  // Keep matching pages searchable even when a title is also a key name, such as F1.
  const matchingShortcuts = keys ? actions.filter(({ badge }) => badge?.toLowerCase() === keys) : []
  const results = (keys ? pages : [...actions, ...pages]).filter((item) => {
    const searchable = [item.title, item.hint, item.url, item.badge].join(' ').toLowerCase()
    return words.every((word) => searchable.includes(word))
  })
  const score = (item: Choice) =>
    item.title.toLowerCase().startsWith(normalized)
      ? 2
      : item.title.toLowerCase().includes(normalized)
        ? 1
        : 0
  results.sort((a, b) => score(b) - score(a))
  return matchingShortcuts.concat(results.slice(0, 40 - matchingShortcuts.length))
}

export function Commands({
  state,
  active,
  items,
}: {
  state: State
  active: Tab
  items: Record<string, ToolEntry>
}) {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const results = useMemo(() => choices(state, active, items, query), [state, active, items, query])
  const index = Math.max(0, Math.min(cursor, results.length - 1))
  useLayoutEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index, query])
  function choose(choice?: Choice) {
    if (!choice) return
    if (['mute', 'pin'].includes(choice.command.type)) panel(null)
    send(choice.command)
  }
  return (
    <div
      className="shade"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) panel(null)
      }}
    >
      <section className="dialog palette" role="dialog" aria-label="Command palette">
        <div className="palette-box">
          <Search />
          <input
            role="combobox"
            aria-label="Search commands and pages"
            aria-controls="choices"
            aria-activedescendant={results.length ? 'choice-' + index : undefined}
            aria-expanded="true"
            placeholder="Search commands, Spaces, tabs, bookmarks and history"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setCursor(0)
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Enter') {
                event.preventDefault()
                choose(results[index])
              }
              if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && results.length) {
                event.preventDefault()
                setCursor((index + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length)
              }
            }}
          />
          <button onClick={() => panel(null)}>Esc</button>
        </div>
        <div className="command-list" role="listbox" aria-label="Results" id="choices" ref={list}>
          {results.map(({ title, icon: Icon, url, badge, command }, i) => (
            <button
              key={i}
              tabIndex={-1}
              role="option"
              aria-selected={i === index}
              id={'choice-' + i}
              onClick={() => choose(results[i])}
              onPointerMove={(event) => {
                if (event.movementX || event.movementY) setCursor(i)
              }}
            >
              {Icon ? (
                <Icon />
              ) : (
                <SiteIcon url={url ?? ''} tab={command.type === 'select' ? command.id : undefined} />
              )}
              <span className="grow">
                <strong>{title}</strong>
                {url && <small>{new URL(url).host}</small>}
              </span>
              {badge && <kbd>{badge}</kbd>}
            </button>
          ))}
        </div>
        {!results.length && <div className="empty">No results. Press Ctrl + L to search the web.</div>}
        <div className="palette-help">
          <ArrowUp />
          <ArrowDown /> Move <CornerDownLeft /> Select <div className="spacer" />
          Local search
        </div>
      </section>
    </div>
  )
}
