import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Coffee, MemoryStick, Moon, Search, SearchX, Sun, Timer, VenetianMask, X } from 'lucide-react'
import { IconButton, SiteIcon, panel, send } from './common.tsx'
import { webURL, type MemoryRequest, type MemoryStatus, type SleepMinutes, type State } from './shared.ts'

const filters = { all: 'All tabs', ready: 'Ready', protected: 'Protected', sleeping: 'Sleeping' }
type Filter = keyof typeof filters
const categories = ['ready', 'protected', 'sleeping'] as const
const labels: Record<MemoryStatus, string> = {
  ready: 'Ready',
  sleeping: 'Sleeping',
  current: 'Current tab',
  split: 'In split view',
  pinned: 'Pinned',
  site: 'Site rule',
  kept: 'Kept awake',
  playing: 'Playing media',
  download: 'Downloading',
  edited: 'Page edited',
  loading: 'Loading',
  new: 'New tab',
  unavailable: 'Unavailable',
  closing: 'Going to sleep',
}
const times: Record<SleepMinutes, string> = {
  0: 'Off',
  15: '15 minutes',
  30: '30 minutes',
  60: '1 hour',
  120: '2 hours',
}
const batch = 80
const tabCount = (n: number) => n + (n === 1 ? ' tab' : ' tabs')
function category(status: MemoryStatus) {
  return status === 'ready' || status === 'sleeping' ? status : 'protected'
}
function idleTime(minutes: number) {
  if (minutes < 1) return 'Just now'
  return (minutes < 60 ? minutes + 'm' : Math.floor(minutes / 60) + 'h') + ' idle'
}

function Summary({
  counts,
  filter,
  choose,
}: {
  counts: Record<Filter, number>
  filter: Filter
  choose: (value: Filter) => void
}) {
  let offset = 0
  return (
    <aside className="memory-summary">
      <div className="memory-chart" aria-hidden="true">
        <svg viewBox="0 0 120 120" fill="none" strokeWidth="9">
          {categories.map((key) => {
            const size = (counts[key] * 100) / (counts.all || 1)
            const start = offset
            offset += size
            return size ? (
              <circle
                key={key}
                data-kind={key}
                cx="60"
                cy="60"
                r="53"
                pathLength="100"
                transform="rotate(-90 60 60)"
                stroke="currentColor"
                strokeDasharray={size - (size === 100 ? 0 : Math.min(size / 4, 1)) + ' 100'}
                strokeDashoffset={-start}
              />
            ) : null
          })}
        </svg>
        <strong>{counts.all}</strong>
        <small>{counts.all === 1 ? 'Open tab' : 'Open tabs'}</small>
      </div>
      <nav aria-label="Filter by tab status">
        {(['all', ...categories] as const).map((key) => (
          <button
            key={key}
            aria-label={filters[key]}
            aria-description={tabCount(counts[key])}
            aria-pressed={filter === key}
            onClick={() => choose(key)}
          >
            <span className="memory-dot" data-kind={key} />
            {filters[key]}
            <span>{counts[key]}</span>
          </button>
        ))}
      </nav>
      <small className="memory-hint">
        <Coffee />
        Choose Keep awake to protect a tab for this session.
      </small>
    </aside>
  )
}

type Confirmation = Exclude<MemoryRequest, { type: 'keep' }>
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
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const box = ref.current!
    box.showModal()
    return () => box.close()
  }, [])
  const automatic = request.type === 'timer'
  const single =
    !automatic && request.targets.length === 1 && state.tabs.find((tab) => tab.id === request.targets[0].id)
  return (
    <dialog
      className="bm-dialog memory-confirm"
      ref={ref}
      aria-labelledby="memory-confirm-title"
      aria-describedby="memory-detail"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) cancel()
      }}
    >
      <h2 id="memory-confirm-title">
        {automatic ? 'Enable automatic sleep?' : 'Put ' + tabCount(request.targets.length) + ' to sleep?'}
      </h2>
      <div id="memory-detail">
        {single && <bdi>{single.title || single.url}</bdi>}
        {automatic && (
          <p>
            In this Space, ready tabs will sleep after {times[request.minutes]} in the background. Tabs
            already past that limit may sleep right away.
            {state.space === 'private' && ' This setting lasts only for this Private session.'}
          </p>
        )}
        <p>
          Sleeping tabs stay open but release memory. Waking a tab reloads the page from the site and may
          require an internet connection. Back and Forward history may be shortened.
        </p>
        <strong>Unsaved changes and page state may be lost.</strong>
      </div>
      <div className="line">
        <div className="spacer" />
        <button className="secondary" disabled={busy} onClick={cancel}>
          Cancel
        </button>
        <button className="primary" disabled={busy} onClick={submit}>
          {automatic ? 'Enable automatic sleep' : 'Confirm sleep'}
        </button>
      </div>
    </dialog>
  )
}

function MemoryUsage() {
  const [usage, setUsage] = useState<number | null>(null)
  useEffect(() => {
    let done = false
    let timer: number
    async function sample() {
      const value = await window.elysium.memoryUsage().catch(() => null)
      if (done) return
      setUsage(value)
      timer = window.setTimeout(sample, 3000)
    }
    void sample()
    return () => {
      done = true
      window.clearTimeout(timer)
    }
  }, [])
  if (usage === null) return null
  return (
    <span
      className="memory-usage"
      title="Estimated private memory for all Elysium processes, including other Spaces. Updates every 3 seconds."
    >
      {usage.toLocaleString()} MiB across Elysium
    </span>
  )
}

export function MemoryPanel({ state }: { state: State }) {
  const space = state.spaces.find((item) => item.id === state.space)
  const privateMode = state.space === 'private'
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(batch)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState<Confirmation | undefined>(() => {
    const id = state.memoryIntent
    const row = state.memory.find((row) => row.id === id && row.status === 'ready')
    if (row) return { type: 'sleep', targets: [{ id: row.id, revision: row.revision }] }
  })
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const counts = { all: state.memory.length, ready: 0, protected: 0, sleeping: 0 }
  const tabs = new Map(state.tabs.map((tab) => [tab.id, tab]))
  const groups = new Map(state.tabGroups.map((group) => [group.id, group.name]))
  const words = query.trim().toLowerCase().split(/\s+/)
  const matches = state.memory.flatMap((row) => {
    const kind = category(row.status)
    counts[kind]++
    const tab = tabs.get(row.id)
    if (!tab || (filter !== 'all' && filter !== kind)) return []
    const url = webURL(tab.url)
    const host = url?.host ?? 'Elysium'
    const title = tab.title || (tab.url ? host : 'New tab')
    const group = tab.group && groups.get(tab.group)
    if (query) {
      const text = [title, tab.url, group].join(' ').toLowerCase()
      if (!words.every((word) => text.includes(word))) return []
    }
    return [{ ...row, siteAwake: tab.siteAwake, kind, title, url: url ? tab.url : '', host, group }]
  })
  const ready = matches.filter((row) => row.status === 'ready').map(({ id, revision }) => ({ id, revision }))
  const open = (id: number) => send({ type: 'select', id })
  async function edit(request: MemoryRequest) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      const result = await window.elysium.memory(state.space, request)
      setNotice(result.error || result.message || '')
    } catch {
      setNotice('Could not update Memory saver.')
    } finally {
      setConfirm(undefined)
      setBusy(false)
    }
  }

  useLayoutEffect(() => {
    list.current?.scrollTo(0, 0)
    setLimit(batch)
    setNotice('')
  }, [query, filter])
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (confirm || event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (query) setQuery('')
        else if (filter !== 'all') setFilter('all')
        else panel(null)
      } else if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        field.current?.focus()
        field.current?.select()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [confirm, query, filter])

  return (
    <div
      className="shade"
      onMouseDown={(event) => {
        if (!confirm && event.target === event.currentTarget) panel(null)
      }}
    >
      <section role="dialog" aria-label="Memory saver" className="dialog memory-panel">
        <header>
          <div className="memory-mark">{privateMode ? <VenetianMask /> : <MemoryStick />}</div>
          <div className="memory-title">
            <h2>Memory saver</h2>
            <small>
              <bdi>{privateMode ? 'Private' : space?.name || 'This Space'}</bdi>
              <MemoryUsage />
            </small>
          </div>
          <div className="memory-search">
            <Search />
            <input
              ref={field}
              autoFocus
              spellCheck={false}
              autoComplete="off"
              maxLength={256}
              value={query}
              aria-label="Search tabs"
              placeholder="Search tabs, sites or groups"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (!matches.length || event.nativeEvent.isComposing) return
                if (event.key === 'Enter') open(matches[0].id)
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  list.current?.querySelector<HTMLButtonElement>('.memory-open')?.focus()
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
          <IconButton title="Close memory saver" onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>
        <div className="memory-body">
          <Summary counts={counts} filter={filter} choose={setFilter} />
          <div className="memory-content">
            <div className="memory-actions line">
              <strong>{query.trim() ? 'Search results' : filters[filter]}</strong>
              <small>{matches.length}</small>
              <div className="spacer" />
              <button
                className="primary"
                aria-label="Sleep ready tabs"
                title={
                  ready.length
                    ? 'Put ' + tabCount(ready.length) + ' in these results to sleep'
                    : 'No ready tabs in these results'
                }
                disabled={!ready.length || busy}
                onClick={() => setConfirm({ type: 'sleep', targets: ready })}
              >
                <Moon />
                Sleep ready tabs{ready.length > 0 && ' (' + ready.length + ')'}
              </button>
            </div>
            {notice && (
              <div className="line memory-notice" role="status">
                {notice}
                <IconButton title="Dismiss" onClick={() => setNotice('')}>
                  <X />
                </IconButton>
              </div>
            )}
            <div className="memory-list" ref={list}>
              {matches
                .slice(0, limit)
                .map(
                  ({
                    id,
                    revision,
                    status,
                    title,
                    url,
                    host,
                    group,
                    keepAwake,
                    siteAwake,
                    idleMinutes,
                    kind,
                  }) => (
                    <div key={id} className="memory-row" data-id={id} data-status={status}>
                      <button
                        className="memory-open"
                        aria-label={'Open ' + title}
                        title={title}
                        disabled={status === 'closing'}
                        onClick={() => open(id)}
                      >
                        <span className="memory-favicon">
                          <SiteIcon tab={id} url={url} />
                        </span>
                        <span>
                          <bdi>{title}</bdi>
                          <small>
                            <bdi>{host}</bdi>
                            {group && (
                              <>
                                {' '}
                                · <bdi>{group}</bdi>
                              </>
                            )}
                            {status === 'ready' && ' · ' + idleTime(idleMinutes)}
                          </small>
                        </span>
                      </button>
                      <span className="memory-status">
                        <span className="memory-dot" data-kind={kind} />
                        {labels[status]}
                      </span>
                      {status === 'ready' && (
                        <button
                          className="secondary"
                          aria-label={'Sleep ' + title}
                          disabled={busy}
                          onClick={() => setConfirm({ type: 'sleep', targets: [{ id, revision }] })}
                        >
                          <Moon />
                          Sleep
                        </button>
                      )}
                      {status === 'sleeping' && (
                        <button className="secondary" aria-label={'Wake ' + title} onClick={() => open(id)}>
                          <Sun />
                          Wake
                        </button>
                      )}
                      {url && !['sleeping', 'closing', 'unavailable'].includes(status) && (
                        <IconButton
                          title={
                            siteAwake
                              ? 'Kept awake by Site controls'
                              : keepAwake
                                ? 'Allow sleep again'
                                : 'Keep awake for this session'
                          }
                          aria-label={'Keep awake ' + title}
                          aria-pressed={siteAwake || keepAwake}
                          disabled={busy || siteAwake}
                          onClick={() => void edit({ type: 'keep', id, value: !keepAwake })}
                        >
                          <Coffee />
                        </IconButton>
                      )}
                    </div>
                  ),
                )}
              {matches.length > limit && (
                <button className="memory-more secondary" onClick={() => setLimit(limit + batch)}>
                  Show more tabs
                </button>
              )}
              {!matches.length && (
                <div className="memory-empty">
                  <SearchX />
                  <strong>{query ? 'No matching tabs' : 'No tabs in this view'}</strong>
                  <button
                    className="secondary"
                    onClick={() => {
                      setQuery('')
                      setFilter('all')
                      field.current?.focus()
                    }}
                  >
                    Show all tabs
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="memory-timer line">
          <Timer />
          <div className="spacer">
            <strong>Automatic sleep</strong>
            <small id="memory-help">
              Sleep ready tabs after the selected idle time.{' '}
              {privateMode ? 'Private settings stay in memory only.' : 'Applies to this Space.'}
            </small>
          </div>
          <select
            aria-label="Automatic sleep"
            aria-describedby="memory-help"
            disabled={busy}
            value={space?.sleepMinutes ?? 0}
            onChange={(event) => {
              const minutes = Number(event.target.value) as SleepMinutes
              if (minutes) setConfirm({ type: 'timer', minutes })
              else void edit({ type: 'timer', minutes })
            }}
          >
            {Object.entries(times).map(([time, label]) => (
              <option key={time} value={time}>
                {label}
              </option>
            ))}
          </select>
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
      </section>
    </div>
  )
}
