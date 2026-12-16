import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  ArrowRight,
  ArrowDownToLine,
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  Columns2,
  Pin,
  Moon,
  VenetianMask,
  Volume2,
  VolumeX,
  Copy,
  Ellipsis,
  History,
  House,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Link2,
  Menu,
  Minus,
  Plus,
  RotateCw,
  Search,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  Square,
  Star,
  TriangleAlert,
  X,
} from 'lucide-react'
import { cleanLink, engines, type Engine, type Preferences, type State, type Tab } from './shared.ts'
import { EngineIcon, IconButton, Mark, SiteIcon, panel, send } from './common.tsx'
import { SplitView } from './split.tsx'
import { SpaceButton } from './spaces.tsx'
import { Omnibox } from './omnibox.tsx'
import { Panels } from './panels.tsx'

function TabStrip({ state }: { state: State }) {
  const selected = useRef<HTMLDivElement>(null)
  const dragging = useRef<number | null>(null)
  const [over, setOver] = useState<number>()
  const order = state.tabs.map((tab) => tab.id).join(',')
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [state.active, order])
  return (
    <div
      className="titlebar"
      onDoubleClick={(event) => {
        if (event.target === event.currentTarget) send({ type: 'maximize' })
      }}
    >
      <button
        className="emblem"
        title="Tab canvas (Ctrl + Space)"
        aria-label="Open tabs"
        onClick={() => panel(state.panel === 'tabs' ? null : 'tabs')}
      >
        <Mark />
      </button>
      <SpaceButton state={state} />
      <div
        className="tabstrip"
        onWheel={(event) => {
          event.currentTarget.scrollLeft += event.deltaY
        }}
      >
        {state.tabs.map((tab) => (
          <div
            key={tab.id}
            className={[
              'tab',
              tab.id === state.active && 'selected',
              tab.pinned && 'pinned',
              state.split?.ids.includes(tab.id) && 'paired',
              over === tab.id && 'drop',
            ]
              .filter(Boolean)
              .join(' ')}
            draggable
            onDragStart={(event) => {
              dragging.current = tab.id
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('application/x-elysium-tab', String(tab.id))
            }}
            onDragOver={(event) => {
              if (!dragging.current) return
              event.preventDefault()
              setOver(tab.id)
            }}
            onDrop={(event) => {
              event.preventDefault()
              if (dragging.current) send({ type: 'reorder', from: dragging.current, to: tab.id })
              dragging.current = null
              setOver(undefined)
            }}
            onDragEnd={() => {
              dragging.current = null
              setOver(undefined)
            }}
            onContextMenu={(event) => {
              event.preventDefault()
              send({ type: 'tabMenu', id: tab.id })
            }}
            ref={tab.id === state.active ? selected : undefined}
            onAuxClick={(event) => {
              if (event.button === 1) send({ type: 'close', id: tab.id })
            }}
          >
            <button
              title={tab.title}
              className="tab-select"
              onClick={() => send({ type: 'select', id: tab.id })}
            >
              {tab.parked ? (
                <Moon className="muted" />
              ) : tab.loading ? (
                <LoaderCircle className="spin" />
              ) : (
                <SiteIcon url={tab.url} />
              )}
              {tab.pinned ? <Pin className="pin-glyph" /> : <span>{tab.title}</span>}
            </button>
            {(tab.audible || tab.muted) && (
              <IconButton
                title={tab.muted ? 'Unmute tab' : 'Mute tab'}
                onClick={() => send({ type: 'mute', id: tab.id })}
              >
                {tab.muted ? <VolumeX /> : <Volume2 />}
              </IconButton>
            )}
            {!tab.pinned && (
              <IconButton title="Close tab" onClick={() => send({ type: 'close', id: tab.id })}>
                <X />
              </IconButton>
            )}
          </div>
        ))}
      </div>
      <IconButton title="New tab (Ctrl + T)" onClick={() => send({ type: 'new' })}>
        <Plus />
      </IconButton>
      <div className="spacer drag" />
      <button
        className="command-key"
        title="Command palette (Ctrl + K)"
        onClick={() => panel(state.panel === 'commands' ? null : 'commands')}
      >
        <Search />
        <kbd>Ctrl K</kbd>
      </button>
      <IconButton className="win" title="Minimize" onClick={() => send({ type: 'minimize' })}>
        <Minus />
      </IconButton>
      <IconButton
        className="win"
        title={state.maximized ? 'Restore' : 'Maximize'}
        onClick={() => send({ type: 'maximize' })}
      >
        {state.maximized ? <Copy /> : <Square />}
      </IconButton>
      <IconButton className="win close" title="Close window" onClick={() => send({ type: 'quit' })}>
        <X />
      </IconButton>
    </div>
  )
}

function Address({ tab, state }: { tab: Tab; state: State }) {
  const input = useRef<HTMLInputElement>(null)
  const blocking =
    state.prefs.adBlock && (!tab.url || !state.prefs.allowedSites.includes(new URL(tab.url).hostname))
  const starred = state.starred
  useEffect(
    () =>
      window.elysium.onSignal((signal) => {
        if (signal.type === 'location') {
          requestAnimationFrame(() => {
            input.current?.focus()
            input.current?.select()
          })
        }
      }),
    [],
  )
  return (
    <div className="toolbar">
      <IconButton title="Back (Alt + Left)" disabled={!tab.url} onClick={() => send({ type: 'back' })}>
        <ArrowLeft />
      </IconButton>
      <IconButton
        title="Forward (Alt + Right)"
        disabled={!tab.forward}
        onClick={() => send({ type: 'forward' })}
      >
        <ArrowRight />
      </IconButton>
      <IconButton
        title={tab.loading ? 'Stop' : 'Reload (Ctrl + R)'}
        disabled={!tab.url}
        onClick={() => send({ type: 'reload' })}
      >
        {tab.loading ? <X /> : <RotateCw />}
      </IconButton>
      <IconButton title="Home" onClick={() => send({ type: 'home' })}>
        <House />
      </IconButton>
      <div className="address">
        <Search className="draft-search-icon" />
        {!tab.url ? (
          <Search />
        ) : tab.url.startsWith('https:') && !tab.error ? (
          <LockKeyhole />
        ) : (
          <TriangleAlert className="warning" />
        )}
        <Omnibox key={tab.id} field={input} state={state} />
        {!tab.error && !!cleanLink(tab.url)?.removed && (
          <IconButton
            className="copy-clean"
            title="Copy clean link (Ctrl + Shift + C)"
            onClick={() => send({ type: 'copyLink' })}
          >
            <Link2 />
          </IconButton>
        )}
        {tab.url && !tab.error && (
          <IconButton
            title={state.panel === 'reader' ? 'Exit reader (F9)' : 'Reader mode (F9)'}
            className={'read-icon' + (state.panel === 'reader' ? ' reading' : '')}
            onClick={() => panel(state.panel === 'reader' ? null : 'reader')}
          >
            <BookOpen />
          </IconButton>
        )}
        {tab.zoom !== 100 && tab.url && (
          <button className="reset-zoom" type="button" onClick={() => send({ type: 'zoom', id: 0 })}>
            {tab.zoom}%
          </button>
        )}
        <IconButton
          title="Ad blocker"
          className={'shield' + (blocking ? ' on' : '')}
          onClick={() => panel(state.panel === 'blocker' ? null : 'blocker')}
        >
          {blocking ? <ShieldCheck /> : <ShieldOff />}
          {blocking && state.protection.blocked > 0 && (
            <span>{state.protection.blocked > 99 ? '99+' : state.protection.blocked}</span>
          )}
        </IconButton>
        <IconButton
          title={starred ? 'Remove bookmark' : 'Bookmark page (Ctrl + D)'}
          onClick={() => send({ type: 'bookmark' })}
        >
          <Star className={starred ? 'starred' : ''} />
        </IconButton>
      </div>
      <IconButton
        title={
          state.split?.ids.includes(tab.id)
            ? 'Exit split view (Ctrl + Shift + S)'
            : 'Split view (Ctrl + Shift + S)'
        }
        className={state.split?.ids.includes(tab.id) ? 'split-active' : ''}
        onClick={() => send({ type: 'toggleSplit' })}
      >
        <Columns2 />
      </IconButton>
      {state.space === 'private' ? (
        <IconButton title="Private browsing options" onClick={() => panel('spaces')}>
          <VenetianMask />
        </IconButton>
      ) : (
        <IconButton title="Passwords (Ctrl + Shift + P)" onClick={() => panel('vault')}>
          <KeyRound />
        </IconButton>
      )}
      <IconButton title="Bookmarks (Ctrl + B)" onClick={() => panel('bookmarks')}>
        <Bookmark />
      </IconButton>
      <IconButton title="History (Ctrl + H)" onClick={() => panel('history')}>
        <History />
      </IconButton>
      <IconButton
        title="Downloads (Ctrl + J)"
        className={state.downloads.some((item) => item.state === 'progressing') ? 'active' : ''}
        onClick={() => panel('downloads')}
      >
        <ArrowDownToLine />
      </IconButton>
      <i className="divider" />
      <IconButton title="Menu" onClick={() => panel(state.panel === 'menu' ? null : 'menu')}>
        <Menu />
      </IconButton>
    </div>
  )
}

function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 5000)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="clock">
      <Clock3 />
      {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
      <i className="divider" />
      {now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
    </div>
  )
}

function Home({
  state,
  prefs,
  shortcut,
  privateMode,
}: {
  privateMode: boolean
  state: State
  prefs: Preferences
  shortcut: (index: number) => void
}) {
  const [open, setOpen] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.key === '/' &&
        !event.ctrlKey &&
        !event.altKey &&
        !(event.target instanceof HTMLInputElement)
      ) {
        event.preventDefault()
        search.current?.focus()
      }
      if (event.key === 'Escape') {
        setOpen(false)
        search.current?.blur()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    <main className="home">
      <div className="center">
        {privateMode ? (
          <div className="private-note">
            <h1>
              <VenetianMask />
              Private
            </h1>
            <p>
              These tabs stay out of history and session restore. End Private to clear site data. Downloads
              stay on your device. Websites and your network can still see activity.
            </p>
          </div>
        ) : (
          <h1>
            <Mark />
            Elysium
          </h1>
        )}
        <div className="search">
          <div
            className="engine"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
            }}
          >
            <button type="button" title="Search engine" aria-expanded={open} onClick={() => setOpen(!open)}>
              <EngineIcon engine={prefs.engine} />
              <ChevronDown />
            </button>
            {open && (
              <div className="dropdown">
                {(Object.keys(engines) as Engine[]).map((engine) => (
                  <button
                    type="button"
                    key={engine}
                    onClick={() => {
                      send({ type: 'pref', key: 'engine', value: engine })
                      setOpen(false)
                      search.current?.focus()
                    }}
                  >
                    <EngineIcon engine={engine} />
                    {engine}
                    {engine === prefs.engine && <Check />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <i className="divider" />
          <Omnibox field={search} home state={state} />
        </div>
        {prefs.links && prefs.favoriteShortcuts && (
          <div className="shortcuts" aria-label="Favorite bookmarks">
            {state.favoriteLinks.map((link) => (
              <button
                className="launch"
                key={link.url}
                title={link.title + ' · ' + link.url}
                onClick={(event) =>
                  send({ type: 'navigate', value: link.url, target: event.ctrlKey ? 'new' : undefined })
                }
                onAuxClick={(event) => {
                  if (event.button === 1) send({ type: 'navigate', value: link.url, target: 'new' })
                }}
              >
                <span className="tile">
                  <SiteIcon url={link.url} />
                </span>
                <span>
                  <bdi>{link.title}</bdi>
                </span>
              </button>
            ))}
            <button
              className="launch add"
              title="Manage favorite bookmarks"
              onClick={() => panel('bookmarks')}
            >
              <span className="tile">
                <Bookmark />
              </span>
              <span>Library</span>
            </button>
          </div>
        )}
        {prefs.links && !prefs.favoriteShortcuts && (
          <div className="shortcuts">
            {prefs.shortcuts.map((link, index) => (
              <div key={index} className="shortcut">
                <button
                  className="launch"
                  onClick={() => send({ type: 'navigate', value: link.url })}
                  title={link.url}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    shortcut(index)
                  }}
                >
                  <span className="tile">
                    <SiteIcon url={link.url} />
                  </span>
                  <span>{link.title}</span>
                </button>
                <IconButton className="edit" title={'Edit ' + link.title} onClick={() => shortcut(index)}>
                  <Ellipsis />
                </IconButton>
              </div>
            ))}
            {prefs.shortcuts.length < 7 && (
              <button
                className="launch add"
                title="Add shortcut"
                onClick={() => shortcut(prefs.shortcuts.length)}
              >
                <span className="tile">
                  <Plus />
                </span>
                <span>Add</span>
              </button>
            )}
          </div>
        )}
      </div>
      <footer>
        {prefs.clock && <Clock />}
        <button className="custom" onClick={() => panel('themes')}>
          <SlidersHorizontal />
          Customize
        </button>
      </footer>
    </main>
  )
}

function Find({ matches }: { matches: string }) {
  const [value, setValue] = useState('')
  const find = (next: boolean) => send({ type: 'find', value, next })
  return (
    <div className="find">
      <Search />
      <input
        autoFocus
        aria-label="Find in page"
        placeholder="Find in page"
        value={value}
        onChange={(event) => {
          setValue(event.target.value)
          send({ type: 'find', value: event.target.value })
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') find(!event.shiftKey)
        }}
      />
      <small>{matches}</small>
      <IconButton title="Previous" onClick={() => find(false)}>
        <ChevronUp />
      </IconButton>
      <IconButton title="Next" onClick={() => find(true)}>
        <ChevronDown />
      </IconButton>
      <IconButton title="Close find" onClick={() => panel(null)}>
        <X />
      </IconButton>
    </div>
  )
}

function Browser() {
  const [state, setState] = useState<State>()
  const [index, setIndex] = useState(0)
  const [message, setMessage] = useState('')
  useEffect(() => {
    setMessage('')
  }, [state?.space, state?.active])
  useEffect(() => {
    const stop = window.elysium.onState((next) =>
      setState((previous) => {
        if (!next.reuseBookmarks || previous?.space !== next.space || previous.panel !== next.panel)
          return next
        const { bookmarks, bookmarkFolders } = previous.prefs
        return { ...next, prefs: { ...next.prefs, bookmarks, bookmarkFolders } }
      }),
    )
    let timer: ReturnType<typeof setTimeout>
    const signals = window.elysium.onSignal((event) => {
      if (event.type !== 'message') return
      setMessage(event.text)
      clearTimeout(timer)
      timer = setTimeout(() => setMessage(''), 3500)
    })
    void window.elysium.state().then(setState)
    return () => {
      stop()
      signals()
      clearTimeout(timer)
    }
  }, [])
  if (!state) return null
  const tab = state.tabs.find((item) => item.id === state.active)!
  const covered = state.panel && state.panel !== 'find'
  const split = state.split?.ids.includes(tab.id) ? state.split : null
  return (
    <div className={'app' + (state.prefs.glow ? ' glow' : '')} data-theme={state.prefs.theme}>
      <TabStrip state={state} />
      <Address key={state.space} tab={tab} state={state} />
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
      <div className="surface">
        {state.panel === 'find' && <Find matches={state.matches} />}
        {split && !covered && <SplitView split={split} state={state} />}
        {!split && !tab.url && !covered && (
          <Home
            state={state}
            privateMode={state.space === 'private'}
            key={tab.id}
            prefs={state.prefs}
            shortcut={(id) => {
              setIndex(id)
              panel('shortcut')
            }}
          />
        )}
        {!split && tab.error && !covered && (
          <div className="error">
            <TriangleAlert />
            <h2>Couldn’t load this page</h2>
            <p>{tab.error}</p>
            <button className="primary" onClick={() => send({ type: 'reload' })}>
              Try again
            </button>
          </div>
        )}
        {covered && <Panels key={state.space + state.panel!} state={state} tab={tab} index={index} />}
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Browser />)
