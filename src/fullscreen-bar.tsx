import { useRef } from 'react'
import { Minimize, Search, VenetianMask } from 'lucide-react'
import { Mark, send } from './common.tsx'
import type { State } from './shared.ts'

export function FullscreenBar({ state, message }: { state: State; message: string }) {
  if (!state.fullscreen?.bar) return null
  return <Controls message={message} screen={state.fullscreen} privateMode={state.space === 'private'} />
}

function Controls({
  screen,
  privateMode,
  message,
}: {
  message: string
  screen: NonNullable<State['fullscreen']>
  privateMode: boolean
}) {
  // Keep the bar open until both pointer and keyboard focus have left it.
  const held = useRef({ pointer: false, focus: false })
  function hold(source: 'pointer' | 'focus', value: boolean) {
    const active = held.current
    const before = active.pointer || active.focus
    active[source] = value
    const inside = active.pointer || active.focus
    if (inside !== before) send({ type: 'fullscreenHover', inside })
  }
  return (
    <section
      className="fullscreen-bar"
      aria-label="Full screen controls"
      onPointerEnter={() => hold('pointer', true)}
      onPointerLeave={() => hold('pointer', false)}
      onPointerCancel={() => hold('pointer', false)}
      onFocus={() => hold('focus', true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) hold('focus', false)
      }}
    >
      <div className="fullscreen-brand">
        <Mark />
        <strong>Elysium</strong>
        {privateMode && (
          <span className="fullscreen-private">
            <VenetianMask />
            Private
          </span>
        )}
      </div>
      <div className="fullscreen-source" role="status" aria-atomic="true">
        <span title={message || undefined}>
          {message || (screen.kind === 'page' ? 'Page full screen' : 'Browser full screen')}
        </span>
        <span className="fullscreen-origin" title={screen.origin} dir="rtl">
          <bdi dir="ltr">{screen.origin || 'New tab'}</bdi>
        </span>
      </div>
      <button
        type="button"
        className="fullscreen-address"
        aria-label="Show address bar"
        aria-keyshortcuts="Control+l"
        title="Show address bar (Ctrl + L)"
        onClick={() => send({ type: 'fullscreenControls' })}
      >
        <Search />
        <span>Show address bar</span>
      </button>
      <button
        type="button"
        className="fullscreen-exit"
        aria-label="Exit full screen"
        aria-keyshortcuts="Escape F11"
        title="Exit full screen (Esc or F11)"
        onClick={() => send({ type: 'exitFullscreen' })}
      >
        <Minimize />
        Exit full screen
        <kbd>Esc</kbd>
      </button>
    </section>
  )
}
