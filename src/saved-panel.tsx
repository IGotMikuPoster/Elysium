import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  ArrowUpRight,
  ChevronRight,
  Columns2,
  FolderPlus,
  Layers,
  ListPlus,
  LockKeyhole,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  Trash2,
  VolumeX,
  X,
} from 'lucide-react'
import { IconButton, panel, SiteIcon } from './common.tsx'
import {
  webURL,
  maxSavedTabs as maxTabs,
  maxSavedSessions as maxSessions,
  type SavedPage,
  type SavedRequest,
  type SavedResult,
  type SavedSession,
  type State,
} from './shared.ts'
import { isTheme } from './theme-model.ts'
import { themeProps } from './theme-style.tsx'
import { spaceIconMap } from './spaces.tsx'

const tabCount = (n: number) => n + (n === 1 ? ' tab' : ' tabs')
const normalize = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()
const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function suggestedName(base: string, names: Set<string>, length: number) {
  let name = base.slice(0, length).trim()
  for (let i = 2; names.has(normalize(name)); i++) {
    const suffix = ' ' + i
    name =
      base
        .slice(0, length - suffix.length)
        .trimEnd()
        .toWellFormed() + suffix
  }
  return name
}

type Source = Pick<SavedSession, 'active' | 'tabGroups' | 'split' | 'pages'>
function selectInitial(pages: SavedPage[]) {
  return new Set(pages.length <= maxTabs ? pages.map((t) => t.id) : [])
}

function TabPicker({
  source,
  selected,
  change,
  open,
  busy,
}: {
  source: Source
  selected: Set<number>
  change: (next: Set<number>) => void
  open?: (tab: number) => void
  busy: boolean
}) {
  const { pages, tabGroups, active, split } = source
  const tooMany = pages.length > maxTabs
  const all = selected.size === pages.length
  const groups = new Map(tabGroups.map((g) => [g.id, g]))
  function toggle(ids: number[], checked: boolean) {
    const next = new Set(selected)
    for (const id of ids) {
      if (checked) next.add(id)
      else next.delete(id)
    }
    if (next.size <= maxTabs) change(next)
  }
  return (
    <div className="saved-picker">
      <div className="saved-pick-bar">
        <label>
          {tooMany ? (
            <button type="button" disabled={busy || !selected.size} onClick={() => change(new Set())}>
              Deselect all
            </button>
          ) : (
            <>
              <input
                type="checkbox"
                aria-label="Select all tabs"
                checked={all}
                disabled={busy}
                ref={(node) => {
                  if (node) node.indeterminate = !!selected.size && !all
                }}
                onChange={(e) => change(e.target.checked ? selectInitial(pages) : new Set())}
              />
              Select all
            </>
          )}
        </label>
        <span aria-live="polite">
          {selected.size} of {tabCount(pages.length)} selected{tooMany && ' · Limit ' + maxTabs}
        </span>
      </div>
      <div className="saved-rows">
        {pages.map((page, i) => {
          const title = page.title || page.url
          const url = webURL(page.url)
          const group = page.group && groups.get(page.group)
          const heading = i === 0 || page.group !== pages[i - 1].group
          const members = heading && group ? pages.filter((t) => t.group === group.id).map((t) => t.id) : []
          const count = members.filter((id) => selected.has(id)).length
          const checked = selected.has(page.id)
          return (
            <Fragment key={page.id}>
              {heading && group && (
                <label className="saved-group" data-tab-color={group.color}>
                  <input
                    type="checkbox"
                    aria-label={'Select group ' + group.name}
                    checked={count === members.length}
                    ref={(node) => {
                      if (node) node.indeterminate = count > 0 && count < members.length
                    }}
                    disabled={
                      busy || (count !== members.length && selected.size + members.length - count > maxTabs)
                    }
                    onChange={(e) => toggle(members, e.target.checked)}
                  />
                  <span className="saved-truncate" title={group.name}>
                    <bdi>{group.name}</bdi>
                  </span>
                  <span>{members.length}</span>
                </label>
              )}
              <div className="saved-row" data-tab-color={group ? group.color : undefined}>
                <label title={title + '\n' + page.url}>
                  <input
                    type="checkbox"
                    aria-label={'Select ' + title}
                    checked={checked}
                    disabled={busy || (!checked && selected.size >= maxTabs)}
                    onChange={(e) => toggle([page.id], e.target.checked)}
                  />
                  <span className="saved-site">
                    <SiteIcon url={page.url} />
                  </span>
                  <span className="saved-copy">
                    <strong>
                      <bdi>{title}</bdi>
                    </strong>
                    <small dir="ltr">
                      {url ? url.host + (url.pathname === '/' ? '' : url.pathname) : page.url}
                    </small>
                  </span>
                  {page.id === active && <span className="saved-active">Active</span>}
                  {split?.ids.includes(page.id) && <Columns2 aria-label="Split view" />}
                  {page.pinned && <Pin aria-label="Pinned" />}
                  {page.muted && <VolumeX aria-label="Muted" />}
                </label>
                {open && (
                  <IconButton title={'Open ' + title} disabled={busy} onClick={() => open(page.id)}>
                    <ArrowUpRight />
                  </IconButton>
                )}
              </div>
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}

type Edit =
  | { type: 'save' | 'clear' }
  | { type: 'replace' | 'rename' | 'delete'; session: SavedSession }
  | { type: 'restore'; session: SavedSession; ids: number[] }

const actions = {
  save: ['Save session', 'Save session', Archive],
  rename: ['Rename session', 'Save changes', Pencil],
  replace: ['Replace session', 'Replace session', RefreshCw],
  delete: ['Delete session', 'Delete session', Trash2],
  clear: ['Clear all sessions', 'Clear all sessions', Trash2],
  restore: ['Restore in new Space', 'Restore session', FolderPlus],
} as const

function SavedDialog({
  edit,
  state,
  sessions,
  unreadable,
  busy,
  error,
  cancel,
  run,
}: {
  edit: Edit
  state: State
  sessions: SavedSession[]
  unreadable: number
  busy: boolean
  error: string
  cancel: () => void
  run: (request: SavedRequest) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [title, confirm, Icon] = actions[edit.type]
  const restore = edit.type === 'restore'
  const picking = edit.type === 'save' || edit.type === 'replace'
  const destructive = edit.type === 'delete' || edit.type === 'clear'
  const naming = restore || edit.type === 'save' || edit.type === 'rename'
  const limit = restore ? 32 : 60
  const space = state.spaces.find((s) => s.id === state.space)!
  const taken = new Set(
    restore
      ? ['private', ...state.spaces.map((s) => normalize(s.name))]
      : sessions
          .filter((s) => edit.type !== 'rename' || s.id !== edit.session.id)
          .map((s) => normalize(s.name)),
  )
  const [name, setName] = useState(() =>
    edit.type === 'rename'
      ? edit.session.name
      : suggestedName(restore ? edit.session.space.name : space.name, taken, limit),
  )
  const duplicate = naming && taken.has(normalize(name))
  const [source] = useState<Source>(() => ({
    pages: picking ? state.tabs.filter((t) => !t.error && webURL(t.url)) : [],
    active: state.active,
    tabGroups: state.tabGroups,
    split: state.split,
  }))
  const [selected, select] = useState(() => selectInitial(source.pages))
  const disabled = busy || (naming && (!name.trim() || duplicate)) || (picking && !selected.size)
  useLayoutEffect(() => {
    const box = dialog.current!
    box.showModal()
    box.querySelector<HTMLInputElement>('input[type=text]')?.select()
    return () => box.close()
  }, [])
  function submit() {
    if (disabled) return
    const text = name.trim().replace(/\s+/g, ' ')
    const ids = source.pages.filter((t) => selected.has(t.id)).map((t) => t.id)
    switch (edit.type) {
      case 'save':
        return run({ type: 'save', name: text, ids })
      case 'rename':
        return run({ type: 'rename', name: text, id: edit.session.id })
      case 'replace':
        return run({ type: 'replace', id: edit.session.id, ids })
      case 'restore':
        return run({ type: 'restore', id: edit.session.id, ids: edit.ids, spaceName: text })
      case 'delete':
        return run({ type: 'delete', id: edit.session.id })
      case 'clear':
        return run({ type: 'clear' })
    }
  }
  return (
    <dialog
      className="bm-dialog saved-dialog"
      aria-label={title}
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) cancel()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <div className="saved-heading">
          <Icon />
          <h2>{title}</h2>
        </div>
        {naming && (
          <label>
            {restore ? 'Space name' : 'Session name'}
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              aria-label={restore ? 'Space name' : 'Session name'}
              maxLength={limit}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        {duplicate && (
          <p className="warning" role="alert">
            Choose a different {restore ? 'Space' : 'session'} name.
          </p>
        )}
        {edit.type === 'save' && (
          <p>
            Save web tabs from <bdi>{space.name}</bdi>, including titles, full addresses and layout. Windows
            protects this copy on your device.
          </p>
        )}
        {edit.type === 'replace' && (
          <p>
            Replace{' '}
            <strong>
              <bdi>{edit.session.name}</bdi>
            </strong>{' '}
            with the selected tabs from <bdi>{space.name}</bdi>? This permanently overwrites the saved copy.
          </p>
        )}
        {picking && <TabPicker source={source} selected={selected} change={select} busy={busy} />}
        {edit.type === 'restore' && (
          <p>
            Restore {tabCount(edit.ids.length)} from{' '}
            <strong>
              <bdi>{edit.session.name}</bdi>
            </strong>{' '}
            in a new Space? Existing Spaces stay unchanged.{' '}
            {!isTheme(edit.session.space.theme, state.customThemes) &&
              'The saved theme is unavailable. This Space will use Amethyst. '}
            Elysium stores the new Space name in plain text in spaces.json.
          </p>
        )}
        {edit.type === 'delete' && (
          <p>
            Permanently delete{' '}
            <strong>
              <bdi>{edit.session.name}</bdi>
            </strong>{' '}
            and its {tabCount(edit.session.pages.length)} from Saved sessions? Open tabs stay unchanged.
          </p>
        )}
        {edit.type === 'clear' && (
          <p>
            Permanently delete every saved session
            {unreadable > 0
              ? ' including ' + unreadable + ' unreadable ' + (unreadable === 1 ? 'entry' : 'entries')
              : ''}
            ? You can’t undo this. Open tabs and startup restore stay unchanged.
          </p>
        )}
        {error && (
          <p role="alert" className="warning">
            {error}
          </p>
        )}
        <div className="saved-actions">
          <button type="button" className="secondary" disabled={busy} onClick={cancel}>
            Cancel
          </button>
          <button type="submit" className={destructive ? 'danger' : 'primary'} disabled={disabled}>
            {confirm}
          </button>
        </div>
      </form>
    </dialog>
  )
}

function SavedPreview({
  session,
  edit,
  run,
  busy,
  eligible,
}: {
  session: SavedSession
  edit: (action: Edit) => void
  run: (request: SavedRequest) => void
  busy: boolean
  eligible: number
}) {
  const [selected, select] = useState(() => selectInitial(session.pages))
  const ids = session.pages.filter((t) => selected.has(t.id)).map((t) => t.id)
  const id = session.id
  return (
    <div className="saved-preview">
      <div className="saved-heading">
        <div className="saved-copy">
          <h2 className="saved-title" title={session.name}>
            <bdi>{session.name}</bdi>
          </h2>
          <small title={session.space.name}>
            <bdi>{session.space.name}</bdi> · {timestamp.format(session.time)}
          </small>
        </div>
        <IconButton title="Rename session" disabled={busy} onClick={() => edit({ type: 'rename', session })}>
          <Pencil />
        </IconButton>
        <IconButton
          title="Replace session"
          disabled={busy || !eligible}
          onClick={() => edit({ type: 'replace', session })}
        >
          <RefreshCw />
        </IconButton>
        <IconButton title="Delete session" disabled={busy} onClick={() => edit({ type: 'delete', session })}>
          <Trash2 />
        </IconButton>
      </div>
      <TabPicker
        source={session}
        selected={selected}
        change={select}
        open={(tab) => run({ type: 'open', id, tab })}
        busy={busy}
      />
      <div className="saved-actions">
        <button
          className="secondary"
          disabled={busy || !ids.length}
          title="Add selected tabs in the background. Pins and groups are preserved. Your layout stays unchanged."
          onClick={() => run({ type: 'add', id, ids })}
        >
          <ListPlus />
          Add to this Space
        </button>
        <button
          className="primary"
          disabled={busy || !ids.length}
          onClick={() => edit({ type: 'restore', session, ids })}
        >
          <FolderPlus />
          Restore in new Space
        </button>
      </div>
    </div>
  )
}

export function SavedPanel({ state }: { state: State }) {
  const [library, setLibrary] = useState<SavedResult>()
  const [query, setQuery] = useState('')
  const [selected, select] = useState('')
  const [dialog, setDialog] = useState<Edit>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const activeItem = useRef<HTMLButtonElement>(null)
  const savedId = state.savedId
  const run = useCallback(
    async (request: SavedRequest) => {
      if (!savedId) return
      setBusy(true)
      setError('')
      setMessage('')
      try {
        const result = await window.elysium.saved(savedId, request)
        if (result.error) {
          setError(result.error)
          return
        }
        if (result.sessions) {
          setLibrary(result)
          if (result.id) {
            setQuery('')
            select(result.id)
          }
          setDialog(undefined)
        }
      } catch {
        setError('Couldn’t update saved sessions. Please try again.')
      } finally {
        setBusy(false)
      }
    },
    [savedId],
  )
  useEffect(() => {
    input.current?.focus()
    if (state.restoreAvailable) void run({ type: 'list' })
  }, [run, state.restoreAvailable])
  useEffect(() => {
    if (!library?.message) return
    setMessage(library.message)
    if (activeItem.current) activeItem.current.scrollIntoView({ block: 'nearest' })
    if (document.activeElement === document.body) (activeItem.current ?? input.current)?.focus()
    const timer = setTimeout(() => setMessage(''), 2500)
    return () => clearTimeout(timer)
  }, [library])
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        if (!dialog) {
          input.current?.focus()
          input.current?.select()
        }
      }
      if (event.key === 'Escape' && !dialog && !event.isComposing) {
        event.preventDefault()
        if (query) setQuery('')
        else panel(null)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [dialog, query])
  const index = useMemo(
    () =>
      library?.sessions?.map((session) => ({
        session,
        text: normalize(
          [
            session.name,
            session.space.name,
            ...session.tabGroups.map((g) => g.name),
            ...session.pages.flatMap((t) => [t.title, t.url]),
          ].join(' '),
        ),
      })) ?? [],
    [library],
  )
  const filter = normalize(query)
  const visible = index.filter((entry) => entry.text.includes(filter))
  const current = visible.find((entry) => entry.session.id === selected)?.session ?? visible[0]?.session
  const unreadable = library?.unreadable ?? 0
  const count = index.length + unreadable
  const eligible = state.tabs.filter((t) => !t.error && webURL(t.url)).length
  const full = count >= maxSessions
  const canSave = !!library && state.restoreAvailable && !full && eligible > 0
  const availability = full ? 'Library full' : eligible ? tabCount(eligible) + ' available' : 'No web tabs'
  function edit(action?: Edit) {
    setError('')
    setDialog(action)
  }
  return (
    <div
      className="shade"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) panel(null)
      }}
    >
      <section
        role="dialog"
        className="dialog saved-panel"
        aria-label="Saved sessions"
        onKeyDown={(event) => {
          if (dialog || event.key !== 'Tab') return
          const controls = event.currentTarget.querySelectorAll<HTMLElement>('button:enabled,input:enabled')
          const first = controls[0]
          const last = controls[controls.length - 1]
          if (event.target === (event.shiftKey ? first : last)) {
            event.preventDefault()
            ;(event.shiftKey ? last : first).focus()
          }
        }}
      >
        <div className="saved-top">
          <span className="saved-emblem">
            <Archive />
          </span>
          <div className="saved-copy">
            <h2>Saved sessions</h2>
            <small>
              <LockKeyhole />
              {state.restoreAvailable
                ? 'Protected by Windows on this device'
                : 'Windows protection unavailable'}
            </small>
          </div>
          {state.restoreAvailable && library && (
            <span className="saved-count" role="status">
              {message || availability}
            </span>
          )}
          <button
            className="primary"
            disabled={busy || !canSave}
            title={library ? availability : undefined}
            onClick={() => edit({ type: 'save' })}
          >
            <Plus />
            Save current Space
          </button>
          <IconButton title="Close saved sessions" onClick={() => panel(null)}>
            <X />
          </IconButton>
        </div>
        {error && !dialog && library && (
          <p role="alert" className="warning saved-notice">
            {error}
          </p>
        )}
        {!!unreadable && (
          <p role="status" className="warning saved-notice">
            {unreadable} saved {unreadable === 1 ? 'session is' : 'sessions are'} unreadable. The original
            data remains on disk.
          </p>
        )}
        <div className="saved-body">
          <div className="saved-sidebar">
            <div className="saved-search">
              <Search />
              <input
                ref={input}
                aria-label="Search saved sessions"
                placeholder="Search sessions"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown' && visible.length) {
                    event.preventDefault()
                    activeItem.current?.focus()
                  }
                }}
              />
              {query ? (
                <IconButton
                  title="Clear search"
                  onClick={() => {
                    setQuery('')
                    input.current?.focus()
                  }}
                >
                  <X />
                </IconButton>
              ) : (
                <kbd>Ctrl F</kbd>
              )}
            </div>
            <div className="saved-shelf-label">
              {filter ? 'Matches' : 'Library'}{' '}
              <span>{filter ? visible.length : count + ' / ' + maxSessions}</span>
            </div>
            <div
              className="saved-list"
              onKeyDown={(event) => {
                if (!(event.target instanceof HTMLButtonElement)) return
                const next =
                  event.key === 'ArrowDown'
                    ? event.target.nextElementSibling
                    : event.key === 'ArrowUp'
                      ? (event.target.previousElementSibling ?? input.current)
                      : null
                if (next instanceof HTMLElement) {
                  event.preventDefault()
                  next.focus()
                }
              }}
            >
              {visible.map(({ session }) => {
                const Icon = spaceIconMap[session.space.icon]
                return (
                  <button
                    key={session.id}
                    ref={session.id === current?.id ? activeItem : null}
                    className="saved-entry"
                    title={session.name + ' · ' + session.space.name}
                    aria-label={session.name}
                    aria-pressed={session.id === current?.id}
                    onClick={() => {
                      select(session.id)
                      setError('')
                    }}
                  >
                    <span className="saved-token" {...themeProps(session.space.theme, state.customThemes)}>
                      <Icon />
                    </span>
                    <span className="saved-copy">
                      <strong>
                        <bdi>{session.name}</bdi>
                      </strong>
                      <small>
                        {tabCount(session.pages.length)} · {date.format(session.time)}
                      </small>
                    </span>
                    {current?.id === session.id && <ChevronRight />}
                  </button>
                )
              })}
            </div>
            {count > 0 && (
              <button className="saved-clear" disabled={busy} onClick={() => edit({ type: 'clear' })}>
                <Trash2 />
                Clear all sessions
              </button>
            )}
          </div>
          {current ? (
            <SavedPreview
              key={current.id + ':' + current.time}
              session={current}
              edit={edit}
              run={run}
              busy={busy}
              eligible={eligible}
            />
          ) : (
            <div className="saved-empty">
              {filter ? <SearchX /> : <Layers />}
              {!state.restoreAvailable ? (
                <>
                  <h2>Sessions unavailable</h2>
                  <p>Elysium needs Windows protection to open and save sessions.</p>
                </>
              ) : !library ? (
                error ? (
                  <>
                    <p role="alert" className="warning">
                      {error}
                    </p>
                    <button className="secondary" disabled={busy} onClick={() => run({ type: 'list' })}>
                      Try again
                    </button>
                  </>
                ) : (
                  <h2>Loading sessions…</h2>
                )
              ) : filter ? (
                <>
                  <h2>No matching sessions</h2>
                  <p>Search by name, Space, tab group, title or address.</p>
                  <button
                    className="secondary"
                    onClick={() => {
                      setQuery('')
                      input.current?.focus()
                    }}
                  >
                    Show all sessions
                  </button>
                </>
              ) : (
                <>
                  <h2>{unreadable ? 'No readable sessions' : 'Pick up where you left off'}</h2>
                  <p>
                    {!eligible && 'Open a web page to get started. '}Save a copy of your Space, then restore
                    all or just a few tabs whenever you like.
                  </p>
                  <small>Saved sessions are separate from startup restore.</small>
                </>
              )}
            </div>
          )}
        </div>
        {dialog && (
          <SavedDialog
            edit={dialog}
            state={state}
            sessions={library?.sessions ?? []}
            unreadable={unreadable}
            busy={busy}
            error={error}
            cancel={() => edit()}
            run={run}
          />
        )}
      </section>
    </div>
  )
}
