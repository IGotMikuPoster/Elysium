import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  CircleAlert,
  Copy,
  Eraser,
  Keyboard,
  KeyboardOff,
  ArrowLeftRight,
  ListFilter,
  LockKeyhole,
  PanelLeft,
  PanelLeftClose,
  PencilLine,
  Plus,
  RotateCcw,
  Search,
  SearchX,
  VenetianMask,
  X,
} from 'lucide-react'
import { IconButton, panel } from './common.tsx'
import {
  binding,
  checkBinding,
  hotkeyDefaults,
  hotkeyGroups,
  hotkeyNames,
  keyLabel,
  readHotkeys,
  recordKey,
  type HotkeyId,
  type Hotkeys,
} from './hotkey-model.ts'
import type { State } from './shared.ts'
import { items, shortcutQuery } from './toolbar-items.tsx'

const ids = hotkeyGroups.flatMap((group) => group.ids)
const regularOnly = new Set<HotkeyId>(['vault', 'saved', 'wallpaper', 'readingList'])
const extraIcons = {
  compactTabs: PanelLeftClose,
  verticalTabs: PanelLeft,
  duplicate: Copy,
  filterTabs: ListFilter,
  previousTab: ArrowLeftRight,
}

function ActionIcon({ id }: { id: HotkeyId }) {
  const Icon =
    id in extraIcons ? extraIcons[id as keyof typeof extraIcons] : items[id as keyof typeof items][1]
  return <Icon />
}

function Keys({ value }: { value: string }) {
  return (
    <span className="hotkey-keys">
      {value.split(' ').map((key) => (
        <kbd key={key}>{key}</kbd>
      ))}
    </span>
  )
}

type Attempt = { key: string; error?: string; conflict?: HotkeyId }
type Edit = { id: HotkeyId; attempt?: Attempt }

function Recorder({
  edit,
  draft,
  dismiss,
  assign,
}: {
  edit: Edit
  draft: Hotkeys
  dismiss: () => void
  assign: (key: string, conflict?: HotkeyId) => void
}) {
  const { id } = edit
  const [attempt, setAttempt] = useState(edit.attempt)
  const [held, setHeld] = useState('')
  const box = useRef<HTMLDialogElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const original = keyLabel(draft, id)
  const name = hotkeyNames[id]
  useLayoutEffect(() => {
    const dialog = box.current!
    dialog.showModal()
    preview.current?.focus()
    return () => dialog.close()
  }, [])

  // Capture a chord only in the modal. Tab still moves between its buttons.
  function record(event: KeyboardEvent<HTMLDialogElement>) {
    event.stopPropagation()
    const { key, ctrlKey, altKey, shiftKey } = event
    if (event.nativeEvent.isComposing || event.metaKey || event.getModifierState('AltGraph')) return
    if (!ctrlKey && !altKey) {
      if (key === 'Tab') return
      if (event.target instanceof HTMLButtonElement && (key === 'Enter' || key === ' ')) return
    }
    event.preventDefault()
    if (event.repeat) return
    if (key === 'Escape') return dismiss()
    if (['Control', 'Alt', 'Shift'].includes(key)) {
      setHeld([ctrlKey && 'Ctrl', altKey && 'Alt', shiftKey && 'Shift', '…'].filter(Boolean).join(' '))
      return
    }
    setHeld('')
    const chord = recordKey(key, ctrlKey, altKey, shiftKey)
    if (!chord) return
    const result = checkBinding(draft, id, chord)
    if (!result.error && !result.conflict) return assign(chord)
    setAttempt({ key: chord, ...result })
    preview.current?.focus()
  }

  return (
    <dialog
      ref={box}
      className="bm-dialog hotkey-record"
      aria-label={'Change shortcut for ' + name}
      aria-describedby="hotkey-instructions"
      onKeyDown={record}
      onKeyUp={() => setHeld('')}
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
    >
      <div className="line">
        <span className="hotkey-mark">
          <ActionIcon id={id} />
        </span>
        <div>
          <h2>{name}</h2>
          <small>{original ? 'Current shortcut · ' + original : 'No shortcut assigned'}</small>
        </div>
      </div>
      <div className="hotkey-preview" ref={preview} tabIndex={-1}>
        {held || attempt ? (
          <Keys value={held || attempt!.key} />
        ) : (
          <>
            <Keyboard />
            Press a shortcut
          </>
        )}
      </div>
      <div className="hotkey-guidance" role="status" id="hotkey-instructions">
        {attempt?.conflict ? (
          <>
            <CircleAlert />
            <div>
              <strong>Used by {hotkeyNames[attempt.conflict]}</strong>
              <p>
                Reassigning removes that shortcut from {hotkeyNames[attempt.conflict]}. You can also press
                another combination.
              </p>
            </div>
          </>
        ) : attempt?.error ? (
          <>
            <LockKeyhole />
            <div>
              <strong>{attempt.error}</strong>
              <p>Try Ctrl + Shift or Ctrl + Alt with a different letter.</p>
            </div>
          </>
        ) : (
          <p>
            Try Ctrl + Shift or Ctrl + Alt with a letter, or a function key such as F8. Standard editing and
            navigation keys are reserved.
          </p>
        )}
      </div>
      <div className="line">
        <small className="spacer">Esc to cancel</small>
        <button className="secondary" onClick={dismiss}>
          Cancel
        </button>
        {attempt?.conflict && (
          <button className="primary" onClick={() => assign(attempt.key, attempt.conflict)}>
            Reassign
          </button>
        )}
      </div>
    </dialog>
  )
}

function matches(id: HotkeyId, chord: string, terms: string[]) {
  const name = hotkeyNames[id].toLowerCase()
  const keys = chord.toLowerCase().split(' ')
  const specific = terms.some((term) => ['ctrl', 'shift', 'alt'].includes(term))
  return terms.every(
    (term) => keys.includes(term) || (!(specific && term.length === 1) && name.includes(term)),
  )
}

export function HotkeyPanel({ state }: { state: State }) {
  const privateMode = state.space === 'private'
  const [original] = useState(state.prefs.hotkeys)
  const [draft, setDraft] = useState(original)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All shortcuts')
  const [edit, setEdit] = useState<Edit>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const changed = ids.filter((id) => binding(draft, id) !== hotkeyDefaults[id])
  const pending = ids.filter((id) => binding(draft, id) !== binding(original, id)).length
  const exact = shortcutQuery(query)
  const terms = query
    .toLowerCase()
    .replace(/\bcontrol\b/g, 'ctrl')
    .split(/[\s+]+/)
    .filter(Boolean)
  const filters = [
    { name: 'All shortcuts', ids, Icon: Keyboard },
    { name: 'Changed', ids: changed, Icon: PencilLine },
    { name: 'Unassigned', ids: ids.filter((id) => !binding(draft, id)), Icon: KeyboardOff },
    ...hotkeyGroups.map((group) => ({ ...group, Icon: undefined })),
  ].map((group) => ({
    ...group,
    ids: group.ids.filter((id) => {
      const chord = binding(draft, id)
      return exact ? chord.toLowerCase() === exact : matches(id, chord, terms)
    }),
  }))
  const visible = filters.find((group) => group.name === filter)!.ids

  useLayoutEffect(() => {
    list.current?.scrollTo(0, 0)
  }, [filter, query])
  useLayoutEffect(() => {
    if (error) field.current?.focus()
  }, [error])

  function focusRow(id: HotkeyId) {
    requestAnimationFrame(() => {
      const row = list.current?.querySelector<HTMLButtonElement>(
        '.hotkey-row[data-id="' + id + '"] .hotkey-assign',
      )
      if (row) row.focus()
      else field.current?.focus()
    })
  }
  function change(id: HotkeyId, key: string, conflict?: HotkeyId) {
    const next = { ...draft, [id]: key }
    if (conflict) next[conflict] = ''
    setDraft(readHotkeys(next))
    setError('')
    setEdit(undefined)
    focusRow(id)
  }
  function reset(id: HotkeyId) {
    const key = hotkeyDefaults[id]
    const result = checkBinding(draft, id, key)
    if (result.conflict) setEdit({ id, attempt: { key, ...result } })
    else change(id, key)
  }
  async function apply() {
    if (busy || !pending) return
    setBusy(true)
    setError('')
    try {
      const result = await window.elysium.hotkeys(state.hotkeyId!, draft)
      if (result.error) setError(result.error)
      else panel(null)
    } catch {
      setError('Could not save your shortcuts. Try again.')
    } finally {
      setBusy(false)
    }
  }
  function clearSearch() {
    setQuery('')
    field.current?.focus()
  }
  function onKey(event: KeyboardEvent<HTMLElement>) {
    if (edit || busy || event.nativeEvent.isComposing || event.altKey || event.metaKey) return
    const { key } = event
    if (key === 'Tab' && !event.ctrlKey) {
      const controls = event.currentTarget.querySelectorAll<HTMLElement>('input:enabled,button:enabled')
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey ? event.target === first : event.target === last) {
        event.preventDefault()
        if (event.shiftKey) last.focus()
        else first.focus()
      }
    } else if (key === 'Escape') {
      event.preventDefault()
      if (event.repeat) return
      if (query) clearSearch()
      else panel(null)
    } else if (event.ctrlKey && !event.shiftKey) {
      if (key.toLowerCase() === 'f') {
        event.preventDefault()
        field.current?.focus()
        field.current?.select()
      } else if (key === 'Enter') {
        event.preventDefault()
        if (!event.repeat) void apply()
      }
    } else if (!event.ctrlKey && !event.shiftKey && visible.length) {
      if (key === 'Enter' && event.target === field.current) {
        event.preventDefault()
        setEdit({ id: visible[0] })
      }
      if (key !== 'ArrowDown' && key !== 'ArrowUp') return
      const current = (event.target as Element).closest<HTMLElement>('.hotkey-row')?.dataset.id
      if (!current && event.target !== field.current) return
      event.preventDefault()
      const index = current ? visible.indexOf(current as HotkeyId) : -1
      if (key === 'ArrowDown') focusRow(visible[Math.min(visible.length - 1, index + 1)])
      else if (index === 0) field.current?.focus()
      else focusRow(visible[index === -1 ? visible.length - 1 : index - 1])
    }
  }

  return (
    <div
      className="shade"
      onMouseDown={(event) => {
        if (edit || busy || event.currentTarget !== event.target) return
        if (pending) event.preventDefault()
        else panel(null)
      }}
    >
      <section
        className="dialog hotkey-panel"
        role="dialog"
        tabIndex={-1}
        aria-label="Keyboard shortcuts"
        onKeyDown={onKey}
      >
        <header>
          <span className="hotkey-mark">{privateMode ? <VenetianMask /> : <Keyboard />}</span>
          <div className="hotkey-title">
            <h2>Keyboard shortcuts</h2>
            <small>{privateMode ? 'Temporary until you end Private' : 'Shared across regular Spaces'}</small>
          </div>
          <div className="line hotkey-find">
            <Search />
            <input
              ref={field}
              autoFocus
              spellCheck={false}
              autoComplete="off"
              maxLength={128}
              aria-label="Search shortcuts"
              placeholder="Search actions or keys"
              value={query}
              readOnly={busy}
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
          <IconButton title="Close keyboard shortcuts" disabled={busy} onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>
        <div className="hotkey-body">
          <aside>
            <nav aria-label="Shortcut filters">
              {filters.map(({ name, ids, Icon }) => (
                <button
                  key={name}
                  aria-label={name}
                  aria-description={ids.length + (ids.length === 1 ? ' action' : ' actions')}
                  aria-pressed={name === filter}
                  onClick={() => setFilter(name)}
                >
                  {Icon && <Icon />}
                  {name}
                  <span>{ids.length}</span>
                </button>
              ))}
            </nav>
            <small className="hotkey-tip">
              <LockKeyhole />
              Core navigation and text editing shortcuts stay reserved.
            </small>
          </aside>
          <div className="hotkey-list" ref={list}>
            {hotkeyGroups.map(({ name, ids }) => {
              const rows = ids.filter((id) => visible.includes(id))
              if (!rows.length) return null
              return (
                <div key={name} className="hotkey-group">
                  <h3>{name}</h3>
                  {rows.map((id) => {
                    const title = hotkeyNames[id]
                    const chord = binding(draft, id)
                    const custom = changed.includes(id)
                    const limited = privateMode && regularOnly.has(id)
                    const description = [
                      keyLabel(draft, id) || 'Unassigned',
                      limited && 'Regular only',
                      custom && 'Default · ' + (keyLabel({}, id) || 'Unassigned'),
                    ]
                      .filter(Boolean)
                      .join(' · ')
                    return (
                      <div key={id} className="hotkey-row" data-id={id} data-changed={custom}>
                        <button
                          className="hotkey-assign"
                          aria-label={'Change shortcut for ' + title}
                          aria-description={description}
                          title={description + ' · Click to change'}
                          disabled={busy}
                          onClick={() => setEdit({ id })}
                        >
                          <ActionIcon id={id} />
                          <span>{title}</span>
                          {limited && <small>Regular only</small>}
                          {custom && <span className="hotkey-dot" aria-hidden="true" />}
                          {chord ? (
                            <Keys value={chord} />
                          ) : (
                            <span className="hotkey-add">
                              <Plus />
                              Assign
                            </span>
                          )}
                        </button>
                        <IconButton
                          title={'Clear shortcut for ' + title}
                          disabled={busy || !chord}
                          onClick={() => change(id, '')}
                        >
                          <Eraser />
                        </IconButton>
                        <IconButton
                          title={'Reset shortcut for ' + title}
                          disabled={busy || !custom}
                          onClick={() => reset(id)}
                        >
                          <RotateCcw />
                        </IconButton>
                      </div>
                    )
                  })}
                </div>
              )
            })}
            {!visible.length && (
              <div className="hotkey-empty">
                <SearchX />
                <strong>
                  {terms.length
                    ? 'No matching shortcuts'
                    : filter === 'Changed'
                      ? 'All shortcuts use their defaults'
                      : 'Every action has a shortcut'}
                </strong>
                <button
                  className="secondary"
                  onClick={() => {
                    if (terms.length) clearSearch()
                    else setFilter('All shortcuts')
                  }}
                >
                  {terms.length ? 'Reset search' : 'Show all actions'}
                </button>
              </div>
            )}
          </div>
        </div>
        <footer>
          <button
            className="secondary"
            disabled={busy || !changed.length}
            onClick={() => {
              setDraft({})
              setError('')
              field.current?.focus()
            }}
          >
            <RotateCcw />
            Reset all
          </button>
          <small className={'spacer' + (error ? ' warning' : '')} role={error ? 'alert' : 'status'}>
            {error ||
              (pending
                ? pending + (pending === 1 ? ' unsaved change' : ' unsaved changes')
                : 'Select an action to change its shortcut.')}
          </small>
          <button className="secondary" disabled={busy} onClick={() => panel(null)}>
            Cancel
          </button>
          <button
            className="primary"
            aria-label="Apply"
            title="Apply (Ctrl + Enter)"
            disabled={busy || !pending}
            onClick={() => void apply()}
          >
            {busy ? 'Saving…' : 'Apply'}
            <kbd>Ctrl ↵</kbd>
          </button>
        </footer>
        {edit && (
          <Recorder
            edit={edit}
            draft={draft}
            assign={(key, conflict) => change(edit.id, key, conflict)}
            dismiss={() => {
              setEdit(undefined)
              focusRow(edit.id)
            }}
          />
        )}
      </section>
    </div>
  )
}
