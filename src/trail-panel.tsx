import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Columns2,
  CornerDownLeft,
  GitFork,
  History,
  Layers,
  Route,
  Search,
  VenetianMask,
  X,
} from 'lucide-react'
import { IconButton, SiteIcon, panel } from './common.tsx'
import { toolTitle } from './toolbar-items.tsx'
import type { State } from './shared.ts'
import type { TrailRequest, TrailSnapshot } from './trail-model.ts'

type Visit = TrailSnapshot['entries'][number]
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function initialVisit({ entries, current, home, direction }: TrailSnapshot) {
  const here = entries.find((entry) => entry.index === current)
  const back = entries.findLast((entry) => entry.index < current)
  const forward = entries.find((entry) => entry.index > current)
  if (!home && direction === 'back' && back) return back
  if (!home && direction === 'forward' && forward) return forward
  return here ?? back ?? forward
}

function target(event: KeyboardEvent | MouseEvent): TrailRequest['target'] {
  if (event.ctrlKey || event.metaKey || ('button' in event && event.button === 1)) return 'background'
  if (event.shiftKey) return 'split'
  return event.altKey ? 'new' : 'current'
}

export function TrailPanel({ state }: { state: State }) {
  const trail = state.trail!
  const { entries, current, total, home } = trail
  const first = initialVisit(trail)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState<number | undefined>(first?.index)
  const [hover, setHover] = useState<number>()
  const [error, setError] = useState('')
  const busy = useRef(false)
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const words = fold(query).trim().split(/\s+/).filter(Boolean)
  const rows = words.length
    ? entries.filter((entry) => {
        const text = fold(entry.title + ' ' + entry.url)
        return words.every((word) => text.includes(word))
      })
    : entries
  const position = Math.max(
    0,
    rows.findIndex((entry) => entry.index === cursor),
  )
  const selected = rows[position]
  const hovered = hover === undefined ? undefined : rows[hover]

  function filter(text: string) {
    setQuery(text)
    setCursor(text.trim() ? undefined : first?.index)
    setHover(undefined)
    setError('')
    search.current?.focus()
  }

  useLayoutEffect(() => {
    const container = list.current!
    const reveal = () =>
      container.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(container)
    return () => observer.disconnect()
  }, [selected?.index, query])
  useEffect(() => {
    function key(event: globalThis.KeyboardEvent) {
      if (event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (query) filter('')
        else panel(null)
      } else if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        search.current?.focus()
        search.current?.select()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [query])

  async function open(entry: Visit | undefined, target: TrailRequest['target']) {
    if (!entry || busy.current) return
    busy.current = true
    setError('')
    try {
      const result = await window.elysium.trail(trail.id, { index: entry.index, target })
      if (result.error) setError(result.error)
    } catch {
      setError('Could not open this page. Reopen Tab history and try again.')
    } finally {
      busy.current = false
    }
  }

  function select(entry: Visit) {
    setCursor(entry.index)
    search.current?.focus()
  }
  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !selected) return
    const { key } = event
    if (key === 'Enter') {
      event.preventDefault()
      if (!event.repeat) void open(selected, target(event))
      return
    }
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
    let next = position
    if (key === 'ArrowUp') next--
    else if (key === 'ArrowDown') next++
    else if (key === 'Home' && !query) next = 0
    else if (key === 'End' && !query) next = rows.length - 1
    else return
    event.preventDefault()
    setHover(undefined)
    if (rows[next]) select(rows[next])
  }

  const privateMode = state.space === 'private'
  return (
    <div
      className="shade trail-shade"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) panel(null)
      }}
    >
      <section role="dialog" aria-label="Tab history" className="dialog trail-panel">
        <div className="line trail-head">
          <span className="trail-mark">
            <Route />
          </span>
          <div>
            <h2>Tab history</h2>
            {current >= 0 && (
              <small className="line">
                <ArrowLeft /> {current} back
                <i /> {total - current - 1} forward <ArrowRight />
              </small>
            )}
          </div>
          <span className="spacer" />
          {privateMode ? (
            <small className="line trail-private">
              <VenetianMask /> Private
            </small>
          ) : (
            <button
              className="trail-history"
              title={toolTitle(state.prefs.hotkeys, 'history', 'Open History')}
              aria-label="Open History"
              onClick={() => panel('history')}
            >
              <History /> History
            </button>
          )}
          <IconButton title="Close tab history" onClick={() => panel(null)}>
            <X />
          </IconButton>
        </div>
        <div className="line trail-search">
          <Search />
          <input
            ref={search}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder="Search by title or address"
            role="combobox"
            aria-label="Search tab history"
            aria-controls="trail-options"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-activedescendant={selected ? 'trail-option-' + selected.index : undefined}
            maxLength={256}
            value={query}
            onChange={(event) => filter(event.target.value)}
            onKeyDown={navigate}
          />
          {query ? (
            <>
              <small aria-live="polite">
                {rows.length} of {entries.length}
              </small>
              <IconButton title="Clear search" onClick={() => filter('')}>
                <X />
              </IconButton>
            </>
          ) : (
            <kbd>Ctrl F</kbd>
          )}
        </div>
        {error && (
          <small role="alert" className="warning">
            {error}
          </small>
        )}
        {entries.length > 0 && entries.length < total && (
          <small className="trail-limited">
            Showing {entries.length} of {total} pages in this tab
          </small>
        )}
        <div className="trail-scroll" ref={list} onPointerLeave={() => setHover(undefined)}>
          <div className="trail-list" id="trail-options" role="listbox" aria-label="Pages in this tab">
            {rows.map((entry, i) => {
              const { index, title, url } = entry
              const distance = index - current
              const label =
                distance === 0
                  ? home
                    ? 'Resume'
                    : 'Current'
                  : Math.abs(distance) + (distance < 0 ? ' back' : ' forward')
              const address = new URL(url)
              return (
                <button
                  key={index}
                  id={'trail-option-' + index}
                  role="option"
                  tabIndex={-1}
                  aria-label={title}
                  aria-description={label + ' · ' + url}
                  aria-current={distance === 0 && !home ? 'page' : undefined}
                  aria-selected={selected.index === index}
                  className="trail-row"
                  data-index={index}
                  data-current={distance === 0}
                  data-hover={hover === i}
                  title={title + '\n' + url + '\nRight-click to select'}
                  onPointerMove={(event) => {
                    if (event.pointerType === 'mouse') setHover(i)
                  }}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => void open(entry, target(event))}
                  onAuxClick={(event) => {
                    if (event.button === 1) void open(entry, 'background')
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    select(entry)
                  }}
                >
                  <span className="trail-track">
                    <i />
                  </span>
                  <span className="trail-site">
                    <SiteIcon url={url} />
                  </span>
                  <span className="trail-label">
                    <bdi>{title}</bdi>
                    <small dir="ltr">
                      {address.host}
                      {address.pathname === '/' ? '' : address.pathname}
                      {address.search}
                      {address.hash}
                    </small>
                  </span>
                  <small className="trail-position">{label}</small>
                </button>
              )
            })}
          </div>
          {hovered && (
            <div className="line trail-quick" style={{ top: 'calc(' + hover + ' * var(--visit-height))' }}>
              <IconButton
                tabIndex={-1}
                title={'Branch from ' + hovered.title}
                onClick={() => void open(hovered, 'new')}
              >
                <GitFork />
              </IconButton>
              <IconButton
                tabIndex={-1}
                title={'Split from ' + hovered.title}
                onClick={() => void open(hovered, 'split')}
              >
                <Columns2 />
              </IconButton>
            </div>
          )}
          {!rows.length && (
            <div className="trail-empty" role="status">
              {entries.length ? <Search /> : <Route />}
              <strong>{entries.length ? 'No matching pages' : 'No pages in this tab yet'}</strong>
              <small>
                {entries.length
                  ? 'Try another title or address.'
                  : 'Pages you visit in this tab will appear here.'}
              </small>
            </div>
          )}
        </div>
        {selected && (
          <div className="trail-foot">
            <div className="line">
              <button
                className="trail-branch"
                aria-label="Branch to new tab"
                aria-keyshortcuts="Alt+Enter"
                title="Branch to new tab (Alt + Enter)"
                onClick={() => void open(selected, 'new')}
              >
                <GitFork /> Branch to new tab
              </button>
              <button
                aria-label="Open in split view"
                aria-keyshortcuts="Shift+Enter"
                title="Open in split view (Shift + Enter)"
                onClick={() => void open(selected, 'split')}
              >
                <Columns2 /> Split view
              </button>
              <button
                aria-label="Open in background"
                aria-keyshortcuts="Control+Enter"
                title="Open in background (Ctrl + Enter)"
                onClick={() => void open(selected, 'background')}
              >
                <Layers /> Background
              </button>
            </div>
            <small className="line">
              <CornerDownLeft /> Open here <i /> Branch to keep earlier pages in a separate tab.
            </small>
          </div>
        )}
      </section>
    </div>
  )
}
