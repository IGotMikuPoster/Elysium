import { useLayoutEffect, useRef, useState, type ReactNode, type PointerEvent } from 'react'
import {
  Check,
  Columns2,
  GitFork,
  Folders,
  LayoutGrid,
  List,
  Minus,
  Network,
  Pin,
  PinOff,
  Plus,
  Scan,
  Search,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { IconButton, SiteIcon, panel, send } from './common.tsx'
import type { State, Tab } from './shared.ts'
import { arrange, CARD, fitCanvas, zoomAround, type Camera, type Point } from './workspace.ts'

// Only geometry. No page captures, persisted URLs or page content.

type Drag = { start: Point; camera: Camera; node?: { id: number; point: Point } }

function NodeCard({
  tab,
  state,
  point,
  dim,
  onDrag,
  ignoreClick,
}: {
  tab: Tab
  state: State
  point: Point
  dim: boolean
  onDrag: (event: PointerEvent) => void
  ignoreClick: () => boolean
}) {
  const active = tab.id === state.active
  const side = state.split?.ids.indexOf(tab.id) ?? -1
  const group = state.tabGroups.find((g) => g.id === tab.group)
  const site = tab.url ? new URL(tab.url).hostname.replace(/^www\./, '') : 'Elysium'
  const color = [...site].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 6
  return (
    <article
      data-tab-color={group?.color}
      className={'node' + (active ? ' current' : '') + (dim ? ' dimmed' : '')}
      style={{ left: point.x, top: point.y, width: CARD.width, height: CARD.height }}
    >
      <div className="node-top">
        <button
          className="node-link"
          title={tab.url || 'New Tab'}
          onPointerDown={onDrag}
          onClick={(event) => {
            if (event.detail === 0 || !ignoreClick()) send({ type: 'select', id: tab.id })
          }}
        >
          <span className={'node-icon hue' + color}>
            <SiteIcon tab={tab.id} url={tab.url} />
          </span>
          <span>
            <strong>{tab.title}</strong>
            <small>
              {group && <bdi className="tg-canvas-label">{group.name} · </bdi>}
              {site}
            </small>
          </span>
        </button>
        <IconButton title="Close tab" onClick={() => send({ type: 'close', id: tab.id })}>
          <X />
        </IconButton>
      </div>
      <div className="node-bottom">
        <span className={active ? 'viewing' : ''}>
          {active ? (
            <>
              <Check />
              Active
            </>
          ) : side >= 0 ? (
            side === 0 ? (
              'Left pane'
            ) : (
              'Right pane'
            )
          ) : tab.loading ? (
            'Loading…'
          ) : (
            'Tab ' + (state.tabs.indexOf(tab) + 1)
          )}
        </span>
        <IconButton
          title={tab.pinned ? 'Unpin tab' : 'Pin tab'}
          onClick={() => send({ type: 'pin', id: tab.id })}
        >
          {tab.pinned ? <PinOff /> : <Pin />}
        </IconButton>
        <IconButton
          title={tab.muted ? 'Unmute tab' : 'Mute tab'}
          onClick={() => send({ type: 'mute', id: tab.id })}
        >
          {tab.muted ? <VolumeX /> : <Volume2 />}
        </IconButton>
        <IconButton
          title={active ? 'Split with a new tab' : 'Split with active tab'}
          onClick={() => send({ type: 'split', id: active ? undefined : tab.id })}
        >
          <Columns2 />
        </IconButton>
        <IconButton title="New linked tab" onClick={() => send({ type: 'branch', id: tab.id })}>
          <GitFork />
        </IconButton>
      </div>
    </article>
  )
}

export function TabCanvas({ state, list }: { state: State; list: ReactNode }) {
  const [asList, setList] = useState(false)
  const [query, setQuery] = useState('')
  const board = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight - 225 })
  const [camera, setCamera] = useState<Camera>()
  const manual = useRef(
    new Map<number, Point>(
      state.tabs.flatMap((tab) => (tab.position ? [[tab.id, tab.position] as const] : [])),
    ),
  ).current
  const [custom, setCustom] = useState(() => new Map(manual))
  const drag = useRef<Drag | null>(null)
  const moved = useRef(false)
  const bounds = arrange(state.tabs, size.width / Math.max(1, size.height))
  for (const [id, point] of custom) if (bounds.has(id)) bounds.set(id, point)
  const groups = new Map(state.tabGroups.map((g) => [g.id, g.name]))
  const hits = state.tabs.filter((tab) =>
    [tab.title, tab.url, tab.group && groups.get(tab.group)]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  const matching = new Set(hits.map((item) => item.id))
  const fit = fitCanvas(
    [...(hits.length ? hits : state.tabs)].map((tab) => bounds.get(tab.id)!),
    size.width,
    size.height,
  )
  const view = camera ?? fit
  const center = { x: size.width / 2, y: size.height / 2 }

  useLayoutEffect(() => {
    const target = board.current
    if (!target) return
    const resize = () => {
      setSize({ width: target.clientWidth, height: target.clientHeight })
      setCamera(undefined)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(target)
    resize()
    return () => observer.disconnect()
  }, [asList])
  useLayoutEffect(() => {
    const ids = new Set(state.tabs.map((tab) => tab.id))
    for (const id of manual.keys()) if (!ids.has(id)) manual.delete(id)
  }, [state.tabs])

  function begin(event: PointerEvent, id?: number) {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    moved.current = false
    drag.current = {
      start: { x: event.clientX, y: event.clientY },
      camera: view,
      node: id ? { id, point: bounds.get(id)! } : undefined,
    }
  }
  function move(event: PointerEvent) {
    if (!drag.current) return
    const { start, camera, node } = drag.current
    const dx = event.clientX - start.x,
      dy = event.clientY - start.y
    if (!moved.current && Math.hypot(dx, dy) < 4) return
    moved.current = true
    if (node) {
      setCamera(camera)
      manual.set(node.id, { x: node.point.x + dx / camera.scale, y: node.point.y + dy / camera.scale })
      setCustom(new Map(manual))
    } else setCamera({ ...camera, x: camera.x + dx, y: camera.y + dy })
  }
  function reset() {
    manual.clear()
    send({ type: 'resetPositions' })
    setCustom(new Map())
    setCamera(undefined)
  }
  const bringIntoView = (tab: Tab) => {
    const point = bounds.get(tab.id)!
    const x = view.x + point.x * view.scale,
      y = view.y + point.y * view.scale
    if (
      x < 0 ||
      y < 0 ||
      x + CARD.width * view.scale > size.width ||
      y + CARD.height * view.scale > size.height
    )
      setCamera(fitCanvas([point], size.width, size.height))
  }
  return (
    <section className="canvas" aria-label="Tab canvas">
      <div className="canvas-heading">
        <Network />
        <h2>Tab canvas</h2>
        <span className="count">{state.tabs.length}</span>
        {!asList && (
          <div className="canvas-search">
            <Search />
            <input
              autoFocus
              value={query}
              aria-label="Search tabs"
              placeholder="Search tabs"
              onChange={(event) => {
                setQuery(event.target.value)
                setCamera(undefined)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && hits.length) send({ type: 'select', id: hits[0].id })
              }}
            />
            {query && (
              <IconButton
                title="Clear search"
                onClick={() => {
                  setQuery('')
                  setCamera(undefined)
                }}
              >
                <X />
              </IconButton>
            )}
          </div>
        )}
        <div className="spacer" />
        <IconButton title="Tab groups" onClick={() => panel('groups')}>
          <Folders />
        </IconButton>
        <div className="view-switch">
          <IconButton title="Map view" aria-pressed={!asList} onClick={() => setList(false)}>
            <Network />
          </IconButton>
          <IconButton title="List view" aria-pressed={asList} onClick={() => setList(true)}>
            <List />
          </IconButton>
        </div>
        <button className="primary" onClick={() => send({ type: 'new' })}>
          <Plus />
          New tab
        </button>
        <IconButton title="Close canvas" onClick={() => panel(null)}>
          <X />
        </IconButton>
      </div>
      {asList ? (
        <div className="canvas-list">{list}</div>
      ) : (
        <>
          <div
            ref={board}
            className="board"
            onPointerDown={(event) => {
              if (event.currentTarget === event.target) begin(event)
            }}
            onPointerMove={move}
            onLostPointerCapture={() => {
              const id = drag.current?.node?.id
              const point = id ? manual.get(id) : undefined
              if (id && point && moved.current) send({ type: 'position', id, ...point })
              drag.current = null
            }}
            onWheel={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              const amount = Math.exp(-Math.max(-200, Math.min(200, event.deltaY)) * 0.0018)
              setCamera(
                zoomAround(view, { x: event.clientX - rect.left, y: event.clientY - rect.top }, amount),
              )
            }}
            style={{
              backgroundPosition: view.x + 'px ' + view.y + 'px',
              backgroundSize: Math.max(12, 28 * view.scale) + 'px ' + Math.max(12, 28 * view.scale) + 'px',
            }}
          >
            <div
              className="plane"
              style={{ transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')' }}
            >
              <svg className="edges" aria-hidden="true">
                {state.tabs.map((tab) => {
                  const parent = tab.parent && bounds.get(tab.parent)
                  if (!parent) return null
                  const child = bounds.get(tab.id)!
                  const fromLeft = parent.x > child.x
                  const x1 = parent.x + (fromLeft ? 0 : CARD.width),
                    y1 = parent.y + CARD.height / 2
                  const x2 = child.x + (fromLeft ? CARD.width : 0),
                    y2 = child.y + CARD.height / 2
                  const bend = Math.max(32, Math.abs(x2 - x1) * 0.52) * (fromLeft ? -1 : 1)
                  const highlight = [tab.id, tab.parent].includes(state.active)
                  return (
                    <g key={tab.id} className={highlight ? 'highlight' : ''}>
                      <path d={['M', x1, y1, 'C', x1 + bend, y1, x2 - bend, y2, x2, y2].join(' ')} />
                      <circle cx={x1} cy={y1} r="4" />
                      <circle cx={x2} cy={y2} r="4" />
                    </g>
                  )
                })}
              </svg>
              {state.tabs.map((tab) => (
                <div
                  key={tab.id}
                  onFocus={(event) => {
                    if (event.target.matches(':focus-visible')) bringIntoView(tab)
                  }}
                >
                  <NodeCard
                    tab={tab}
                    state={state}
                    point={bounds.get(tab.id)!}
                    dim={!matching.has(tab.id)}
                    onDrag={(event) => begin(event, tab.id)}
                    ignoreClick={() => moved.current}
                  />
                </div>
              ))}
            </div>
            {!hits.length && <div className="no-hits">No matching tabs</div>}
          </div>
          <div className="canvas-footer">
            <button className="secondary" onClick={reset}>
              <LayoutGrid />
              Arrange
            </button>
            <span>
              {query
                ? hits.length + ' matching'
                : 'Drag tabs to organize · Drag the canvas to pan · Scroll to zoom'}
            </span>
            <div className="spacer" />
            <IconButton title="Zoom out" onClick={() => setCamera(zoomAround(view, center, 1 / 1.2))}>
              <Minus />
            </IconButton>
            <button
              title="Actual size"
              className="scale"
              onClick={() => setCamera(zoomAround(view, center, 1 / view.scale))}
            >
              {Math.round(view.scale * 100)}%
            </button>
            <IconButton title="Zoom in" onClick={() => setCamera(zoomAround(view, center, 1.2))}>
              <Plus />
            </IconButton>
            <i className="divider" />
            <IconButton title="Fit tabs" onClick={() => setCamera(undefined)}>
              <Scan />
            </IconButton>
          </div>
        </>
      )}
    </section>
  )
}
