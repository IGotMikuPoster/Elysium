import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Bookmark,
  BookOpen,
  Check,
  CaseSensitive,
  Files,
  ChevronDown,
  ChevronUp,
  Clock3,
  VenetianMask,
  Ellipsis,
  House,
  LockKeyhole,
  Link2,
  Menu,
  Plus,
  RotateCw,
  Search,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  Star,
  TriangleAlert,
  X,
} from 'lucide-react'
import { splitToolbar } from './toolbar-model.ts'
import { BookmarkBar } from './bookmark-bar.tsx'
import { ToolbarButtons } from './toolbar-buttons.tsx'
import { ariaShortcut, toolTitle } from './toolbar-items.tsx'
import { PickerBar } from './hidden-panel.tsx'
import { PeekPanel } from './peek-panel.tsx'
import { LinkTarget } from './link-target.tsx'
import { NavigationButton } from './navigation-button.tsx'
import { FullscreenBar } from './fullscreen-bar.tsx'
import { themeProps } from './theme-style.tsx'
import { builtins, engineFor } from './search-engines.ts'
import { cleanLink, type Preferences, type State, type Tab } from './shared.ts'
import { EngineIcon, IconButton, Mark, SiteIcon, SiteIcons, panel, send } from './common.tsx'
import { SplitView } from './split.tsx'
import { TabStrip } from './tab-strip.tsx'
import { TabRail } from './tab-rail.tsx'
import { railLayout } from './workspace.ts'
import { Omnibox } from './omnibox.tsx'
import { WallpaperLayer } from './wallpaper-panel.tsx'
import { RecoveryPanel } from './recovery-panel.tsx'
import { Panels } from './panels.tsx'

function Address({ tab, state, tools }: { tab: Tab; state: State; tools: ReturnType<typeof splitToolbar> }) {
  const input = useRef<HTMLInputElement>(null)
  const [addressTarget, setAddressTarget] = useState<number>()
  const failed = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    // Restore page shortcuts after a successful retry, but leave a focused
    // address field or any other browser control in the user's hands.
    if (
      failed.current === tab.id &&
      !tab.error &&
      tab.url &&
      !state.panel &&
      document.activeElement === document.body
    )
      send({ type: 'focusPage', id: tab.id })
    failed.current = tab.error && !state.panel ? tab.id : undefined
  }, [tab.id, tab.error, tab.url, state.panel])
  useLayoutEffect(() => {
    if (addressTarget === undefined) return
    // React can still be rendering the newly selected pane when the request
    // arrives. Focus only the matching input after that render commits.
    if (!state.panel && addressTarget === tab.id) {
      input.current?.focus()
      input.current?.select()
    }
    setAddressTarget(undefined)
  }, [addressTarget, tab.id, state.panel])
  const blocking =
    state.prefs.adBlock && (!tab.url || !state.prefs.allowedSites.includes(new URL(tab.url).hostname))
  const starred = state.starred
  useEffect(
    () =>
      window.elysium.onSignal((signal) => {
        if (signal.type === 'location') setAddressTarget(signal.tab)
      }),
    [],
  )
  return (
    <div
      className="toolbar"
      onContextMenu={(event) => {
        if ((event.target as Element).closest('.address')) return
        event.preventDefault()
        panel('toolbar')
      }}
    >
      <NavigationButton direction="back" tab={tab} />
      <NavigationButton direction="forward" tab={tab} />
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
        ) : (
          <IconButton
            title={toolTitle(state.prefs.hotkeys, 'sites')}
            className="site-trigger"
            aria-pressed={state.panel === 'sites'}
            onClick={() => panel(state.panel === 'sites' ? null : 'sites')}
          >
            {tab.url.startsWith('https:') && !tab.error ? (
              <LockKeyhole />
            ) : (
              <TriangleAlert className="warning" />
            )}
          </IconButton>
        )}
        <Omnibox key={tab.id} field={input} state={state} />
        <LinkTarget tab={tab} state={state} />
        {!tools.visible.includes('copyLink') && !tab.error && !!cleanLink(tab.url)?.removed && (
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
            title={toolTitle(
              state.prefs.hotkeys,
              'reader',
              state.panel === 'reader' ? 'Exit reader' : undefined,
            )}
            className={'read-icon' + (state.panel === 'reader' ? ' reading' : '')}
            onClick={() => panel(state.panel === 'reader' ? null : 'reader')}
          >
            <BookOpen />
          </IconButton>
        )}
        {(tab.temporaryZoom || tab.zoom !== 100) && tab.url && (
          <button
            className="reset-zoom"
            type="button"
            title={tab.temporaryZoom ? 'Reset tab zoom (Ctrl + 0)' : 'Change saved zoom'}
            onClick={() => (tab.temporaryZoom ? send({ type: 'zoom', id: 0 }) : panel('sites'))}
          >
            {tab.zoom}%
          </button>
        )}
        <IconButton
          title={toolTitle(state.prefs.hotkeys, 'blocker')}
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
      <ToolbarButtons state={state} tab={tab} {...tools} />
      <IconButton
        title="Menu"
        aria-keyshortcuts="Alt+F"
        aria-expanded={state.panel === 'menu'}
        onClick={() => panel(state.panel === 'menu' ? null : 'menu')}
      >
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
  const menu = useRef<HTMLDivElement>(null)
  const provider = engineFor(prefs.engine, prefs.customEngines)
  useLayoutEffect(() => {
    const box = menu.current
    const anchor = box?.parentElement
    if (!box || !anchor || !open) return
    const size = () => {
      const { top, bottom } = anchor.getBoundingClientRect()
      const below = window.innerHeight - bottom
      const above = below < 220 && top > below
      box.classList.toggle('above', above)
      box.style.maxHeight = Math.max(100, (above ? top : below) - 25) + 'px'
    }
    size()
    const active = box.querySelector<HTMLButtonElement>('[aria-pressed=true]')
    if (active) box.scrollTop = Math.max(0, active.offsetTop - box.clientHeight + active.offsetHeight + 8)
    window.addEventListener('resize', size)
    return () => window.removeEventListener('resize', size)
  }, [open])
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
  const wallpaper = privateMode ? undefined : state.wallpaper
  return (
    <main
      hidden={state.panel === 'engines' || state.panel === 'switcher'}
      inert={state.panel === 'bar' || state.panel === 'trail'}
      className={wallpaper ? 'home has-wallpaper' : 'home'}
      data-align={wallpaper?.settings.align}
    >
      {wallpaper && <WallpaperLayer image={wallpaper} key={wallpaper.token} />}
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
            <button
              type="button"
              title={
                provider
                  ? 'Search with ' + provider.name + ' · ' + new URL(provider.template).host
                  : 'Search engine'
              }
              aria-label="Search engine"
              aria-description={provider?.name}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <EngineIcon engine={prefs.engine} />
              <ChevronDown />
            </button>
            {open && (
              <div className="dropdown" ref={menu}>
                <button
                  type="button"
                  className="engine-manage"
                  onClick={() => {
                    setOpen(false)
                    panel('engines')
                  }}
                >
                  <SlidersHorizontal />
                  Manage search engines
                </button>
                {[...builtins, ...prefs.customEngines].map(({ id, name, alias, template }) => (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={id === prefs.engine}
                    aria-label={name}
                    title={new URL(template).origin}
                    onClick={() => {
                      send({ type: 'pref', key: 'engine', value: id })
                      setOpen(false)
                      search.current?.focus()
                    }}
                  >
                    <EngineIcon engine={id} />
                    <span>{name}</span>
                    {id === prefs.engine && <Check />}
                    <small>{alias}</small>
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

function Find({ state }: { state: State }) {
  const input = useRef<HTMLInputElement>(null)
  const acrossShortcut = ariaShortcut(state.prefs.hotkeys, 'across')
  const [value, setValue] = useState(state.find?.query ?? '')
  const [matchCase, setMatchCase] = useState(state.find?.matchCase ?? false)
  const find = (next: boolean) => send({ type: 'find', value, next, matchCase })
  useEffect(
    () =>
      window.elysium.onSignal((signal) => {
        if (signal.type === 'focusFind') {
          input.current?.focus()
          input.current?.select()
        }
      }),
    [],
  )
  return (
    <div className="find" role="search" aria-label="Page text">
      <div className="find-field">
        <Search />
        <input
          autoFocus
          ref={input}
          aria-label="Find in page"
          placeholder="Find in page"
          maxLength={4096}
          spellCheck={false}
          autoComplete="off"
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            send({ type: 'find', value: event.target.value, matchCase })
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) find(!event.shiftKey)
          }}
        />
        <small role="status">{state.matches}</small>
        <IconButton
          title="Match case"
          aria-pressed={matchCase}
          onClick={() => {
            setMatchCase(!matchCase)
            send({ type: 'find', value, matchCase: !matchCase })
            input.current?.focus()
          }}
        >
          <CaseSensitive />
        </IconButton>
      </div>
      <IconButton title="Previous" aria-keyshortcuts="Shift+F3" disabled={!value} onClick={() => find(false)}>
        <ChevronUp />
      </IconButton>
      <IconButton title="Next" aria-keyshortcuts="F3" disabled={!value} onClick={() => find(true)}>
        <ChevronDown />
      </IconButton>
      <button
        type="button"
        className="find-across"
        title="Find across tabs"
        aria-keyshortcuts={acrossShortcut === 'Control+Shift+G' ? undefined : acrossShortcut}
        onClick={() => panel('across')}
      >
        <Files /> Find across tabs
      </button>
      <IconButton title="Close find" onClick={() => panel(null)}>
        <X />
      </IconButton>
    </div>
  )
}

function Browser() {
  const [state, setState] = useState<State>()
  const [focusFilter, setFocusFilter] = useState(false)
  useLayoutEffect(() => {
    if (!focusFilter) return
    const input = document.querySelector<HTMLInputElement>('.rail-filter input, .tg-search input')
    if (!input) return
    input.focus()
    input.select()
    setFocusFilter(false)
  }, [focusFilter, state])
  const [width, setWidth] = useState(window.innerWidth)
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', resize)
    resize()
    return () => window.removeEventListener('resize', resize)
  }, [])
  const [index, setIndex] = useState(0)
  const [message, setMessage] = useState('')
  useEffect(() => {
    setMessage('')
  }, [state?.space, state?.active])
  useEffect(() => {
    const stop = window.elysium.onState((next) =>
      setState((previous) => {
        if (previous?.space !== next.space || previous.panel !== next.panel) return next
        const history = next.reuseHistory ? previous.history : next.history
        if (!next.reuseBookmarks) return next.reuseHistory ? { ...next, history } : next
        const { bookmarks, bookmarkFolders } = previous.prefs
        return { ...next, history, prefs: { ...next.prefs, bookmarks, bookmarkFolders } }
      }),
    )
    let timer: ReturnType<typeof setTimeout>
    const signals = window.elysium.onSignal((event) => {
      if (event.type === 'filterTabs') setFocusFilter(true)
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
  const covered = state.panel && state.panel !== 'find' && state.panel !== 'picker'
  const split = !state.fullscreen && state.split?.ids.includes(tab.id) ? state.split : null
  const layout = state.prefs.tabLayout
  const tools = splitToolbar(state.prefs.toolbar, width)
  const rail = railLayout(width, layout)
  const showRail = layout.vertical && !covered && !state.fullscreen
  return (
    <SiteIcons state={state}>
      <div
        className={'app' + (state.prefs.glow ? ' glow' : '')}
        data-fullscreen={state.fullscreen?.kind}
        {...themeProps(state.prefs.theme, state.customThemes)}
      >
        <TabStrip key={'tabs-' + state.space} state={state} />
        {state.peek ? (
          <PeekPanel state={state} />
        ) : (
          <>
            {state.picker ? (
              <PickerBar state={state} key={state.picker.id} />
            ) : (
              <Address tools={tools} key={'address-' + state.space} tab={tab} state={state} />
            )}
            {state.bar && <BookmarkBar key={state.space} tab={tab} state={state} />}
            {message && !state.fullscreen && (
              <div className="toast" role="status">
                {message}
              </div>
            )}
            <div className="workspace" data-side={showRail ? layout.side : undefined}>
              {showRail && (
                <TabRail key={'rail-' + state.space} state={state} width={rail.width} max={rail.max} />
              )}
              <div className="surface">
                {state.panel === 'find' && <Find state={state} key={state.active} />}
                {split && !covered && <SplitView width={rail.content} split={split} state={state} />}
                {!split &&
                  !tab.url &&
                  (!covered ||
                    state.panel === 'engines' ||
                    state.panel === 'switcher' ||
                    state.panel === 'bar' ||
                    state.panel === 'trail') && (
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
                {!split && tab.error && !covered && <RecoveryPanel tab={tab} />}
                {covered && (
                  <Panels
                    overflow={tools.overflow}
                    key={state.space + state.panel!}
                    state={state}
                    tab={tab}
                    index={index}
                  />
                )}
              </div>
            </div>
            <FullscreenBar state={state} message={message} />
          </>
        )}
      </div>
    </SiteIcons>
  )
}

createRoot(document.getElementById('root')!).render(<Browser />)
