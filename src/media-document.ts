import type { MediaOperation, MediaPlayer, MediaReply } from './media-model.ts'

const maxPlayers = 12
const maxElements = 256
const changed = 'This player changed. Choose it again.'

function playerToken() {
  // randomUUID is only present in secure contexts. getRandomValues is also available on HTTP.
  if (crypto.randomUUID) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

function labelFor(media: HTMLMediaElement) {
  for (const attr of ['aria-label', 'title']) {
    const label = media
      .getAttribute(attr)
      ?.slice(0, 512)
      .replace(/[\s\p{Cc}\p{Bidi_Control}]+/gu, ' ')
      .trim()
    if (label && !/(?:https?:\/\/|blob:|file:|data:)/i.test(label)) return label.slice(0, 100).toWellFormed()
  }
  return ''
}

function available(media: HTMLMediaElement) {
  return media.isConnected && !media.error && media.readyState >= 1
}

function playing(media: HTMLMediaElement) {
  return !media.paused && !media.ended
}

function seekable(media: HTMLMediaElement) {
  return Number.isFinite(media.duration) && media.duration > 0 && media.seekable.length > 0
}

function describe(media: HTMLMediaElement, token: string): MediaPlayer {
  const duration = Number.isFinite(media.duration) && media.duration >= 0 ? media.duration : null
  return {
    token,
    kind: media.localName === 'video' ? 'video' : 'audio',
    label: labelFor(media),
    playing: playing(media),
    ended: media.ended,
    muted: media.muted || media.volume === 0,
    time: Number.isFinite(media.currentTime)
      ? Math.min(duration ?? Infinity, Math.max(0, media.currentTime))
      : 0,
    duration,
    canSeek: seekable(media),
    rate: media.playbackRate,
    live: media.duration === Infinity || (duration === null && !!media.srcObject),
  }
}

// Ranges can have gaps or change after the last update. Only seek to an available position.
function seek(media: HTMLMediaElement, value: number) {
  if (!Number.isFinite(value) || !seekable(media)) return false
  const ranges = media.seekable
  let nearest: number | undefined
  for (let i = 0; i < ranges.length; i++) {
    const low = Math.max(0, ranges.start(i))
    const high = Math.min(media.duration, ranges.end(i))
    if (!(high > low)) continue
    const target = Math.min(high, Math.max(low, value))
    if (nearest === undefined || Math.abs(target - value) < Math.abs(nearest - value)) nearest = target
  }
  if (nearest === undefined) return false
  media.currentTime = nearest
  return true
}

async function apply(media: HTMLMediaElement, operation: Exclude<MediaOperation, { type: 'list' }>) {
  switch (operation.type) {
    case 'pause':
      media.pause()
      return
    case 'play': {
      if (playing(media)) return
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const timeout = new Promise<string>((resolve) => {
          timer = setTimeout(() => resolve('Playback is taking longer than expected.'), 850)
        })
        return await Promise.race([media.play(), timeout])
      } finally {
        clearTimeout(timer)
      }
    }
    case 'seek':
      if (!seek(media, operation.value)) return 'Seeking is unavailable for this player.'
      return
    case 'rate':
      if (!Number.isFinite(operation.value) || operation.value < 0.25 || operation.value > 4)
        return 'Choose a speed from 0.25× to 4×.'
      media.playbackRate = operation.value
      return
    default:
      return 'Unknown media action.'
  }
}

export function createMediaController(doc: Document) {
  // Sources are compared here only. No element, source URL or stream crosses the preload boundary.
  const keys = new WeakMap<
    HTMLMediaElement,
    { token: string; src: string; current: string; stream: MediaProvider | null }
  >()
  const Media = doc.defaultView!.HTMLMediaElement
  doc.addEventListener(
    'emptied',
    (event) => {
      if (event.target instanceof Media) keys.delete(event.target)
    },
    true,
  )

  function identify(media: HTMLMediaElement) {
    const previous = keys.get(media)
    if (
      previous &&
      media.src === previous.src &&
      media.currentSrc === previous.current &&
      media.srcObject === previous.stream
    )
      return previous.token
    const token = playerToken()
    keys.set(media, { token, src: media.src, current: media.currentSrc, stream: media.srcObject })
    return token
  }

  function scan() {
    // querySelectorAll stays within this document and does not descend into embedded frames.
    const nodes = doc.querySelectorAll('audio,video')
    const active: HTMLMediaElement[] = []
    const idle: HTMLMediaElement[] = []
    for (let i = 0; i < Math.min(nodes.length, maxElements); i++) {
      const media = nodes[i]
      if (!(media instanceof Media)) continue
      if (!available(media)) keys.delete(media)
      else if (playing(media)) active.push(media)
      else idle.push(media)
    }
    const players = active.concat(idle)
    const more = nodes.length > maxElements || players.length > maxPlayers
    return { visible: players.slice(0, maxPlayers), more }
  }

  return async (operation: MediaOperation): Promise<MediaReply> => {
    let error
    if (operation.type !== 'list') {
      const target = scan().visible.find((media) => keys.get(media)?.token === operation.token)
      if (!target || !operation.token || identify(target) !== operation.token) error = changed
      else {
        try {
          error = await apply(target, operation)
        } catch {
          error = 'The player could not complete that action.'
        }
        if (!available(target) || target.ownerDocument !== doc || identify(target) !== operation.token)
          error = changed
      }
    }
    // A site may replace the player while play() is pending.
    const { visible, more } = scan()
    return {
      players: visible.map((media) => describe(media, identify(media))),
      more,
      error: error || undefined,
    }
  }
}
