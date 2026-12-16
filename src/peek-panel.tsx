import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Columns2,
  Layers,
  Link2,
  LockKeyhole,
  RotateCw,
  ScanEye,
  ShieldCheck,
  Square,
  SquareArrowOutUpRight,
  TriangleAlert,
  VenetianMask,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { IconButton, SiteIcon } from './common.tsx'
import { peekBounds, type PeekAction } from './peek-model.ts'
import { recoveryMessage } from './recovery-model.ts'
import { linkTarget } from './peek-target.ts'
import { webURL, type State } from './shared.ts'

const viewport = () => peekBounds(window.innerWidth, window.innerHeight)

export function PeekPanel({ state }: { state: State }) {
  const peek = state.peek!
  const [bounds, setBounds] = useState(viewport)
  const field = useRef<HTMLInputElement>(null)
  const controls = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const resize = () => setBounds(viewport())
    window.addEventListener('resize', resize)
    resize()
    const stop = window.elysium.onSignal(({ type }) => {
      if (type === 'peekAddress') {
        field.current?.focus()
        field.current?.select()
      }
      if (type === 'peekControls') controls.current?.querySelector<HTMLButtonElement>('.peek-close')?.focus()
    })
    return () => {
      window.removeEventListener('resize', resize)
      stop()
    }
  }, [])
  const address = webURL(peek.url)
  const source = webURL(peek.source)
  const hover = peek.hover && linkTarget(peek.hover)
  const failure = peek.error && recoveryMessage(peek.error)
  const pending = peek.loading || !!peek.error || !address
  const sound = peek.muted ? 'Unmute preview' : 'Mute preview'
  const title = peek.loading ? 'Loading…' : peek.error ? 'Preview unavailable' : peek.title || address?.host
  const act = (action: PeekAction) => void window.elysium.peek(peek.id, action)

  return (
    <section
      role="dialog"
      aria-label="Link preview"
      className="peek-panel"
      style={{
        paddingLeft: bounds.x,
        gridTemplateColumns: bounds.width + 'px',
        gridTemplateRows: bounds.y - 42 + 'px ' + bounds.height + 'px 1fr',
      }}
    >
      <header className="peek-head" ref={controls}>
        <div className="line peek-heading" title="Move between the page and preview controls (F6)">
          <span className="peek-mark">
            <ScanEye />
          </span>
          <div>
            <h2>Link preview</h2>
            {state.space === 'private' && (
              <small className="line peek-private">
                <VenetianMask /> Private
              </small>
            )}
          </div>
        </div>
        <div className="line peek-nav">
          <IconButton
            title="Back in preview (Alt + Left)"
            aria-label="Back in preview"
            aria-keyshortcuts="Alt+ArrowLeft"
            disabled={!peek.back}
            onClick={() => act('back')}
          >
            <ArrowLeft />
          </IconButton>
          <IconButton
            title="Forward in preview (Alt + Right)"
            aria-label="Forward in preview"
            aria-keyshortcuts="Alt+ArrowRight"
            disabled={!peek.forward}
            onClick={() => act('forward')}
          >
            <ArrowRight />
          </IconButton>
          <IconButton
            title={peek.loading ? 'Stop loading preview (Ctrl + R)' : 'Reload preview (Ctrl + R)'}
            aria-label={peek.loading ? 'Stop loading preview' : 'Reload preview'}
            aria-keyshortcuts="Control+r"
            onClick={() => act('reload')}
          >
            {peek.loading ? <Square /> : <RotateCw />}
          </IconButton>
        </div>
        <div className="line peek-address">
          {address?.protocol === 'https:' && !peek.error ? (
            <LockKeyhole />
          ) : (
            <TriangleAlert className="warning" />
          )}
          <div className="peek-link" dir="ltr" title={peek.url}>
            <input
              ref={field}
              readOnly
              aria-label="Preview address"
              aria-keyshortcuts="Control+l"
              onFocus={(event) => event.currentTarget.select()}
              value={peek.url}
            />
            <div className="peek-url" aria-hidden="true">
              {address && (
                <>
                  <span>{address.protocol}//</span>
                  <strong dir="rtl">
                    <bdi dir="ltr">{address.host}</bdi>
                  </strong>
                  <span>
                    {address.pathname}
                    {address.search}
                    {address.hash}
                  </span>
                </>
              )}
            </div>
          </div>
          {peek.blocked > 0 && (
            <small className="line peek-blocked" title={peek.blocked + ' blocked in this preview'}>
              <ShieldCheck />
              {peek.blocked}
            </small>
          )}
          <IconButton
            title="Copy clean link (Ctrl + Shift + C)"
            aria-label="Copy clean link"
            aria-keyshortcuts="Control+Shift+c"
            disabled={!address}
            onClick={() => act('copy')}
          >
            <Link2 />
          </IconButton>
        </div>
        <IconButton
          title={sound + ' (Ctrl + Shift + M)'}
          aria-label={sound}
          aria-keyshortcuts="Control+Shift+m"
          className="peek-sound"
          onClick={() => act('mute')}
        >
          {peek.muted ? <VolumeX /> : <Volume2 />}
        </IconButton>
        <span className="divider" />
        <IconButton
          className="peek-close"
          title="Close preview (Esc or Ctrl + W)"
          aria-label="Close preview"
          aria-keyshortcuts="Escape Control+w"
          onClick={() => act('close')}
        >
          <X />
        </IconButton>
      </header>
      <div className="peek-viewport" aria-busy={peek.loading}>
        {peek.loading && (
          <div className="peek-error muted">
            <ScanEye />
            <small>
              Opening <bdi>{address?.host}</bdi>…
            </small>
          </div>
        )}
        {failure && (
          <div className="peek-error" role="alert">
            <TriangleAlert className="warning" />
            <h2>{failure.title}</h2>
            <small>{failure.detail}</small>
            {failure.code && <small className="muted">{failure.code}</small>}
            <button className="secondary" onClick={() => act('reload')}>
              <RotateCw />
              Try again
            </button>
          </div>
        )}
      </div>
      <footer className="line peek-foot">
        <div className="line peek-meta">
          <span className="peek-site">
            {hover ? <ArrowUpRight /> : <SiteIcon url={address?.href ?? ''} />}
          </span>
          <div className="peek-caption">
            <strong role="status" title={peek.notice || title}>
              {peek.notice || (hover ? 'Link destination' : <bdi>{title}</bdi>)}
            </strong>
            {hover ? (
              <small className="peek-target" dir="ltr">
                <span dir="rtl">
                  <bdi dir="ltr">{hover.host}</bdi>
                </span>
                <span>{hover.path}</span>
              </small>
            ) : (
              <small className="line peek-source">
                From{' '}
                <span dir="rtl" title={source?.host}>
                  <bdi dir="ltr">{source?.host}</bdi>
                </span>
              </small>
            )}
          </div>
        </div>
        <button
          className="secondary"
          title="Keep in background (Ctrl + Alt + Enter)"
          aria-label="Background"
          aria-keyshortcuts="Control+Alt+Enter"
          disabled={pending}
          onClick={() => act('background')}
        >
          <Layers />
          Background
        </button>
        <button
          className="secondary"
          title="Open in split view (Ctrl + Shift + Enter)"
          aria-label="Split view"
          aria-keyshortcuts="Control+Shift+Enter"
          disabled={pending}
          onClick={() => act('split')}
        >
          <Columns2 />
          Split view
        </button>
        <button
          className="primary"
          title="Keep tab (Ctrl + Enter)"
          aria-label="Keep tab"
          aria-keyshortcuts="Control+Enter"
          disabled={pending}
          onClick={() => act('new')}
        >
          <SquareArrowOutUpRight />
          Keep tab<kbd>Ctrl ↵</kbd>
        </button>
      </footer>
    </section>
  )
}
