import { useState } from 'react'
import {
  ArrowDownToLine,
  Bookmark,
  BookOpen,
  LibraryBig,
  Check,
  Clock3,
  Columns2,
  History,
  KeyRound,
  Layers,
  Folders,
  Orbit,
  Minus,
  Palette,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react'
import { engines, siteURL, themes, type Panel, type Preferences, type State, type Tab } from './shared.ts'
import { IconButton, SiteIcon, panel, send } from './common.tsx'
import { GroupPanel } from './group-panel.tsx'
import { Bookmarks } from './bookmarks.tsx'
import { ReaderPanel } from './reader.tsx'
import { Spaces } from './spaces.tsx'
import { Commands } from './commands.tsx'
import { SplitPicker } from './split.tsx'
import { TabCanvas } from './canvas.tsx'
import { Passwords } from './passwords.tsx'

const items = {
  spaces: ['Spaces', Orbit, 'Ctrl Shift E'],
  tabs: ['Tab canvas', Layers, 'Ctrl Space'],
  groups: ['Tab groups', Folders, 'Ctrl Shift G'],
  split: ['Split view', Columns2, 'Ctrl Shift S'],
  reader: ['Reader mode', BookOpen, 'F9'],
  readingList: ['Reading list', LibraryBig, 'Ctrl Shift L'],
  bookmarks: ['Bookmarks', Bookmark, 'Ctrl B'],
  history: ['History', History, 'Ctrl H'],
  downloads: ['Downloads', ArrowDownToLine, 'Ctrl J'],
  blocker: ['Ad blocker', ShieldCheck, ''],
  vault: ['Passwords', KeyRound, 'Ctrl Shift P'],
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

function Themes({ prefs, space }: { prefs: Preferences; space: string }) {
  const layout = prefs.tabLayout
  return (
    <div className="stack">
      <strong>Color theme</strong>
      <div className="theme-grid">
        {themes.map((theme) => (
          <button
            key={theme}
            data-theme={theme}
            aria-pressed={theme === prefs.theme}
            onClick={() => send({ type: 'pref', key: 'theme', value: theme })}
          >
            <span>{theme === prefs.theme && <Check />}</span>
            {theme}
          </button>
        ))}
      </div>
      <div className="rule" />
      <label className="line">
        Tab layout
        <select
          aria-label="Tab layout"
          value={layout.vertical ? layout.side : 'top'}
          onChange={(event) => {
            const side = event.target.value
            send({
              type: 'tabLayout',
              space,
              value: {
                ...layout,
                side: side === 'left' || side === 'right' ? side : layout.side,
                vertical: side !== 'top',
              },
            })
          }}
        >
          <option value="top">Horizontal</option>
          <option value="left">Vertical left</option>
          <option value="right">Vertical right</option>
        </select>
      </label>
      {layout.vertical && (
        <label className="line">
          Compact sidebar
          <input
            type="checkbox"
            role="switch"
            checked={layout.compact}
            onChange={() => send({ type: 'compactTabs' })}
          />
        </label>
      )}
      <label className="line">
        Search engine
        <select
          value={prefs.engine}
          onChange={(event) => send({ type: 'pref', key: 'engine', value: event.target.value })}
        >
          {Object.keys(engines).map((engine) => (
            <option key={engine}>{engine}</option>
          ))}
        </select>
      </label>
      {(
        [
          ['glow', 'Background glow'],
          ['links', 'Show shortcuts'],
          ['favoriteShortcuts', 'Use favorites as shortcuts'],
          ['clock', 'Show date and time'],
        ] as const
      ).map(([key, title]) => (
        <label key={key} className="line">
          {title}
          <input
            type="checkbox"
            role="switch"
            disabled={key === 'favoriteShortcuts' && !prefs.links}
            checked={prefs[key]}
            onChange={(event) => send({ type: 'pref', key, value: event.target.checked })}
          />
        </label>
      ))}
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

export function Library({ state, type }: { state: State; type: 'history' | 'tabs' | 'downloads' }) {
  const [q, setQ] = useState('')
  const entries = type === 'tabs' ? state.tabs : state.history
  const hits = entries.filter((item) => {
    const group = 'group' in item ? state.tabGroups.find((g) => g.id === item.group)?.name : ''
    return [item.title, item.url, group].join(' ').toLowerCase().includes(q.toLowerCase())
  })
  function open(item: (typeof entries)[number]) {
    if ('id' in item) send({ type: 'select', id: Number(item.id) })
    else send({ type: 'navigate', value: item.url })
  }
  if (type === 'downloads')
    return (
      <div className="stack">
        <div className="results">
          {state.downloads.map((item) => (
            <div key={item.id} className="line entry">
              <ArrowDownToLine />
              <div className="grow">
                <strong>{item.file}</strong>
                <small>{item.state === 'progressing' ? item.progress + '%' : item.state}</small>
              </div>
              {item.state === 'progressing' && (
                <IconButton
                  title="Cancel download"
                  onClick={() => send({ type: 'cancelDownload', value: item.id })}
                >
                  <X />
                </IconButton>
              )}
            </div>
          ))}
          {!state.downloads.length && (
            <div className="empty">
              <ArrowDownToLine />
              No downloads this session
            </div>
          )}
        </div>
        {!!state.downloads.length && (
          <button className="secondary" onClick={() => send({ type: 'clearDownloads' })}>
            Clear finished downloads
          </button>
        )}
      </div>
    )

  return (
    <div className="stack">
      <input
        className="field"
        placeholder={'Search ' + type}
        autoFocus
        value={q}
        aria-label={'Search ' + type}
        onChange={(event) => setQ(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && hits[0]) open(hits[0])
        }}
      />
      <div className="results">
        {hits.map((item) => (
          <div key={'id' in item ? Number(item.id) : item.url} className="line row">
            <button className="list-link" onClick={() => open(item)}>
              <SiteIcon url={item.url} />
              <span className="grow">
                <strong>{item.title}</strong>
                <small>{item.url}</small>
              </span>
            </button>
            {'id' in item && item.id === state.active && <Check />}
            {'id' in item && (
              <IconButton title="Close tab" onClick={() => send({ type: 'close', id: Number(item.id) })}>
                <X />
              </IconButton>
            )}
          </div>
        ))}
        {!hits.length && (
          <div className="empty">
            {type === 'history' ? <Clock3 /> : <Search />}
            {q ? 'No matches' : 'No pages visited this session'}
          </div>
        )}
      </div>
      {type === 'history' && entries.length > 0 && (
        <button className="secondary" onClick={() => send({ type: 'clearHistory' })}>
          Clear session list
        </button>
      )}
      {type === 'tabs' && (
        <button className="secondary" onClick={() => send({ type: 'new' })}>
          <Plus />
          New tab
        </button>
      )}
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
      {Object.entries(items)
        .filter(
          ([key]) =>
            (!privateMode || !['vault', 'readingList'].includes(key)) &&
            (key !== 'reader' || (tab.url && !tab.error)),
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
  if (type === 'commands') return <Commands state={state} active={tab} items={items} />
  if (type === 'tabs') return <TabCanvas state={state} list={<Library state={state} type="tabs" />} />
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
          ) : type === 'themes' ? (
            <Themes prefs={state.prefs} space={state.space} />
          ) : type === 'shortcut' ? (
            <EditShortcut prefs={state.prefs} index={index} />
          ) : (
            <Library state={state} type={type} />
          )}
        </section>
      )}
    </div>
  )
}
