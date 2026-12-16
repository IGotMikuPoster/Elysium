export const badgeInk = '#17152a'

export const badgePalette = {
  violet: '#bda6ff',
  blue: '#8faeff',
  sky: '#7fd4ff',
  mint: '#64e2c2',
  lime: '#b8e979',
  amber: '#ffd36e',
  peach: '#ffac74',
  coral: '#ff8b89',
  rose: '#ff95bf',
  orchid: '#e398fa',
} as const

export const badgeSymbols = [
  'letter',
  'star',
  'heart',
  'sparkles',
  'moon',
  'sun',
  'flame',
  'flower',
  'leaf',
  'cat',
  'rocket',
  'gamepad',
  'music',
  'video',
  'camera',
  'code',
  'book',
  'coffee',
  'bag',
  'plane',
] as const

export type SiteBadge = {
  color: keyof typeof badgePalette
  symbol: (typeof badgeSymbols)[number]
  letter: string
}

export const badgeColors = Object.keys(badgePalette) as SiteBadge['color'][]

export function validBadge(value: unknown): value is SiteBadge {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Reflect.ownKeys(value).length !== 3 ||
    !['color', 'symbol', 'letter'].every((name) => Object.hasOwn(value, name))
  )
    return false
  const { color, symbol, letter } = value as SiteBadge
  return (
    badgeColors.includes(color) &&
    badgeSymbols.includes(symbol) &&
    typeof letter === 'string' &&
    /^[A-Z0-9]$/.test(letter)
  )
}

// A stable, local fallback. Prefer the actual site initial to the common www prefix.
export function suggestedBadge(host: string): SiteBadge {
  const name = host.toLowerCase().replace(/^www\./, '')
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (Math.imul(hash, 31) + name.charCodeAt(i)) >>> 0
  return {
    color: badgeColors[hash % badgeColors.length],
    symbol: 'letter',
    letter: name.match(/[a-z0-9]/)?.[0].toUpperCase() ?? 'E',
  }
}
