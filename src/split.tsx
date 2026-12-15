import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  ArrowRight,
  Columns2,
  GripVertical,
  LockKeyhole,
  Maximize2,
  Plus,
  Search,
  TriangleAlert,
} from 'lucide-react'
import type { State, Tab, Split } from './shared.ts'
import { clampRatio, GUTTER, panes } from './workspace.ts'
import { Mark, IconButton, SiteIcon, send } from './common.tsx'

export function SplitPicker({ state }: { state: State }) {
  const [query, setQuery] = useState('')
  const others = state.tabs.filter((tab) => tab.id !== state.active)
  const hits = others.filter((tab) =>
    (tab.title + ' ' + tab.url).toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <div className="stack">
      <form
        className="split-search"
        onSubmit={(event) => {
          event.preventDefault()
          if (query.trim()) send({ type: 'split', value: query })
          else send({ type: 'split', id: hits[0]?.id })
        }}
      >
        <Search />
        <input
          autoFocus
          aria-label="Search or open alongside"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search or enter an address"
          spellCheck={false}
        />
        <button aria-label="Open alongside">
          <ArrowRight />
        </button>
      </form>
      <button className="secondary" onClick={() => send({ type: 'split' })}>
        <Plus />
        New tab alongside
      </button>
      {others.length > 0 && (
        <>
          <strong>Choose an open tab</strong>
          <div className="results">
            {hits.map((tab) => (
              <button className="list-link" key={tab.id} onClick={() => send({ type: 'split', id: tab.id })}>
                <SiteIcon url={tab.url} />
                <span className="grow">
                  <strong>{tab.title}</strong>
                  <small>{tab.url}</small>
                </span>
                <Columns2 />
              </button>
            ))}
            {!hits.length && (
              <p className="muted small">Press Enter to open your search in the other pane.</p>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function Pane({ tab, active, state }: { tab: Tab; active: boolean; state: State }) {
  const [value, setValue] = useState('')
  const activate = () => send({ type: 'pane', id: tab.id })
  const go = (value: string) => {
    if (value.trim()) send({ type: 'pane', id: tab.id, value })
  }
  const host = tab.url && new URL(tab.url).host
  return (
    <section className={'pane' + (active ? ' current' : '')} aria-label={host || 'New tab'}>
      <div className="pane-bar">
        <button
          className="pane-title"
          title={tab.url || 'New Tab'}
          aria-pressed={active}
          onClick={() => send({ type: 'select', id: tab.id })}
        >
          {!tab.url ? (
            <Mark />
          ) : tab.url.startsWith('https:') && !tab.error ? (
            <LockKeyhole />
          ) : (
            <TriangleAlert className="warning" />
          )}
          <bdi>{host || 'New Tab'}</bdi>
          {host && <span>{tab.title}</span>}
        </button>
        {tab.id === state.split!.ids[0] && (
          <IconButton title="Swap sides" onClick={() => send({ type: 'swap' })}>
            <ArrowLeftRight />
          </IconButton>
        )}
        <IconButton
          title="Expand this tab"
          onClick={() => {
            activate()
            send({ type: 'unsplit' })
          }}
        >
          <Maximize2 />
        </IconButton>
      </div>
      {!tab.url && (
        <div className="pane-home" onPointerDown={activate} onFocus={activate}>
          <Mark />
          <form
            className="split-search"
            onSubmit={(event) => {
              event.preventDefault()
              go(value)
            }}
          >
            <Search />
            <input
              placeholder="Search or enter an address"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              aria-label="Search in pane"
              spellCheck={false}
            />
            <button aria-label="Search">
              <ArrowRight />
            </button>
          </form>
          {state.prefs.links && (
            <div>
              {state.prefs.shortcuts.map((link, index) => (
                <IconButton key={index} title={link.title} onClick={() => go(link.url)}>
                  <SiteIcon url={link.url} />
                </IconButton>
              ))}
            </div>
          )}
        </div>
      )}
      {tab.error && (
        <div className="error">
          <TriangleAlert />
          <h2>Couldn’t load this page</h2>
          <p>{tab.error}</p>
          <button className="primary" onClick={() => go(tab.url)}>
            Try again
          </button>
        </div>
      )}
    </section>
  )
}

export function SplitView({ split, state }: { split: Split; state: State }) {
  const [width, setWidth] = useState(window.innerWidth)
  const drag = useRef<{ start: number; ratio: number } | undefined>(undefined)
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  const [left, right] = split.ids.map((id) => state.tabs.find((tab) => tab.id === id)!)
  const edge = panes(width, window.innerHeight, false, split)[0].width
  function move(value: number) {
    send({ type: 'ratio', value: clampRatio(value) })
  }
  return (
    <div className="split-view" style={{ gridTemplateColumns: edge + 'px ' + GUTTER + 'px minmax(0,1fr)' }}>
      <Pane key={left.id} tab={left} state={state} active={left.id === state.active} />
      <div
        className="splitter"
        role="separator"
        aria-label="Resize split view"
        tabIndex={0}
        aria-orientation="vertical"
        aria-valuemin={28}
        aria-valuemax={72}
        aria-valuenow={Math.round(split.ratio * 100)}
        title="Drag to resize · Double-click to center"
        onPointerDown={(event) => {
          if (event.button !== 0) return
          drag.current = { start: event.clientX, ratio: split.ratio }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (!drag.current) return
          move(drag.current.ratio + (event.clientX - drag.current.start) / (width - GUTTER))
        }}
        onLostPointerCapture={() => {
          drag.current = undefined
        }}
        onDoubleClick={() => move(0.5)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') move(split.ratio - 0.05)
          else if (event.key === 'ArrowRight') move(split.ratio + 0.05)
          else if (event.key === 'Home') move(0.5)
          else return
          event.preventDefault()
        }}
      >
        <GripVertical />
      </div>
      <Pane key={right.id} tab={right} state={state} active={right.id === state.active} />
    </div>
  )
}
