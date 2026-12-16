import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeftToLine,
  ArrowRightToLine,
  Check,
  ListFilter,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search,
  X,
} from 'lucide-react'
import { defaultTabLayout, type State } from './shared.ts'
import { COMPACT_RAIL, MIN_RAIL } from './workspace.ts'
import { filterTabs } from './tab-filter.ts'
import { IconButton, send } from './common.tsx'
import { TabList } from './tab-strip.tsx'
import { ariaShortcut, toolTitle } from './toolbar-items.tsx'

type RailProps = { state: State; width: number; max: number }
const statuses = ['Pinned', 'Playing', 'Muted', 'Sleeping', 'Grouped']

function ResizeHandle({ state, width, max }: RailProps) {
  const direction = state.prefs.tabLayout.side === 'left' ? 1 : -1
  const drag = useRef<{ start: number; width: number; last: number; pointer: number } | undefined>(undefined)
  function setWidth(value: number | null, commit = true) {
    send({ type: 'railWidth', space: state.space, width: value, commit })
  }
  function clamp(value: number) {
    return Math.max(MIN_RAIL, Math.min(max, Math.round(value)))
  }
  function cancel() {
    if (!drag.current) return
    drag.current = undefined
    setWidth(null)
  }
  return (
    <div
      className="rail-divider"
      role="separator"
      aria-label="Resize sidebar"
      tabIndex={0}
      aria-valuemin={MIN_RAIL}
      aria-valuemax={max}
      aria-valuenow={width}
      aria-orientation="vertical"
      title="Drag to resize · Double-click to reset"
      onDoubleClick={() => setWidth(defaultTabLayout.width)}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') setWidth(clamp(width + 16 * direction))
        else if (event.key === 'ArrowLeft') setWidth(clamp(width - 16 * direction))
        else if (event.key === 'Home') setWidth(defaultTabLayout.width)
        else if (event.key === 'End') setWidth(max)
        else if (event.key === 'Escape') cancel()
        else return
        event.preventDefault()
      }}
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { start: event.clientX, width, last: width, pointer: event.pointerId }
      }}
      onPointerMove={(event) => {
        const active = drag.current
        if (!active || active.pointer !== event.pointerId) return
        const next = clamp(active.width + (event.clientX - active.start) * direction)
        if (active.last === next) return
        active.last = next
        setWidth(next, false)
      }}
      onPointerUp={(event) => {
        const active = drag.current
        if (!active || active.pointer !== event.pointerId) return
        drag.current = undefined
        const next = clamp(active.width + (event.clientX - active.start) * direction)
        setWidth(active.width === next ? null : next)
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
    />
  )
}

export function TabRail({ state, width, max }: RailProps) {
  const { tabLayout: layout } = state.prefs
  const compact = width === COMPACT_RAIL
  const left = layout.side === 'left'
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const [open, setOpen] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const hits = !compact && query.trim() ? filterTabs(state.tabs, state.tabGroups, query) : undefined
  const index = Math.min(cursor, (hits ?? state.tabs).length - 1)
  const match = hits?.[index]
  const Toggle = compact ? (left ? PanelLeftOpen : PanelRightOpen) : left ? PanelLeftClose : PanelRightClose
  const Side = left ? ArrowRightToLine : ArrowLeftToLine
  function edit(value: string) {
    setQuery(value)
    setCursor(0)
  }
  function reset() {
    edit('')
    setOpen(false)
  }
  useEffect(reset, [state.active, compact])
  function chooseStatus(name: string) {
    const token = 'is:' + name.toLowerCase()
    const terms = query.trim().split(/\s+/).filter(Boolean)
    const active = terms.some((value) => value.toLowerCase() === token)
    const next = terms.filter((value) => value.toLowerCase() !== token)
    if (!active) next.unshift(token)
    edit(next.length ? next.join(' ') + ' ' : '')
    setOpen(false)
    field.current?.focus()
  }
  return (
    <aside aria-label="Vertical tabs" className={'tab-rail' + (compact ? ' compact' : '')} style={{ width }}>
      <div className="rail-heading">
        {!compact && (
          <>
            <strong>Tabs</strong>
            <small>{state.tabs.length}</small>
            <div className="spacer" />
          </>
        )}
        <IconButton
          title={left ? 'Move sidebar right' : 'Move sidebar left'}
          onClick={() =>
            send({
              type: 'tabLayout',
              space: state.space,
              value: { ...layout, side: left ? 'right' : 'left' },
            })
          }
        >
          <Side />
        </IconButton>
        <IconButton
          title={compact ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-keyshortcuts={ariaShortcut(state.prefs.hotkeys, 'compactTabs')}
          onClick={() => send({ type: 'compactTabs' })}
        >
          <Toggle />
        </IconButton>
      </div>
      {compact ? (
        <IconButton
          title={toolTitle(state.prefs.hotkeys, 'filterTabs')}
          onClick={() => send({ type: 'filterTabs' })}
        >
          <Search />
        </IconButton>
      ) : (
        <div
          className="rail-filter"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && open) {
              event.preventDefault()
              setOpen(false)
              field.current?.focus()
            }
          }}
        >
          <Search />
          <input
            ref={field}
            aria-label="Filter tabs"
            aria-keyshortcuts={ariaShortcut(state.prefs.hotkeys, 'filterTabs')}
            aria-controls="vertical-tab-list"
            placeholder="Filter tabs"
            maxLength={256}
            spellCheck={false}
            autoComplete="off"
            value={query}
            onChange={(event) => {
              edit(event.target.value)
              setOpen(false)
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Escape' && !open) {
                event.preventDefault()
                if (query) reset()
                else {
                  field.current?.blur()
                  send({ type: 'focusPage' })
                }
              }
              if (event.key === 'Enter' && match) {
                event.preventDefault()
                reset()
                field.current?.blur()
                send({ type: 'select', id: match.id })
              }
              if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && hits?.length) {
                event.preventDefault()
                setCursor((index + (event.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length)
              }
            }}
          />
          {!!query && (
            <IconButton
              title="Clear tab filter"
              onClick={() => {
                reset()
                field.current?.focus()
              }}
            >
              <X />
            </IconButton>
          )}
          <IconButton title="Filter by status" aria-expanded={open} onClick={() => setOpen(!open)}>
            <ListFilter />
          </IconButton>
          {open && (
            <div className="rail-filters">
              {statuses.map((name) => {
                const token = 'is:' + name.toLowerCase()
                const checked = query.toLowerCase().split(/\s+/).includes(token)
                return (
                  <button key={name} aria-pressed={checked} onClick={() => chooseStatus(name)}>
                    {name}
                    <div className="spacer" />
                    {checked ? (
                      <Check />
                    ) : (
                      <small>{filterTabs(state.tabs, state.tabGroups, token).length}</small>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
      {hits && (
        <div className="rail-hits" role="status" aria-atomic="true">
          {hits.length} {hits.length === 1 ? 'match' : 'matches'}
          {match && (
            <span>
              {index + 1} / {hits.length}
              <span className="rail-announcement">{match.title}</span>
            </span>
          )}
        </div>
      )}
      <TabList state={state} vertical filtered={hits} cursor={match?.id} onSelect={reset} />
      <div className="rail-footer">
        <button
          title="New tab (Ctrl + T)"
          aria-label="New tab"
          onClick={() => {
            reset()
            send({ type: 'new' })
          }}
        >
          <Plus />
          {!compact && (
            <>
              New tab
              <div className="spacer" />
              <kbd>Ctrl T</kbd>
            </>
          )}
        </button>
      </div>
      {!compact && <ResizeHandle state={state} width={width} max={max} />}
    </aside>
  )
}
