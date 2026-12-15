import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  ArrowRight,
  ArrowDownToLine,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  Copy,
  Ellipsis,
  History,
  House,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Menu,
  Minus,
  Plus,
  RotateCw,
  Search,
  SlidersHorizontal,
  Square,
  Star,
  TriangleAlert,
  X,
} from 'lucide-react'
import { engines, type Engine, type Preferences, type State, type Tab } from './shared.ts'
import { EngineIcon, IconButton, Mark, SiteIcon, panel, send } from './common.tsx'
import { Panels } from './panels.tsx'

function TabStrip({ state }: { state: State }) {
  const selected = useRef<HTMLDivElement>(null)
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [state.active])
  return (
    <div
      className="titlebar"
      onDoubleClick={(event) => {
        if (event.target === event.currentTarget) send({ type: 'maximize' })
      }}
    >
      <button
        className="emblem"
        title="Open tabs (Ctrl + Space)"
        aria-label="Open tabs"
        onClick={() => panel('tabs')}
      >
        <Mark />
      </button>
      <div
        className="tabstrip"
        onWheel={(event) => {
          event.currentTarget.scrollLeft += event.deltaY
        }}
      >
        {state.tabs.map((tab) => (
          <div
            key={tab.id}
            className={'tab ' + (tab.id === state.active ? 'selected' : '')}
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
              {tab.loading ? <LoaderCircle className="spin" /> : <SiteIcon url={tab.url} />}
              <span>{tab.title}</span>
            </button>
            <IconButton title="Close tab" onClick={() => send({ type: 'close', id: tab.id })}>
              <X />
            </IconButton>
          </div>
        ))}
      </div>
      <IconButton title="New tab (Ctrl + T)" onClick={() => send({ type: 'new' })}>
        <Plus />
      </IconButton>
      <div className="spacer drag" />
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
  const [value, setValue] = useState(tab.url)
  const input = useRef<HTMLInputElement>(null)
  const starred = state.prefs.bookmarks.some((item) => item.url === tab.url)
  useEffect(() => {
    setValue(tab.url)
  }, [tab.url, tab.id])
  useEffect(
    () =>
      window.elysium.onSignal((signal) => {
        if (signal.type === 'location') {
          input.current?.focus()
          input.current?.select()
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
      <form
        className="address"
        onSubmit={(event) => {
          event.preventDefault()
          if (value.trim()) {
            input.current?.blur()
            send({ type: 'navigate', value })
          }
        }}
      >
        {!tab.url ? (
          <Search />
        ) : tab.url.startsWith('https:') && !tab.error ? (
          <LockKeyhole />
        ) : (
          <TriangleAlert className="warning" />
        )}
        <input
          ref={input}
          aria-label="Address bar"
          placeholder="Search or enter an address"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={() => setValue(tab.url)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              input.current?.blur()
              send({ type: 'focusPage' })
            }
          }}
        />
        {tab.zoom !== 100 && tab.url && (
          <button className="reset-zoom" type="button" onClick={() => send({ type: 'zoom', id: 0 })}>
            {tab.zoom}%
          </button>
        )}
        <IconButton
          title={starred ? 'Remove bookmark' : 'Bookmark page (Ctrl + D)'}
          onClick={() => send({ type: 'bookmark' })}
        >
          <Star className={starred ? 'starred' : ''} />
        </IconButton>
      </form>
      <IconButton title="Passwords (Ctrl + Shift + P)" onClick={() => panel('vault')}>
        <KeyRound />
      </IconButton>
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

function Home({ prefs, shortcut }: { prefs: Preferences; shortcut: (index: number) => void }) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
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
        <h1>
          <Mark />
          Elysium
        </h1>
        <form
          className="search"
          onSubmit={(event) => {
            event.preventDefault()
            if (value.trim()) send({ type: 'navigate', value })
          }}
        >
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
          <input
            ref={search}
            aria-label="Search the web"
            placeholder="Search the web or enter a URL"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            spellCheck={false}
            autoComplete="off"
          />
          {value ? (
            <button className="go" aria-label="Go">
              <ArrowRight />
            </button>
          ) : (
            <kbd>/</kbd>
          )}
        </form>
        {prefs.links && (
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
    const stop = window.elysium.onState(setState)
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
  return (
    <div className={'app' + (state.prefs.glow ? ' glow' : '')} data-theme={state.prefs.theme}>
      <TabStrip state={state} />
      <Address tab={tab} state={state} />
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
      <div className="surface">
        {!tab.url && !covered && (
          <Home
            key={tab.id}
            prefs={state.prefs}
            shortcut={(id) => {
              setIndex(id)
              panel('shortcut')
            }}
          />
        )}
        {tab.error && !covered && (
          <div className="error">
            <TriangleAlert />
            <h2>Couldn’t load this page</h2>
            <p>{tab.error}</p>
            <button className="primary" onClick={() => send({ type: 'reload' })}>
              Try again
            </button>
          </div>
        )}
        {state.panel === 'find' && <Find matches={state.matches} />}
        {covered && <Panels key={state.panel!} state={state} tab={tab} index={index} />}
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Browser />)
