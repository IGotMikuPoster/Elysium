import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Maximize, Minus, Pin, Plus, Settings, Trash2, X } from 'lucide-react'
import { IconButton, panel, send } from './common.tsx'
import { binding, type Hotkeys } from './hotkey-model.ts'
import { items, toolInfo } from './toolbar-items.tsx'
import { maxToolbar, toolbarAllowed, type ToolbarItem } from './toolbar-model.ts'
import type { State, Tab } from './shared.ts'

const groups = [
  [
    'Workspace',
    ['spaces', 'tabs', 'switcher', 'previousTab', 'groups', 'across', 'split', 'memory', 'cleanup'],
  ],
  ['Library', ['saved', 'bookmarks', 'history', 'downloads', 'readingList', 'vault']],
  ['Page tools', ['trail', 'find', 'reader', 'capture', 'print', 'sites', 'blocker']],
  ['Browser', ['commands', 'media', 'engines', 'verticalTabs', 'themes', 'wallpaper', 'hotkeys']],
] as const

type Entry = (typeof groups)[number][1][number]

function menuAction(id: Entry, state: State, tab: Tab) {
  if (id === 'reader' || id === 'sites' || id === 'blocker' || id === 'hotkeys') {
    const [title, Icon, fixed] = items[id]
    const shortcut = fixed ?? binding(state.prefs.hotkeys, id)
    return { title, Icon, shortcut, tool: undefined, command: { type: 'panel', panel: id } as const }
  }
  if (!toolbarAllowed(id, state.space === 'private')) return null
  return { ...toolInfo(id, state, tab), tool: id }
}

function navigate(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const { key } = event
  if (!['Home', 'End', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(key)) return
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')]
  const current = buttons.findIndex((button) => button === document.activeElement)
  if (!buttons.length) return
  event.preventDefault()
  const step = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1
  let next =
    key === 'Home'
      ? 0
      : key === 'End'
        ? buttons.length - 1
        : (current + step + buttons.length) % buttons.length
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    while (buttons[next].classList.contains('menu-pin'))
      next = (next + step + buttons.length) % buttons.length
  }
  buttons[next].focus()
}

function EditToolbar({ hotkeys }: { hotkeys: Hotkeys }) {
  const [title, Icon] = items.toolbar
  const shortcut = binding(hotkeys, 'toolbar')
  return (
    <button aria-label={title} className="menu-edit" onClick={() => panel('toolbar')}>
      <Icon />
      {title}
      {shortcut && <kbd>{shortcut}</kbd>}
    </button>
  )
}

export function BrowserMenu({ state, tab }: { state: State; tab: Tab }) {
  const [error, setError] = useState('')
  const privateMode = state.space === 'private'
  const page = !!tab.url && !tab.error
  const pinned = state.prefs.toolbar
  const full = pinned.length === maxToolbar
  async function toggle(id: ToolbarItem) {
    const result = await window.elysium.toolbar(state.toolbarId!, id)
    setError(result.error ?? '')
  }
  function entry(id: Entry) {
    if (!page && ['reader', 'capture', 'print', 'find'].includes(id)) return null
    const action = menuAction(id, state, tab)
    if (!action) return null
    const { tool, command, Icon, title: label, shortcut } = action
    const active = !!tool && pinned.includes(tool)
    const pinLabel = active ? 'Unpin ' + label + ' from toolbar' : 'Pin ' + label + ' to toolbar'
    return (
      <div key={id} className="menu-entry">
        <button disabled={id === 'previousTab' && !state.previousTab} onClick={() => send(command)}>
          <Icon />
          {label}
          {shortcut && <kbd>{shortcut}</kbd>}
        </button>
        {tool && (
          <IconButton
            aria-label={pinLabel}
            title={full && !active ? 'Unpin a tool to make room' : pinLabel}
            className="menu-pin"
            disabled={full && !active}
            aria-pressed={active}
            onClick={() => toggle(tool)}
          >
            <Pin />
          </IconButton>
        )}
      </div>
    )
  }
  return (
    <section
      className="dialog menu browser-menu"
      role="dialog"
      aria-label="Browser menu"
      onKeyDown={navigate}
    >
      <div className="menu-quick">
        <button autoFocus onClick={() => send({ type: 'new' })}>
          <Plus />
          New tab<kbd>Ctrl T</kbd>
        </button>
        <button aria-label="Full screen" aria-keyshortcuts="F11" onClick={() => send({ type: 'fullscreen' })}>
          <Maximize />
          Full screen<kbd>F11</kbd>
        </button>
        <button aria-label="Settings" onClick={() => panel('settings')}>
          <Settings /> Settings
        </button>
        {page && (
          <div className="line zoom">
            <IconButton title="Zoom out" onClick={() => send({ type: 'zoom', id: -1 })}>
              <Minus />
            </IconButton>
            <button title="Reset zoom" onClick={() => send({ type: 'zoom', id: 0 })}>
              {tab.zoom}%
            </button>
            <IconButton title="Zoom in" onClick={() => send({ type: 'zoom', id: 1 })}>
              <Plus />
            </IconButton>
          </div>
        )}
        <IconButton title="Close menu" onClick={() => panel(null)}>
          <X />
        </IconButton>
      </div>
      <div className="menu-groups">
        {groups.map(([name, ids]) => (
          <div key={name}>
            <strong>{name}</strong>
            {ids.map(entry)}
          </div>
        ))}
      </div>
      {error && (
        <div className="menu-failure warning" role="alert">
          {error}
        </div>
      )}
      <div className="menu-bottom">
        <EditToolbar hotkeys={state.prefs.hotkeys} />
        <small role="status">
          {pinned.length} / {maxToolbar} pinned
        </small>
        {privateMode ? (
          <button onClick={() => send({ type: 'endPrivate' })}>
            <X />
            End Private
          </button>
        ) : (
          <button onClick={() => send({ type: 'clearData' })}>
            <Trash2 />
            Clear browsing data
          </button>
        )}
      </div>
    </section>
  )
}

export function OverflowMenu({ state, tab, overflow }: { state: State; tab: Tab; overflow: ToolbarItem[] }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    // Growing the window can move the focused item back onto the toolbar.
    const element = ref.current
    if (!overflow.length) panel(null)
    else if (element && !element.contains(document.activeElement))
      element.querySelector<HTMLButtonElement>('button:enabled')?.focus()
  }, [overflow])
  return (
    <div
      className="shade is-menu"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) panel(null)
      }}
    >
      <section
        ref={ref}
        className="dialog menu toolbar-overflow"
        role="dialog"
        aria-label="More tools"
        onKeyDown={navigate}
      >
        {overflow.map((id) => {
          const { title, Icon, shortcut, description, disabled, command } = toolInfo(id, state, tab)
          return (
            <button
              key={id}
              data-tool={id}
              disabled={disabled}
              aria-label={title}
              onClick={() => send(command)}
            >
              <Icon />
              {title}
              {(description || shortcut) && <kbd>{description ?? shortcut}</kbd>}
            </button>
          )
        })}
        <div className="rule" />
        <EditToolbar hotkeys={state.prefs.hotkeys} />
      </section>
    </div>
  )
}
