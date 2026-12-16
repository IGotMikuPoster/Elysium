export type PeekState = {
  id: string
  url: string
  title: string
  source: string
  loading: boolean
  back: boolean
  forward: boolean
  muted: boolean
  blocked: number
  error?: string
  notice?: string
  hover?: string
}

const actions = [
  'back',
  'forward',
  'reload',
  'mute',
  'copy',
  'close',
  'new',
  'split',
  'background',
  'focus',
] as const
export type PeekAction = (typeof actions)[number]
export function isPeekAction(value: unknown): value is PeekAction {
  return typeof value === 'string' && actions.some((action) => action === value)
}

// The title bar remains available above the preview. Keep the site within
// the same integer DIP rectangle on both sides of the process boundary.
export function peekBounds(width: number, height: number) {
  const margin = width < 1000 ? 12 : 24
  const w = Math.max(0, Math.min(1500, width - margin * 2))
  const y = 42 + 64
  return { x: Math.floor((width - w) / 2), y, width: w, height: Math.max(0, height - y - 62) }
}

export function peekShortcut(
  key: string,
  control: boolean,
  alt: boolean,
  shift: boolean,
): PeekAction | 'address' | 'controls' | undefined {
  if (!control && !shift && !alt) {
    if (key === 'escape') return 'close'
    if (key === 'f5') return 'reload'
    if (key === 'f6') return 'controls'
  }
  if (alt && !control && !shift) {
    if (key === 'arrowleft') return 'back'
    if (key === 'arrowright') return 'forward'
  }
  if (control && key === 'enter' && !(alt && shift)) return alt ? 'background' : shift ? 'split' : 'new'
  if (control && !alt && shift) {
    if (key === 'm') return 'mute'
    if (key === 'c') return 'copy'
  }
  if (control && !alt && !shift) {
    if (key === 'l') return 'address'
    if (key === 'w') return 'close'
    if (key === 'r') return 'reload'
  }
}
