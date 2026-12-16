import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  BookOpen,
  Check,
  ChevronsRight,
  Focus,
  GripVertical,
  House,
  LayoutPanelTop,
  Menu,
  Minus,
  Plus,
  RotateCw,
  Search,
  ShieldCheck,
  Star,
  VenetianMask,
  X,
} from 'lucide-react'
import { IconButton, panel } from './common.tsx'
import type { State } from './shared.ts'
import { shortcutQuery, toolbarItems, toolbarShortcut } from './toolbar-items.tsx'
import {
  maxToolbar,
  moveToolbar,
  privateToolbar,
  splitToolbar,
  toolbarAllowed,
  toolbarPresets,
  type ToolbarItem,
} from './toolbar-model.ts'

const presetIcons = [LayoutPanelTop, Focus, BookOpen, AudioLines]
const keywords: Partial<Record<ToolbarItem, string>> = {
  capture: 'screenshot snapshot',
  commands: 'command palette',
  trail: 'forward back navigation branch',
  engines: 'keyword alias',
  media: 'audio video music playback',
  memory: 'sleep tabs',
  switcher: 'switch open tabs recently used order',
  previousTab: 'previous switch back recent',
  cleanup: 'inactive close duplicates tabs tidy',
  mute: 'audio sound',
  print: 'pdf',
  reopen: 'restore closed tab',
  themes: 'colors appearance',
  verticalTabs: 'sidebar',
  wallpaper: 'image picture',
}

function sameOrder(a: ToolbarItem[], b: ToolbarItem[]) {
  return a.length === b.length && a.every((id, i) => b[i] === id)
}

function ToolbarPreview({
  draft,
  shortcut,
  change,
  selected,
  select,
  focusSearch,
}: {
  draft: ToolbarItem[]
  shortcut?: string
  change: (next: ToolbarItem[]) => void
  selected: ToolbarItem | undefined
  select: (id: ToolbarItem) => void
  focusSearch: () => void
}) {
  const [width, setWidth] = useState(window.innerWidth)
  const [target, setTarget] = useState<number>()
  const dragged = useRef<ToolbarItem | null>(null)
  const preview = useRef<HTMLDivElement>(null)
  const focus = useRef(false)
  const { visible, overflow } = splitToolbar(draft, width)
  const selectedIndex = selected ? draft.indexOf(selected) : -1
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  // Moving a focused node in the DOM can send keyboard focus to the document.
  useLayoutEffect(() => {
    if (!focus.current) return
    focus.current = false
    if (selected) preview.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus()
    else focusSearch()
  }, [draft, selected, focusSearch])

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= draft.length) return
    focus.current = true
    select(draft[from])
    change(moveToolbar(draft, from, to))
  }
  function remove(index: number) {
    focus.current = true
    change(draft.filter((_, i) => i !== index))
    const next = draft[index + 1] ?? draft[index - 1]
    if (next) select(next)
  }

  return (
    <div className="toolbar-stage">
      <div className="line">
        <strong>Toolbar preview</strong>
        <small aria-live="polite">
          {draft.length} of {maxToolbar}
          {!!overflow.length && ' · ' + overflow.length + ' in More tools'}
        </small>
        <small className="line toolbar-drag-hint">
          <GripVertical /> Drag to reorder or use <kbd>Shift + ← / →</kbd>
        </small>
      </div>
      <div className="toolbar-preview" role="group" aria-label="Arrange tools" ref={preview}>
        <ArrowLeft />
        <ArrowRight />
        <RotateCw />
        <House />
        <span aria-hidden="true">
          <Search /> Address bar <ShieldCheck /> <Star />
        </span>
        {draft.map((id, index) => {
          const [name, Icon] = toolbarItems[id]
          const more = index >= visible.length
          const picked = id === selected
          return (
            <button
              key={id}
              data-tool={id}
              data-overflow={more}
              data-target={
                target === index && !picked ? (index < selectedIndex ? 'before' : 'after') : undefined
              }
              aria-description={
                'Position ' + (index + 1) + ' of ' + draft.length + (more ? ' in More tools' : '')
              }
              title={name + (more ? ' · More tools' : '')}
              aria-label={'Arrange ' + name}
              aria-pressed={picked}
              aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight Delete"
              onFocus={() => select(id)}
              onClick={() => select(id)}
              onKeyDown={(event) => {
                if (event.ctrlKey || event.altKey || event.metaKey) return
                if (event.key === 'Delete' || event.key === 'Backspace') {
                  event.preventDefault()
                  if (!event.repeat) remove(index)
                }
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                event.preventDefault()
                const next = index + (event.key === 'ArrowLeft' ? -1 : 1)
                if (event.shiftKey) move(index, next)
                else preview.current?.querySelectorAll('button')[next]?.focus()
              }}
              draggable
              onDragStart={(event) => {
                dragged.current = id
                select(id)
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('application/x-elysium-tool', id)
              }}
              onDragOver={(event) => {
                if (!dragged.current) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                setTarget(index)
              }}
              onDragLeave={() => setTarget(undefined)}
              onDrop={(event) => {
                event.preventDefault()
                if (dragged.current) move(draft.indexOf(dragged.current), index)
                dragged.current = null
                setTarget(undefined)
              }}
              onDragEnd={() => {
                dragged.current = null
                setTarget(undefined)
              }}
            >
              {index === visible.length && <ChevronsRight />}
              <Icon />
            </button>
          )
        })}
        <Menu />
      </div>
      <div className="line toolbar-arrange">
        {selected ? (
          <>
            <span className="line" aria-live="polite">
              <small>{selectedIndex + 1}</small>
              <strong>{toolbarItems[selected][0]}</strong>
              {shortcut && <kbd>{shortcut}</kbd>}
            </span>
            <IconButton
              title="Move left"
              disabled={!selectedIndex}
              onClick={() => move(selectedIndex, selectedIndex - 1)}
            >
              <ArrowLeft />
            </IconButton>
            <IconButton
              title="Move right"
              disabled={selectedIndex === draft.length - 1}
              onClick={() => move(selectedIndex, selectedIndex + 1)}
            >
              <ArrowRight />
            </IconButton>
            <button onClick={() => remove(selectedIndex)}>
              <Minus />
              Remove
            </button>
          </>
        ) : (
          <small>Only navigation, the address bar and the menu will remain.</small>
        )}
      </div>
    </div>
  )
}

export function ToolbarPanel({ state }: { state: State }) {
  const privateMode = state.space === 'private'
  const original = state.prefs.toolbar
  const [draft, setDraft] = useState(original)
  const [picked, select] = useState<ToolbarItem>(original[0])
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLDivElement>(null)
  const full = draft.length >= maxToolbar
  const selected = draft.includes(picked) ? picked : draft[0]
  const words = query.toLowerCase().trim().split(/\s+/)
  const keys = shortcutQuery(query)
  const tools = Object.keys(toolbarItems)
    .filter((id): id is ToolbarItem => toolbarAllowed(id, privateMode))
    .filter((id) => {
      const [name] = toolbarItems[id]
      const shortcut = toolbarShortcut(state.prefs.hotkeys, id)
      if (keys) return shortcut.toLowerCase() === keys
      const text = [name, shortcut, keywords[id], id].join(' ').toLowerCase()
      return words.every((word) => text.includes(word))
    })

  useLayoutEffect(() => {
    gallery.current?.scrollTo(0, 0)
  }, [query])
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.isComposing || busy) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (query) {
          setQuery('')
          field.current?.focus()
        } else panel(null)
      } else if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        field.current?.select()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [query, busy])

  function change(next: ToolbarItem[]) {
    setError('')
    setDraft(next)
  }
  function toggle(id: ToolbarItem) {
    if (draft.includes(id)) change(draft.filter((item) => item !== id))
    else if (!full) {
      select(id)
      change([...draft, id])
    }
  }
  async function apply() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await window.elysium.toolbar(state.toolbarId!, draft)
      if (result.error) setError(result.error)
    } catch {
      setError('Could not save your toolbar. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div
      className="shade"
      onMouseDown={(event) => {
        if (!busy && event.target === event.currentTarget) panel(null)
      }}
    >
      <section className="dialog toolbar-editor" role="dialog" aria-label="Customize toolbar" inert={busy}>
        <header>
          <span className="toolbar-editor-mark">{privateMode ? <VenetianMask /> : <LayoutPanelTop />}</span>
          <div>
            <h2>Customize toolbar</h2>
            <small>{privateMode ? 'Only for this Private session' : 'Shared across regular Spaces'}</small>
          </div>
          <div role="group" aria-label="Toolbar presets" className="toolbar-presets">
            {toolbarPresets.map(({ name, items }, index) => {
              const Icon = presetIcons[index]
              const layout = privateMode ? privateToolbar(items) : items
              return (
                <button
                  key={name}
                  aria-pressed={sameOrder(layout, draft)}
                  title={layout.map((id) => toolbarItems[id][0]).join(' · ')}
                  onClick={() => {
                    change(layout)
                    select(layout[0])
                    setQuery('')
                  }}
                >
                  <Icon /> {name}
                </button>
              )
            })}
          </div>
          <IconButton title="Close toolbar editor" onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>
        <ToolbarPreview
          draft={draft}
          shortcut={selected && toolbarShortcut(state.prefs.hotkeys, selected)}
          change={change}
          selected={selected}
          select={select}
          focusSearch={() => field.current?.focus()}
        />
        <div className="line toolbar-library">
          <strong>Tools</strong>
          <small>{tools.length}</small>
          <div className="line toolbar-find">
            <Search />
            <input
              ref={field}
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Find tools"
              placeholder="Find tools"
              autoComplete="off"
              spellCheck={false}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                if (event.key === 'Enter' && !event.repeat && tools.length) toggle(tools[0])
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  gallery.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus()
                }
              }}
            />
            {query ? (
              <IconButton
                title="Clear search"
                onClick={() => {
                  setQuery('')
                  field.current?.focus()
                }}
              >
                <X />
              </IconButton>
            ) : (
              <kbd>Ctrl F</kbd>
            )}
          </div>
        </div>
        <div className="toolbar-gallery" ref={gallery}>
          {tools.map((id) => {
            const [name, Icon] = toolbarItems[id]
            const shortcut = toolbarShortcut(state.prefs.hotkeys, id)
            const added = draft.includes(id)
            const blocked = full && !added
            return (
              <button
                className="toolbar-choice"
                key={id}
                data-tool={id}
                aria-label={name}
                aria-pressed={added}
                disabled={blocked}
                title={
                  blocked
                    ? 'Remove a tool to make room'
                    : (added ? 'Remove ' : 'Add ') + name + (shortcut ? ' · ' + shortcut : '')
                }
                onClick={() => toggle(id)}
              >
                <Icon />
                <span>{name}</span>
                {added ? <Check /> : <Plus />}
              </button>
            )
          })}
          {!tools.length && <small role="status">No tools match your search.</small>}
        </div>
        <div className="line toolbar-editor-bottom">
          {error ? (
            <small role="alert" className="warning">
              {error}
            </small>
          ) : (
            <small aria-live="polite">
              {full ? 'Remove a tool to make room for another.' : 'Click a tool to add or remove it.'}
            </small>
          )}
          <button className="secondary" onClick={() => panel(null)}>
            Cancel
          </button>
          <button className="primary" disabled={sameOrder(original, draft)} onClick={apply}>
            <Check />
            Apply
          </button>
        </div>
      </section>
    </div>
  )
}
