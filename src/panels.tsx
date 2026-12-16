import { useState } from 'react'
import {
  Archive,
  Files,
  ArrowDownToLine,
  Bookmark,
  BookOpen,
  LibraryBig,
  Check,
  Columns2,
  History,
  KeyRound,
  Layers,
  Folders,
  Maximize,
  MemoryStick,
  AudioLines,
  Orbit,
  Minus,
  Palette,
  ImagePlus,
  Pencil,
  Plus,
  Printer,
  ScanLine,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react'
import { EnginePanel } from './engine-panel.tsx'
import { Customize } from './customize.tsx'
import { siteURL, type Panel, type Preferences, type State, type Tab } from './shared.ts'
import { IconButton, SiteIcon, panel, send } from './common.tsx'
import { SitePanel } from './site-panel.tsx'
import { CapturePanel } from './capture-panel.tsx'
import { PrintPanel } from './print-panel.tsx'
import { MemoryPanel } from './memory-panel.tsx'
import { HistoryPanel } from './history-panel.tsx'
import { Downloads } from './downloads.tsx'
import { GroupPanel } from './group-panel.tsx'
import { Bookmarks } from './bookmarks.tsx'
import { ReaderPanel } from './reader.tsx'
import { MediaPanel } from './media-panel.tsx'
import { AcrossPanel } from './across-panel.tsx'
import { WallpaperPanel } from './wallpaper-panel.tsx'
import { SavedPanel } from './saved-panel.tsx'
import { Spaces } from './spaces.tsx'
import { Commands } from './commands.tsx'
import { SplitPicker } from './split.tsx'
import { TabCanvas } from './canvas.tsx'
import { Passwords } from './passwords.tsx'

const items = {
  spaces: ['Spaces', Orbit, 'Ctrl Shift E'],
  saved: ['Saved sessions', Archive, 'Ctrl Shift O'],
  tabs: ['Tab canvas', Layers, 'Ctrl Space'],
  across: ['Find across tabs', Files, 'Ctrl Shift F'],
  groups: ['Tab groups', Folders, 'Ctrl Shift G'],
  media: ['Media controls', AudioLines, 'Ctrl Shift I'],
  memory: ['Memory saver', MemoryStick, 'Ctrl Shift U'],
  split: ['Split view', Columns2, 'Ctrl Shift S'],
  capture: ['Page capture', ScanLine, 'Ctrl Shift X'],
  print: ['Print', Printer, 'Ctrl P'],
  reader: ['Reader mode', BookOpen, 'F9'],
  readingList: ['Reading list', LibraryBig, 'Ctrl Shift L'],
  bookmarks: ['Bookmarks', Bookmark, 'Ctrl B'],
  history: ['History', History, 'Ctrl H'],
  downloads: ['Downloads', ArrowDownToLine, 'Ctrl J'],
  sites: ['Site controls', SlidersHorizontal, 'Ctrl Shift Y'],
  blocker: ['Ad blocker', ShieldCheck, ''],
  vault: ['Passwords', KeyRound, 'Ctrl Shift P'],
  wallpaper: ['New tab background', ImagePlus, ''],
  engines: ['Search engines', Search, ''],
  themes: ['Customize', Palette, 'Ctrl ,'],
} as const

function Blocker({ state, tab }: { state: State; tab: Tab }) {
  const { protection, prefs } = state
  const host = tab.url && new URL(tab.url).hostname
  const enabled = prefs.adBlock && !prefs.allowedSites.includes(host)
  const { rules } = protection
  return (
    <div className="stack protection">
      <div className="totals">
        <div>
          <strong>{protection.blocked.toLocaleString()}</strong>
          <small>Blocked on this page</small>
        </div>
        <div>
          <strong>{protection.total.toLocaleString()}</strong>
          <small>Blocked this session</small>
        </div>
      </div>
      <label className="line">
        Block ads and trackers
        <input
          role="switch"
          type="checkbox"
          checked={prefs.adBlock}
          onChange={() => send({ type: 'pref', key: 'adBlock', value: !prefs.adBlock })}
        />
      </label>
      {host && (
        <label className="line">
          {' '}
          <span>
            Block on <bdi>{host}</bdi>
          </span>
          <input
            role="switch"
            type="checkbox"
            disabled={!prefs.adBlock}
            checked={enabled}
            onChange={() => send({ type: 'siteRule', host, allow: enabled })}
          />
        </label>
      )}
      <p className="small muted">
        Changes apply to new requests. Reload to refresh content already on the page.
      </p>
      {host && (
        <button className="secondary" disabled={tab.loading} onClick={() => send({ type: 'reload' })}>
          <RotateCw />
          Reload tab
        </button>
      )}
      {protection.hosts.length > 0 && (
        <div>
          <strong>Blocked requests by host</strong>
          {protection.hosts.map(([domain, count]) => (
            <div className="domain" key={domain}>
              <bdi>{domain}</bdi>
              <small>{count}</small>
            </div>
          ))}
        </div>
      )}
      {prefs.allowedSites.length > 0 && (
        <details>
          <summary>Site exceptions ({prefs.allowedSites.length})</summary>
          {prefs.allowedSites.map((domain) => (
            <div className="domain" key={domain}>
              <bdi>{domain}</bdi>
              <IconButton
                title={'Remove exception for ' + domain}
                onClick={() => send({ type: 'siteRule', host: domain, allow: false })}
              >
                <X />
              </IconButton>
            </div>
          ))}
        </details>
      )}
      <div className="rule" />
      <p className="muted small">
        EasyList &amp; EasyPrivacy · {rules.version.slice(0, 4)}-{rules.version.slice(4, 6)}-
        {rules.version.slice(6, 8)}
        <br />
        {rules.network.toLocaleString()} network rules · {rules.cosmetic.toLocaleString()} cosmetic rules
      </p>
    </div>
  )
}

function EditShortcut({ prefs, index }: { prefs: Preferences; index: number }) {
  const link = prefs.shortcuts[index]
  const [error, setError] = useState('')
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const url = siteURL(String(data.get('url')))
        const title = String(data.get('title')).trim()
        if (!url || !title) return setError('Enter a name and a valid website address.')
        send({ type: 'shortcut', index, link: { title, url: url.href } })
      }}
    >
      <label>
        Name
        <input name="title" autoFocus defaultValue={link?.title} maxLength={24} required />
      </label>
      <label>
        Website
        <input name="url" defaultValue={link?.url} placeholder="https://example.com" required />
      </label>
      {error && <p className="warning">{error}</p>}
      <div className="actions">
        {link && (
          <button className="danger" type="button" onClick={() => send({ type: 'shortcut', index })}>
            <Trash2 />
            Remove
          </button>
        )}
        <button className="primary">
          <Check />
          Save shortcut
        </button>
      </div>
    </form>
  )
}

function TabList({ state }: { state: State }) {
  const [q, setQ] = useState('')
  const hits = state.tabs.filter((item) => {
    const group = state.tabGroups.find((g) => g.id === item.group)?.name
    return [item.title, item.url, group].join(' ').toLowerCase().includes(q.toLowerCase())
  })
  function open(item: Tab) {
    send({ type: 'select', id: item.id })
  }
  return (
    <div className="stack">
      <input
        className="field"
        placeholder="Search tabs"
        autoFocus
        value={q}
        aria-label="Search tabs"
        onChange={(event) => setQ(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && hits[0]) open(hits[0])
        }}
      />
      <div className="results">
        {hits.map((item) => (
          <div key={item.id} className="line row">
            <button className="list-link" onClick={() => open(item)}>
              <SiteIcon url={item.url} />
              <span className="grow">
                <strong>{item.title}</strong>
                <small>{item.url}</small>
              </span>
            </button>
            {item.id === state.active && <Check />}
            <IconButton title="Close tab" onClick={() => send({ type: 'close', id: item.id })}>
              <X />
            </IconButton>
          </div>
        ))}
        {!hits.length && (
          <div className="empty">
            <Search />
            No matches
          </div>
        )}
      </div>
      <button className="secondary" onClick={() => send({ type: 'new' })}>
        <Plus />
        New tab
      </button>
    </div>
  )
}

function Menu({ tab, paired, privateMode }: { tab: Tab; paired: boolean; privateMode: boolean }) {
  return (
    <section className="dialog menu" aria-label="Browser menu">
      <button onClick={() => send({ type: 'new' })}>
        <Plus />
        New tab<kbd>Ctrl T</kbd>
      </button>
      <button aria-label="Full screen" aria-keyshortcuts="F11" onClick={() => send({ type: 'fullscreen' })}>
        <Maximize />
        Full screen<kbd>F11</kbd>
      </button>
      {Object.entries(items)
        .filter(
          ([key]) =>
            (!privateMode || !['vault', 'readingList', 'saved', 'wallpaper'].includes(key)) &&
            (!['reader', 'print', 'capture'].includes(key) || (tab.url && !tab.error)),
        )
        .map(([key, [title, Icon, shortcut]]) => (
          <button
            key={key}
            onClick={() => (key === 'split' ? send({ type: 'toggleSplit' }) : panel(key as Panel))}
          >
            <Icon />
            {key === 'split' && paired ? 'Exit split view' : title}
            <kbd>{shortcut}</kbd>
          </button>
        ))}
      {privateMode ? (
        <button onClick={() => send({ type: 'endPrivate' })}>
          <X />
          End Private
        </button>
      ) : (
        <button onClick={() => send({ type: 'clearData' })}>
          <Trash2 />
          Clear browsing data
        </button>
      )}
      {tab.url && !tab.error && (
        <>
          <button onClick={() => panel('find')}>
            <Search />
            Find in page<kbd>Ctrl F</kbd>
          </button>
          <div className="rule" />
          <div className="line zoom">
            Zoom
            <div className="spacer" />
            <IconButton title="Zoom out" onClick={() => send({ type: 'zoom', id: -1 })}>
              <Minus />
            </IconButton>
            <button onClick={() => send({ type: 'zoom', id: 0 })}>{tab.zoom}%</button>
            <IconButton title="Zoom in" onClick={() => send({ type: 'zoom', id: 1 })}>
              <Plus />
            </IconButton>
          </div>
        </>
      )}
    </section>
  )
}

export function Panels({ state, tab, index }: { state: State; tab: Tab; index: number }) {
  const type = state.panel
  if (!type || type === 'find') return null
  if (type === 'reader' || type === 'readingList') return <ReaderPanel state={state} />
  if (type === 'groups') return <GroupPanel state={state} />
  if (type === 'bookmarks') return <Bookmarks state={state} />
  if (type === 'sites') return <SitePanel state={state} key={state.siteId} />
  if (type === 'across') return state.across ? <AcrossPanel state={state} key={state.across.id} /> : null
  if (type === 'saved') return <SavedPanel state={state} key={state.savedId} />
  if (type === 'capture') return <CapturePanel state={state} key={state.captureId} />
  if (type === 'print') return <PrintPanel state={state} key={state.printId} />
  if (type === 'media') return <MediaPanel state={state} key={state.mediaId} />
  if (type === 'memory') return <MemoryPanel state={state} />
  if (type === 'history') return <HistoryPanel state={state} />
  if (type === 'wallpaper') return <WallpaperPanel state={state} key={state.wallpaperId} />
  if (type === 'engines') return <EnginePanel key={state.enginesId} state={state} />
  if (type === 'themes') return <Customize state={state} key={state.space} />
  if (type === 'downloads') return <Downloads state={state} />
  if (type === 'commands') return <Commands state={state} active={tab} items={items} />
  if (type === 'tabs') return <TabCanvas state={state} list={<TabList state={state} />} />
  const [title, Icon] =
    type === 'menu'
      ? ['', Plus]
      : type === 'shortcut'
        ? ([state.prefs.shortcuts[index] ? 'Edit shortcut' : 'Add shortcut', Pencil] as const)
        : items[type]
  return (
    <div
      className={'shade ' + (type === 'menu' ? 'is-menu' : '')}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) panel(null)
      }}
    >
      {type === 'menu' ? (
        <Menu
          privateMode={state.space === 'private'}
          tab={tab}
          paired={!!state.split?.ids.includes(tab.id)}
        />
      ) : (
        <section role="dialog" aria-label={title} className={'dialog ' + type}>
          <header>
            <Icon />
            <h2>{title}</h2>
            <IconButton title="Close panel" onClick={() => panel(null)}>
              <X />
            </IconButton>
          </header>
          {type === 'spaces' ? (
            <Spaces state={state} />
          ) : type === 'blocker' ? (
            <Blocker state={state} tab={tab} />
          ) : type === 'split' ? (
            <SplitPicker state={state} />
          ) : type === 'vault' ? (
            <Passwords status={state.vault} url={tab.error ? '' : tab.url} />
          ) : type === 'shortcut' ? (
            <EditShortcut prefs={state.prefs} index={index} />
          ) : null}
        </section>
      )}
    </div>
  )
}
