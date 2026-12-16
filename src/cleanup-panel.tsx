import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  BrushCleaning,
  Check,
  CircleCheck,
  Clock3,
  Copy,
  GalleryHorizontalEnd,
  Layers3,
  LockKeyhole,
  Minus,
  Moon,
  PanelsTopLeft,
  RotateCcw,
  Search,
  SearchX,
  ShieldCheck,
  VenetianMask,
  X,
} from 'lucide-react'
import { IconButton, SiteIcon, panel } from './common.tsx'
import {
  cleanupRows,
  maxCleanup,
  searchCleanup,
  type CleanupMode,
  type CleanupRequest,
  type CleanupRow,
  type CleanupStatus,
} from './cleanup-model.ts'
import { webURL, type State } from './shared.ts'

const filters = [
  ['duplicates', 'Duplicates', Copy],
  ['idle', 'Inactive', Clock3],
  ['others', 'Other tabs', Layers3],
  ['right', 'Tabs to right', GalleryHorizontalEnd],
  ['all', 'All tabs', PanelsTopLeft],
] as const
const labels: Record<CleanupStatus, string> = {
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
  anchor: 'Reference tab',
  keeper: 'Kept copy',
}
const tabCount = (n: number) => n + (n === 1 ? ' tab' : ' tabs')
const eligible = (row: CleanupRow) => row.selectable
const pick = (rows: CleanupRow[]) =>
  new Map(rows.slice(0, maxCleanup).map((row) => [row.tab.id, row.revision]))
function idleTime(minutes: number) {
  if (minutes < 1) return 'Just now'
  return (
    (minutes < 60
      ? minutes + 'm'
      : minutes < 1440
        ? Math.floor(minutes / 60) + 'h'
        : Math.floor(minutes / 1440) + 'd') + ' idle'
  )
}

function CheckBox({
  checked,
  disabled,
  partial = false,
  locked = false,
  label,
  toggle,
}: {
  checked: boolean
  disabled: boolean
  partial?: boolean
  locked?: boolean
  label: string
  toggle: (checked: boolean, shift: boolean) => void
}) {
  const box = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    box.current!.indeterminate = partial
  }, [partial, checked])
  return (
    <span className="cleanup-check" data-locked={locked}>
      <input
        type="checkbox"
        ref={box}
        aria-label={label}
        disabled={disabled}
        checked={checked}
        onChange={(event) => toggle(event.target.checked, (event.nativeEvent as MouseEvent).shiftKey)}
      />
      {locked ? <LockKeyhole /> : partial ? <Minus /> : checked ? <Check /> : null}
    </span>
  )
}

function Details({ row }: { row: CleanupRow }) {
  const { tab, groupName } = row
  return (
    <>
      <span className="cleanup-site">
        <SiteIcon tab={tab.id} url={webURL(tab.url) ? tab.url : ''} />
      </span>
      <span className="cleanup-details">
        <bdi>{tab.title || tab.url || 'New tab'}</bdi>
        <small>
          {groupName && <bdi>{groupName}</bdi>}
          <bdi dir="ltr">{tab.url || 'Elysium'}</bdi>
        </small>
      </span>
    </>
  )
}

type Review = { token: string; rows: CleanupRow[] }
function Confirm({
  review,
  busy,
  undo,
  cancel,
  submit,
}: {
  review: Review
  busy: boolean
  undo: number
  cancel: () => void
  submit: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const box = ref.current!
    box.showModal()
    cancelButton.current?.focus()
    return () => box.close()
  }, [])
  return (
    <dialog
      className="bm-dialog cleanup-confirm"
      ref={ref}
      aria-labelledby="cleanup-question"
      aria-describedby="cleanup-warning"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) cancel()
      }}
    >
      <h2 id="cleanup-question">Close {tabCount(review.rows.length)}?</h2>
      <div id="cleanup-warning">
        <strong>Unsaved changes and form entries may be lost.</strong>
        <p>
          You can restore these as sleeping tabs before you change the tab layout in this Space.
          {undo > 0 && ' You’ll lose the option to undo your previous cleanup.'}
        </p>
      </div>
      <ul tabIndex={0} aria-label="Tabs to close">
        {review.rows.map((row) => (
          <li key={row.tab.id} title={row.tab.url}>
            <Details row={row} />
          </li>
        ))}
      </ul>
      <div className="line">
        <div className="spacer" />
        <button className="secondary" ref={cancelButton} disabled={busy} onClick={cancel}>
          Cancel
        </button>
        <button className="danger" aria-label="Confirm close" disabled={busy} onClick={submit}>
          {busy ? 'Closing…' : 'Confirm close'}
        </button>
      </div>
    </dialog>
  )
}

export function CleanupPanel({ state }: { state: State }) {
  const session = state.cleanup!
  const { anchor, undo } = session
  const space = state.spaces.find((item) => item.id === state.space)
  const privateMode = state.space === 'private'
  const source = state.tabs.find((tab) => tab.id === anchor)
  const sourceName = source?.title || source?.url || 'New tab'
  const [mode, setMode] = useState<CleanupMode>(session.mode)
  const [minutes, setMinutes] = useState(30)
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState(false)
  const [review, setReview] = useState<Review>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const reviewButton = useRef<HTMLButtonElement>(null)
  const rangeStart = useRef<number>(undefined)
  const busy = pending || session.busy
  const groups = useMemo(
    () =>
      filters.map(([id, label, Icon]) => {
        const rows = cleanupRows(state, id, anchor, minutes)
        return { id, label, Icon, rows, count: rows.filter(eligible).length }
      }),
    [state, anchor, minutes],
  )
  const filter = groups.find((group) => group.id === mode)!
  const matches = searchCleanup(filter.rows, query)
  const available = matches.filter(eligible)
  const [checked, setChecked] = useState(() => pick(mode === 'duplicates' ? available : []))
  // A search, navigation or protection change must never leave invisible targets.
  const selected = available.filter((row) => checked.get(row.tab.id) === row.revision)
  const count = selected.length
  const full = count === maxCleanup
  const selectAll = count > 0 && (count === available.length || full)
  const open = state.tabs.length

  useLayoutEffect(() => {
    if (count !== checked.size) setChecked(pick(selected))
  }, [selected, count, checked])
  useLayoutEffect(() => {
    list.current?.scrollTo(0, 0)
    rangeStart.current = undefined
    setError('')
    setNotice('')
  }, [mode, query, minutes])

  function toggle(row: CleanupRow, value: boolean, shift: boolean) {
    const from = shift ? available.findIndex((item) => item.tab.id === rangeStart.current) : -1
    const to = available.indexOf(row)
    const range = from < 0 ? [row] : available.slice(Math.min(from, to), Math.max(from, to) + 1)
    const next = pick(selected)
    for (const { tab, revision } of range) {
      if (!value) next.delete(tab.id)
      else if (next.size < maxCleanup) next.set(tab.id, revision)
    }
    rangeStart.current = row.tab.id
    setNotice('')
    setError('')
    setChecked(next)
  }

  async function request(action: CleanupRequest) {
    if (busy) return
    setPending(true)
    setError('')
    setNotice('')
    try {
      const result = await window.elysium.cleanup(session.id, action)
      if (result.error) setError(result.error)
      else if (action.type === 'review') {
        if (result.token) setReview({ token: result.token, rows: selected })
        else setError('Review the selection again.')
      } else {
        setChecked(pick([]))
        rangeStart.current = undefined
        setNotice(
          result.message ||
            (action.type === 'undo' ? 'Restored ' : 'Closed ') + tabCount(result.count ?? 0) + '.',
        )
      }
    } catch {
      setError('Could not complete tab cleanup. Please try again.')
    } finally {
      if (action.type === 'close') setReview(undefined)
      setPending(false)
    }
  }

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (review || event.isComposing || busy) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (query) setQuery('')
        else panel(null)
      } else if (event.ctrlKey && !event.altKey && !event.shiftKey) {
        if (event.key.toLowerCase() === 'f') {
          event.preventDefault()
          field.current?.focus()
          field.current?.select()
        } else if (event.key.toLowerCase() === 'z' && undo) {
          const target = document.activeElement
          if (
            target instanceof HTMLElement &&
            (target.isContentEditable || target.matches('input:not([type="checkbox"]), textarea'))
          )
            return
          event.preventDefault()
          if (!event.repeat) void request({ type: 'undo' })
        }
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [review, busy, query, undo, session.id])

  return (
    <div
      className="shade"
      onMouseDown={(event) => {
        if (!review && !busy && event.target === event.currentTarget) panel(null)
      }}
    >
      <section className="dialog cleanup-panel" role="dialog" aria-label="Tab cleanup">
        <header>
          <div className="cleanup-mark">{privateMode ? <VenetianMask /> : <BrushCleaning />}</div>
          <div className="cleanup-title">
            <h2>Tab cleanup</h2>
            <small>
              <bdi>{privateMode ? 'Private' : space?.name || 'This Space'}</bdi> · {tabCount(open)} open
            </small>
          </div>
          <div className="cleanup-search line">
            <Search />
            <input
              ref={field}
              autoFocus
              spellCheck={false}
              autoComplete="off"
              maxLength={256}
              value={query}
              readOnly={busy}
              aria-label="Search cleanup"
              placeholder="Search tabs, sites or groups"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  list.current?.querySelector<HTMLInputElement>('input:enabled')?.focus()
                }
              }}
            />
            {query ? (
              <IconButton
                title="Clear search"
                disabled={busy}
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
          <IconButton title="Close tab cleanup" disabled={busy} onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>
        <div className="cleanup-body">
          <aside>
            <small>Available to close</small>
            <nav aria-label="Cleanup options">
              {groups.map(({ id, Icon, label, rows, count }) => (
                <button
                  key={id}
                  aria-label={label}
                  aria-description={tabCount(count) + ' available to close'}
                  aria-pressed={id === mode}
                  disabled={busy}
                  onClick={() => {
                    if (id === mode) return
                    setMode(id)
                    setChecked(pick(id === 'duplicates' ? searchCleanup(rows, query).filter(eligible) : []))
                  }}
                >
                  <Icon />
                  {label}
                  <span>{count}</span>
                </button>
              ))}
            </nav>
            <div className="cleanup-impact">
              <small>Open after cleanup</small>
              <div className="line">
                {open}
                <ArrowRight />
                <strong>{open - count}</strong>
              </div>
              <div className="cleanup-meter">
                <span style={{ width: ((open - count) * 100) / (open || 1) + '%' }} />
              </div>
            </div>
          </aside>
          <div className="cleanup-content">
            <div className="cleanup-options line">
              <div>
                <strong>{filter.label}</strong>
                {mode === 'idle' ? (
                  <select
                    aria-label="Inactive for"
                    disabled={busy}
                    value={minutes}
                    onChange={(event) => {
                      setMinutes(Number(event.target.value))
                      setChecked(pick([]))
                    }}
                  >
                    <option value="15">15 minutes</option>
                    <option value="30">30 minutes</option>
                    <option value="60">1 hour</option>
                    <option value="120">2 hours</option>
                  </select>
                ) : (
                  <small>
                    {mode === 'duplicates' ? (
                      'Keep at least one tab per exact address.'
                    ) : mode === 'all' ? (
                      'Locked tabs stay open.'
                    ) : (
                      <>
                        {mode === 'others' ? 'Keep ' : 'To the right of '}
                        <bdi title={sourceName}>{sourceName}</bdi>
                      </>
                    )}
                  </small>
                )}
              </div>
              <label className="cleanup-all">
                <CheckBox
                  label="Select all"
                  checked={selectAll}
                  partial={count > 0 && !selectAll}
                  disabled={busy || !available.length}
                  toggle={(value) => {
                    setNotice('')
                    setError('')
                    setChecked(pick(value ? available : []))
                    rangeStart.current = undefined
                  }}
                />
                Select {available.length > maxCleanup ? 'up to ' + maxCleanup : 'all'}
              </label>
            </div>
            <div className="cleanup-list" ref={list}>
              {matches.map((row, index) => {
                const { tab, status, selectable } = row
                const active = selectable && checked.get(tab.id) === row.revision
                const locked = !selectable
                const reason = locked
                  ? labels[status]
                  : status === 'sleeping'
                    ? 'Sleeping'
                    : idleTime(row.idleMinutes)
                return (
                  <label
                    key={tab.id}
                    className="cleanup-row"
                    data-id={tab.id}
                    data-status={status}
                    data-start={mode === 'duplicates' && matches[index - 1]?.tab.url !== tab.url}
                    data-end={mode === 'duplicates' && matches[index + 1]?.tab.url !== tab.url}
                    title={[tab.title, tab.url, row.groupName, reason].filter(Boolean).join('\n')}
                  >
                    <CheckBox
                      label={(tab.title || tab.url || 'New tab') + ', ' + reason}
                      checked={active}
                      disabled={busy || locked || (!active && full)}
                      locked={locked}
                      toggle={(value, shift) => toggle(row, value, shift)}
                    />
                    <Details row={row} />
                    <span className="cleanup-status" data-locked={locked}>
                      {locked ? <ShieldCheck /> : status === 'sleeping' ? <Moon /> : null}
                      {reason}
                    </span>
                  </label>
                )
              })}
              {!matches.length && (
                <div className="cleanup-empty">
                  {query ? <SearchX /> : <CircleCheck />}
                  <strong>
                    {query
                      ? 'No matching tabs'
                      : mode === 'duplicates'
                        ? 'No duplicate tabs'
                        : mode === 'idle'
                          ? 'No tabs inactive for that long'
                          : 'No tabs in this view'}
                  </strong>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => {
                      if (query) setQuery('')
                      else {
                        setMode('all')
                        setChecked(pick([]))
                      }
                      field.current?.focus()
                    }}
                  >
                    {query ? 'Clear search' : 'Show all tabs'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
        <footer className="line">
          <div className="cleanup-feedback" role="status">
            <strong>{error || notice || count + ' selected'}</strong>
            <small>
              {undo
                ? 'Undo in this Space before changing the tab layout.'
                : available.length > maxCleanup
                  ? 'Close up to ' + maxCleanup + ' tabs at a time.'
                  : !available.length && matches.length
                    ? 'These tabs are protected.'
                    : 'Shift-click to select a range.'}
            </small>
          </div>
          {undo > 0 && (
            <button
              className="secondary"
              aria-label="Undo cleanup"
              title={'Restore ' + tabCount(undo) + ' as sleeping tabs (Ctrl+Z)'}
              disabled={busy}
              onClick={() => void request({ type: 'undo' })}
            >
              <RotateCcw />
              Undo cleanup<kbd>Ctrl Z</kbd>
            </button>
          )}
          <button
            ref={reviewButton}
            className="primary"
            aria-label="Review tabs"
            aria-description={tabCount(count) + ' selected'}
            disabled={busy || !count}
            onClick={() =>
              void request({
                type: 'review',
                mode,
                minutes,
                targets: selected.map(({ tab, revision }) => ({ id: tab.id, revision })),
              })
            }
          >
            Review {count ? tabCount(count) : 'tabs'}
            <ArrowRight />
          </button>
        </footer>
        {review && (
          <Confirm
            review={review}
            busy={busy}
            undo={undo}
            cancel={() => {
              setReview(undefined)
              requestAnimationFrame(() => {
                if (reviewButton.current?.disabled) field.current?.focus()
                else reviewButton.current?.focus()
              })
            }}
            submit={() => void request({ type: 'close', token: review.token })}
          />
        )}
      </section>
    </div>
  )
}
