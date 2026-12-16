import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Bookmark,
  BookmarkPlus,
  PanelTop,
  ChevronRight,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Heart,
  Inbox,
  Layers,
  ListFilter,
  Pencil,
  Search,
  Trash2,
  Undo2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { IconButton, SiteIcon, panel, send } from './common.tsx'
import { BookmarkDialog, type Editor } from './bookmark-dialog.tsx'
import { folderKey } from './bookmark-model.ts'
import type { State, BookmarkRequest, BookmarkResult, Bookmark as Item } from './shared.ts'

const filters = ['All bookmarks', 'Favorites', 'Unfiled'] as const
const icons = [Bookmark, Heart, Inbox]
type View = (typeof filters)[number] | string[]
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const viewKey = (view: View) => (typeof view === 'string' ? view : folderKey(view))
const nameOf = (view: View) => (typeof view === 'string' ? view : view.at(-1)!)
function toggle<T>(set: Set<T>, value: T) {
  const next = new Set(set)
  if (!next.delete(value)) next.add(value)
  return next
}
function grouped(folders: string[][], bookmarks: Item[]) {
  const tree = new Map<string, string[][]>()
  for (const path of folders) {
    const key = folderKey(path.slice(0, -1))
    if (!tree.has(key)) tree.set(key, [])
    tree.get(key)!.push(path)
  }
  const counts = new Map<string, number>([[filters[0], bookmarks.length]])
  const count = (key: string, by = 1) => counts.set(key, (counts.get(key) ?? 0) + by)
  for (const item of bookmarks) {
    if (item.favorite) count(filters[1])
    count(item.folder ? folderKey(item.folder) : filters[2])
  }
  const paths: string[][] = []
  function visit(parent: string[]) {
    const key = folderKey(parent)
    for (const child of (tree.get(key) ?? []).sort((a, b) => a.at(-1)!.localeCompare(b.at(-1)!))) {
      paths.push(child)
      visit(child)
      count(key, counts.get(folderKey(child)) ?? 0)
    }
  }
  visit([])
  return { tree, counts, paths }
}

export function Bookmarks({ state }: { state: State }) {
  const { bookmarks, bookmarkFolders } = state.prefs
  const privateMode = state.space === 'private'
  const [view, setView] = useState<View>(filters[0])
  const [hidden, setHidden] = useState(new Set<string>())
  const [selected, setSelected] = useState(new Set<string>())
  const [sort, setSort] = useState('library')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(60)
  const [editor, setEditor] = useState<Editor>()
  const [feedback, setFeedback] = useState<BookmarkResult>({})
  const [busy, setBusy] = useState(false)
  const [target, setTarget] = useState('')
  const drag = useRef<string[]>([])
  const search = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const { tree, counts, paths } = useMemo(
    () => grouped(bookmarkFolders, bookmarks),
    [bookmarkFolders, bookmarks],
  )
  const path = typeof view === 'string' ? [] : view
  const hits = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean).slice(0, 20)
    const list = bookmarks.filter((item) => {
      if (typeof view !== 'string' && !view.every((name, i) => item.folder?.[i] === name)) return false
      if (view === filters[1] && !item.favorite) return false
      if (view === filters[2] && item.folder) return false
      if (!words.length) return true
      const haystack = fold([item.title, item.url, item.folder?.join(' '), item.note].join(' '))
      return words.every((word) => haystack.includes(word))
    })
    if (sort === 'title') list.sort((a, b) => a.title.localeCompare(b.title))
    if (sort === 'site')
      list.sort((a, b) => a.url.replace(/^https?:\/\//, '').localeCompare(b.url.replace(/^https?:\/\//, '')))
    if (sort === 'favorites') list.sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite))
    return list
  }, [bookmarks, view, query, sort])
  const urls = useMemo(
    () => (selected.size ? hits.filter((item) => selected.has(item.url)).map((item) => item.url) : []),
    [hits, selected],
  )
  const clear = () => setSelected(new Set())
  function show(next: View) {
    setView(next)
    setQuery('')
    clear()
    if (typeof next !== 'string')
      setHidden((old) => {
        const visible = new Set(old)
        next.forEach((_, i) => visible.delete(folderKey(next.slice(0, i + 1))))
        return visible
      })
  }
  useEffect(() => {
    if (typeof view !== 'string' && !counts.has(viewKey(view))) show(filters[0])
  }, [counts, view])
  useEffect(() => {
    setLimit(60)
    if (results.current) results.current.scrollTop = 0
  }, [query, view, sort])
  useEffect(() => {
    if (!feedback.message) return
    const id = setTimeout(() => setFeedback({}), 4500)
    return () => clearTimeout(id)
  }, [feedback])
  function edit(next: Editor) {
    setFeedback({})
    setEditor(next)
  }
  function cancel() {
    if (busy) return
    if (editor?.type === 'commitImport') void window.elysium.bookmarks({ type: 'cancelImport' })
    setEditor(undefined)
    setFeedback({})
  }
  async function run(cmd: BookmarkRequest | { type: 'openFolder'; path: string[] }) {
    if (busy) return
    setBusy(true)
    setFeedback({})
    try {
      if (cmd.type === 'openFolder') {
        const result = await window.elysium.tabGroups(state.space, cmd)
        if (result.error) setFeedback({ error: result.error })
        return
      }
      const result = await window.elysium.bookmarks(cmd)
      if (result.cancelled) return
      if (result.preview) return edit({ type: 'commitImport', preview: result.preview })
      setFeedback(result)
      if (result.error) return
      clear()
      setEditor(undefined)
      switch (cmd.type) {
        case 'createFolder':
          show(cmd.path)
          break
        case 'renameFolder':
          show([...cmd.path.slice(0, -1), cmd.name])
          break
        case 'removeFolder':
          show(cmd.path.length === 1 ? filters[0] : cmd.path.slice(0, -1))
          break
        case 'commitImport':
          show(filters[0])
          break
        case 'edit':
          if (!cmd.original) show(cmd.bookmark.folder?.length ? cmd.bookmark.folder : filters[0])
          break
      }
    } catch {
      setFeedback({ error: 'Could not finish the bookmark request.' })
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (editor || event.isComposing) return
      const typing = event.target instanceof HTMLInputElement && event.target.type !== 'checkbox'
      if (event.key === 'Escape') {
        if (urls.length) clear()
        else if (query) setQuery('')
        else panel(null)
      } else if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        search.current?.focus()
        search.current?.select()
      } else if (
        event.ctrlKey &&
        event.key.toLowerCase() === 'z' &&
        state.bookmarkUndo &&
        (!typing || !query)
      ) {
        event.preventDefault()
        void run({ type: 'undo' })
      } else if (event.key === 'Delete' && !typing && urls.length) edit({ type: 'remove', urls })
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function destination(next: View, Icon: LucideIcon) {
    const key = viewKey(next)
    const folder = typeof next !== 'string'
    const name = nameOf(next)
    const drop = folder || next !== filters[0]
    const children = tree.has(key)
    const collapsed = hidden.has(key)
    return (
      <div key={key}>
        <div
          className={
            'bm-nav-row bm-flex' +
            (key === viewKey(view) ? ' current' : '') +
            (target === key ? ' dropping' : '')
          }
          onDragOver={(event) => {
            if (drop && drag.current.length) {
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
              setTarget(key)
            }
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget('')
          }}
          onDrop={(event) => {
            event.preventDefault()
            const urls = drag.current
            drag.current = []
            setTarget('')
            if (!drop || !urls.length) return
            void run(
              next === filters[1]
                ? { type: 'favorite', urls, value: true }
                : { type: 'move', folder: folder ? next : [], urls },
            )
          }}
        >
          {folder &&
            (children ? (
              <IconButton
                title={(collapsed ? 'Expand ' : 'Collapse ') + name}
                aria-expanded={!collapsed}
                onClick={() => setHidden(toggle(hidden, key))}
              >
                <ChevronRight />
              </IconButton>
            ) : (
              <i />
            ))}
          <button
            className="bm-destination"
            title={folder ? next.join(' / ') : name}
            aria-label={name}
            aria-current={key === viewKey(view)}
            onClick={() => show(next)}
          >
            <Icon />
            <bdi>{name}</bdi>
            <small>{counts.get(key) ?? 0}</small>
          </button>
        </div>
        {children && !collapsed && (
          <div className="bm-branch">{tree.get(key)?.map((child) => destination(child, Folder))}</div>
        )}
      </div>
    )
  }
  function beginDrag(event: DragEvent, url: string) {
    drag.current = selected.has(url) ? urls : [url]
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('application/x-elysium-bookmarks', 'move')
  }
  function row(item: Item) {
    const { url, title, folder, note, favorite } = item
    const checked = selected.has(url)
    const open = () => void run({ type: 'openTabs', urls: [url] })
    return (
      <div
        className={'bookmark-entry bm-flex' + (checked ? ' selected' : '')}
        key={url}
        draggable
        onDragStart={(event) => beginDrag(event, url)}
        onDragEnd={() => {
          drag.current = []
          setTarget('')
        }}
      >
        <input
          type="checkbox"
          aria-label="Select bookmark"
          checked={checked}
          onChange={() => setSelected(toggle(selected, url))}
        />
        <button
          className="bookmark-open"
          title={url}
          onClick={(event) => (event.ctrlKey ? open() : send({ type: 'navigate', value: url }))}
          onAuxClick={(event) => {
            if (event.button === 1) open()
          }}
        >
          <span className="bm-logo">
            <SiteIcon url={url} />
          </span>
          <span className="bm-text">
            <strong>
              <bdi>{title}</bdi>
            </strong>
            <small>{url}</small>
            {note && (
              <small className="bm-note" title={note}>
                <bdi>{note}</bdi>
              </small>
            )}
          </span>
        </button>
        {folder && (
          <button
            aria-label={'View folder ' + folder.join(' / ')}
            title={folder.join(' / ')}
            className="bm-tag"
            onClick={() => show(folder)}
          >
            <Folder />
            <bdi>{folder.at(-1)}</bdi>
          </button>
        )}
        <IconButton
          title={favorite ? 'Remove from favorites' : 'Add to favorites'}
          className={favorite ? 'bm-loved' : ''}
          onClick={() => run({ type: 'favorite', urls: [url], value: !favorite })}
        >
          <Heart />
        </IconButton>
        <IconButton title="Edit bookmark" onClick={() => edit({ type: 'edit', item })}>
          <Pencil />
        </IconButton>
        <IconButton title="Delete bookmark" onClick={() => run({ type: 'remove', urls: [url] })}>
          <Trash2 />
        </IconButton>
      </div>
    )
  }
  return (
    <section className="bookmarks-panel" aria-label="Bookmarks">
      <div className="bm-top bm-flex">
        <span className="bm-mark">
          <Bookmark />
        </span>
        <h2>Bookmarks</h2>
        {privateMode ? <small>Temporary · Private</small> : null}
        <div className="spacer" />
        <IconButton
          title={
            (state.prefs.bookmarkBar === 'always' ? 'Hide' : 'Show') + ' bookmarks bar (Ctrl + Shift + B)'
          }
          className="bm-bar-toggle"
          aria-pressed={state.prefs.bookmarkBar === 'always'}
          aria-keyshortcuts="Control+Shift+B"
          onClick={() => send({ type: 'toggleBookmarkBar' })}
        >
          <PanelTop />
        </IconButton>
        {!privateMode && (
          <>
            <button onClick={() => run({ type: 'importFile' })} disabled={busy}>
              <ArrowDownToLine />
              Import
            </button>
            <button
              onClick={() => run({ type: 'exportFile' })}
              disabled={busy || (!bookmarks.length && !paths.length)}
              title="Save all links and notes as a readable HTML file"
            >
              <ArrowUpFromLine />
              Export
            </button>
            <i className="divider" />
          </>
        )}
        <button className="primary" onClick={() => edit({ type: 'edit' })}>
          <BookmarkPlus />
          New bookmark
        </button>
        <IconButton title="Close bookmarks" onClick={() => panel(null)}>
          <X />
        </IconButton>
      </div>
      <div className="bm-layout">
        <aside className="bm-side">
          {filters.map((name, i) => destination(name, icons[i]))}
          <div className="bm-flex bm-section">
            Folders
            <IconButton title="New folder" onClick={() => edit({ type: 'createFolder' })}>
              <FolderPlus />
            </IconButton>
          </div>
          <nav className="bm-scroll">
            {tree.get('[]')?.map((folder) => destination(folder, Folder))}
            {!paths.length && (
              <button className="bm-new" onClick={() => edit({ type: 'createFolder' })}>
                Create your first folder
              </button>
            )}
          </nav>
          <button className="secondary" onClick={() => edit({ type: 'saveTabs' })}>
            <Layers />
            Save open tabs
          </button>
        </aside>
        <div className="bm-main">
          <div className="bm-flex bm-heading">
            <h2 title={path.join(' / ')}>
              <bdi>{nameOf(view)}</bdi>
            </h2>
            {!!path.length && (
              <>
                <button
                  className="bm-folder-open"
                  aria-label="Open folder as group"
                  title="Open folder as group"
                  disabled={busy || !counts.get(viewKey(view))}
                  onClick={() => run({ type: 'openFolder', path })}
                >
                  <Layers />
                  <span>Open as group</span>
                </button>
                <IconButton title="Rename folder" onClick={() => edit({ type: 'renameFolder' })}>
                  <Pencil />
                </IconButton>
                <IconButton title="Remove folder" onClick={() => edit({ type: 'removeFolder' })}>
                  <Trash2 />
                </IconButton>
              </>
            )}
            <div className="spacer" />
            <button
              className="bm-undo"
              disabled={!state.bookmarkUndo || busy}
              title="Undo last change (Ctrl + Z)"
              onClick={() => run({ type: 'undo' })}
            >
              <Undo2 />
              Undo
            </button>
          </div>
          <div className="bm-flex">
            <div className="bm-search bm-flex">
              <Search />
              <input
                ref={search}
                autoFocus
                aria-label="Search bookmarks"
                maxLength={256}
                placeholder="Search titles, links, folders or notes"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  clear()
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
            <div className="bm-sort bm-flex">
              <ListFilter />
              <select
                aria-label="Sort bookmarks"
                value={sort}
                onChange={(event) => setSort(event.target.value)}
              >
                <option value="library">Library order</option>
                <option value="title">Title A–Z</option>
                <option value="site">Website</option>
                <option value="favorites">Favorites first</option>
              </select>
            </div>
          </div>
          <div className={'bm-flex bm-tools' + (urls.length ? ' choosing' : '')}>
            <input
              type="checkbox"
              aria-label="Select all results"
              checked={!!hits.length && hits.length === urls.length}
              disabled={!hits.length}
              onChange={(event) =>
                setSelected(new Set(event.target.checked ? hits.map((item) => item.url) : []))
              }
            />
            {urls.length ? (
              <>
                <strong>{urls.length} selected</strong>
                <div className="spacer" />
                <button
                  title="Open up to 20 in background tabs"
                  onClick={() => run({ type: 'openTabs', urls })}
                >
                  <Layers />
                  Open
                </button>
                <button onClick={() => edit({ type: 'move', urls })}>
                  <FolderInput />
                  Move
                </button>
                <IconButton
                  title="Favorite selected"
                  onClick={() => run({ type: 'favorite', urls, value: true })}
                >
                  <Heart />
                </IconButton>
                <IconButton title="Delete selected" onClick={() => edit({ type: 'remove', urls })}>
                  <Trash2 />
                </IconButton>
                <IconButton title="Clear selection" onClick={clear}>
                  <X />
                </IconButton>
              </>
            ) : (
              <>
                <span>
                  {hits.length.toLocaleString()} {hits.length === 1 ? 'bookmark' : 'bookmarks'}
                </span>
                <div className="spacer" />
                {!!paths.length && !!hits.length && <span>Drag to a folder to move</span>}
              </>
            )}
          </div>
          <div className="bm-scroll bm-results" ref={results}>
            {hits.slice(0, limit).map(row)}
            {hits.length > limit && (
              <button className="secondary bm-more" onClick={() => setLimit(limit + 60)}>
                Show more ({hits.length - limit})
              </button>
            )}
            {!hits.length && (
              <div className="bm-empty">
                {query ? <Search /> : view === filters[1] ? <Heart /> : <FolderOpen />}
                <h2>
                  {query ? 'No matches' : view === filters[1] ? 'No favorites yet' : 'No bookmarks here yet'}
                </h2>
                <p>
                  {query
                    ? 'Try another title, website or note.'
                    : view === filters[1]
                      ? 'Use the heart beside a bookmark to keep it here.'
                      : privateMode
                        ? 'Bookmarks in this Space disappear when you end Private.'
                        : 'Press Ctrl + D on a page to save it to your library.'}
                </p>
              </div>
            )}
          </div>
          {privateMode && <small className="bm-foot">This library disappears when you end Private.</small>}
        </div>
      </div>
      {!editor && (feedback.message || feedback.error) && (
        <div className="bm-feedback bm-flex" role={feedback.error ? 'alert' : 'status'}>
          {feedback.message || feedback.error}
          <IconButton title="Dismiss message" onClick={() => setFeedback({})}>
            <X />
          </IconButton>
        </div>
      )}
      {editor && (
        <BookmarkDialog
          editor={editor}
          folders={paths}
          path={path}
          error={feedback.error ?? ''}
          busy={busy}
          cancel={cancel}
          submit={run}
        />
      )}
    </section>
  )
}
