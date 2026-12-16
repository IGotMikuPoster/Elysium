import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import {
  ChevronRight,
  ChevronLeft,
  Folders,
  Copy,
  LoaderCircle,
  Moon,
  Pin,
  Volume2,
  VolumeX,
  Plus,
  Search,
  Minus,
  Square,
  X,
} from 'lucide-react'
import { IconButton, Mark, SiteIcon, panel, send } from './common.tsx'
import { SpaceButton } from './spaces.tsx'
import type { State, TabGroup, GroupChange } from './shared.ts'

export function TabStrip({ state }: { state: State }) {
  const selected = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  const lastScroll = useRef(0)
  function scroll(direction: number, drag = false) {
    const strip = rail.current
    if (!strip) return
    if (drag) {
      const now = performance.now()
      if (now - lastScroll.current < 180) return
      lastScroll.current = now
    }
    strip.scrollLeft += direction * (drag ? 116 : Math.max(130, strip.clientWidth * 0.75))
  }
  function arrow(direction: number) {
    const left = direction < 0
    return (
      <IconButton
        title={left ? 'Scroll tabs left' : 'Scroll tabs right'}
        className={left ? 'strip-left' : 'strip-right'}
        onDragOver={(event) => {
          if (!dragging.current && !draggingGroup.current) return
          event.preventDefault()
          scroll(direction, true)
        }}
        onClick={() => scroll(direction)}
      >
        {left ? <ChevronLeft /> : <ChevronRight />}
      </IconButton>
    )
  }
  const dragging = useRef<number | null>(null)
  const [over, setOver] = useState<number>()
  const draggingGroup = useRef<string | null>(null)
  const [groupTarget, setGroupTarget] = useState<string>()
  const groups = new Map(state.tabGroups.map((group) => [group.id, group]))
  const counts = new Map<string, number>()
  for (const tab of state.tabs) if (tab.group) counts.set(tab.group, (counts.get(tab.group) ?? 0) + 1)
  const order =
    state.tabs.map((tab) => [tab.id, tab.group, tab.pinned, tab.muted || tab.audible].join('-')).join(',') +
    state.tabGroups.map((g) => g.name + Number(g.collapsed)).join(',') +
    state.split?.ids.join(',')
  const visibleSplit: number[] = state.split?.ids.includes(state.active) ? state.split.ids : []
  const change = (request: GroupChange) => void window.elysium.tabGroups(state.space, request)
  function clear() {
    dragging.current = null
    draggingGroup.current = null
    setOver(undefined)
    setGroupTarget(undefined)
  }
  function chip(group: TabGroup) {
    const { id, name, color, collapsed } = group
    const action = (collapsed ? 'Expand ' : 'Collapse ') + name
    return (
      <button
        className={'group-chip' + (groupTarget === id ? ' tg-drop' : '')}
        data-tab-color={color}
        title={action}
        aria-label={action}
        aria-expanded={!collapsed}
        draggable
        onDragStart={(event) => {
          draggingGroup.current = id
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('application/x-elysium-group', id)
        }}
        onDragOver={(event) => {
          if (
            (!dragging.current && !draggingGroup.current) ||
            draggingGroup.current === id ||
            state.tabs.find((tab) => tab.id === dragging.current)?.pinned
          )
            return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          setOver(undefined)
          setGroupTarget(id)
        }}
        onDragLeave={() => setGroupTarget(undefined)}
        onDragEnd={clear}
        onDrop={(event) => {
          event.preventDefault()
          if (draggingGroup.current && draggingGroup.current !== id)
            change({ type: 'reorder', from: draggingGroup.current, to: id })
          else if (dragging.current) change({ type: 'move', ids: [dragging.current], group: id })
          clear()
        }}
        onClick={() => change({ type: 'toggle', id })}
        onContextMenu={(event) => {
          event.preventDefault()
          send({ type: 'manageGroup', id })
        }}
      >
        <ChevronRight />
        <bdi>{name}</bdi>
        <span>{counts.get(id)}</span>
      </button>
    )
  }
  useLayoutEffect(() => {
    const strip = rail.current!
    const frame = strip.parentElement!
    // Measure against the full frame. The arrows consume room only when
    // tabs already overflow, so resizing cannot make the controls oscillate.
    const measure = () => {
      setOverflow(strip.scrollWidth > frame.clientWidth + 1)
      selected.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [state.active, order, overflow])
  return (
    <div
      className="titlebar"
      onDoubleClick={(event) => {
        if (event.target === event.currentTarget) send({ type: 'maximize' })
      }}
    >
      <button
        className="emblem"
        title="Tab canvas (Ctrl + Space)"
        aria-label="Open tabs"
        onClick={() => panel(state.panel === 'tabs' ? null : 'tabs')}
      >
        <Mark />
      </button>
      <SpaceButton state={state} />
      <div className={'strip-frame' + (overflow ? ' overflow' : '')}>
        {overflow && arrow(-1)}
        <div
          ref={rail}
          className="tabstrip"
          onWheel={(event) => {
            event.currentTarget.scrollLeft += event.deltaY
          }}
        >
          {state.tabs.map((tab, i) => {
            const group = tab.group ? groups.get(tab.group) : undefined
            const show = !group?.collapsed || state.active === tab.id || visibleSplit.includes(tab.id)
            return (
              <Fragment key={tab.id}>
                {group && group.id !== state.tabs[i - 1]?.group && chip(group)}
                {show && (
                  <div
                    data-tab-color={group?.color}
                    className={[
                      'tab',
                      tab.id === state.active && 'selected',
                      tab.pinned && 'pinned',
                      state.split?.ids.includes(tab.id) && 'paired',
                      over === tab.id && 'drop',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    draggable
                    onDragStart={(event) => {
                      dragging.current = tab.id
                      event.dataTransfer.effectAllowed = 'move'
                      event.dataTransfer.setData('application/x-elysium-tab', String(tab.id))
                    }}
                    onDragOver={(event) => {
                      if (!dragging.current) return
                      event.preventDefault()
                      setGroupTarget(undefined)
                      setOver(tab.id)
                    }}
                    onDrop={(event) => {
                      event.preventDefault()
                      if (dragging.current) send({ type: 'reorder', from: dragging.current, to: tab.id })
                      clear()
                    }}
                    onDragEnd={clear}
                    onContextMenu={(event) => {
                      event.preventDefault()
                      send({ type: 'tabMenu', id: tab.id })
                    }}
                    ref={tab.id === state.active ? selected : undefined}
                    onAuxClick={(event) => {
                      if (event.button === 1) send({ type: 'close', id: tab.id })
                    }}
                  >
                    <button
                      title={tab.title}
                      className="tab-select"
                      onClick={() => send({ type: 'select', id: tab.id })}
                    >
                      {tab.parked ? (
                        <Moon className="muted" />
                      ) : tab.loading ? (
                        <LoaderCircle className="spin" />
                      ) : (
                        <SiteIcon url={tab.url} />
                      )}
                      {tab.pinned ? <Pin className="pin-glyph" /> : <span>{tab.title}</span>}
                    </button>
                    {(tab.audible || tab.muted) && (
                      <IconButton
                        title={tab.muted ? 'Unmute tab' : 'Mute tab'}
                        onClick={() => send({ type: 'mute', id: tab.id })}
                      >
                        {tab.muted ? <VolumeX /> : <Volume2 />}
                      </IconButton>
                    )}
                    {!tab.pinned && (
                      <IconButton title="Close tab" onClick={() => send({ type: 'close', id: tab.id })}>
                        <X />
                      </IconButton>
                    )}
                  </div>
                )}
              </Fragment>
            )
          })}
        </div>
        {overflow && arrow(1)}
      </div>
      <IconButton title="New tab (Ctrl + T)" onClick={() => send({ type: 'new' })}>
        <Plus />
      </IconButton>
      <div className="spacer drag" />
      <IconButton
        title="Tab groups (Ctrl + Shift + G)"
        className={'tg-tool' + (state.panel === 'groups' ? ' current' : '')}
        onClick={() => panel(state.panel === 'groups' ? null : 'groups')}
      >
        <Folders />
      </IconButton>
      <button
        className="command-key"
        title="Command palette (Ctrl + K)"
        onClick={() => panel(state.panel === 'commands' ? null : 'commands')}
      >
        <Search />
        <kbd>Ctrl K</kbd>
      </button>
      <IconButton className="win" title="Minimize" onClick={() => send({ type: 'minimize' })}>
        <Minus />
      </IconButton>
      <IconButton
        className="win"
        title={state.maximized ? 'Restore' : 'Maximize'}
        onClick={() => send({ type: 'maximize' })}
      >
        {state.maximized ? <Copy /> : <Square />}
      </IconButton>
      <IconButton className="win close" title="Close window" onClick={() => send({ type: 'quit' })}>
        <X />
      </IconButton>
    </div>
  )
}
