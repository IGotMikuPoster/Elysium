import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Ellipsis,
  ImagePlus,
  Keyboard,
  Minus,
  Moon,
  Orbit,
  Palette,
  PanelTopDashed,
  Pencil,
  Pipette,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Settings as Gear,
  Square,
  Sun,
  Trash2,
  VenetianMask,
  X,
} from 'lucide-react'
import { builtins, engineFor } from './search-engines.ts'
import {
  themes,
  type Preferences,
  type State,
  type ThemeDraft,
  type CustomTheme,
  type ThemeRequest,
} from './shared.ts'
import { IconButton, Mark, send, panel } from './common.tsx'
import { WallpaperLayer } from './wallpaper-panel.tsx'
import { ColorPicker } from './color-picker.tsx'
import { MAX_THEMES, MAX_THEME_NAME, paletteFor, themeColors, validateTheme } from './theme-model.ts'
import { ThemeGrid, colorProps, themeName } from './theme-style.tsx'

function Settings({ prefs, space, active }: Pick<State, 'prefs' | 'space' | 'active'>) {
  const layout = prefs.tabLayout
  return (
    <div className="theme-settings">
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
      <label className="line">
        Ctrl + Tab
        <select
          aria-label="Ctrl + Tab"
          value={prefs.switchMode}
          onChange={(event) => send({ type: 'pref', key: 'switchMode', value: event.target.value })}
        >
          <option value="ordered">Tab order</option>
          <option value="recent">Recently used</option>
          <option value="instant">Instant switch</option>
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
        Bookmarks bar
        <select
          aria-label="Bookmarks bar"
          value={prefs.bookmarkBar}
          onChange={(event) => {
            const mode = event.target.value
            if (mode === 'always' || mode === 'home' || mode === 'off')
              void window.elysium.bookmarkBar(space, active, { type: 'mode', mode })
          }}
        >
          <option value="off">Hidden</option>
          <option value="home">New tabs only</option>
          <option value="always">Always</option>
        </select>
      </label>
      <div className="line engine-setting">
        <label htmlFor="search-default">Search engine</label>
        <select
          id="search-default"
          title={engineFor(prefs.engine, prefs.customEngines)?.name}
          value={prefs.engine}
          onChange={(event) => send({ type: 'pref', key: 'engine', value: event.target.value })}
        >
          {[...builtins, ...prefs.customEngines].map(({ id, name, template }) => (
            <option key={id} value={id} title={new URL(template).origin}>
              {name}
            </option>
          ))}
        </select>
        <IconButton title="Manage search engines" onClick={() => panel('engines')}>
          <SlidersHorizontal />
        </IconButton>
      </div>
      <button className="line edit-toolbar" onClick={() => panel('settings')}>
        <Gear /> Default browser and updates <ChevronRight />
      </button>
      <button className="line edit-toolbar" onClick={() => panel('toolbar')}>
        <PanelTopDashed /> Customize toolbar <ChevronRight />
      </button>
      <button className="line edit-toolbar" onClick={() => panel('hotkeys')}>
        <Keyboard /> Keyboard shortcuts <ChevronRight />
      </button>
      <div className="rule" />
      {(
        [
          ['glow', 'Background glow'],
          ['links', 'Show shortcuts'],
          ['favoriteShortcuts', 'Use favorites as shortcuts'],
          ['clock', 'Show date and time'],
          ['webIcons', 'Load icons from websites'],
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

type Colors = ReturnType<typeof themeColors>

function Preview({
  colors,
  prefs,
  wallpaper,
}: {
  colors: Colors
  prefs: Preferences
  wallpaper: State['wallpaper']
}) {
  const { vertical, side, compact } = prefs.tabLayout
  return (
    <div className="theme-preview" {...colorProps(colors)} aria-hidden="true">
      <div className="preview-tabs">
        <Mark />
        {!vertical && (
          <>
            <span>
              <Mark /> New tab <X />
            </span>
            <Plus />
          </>
        )}
        <i className="spacer" />
        <Minus />
        <Square />
        <X />
      </div>
      <div className="preview-nav">
        <ArrowLeft />
        <ArrowRight />
        <RotateCcw />
        <div>
          <Search />
          <span>Search with {engineFor(prefs.engine, prefs.customEngines)?.name}</span>
        </div>
        <Ellipsis />
      </div>
      <div className="preview-content" data-side={side}>
        {vertical && (
          <div className={'preview-sidebar' + (compact ? ' compact' : '')}>
            <div>
              <Mark />
              {!compact && 'New tab'}
            </div>
            <Plus />
          </div>
        )}
        <div className="preview-surface" data-align={wallpaper?.settings.align}>
          {wallpaper && <WallpaperLayer image={wallpaper} preview />}
          <div className="preview-center">
            <div className="preview-title">
              <Mark />
              Elysium
            </div>
            <div className="preview-search">
              <Search />
              <i />
            </div>
            {prefs.links && (
              <div className="preview-tiles">
                {Array.from({ length: 6 }, (_, i) => (
                  <i key={i} />
                ))}
              </div>
            )}
          </div>
          {prefs.clock && <i className="preview-clock" />}
          <SlidersHorizontal />
        </div>
      </div>
    </div>
  )
}

function PaletteDetails({ colors, draft, glow }: { colors: Colors; draft: ThemeDraft; glow: boolean }) {
  const adjusted = colors.accent !== draft.accent || colors.base !== draft.base
  return (
    <div className="palette-details">
      <strong>Browser colors</strong>
      {(
        [
          ['Base', colors.base],
          ['Accent', colors.accent],
          ['Text', colors.ink],
        ] as const
      ).map(([label, hex]) => (
        <div key={label} className="line">
          <i style={{ backgroundColor: hex }} />
          {label}
          <code>{hex.toUpperCase()}</code>
        </div>
      ))}
      <small>
        {adjusted
          ? 'The base or accent has been adjusted to keep text readable. Your original colors stay editable.'
          : 'Elysium adjusts text and accent colors for readability as you edit.'}
      </small>
      {!glow && <small>Turn on Background glow in Customize to see the glow.</small>}
    </div>
  )
}

function ConfirmDelete({
  theme,
  uses,
  privateMode,
  busy,
  cancel,
  submit,
}: {
  theme: CustomTheme
  uses: number
  privateMode: boolean
  busy: boolean
  cancel: () => void
  submit: () => void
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
      className="bm-dialog theme-confirm"
      aria-labelledby="delete-theme-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) cancel()
      }}
    >
      <h2 id="delete-theme-title">
        Delete <bdi>{theme.name}</bdi>?
      </h2>
      <p>
        {privateMode
          ? 'Private will switch back to Graphite.'
          : uses === 1
            ? 'This Space will switch to Amethyst.'
            : `All ${uses} Spaces using this theme will switch to Amethyst.`}
      </p>
      <div className="line bm-actions">
        <button className="secondary" disabled={busy} onClick={cancel}>
          Cancel
        </button>
        <button className="danger" disabled={busy} onClick={submit}>
          {privateMode ? 'Delete in Private' : 'Delete everywhere'}
        </button>
      </div>
    </dialog>
  )
}

type Editing = { id?: CustomTheme['id']; draft: ThemeDraft; initial: ThemeDraft }
export function Customize({ state }: { state: State }) {
  const { prefs, space, customThemes } = state
  const privateMode = space === 'private'
  const active = state.spaces.find((item) => item.id === space)!
  const uses = state.spaces.filter((item) => item.theme === prefs.theme).length
  const current = customThemes.find((entry) => entry.id === prefs.theme)
  const [editing, setEditing] = useState<Editing>()
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [valid, setValid] = useState(true)
  const [revision, setRevision] = useState(0)
  const original = paletteFor(prefs.theme, customThemes)
  const colors = themeColors(editing?.draft ?? original)
  const title = editing ? editing.draft.name.trim() || 'Untitled theme' : themeName(prefs.theme, customThemes)
  const validation = editing ? validateTheme(editing.draft, customThemes, editing.id) : null
  const issue = validation && 'error' in validation ? validation.error : ''
  const full = customThemes.length >= MAX_THEMES
  const section = useRef<HTMLElement>(null)

  function cancel() {
    setEditing(undefined)
    setError('')
    setValid(true)
  }
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || busy || confirm) return
      if (editing) cancel()
      else panel(null)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [editing, busy, confirm])

  useLayoutEffect(() => {
    if (editing || busy || confirm) return
    const selected = section.current?.querySelector<HTMLButtonElement>('.theme-grid [aria-pressed=true]')
    selected?.focus({ preventScroll: true })
    selected?.scrollIntoView({ block: 'nearest' })
  }, [!!editing, busy, confirm, prefs.theme])

  function start(existing?: CustomTheme, palette = original) {
    const draft = { ...palette, name: existing?.name ?? '' }
    setEditing({ id: existing?.id, draft, initial: draft })
    setError('')
    setValid(true)
  }
  async function change(request: ThemeRequest) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await window.elysium.themes(space, request)
      if (result.error) setError(result.error)
      else cancel()
    } catch {
      setError('Could not update this theme. Please try again.')
    } finally {
      setBusy(false)
      setConfirm(false)
    }
  }
  const choose = (theme: Preferences['theme']) => {
    if (theme !== prefs.theme) void change({ type: 'apply', theme })
  }

  return (
    <div
      className="shade customize-shade"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !editing && !confirm && !busy) panel(null)
      }}
    >
      <section ref={section} className="dialog themes" role="dialog" aria-label="Customize">
        <header>
          <Palette />
          <h2>Customize</h2>
          <span className="theme-space">
            {privateMode ? <VenetianMask /> : <Orbit />}
            <bdi>{active.name}</bdi>
          </span>
          {privateMode && <small>Themes last until Private ends</small>}
          <IconButton title="Close panel" disabled={busy} onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>
        {error && (
          <p role="alert" className="theme-error warning">
            {error}
          </p>
        )}
        <div className="theme-body">
          {editing ? (
            <form
              className="theme-form"
              onSubmit={(event) => {
                event.preventDefault()
                if (valid && !issue) void change({ type: 'save', ...editing })
              }}
            >
              <div className="theme-heading">
                <strong>{editing.id ? 'Edit theme' : 'Create theme'}</strong>
                <button
                  type="button"
                  className="theme-action"
                  onClick={() => {
                    setEditing({ ...editing, draft: { ...editing.initial, name: editing.draft.name } })
                    setRevision((value) => value + 1)
                    setValid(true)
                  }}
                >
                  <RotateCcw />
                  Reset colors
                </button>
              </div>
              <label>
                Theme name
                <input
                  autoFocus
                  className="field"
                  placeholder="Name your theme"
                  value={editing.draft.name}
                  autoComplete="off"
                  maxLength={MAX_THEME_NAME}
                  onChange={(event) =>
                    setEditing({ ...editing, draft: { ...editing.draft, name: event.target.value } })
                  }
                />
              </label>
              {issue && editing.draft.name && (
                <small className="warning" role="alert">
                  {issue}
                </small>
              )}
              <ColorPicker
                key={revision}
                value={editing.draft}
                onChange={(palette) => setEditing({ ...editing, draft: { ...editing.draft, ...palette } })}
                onValidityChange={setValid}
              />
              {editing.id && uses > 1 && <small>Saving updates all {uses} Spaces using this theme.</small>}
              <div className="line theme-buttons">
                <button type="button" className="secondary" onClick={cancel} disabled={busy}>
                  Cancel
                </button>
                <button className="primary" disabled={busy || !valid || !!issue}>
                  Save theme
                </button>
              </div>
            </form>
          ) : (
            <div className="theme-gallery">
              <div className="theme-heading">
                <strong>Color themes</strong>
                <button className="theme-action" onClick={() => start()} disabled={busy || full}>
                  <Plus />
                  Create theme
                </button>
              </div>
              {!privateMode && (
                <div className="theme-picture-actions">
                  <button className="theme-action" disabled={busy} onClick={() => panel('wallpaper')}>
                    <ImagePlus /> New tab background
                    {!state.wallpaper && <ChevronRight className="theme-picture-open" />}
                  </button>
                  {state.wallpaper && (
                    <button
                      className="theme-action"
                      disabled={busy || full}
                      onClick={() => start(undefined, state.wallpaper?.palette)}
                    >
                      <Pipette /> Create theme from picture
                    </button>
                  )}
                </div>
              )}
              {full && <small>All {MAX_THEMES} slots are full. Delete a theme to make room.</small>}
              <div className="theme-list">
                {!!customThemes.length && (
                  <>
                    <div className="theme-section">My themes</div>
                    <ThemeGrid
                      themes={customThemes.map((item) => item.id)}
                      active={prefs.theme}
                      library={customThemes}
                      choose={choose}
                      disabled={busy}
                    />
                    <div className="theme-section">Presets</div>
                  </>
                )}
                <ThemeGrid
                  themes={themes}
                  active={prefs.theme}
                  library={customThemes}
                  choose={choose}
                  disabled={busy}
                />
              </div>
            </div>
          )}
          <div className="theme-inspector">
            <Preview colors={colors} prefs={prefs} wallpaper={state.wallpaper} />
            <div className="theme-caption line">
              {colors.tone === 'dark' ? <Moon /> : <Sun />}
              <strong title={title}>
                <bdi>{title}</bdi>
              </strong>
              <i className="spacer" />
              {editing ? (
                <small>Live preview</small>
              ) : current ? (
                <>
                  <button className="theme-action" onClick={() => start(current)} disabled={busy}>
                    <Pencil />
                    Edit theme
                  </button>
                  <IconButton title="Delete theme" onClick={() => setConfirm(true)} disabled={busy}>
                    <Trash2 />
                  </IconButton>
                </>
              ) : (
                <small>{colors.tone === 'dark' ? 'Dark' : 'Light'} theme</small>
              )}
            </div>
            {editing ? (
              <PaletteDetails draft={editing.draft} colors={colors} glow={prefs.glow} />
            ) : (
              <Settings space={space} prefs={prefs} active={state.active} />
            )}
          </div>
        </div>
        {confirm && current && (
          <ConfirmDelete
            theme={current}
            uses={uses}
            privateMode={privateMode}
            busy={busy}
            cancel={() => setConfirm(false)}
            submit={() => void change({ type: 'remove', id: current.id })}
          />
        )}
      </section>
    </div>
  )
}
