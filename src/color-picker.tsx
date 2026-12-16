import { useId, useState, type PointerEvent } from 'react'
import type { Palette } from './shared.ts'

const colors = ['base', 'accent', 'glow'] as const
type Color = (typeof colors)[number]
type HSV = { hue: number; saturation: number; brightness: number }
type PickerProps = {
  value: Palette
  onChange: (palette: Palette) => void
  onValidityChange: (valid: boolean) => void
}

function fromHex(hex: string, lastHue = 0): HSV {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const max = Math.max(r, g, b)
  const chroma = max - Math.min(r, g, b)
  if (!chroma) return { hue: lastHue, saturation: 0, brightness: (max / 255) * 100 }
  const sector = max === r ? (g - b) / chroma : max === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma
  return { hue: (60 * sector + 360) % 360, saturation: (chroma / max) * 100, brightness: (max / 255) * 100 }
}

function toHex({ hue, saturation, brightness }: HSV) {
  const sector = hue / 60
  const max = (brightness / 100) * 255
  const chroma = max * (saturation / 100)
  const x = chroma * (1 - Math.abs((sector % 2) - 1))
  const channels = [
    [chroma, x, 0],
    [x, chroma, 0],
    [0, chroma, x],
    [0, x, chroma],
    [x, 0, chroma],
    [chroma, 0, x],
  ][Math.floor(sector) % 6]
  return (
    '#' +
    channels
      .map((channel) =>
        Math.round(channel + max - chroma)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

function percent(value: number) {
  return Math.max(0, Math.min(100, value))
}

export function ColorPicker({ value, onChange, onValidityChange }: PickerProps) {
  const [selected, setSelected] = useState<Color>('accent')
  const [incomplete, setIncomplete] = useState<Partial<Palette>>({})
  // Keep the exact handle positions, including hue at zero saturation and saturation at black.
  const [positions, setPositions] = useState<Partial<Record<Color, HSV>>>({})
  const saved = positions[selected]
  const hsv = saved && toHex(saved) === value[selected].toLowerCase() ? saved : fromHex(value[selected])
  const { hue, saturation, brightness } = hsv
  const hint = useId()

  function update(key: Color, hex: string, position?: HSV) {
    const text = hex.trim()
    const valid = /^#?[a-f\d]{6}$/i.test(text)
    if (!valid || incomplete[key] !== undefined) {
      const next = { ...incomplete }
      if (valid) delete next[key]
      else next[key] = hex
      setIncomplete(next)
      onValidityChange(!Object.keys(next).length)
    }
    if (!valid) return
    const normalized = '#' + text.slice(-6).toLowerCase()
    setPositions({ ...positions, [key]: position ?? fromHex(normalized, positions[key]?.hue) })
    onChange({ ...value, [key]: normalized })
  }

  function adjust(changes: Partial<HSV>) {
    const next = { ...hsv, ...changes }
    update(selected, toHex(next), next)
  }

  function drag(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    adjust({
      saturation: percent(((event.clientX - rect.left) / rect.width) * 100),
      brightness: percent(((rect.bottom - event.clientY) / rect.height) * 100),
    })
  }

  const hueColor = `hsl(${hue} 100% 50%)`
  return (
    <div className="color-picker" role="group" aria-label="Theme colors">
      <div className="picker-swatches">
        {colors.map((key) => {
          const label = key[0].toUpperCase() + key.slice(1)
          const invalid = incomplete[key] !== undefined
          return (
            <div key={key} data-selected={selected === key}>
              <button
                type="button"
                aria-label={`Adjust ${key} color`}
                aria-pressed={selected === key}
                onClick={() => setSelected(key)}
              >
                <span style={{ backgroundColor: value[key] }} />
                {label}
              </button>
              <input
                aria-label={label + ' color'}
                aria-invalid={invalid}
                aria-describedby={invalid ? hint : undefined}
                className={invalid ? 'warning' : undefined}
                spellCheck={false}
                autoComplete="off"
                maxLength={16}
                value={incomplete[key] ?? value[key]}
                onFocus={(event) => {
                  setSelected(key)
                  event.currentTarget.select()
                }}
                onChange={(event) => update(key, event.target.value)}
              />
            </div>
          )
        })}
      </div>
      <div
        className="picker-plane"
        role="slider"
        tabIndex={0}
        aria-label="Saturation and brightness"
        aria-valuenow={Math.round(saturation)}
        aria-valuetext={`${selected}, ${Math.round(saturation)}% saturation, ${Math.round(brightness)}% brightness`}
        aria-description="Left and right adjust saturation. Up and down adjust brightness. Hold Shift for larger steps."
        style={{ backgroundColor: hueColor }}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 10 : 1
          if (event.key === 'ArrowLeft') adjust({ saturation: percent(saturation - step) })
          else if (event.key === 'ArrowRight') adjust({ saturation: percent(saturation + step) })
          else if (event.key === 'ArrowUp') adjust({ brightness: percent(brightness + step) })
          else if (event.key === 'ArrowDown') adjust({ brightness: percent(brightness - step) })
          else if (event.key === 'Home') adjust({ saturation: 0 })
          else if (event.key === 'End') adjust({ saturation: 100 })
          else return
          event.preventDefault()
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return
          event.currentTarget.setPointerCapture(event.pointerId)
          drag(event)
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) drag(event)
        }}
      >
        <span
          style={{ left: saturation + '%', top: 100 - brightness + '%', backgroundColor: value[selected] }}
        />
      </div>
      <input
        className="picker-hue"
        aria-label="Hue"
        aria-valuetext={Math.round(hue) + ' degrees'}
        type="range"
        min={0}
        max={360}
        value={Math.round(hue)}
        style={{ color: hueColor }}
        onChange={(event) => adjust({ hue: event.target.valueAsNumber })}
      />
      {Object.keys(incomplete).length > 0 && (
        <small className="warning" id={hint} role="alert">
          Enter six hex digits, like #B19AFF.
        </small>
      )}
    </div>
  )
}
