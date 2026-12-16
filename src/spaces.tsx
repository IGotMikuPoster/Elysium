import { useState } from 'react'
import {
  Archive,
  ArrowRightFromLine,
  BriefcaseBusiness,
  Check,
  ChevronDown,
  Code2,
  Gamepad2,
  GraduationCap,
  Headphones,
  Lightbulb,
  Orbit,
  Pencil,
  Plane,
  Plus,
  VenetianMask,
  Volume2,
} from 'lucide-react'
import { spaceIcons, themes, type State, type SpaceMeta } from './shared.ts'
import { ThemeGrid, themeName, themeProps } from './theme-style.tsx'
import { IconButton, send, panel } from './common.tsx'
import { binding } from './hotkey-model.ts'
import { toolTitle } from './toolbar-items.tsx'

export const spaceIconMap = {
  Orbit,
  Work: BriefcaseBusiness,
  Music: Headphones,
  Study: GraduationCap,
  Games: Gamepad2,
  Ideas: Lightbulb,
  Code: Code2,
  Travel: Plane,
}

export function SpaceButton({ state }: { state: State }) {
  const space = state.spaces.find((s) => s.id === state.space)!
  const Icon = space.id === 'private' ? VenetianMask : spaceIconMap[space.icon]
  return (
    <button
      className={'space-button' + (state.space === 'private' ? ' incognito' : '')}
      aria-label={'Spaces · ' + space.name}
      aria-expanded={state.panel === 'spaces'}
      title={toolTitle(state.prefs.hotkeys, 'spaces') + ' · ' + space.name}
      onClick={() => panel(state.panel === 'spaces' ? null : 'spaces')}
    >
      <Icon />
      <span>{space.name}</span>
      <ChevronDown />
    </button>
  )
}

export function Spaces({ state }: { state: State }) {
  const [draft, setDraft] = useState<SpaceMeta>()
  const [merge, setMerge] = useState(false)
  const personal = state.spaces[0]
  const library = state.space === 'private' ? [] : state.customThemes
  const privateSpace = state.spaces.find((s) => s.id === 'private')
  const savedShortcut = binding(state.prefs.hotkeys, 'saved')
  if (draft) {
    const duplicate = draft.name.trim().toLowerCase().replace(/\s+/g, ' ')
    const taken =
      duplicate === 'private' ||
      state.spaces.some((s) => s.id !== draft.id && s.name.toLowerCase() === duplicate)
    if (merge)
      return (
        <div className="space-editor">
          <strong>
            Merge {draft.name} into {personal.name}?
          </strong>
          <p className="muted">
            All open tabs will move to {personal.name}. The old Space, its history and its background will be
            removed.
          </p>
          <div className="actions">
            <button className="secondary" onClick={() => setMerge(false)}>
              Cancel
            </button>
            <button className="primary" onClick={() => send({ type: 'removeSpace', space: draft.id })}>
              Merge tabs
            </button>
          </div>
        </div>
      )
    return (
      <form
        className="space-editor"
        onSubmit={(event) => {
          event.preventDefault()
          if (!taken && duplicate) send({ type: 'editSpace', ...draft, id: draft.id || undefined })
        }}
      >
        <label>
          {draft.id ? 'Edit Space' : 'New Space'}
          <input
            aria-label="Space name"
            autoFocus
            autoComplete="off"
            className="field"
            placeholder="Name your Space"
            maxLength={32}
            required
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </label>
        {taken && <small className="warning">That name is already in use.</small>}
        <strong>Icon</strong>
        <div className="space-icons">
          {spaceIcons.map((icon) => {
            const Glyph = spaceIconMap[icon]
            return (
              <button
                type="button"
                key={icon}
                title={icon}
                aria-label={icon}
                aria-pressed={draft.icon === icon}
                onClick={() => setDraft({ ...draft, icon })}
              >
                <Glyph />
              </button>
            )
          })}
        </div>
        <strong>Color theme</strong>
        <ThemeGrid
          themes={[...themes, ...library.map((entry) => entry.id)]}
          library={library}
          active={draft.theme}
          choose={(theme) => setDraft({ ...draft, theme })}
        />
        {state.space === 'private' && (
          <small>Switch to a regular Space to choose from your saved themes.</small>
        )}
        <div className="actions">
          {draft.id && draft.id !== personal.id && (
            <button type="button" className="secondary" onClick={() => setMerge(true)}>
              Merge…
            </button>
          )}
          <div className="spacer" />
          <button type="button" className="secondary" onClick={() => setDraft(undefined)}>
            Cancel
          </button>
          <button className="primary" disabled={!duplicate || taken}>
            {draft.id ? 'Save changes' : 'Create Space'}
          </button>
        </div>
      </form>
    )
  }
  return (
    <div className="space-body">
      <div className="space-list">
        {state.spaces
          .filter((s) => s.id !== 'private')
          .map((space) => {
            const active = state.space === space.id
            const Icon = spaceIconMap[space.icon]
            return (
              <div key={space.id} className={'space-row' + (active ? ' current' : '')}>
                <button
                  className="space-target"
                  aria-label={'Switch to ' + space.name}
                  aria-pressed={active}
                  onClick={() => send({ type: 'chooseSpace', space: space.id })}
                >
                  <span className="space-glyph" {...themeProps(space.theme, library)}>
                    <Icon />
                  </span>
                  <span className="space-name">
                    <strong>{space.name}</strong>
                    <small>
                      {space.count} {space.count === 1 ? 'tab' : 'tabs'} ·{' '}
                      <bdi>{themeName(space.theme, library)}</bdi>
                    </small>
                  </span>
                  {space.playing && <Volume2 />}
                  {active && <Check />}
                </button>
                {!active && state.space !== 'private' && (
                  <IconButton
                    title={'Move current tab to ' + space.name}
                    onClick={() => send({ type: 'transfer', id: state.active, space: space.id })}
                  >
                    <ArrowRightFromLine />
                  </IconButton>
                )}
                <IconButton
                  title={'Edit ' + space.name}
                  onClick={() =>
                    setDraft({ name: space.name, id: space.id, theme: space.theme, icon: space.icon })
                  }
                >
                  <Pencil />
                </IconButton>
              </div>
            )
          })}
      </div>
      <div className="space-tools">
        <button
          className="secondary"
          onClick={() =>
            setDraft({
              id: '',
              name: '',
              icon: 'Work',
              theme: themes[(state.spaces.length + 1) % themes.length],
            })
          }
        >
          <Plus />
          New Space
        </button>
        <kbd>Ctrl + Alt + ← / →</kbd>
      </div>
      <small>Regular Spaces share website sign-ins, bookmarks and passwords.</small>
      <div className="rule" />
      <div className="space-tools">
        {state.space === 'private' ? (
          <strong>
            <VenetianMask />
            Private · {privateSpace?.count} open
          </strong>
        ) : (
          <button className="secondary" onClick={() => send({ type: 'private' })}>
            <VenetianMask />
            {privateSpace ? 'Return to Private' : 'Open Private'}
          </button>
        )}
        {privateSpace ? (
          <button className="danger" onClick={() => send({ type: 'endPrivate' })}>
            End Private
          </button>
        ) : (
          <kbd>Ctrl Shift N</kbd>
        )}
      </div>
      <small>
        Private keeps site data separate. Ending it closes its tabs and cancels pending downloads. Saved files
        stay on disk.
      </small>
      <div className="rule" />
      {state.space !== 'private' && (
        <div className="space-tools">
          <button className="secondary" onClick={() => panel('saved')}>
            <Archive /> Saved sessions
          </button>
          {savedShortcut && <kbd>{savedShortcut}</kbd>}
        </div>
      )}
      <label className="line">
        Restore tabs on startup
        <input
          type="checkbox"
          role="switch"
          checked={state.restoreTabs}
          disabled={!state.restoreAvailable && !state.restoreTabs}
          onChange={(event) => send({ type: 'restoreTabs', enabled: event.target.checked })}
        />
      </label>
      <small>
        {state.restoreAvailable
          ? 'Windows protects regular tab addresses and layouts on this device. URLs can include private details. Turning this off deletes only the startup copy. Named sessions are kept.'
          : 'Windows protection is unavailable. Tab restore is disabled.'}
      </small>
      {state.restoreError && (
        <small role="alert" className="warning">
          {state.restoreError}
        </small>
      )}
    </div>
  )
}
