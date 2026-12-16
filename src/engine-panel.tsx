import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Check,
  CircleCheck,
  Copy,
  Link2,
  Pencil,
  Plus,
  Search,
  SearchCheck,
  Trash2,
  VenetianMask,
  X,
} from 'lucide-react'
import { EngineIcon, IconButton, panel } from './common.tsx'
import {
  builtins,
  currentSearchTemplate,
  engineFor,
  maxCustomEngines,
  searchURL,
  validateEngine,
  type Engine,
  type EngineDraft,
  type SearchEngine,
} from './search-engines.ts'
import type { EngineRequest, State } from './shared.ts'

type Editor = { draft: EngineDraft; id?: Engine }

function DeleteEngine({
  engine,
  isDefault,
  cancel,
  remove,
}: {
  engine: SearchEngine
  isDefault: boolean
  cancel: () => void
  remove: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="bm-dialog engine-confirm"
      aria-labelledby="engine-confirm-title"
      aria-describedby="engine-confirm-detail"
      onCancel={cancel}
    >
      <h2 id="engine-confirm-title">Delete engine?</h2>
      <p id="engine-confirm-detail">
        This removes{' '}
        <strong>
          <bdi>{engine.name}</bdi>
        </strong>{' '}
        and its {engine.alias} shortcut.
        {isDefault && ' Google will become your default search engine.'}
      </p>
      <div className="line">
        <button className="secondary" onClick={cancel}>
          Cancel
        </button>
        <button className="danger" onClick={remove}>
          Delete
        </button>
      </div>
    </dialog>
  )
}

export function EnginePanel({ state }: { state: State }) {
  const { engine: defaultId, customEngines: custom } = state.prefs
  const active = state.tabs.find((tab) => tab.id === state.active)
  const current = active && !active.error ? currentSearchTemplate(active.url) : undefined
  const privateMode = state.space === 'private'
  const full = custom.length >= maxCustomEngines
  const [selectedId, select] = useState(defaultId)
  const [filter, setFilter] = useState('')
  const [editor, setEditor] = useState<Editor>()
  const [sample, setSample] = useState('night sky')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const preview = useRef<HTMLInputElement>(null)
  const engine = engineFor(selectedId, custom) ?? engineFor(defaultId, custom) ?? builtins[0]
  const isDefault = engine.id === defaultId
  const editable = custom.some((item) => item.id === engine.id)
  const validation = editor && validateEngine(editor.draft, custom, editor.id)
  const draft = editor?.draft
  const invalid = validation && 'error' in validation ? validation.error : ''
  const guidance = draft?.name && draft.alias && draft.template && invalid
  const url = searchURL(draft ? { ...draft, id: engine.id } : engine, sample)
  const term = filter.trim().toLowerCase()
  const matches = (item: SearchEngine) =>
    [item.name, item.alias, new URL(item.template).origin].some((text) => text.toLowerCase().includes(term))
  const groups = [
    { label: 'Built-in', items: builtins.filter(matches) },
    { label: 'Custom', items: custom.filter(matches) },
  ]

  function edit(field: keyof EngineDraft, value: string) {
    if (!editor) return
    setError('')
    setEditor({ ...editor, draft: { ...editor.draft, [field]: value } })
  }

  async function update(request: EngineRequest) {
    if (busy) return
    setError('')
    setBusy(true)
    setConfirm(false)
    try {
      const result = await window.elysium.engines(state.enginesId!, request)
      if (result.error) {
        setError(result.error)
        return
      }
      if (request.type !== 'default') {
        setEditor(undefined)
        setFilter('')
        if (result.id) select(result.id)
      }
    } catch {
      setError('Could not update search engines. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const editing = !!editor
  useLayoutEffect(() => {
    if (term) list.current?.scrollTo(0, 0)
  }, [term])
  const filtered = !!term
  useLayoutEffect(() => {
    if (editing || busy) return
    list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
    if (document.activeElement === document.body) field.current?.focus()
  }, [editing, busy, engine.id, filtered])
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (confirm || event.isComposing || busy) return
      if (event.key === 'Escape') {
        event.preventDefault()
        setError('')
        if (editing) setEditor(undefined)
        else if (filter) {
          setFilter('')
          field.current?.focus()
        } else panel(null)
      } else if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        if (!editing) {
          field.current?.focus()
          field.current?.select()
        }
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [editing, busy, confirm, filter])

  function row(item: SearchEngine) {
    const currentDefault = item.id === defaultId
    return (
      <button
        key={item.id}
        className="engine-row"
        aria-label={item.name}
        aria-description={(currentDefault ? 'Default · ' : '') + item.alias}
        aria-pressed={!editing && item.id === engine.id}
        title={item.name + ' · ' + item.alias}
        onClick={(event) => {
          select(item.id)
          setError('')
          if (event.detail === 0) requestAnimationFrame(() => preview.current?.select())
        }}
      >
        <EngineIcon engine={item.id} />
        <bdi>{item.name}</bdi>
        {currentDefault && (
          <span className="engine-check" title="Default">
            <CircleCheck />
          </span>
        )}
        <kbd>{item.alias}</kbd>
      </button>
    )
  }
  return (
    <div
      className="shade"
      onMouseDown={(event) => {
        if (!editing && !confirm && !busy && event.target === event.currentTarget) panel(null)
      }}
    >
      <section role="dialog" aria-label="Search engines" className="dialog engine-panel">
        <header>
          <span className="engine-mark">{privateMode ? <VenetianMask /> : <SearchCheck />}</span>
          <div>
            <h2>Search engines</h2>
            <small>
              {privateMode
                ? 'Private changes last only for this session.'
                : 'Choose a default or type a shortcut before your search.'}
            </small>
          </div>
          <button
            className="secondary"
            disabled={editing || busy || full}
            onClick={() => {
              setError('')
              setEditor({ draft: { name: '', alias: '', template: '' } })
            }}
          >
            <Plus /> Add engine
          </button>
          <IconButton title="Close search engines" disabled={busy} onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>
        <div className="engine-body">
          <aside inert={editing || busy}>
            <div className="engine-find">
              <Search />
              <input
                ref={field}
                autoFocus
                aria-label="Find engines"
                placeholder="Find engines"
                spellCheck={false}
                autoComplete="off"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return
                  const first = list.current?.querySelector('button')
                  if (event.key === 'ArrowDown') {
                    event.preventDefault()
                    first?.focus()
                  }
                  if (event.key === 'Enter') first?.click()
                }}
              />
              {filter ? (
                <IconButton
                  title="Clear search"
                  onClick={() => {
                    setFilter('')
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
              ref={list}
              className="engine-list"
              onKeyDown={(event) => {
                if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
                const rows = [...event.currentTarget.querySelectorAll('button')]
                const index = rows.indexOf(event.target as HTMLButtonElement)
                if (index < 0) return
                event.preventDefault()
                if (event.key === 'Home') rows[0].focus()
                else if (event.key === 'End') rows.at(-1)?.focus()
                else if (!index && event.key === 'ArrowUp') field.current?.focus()
                else rows[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
              }}
            >
              {groups.map(
                ({ label, items }) =>
                  items.length > 0 && (
                    <div key={label}>
                      <h3>
                        {label} <span>{items.length}</span>
                      </h3>
                      {items.map(row)}
                    </div>
                  ),
              )}
              {groups.every(({ items }) => !items.length) && <small role="status">No engines found.</small>}
            </div>
            {full && (
              <small>Delete an engine to add another. All {maxCustomEngines} custom slots are in use.</small>
            )}
          </aside>
          <div className="engine-content">
            <div className="engine-scroll" key={editing ? 'edit' : engine.id}>
              {draft ? (
                <form
                  id="engine-editor"
                  autoComplete="off"
                  spellCheck={false}
                  onSubmit={(event) => {
                    event.preventDefault()
                    if (validation && 'draft' in validation) {
                      update({ type: 'save', id: editor.id, draft: validation.draft })
                    }
                  }}
                >
                  {editor.id === defaultId ? (
                    <div className="engine-edit-default">
                      <h3>Edit default engine</h3>
                      {validation && 'draft' in validation && (
                        <span className="engine-origin" dir="ltr">
                          {new URL(validation.draft.template).origin}
                        </span>
                      )}
                    </div>
                  ) : (
                    <h3>{editor.id ? 'Edit engine' : 'New engine'}</h3>
                  )}
                  <div className="engine-fields">
                    <label>
                      Engine name
                      <input
                        autoFocus
                        value={draft.name}
                        placeholder="Example"
                        maxLength={36}
                        required
                        onChange={(event) => edit('name', event.target.value)}
                      />
                    </label>
                    <label>
                      Shortcut
                      <input
                        value={draft.alias}
                        placeholder="!ex"
                        maxLength={17}
                        required
                        onChange={(event) => edit('alias', event.target.value)}
                      />
                    </label>
                  </div>
                  <div className="engine-address">
                    <div className="line">
                      <label htmlFor="engine-template">Search URL</label>
                      {current && (
                        <button
                          type="button"
                          title={'Use the search field from ' + new URL(current).origin}
                          onClick={() => edit('template', current)}
                        >
                          <Link2 /> Use current search
                        </button>
                      )}
                    </div>
                    <input
                      className="field"
                      id="engine-template"
                      dir="ltr"
                      placeholder="https://example.com/search?q={query}"
                      value={draft.template}
                      aria-describedby="engine-tip"
                      required
                      onChange={(event) => edit('template', event.target.value)}
                    />
                    <small id="engine-tip">
                      Use {'{query}'} or %s once in an HTTPS URL.{' '}
                      {privateMode
                        ? 'Keep personal data out of URLs.'
                        : 'Saved as plain text. Leave out personal data.'}
                    </small>
                  </div>
                </form>
              ) : (
                <>
                  <div>
                    <div className="engine-identity">
                      <span className="engine-mark">
                        <EngineIcon engine={engine.id} />
                      </span>
                      <div>
                        <h3>
                          <bdi>{engine.name}</bdi>
                        </h3>
                        <span className="engine-origin" dir="ltr">
                          {new URL(engine.template).origin}
                        </span>
                      </div>
                      {isDefault && (
                        <span className="engine-default">
                          <Check /> Default
                        </span>
                      )}
                    </div>
                    <p className="engine-destination">
                      {isDefault
                        ? 'Searches without a shortcut go to this site.'
                        : 'Make this your default to send searches without a shortcut here.'}
                    </p>
                  </div>
                  <div className="engine-shortcut">
                    <strong>Address bar shortcut</strong>
                    <p>
                      Start a search with <kbd>{engine.alias}</kbd> followed by a space.
                    </p>
                  </div>
                </>
              )}
              <div className="engine-preview">
                <div className="line">
                  <label htmlFor="engine-sample">Preview query</label>
                  <small>Local preview only</small>
                </div>
                <div className="engine-sample">
                  <Search />
                  {!editing && <kbd>{engine.alias}</kbd>}
                  <input
                    id="engine-sample"
                    ref={preview}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Try a phrase"
                    value={sample}
                    maxLength={160}
                    onChange={(event) => setSample(event.target.value)}
                  />
                </div>
                <div className="engine-preview-url" dir="ltr">
                  {url ||
                    (!sample.trim()
                      ? 'Enter a phrase to preview your search.'
                      : 'Enter a valid search URL and phrase to preview the destination.')}
                </div>
              </div>
            </div>
            {(error || guidance) && (
              <p className="engine-error warning" role={error ? 'alert' : 'status'}>
                {error || guidance}
              </p>
            )}
            <div className="engine-actions">
              {editing ? (
                <>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => {
                      setEditor(undefined)
                      setError('')
                    }}
                  >
                    Cancel
                  </button>
                  <button type="submit" form="engine-editor" className="primary" disabled={busy || !!invalid}>
                    <Check /> Save engine
                  </button>
                </>
              ) : (
                <>
                  {editable && (
                    <IconButton
                      className="warning"
                      title="Delete engine"
                      disabled={busy}
                      onClick={() => setConfirm(true)}
                    >
                      <Trash2 />
                    </IconButton>
                  )}
                  <button
                    className="secondary"
                    aria-label="Duplicate engine"
                    disabled={busy || full}
                    onClick={() => {
                      setError('')
                      setEditor({
                        draft: {
                          name: engine.name.slice(0, 31).toWellFormed().trimEnd() + ' copy',
                          alias: '',
                          template: engine.template,
                        },
                      })
                    }}
                  >
                    <Copy /> Duplicate
                  </button>
                  {editable && (
                    <button
                      className="secondary"
                      aria-label="Edit engine"
                      disabled={busy}
                      onClick={() => {
                        setError('')
                        setEditor({
                          id: engine.id,
                          draft: { name: engine.name, alias: engine.alias, template: engine.template },
                        })
                      }}
                    >
                      <Pencil /> Edit
                    </button>
                  )}
                  {!isDefault && (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => update({ type: 'default', id: engine.id })}
                    >
                      <Check /> Make default
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
        {confirm && (
          <DeleteEngine
            engine={engine}
            isDefault={isDefault}
            cancel={() => setConfirm(false)}
            remove={() => update({ type: 'remove', id: engine.id })}
          />
        )}
      </section>
    </div>
  )
}
