import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Clock3,
  Columns2,
  Globe2,
  History,
  ListFilter,
  LockKeyhole,
  Pin,
  VolumeX,
  RotateCcw,
  Search,
  SearchX,
  Trash2,
  Undo2,
  VenetianMask,
  X,
} from 'lucide-react'
import { IconButton, SiteIcon, panel, send } from './common.tsx'
import { historyDay, searchVisits, type HistoryRange } from './history-model.ts'
import type { HistoryDays, HistoryRequest, State, Visit } from './shared.ts'

const clock = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const calendar = new Intl.DateTimeFormat([], {
  weekday: 'long',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
const compactDate = new Intl.DateTimeFormat([], { month: 'short', day: 'numeric', year: 'numeric' })
const batch = 80

function overview(visits: Visit[]) {
  const sites = new Map<string, { url: string; host: string; count: number }>()
  const dates = new Map<string, string>()
  let total = 0
  for (const { url, count, time } of visits) {
    total += count
    const host = new URL(url).host
    const site = sites.get(host)
    if (site) site.count += count
    else sites.set(host, { url, host, count })
    const day = historyDay(time)
    if (!dates.has(day)) dates.set(day, compactDate.format(time))
  }
  return { total, dates, sites: Array.from(sites.values()).sort((a, b) => b.count - a.count) }
}

type Confirmation = Extract<HistoryRequest, { type: 'setDays' | 'remove' }> | { type: 'discard' | 'clear' }
function description(request: Confirmation, state: State) {
  const name = state.spaces.find((s) => s.id === state.space)?.name ?? 'this Space'
  if (request.type === 'setDays') {
    if (request.days === 0)
      return [
        'Switch to session only?',
        'This deletes saved history and clears the current list and recently closed tabs in ' +
          name +
          '. Future visits will stay in memory until you quit.',
        'Use session only',
      ]
    return [
      'Keep history for ' + request.days + ' days?',
      'Elysium will save existing and future visits in ' +
        name +
        ' for the selected period, including page titles, full addresses, times and counts. Older entries will be removed. Windows protects this data for your account. Other apps running as you may be able to read it.',
      'Save history',
    ]
  }
  if (request.type === 'discard')
    return [
      'Discard the unreadable file?',
      'This permanently deletes the saved copy for ' + name + '. Visits from this session stay in memory.',
      'Discard saved copy',
    ]
  if (request.type === 'remove')
    return [
      'Remove ' + request.ids.length + (request.ids.length === 1 ? ' entry?' : ' entries?'),
      'This removes the selected daily entries and repeat visits from ' +
        name +
        '. Recently closed tabs stay in their own list. Undo is available until the next visit, edit or panel close.',
      'Remove selected',
    ]
  return [
    'Clear history in ' + name + '?',
    'This clears every date and site in this Space, including recently closed tabs. Open tabs, their Back buttons and bookmarks stay as they are. ' +
      (state.historyPaused
        ? 'The unreadable copy stays on disk.'
        : state.historyDays
          ? 'History saving stays on.'
          : 'This cannot be undone.'),
    'Clear this Space',
  ]
}
function Confirm({
  state,
  request,
  busy,
  cancel,
  submit,
}: {
  state: State
  request: Confirmation
  busy: boolean
  cancel: () => void
  submit: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const box = dialog.current!
    box.showModal()
    return () => box.close()
  }, [])
  const [title, detail, label] = description(request, state)
  const saving = request.type === 'setDays' && request.days > 0
  return (
    <dialog
      ref={dialog}
      className="bm-dialog history-confirm"
      aria-label={title}
      aria-describedby="history-detail"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) cancel()
      }}
    >
      <h2>{title}</h2>
      <p id="history-detail">{detail}</p>
      <div className="line">
        <div className="spacer" />
        <button className="secondary" disabled={busy} onClick={cancel}>
          Cancel
        </button>
        <button className={saving ? 'primary' : 'danger'} disabled={busy} onClick={submit}>
          {label}
        </button>
      </div>
    </dialog>
  )
}

export function HistoryPanel({ state }: { state: State }) {
  const { historyDays, historyAvailable, historyUndo, historyProblem, historyPaused } = state
  const [closed, setClosed] = useState(false)
  const visits = closed ? state.recentlyClosed : state.history
  const privateMode = state.space === 'private'
  const [query, setQuery] = useState('')
  const [range, setRange] = useState('all')
  const [host, setHost] = useState('')
  const [limit, setLimit] = useState(batch)
  const [cursor, setCursor] = useState(-1)
  const [selection, setSelection] = useState<string[]>([])
  const [confirm, setConfirm] = useState<Confirmation>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const spaceName = state.spaces.find((space) => space.id === state.space)?.name ?? 'This Space'
  const summary = useMemo(() => overview(visits), [visits])
  const today = historyDay(Date.now())
  const results = useMemo(() => {
    const byDate = range.includes('-')
    const found = searchVisits(visits, query, byDate ? 'all' : (range as HistoryRange), host, Date.now())
    return byDate ? found.filter((item) => historyDay(item.time) === range) : found
  }, [visits, query, range, host, today])
  const selectedIds = new Set(selection)
  const ids = results.filter((item) => selectedIds.has(item.id)).map((item) => item.id)
  const filtered = !!query || !!host || range !== 'all'
  const current = Math.min(cursor, results.length - 1)
  const visibleSites = summary.sites.slice(0, 12)
  const focusedSite = summary.sites.find((s) => s.host === host)
  if (focusedSite && !visibleSites.includes(focusedSite)) visibleSites.unshift(focusedSite)
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  const prior = historyDay(yesterday.getTime())

  function open(item: Visit, target?: 'new' | 'split') {
    if (closed) return send({ type: 'closedTab', action: 'restore', id: item.id, space: state.space })
    send({ type: 'navigate', value: item.url, target })
  }
  function reset() {
    setRange('all')
    setHost('')
    setQuery('')
    field.current?.focus()
  }
  function viewClosed(value: boolean) {
    setClosed(value)
    setSelection([])
    setNotice('')
    reset()
  }
  async function edit(request: HistoryRequest) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      const result = await window.elysium.history(state.space, request)
      setNotice(result.error || result.message || '')
      if (!result.error) {
        setSelection([])
        if (request.type === 'clear' || request.type === 'setDays') reset()
      }
    } catch {
      setNotice('Could not update history.')
    } finally {
      setBusy(false)
      setConfirm(undefined)
    }
  }

  useLayoutEffect(() => {
    setLimit(batch)
    setCursor(-1)
    setSelection([])
    list.current?.scrollTo(0, 0)
  }, [query, range, host, closed])
  useLayoutEffect(() => {
    if (current >= 0) list.current?.querySelector('.hist-focus')?.scrollIntoView({ block: 'nearest' })
  }, [current, limit])
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (confirm || event.isComposing) return
      if (event.key === 'Escape') {
        if (ids.length) setSelection([])
        else if (query) setQuery('')
        else if (filtered) reset()
        else panel(null)
      }
      if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        field.current?.focus()
        field.current?.select()
      }
      if (
        !privateMode &&
        !closed &&
        historyUndo &&
        event.ctrlKey &&
        event.key.toLowerCase() === 'z' &&
        (event.target !== field.current || !query)
      ) {
        event.preventDefault()
        void edit({ type: 'undo' })
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <div
      className="shade"
      onMouseDown={(event) => {
        if (!confirm && event.target === event.currentTarget) panel(null)
      }}
    >
      <section
        className={'dialog history-panel' + (privateMode ? ' hist-private' : '')}
        role="dialog"
        aria-label="History"
      >
        <header>
          <div className="hist-mark">{privateMode ? <VenetianMask /> : <History />}</div>
          <div className="hist-title">
            <h2>History</h2>
            <small>{privateMode ? 'Private' : spaceName}</small>
          </div>
          {!privateMode && (
            <>
              <div className="hist-search">
                <Search />
                <input
                  ref={field}
                  autoFocus
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={256}
                  placeholder="Search titles and addresses"
                  aria-label="Search history"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing || !results.length) return
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      open(
                        results[Math.max(0, current)],
                        event.shiftKey ? 'split' : event.altKey || event.ctrlKey ? 'new' : undefined,
                      )
                    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                      event.preventDefault()
                      const next =
                        event.key === 'ArrowDown'
                          ? Math.min(current + 1, results.length - 1)
                          : Math.max(0, current - 1)
                      setLimit(Math.max(limit, next + 1))
                      setCursor(next)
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
              <select
                aria-label="Time range"
                value={range}
                onChange={(event) => setRange(event.target.value)}
              >
                <option value="all">All dates</option>
                <option value="today">Today</option>
                <option value="yesterday">Yesterday</option>
                <option value="week">Last 7 days</option>
                <option value="month">Last 30 days</option>
                {!!summary.dates.size && (
                  <optgroup label="Choose a day">
                    {Array.from(summary.dates, ([day, label]) => (
                      <option key={day} value={day}>
                        {label}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </>
          )}
          <IconButton title="Close history" onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>
        {privateMode ? (
          <div className="hist-empty">
            <VenetianMask />
            <strong>Private visits stay out of History</strong>
            <span>Switch to a regular Space to see its pages.</span>
          </div>
        ) : (
          <>
            {(historyProblem || notice) && (
              <div className="hist-notice" role="status">
                <span>{notice || historyProblem}</span>
                {historyPaused && (
                  <button onClick={() => setConfirm({ type: 'discard' })}>Discard saved copy</button>
                )}
                {!historyProblem && (
                  <IconButton title="Dismiss" onClick={() => setNotice('')}>
                    <X />
                  </IconButton>
                )}
              </div>
            )}
            <div className="hist-body">
              <aside aria-label="History views and sites">
                <nav>
                  <button title="Browsing history" aria-pressed={!closed} onClick={() => viewClosed(false)}>
                    <Clock3 />
                    <bdi>Browsing history</bdi>
                  </button>
                  <button title="Recently closed" aria-pressed={closed} onClick={() => viewClosed(true)}>
                    <RotateCcw />
                    <bdi>Recently closed</bdi>
                    {state.recentlyClosed.length > 0 && <span>{state.recentlyClosed.length}</span>}
                  </button>
                </nav>
                <h3>
                  Sites <span>{closed ? 'Tabs' : 'Visits'}</span>
                </h3>
                <button title="All sites" aria-pressed={!host} onClick={() => setHost('')}>
                  <Globe2 />
                  <bdi>All sites</bdi>
                  <span>{summary.total}</span>
                </button>
                {visibleSites.map((site) => (
                  <button
                    key={site.host}
                    title={site.host}
                    aria-pressed={host === site.host}
                    onClick={() => setHost(site.host === host ? '' : site.host)}
                  >
                    <SiteIcon url={site.url} />
                    <bdi>{site.host.replace(/^www\./, '')}</bdi>
                    <span>{site.count}</span>
                  </button>
                ))}
              </aside>
              <div className="hist-main">
                <div className="hist-actions">
                  {closed ? (
                    <>
                      <RotateCcw />
                      <strong>Reopen a tab</strong>
                      <small>Last 20 in this session</small>
                    </>
                  ) : (
                    <>
                      <input
                        type="checkbox"
                        aria-label="Select all matching entries"
                        checked={!!ids.length && ids.length === results.length}
                        disabled={!results.length}
                        ref={(el) => {
                          if (el) el.indeterminate = ids.length > 0 && ids.length < results.length
                        }}
                        onChange={(event) =>
                          setSelection(event.target.checked ? results.map((item) => item.id) : [])
                        }
                      />
                      <strong role="status">
                        {ids.length
                          ? ids.length + ' selected'
                          : results.length + (results.length === 1 ? ' entry' : ' entries')}
                      </strong>
                    </>
                  )}
                  {filtered && <button onClick={reset}>Reset filters</button>}
                  <div className="spacer" />
                  {!closed && historyUndo && (
                    <button disabled={busy} onClick={() => void edit({ type: 'undo' })}>
                      <Undo2 />
                      Undo
                    </button>
                  )}
                  {!!ids.length && (
                    <button disabled={busy} onClick={() => setConfirm({ type: 'remove', ids })}>
                      <Trash2 />
                      Remove selected
                    </button>
                  )}
                </div>
                <div className="hist-list" ref={list}>
                  {results.slice(0, limit).map((item, i) => {
                    const day = historyDay(item.time)
                    const selected = selectedIds.has(item.id)
                    const recent = closed ? state.recentlyClosed.find((row) => row.id === item.id) : undefined
                    return (
                      <Fragment key={item.id}>
                        {(!i || historyDay(results[i - 1].time) !== day) && (
                          <h3>
                            {day === today
                              ? 'Today'
                              : day === prior
                                ? 'Yesterday'
                                : calendar.format(item.time)}
                            {(day === today || day === prior) && <small>{calendar.format(item.time)}</small>}
                          </h3>
                        )}
                        <div
                          className={
                            (closed ? 'closed-row' : 'history-row') +
                            (selected ? ' hist-picked' : '') +
                            (current === i ? ' hist-focus' : '')
                          }
                        >
                          {!closed && (
                            <input
                              type="checkbox"
                              aria-label={'Select ' + item.title}
                              checked={selected}
                              onChange={(event) =>
                                setSelection(
                                  event.target.checked
                                    ? [...ids, item.id]
                                    : ids.filter((id) => id !== item.id),
                                )
                              }
                            />
                          )}
                          <time dateTime={new Date(item.time).toISOString()}>{clock.format(item.time)}</time>
                          <button
                            className="hist-link"
                            title={item.url}
                            onClick={(e) => open(item, e.shiftKey ? 'split' : e.ctrlKey ? 'new' : undefined)}
                            onAuxClick={(e) => {
                              if (e.button === 1) open(item, 'new')
                            }}
                          >
                            <SiteIcon url={item.url} />
                            <span>
                              <strong>
                                <bdi>{item.title}</bdi>
                              </strong>
                              <small dir="ltr">{item.url}</small>
                            </span>
                          </button>
                          {item.count > 1 && (
                            <span className="hist-repeat" title={item.count + ' visits'}>
                              {item.count} visits
                            </span>
                          )}
                          {recent ? (
                            <div className="hist-buttons">
                              {recent.groupName && (
                                <span className="hist-repeat" title={recent.groupName}>
                                  {recent.groupName}
                                </span>
                              )}
                              {recent.pinned && <Pin aria-label="Pinned" />}
                              {recent.muted && <VolumeX aria-label="Muted" />}
                              <IconButton title="Reopen tab" onClick={() => open(item)}>
                                <RotateCcw />
                              </IconButton>
                              <IconButton
                                title="Forget closed tab"
                                onClick={() =>
                                  send({
                                    type: 'closedTab',
                                    action: 'forget',
                                    space: state.space,
                                    id: recent.id,
                                  })
                                }
                              >
                                <X />
                              </IconButton>
                            </div>
                          ) : (
                            <div className="hist-buttons">
                              <IconButton title="Open in new tab" onClick={() => open(item, 'new')}>
                                <ArrowUpRight />
                              </IconButton>
                              <IconButton title="Open in split view" onClick={() => open(item, 'split')}>
                                <Columns2 />
                              </IconButton>
                              <IconButton
                                title="Filter by this site"
                                onClick={() => setHost(new URL(item.url).host)}
                              >
                                <ListFilter />
                              </IconButton>
                              <IconButton
                                title="Remove from history"
                                disabled={busy}
                                onClick={() => void edit({ type: 'remove', ids: [item.id] })}
                              >
                                <X />
                              </IconButton>
                            </div>
                          )}
                        </div>
                      </Fragment>
                    )
                  })}
                  {limit < results.length && (
                    <button className="secondary hist-more" onClick={() => setLimit(limit + batch)}>
                      Show more
                    </button>
                  )}
                  {!results.length && (
                    <div className="hist-empty">
                      {filtered ? <SearchX /> : <Clock3 />}
                      <strong>
                        {filtered
                          ? 'No matching pages'
                          : closed
                            ? 'No recently closed tabs'
                            : historyDays
                              ? 'No visits to show'
                              : 'No pages visited this session'}
                      </strong>
                      {filtered ? (
                        <button onClick={reset}>Show all pages</button>
                      ) : (
                        <span>
                          {closed
                            ? 'Tabs you close in this Space will appear here.'
                            : 'Pages you visit in this Space appear here.'}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="hist-footer">
              {closed ? (
                <>
                  <Clock3 />
                  <small>
                    Forget removes a closed tab from this list. Its visits stay in browsing history.
                  </small>
                </>
              ) : (
                <>
                  {historyDays ? <LockKeyhole /> : <Clock3 />}
                  <label htmlFor="keep-history">Keep history</label>
                  <select
                    aria-label="Keep history"
                    id="keep-history"
                    value={historyDays}
                    disabled={!historyAvailable || busy}
                    onChange={(e) =>
                      setConfirm({ type: 'setDays', days: Number(e.target.value) as HistoryDays })
                    }
                  >
                    <option value="0">Session only</option>
                    {[7, 30, 90].map((days) => (
                      <option key={days} value={days}>
                        {days} days
                      </option>
                    ))}
                  </select>
                  <small>
                    {!historyAvailable
                      ? 'Saving unavailable'
                      : historyDays
                        ? 'Protected by Windows'
                        : 'Clears when you quit'}
                  </small>
                </>
              )}
              <div className="spacer" />
              <button
                title="Clear this Space’s history and recently closed tabs"
                disabled={busy}
                onClick={() => setConfirm({ type: 'clear' })}
              >
                <Trash2 />
                {historyDays ? 'Clear history' : 'Clear session list'}
              </button>
            </div>
            {confirm && (
              <Confirm
                state={state}
                request={confirm}
                busy={busy}
                cancel={() => setConfirm(undefined)}
                submit={() => void edit(confirm)}
              />
            )}
          </>
        )}
      </section>
    </div>
  )
}
