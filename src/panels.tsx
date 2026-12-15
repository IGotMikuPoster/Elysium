import { useState } from 'react'
import {
  ArrowDownToLine,
  Bookmark,
  Check,
  Clock3,
  History,
  KeyRound,
  Layers,
  Minus,
  Palette,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { engines, siteURL, themes, type Panel, type Preferences, type State, type Tab } from './shared.ts'
import { IconButton, SiteIcon, panel, send } from './common.tsx'
import { Passwords } from './passwords.tsx'

const items = {
  tabs: ['Open tabs', Layers, 'Ctrl Space'],
  bookmarks: ['Bookmarks', Bookmark, 'Ctrl B'],
  history: ['History', History, 'Ctrl H'],
  downloads: ['Downloads', ArrowDownToLine, 'Ctrl J'],
  vault: ['Passwords', KeyRound, 'Ctrl Shift P'],
  themes: ['Customize', Palette, 'Ctrl ,'],
} as const

function Themes({ prefs }: { prefs: Preferences }) {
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
          ['clock', 'Show date and time'],
        ] as const
      ).map(([key, title]) => (
        <label key={key} className="line">
          {title}
          <input
            type="checkbox"
            role="switch"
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

function Library({ state, type }: { state: State; type: 'bookmarks' | 'history' | 'tabs' | 'downloads' }) {
  const [q, setQ] = useState('')
  const entries = type === 'tabs' ? state.tabs : type === 'bookmarks' ? state.prefs.bookmarks : state.history
  const hits = entries.filter((item) => (item.title + ' ' + item.url).toLowerCase().includes(q.toLowerCase()))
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
            {type === 'bookmarks' && (
              <IconButton
                title="Remove bookmark"
                onClick={() => send({ type: 'unbookmark', value: item.url })}
              >
                <Trash2 />
              </IconButton>
            )}
          </div>
        ))}
        {!hits.length && (
          <div className="empty">
            {type === 'history' ? <Clock3 /> : <Search />}
            {q
              ? 'No matches'
              : type === 'bookmarks'
                ? 'Press Ctrl + D to bookmark a page'
                : 'No pages visited this session'}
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

function Menu({ tab }: { tab: Tab }) {
  return (
    <section className="dialog menu" aria-label="Browser menu">
      <button onClick={() => send({ type: 'new' })}>
        <Plus />
        New tab<kbd>Ctrl T</kbd>
      </button>
      {Object.entries(items).map(([key, [title, Icon, shortcut]]) => (
        <button key={key} onClick={() => panel(key as Panel)}>
          <Icon />
          {title}
          <kbd>{shortcut}</kbd>
        </button>
      ))}
      <button onClick={() => send({ type: 'clearData' })}>
        <Trash2 />
        Clear browsing data
      </button>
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
        <Menu tab={tab} />
      ) : (
        <section role="dialog" aria-label={title} className={'dialog ' + type}>
          <header>
            <Icon />
            <h2>{title}</h2>
            <IconButton title="Close panel" onClick={() => panel(null)}>
              <X />
            </IconButton>
          </header>
          {type === 'vault' ? (
            <Passwords status={state.vault} url={tab.error ? '' : tab.url} />
          ) : type === 'themes' ? (
            <Themes prefs={state.prefs} />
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
