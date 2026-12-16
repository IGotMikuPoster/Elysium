import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  BookOpen,
  Camera,
  Cat,
  Check,
  CodeXml,
  Coffee,
  Flame,
  Flower2,
  Gamepad2,
  Heart,
  Leaf,
  Moon,
  Music,
  Pin,
  Plane,
  Play,
  Rocket,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Star,
  Sun,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  badgeColors,
  badgeInk,
  badgePalette,
  badgeSymbols,
  suggestedBadge,
  type SiteBadge,
} from './badge-model.ts'

const symbols: Record<Exclude<SiteBadge['symbol'], 'letter'>, LucideIcon> = {
  star: Star,
  heart: Heart,
  sparkles: Sparkles,
  moon: Moon,
  sun: Sun,
  flame: Flame,
  flower: Flower2,
  leaf: Leaf,
  cat: Cat,
  rocket: Rocket,
  gamepad: Gamepad2,
  music: Music,
  video: Play,
  camera: Camera,
  code: CodeXml,
  book: BookOpen,
  coffee: Coffee,
  bag: ShoppingBag,
  plane: Plane,
}

export function BadgeGlyph({ badge, className = 'site-badge' }: { badge: SiteBadge; className?: string }) {
  const { color, symbol, letter } = badge
  const props = {
    className,
    'data-symbol': symbol,
    'data-color': color,
    'aria-hidden': true,
    style: { backgroundColor: badgePalette[color], color: badgeInk, borderRadius: '25%', strokeWidth: 2.7 },
  }
  if (symbol === 'letter')
    return (
      <svg viewBox="0 0 32 32" {...props}>
        {/* Keep the decorative initial out of copied text and tab names. */}
        <foreignObject width="32" height="32">
          <div className="badge-letter" data-letter={letter} />
        </foreignObject>
      </svg>
    )
  const Icon = symbols[symbol]
  return <Icon viewBox="-4 -4 32 32" {...props} />
}

function label(value: string) {
  return value[0].toUpperCase() + value.slice(1)
}

function move(event: KeyboardEvent<HTMLDivElement>) {
  const buttons = [...event.currentTarget.querySelectorAll('button')]
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  if (index < 0 || event.ctrlKey || event.altKey || event.metaKey) return
  let next
  switch (event.key) {
    case 'ArrowRight':
      next = index + 1
      break
    case 'ArrowLeft':
      next = index - 1
      break
    case 'ArrowUp':
      next = index - badgeColors.length
      break
    case 'ArrowDown':
      next = index + badgeColors.length
      break
    case 'Home':
      next = 0
      break
    case 'End':
      next = buttons.length - 1
      break
    default:
      return
  }
  event.preventDefault()
  const target = buttons[(next + buttons.length) % buttons.length]
  target.focus()
  target.click()
}

export function BadgeEditor({
  host,
  title,
  saved,
  privateMode,
  busy,
  error,
  save,
  close,
}: {
  host: string
  title?: string
  saved?: SiteBadge
  privateMode: boolean
  busy: boolean
  error: string
  save: (value: SiteBadge | null) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const initial = saved ?? suggestedBadge(host)
  const [draft, setDraft] = useState(initial)
  const invalid = draft.symbol === 'letter' && !draft.letter
  const badge = draft.letter ? draft : { ...draft, letter: initial.letter }
  const shade = badgePalette[draft.color]

  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    node.querySelector<HTMLElement>('.badge-symbols [aria-pressed=true]')?.focus()
    return () => node.close()
  }, [])

  return (
    <dialog
      className="bm-dialog badge-editor"
      ref={dialog}
      aria-labelledby="badge-title"
      aria-describedby="badge-host"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) close()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!invalid && !busy) save(badge)
        }}
      >
        <div className="badge-heading">
          <div>
            <h2 id="badge-title">Site icon</h2>
            <small id="badge-host">
              <bdi title={host}>{host}</bdi>
              {privateMode && <span>Private session only</span>}
            </small>
          </div>
          <button
            type="button"
            className="icon"
            aria-label="Close site icon editor"
            disabled={busy}
            onClick={close}
          >
            <X />
          </button>
        </div>

        <div
          className="badge-preview"
          aria-hidden="true"
          style={{ backgroundImage: 'radial-gradient(circle at 8% 50%, ' + shade + '27, transparent 56%)' }}
        >
          <BadgeGlyph badge={badge} />
          <div className="badge-pinned">
            <BadgeGlyph badge={badge} />
            <Pin />
          </div>
          <div className="badge-tab">
            <BadgeGlyph badge={badge} />
            <bdi>{title || host}</bdi>
            <X />
          </div>
        </div>

        <div>
          <div className="badge-heading">
            <strong>Symbol</strong>
            <label>
              {invalid ? 'Enter A–Z or 0–9' : 'Letter or number'}
              <input
                aria-label="Letter or number"
                aria-invalid={invalid}
                maxLength={1}
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                value={draft.letter}
                onFocus={(event) => event.currentTarget.select()}
                onClick={(event) => event.currentTarget.select()}
                onChange={(event) => {
                  const value = event.currentTarget.value
                  const letter = /^[A-Za-z0-9]$/.test(value) ? value.toUpperCase() : ''
                  setDraft({ ...draft, symbol: 'letter', letter })
                }}
              />
            </label>
          </div>
          <div className="badge-choices badge-symbols" role="group" aria-label="Symbol" onKeyDown={move}>
            {badgeSymbols.map((symbol) => {
              const Icon = symbol === 'letter' ? null : symbols[symbol]
              const active = draft.symbol === symbol
              return (
                <button
                  key={symbol}
                  type="button"
                  aria-label={label(symbol)}
                  title={label(symbol)}
                  disabled={busy}
                  aria-pressed={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setDraft({ ...badge, symbol })}
                >
                  {Icon ? <Icon /> : badge.letter}
                </button>
              )
            })}
          </div>
        </div>
        <div>
          <div className="badge-heading">
            <strong>Color</strong>
            <small>{label(draft.color)}</small>
          </div>
          <div className="badge-choices badge-colors" role="group" aria-label="Color" onKeyDown={move}>
            {badgeColors.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={label(color)}
                title={label(color)}
                disabled={busy}
                aria-pressed={color === draft.color}
                tabIndex={color === draft.color ? 0 : -1}
                onClick={() => setDraft({ ...draft, color })}
              >
                <span style={{ background: badgePalette[color], color: badgeInk }}>
                  {color === draft.color && <Check />}
                </span>
              </button>
            ))}
          </div>
        </div>

        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
        <div className="badge-actions">
          <button type="button" disabled={!saved || busy} onClick={() => save(null)}>
            <RotateCcw />
            Use default icon
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || invalid}>
            <Check />
            Save icon
          </button>
        </div>
      </form>
    </dialog>
  )
}
