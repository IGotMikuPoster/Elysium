import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  ChevronRight,
  Coffee,
  Globe2,
  Info,
  Palette,
  PauseCircle,
  RotateCcw,
  Search,
  Shield,
  SlidersHorizontal,
  VenetianMask,
  VolumeX,
  X,
  ZoomIn,
  type LucideIcon,
} from 'lucide-react'
import { IconButton, SiteIcon, panel } from './common.tsx'
import { BadgeEditor } from './badge-editor.tsx'
import { webURL, type State, type Tab } from './shared.ts'
import { siteHost, zoomLevels, type SiteRequest, type SiteRule } from './site-model.ts'

const batch = 80

function summary(rule: SiteRule | undefined, allowed: boolean) {
  return (
    [
      rule?.badge && 'Custom icon',
      rule?.zoom && rule.zoom + '%',
      rule?.muted && 'Muted',
      rule?.motion && 'Reduced motion',
      rule?.awake && 'Keep awake',
      allowed && 'Ads allowed',
    ]
      .filter(Boolean)
      .join(' · ') || 'Using defaults'
  )
}

function ZoomOptions() {
  return zoomLevels.map((level) => (
    <option key={level} value={level}>
      {level}%
    </option>
  ))
}

function SiteSwitch({
  icon: Icon,
  label,
  description,
  checked,
  onChange,
}: {
  icon: LucideIcon
  label: string
  description: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <label className="site-setting">
      <Icon />
      <span>
        <strong>{label}</strong>
        <small>{description}</small>
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        aria-description={description}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  )
}

function ResetSite({ host, close, reset }: { host: string; close: () => void; reset: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="bm-dialog site-confirm"
      aria-labelledby="site-confirm-title"
      aria-describedby="site-confirm-detail"
      onCancel={close}
    >
      <h2 id="site-confirm-title">Reset site settings?</h2>
      <p id="site-confirm-detail">
        <bdi>{host}</bdi> will use the default settings again. This also removes any custom icon and ad
        blocker exception. Cookies and site data will stay in place.
      </p>
      <div className="line">
        <button className="secondary" onClick={close}>
          Cancel
        </button>
        <button className="danger" onClick={reset}>
          Confirm reset
        </button>
      </div>
    </dialog>
  )
}

function SiteSettings({
  host,
  rule,
  tab,
  state,
  edit,
  customize,
  reset,
}: {
  host: string
  rule?: SiteRule
  tab?: Tab
  state: State
  edit: (request: SiteRequest) => void
  customize: () => void
  reset: () => void
}) {
  const { prefs, protection } = state
  const allowed = prefs.allowedSites.includes(host)
  const url = tab && webURL(tab.url)
  const blocked = protection.blocked.toLocaleString()
  const set = (key: 'muted' | 'motion' | 'awake' | 'allow', value: boolean) =>
    edit({ type: 'set', host, key, value })
  return (
    <div className="site-settings">
      <div className="site-identity">
        <span className="site-mark">
          <SiteIcon url={url?.href ?? 'https://' + host} tab={tab?.id} />
        </span>
        <div>
          <h3>
            <bdi>{host}</bdi>
          </h3>
          {url ? (
            <small>
              <span className={url.protocol === 'https:' ? 'site-protocol' : 'site-protocol warning'}>
                {url.protocol === 'https:' ? 'HTTPS' : 'HTTP'}
              </span>
              <bdi>{url.origin}</bdi>
            </small>
          ) : (
            <small>Saved site</small>
          )}
        </div>
        <span className="site-actions">
          <button
            className="secondary"
            aria-label="Customize site icon"
            title="Customize site icon"
            onClick={customize}
          >
            <Palette /> Site icon
          </button>
          <button className="secondary" disabled={!rule && !allowed} onClick={reset}>
            <RotateCcw /> Reset site
          </button>
        </span>
      </div>
      <div className="site-setting">
        <ZoomIn />
        <span>
          <label htmlFor="site-zoom">Site zoom</label>
          {tab?.temporaryZoom ? (
            <small>
              Temporary zoom {tab.zoom}%.{' '}
              <button className="site-link" onClick={() => edit({ type: 'zoom', host, value: tab.zoom })}>
                Use current zoom
              </button>
            </small>
          ) : (
            <small>Applies to all tabs on this site.</small>
          )}
        </span>
        <select
          id="site-zoom"
          value={rule?.zoom ?? ''}
          onChange={(event) =>
            edit({ type: 'zoom', host, value: event.target.value ? Number(event.target.value) : null })
          }
        >
          <option value="">Use default ({prefs.defaultZoom}%)</option>
          <ZoomOptions />
        </select>
      </div>
      <SiteSwitch
        icon={VolumeX}
        label="Mute site"
        checked={!!rule?.muted}
        onChange={(value) => set('muted', value)}
        description={
          rule?.muted && tab && !tab.muted
            ? 'This tab is temporarily unmuted.'
            : !rule?.muted && tab?.muted
              ? 'This tab is muted separately.'
              : 'Start each tab on this site muted.'
        }
      />
      <SiteSwitch
        icon={PauseCircle}
        label="Reduce motion"
        checked={!!rule?.motion}
        onChange={(value) => set('motion', value)}
        description="Limits CSS animations and transitions on the main page. Videos and other motion can still play."
      />
      <SiteSwitch
        icon={Coffee}
        label="Keep awake"
        checked={!!rule?.awake}
        onChange={(value) => set('awake', value)}
        description="Exclude this site’s tabs from Memory saver."
      />
      <div className="site-setting">
        <Shield />
        <span>
          <label htmlFor="site-blocking">Block ads and trackers</label>
          <small id="site-blocking-status">
            {!prefs.adBlock
              ? 'Ad blocker is off globally.'
              : allowed
                ? 'Ads and trackers allowed.'
                : 'Ad blocker is on.'}
            {tab && ' ' + blocked + ' blocked on this page.'}
          </small>
          {tab && (
            <button className="site-link" onClick={() => panel('blocker')}>
              Open ad blocker <ArrowUpRight />
            </button>
          )}
        </span>
        <input
          id="site-blocking"
          type="checkbox"
          role="switch"
          aria-describedby="site-blocking-status"
          checked={prefs.adBlock && !allowed}
          disabled={!prefs.adBlock}
          onChange={(event) => set('allow', !event.target.checked)}
        />
      </div>
      <small className="site-scope">
        <Info /> Site settings apply to this exact hostname on all ports.
      </small>
    </div>
  )
}

export function SitePanel({ state }: { state: State }) {
  const { prefs } = state
  const tab = state.tabs.find((item) => item.id === state.active)
  const current = tab && !tab.error ? siteHost(tab.url) : undefined
  const privateMode = state.space === 'private'
  const [selected, select] = useState(current)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(batch)
  const [confirm, setConfirm] = useState(false)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const rules = new Map(prefs.siteRules.map((rule) => [rule.host, rule]))
  const allowed = new Set(prefs.allowedSites)
  const saved = new Set([...rules.keys(), ...allowed])
  const filter = query.trim().toLowerCase()
  const matches = [...saved].filter((host) => (filter ? host.includes(filter) : host !== current)).sort()
  const host = selected && (selected === current || saved.has(selected)) ? selected : undefined

  async function edit(request: SiteRequest) {
    if (busy) return false
    setBusy(true)
    setNotice('')
    try {
      const result = await window.elysium.sites(state.siteId!, request)
      setNotice(result.error || result.message || '')
      return !result.error
    } catch {
      setNotice('Could not update site settings.')
      return false
    } finally {
      setBusy(false)
    }
  }
  function choose(name: string, keyboard: boolean) {
    select(name)
    setNotice('')
    if (keyboard) requestAnimationFrame(() => document.getElementById('site-zoom')?.focus())
  }
  function entry(name: string) {
    const detail = summary(rules.get(name), allowed.has(name))
    return (
      <button
        key={name}
        data-host={name}
        className="site-entry"
        aria-label={name}
        aria-description={detail}
        aria-pressed={name === host}
        title={name + ' · ' + detail}
        onClick={(event) => choose(name, event.detail === 0)}
      >
        <span className="site-mark">
          {name === current && tab ? (
            <SiteIcon url={tab.url} tab={tab.id} />
          ) : (
            <SiteIcon url={'https://' + name} />
          )}
        </span>
        <span>
          <bdi>{name}</bdi>
          <small>{detail}</small>
        </span>
        {name === host && <ChevronRight />}
      </button>
    )
  }
  useLayoutEffect(() => {
    list.current?.scrollTo(0, 0)
    setLimit(batch)
  }, [query])
  useLayoutEffect(() => {
    if (selected && !host) {
      setEditing(false)
      field.current?.focus()
    }
  }, [selected, host])
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (confirm || editing || event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (query) {
          setQuery('')
          field.current?.focus()
        } else panel(null)
      } else if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        field.current?.focus()
        field.current?.select()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [confirm, editing, query])
  return (
    <div
      className="shade"
      onMouseDown={(event) => {
        if (!confirm && !editing && event.target === event.currentTarget) panel(null)
      }}
    >
      <section role="dialog" aria-label="Site controls" className="dialog site-panel">
        <header>
          <div className="site-mark">{privateMode ? <VenetianMask /> : <SlidersHorizontal />}</div>
          <div>
            <h2>Site controls</h2>
            <small>
              {privateMode
                ? 'Private settings last only for this session.'
                : 'Saved locally as plain text across regular Spaces.'}
            </small>
          </div>
          <label className="line">
            Default zoom
            <select
              aria-label="Default zoom"
              value={prefs.defaultZoom}
              onChange={(event) => edit({ type: 'defaultZoom', value: Number(event.target.value) })}
            >
              <ZoomOptions />
            </select>
          </label>
          <IconButton title="Close site controls" onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>
        {notice && !editing && (
          <p className="site-notice" role="status">
            {notice}
          </p>
        )}
        <div className="site-content">
          <aside>
            <div className="site-search">
              <Search />
              <input
                ref={field}
                autoFocus
                spellCheck={false}
                autoComplete="off"
                maxLength={254}
                value={query}
                aria-label="Search saved sites"
                placeholder="Search saved sites"
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return
                  const first = !filter && current ? current : matches[0]
                  if (event.key === 'Enter' && first) choose(first, true)
                  if (event.key === 'ArrowDown') {
                    event.preventDefault()
                    list.current?.querySelector<HTMLButtonElement>('.site-entry')?.focus()
                  }
                }}
              />
              {query ? (
                <IconButton
                  title="Clear search"
                  onClick={() => {
                    setQuery('')
                    field.current?.focus()
                  }}
                >
                  <X />
                </IconButton>
              ) : (
                <kbd>Ctrl F</kbd>
              )}
            </div>
            <div
              className="site-list"
              ref={list}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
                const rows = [...event.currentTarget.querySelectorAll('button')]
                const index = rows.indexOf(event.target as HTMLButtonElement)
                if (index < 0) return
                event.preventDefault()
                if (index === 0 && event.key === 'ArrowUp') field.current?.focus()
                else rows[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
              }}
            >
              {!filter && (
                <>
                  <h3>Current site</h3>
                  {current ? entry(current) : <p>Open a website to adjust its settings.</p>}
                </>
              )}
              <h3 aria-live="polite">
                Saved sites <span>{matches.length}</span>
              </h3>
              {matches.slice(0, limit).map(entry)}
              {matches.length > limit && (
                <button className="secondary" onClick={() => setLimit(limit + batch)}>
                  Show more sites
                </button>
              )}
              {!matches.length && (
                <p>{filter ? 'No matching sites.' : 'Other sites with custom settings will appear here.'}</p>
              )}
            </div>
          </aside>
          {host ? (
            <SiteSettings
              key={host}
              state={state}
              host={host}
              tab={host === current ? tab : undefined}
              rule={rules.get(host)}
              edit={edit}
              customize={() => {
                setNotice('')
                setEditing(true)
              }}
              reset={() => setConfirm(true)}
            />
          ) : (
            <div className="site-empty">
              <Globe2 />
              <h2>{selected ? 'Using defaults' : 'Choose a site'}</h2>
              {selected && <bdi>{selected}</bdi>}
              <p>Open a website or choose a saved site to adjust zoom, sound, motion and more.</p>
            </div>
          )}
        </div>
        {editing && host && (
          <BadgeEditor
            key={host}
            host={host}
            title={host === current ? tab?.title : undefined}
            saved={rules.get(host)?.badge}
            privateMode={privateMode}
            busy={busy}
            error={notice}
            close={() => {
              setNotice('')
              setEditing(false)
            }}
            save={async (value) => {
              if (await edit({ type: 'badge', host, value })) setEditing(false)
            }}
          />
        )}
        {confirm && host && (
          <ResetSite
            host={host}
            close={() => setConfirm(false)}
            reset={() => {
              setConfirm(false)
              edit({ type: 'reset', host })
            }}
          />
        )}
      </section>
    </div>
  )
}
