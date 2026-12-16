import { useState } from 'react'
import { SwitcherPanel } from './switcher-panel.tsx'
import { HiddenPanel } from './hidden-panel.tsx'
import { Check, EyeOff, MousePointer2, Pencil, Plus, RotateCw, Search, Trash2, X } from 'lucide-react'
import type { ToolbarItem } from './toolbar-model.ts'
import { items } from './toolbar-items.tsx'
import { BrowserMenu, OverflowMenu } from './browser-menu.tsx'
import { TrailPanel } from './trail-panel.tsx'
import { HotkeyPanel } from './hotkey-panel.tsx'
import { ToolbarPanel } from './toolbar-panel.tsx'
import { EnginePanel } from './engine-panel.tsx'
import { Customize } from './customize.tsx'
import { Settings, UpdateNotice } from './settings.tsx'
import { siteURL, type Preferences, type State, type Tab } from './shared.ts'
import { IconButton, SiteIcon, panel, send } from './common.tsx'
import { SitePanel } from './site-panel.tsx'
import { CapturePanel } from './capture-panel.tsx'
import { PrintPanel } from './print-panel.tsx'
import { CleanupPanel } from './cleanup-panel.tsx'
import { MemoryPanel } from './memory-panel.tsx'
import { HistoryPanel } from './history-panel.tsx'
import { Downloads } from './downloads.tsx'
import { GroupPanel } from './group-panel.tsx'
import { BookmarkFlyout } from './bookmark-flyout.tsx'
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
      <div className="line hide-tools">
        {host && !tab.error && (
          <button
            className="secondary"
            disabled={!enabled || tab.loading}
            title={enabled ? 'Select an element on the page' : 'Enable blocking on this site first'}
            aria-label="Hide an element"
            onClick={() => panel('picker')}
          >
            <MousePointer2 /> Hide an element
          </button>
        )}
        <button className="secondary" aria-label="Hidden elements" onClick={() => panel('hidden')}>
          <EyeOff /> Hidden elements{' '}
          {prefs.hiddenElements.length > 0 && <small>{prefs.hiddenElements.length}</small>}
        </button>
      </div>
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

export function Panels({
  state,
  tab,
  index,
  overflow,
}: {
  state: State
  tab: Tab
  index: number
  overflow: ToolbarItem[]
}) {
  const type = state.panel
  if (type === 'settings') return <Settings state={state} />
  if (type === 'update') return <UpdateNotice state={state} />
  if (!type || type === 'peek' || type === 'find' || type === 'picker') return null
  if (type === 'switcher')
    return state.switcher ? <SwitcherPanel state={state} key={state.switcher.id} /> : null
  if (type === 'hidden') return <HiddenPanel state={state} key={state.hiddenId} />
  if (type === 'trail') return state.trail ? <TrailPanel key={state.trail.id} state={state} /> : null
  if (type === 'hotkeys') return <HotkeyPanel state={state} key={state.hotkeyId} />
  if (type === 'toolbar') return <ToolbarPanel state={state} key={state.toolbarId} />
  if (type === 'overflow') return <OverflowMenu state={state} tab={tab} overflow={overflow} />
  if (type === 'reader' || type === 'readingList') return <ReaderPanel state={state} />
  if (type === 'groups') return <GroupPanel state={state} />
  if (type === 'bar') return <BookmarkFlyout state={state} tab={tab} key={state.barView} />
  if (type === 'bookmarks') return <Bookmarks state={state} />
  if (type === 'sites') return <SitePanel state={state} key={state.siteId} />
  if (type === 'across') return state.across ? <AcrossPanel state={state} key={state.across.id} /> : null
  if (type === 'saved') return <SavedPanel state={state} key={state.savedId} />
  if (type === 'capture') return <CapturePanel state={state} key={state.captureId} />
  if (type === 'print') return <PrintPanel state={state} key={state.printId} />
  if (type === 'media') return <MediaPanel state={state} key={state.mediaId} />
  if (type === 'cleanup') return state.cleanup ? <CleanupPanel key={state.cleanup.id} state={state} /> : null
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
        <BrowserMenu state={state} tab={tab} key={state.toolbarId} />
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
