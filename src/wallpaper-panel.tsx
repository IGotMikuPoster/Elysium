import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import {
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  ArrowUpRight,
  Bookmark,
  ChevronDown,
  Clock3,
  Crosshair,
  Expand,
  Image,
  ImagePlus,
  LockKeyhole,
  Orbit,
  Palette,
  Plus,
  RotateCcw,
  Shrink,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import {
  defaultWallpaperSettings,
  type State,
  type Wallpaper,
  type WallpaperRequest,
  type WallpaperSettings,
} from './shared.ts'
import { EngineIcon, IconButton, Mark, SiteIcon, panel } from './common.tsx'
import { themeName } from './theme-style.tsx'
import { CHROME_HEIGHT, railLayout } from './workspace.ts'

export function WallpaperLayer({ image, preview }: { image: Wallpaper; preview?: boolean }) {
  const { x, y, fit, zoom, blur, tint } = image.settings
  const position = `${x}% ${y}%`
  // Scale blur down in the small Customize thumbnail. The editor scales its entire scene instead.
  const radius = preview ? `min(${blur}px, ${blur / 14}cqw)` : `${blur}px`
  return (
    <div className="wallpaper-layer" aria-hidden="true">
      <img
        key={image.token}
        draggable={false}
        alt=""
        src={'elysium://shell/wallpaper/' + image.token}
        style={{
          objectFit: fit,
          objectPosition: position,
          transformOrigin: position,
          transform: `scale(${zoom / 100})`,
          filter: blur ? `blur(${radius})` : 'none',
          opacity: 1 - tint / 100,
        }}
        onError={(event) => {
          event.currentTarget.hidden = true
        }}
      />
    </div>
  )
}

function percent(value: number) {
  return Math.min(100, Math.max(0, Math.round(value)))
}

type Adjust = (values: Partial<WallpaperSettings>) => void

function Preview({
  state,
  image,
  adjust,
  disabled,
}: {
  state: State
  image?: Wallpaper
  adjust: Adjust
  disabled: boolean
}) {
  const { prefs } = state
  const { x, y, align } = image?.settings ?? defaultWallpaperSettings
  const links = prefs.favoriteShortcuts ? state.favoriteLinks : prefs.shortcuts
  const frame = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0, scale: 0 })
  const [now] = useState(() => new Date())
  const interactive = !!image && !disabled

  // Keep the crop and content placement in sync with the real new tab, including its tab rail.
  useLayoutEffect(() => {
    const area = frame.current!
    const measure = () => {
      const { content: width } = railLayout(window.innerWidth, prefs.tabLayout)
      const height = window.innerHeight - CHROME_HEIGHT
      const scale = Math.min(area.clientWidth / width, area.clientHeight / height)
      setSize({ width, height, scale })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    window.addEventListener('resize', measure)
    measure()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [prefs.tabLayout])

  function position(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    adjust({
      x: percent((100 * (event.clientX - rect.left)) / rect.width),
      y: percent((100 * (event.clientY - rect.top)) / rect.height),
    })
  }

  const { width, height, scale } = size
  return (
    <div className="wallpaper-stage">
      <div className="wallpaper-frame" ref={frame}>
        <div
          className="wallpaper-preview"
          style={{ width: width * scale, height: height * scale }}
          role={image ? 'slider' : 'img'}
          tabIndex={interactive ? 0 : undefined}
          aria-label={image ? 'Image position' : 'Current new tab'}
          aria-disabled={image ? disabled : undefined}
          aria-valuenow={image ? x : undefined}
          aria-valuetext={image ? `${x}% across and ${y}% down` : undefined}
          aria-description={
            image
              ? 'Use the arrow keys to position the focal point. Hold Shift for larger steps. Home centers it.'
              : undefined
          }
          onKeyDown={(event) => {
            if (!interactive || event.altKey || event.ctrlKey || event.metaKey) return
            const step = event.shiftKey ? 10 : 1
            if (event.key === 'ArrowLeft') adjust({ x: percent(x - step) })
            else if (event.key === 'ArrowRight') adjust({ x: percent(x + step) })
            else if (event.key === 'ArrowUp') adjust({ y: percent(y - step) })
            else if (event.key === 'ArrowDown') adjust({ y: percent(y + step) })
            else if (event.key === 'Home') adjust({ x: 50, y: 50 })
            else return
            event.preventDefault()
          }}
          onPointerDown={(event) => {
            if (!interactive || !event.isPrimary || event.button !== 0) return
            event.currentTarget.setPointerCapture(event.pointerId)
            position(event)
          }}
          onPointerMove={(event) => {
            if (interactive && event.currentTarget.hasPointerCapture(event.pointerId)) position(event)
          }}
        >
          <div
            aria-hidden="true"
            className={image ? 'home has-wallpaper' : 'home preview-surface'}
            data-align={align}
            style={{ width, height, transform: `scale(${scale})` }}
          >
            {image && <WallpaperLayer image={image} />}
            <div className="center">
              <h1>
                <Mark /> Elysium
              </h1>
              <div className="search">
                <span className="engine">
                  <EngineIcon engine={prefs.engine} />
                  <ChevronDown />
                </span>
                <i className="divider" />
                <span className="muted spacer">Search the web or enter a URL</span>
                <kbd>/</kbd>
              </div>
              {prefs.links && (
                <div className="shortcuts">
                  {links.map((link, index) => (
                    <span className="launch" key={index}>
                      <span className="tile">
                        <SiteIcon url={link.url} />
                      </span>
                      <span>
                        <bdi>{link.title}</bdi>
                      </span>
                    </span>
                  ))}
                  {(prefs.favoriteShortcuts || links.length < 7) && (
                    <span className="launch add">
                      <span className="tile">{prefs.favoriteShortcuts ? <Bookmark /> : <Plus />}</span>
                      <span>{prefs.favoriteShortcuts ? 'Library' : 'Add'}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
            <footer>
              {prefs.clock && (
                <span className="clock">
                  <Clock3 />
                  {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                  <i className="divider" />
                  {now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
                </span>
              )}
              <span className="custom">
                <SlidersHorizontal /> Customize
              </span>
            </footer>
          </div>
          {image && <i className="wallpaper-focus" style={{ left: x + '%', top: y + '%' }} />}
        </div>
      </div>
      <div className="line wallpaper-caption">
        {image ? (
          <>
            <Crosshair /> Drag or use arrow keys to set the focal point
            <span className="spacer" />
            <span>X {x}%</span>
            <span>Y {y}%</span>
          </>
        ) : (
          <>
            <Palette />
            <bdi>{themeName(prefs.theme, state.customThemes)}</bdi>
            <span className="spacer" />
            Current new tab
          </>
        )}
      </div>
    </div>
  )
}

function Adjustments({
  settings,
  adjust,
  disabled,
}: {
  settings: WallpaperSettings
  adjust: Adjust
  disabled: boolean
}) {
  return (
    <fieldset className="wallpaper-controls" disabled={disabled} aria-label="Adjustments">
      <div className="theme-heading">
        <strong>Adjustments</strong>
        <button
          className="theme-action"
          aria-label="Reset adjustments"
          onClick={() => adjust(defaultWallpaperSettings)}
        >
          <RotateCcw /> Reset
        </button>
      </div>
      <div className="line">
        Image fit
        <div className="wallpaper-options" role="group" aria-label="Image fit">
          <button
            aria-pressed={settings.fit === 'cover'}
            onClick={() => adjust({ fit: 'cover' })}
            title="Fill the new tab"
          >
            <Expand /> Fill
          </button>
          <button
            aria-pressed={settings.fit === 'contain'}
            onClick={() => adjust({ fit: 'contain' })}
            title="Fit the entire image before zooming"
          >
            <Shrink /> Fit
          </button>
        </div>
      </div>
      <div className="line">
        Content
        <div className="wallpaper-options" role="group" aria-label="Content alignment">
          {(
            [
              ['left', AlignHorizontalJustifyStart],
              ['center', AlignHorizontalJustifyCenter],
              ['right', AlignHorizontalJustifyEnd],
            ] as const
          ).map(([align, Icon]) => (
            <IconButton
              title={'Align ' + align}
              key={align}
              aria-pressed={settings.align === align}
              onClick={() => adjust({ align })}
            >
              <Icon />
            </IconButton>
          ))}
        </div>
      </div>
      {(
        [
          ['zoom', 'Zoom', 100, 200, '%'],
          ['tint', 'Tint', 0, 90, '%'],
          ['blur', 'Blur', 0, 24, 'px'],
        ] as const
      ).map(([key, title, min, max, unit]) => (
        <label key={key}>
          <span className="line">
            {title}
            <span>
              {settings[key]}
              {unit}
            </span>
          </span>
          <input
            type="range"
            aria-label={title}
            min={min}
            max={max}
            value={settings[key]}
            aria-valuetext={settings[key] + unit}
            style={{ '--progress': (100 * (settings[key] - min)) / (max - min) + '%' } as CSSProperties}
            onChange={(event) => adjust({ [key]: event.target.valueAsNumber })}
          />
        </label>
      ))}
    </fieldset>
  )
}

export function WallpaperPanel({ state }: { state: State }) {
  const [draft, setDraft] = useState<Wallpaper>()
  const [failed, setFailed] = useState<string>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<WallpaperRequest['type']>()
  const [confirm, setConfirm] = useState(false)
  const image = draft ?? state.wallpaper
  const saved = state.wallpaper || state.wallpaperUnavailable
  const space = state.spaces.find((item) => item.id === state.space)
  const pending = !!busy || !!state.wallpaperLoading || !state.wallpaperId
  const disabled = pending || !state.restoreAvailable
  const broken = image && failed === image.token
  const picker = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    if (!disabled && !confirm) picker.current?.focus({ preventScroll: true })
  }, [disabled, confirm, image?.token])

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || busy) return
      if (confirm) setConfirm(false)
      else panel(null)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [busy, confirm])

  function adjust(changes: Partial<WallpaperSettings>) {
    if (image && !disabled) setDraft({ ...image, settings: { ...image.settings, ...changes } })
  }

  async function change(request: WallpaperRequest) {
    if (pending || !state.wallpaperId) return
    setBusy(request.type)
    setError('')
    try {
      const result = await window.elysium.wallpaper(state.wallpaperId, request)
      if (result.error) setError(result.error)
      else if (request.type === 'choose' && result.image) {
        setFailed(undefined)
        setDraft(result.image)
      }
    } catch {
      setError('Could not update this background. Please try again.')
    } finally {
      setConfirm(false)
      setBusy(undefined)
    }
  }

  const issue =
    error ||
    (broken
      ? 'Could not display this image. Choose a different image.'
      : !state.restoreAvailable
        ? 'Windows protection is unavailable. You can’t save a background right now.'
        : state.wallpaperUnavailable && !image
          ? 'Could not open the saved background. Choose another image or remove the saved copy.'
          : '')

  if (confirm)
    return (
      <div className="shade customize-shade">
        <section role="dialog" aria-label="Remove background" className="dialog stack">
          <h2>Remove this background?</h2>
          <p>
            This Space will return to its color theme. Elysium will delete the saved copy and discard any
            edits. Your original file stays on your device.
          </p>
          <div className="line bm-actions">
            <button autoFocus className="secondary" disabled={pending} onClick={() => setConfirm(false)}>
              Keep background
            </button>
            <button className="danger" disabled={pending} onClick={() => void change({ type: 'remove' })}>
              Remove background
            </button>
          </div>
        </section>
      </div>
    )

  return (
    <div
      className="shade customize-shade"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy && !draft) panel(null)
      }}
    >
      <section
        className="dialog wallpaper-panel"
        role="dialog"
        aria-label="New tab background"
        aria-busy={pending}
      >
        <header>
          <Image />
          <h2>New tab background</h2>
          <span className="theme-space">
            <Orbit />
            <bdi>{space?.name}</bdi>
          </span>
          <span className="spacer" />
          {image && (
            <>
              <small>
                {image.width} × {image.height} px
              </small>
              <button
                className="secondary"
                ref={picker}
                disabled={disabled}
                onClick={() => void change({ type: 'choose' })}
              >
                <ImagePlus /> Replace image
              </button>
            </>
          )}
          <IconButton title="Close panel" disabled={!!busy} onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>
        <div className="wallpaper-body" onErrorCapture={() => setFailed(image?.token)}>
          <Preview state={state} image={image} adjust={adjust} disabled={disabled} />
          {image ? (
            <Adjustments settings={image.settings} adjust={adjust} disabled={disabled} />
          ) : (
            <div className="wallpaper-empty">
              <ImagePlus />
              <strong>Use your own image</strong>
              <p>Choose a still JPG, PNG or WebP up to 16 MB, 24 megapixels and 8192 pixels per side.</p>
              <button
                className="primary"
                ref={picker}
                disabled={disabled}
                onClick={() => void change({ type: 'choose' })}
              >
                Choose image <ArrowUpRight />
              </button>
            </div>
          )}
        </div>
        {issue && (
          <p role="alert" className="theme-error warning">
            {issue}
          </p>
        )}
        <div className="line wallpaper-actions">
          <small className="line" role="status">
            {pending ? <Image /> : <LockKeyhole />}
            {pending
              ? busy === 'save'
                ? 'Saving background…'
                : 'Loading image…'
              : 'Windows protects the copy in your profile. Private tabs never show it.'}
          </small>
          <span className="spacer" />
          {saved && (
            <button className="danger" disabled={pending} onClick={() => setConfirm(true)}>
              <Trash2 /> Remove background
            </button>
          )}
          <button className="secondary" disabled={!!busy} onClick={() => panel(null)}>
            Cancel
          </button>
          {image && (
            <button
              className="primary"
              disabled={disabled || broken}
              onClick={() => void change({ type: 'save', token: image.token, settings: image.settings })}
            >
              Save background
            </button>
          )}
        </div>
      </section>
    </div>
  )
}
