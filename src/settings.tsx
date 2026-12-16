import { useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleAlert,
  Download,
  Globe2,
  RefreshCw,
  Settings as Gear,
  X,
} from 'lucide-react'
import { IconButton, Mark, panel, send } from './common.tsx'
import { formatBytes, progressPercent } from './download-model.ts'
import type { State } from './shared.ts'
import { items } from './toolbar-items.tsx'

type Browser = State['browser']

function dismissOutside(event: MouseEvent) {
  if (event.target === event.currentTarget) panel(null)
}

function useDialogFocus({ phase, http, https }: Browser) {
  const dialog = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    // Checking for updates can remove the focused button. Never focus Install automatically.
    if (document.activeElement === document.body) dialog.current?.querySelector('button')?.focus()
  }, [phase, http, https])
  return dialog
}

function keepFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return
  const controls = event.currentTarget.querySelectorAll<HTMLElement>('button:enabled,input:enabled')
  const first = controls[0]
  const last = controls[controls.length - 1]
  if (event.target === (event.shiftKey ? first : last)) {
    event.preventDefault()
    const next = event.shiftKey ? last : first
    next.focus()
  }
}

function defaultStatus({ supported, installed, http, https }: Browser) {
  if (!supported) return 'You can set Elysium as the default browser on Windows.'
  if (!installed) return 'Run the Windows installer to make Elysium your default browser.'
  if (http && https) return 'Elysium opens HTTP and HTTPS links.'
  if (http || https)
    return `Elysium opens ${http ? 'HTTP' : 'HTTPS'} links. Choose it for ${http ? 'HTTPS' : 'HTTP'} in Windows Settings too.`
  return 'Choose Elysium in Windows Settings to open links here.'
}

function DefaultBrowser({ browser }: { browser: Browser }) {
  const { supported, installed, http, https } = browser
  const active = supported && installed && http && https
  return (
    <section className="settings-default settings-row" aria-label="Default browser">
      <div className="settings-symbol">
        <Globe2 />
      </div>
      <div className="settings-copy">
        <h3>Default browser</h3>
        <p role="status">{defaultStatus(browser)}</p>
      </div>
      {active ? (
        <span className="settings-active">
          <Check /> Default
        </span>
      ) : (
        supported && (
          <button
            className="primary"
            onClick={() => send({ type: 'browser', action: installed ? 'default' : 'release' })}
          >
            {installed ? 'Make default' : 'Get installer'} <ArrowUpRight />
          </button>
        )
      )}
    </section>
  )
}

function updateTitle({ phase, latest }: Browser) {
  switch (phase) {
    case 'checking':
      return 'Checking for updates…'
    case 'current':
      return 'Elysium is up to date'
    case 'available':
      return latest ? `Elysium ${latest} is available` : 'An update is available'
    case 'downloading':
      return latest ? `Downloading Elysium ${latest}` : 'Downloading update'
    case 'installing':
      return 'Installing update…'
    case 'error':
      return 'Update failed'
    default:
      return 'Browser updates'
  }
}

function UpdateDetails({ browser }: { browser: Browser }) {
  const { phase, supported, installed, size, checked, error } = browser
  switch (phase) {
    case 'available':
      return (
        <p>
          {!!size && <span className="settings-size">{formatBytes(size)} · </span>}
          {supported && installed
            ? 'Save your work. Tabs only reopen if you turned on restore in Spaces.'
            : 'Download the latest version from GitHub.'}
        </p>
      )
    case 'error':
      return (
        <p className="warning" role="alert">
          {error || 'Check your connection and try again.'}
        </p>
      )
    case 'downloading':
      return <p>You can keep browsing. Elysium will restart when the download finishes.</p>
    case 'installing':
      return <p>Elysium will restart shortly.</p>
    case 'current':
      if (checked)
        return (
          <p>
            Last checked{' '}
            {new Date(checked).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
          </p>
        )
      return <p>You’re running the latest version.</p>
    case 'checking':
      return <p>Looking for a newer version on GitHub.</p>
    default:
      return <p>Check GitHub for a newer version of Elysium.</p>
  }
}

function DownloadProgress({ browser }: { browser: Browser }) {
  const { size, received = 0 } = browser
  if (browser.phase !== 'downloading') return null
  const total = size && size > 0 ? size : undefined
  return (
    <div className="settings-progress">
      <progress aria-label="Update download" value={total ? received : undefined} max={total} />
      <div className="line">
        <small>
          {formatBytes(received)}
          {total ? ' of ' + formatBytes(total) : ' downloaded'}
        </small>
        {total && <small>{progressPercent(received, total)}%</small>}
      </div>
    </div>
  )
}

function UpdateAction({ browser }: { browser: Browser }) {
  const { phase, installed, supported } = browser
  if (phase === 'checking' || phase === 'downloading' || phase === 'installing') return null
  if (phase === 'available') {
    const install = supported && installed
    return (
      <button
        className="primary"
        onClick={() => send({ type: 'browser', action: install ? 'install' : 'release' })}
      >
        {install ? (
          <>
            <Download /> Install and restart
          </>
        ) : (
          <>
            View release <ArrowUpRight />
          </>
        )}
      </button>
    )
  }
  return (
    <button className="secondary" onClick={() => send({ type: 'browser', action: 'check' })}>
      {phase === 'error' ? 'Try again' : 'Check for updates'}
    </button>
  )
}

const links = ['themes', 'engines', 'hotkeys', 'toolbar'] as const

export function Settings({ state }: { state: State }) {
  const { browser } = state
  const dialog = useDialogFocus(browser)
  const { phase, supported, installed, auto } = browser
  const automatic = supported && installed
  const StatusIcon =
    phase === 'error'
      ? CircleAlert
      : phase === 'current'
        ? Check
        : phase === 'available'
          ? Download
          : RefreshCw
  return (
    <div className="shade settings-shade" onMouseDown={dismissOutside}>
      <section
        ref={dialog}
        className="dialog settings-panel"
        role="dialog"
        aria-label="Settings"
        data-phase={phase}
        onKeyDown={keepFocus}
      >
        <header>
          <Gear />
          <h2>Settings</h2>
          <small>Elysium {browser.version}</small>
          <IconButton title="Close settings" autoFocus onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>
        <div className="settings-body">
          <DefaultBrowser browser={browser} />
          <section aria-label="Updates" className="settings-updates">
            <div className="settings-row">
              <div className="settings-symbol">
                <StatusIcon />
              </div>
              <div className="settings-copy">
                <h3 aria-live="polite">{updateTitle(browser)}</h3>
                <UpdateDetails browser={browser} />
                <DownloadProgress browser={browser} />
              </div>
              <UpdateAction browser={browser} />
            </div>
            <label className="line settings-auto">
              <span>
                Check automatically
                <small>
                  {automatic
                    ? 'You choose when to install an update.'
                    : 'Available with the Windows installer.'}
                </small>
              </span>
              <input
                type="checkbox"
                role="switch"
                aria-label="Check automatically"
                checked={automatic && auto}
                disabled={!automatic || phase === 'installing'}
                onChange={(event) =>
                  send({ type: 'browser', action: event.target.checked ? 'enable' : 'disable' })
                }
              />
            </label>
          </section>
          <nav className="settings-links" aria-label="More settings">
            {links.map((id) => {
              const [name, Icon] = items[id]
              return (
                <button key={id} onClick={() => panel(id)}>
                  <Icon /> {id === 'themes' ? 'Themes and layout' : name} <ChevronRight />
                </button>
              )
            })}
          </nav>
        </div>
      </section>
    </div>
  )
}

export function UpdateNotice({ state }: { state: State }) {
  const { browser } = state
  const dialog = useDialogFocus(browser)
  const { phase, version } = browser
  return (
    <div className="shade settings-shade" onMouseDown={dismissOutside}>
      <section
        ref={dialog}
        className="dialog update-notice"
        role="dialog"
        aria-labelledby="update-heading"
        data-phase={phase}
        onKeyDown={keepFocus}
      >
        <div className="line update-brand">
          <Mark /> Elysium {version}
        </div>
        <h2 id="update-heading" aria-live="polite">
          {updateTitle(browser)}
        </h2>
        <UpdateDetails browser={browser} />
        <DownloadProgress browser={browser} />
        <div className="line update-buttons">
          <button className="secondary" autoFocus onClick={() => panel(null)}>
            {phase === 'downloading' ? 'Keep browsing' : phase === 'available' ? 'Later' : 'Close'}
          </button>
          <UpdateAction browser={browser} />
        </div>
      </section>
    </div>
  )
}
