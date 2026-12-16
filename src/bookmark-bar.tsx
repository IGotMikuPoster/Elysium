import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown, ChevronsRight, Folder, Star } from 'lucide-react'
import { IconButton, SiteIcon, panel, send } from './common.tsx'
import type { BookmarkBarRequest, BookmarkBarView, State, Tab } from './shared.ts'

export function BookmarkBar({ state, tab }: { state: State; tab: Tab }) {
  const { count, favorites, favorite } = state.bar!
  const bar = useRef<HTMLElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLDivElement>(null)
  const restore = useRef<HTMLButtonElement | null>(null)
  const dragged = useRef<string | null>(null)
  const [target, setTarget] = useState<string>()
  const [visible, setVisible] = useState(favorites.length)
  const names = JSON.stringify(favorites.map((link) => link.title))
  const order = favorites.map((link) => link.url).join('\n')
  const active = state.panel === 'bar' ? state.barView : null
  const request = (action: BookmarkBarRequest) => window.elysium.bookmarkBar(state.space, tab.id, action)

  function show(view: BookmarkBarView) {
    if (active === view) panel(null)
    else send({ type: 'showBookmarks', view })
  }

  // Measure the actual labels, including the loaded font. Hidden links keep
  // their width for future resizes, but cannot take focus or receive clicks.
  useLayoutEffect(() => {
    const frame = viewport.current!
    const links = row.current!
    function measure() {
      const { right } = frame.getBoundingClientRect()
      if (count === links.childElementCount && links.getBoundingClientRect().right <= right) {
        setVisible(count)
        return
      }
      const limit = right - 32 // More favorites and its gap
      let fit = 0
      for (const link of links.children) {
        if (link.getBoundingClientRect().right > limit) break
        fit++
      }
      setVisible(fit)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    observer.observe(links)
    return () => observer.disconnect()
  }, [count, names])

  useEffect(
    () =>
      window.elysium.onSignal((signal) => {
        if (signal.type === 'focusBar')
          bar.current?.querySelector<HTMLButtonElement>('.bar-link, .bar-more, .bar-all')?.focus()
      }),
    [],
  )

  useLayoutEffect(() => {
    // Chromium can blur a focused button when React moves it in the row.
    const button = restore.current
    restore.current = null
    if (button && document.activeElement === document.body && button.isConnected) button.focus()
  }, [order])

  function keyboard(event: KeyboardEvent<HTMLElement>) {
    const { key } = event
    if (event.ctrlKey || event.altKey || event.metaKey) return
    if (key === 'Escape' && !state.panel) {
      event.preventDefault()
      send({ type: 'focusPage' })
      return
    }
    const current = event.target as HTMLButtonElement
    if (key === 'ArrowDown' && current.matches('.bar-more, .bar-all')) {
      event.preventDefault()
      current.click()
      return
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return
    event.preventDefault()
    const step = key === 'ArrowLeft' ? -1 : 1
    const url = current.dataset.url
    if (event.shiftKey) {
      if (!url || key === 'Home' || key === 'End') return
      const index = favorites.findIndex((link) => link.url === url)
      const to = index + step
      if (to < 0 || to >= visible) return
      restore.current = current
      void request({ type: 'reorder', url, to: favorites[to].url }).then((result) => {
        if (result.error) restore.current = null
      })
      return
    }
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')]
    if (key === 'Home' || key === 'End') {
      const links = buttons.filter((button) => button.dataset.url)
      const list = links.length ? links : buttons
      list.at(key === 'Home' ? 0 : -1)?.focus()
    } else buttons[(buttons.indexOf(current) + step + buttons.length) % buttons.length]?.focus()
  }

  function clearDrag() {
    dragged.current = null
    setTarget(undefined)
  }
  const action = favorite ? 'Remove page from favorites' : 'Add page to favorites'
  return (
    <nav
      ref={bar}
      className="bookmark-bar"
      aria-label="Bookmarks bar"
      onKeyDown={keyboard}
      onContextMenu={(event) => {
        event.preventDefault()
        const url = (event.target as Element).closest<HTMLElement>('.bar-link')?.dataset.url
        void request(url ? { type: 'context', url } : { type: 'context' })
      }}
    >
      <IconButton
        title={action + ' (Ctrl + Shift + D)'}
        aria-label={action}
        aria-keyshortcuts="Control+Shift+D"
        className="bar-favorite"
        aria-pressed={favorite}
        disabled={!tab.url || !!tab.error}
        onClick={() => void request({ type: 'favorite', url: tab.url, value: !favorite })}
      >
        <Star />
      </IconButton>
      <i className="divider" />
      <div className="bar-viewport" ref={viewport}>
        <div className="bar-items" ref={row}>
          {favorites.map(({ url, title }, index) => {
            const shown = index < visible
            return (
              <button
                key={url}
                className={shown ? 'bar-link' : 'bar-measure'}
                disabled={!shown}
                data-url={shown ? url : undefined}
                title={title + '\n' + url}
                aria-label={title}
                aria-current={tab.url === url ? 'page' : undefined}
                aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight"
                data-drop={
                  target === url
                    ? index < favorites.findIndex((link) => link.url === dragged.current)
                      ? 'before'
                      : 'after'
                    : undefined
                }
                onClick={(event) =>
                  void request({
                    type: 'open',
                    url,
                    target:
                      event.ctrlKey || event.metaKey
                        ? 'background'
                        : event.shiftKey
                          ? 'split'
                          : event.altKey
                            ? 'new'
                            : 'current',
                  })
                }
                onMouseDown={(event) => {
                  if (event.button === 1) event.preventDefault()
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) void request({ type: 'open', url, target: 'background' })
                }}
                draggable
                onDragStart={(event) => {
                  dragged.current = url
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('application/x-elysium-favorite', 'move')
                }}
                onDragOver={(event) => {
                  if (!dragged.current || dragged.current === url) return
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                  setTarget(url)
                }}
                onDragLeave={() => setTarget(undefined)}
                onDragEnd={clearDrag}
                onDrop={(event) => {
                  event.preventDefault()
                  const from = dragged.current
                  if (from && from !== url) void request({ type: 'reorder', url: from, to: url })
                  clearDrag()
                }}
              >
                <SiteIcon url={url} />
                <bdi>{title}</bdi>
              </button>
            )
          })}
        </div>
        {!count && (
          <small className="bar-empty">
            Keep favorite sites here. <button onClick={() => panel('bookmarks')}>Choose favorites</button>
          </small>
        )}
        {count > visible && (
          <IconButton
            title={'More favorites · ' + (count - visible) + ' hidden'}
            aria-label="More favorites"
            className="bar-more"
            aria-expanded={active === 'favorites'}
            onClick={() => show('favorites')}
          >
            <ChevronsRight />
          </IconButton>
        )}
      </div>
      <i className="divider" />
      <button className="bar-all" aria-expanded={active === 'all'} onClick={() => show('all')}>
        <Folder /> All bookmarks <ChevronDown />
      </button>
    </nav>
  )
}
