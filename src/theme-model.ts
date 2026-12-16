import {
  themes,
  type CustomTheme,
  type Palette,
  type PresetTheme,
  type Theme,
  type ThemeDraft,
} from './shared.ts'

export const MAX_THEMES = 12
export const MAX_THEME_NAME = 28

export const presets: Record<PresetTheme, Palette> = {
  Amethyst: { base: '#100f19', accent: '#b19aff', glow: '#794bea' },
  Graphite: { base: '#121315', accent: '#c4cad2', glow: '#646d7c' },
  Ocean: { base: '#0a131e', accent: '#82ceff', glow: '#1d82df' },
  Forest: { base: '#0a1716', accent: '#70dfbc', glow: '#18866b' },
  Rose: { base: '#1b1018', accent: '#ff9fca', glow: '#c83d81' },
  Pearl: { base: '#f5f6fb', accent: '#6853cb', glow: '#aa99ff' },
  Ember: { base: '#20140f', accent: '#ffae76', glow: '#ee682a' },
  Midnight: { base: '#0c1026', accent: '#a3acff', glow: '#6053e8' },
  Lagoon: { base: '#07191f', accent: '#62e3ee', glow: '#00a8b2' },
  Mint: { base: '#eefaf4', accent: '#087464', glow: '#72dfb3' },
  Sand: { base: '#fbf5eb', accent: '#944616', glow: '#f7af59' },
  Blossom: { base: '#fff1f6', accent: '#aa305b', glow: '#f78baa' },
}

// Keep the second gradient stop when a theme starts from an existing preset.
const secondary = new Map([
  [presets.Amethyst.glow, '#5253cb'],
  [presets.Graphite.glow, '#59616b'],
  [presets.Ocean.glow, '#2351c4'],
  [presets.Forest.glow, '#15616f'],
  [presets.Rose.glow, '#9848b5'],
  [presets.Pearl.glow, '#97c4fa'],
  [presets.Ember.glow, '#c63352'],
  [presets.Midnight.glow, '#3988d6'],
  [presets.Lagoon.glow, '#0d6ed6'],
  [presets.Mint.glow, '#80c4ee'],
  [presets.Sand.glow, '#f69a7f'],
  [presets.Blossom.glow, '#c6a4ef'],
])

export function isThemeId(value: unknown): value is CustomTheme['id'] {
  return (
    typeof value === 'string' &&
    /^custom-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)
  )
}

export function isTheme(value: unknown, library: CustomTheme[]): value is Theme {
  return themes.some((name) => name === value) || (isThemeId(value) && library.some(({ id }) => id === value))
}

export function paletteFor(theme: Theme, library: CustomTheme[]): Palette {
  const { base, accent, glow } =
    library.find(({ id }) => id === theme) ??
    (Object.hasOwn(presets, theme) ? presets[theme as PresetTheme] : presets.Amethyst)
  return { base, accent, glow }
}

function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value)
}

function nameKey(name: string) {
  return name
    .normalize('NFKC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .trim()
    .toLowerCase()
}

export function validateTheme(
  raw: unknown,
  library: CustomTheme[],
  editing?: string,
): { draft: ThemeDraft } | { error: string } {
  if (editing !== undefined && (!isThemeId(editing) || !isTheme(editing, library)))
    return { error: 'This theme no longer exists.' }
  if (editing === undefined && library.length >= MAX_THEMES)
    return { error: `You can save up to ${MAX_THEMES} custom themes. Delete one to make room.` }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Invalid theme.' }
  const { name: input, base, accent, glow } = raw as Partial<ThemeDraft>
  if (typeof input !== 'string' || /[\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(input))
    return { error: 'Choose a name without control characters.' }
  const name = input.normalize('NFC').trim().replace(/\s+/gu, ' ')
  const key = nameKey(name)
  if (!key || name.length > MAX_THEME_NAME)
    return { error: `Use a theme name of 1 to ${MAX_THEME_NAME} characters.` }
  if (
    themes.some((preset) => nameKey(preset) === key) ||
    library.some((theme) => theme.id !== editing && nameKey(theme.name) === key)
  )
    return { error: 'A theme already has that name.' }
  if (!isColor(base) || !isColor(accent) || !isColor(glow))
    return { error: 'Use six-digit hex colors like #b19aff.' }
  return { draft: { name, base: base.toLowerCase(), accent: accent.toLowerCase(), glow: glow.toLowerCase() } }
}

export function readCustomThemes(raw: unknown): CustomTheme[] {
  const library: CustomTheme[] = []
  if (!Array.isArray(raw)) return library
  for (const entry of raw) {
    if (!isThemeId(entry?.id) || isTheme(entry.id, library)) continue
    const result = validateTheme(entry, library)
    if ('draft' in result) library.push({ id: entry.id, ...result.draft })
    if (library.length === MAX_THEMES) break
  }
  return library
}

function rgb(color: string) {
  const n = parseInt(color.slice(1), 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}

function mix(from: string, to: string, weight: number) {
  const target = rgb(to)
  return (
    '#' +
    rgb(from)
      .map((value, i) =>
        Math.round(value + (target[i] - value) * weight)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

function luminance(color: string) {
  const [r, g, b] = rgb(color).map((value) => {
    const c = value / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return r * 0.2126 + g * 0.7152 + b * 0.0722
}

// Search toward white or black and check the rounded sRGB colors the UI actually uses.
function adjust(color: string, lighten: boolean, limit: number) {
  const readable = (value: string) => (lighten ? luminance(value) >= limit : luminance(value) <= limit)
  if (readable(color)) return color
  const target = lighten ? '#ffffff' : '#000000'
  let low = 0
  let high = 255
  while (low + 1 < high) {
    const mid = (low + high) >> 1
    if (readable(mix(color, target, mid / 255))) high = mid
    else low = mid
  }
  return mix(color, target, high / 255)
}

export function themeColors(palette: Palette) {
  const background = isColor(palette.base) ? palette.base.toLowerCase() : presets.Amethyst.base
  const brand = isColor(palette.accent) ? palette.accent.toLowerCase() : presets.Amethyst.accent
  const tint = isColor(palette.glow) ? palette.glow.toLowerCase() : presets.Amethyst.glow
  const dark = luminance(background) < 0.2
  const tone: 'light' | 'dark' = dark ? 'dark' : 'light'
  const ink = dark ? '#f5f4fc' : '#1d2036'
  const contrast = dark ? '#151125' : '#ffffff'
  // Keep 7:1 between the base and primary text so subtle panels have room for a second text color.
  const base = adjust(background, !dark, (luminance(ink) + 0.05) * (dark ? 1 / 7 : 7) - 0.05)
  const chrome = dark ? mix(base, ink, 0.04) : mix(base, '#ffffff', 0.6)
  const card = dark ? mix(base, ink, 0.06) : '#ffffff'
  // The same accent can be text on a surface or a button background behind contrasting text.
  const surfaces = [base, chrome, card, contrast].map(luminance)
  const worst = dark ? Math.max(...surfaces) : Math.min(...surfaces)
  const limit = (worst + 0.05) * (dark ? 4.5 : 1 / 4.5) - 0.05
  const muted = adjust(mix(base, ink, 0.64), dark, limit)
  const accent = adjust(brand, dark, limit)
  const cool = secondary.get(tint) ?? mix(tint, accent, 0.4)
  return { tone, base, accent, tint, cool, ink, muted, contrast, chrome, card }
}
