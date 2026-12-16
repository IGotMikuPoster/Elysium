import { useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import {
  BookmarkPlus,
  Check,
  ChevronRight,
  CircleDashed,
  Columns2,
  FolderPlus,
  Folders,
  GitFork,
  Layers,
  ListFilter,
  LoaderCircle,
  Moon,
  Network,
  Pencil,
  Pin,
  Plus,
  Search,
  Undo2,
  Ungroup,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { IconButton, SiteIcon, panel, send } from './common.tsx'
import {
  tabColors,
  type TabGroup,
  type TabColor,
  type State,
  type SiteGroup,
  type GroupChange,
  type Tab,
} from './shared.ts'
import { siteGroups } from './tab-groups.ts'

type Editor =
  | { type: 'create'; ids: number[] }
  | { type: 'edit'; group: TabGroup }
  | { type: 'sites'; sites: SiteGroup[] }

function GroupDialog({
  editor,
  groups,
  busy,
  error,
  cancel,
  submit,
}: {
  editor: Editor
  groups: TabGroup[]
  busy: boolean
  error?: string
  cancel: () => void
  submit: (request: GroupChange) => void
}) {
  const box = useRef<HTMLDialogElement>(null)
  const existing = editor.type === 'edit' ? editor.group : undefined
  const [color, setColor] = useState<TabColor>(existing?.color ?? tabColors[groups.length % tabColors.length])
  const [name, setName] = useState(existing?.name ?? '')
  const [sites, setSites] = useState(editor.type === 'sites' ? editor.sites : [])
  const label = editor.type === 'sites' ? 'Group by site' : existing ? 'Edit group' : 'New group'
  const action = editor.type === 'sites' ? 'Create groups' : existing ? 'Save changes' : 'Create group'
  useLayoutEffect(() => {
    const dialog = box.current!
    dialog.showModal()
    const field = dialog.querySelector<HTMLInputElement>('input[type=text]')
    field?.focus()
    field?.select()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={box}
      className="tg-dialog"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault()
        cancel()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (busy) return
          if (editor.type === 'sites') submit({ type: 'sites', sites })
          else if (editor.type === 'edit') submit({ type: 'edit', id: editor.group.id, color, name })
          else submit({ type: 'create', ids: editor.ids, color, name })
        }}
      >
        <div className="tg-bar">
          <h2>{label}</h2>
          <div className="spacer" />
          <IconButton title="Close dialog" onClick={cancel}>
            <X />
          </IconButton>
        </div>
        {editor.type === 'sites' ? (
          <>
            <p>Group unpinned tabs that share a hostname. Tabs already in groups stay where they are.</p>
            <div className="tg-sites">
              {editor.sites.map((site) => (
                <label className="tg-bar" key={site.host}>
                  <input
                    type="checkbox"
                    checked={sites.includes(site)}
                    onChange={(event) =>
                      setSites(
                        event.target.checked
                          ? editor.sites.filter((item) => item === site || sites.includes(item))
                          : sites.filter((item) => item !== site),
                      )
                    }
                  />
                  <i
                    className="tg-dot"
                    data-tab-color={tabColors[(groups.length + sites.indexOf(site)) % tabColors.length]}
                  />
                  <bdi>{site.host}</bdi>
                  <small>{site.ids.length} tabs</small>
                </label>
              ))}
              {!editor.sites.length && (
                <p>No matches yet. Open at least two ungrouped pages on one site to try this.</p>
              )}
            </div>
          </>
        ) : (
          <>
            <label>
              Group name
              <input
                type="text"
                aria-label="Group name"
                maxLength={36}
                placeholder="Research, weekend plans…"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </label>
            <div className="tg-colors tg-bar">
              {tabColors.map((item) => (
                <IconButton
                  key={item}
                  title={item}
                  aria-pressed={item === color}
                  data-tab-color={item}
                  onClick={() => setColor(item)}
                >
                  {item === color && <Check />}
                </IconButton>
              ))}
            </div>
            <div className="tg-preview tg-bar" data-tab-color={color}>
              <div className="tg-tag">
                <i className="tg-dot" />
                <bdi>{name.trim() || 'Group name'}</bdi>
              </div>
              {editor.type === 'create' && (
                <small>
                  {editor.ids.length} {editor.ids.length === 1 ? 'tab' : 'tabs'}
                </small>
              )}
            </div>
          </>
        )}
        {error && (
          <div role="alert" className="warning">
            {error}
          </div>
        )}
        <div className="tg-bar tg-end">
          <button className="secondary" type="button" onClick={cancel}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={busy || (editor.type === 'sites' ? !sites.length : !name.trim())}
          >
            {action}
          </button>
        </div>
      </form>
    </dialog>
  )
}

export function GroupPanel({ state }: { state: State }) {
  const { tabs, tabGroups, groupIntent } = state
  const groups = new Map(tabGroups.map((g) => [g.id, g]))
  const initial = groupIntent?.edit ? groups.get(groupIntent.edit) : undefined
  const [view, setView] = useState<string | undefined>(initial?.id)
  const [editor, setEditor] = useState<Editor | undefined>(() =>
    initial
      ? { type: 'edit', group: initial }
      : groupIntent?.tab
        ? { type: 'create', ids: [groupIntent.tab] }
        : undefined,
  )
  const [query, setQuery] = useState('')
  const [checked, setChecked] = useState(new Set<number>())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [drop, setDrop] = useState<string>()
  const drag = useRef<number[]>([])
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const current = view ? groups.get(view) : undefined
  const ungrouped = view === ''
  const title = current?.name ?? (ungrouped ? 'Ungrouped' : 'All tabs')
  const counts = new Map<string, number>()
  for (const tab of tabs) if (!tab.pinned) counts.set(tab.group ?? '', (counts.get(tab.group ?? '') ?? 0) + 1)
  const words = query.toLowerCase().trim().split(/\s+/).slice(0, 12)
  const hits = tabs.filter((tab) => {
    if (current && tab.group !== current.id) return false
    if (ungrouped && (tab.group || tab.pinned)) return false
    const text = [tab.title, tab.url, tab.group && groups.get(tab.group)?.name].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })
  const selectable = hits.filter((tab) => !tab.pinned).map((tab) => tab.id)
  const selected = selectable.filter((id) => checked.has(id))
  const active = hits.find((tab) => tab.id === state.active && !tab.pinned)
  const createIds = selected.length ? selected : active ? [active.id] : []
  const all = selectable.length > 0 && selected.length === selectable.length
  const clear = () => setChecked(new Set())
  function show(id?: string) {
    setView(id)
    setQuery('')
    clear()
    setError('')
    setNotice('')
  }
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [query, view])
  useEffect(() => {
    if (view && !current) show()
  }, [view, current])
  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(''), 3400)
    return () => clearTimeout(timeout)
  }, [notice])
  function edit(next?: Editor) {
    setError('')
    setNotice('')
    setEditor(next)
  }
  async function run(request: GroupChange) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await window.elysium.tabGroups(state.space, request)
      if (result.error) return setError(result.error)
      setEditor(undefined)
      if (request.type === 'toggle') return
      if (request.type === 'save') return setNotice(result.message ?? 'Saved to bookmarks.')
      clear()
      if (request.type === 'create' || request.type === 'edit') show(result.group)
      if (request.type === 'sites' || request.type === 'undo' || request.type === 'ungroup') show()
      if (request.type === 'move') show(result.group ?? '')
    } catch {
      setError('Could not update tab groups. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (editor || event.isComposing) return
      if (event.key === 'Escape') {
        if (selected.length) clear()
        else if (query) setQuery('')
        else panel(null)
      }
      if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        search.current?.focus()
        search.current?.select()
      }
      if (
        event.ctrlKey &&
        event.key.toLowerCase() === 'z' &&
        state.groupUndo &&
        (event.target !== search.current || !query)
      ) {
        event.preventDefault()
        void run({ type: 'undo' })
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function destination(id?: string) {
    const group = id ? groups.get(id) : undefined
    const name = group?.name ?? (id === '' ? 'Ungrouped' : 'All tabs')
    const count = id === undefined ? tabs.length : (counts.get(id) ?? 0)
    return (
      <div
        key={id === undefined ? 'all' : 'group-' + id}
        data-tab-color={group?.color}
        className={
          'tg-dest tg-bar' +
          (view === id ? ' chosen' : '') +
          (id !== undefined && drop === id ? ' tg-drop' : '')
        }
        onDragOver={(event) => {
          if (id === undefined || !drag.current.length) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          setDrop(id)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(undefined)
        }}
        onDrop={(event) => {
          event.preventDefault()
          if (id !== undefined && drag.current.length)
            void run({ type: 'move', ids: drag.current, group: id || undefined })
          setDrop(undefined)
          drag.current = []
        }}
      >
        <button aria-current={id === view} aria-label={name} title={name} onClick={() => show(id)}>
          {group ? <i className="tg-dot" /> : id === '' ? <CircleDashed /> : <Layers />}
          <bdi>{name}</bdi>
          <small>{count}</small>
        </button>
        {group && (
          <IconButton
            title={(group.collapsed ? 'Expand ' : 'Collapse ') + name + ' in tab strip'}
            aria-expanded={!group.collapsed}
            onClick={() => run({ type: 'toggle', id: group.id })}
          >
            <ChevronRight />
          </IconButton>
        )}
      </div>
    )
  }
  function begin(event: DragEvent, tab: Tab) {
    if (tab.pinned) return
    drag.current = checked.has(tab.id) ? selected : [tab.id]
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('application/x-elysium-tabs', 'move')
  }
  function row(tab: Tab) {
    const { id, url, pinned, title, muted } = tab
    const group = tab.group && groups.get(tab.group)
    const active = state.active === id
    const paired = state.split?.ids.includes(id)
    const select = () => send({ type: 'select', id })
    return (
      <div
        className={'tg-row tg-bar' + (checked.has(id) ? ' picked' : '')}
        key={id}
        draggable={!pinned}
        onDragStart={(event) => begin(event, tab)}
        onDragEnd={() => {
          drag.current = []
          setDrop(undefined)
        }}
      >
        <input
          type="checkbox"
          aria-label="Select tab"
          disabled={pinned}
          title={pinned ? 'Unpin this tab to group it' : 'Select tab'}
          checked={!pinned && checked.has(id)}
          onChange={(event) => {
            const next = new Set(checked)
            if (event.target.checked) next.add(id)
            else next.delete(id)
            setChecked(next)
          }}
        />
        <button className="tg-open" title={url || title} onClick={select}>
          <span className="tg-site">
            {tab.loading ? <LoaderCircle className="spin" /> : <SiteIcon tab={id} url={url} />}
          </span>
          <span className="tg-text">
            <strong>
              <bdi>{title}</bdi>
            </strong>
            <small>{url ? new URL(url).host : 'Elysium'}</small>
          </span>
        </button>
        {active && <small className="tg-active">Active</small>}
        {paired && <Columns2 className="muted" aria-label="Split view" />}
        {tab.parked && <Moon className="muted" aria-label="Sleeping" />}
        {pinned ? (
          <span className="tg-pin">
            <Pin />
            Pinned
          </span>
        ) : group && !current ? (
          <button
            className="tg-tag"
            data-tab-color={group.color}
            aria-label={'Show group ' + group.name}
            onClick={() => show(group.id)}
          >
            <i className="tg-dot" />
            <bdi>{group.name}</bdi>
          </button>
        ) : null}
        {(tab.audible || muted) && (
          <IconButton title={muted ? 'Unmute tab' : 'Mute tab'} onClick={() => send({ type: 'mute', id })}>
            {muted ? <VolumeX /> : <Volume2 />}
          </IconButton>
        )}
        <IconButton title={pinned ? 'Unpin tab' : 'Pin tab'} onClick={() => send({ type: 'pin', id })}>
          <Pin fill={pinned ? 'currentColor' : 'none'} />
        </IconButton>
        <IconButton title="New linked tab" onClick={() => send({ type: 'branch', id })}>
          <GitFork />
        </IconButton>
        <IconButton title="Close tab" onClick={() => send({ type: 'close', id })}>
          <X />
        </IconButton>
      </div>
    )
  }
  return (
    <section className="groups-panel" aria-label="Tab groups">
      <div className="tg-top tg-bar">
        <span className="tg-mark">
          <Folders />
        </span>
        <h2>Tab groups</h2>
        <div className="spacer" />
        <button className="secondary" onClick={() => edit({ type: 'sites', sites: siteGroups(tabs) })}>
          <ListFilter />
          Group by site
        </button>
        <button
          className="primary"
          disabled={!createIds.length}
          title={
            selected.length ? 'Group selected tabs' : active ? 'Group the active tab' : 'Select tabs to group'
          }
          onClick={() => edit({ type: 'create', ids: createIds })}
        >
          <FolderPlus />
          New group
        </button>
        <IconButton title="Close tab groups" onClick={() => panel(null)}>
          <X />
        </IconButton>
      </div>
      <div className="tg-layout">
        <aside className="tg-side">
          {destination()}
          {destination('')}
          <div className="tg-legend">Groups</div>
          <nav className="tg-scroll">
            {tabGroups.map((group) => destination(group.id))}
            {!tabGroups.length && (
              <p>
                Select tabs and choose <strong>New group</strong> to keep them together.
              </p>
            )}
          </nav>
          <button className="secondary" onClick={() => panel('tabs')}>
            <Network />
            Tab canvas
          </button>
        </aside>
        <div className="tg-main">
          <div className="tg-heading tg-bar" data-tab-color={current?.color}>
            {current && <i className="tg-dot" />}
            <h2 title={title}>
              <bdi>{title}</bdi>
            </h2>
            {current && (
              <>
                <IconButton title="Edit group" onClick={() => edit({ type: 'edit', group: current })}>
                  <Pencil />
                </IconButton>
                <IconButton title="New tab in group" onClick={() => run({ type: 'newTab', id: current.id })}>
                  <Plus />
                </IconButton>
                <IconButton
                  title="Save group to bookmarks"
                  onClick={() => run({ type: 'save', id: current.id })}
                >
                  <BookmarkPlus />
                </IconButton>
                <IconButton title="Ungroup" onClick={() => run({ type: 'ungroup', id: current.id })}>
                  <Ungroup />
                </IconButton>
              </>
            )}
            <div className="spacer" />
            <button
              className="tg-undo"
              disabled={!state.groupUndo || busy}
              title="Undo group change (Ctrl + Z)"
              onClick={() => run({ type: 'undo' })}
            >
              <Undo2 />
              Undo
            </button>
          </div>
          <div className="tg-bar tg-search">
            <Search />
            <input
              autoFocus
              aria-label="Search tab groups"
              ref={search}
              value={query}
              maxLength={256}
              placeholder="Search tabs, websites or groups"
              onChange={(event) => {
                setQuery(event.target.value)
                clear()
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && hits.length && !event.nativeEvent.isComposing)
                  send({ type: 'select', id: hits[0].id })
              }}
            />
            {query ? (
              <IconButton
                title="Clear search"
                onClick={() => {
                  setQuery('')
                  clear()
                  search.current?.focus()
                }}
              >
                <X />
              </IconButton>
            ) : (
              <kbd>Ctrl F</kbd>
            )}
          </div>
          <div className={'tg-tools tg-bar' + (selected.length ? ' picked' : '')}>
            <input
              type="checkbox"
              aria-label="Select all unpinned results"
              disabled={!selectable.length}
              checked={all}
              onChange={(event) => setChecked(new Set(event.target.checked ? selectable : []))}
            />
            {selected.length ? (
              <>
                <strong>{selected.length} selected</strong>
                <div className="spacer" />
                <select
                  aria-label="Move to group"
                  value=""
                  onChange={(event) => {
                    if (event.target.value)
                      void run({
                        type: 'move',
                        ids: selected,
                        group: event.target.value === '-' ? undefined : event.target.value.slice(1),
                      })
                  }}
                >
                  <option value="" disabled>
                    Move to…
                  </option>
                  <option value="-">Ungrouped</option>
                  {tabGroups.map((g) => (
                    <option key={g.id} value={'+' + g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <IconButton title="Clear selection" onClick={clear}>
                  <X />
                </IconButton>
              </>
            ) : (
              <>
                <span>
                  {hits.length} {hits.length === 1 ? 'tab' : 'tabs'}
                </span>
                <div className="spacer" />
                <span>{tabGroups.length ? 'Drag tabs to a group' : 'Pinned tabs stay separate'}</span>
              </>
            )}
          </div>
          <div className="tg-scroll tg-results" ref={list}>
            {hits.map(row)}
            {!hits.length && (
              <div className="tg-empty">
                <CircleDashed />
                <h2>{query ? 'No matches' : 'No ungrouped tabs'}</h2>
                <p>
                  {query
                    ? 'Try a different title, address or group.'
                    : 'Unpinned tabs outside a group appear here.'}
                </p>
              </div>
            )}
          </div>
          {!editor && (error || notice) && (
            <div className="tg-notice tg-bar" role={error ? 'alert' : 'status'}>
              {error || notice}
              <IconButton
                title="Dismiss message"
                onClick={() => {
                  setError('')
                  setNotice('')
                }}
              >
                <X />
              </IconButton>
            </div>
          )}
        </div>
      </div>
      {editor && (
        <GroupDialog
          editor={editor}
          groups={tabGroups}
          busy={busy}
          error={error}
          cancel={() => edit()}
          submit={run}
        />
      )}
    </section>
  )
}
