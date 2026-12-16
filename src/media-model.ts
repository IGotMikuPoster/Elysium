// The site preload receives an operation for one element, never tab or Space metadata.
export type MediaOperation =
  | { type: 'list' }
  | { type: 'play' | 'pause'; token: string }
  | { type: 'rate' | 'seek'; token: string; value: number }

export type MediaPlayer = {
  token: string
  kind: 'audio' | 'video'
  label: string
  playing: boolean
  ended: boolean
  muted: boolean
  time: number
  duration: number | null
  canSeek: boolean
  rate: number
  live: boolean
}

export type MediaReply = { players: MediaPlayer[]; error?: string; more?: boolean }

export type MediaEntry = Omit<MediaPlayer, 'token'> & {
  id: string
  tab: number
  space: string
  spaceName: string
  host: string
  title: string
  tabMuted: boolean
}

export type MediaRequest =
  | { type: 'list'; poll?: boolean }
  | { type: 'play' | 'pause' | 'jump' | 'mute'; id: string }
  | { type: 'seek' | 'rate'; id: string; value: number }
  | { type: 'pauseAll'; ids: string[] }

export type MediaResult = { entries?: MediaEntry[]; more?: boolean; unavailable?: number; error?: string }

export const maxEntries = 120
const identifier = (id: unknown): id is string =>
  typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)

export function validMediaRequest(value: MediaRequest) {
  if (!value || typeof value !== 'object') return false
  switch (value.type) {
    case 'list':
      return value.poll === undefined || typeof value.poll === 'boolean'
    case 'pauseAll':
      return (
        Array.isArray(value.ids) &&
        value.ids.length > 0 &&
        value.ids.length <= maxEntries &&
        value.ids.every(identifier) &&
        new Set(value.ids).size === value.ids.length
      )
    case 'rate':
      return identifier(value.id) && Number.isFinite(value.value) && value.value >= 0.25 && value.value <= 4
    case 'seek':
      return (
        identifier(value.id) &&
        Number.isFinite(value.value) &&
        value.value >= 0 &&
        value.value <= Number.MAX_SAFE_INTEGER
      )
    case 'play':
    case 'pause':
    case 'jump':
    case 'mute':
      return identifier(value.id)
    default:
      return false
  }
}

export function mediaText(value: string, limit: number) {
  return value
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, limit)
    .toWellFormed()
}

export function readMediaReply(data: MediaReply): MediaReply | undefined {
  if (
    !Array.isArray(data?.players) ||
    data.players.length > 12 ||
    (data.more !== undefined && typeof data.more !== 'boolean') ||
    (data.error !== undefined && (typeof data.error !== 'string' || data.error.length > 180))
  )
    return
  const seen = new Set<string>()
  const players: MediaPlayer[] = []
  for (const item of data.players) {
    if (!item || typeof item !== 'object') return
    const { token, kind, label, playing, ended, muted, canSeek, live, time, duration, rate } = item
    if (
      !identifier(token) ||
      seen.has(token) ||
      (kind !== 'audio' && kind !== 'video') ||
      typeof label !== 'string' ||
      label.length > 100 ||
      [playing, ended, muted, canSeek, live].some((field) => typeof field !== 'boolean') ||
      !Number.isFinite(time) ||
      time < 0 ||
      time > Number.MAX_SAFE_INTEGER ||
      (duration !== null &&
        (!Number.isFinite(duration) || duration < 0 || duration > Number.MAX_SAFE_INTEGER)) ||
      !Number.isFinite(rate) ||
      rate < 0 ||
      rate > 16
    )
      return
    seen.add(token)
    players.push({
      token,
      kind,
      label: mediaText(label, 100),
      playing,
      ended,
      muted,
      canSeek,
      live,
      time,
      duration,
      rate,
    })
  }
  return { players, more: !!data.more, error: data.error && mediaText(data.error, 180) }
}
