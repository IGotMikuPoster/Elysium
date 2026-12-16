import { useLayoutEffect, useRef } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Columns2,
  LayoutGrid,
  Moon,
  Pin,
  TriangleAlert,
  VenetianMask,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { IconButton, SiteIcon, send } from './common.tsx'
import { spaceIconMap } from './spaces.tsx'
import type { State, Tab, TabGroup } from './shared.ts'
import { switchColumns, switchPageSize, type SwitchAction, type SwitchOrder } from './switcher-model.ts'

function TabCard({
  tab,
  group,
  current,
  split,
  selected,
  position,
  total,
  open,
}: {
  tab: Tab
  group?: TabGroup
  current: boolean
  split: boolean
  selected: boolean
  position: number
  total: number
  open: () => void
}) {
  const host = URL.parse(tab.url)?.host || 'Elysium'
  const title = tab.title || host
  const label = [
    title,
    host,
    current && 'Current tab',
    group?.name,
    tab.pinned && 'Pinned',
    split && 'Split view',
    tab.parked && 'Sleeping',
    tab.muted ? 'Muted' : tab.audible && 'Playing audio',
    tab.error && 'Page unavailable',
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <button
      type="button"
      role="option"
      tabIndex={-1}
      className="switcher-card"
      data-tab={tab.id}
      data-tab-color={group?.color}
      id={'switcher-tab-' + tab.id}
      aria-label={label}
      aria-current={current}
      aria-selected={selected}
      aria-posinset={position}
      aria-setsize={total}
      title={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={open}
    >
      <span className="switcher-status" aria-hidden="true">
        {current && <span className="switcher-current">Current</span>}
        {group && (
          <span className="switcher-group">
            <i />
            <bdi>{group.name}</bdi>
          </span>
        )}
        <span className="spacer" />
        {tab.pinned && <Pin />}
        {split && <Columns2 />}
        {tab.parked && <Moon />}
        {tab.muted ? <VolumeX /> : tab.audible && <Volume2 className="switcher-playing" />}
        {tab.error && <TriangleAlert />}
        {selected && (
          <span className="switcher-check">
            <Check />
          </span>
        )}
      </span>
      <span className="switcher-icon">
        <SiteIcon tab={tab.id} url={tab.url} />
      </span>
      <span className="switcher-text">
        <bdi className="switcher-title">{title}</bdi>
        <bdi className="switcher-host" dir="ltr">
          {host}
        </bdi>
      </span>
    </button>
  )
}

export function SwitcherPanel({ state }: { state: State }) {
  const grid = useRef<HTMLDivElement>(null)
  const session = state.switcher
  useLayoutEffect(() => {
    grid.current?.focus({ preventScroll: true })
  }, [session?.id, session?.selected])
  if (!session) return null
  const { id, ids, selected, held, order } = session
  const cursor = ids.indexOf(selected)
  const count = ids.length
  const tabs = new Map(state.tabs.map((tab) => [tab.id, tab]))
  if (cursor < 0 || !tabs.has(selected)) return null
  const groups = new Map(state.tabGroups.map((group) => [group.id, group]))
  const space = state.spaces.find((s) => s.id === state.space)
  const SpaceIcon = state.space === 'private' ? VenetianMask : spaceIconMap[space?.icon ?? 'Orbit']
  const page = Math.floor(cursor / switchPageSize)
  const pages = Math.ceil(count / switchPageSize)
  const start = page * switchPageSize
  const visible = ids.slice(start, start + switchPageSize)
  const action = (action: SwitchAction) => send({ type: 'switchTab', id, action })
  const cancel = () => action({ type: 'cancel' })
  const chooseOrder = (value: SwitchOrder) => {
    action({ type: 'order', value })
    grid.current?.focus({ preventScroll: true })
  }
  return (
    <div
      className="shade switcher-shade"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) cancel()
      }}
    >
      <section
        className="dialog switcher-panel"
        role="dialog"
        aria-labelledby="switcher-heading"
        data-columns={Math.min(count, switchColumns)}
      >
        <header>
          <div className="switcher-heading">
            <h2 id="switcher-heading">Tab switcher</h2>
            <small>
              <SpaceIcon />
              <bdi>{space?.name}</bdi>
              <span>·</span>
              {count} {count === 1 ? 'tab' : 'tabs'}
            </small>
          </div>
          <div role="group" aria-label="Switching order" className="switcher-order">
            <button type="button" aria-pressed={order === 'ordered'} onClick={() => chooseOrder('ordered')}>
              <LayoutGrid />
              Tab order
            </button>
            <button type="button" aria-pressed={order === 'recent'} onClick={() => chooseOrder('recent')}>
              <Clock3 />
              Recently used
            </button>
          </div>
          <IconButton title="Close tab switcher" onClick={cancel}>
            <X />
          </IconButton>
        </header>
        <div
          ref={grid}
          className="switcher-grid"
          data-paged={pages > 1}
          tabIndex={0}
          role="listbox"
          aria-label="Open tabs"
          aria-describedby="switcher-keys"
          aria-activedescendant={'switcher-tab-' + selected}
          style={{
            gridTemplateColumns:
              'repeat(' + Math.min(visible.length, switchColumns) + ', minmax(0, var(--column-width)))',
          }}
          onKeyDown={(event) => {
            if (held || event.target !== event.currentTarget || event.nativeEvent.isComposing) return
            if (event.altKey || event.ctrlKey || event.metaKey) return
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              if (!event.repeat) action({ type: 'open', tab: selected })
            }
          }}
        >
          {visible.map((tabId, index) => {
            const tab = tabs.get(tabId)
            return (
              tab && (
                <TabCard
                  key={tab.id}
                  tab={tab}
                  group={tab.group ? groups.get(tab.group) : undefined}
                  selected={tab.id === selected}
                  split={!!state.split?.ids.includes(tab.id)}
                  current={tab.id === state.active}
                  position={start + index + 1}
                  total={count}
                  open={() => action({ type: 'open', tab: tab.id })}
                />
              )
            )
          })}
        </div>
        <div className="switcher-footer">
          <div className="switcher-keys" id="switcher-keys">
            <span className="switcher-commit">
              {held ? (
                <>
                  Release <kbd>Ctrl</kbd> to switch
                </>
              ) : (
                <>
                  <kbd>Enter</kbd> to switch
                </>
              )}
            </span>
            <span>
              <kbd aria-label="Arrow keys">
                <ArrowLeft />
                <ArrowRight />
              </kbd>{' '}
              Move
            </span>
            <span>
              <kbd>Esc</kbd> Cancel
            </span>
          </div>
          <div className="switcher-page">
            {pages > 1 && (
              <IconButton
                title="Previous page"
                aria-keyshortcuts="PageUp"
                disabled={page === 0}
                onClick={() => action({ type: 'page', step: -1 })}
              >
                <ChevronLeft />
              </IconButton>
            )}
            <span aria-live="polite" aria-atomic="true">
              {pages > 1 ? 'Page ' + (page + 1) + ' of ' + pages : cursor + 1 + ' of ' + count}
            </span>
            {pages > 1 && (
              <IconButton
                title="Next page"
                disabled={page === pages - 1}
                aria-keyshortcuts="PageDown"
                onClick={() => action({ type: 'page', step: 1 })}
              >
                <ChevronRight />
              </IconButton>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
