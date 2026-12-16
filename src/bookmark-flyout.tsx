import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'
import {
  ArrowLeft,
  ArrowUpToLine,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Folder,
  FolderOpen,
  Layers,
  LibraryBig,
  Search,
  Star,
  X,
} from 'lucide-react'
import { browseBookmarks, type BrowseItem } from './bookmark-browse.ts'
import { IconButton, SiteIcon, panel, send } from './common.tsx'
import type { BookmarkBarView, State, Tab } from './shared.ts'

const pageSize = 48
const countLabel = (n: number) => n + (n === 1 ? ' bookmark' : ' bookmarks')

export function BookmarkFlyout({ state, tab }: { state: State; tab: Tab }) {
  const { bookmarks, bookmarkFolders } = state.prefs
  const view = state.barView
  const [path, setPath] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [error, setError] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const { entries, total } = useMemo(
    () => browseBookmarks({ bookmarks, bookmarkFolders }, view, path, query),
    [bookmarks, bookmarkFolders, view, path, query],
  )
  const pages = Math.ceil(entries.length / pageSize)
  const current = Math.max(0, Math.min(page, pages - 1))
  const visible = entries.slice(current * pageSize, (current + 1) * pageSize)
  const favorites = view === 'favorites'
  const filtering = !!query.trim()

  useLayoutEffect(() => {
    list.current?.scrollTo(0, 0)
    search.current?.focus()
  }, [query, path, current])
  function filter(text: string) {
    setError('')
    setQuery(text)
    setPage(0)
  }
  function show(next: BookmarkBarView, folder: string[] = []) {
    if (view !== next) return send({ type: 'showBookmarks', view: next })
    setPath(folder)
    filter('')
  }
  useEffect(() => {
    function key(event: globalThis.KeyboardEvent) {
      if (event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (query) filter('')
        else if (path.length) show('all', path.slice(0, -1))
        else panel(null)
      } else if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        search.current?.focus()
        search.current?.select()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [query, path, view])

  function activate(item: BrowseItem, event: KeyboardEvent | MouseEvent) {
    if ('path' in item) return show('all', item.path)
    const target =
      event.ctrlKey || event.metaKey || ('button' in event && event.button === 1)
        ? 'background'
        : event.shiftKey
          ? 'split'
          : event.altKey
            ? 'new'
            : 'current'
    void window.elysium.bookmarkBar(state.space, tab.id, { type: 'open', url: item.url, target })
  }

  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing) return
    const button = (event.target as Element).closest('button')
    const field = event.target === search.current
    const index = Number(button?.closest<HTMLElement>('[data-index]')?.dataset.index)
    const row = visible[index]
    const { key } = event
    if (key === 'Enter' && (field || button?.classList.contains('bf-open'))) {
      event.preventDefault()
      const item = field ? visible[0] : row
      if (item && !event.repeat) activate(item, event)
      return
    }
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (pages > 1 && (key === 'PageUp' || key === 'PageDown')) {
      event.preventDefault()
      const next = current + (key === 'PageDown' ? 1 : -1)
      if (next >= 0 && next < pages) setPage(next)
    } else if (key === 'ArrowLeft' && path.length && !field) {
      event.preventDefault()
      show('all', path.slice(0, -1))
    } else if (key === 'ArrowRight' && row && 'path' in row) {
      event.preventDefault()
      show('all', row.path)
    } else if (key === 'ArrowDown' || key === 'ArrowUp' || (!field && (key === 'Home' || key === 'End'))) {
      event.preventDefault()
      const buttons = list.current?.querySelectorAll<HTMLButtonElement>('.bf-folder,.bf-open')
      if (!buttons?.length) return
      let next = key === 'Home' || key === 'ArrowDown' ? 0 : buttons.length - 1
      if (row && key === 'ArrowDown') next = index + 1
      if (row && key === 'ArrowUp') next = index - 1
      if (buttons[next]) buttons[next].focus()
      else search.current?.focus()
    }
  }

  const firstFavorite = state.bar?.favorites[0]?.url
  async function promote(url: string) {
    if (!firstFavorite) return
    const result = await window.elysium.bookmarkBar(state.space, tab.id, {
      type: 'reorder',
      url,
      to: firstFavorite,
    })
    if (result.error) return setError(result.error)
    setPage(0)
    setError('')
    list.current?.scrollTo(0, 0)
    search.current?.focus()
  }

  async function openFolder() {
    const result = await window.elysium.tabGroups(state.space, { type: 'openFolder', path })
    if (result.error) setError(result.error)
  }

  function render(item: BrowseItem, index: number) {
    if ('path' in item) {
      const title = item.path.at(-1)!
      return (
        <button
          key={'folder-' + title}
          className="bf-folder"
          aria-label={title}
          aria-description={countLabel(item.count)}
          title={title}
          data-index={index}
          onClick={() => show('all', item.path)}
        >
          <Folder />
          <bdi>{title}</bdi>
          <small>{item.count}</small>
          <ChevronRight />
        </button>
      )
    }
    const { title, url, folder, favorite } = item
    return (
      <div key={url} className="bf-row" data-index={index}>
        <button
          className="bf-open"
          title={url}
          aria-label={title}
          aria-description={url}
          onClick={(event) => activate(item, event)}
          onAuxClick={(event) => {
            if (event.button === 1) activate(item, event)
          }}
        >
          <span className="bf-logo">
            <SiteIcon url={url} />
          </span>
          <span className="bf-name">
            <bdi>{title}</bdi>
            <small>
              <bdi>{new URL(url).host}</bdi>
              {(favorites || filtering) && folder && (
                <>
                  <ChevronRight />
                  <bdi>{folder.join(' / ')}</bdi>
                </>
              )}
            </small>
          </span>
        </button>
        {favorites && firstFavorite && firstFavorite !== url && (
          <IconButton title={'Move ' + title + ' to front'} onClick={() => void promote(url)}>
            <ArrowUpToLine />
          </IconButton>
        )}
        <IconButton
          title={favorite ? 'Remove ' + title + ' from favorites' : 'Add ' + title + ' to favorites'}
          aria-pressed={!!favorite}
          onClick={() => {
            if (favorites) search.current?.focus()
            void window.elysium.bookmarkBar(state.space, tab.id, { type: 'favorite', url, value: !favorite })
          }}
        >
          <Star />
        </IconButton>
      </div>
    )
  }

  return (
    <div
      className="shade is-menu"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) panel(null)
      }}
    >
      <section
        className="dialog bookmark-flyout"
        role="dialog"
        aria-label="Browse bookmarks"
        onKeyDown={navigate}
      >
        <div className="line bf-top">
          <button aria-pressed={!favorites} onClick={() => show('all')}>
            <Bookmark />
            All bookmarks
          </button>
          <button aria-pressed={favorites} onClick={() => show('favorites')}>
            <Star />
            Favorites
          </button>
          <IconButton title="Close bookmark menu" onClick={() => panel(null)}>
            <X />
          </IconButton>
        </div>
        <div className="line bf-search">
          <Search />
          <input
            ref={search}
            autoFocus
            spellCheck={false}
            autoComplete="off"
            maxLength={256}
            value={query}
            onChange={(event) => filter(event.target.value)}
            aria-label="Search bookmarks"
            placeholder={
              path.length
                ? 'Search in this folder'
                : favorites
                  ? 'Search favorites'
                  : 'Search titles, links, folders or notes'
            }
          />
          {query ? (
            <IconButton title="Clear search" onClick={() => filter('')}>
              <X />
            </IconButton>
          ) : (
            <kbd>Ctrl F</kbd>
          )}
        </div>
        {!!path.length && (
          <div className="line bf-path">
            <IconButton title="Back to parent folder" onClick={() => show('all', path.slice(0, -1))}>
              <ArrowLeft />
            </IconButton>
            <bdi title={path.join(' / ')}>{path.at(-1)}</bdi>
            {!filtering && total > 0 && total <= 100 && (
              <button
                className="bf-group"
                aria-label="Open folder as group"
                aria-description={countLabel(total) + ' including subfolders'}
                title={'Open ' + countLabel(total) + ' including subfolders in a tab group'}
                onClick={openFolder}
              >
                <Layers /> Open group · {total}
              </button>
            )}
          </div>
        )}
        {error && (
          <small className="warning" role="alert">
            {error}
          </small>
        )}
        <div className="bf-list" ref={list}>
          {visible.map(render)}
          {!entries.length && (
            <div className="bf-empty" role="status">
              {filtering ? <Search /> : favorites ? <Star /> : <FolderOpen />}
              <strong>
                {filtering ? 'No matches' : favorites ? 'No favorites yet' : 'No bookmarks here yet'}
              </strong>
              <small>
                {filtering
                  ? 'Try a different title, link or note.'
                  : favorites
                    ? 'Select the star beside a bookmark to add it.'
                    : 'Press Ctrl + D on a page to save it.'}
              </small>
            </div>
          )}
        </div>
        <div className="line bf-foot">
          <button onClick={() => panel('bookmarks')}>
            <LibraryBig />
            Manage bookmarks
          </button>
          {pages > 1 ? (
            <div className="line">
              <IconButton
                title="Previous page"
                aria-keyshortcuts="PageUp"
                disabled={!current}
                onClick={() => setPage(current - 1)}
              >
                <ChevronLeft />
              </IconButton>
              <small aria-live="polite">
                {current + 1} / {pages}
              </small>
              <IconButton
                title="Next page"
                aria-keyshortcuts="PageDown"
                disabled={current === pages - 1}
                onClick={() => setPage(current + 1)}
              >
                <ChevronRight />
              </IconButton>
            </div>
          ) : (
            <small aria-live="polite">{countLabel(filtering ? entries.length : total)}</small>
          )}
        </div>
      </section>
    </div>
  )
}
