import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  MousePointer2,
  Pause,
  Play,
  RotateCcw,
  Scan,
  Search,
  SearchX,
  ShieldCheck,
  Trash2,
  Undo2,
  VenetianMask,
  X,
} from 'lucide-react'
import { IconButton, SiteIcon, panel } from './common.tsx'
import type { HiddenAction, HiddenRule, PickerAction } from './hide-model.ts'
import { siteHost } from './site-model.ts'
import type { State } from './shared.ts'

export function PickerBar({ state }: { state: State }) {
  const { id, host, options, index, preview, busy, error } = state.picker!
  const selected = options[index]
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState('')
  const waiting = pending || busy
  const issue = error || failure
  const description = issue || selected?.selector || 'Click the part of the page you want to hide.'
  useEffect(() => {
    setFailure('')
  }, [selected?.selector, id])
  async function pick(action: PickerAction) {
    if (waiting) return
    setPending(true)
    setFailure('')
    try {
      const result = await window.elysium.pick(id, action)
      setFailure(result.error || '')
    } catch {
      setFailure('Could not update the selection. Try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="picker-bar" role="toolbar" aria-label="Element picker" aria-busy={waiting}>
      <div className="picker-mark">{preview ? <EyeOff /> : <Scan />}</div>
      <div className="picker-info">
        <strong>
          {preview ? 'Preview' : 'Element picker'}
          <bdi dir="ltr" title={host}>
            {host}
          </bdi>
        </strong>
        <span
          role="status"
          title={description}
          className={issue ? 'warning' : selected ? 'picker-selector' : ''}
        >
          {description}
        </span>
      </div>
      {selected && (
        <>
          <div className="picker-level">
            <IconButton
              title="Select child"
              disabled={waiting || index < 1}
              onClick={() => void pick({ type: 'select', index: index - 1 })}
            >
              <Minimize2 />
            </IconButton>
            <small title="Selection size">
              {index + 1} / {options.length}
            </small>
            <IconButton
              title="Select parent"
              disabled={waiting || index + 1 >= options.length}
              onClick={() => void pick({ type: 'select', index: index + 1 })}
            >
              <Maximize2 />
            </IconButton>
          </div>
          <IconButton title="Pick again" disabled={waiting} onClick={() => void pick({ type: 'retry' })}>
            <RotateCcw />
          </IconButton>
          <button
            className="secondary"
            aria-label="Preview"
            title={preview ? 'Return to selection' : 'Preview the page without this element'}
            aria-pressed={preview}
            disabled={waiting}
            onClick={() => void pick({ type: 'preview', value: !preview })}
          >
            <Eye /> Preview
          </button>
          <button
            className="primary"
            aria-label="Hide element"
            title={
              'Hide matching elements on ' + host + (state.space === 'private' ? ' until Private ends' : '')
            }
            disabled={waiting}
            onClick={() => void pick({ type: 'save' })}
          >
            <EyeOff /> Hide element
          </button>
        </>
      )}
      <IconButton
        title="Cancel"
        aria-description="Close the picker without saving"
        aria-keyshortcuts="Escape"
        onClick={() => panel(null)}
      >
        <X />
      </IconButton>
    </div>
  )
}

const quantity = (n: number) => n + (n === 1 ? ' rule' : ' rules')

function RemoveAll({
  host,
  count,
  cancel,
  confirm,
  busy,
}: {
  host: string
  count: number
  cancel: () => void
  confirm: () => void
  busy: boolean
}) {
  const box = useRef<HTMLDialogElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const dialog = box.current!
    dialog.showModal()
    back.current?.focus()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      className="bm-dialog hidden-confirm"
      aria-label={'Remove rules for ' + host + '?'}
      aria-describedby="hidden-info"
      ref={box}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) cancel()
      }}
    >
      <h2>
        Remove rules for <bdi>{host}</bdi>?
      </h2>
      <p id="hidden-info">
        This removes {quantity(count)} from this site, including paused rules and any outside your search.
        Hidden elements may reappear in open tabs.
      </p>
      <div className="line">
        <button ref={back} className="secondary" disabled={busy} onClick={cancel}>
          Cancel
        </button>
        <button className="danger" disabled={busy} onClick={confirm}>
          Remove all
        </button>
      </div>
    </dialog>
  )
}

export function HiddenPanel({ state }: { state: State }) {
  const { hiddenElements: rules, adBlock, allowedSites } = state.prefs
  const tab = state.tabs.find((item) => item.id === state.active)
  const host = tab && !tab.error && siteHost(tab.url)
  const privateMode = state.space === 'private'
  const [here, setHere] = useState(false)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [clearing, setClearing] = useState<string>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const undo = useRef<HTMLButtonElement>(null)
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const current = !!host && here
  const groups = new Map<string, HiddenRule[]>()
  for (const rule of rules) {
    if (current && rule.host !== host) continue
    const text = (rule.host + ' ' + rule.selector).toLowerCase()
    if (!terms.every((term) => text.includes(term))) continue
    const group = groups.get(rule.host)
    if (group) group.push(rule)
    else groups.set(rule.host, [rule])
  }
  const sites = [...groups.keys()].sort((a, b) => (a === host ? -1 : b === host ? 1 : a.localeCompare(b)))
  const enabled = (name: string) => adBlock && !allowedSites.includes(name)
  const reason = !host
    ? 'Open a web page to pick an element.'
    : !enabled(host)
      ? 'Turn on ad blocking for this site to use the picker.'
      : tab.loading
        ? 'Wait for the page to finish loading.'
        : ''

  useLayoutEffect(() => {
    list.current?.scrollTo(0, 0)
    setNotice('')
  }, [query, current])
  async function change(action: HiddenAction) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await window.elysium.hidden(state.hiddenId!, action)
      if (result.error) setError(result.error)
      else
        setNotice(
          result.message ||
            {
              clear: 'Site rules removed.',
              toggle: 'Rule updated.',
              remove: 'Rule removed.',
              undo: 'Last change undone.',
            }[action.type],
        )
    } catch {
      setError('Could not update hidden elements. Please try again.')
    } finally {
      setClearing(undefined)
      setBusy(false)
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) (undo.current ?? search.current)?.focus()
      })
    }
  }

  function clearSearch() {
    setQuery('')
    search.current?.focus()
  }
  function key(event: KeyboardEvent<HTMLElement>) {
    if (busy || clearing || event.nativeEvent.isComposing || event.altKey || event.metaKey) return
    if (event.key === 'Escape') {
      event.preventDefault()
      if (event.repeat) return
      if (query) clearSearch()
      else panel(null)
    } else if (event.key === 'Tab' && !event.ctrlKey) {
      const controls = event.currentTarget.querySelectorAll<HTMLElement>('input:enabled,button:enabled')
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey ? event.target === first : event.target === last) {
        event.preventDefault()
        if (event.shiftKey) last.focus()
        else first.focus()
      }
    } else if (event.ctrlKey && !event.shiftKey) {
      if (event.key.toLowerCase() === 'f') {
        event.preventDefault()
        search.current?.focus()
        search.current?.select()
      } else if (event.key.toLowerCase() === 'z' && state.hiddenUndo && event.target !== search.current) {
        event.preventDefault()
        if (!event.repeat) void change({ type: 'undo' })
      }
    }
  }

  return (
    <div
      className="shade"
      onMouseDown={(event) => {
        if (!clearing && !busy && event.target === event.currentTarget) panel(null)
      }}
    >
      <section
        role="dialog"
        tabIndex={-1}
        aria-label="Hidden elements"
        className="dialog hidden-panel"
        onKeyDown={key}
      >
        <header>
          <div className="hidden-mark">{privateMode ? <VenetianMask /> : <EyeOff />}</div>
          <div className="hidden-title">
            <h2>Hidden elements</h2>
            <small>{privateMode ? 'Temporary until you end Private' : 'Shared across regular Spaces'}</small>
          </div>
          <div className="line hidden-search">
            <Search />
            <input
              ref={search}
              aria-label="Search hidden elements"
              placeholder="Search sites or selectors"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={query}
              maxLength={260}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query ? (
              <IconButton title="Clear search" onClick={clearSearch}>
                <X />
              </IconButton>
            ) : (
              <kbd>Ctrl F</kbd>
            )}
          </div>
          <IconButton title="Close hidden elements" disabled={busy} onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>
        <div className="line hidden-controls">
          <div role="group" aria-label="Filter rules">
            <button aria-pressed={!current} aria-label="All sites" onClick={() => setHere(false)}>
              All sites <span>{rules.length}</span>
            </button>
            <button
              aria-pressed={current}
              disabled={!host}
              aria-label="This site"
              title={host || 'Open a page to see rules for its site'}
              onClick={() => setHere(true)}
            >
              This site <span>{rules.filter((item) => item.host === host).length}</span>
            </button>
          </div>
          <div className="spacer" />
          {host && <bdi title={host}>{host}</bdi>}
          <button
            className="primary"
            aria-label="Pick element"
            title={reason || 'Select part of this page to hide'}
            disabled={busy || !!reason}
            onClick={() => panel('picker')}
          >
            <MousePointer2 /> Pick element
          </button>
        </div>
        <div ref={list} className="hidden-list">
          {sites.map((name) => {
            const rows = groups.get(name)!
            const paused = !enabled(name)
            return (
              <section key={name} className="hidden-site" data-host={name} aria-label={name}>
                <div className="line hidden-heading">
                  <SiteIcon url={'https://' + name} />
                  <bdi title={name}>{name}</bdi>
                  <small>{quantity(rows.length)}</small>
                  {paused && <small className="hidden-paused">Blocking off</small>}
                  <button
                    disabled={busy}
                    aria-label={'Remove all for ' + name}
                    onClick={() => setClearing(name)}
                  >
                    Remove all
                  </button>
                </div>
                {rows.map((rule) => (
                  <div
                    key={rule.selector}
                    className="hidden-rule"
                    data-selector={rule.selector}
                    data-paused={!rule.enabled || paused}
                  >
                    <code dir="ltr" title={rule.selector}>
                      {rule.selector}
                    </code>
                    <span>
                      {rule.enabled && !paused ? <EyeOff /> : <Eye />}
                      {!rule.enabled ? 'Paused' : paused ? 'Inactive' : 'Active'}
                    </span>
                    <button
                      className="hidden-toggle"
                      disabled={busy}
                      title={(rule.enabled ? 'Pause ' : 'Resume ') + rule.selector}
                      aria-label={rule.enabled ? 'Pause' : 'Resume'}
                      onClick={() => void change({ type: 'toggle', host: name, selector: rule.selector })}
                    >
                      {rule.enabled ? <Pause /> : <Play />}
                      {rule.enabled ? 'Pause' : 'Resume'}
                    </button>
                    <IconButton
                      disabled={busy}
                      title={'Remove ' + rule.selector}
                      aria-label="Remove"
                      onClick={() => void change({ type: 'remove', host: name, selector: rule.selector })}
                    >
                      <Trash2 />
                    </IconButton>
                  </div>
                ))}
              </section>
            )
          })}
          {!sites.length && (
            <div className="hidden-empty">
              {terms.length ? <SearchX /> : <MousePointer2 />}
              <strong>
                {terms.length
                  ? 'No matching rules'
                  : current
                    ? 'No rules for this site'
                    : 'No hidden elements yet'}
              </strong>
              {terms.length ? (
                <button
                  className="secondary"
                  onClick={() => {
                    setHere(false)
                    clearSearch()
                  }}
                >
                  Show all rules
                </button>
              ) : (
                <p>{reason || 'Choose Pick element to hide part of a page across this site.'}</p>
              )}
            </div>
          )}
        </div>
        <div className="line hidden-footer">
          <button className="secondary" disabled={busy} onClick={() => panel('blocker')}>
            <ShieldCheck /> Ad blocker
          </button>
          <small className={error ? 'warning' : ''} role={error ? 'alert' : 'status'}>
            {error || notice || reason || 'Rules hide matching elements on each listed site.'}
          </small>
          {state.hiddenUndo && (
            <button
              className="secondary"
              ref={undo}
              aria-label="Undo"
              disabled={busy}
              onClick={() => void change({ type: 'undo' })}
            >
              <Undo2 /> Undo <kbd>Ctrl Z</kbd>
            </button>
          )}
        </div>
        {clearing && (
          <RemoveAll
            host={clearing}
            count={rules.filter((rule) => rule.host === clearing).length}
            busy={busy}
            confirm={() => void change({ type: 'clear', host: clearing })}
            cancel={() => setClearing(undefined)}
          />
        )}
      </section>
    </div>
  )
}
