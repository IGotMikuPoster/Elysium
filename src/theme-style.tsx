import { useLayoutEffect, useRef, type KeyboardEvent, type CSSProperties } from 'react'
import { Check } from 'lucide-react'
import type { Theme, CustomTheme } from './shared.ts'
import { paletteFor, themeColors, isThemeId } from './theme-model.ts'

export function themeName(theme: Theme, library: CustomTheme[]) {
  return isThemeId(theme) ? (library.find((entry) => entry.id === theme)?.name ?? 'Custom theme') : theme
}

export function colorProps(colors: ReturnType<typeof themeColors>, id: Theme | 'preview' = 'preview') {
  const { tone, ...tokens } = colors
  const style: CSSProperties = {
    colorScheme: tone,
    ...Object.fromEntries(Object.entries(tokens).map(([name, value]) => ['--' + name, value])),
  }
  return { 'data-tone': tone, 'data-theme': id, style }
}

export function themeProps(theme: Theme, library: CustomTheme[]) {
  return colorProps(themeColors(paletteFor(theme, library)), theme)
}

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (event.ctrlKey || event.metaKey || event.altKey || !(event.target instanceof HTMLButtonElement)) return
  const grid = event.currentTarget.closest('.theme-list') ?? event.currentTarget
  const options = Array.from(grid.querySelectorAll<HTMLButtonElement>('button[data-theme]'))
  const index = options.indexOf(event.target)
  // Both galleries have three columns. Moving focus leaves the active theme unchanged.
  const positions: Record<string, number> = {
    ArrowLeft: index - 1,
    ArrowRight: index + 1,
    ArrowUp: index - 3,
    ArrowDown: index + 3,
    Home: 0,
    End: options.length - 1,
  }
  if (!Object.hasOwn(positions, event.key)) return
  event.preventDefault()
  options[positions[event.key]]?.focus()
}

export function ThemeGrid({
  themes,
  library,
  active,
  choose,
  disabled,
}: {
  themes: readonly Theme[]
  library: CustomTheme[]
  active: Theme
  choose: (theme: Theme) => void
  disabled?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const grid = ref.current
    if (grid && grid.scrollHeight > grid.clientHeight) {
      const selected = grid.querySelector<HTMLButtonElement>('[aria-pressed=true]')
      if (selected)
        grid.scrollTop = selected.getBoundingClientRect().top - grid.getBoundingClientRect().top - 3
    }
  }, [])
  return (
    <div className="theme-grid" ref={ref} onKeyDown={moveFocus}>
      {themes.map((theme) => {
        const name = themeName(theme, library)
        const selected = theme === active
        return (
          <button
            type="button"
            key={theme}
            aria-pressed={selected}
            title={name}
            aria-label={name}
            disabled={disabled}
            onClick={() => choose(theme)}
            {...themeProps(theme, library)}
          >
            <span className="palette-sample" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <bdi>{name}</bdi>
            {selected && (
              <span className="palette-check">
                <Check />
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
