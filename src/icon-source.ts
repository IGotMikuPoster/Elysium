const maxBytes = 256 * 1024
const maxInline = 384 * 1024
const formats = new Set([
  'image/png',
  'image/x-png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/ico',
  'image/svg+xml',
])

function format(header: string) {
  const name = header.split(';', 1)[0].trim().toLowerCase()
  return formats.has(name) ? name : undefined
}

function iconURL(value: string, page: URL) {
  if (!value || value.length > maxInline) return
  const url = URL.parse(value)
  if (!url) return
  url.hash = ''
  if (url.protocol === 'data:') {
    const comma = url.href.indexOf(',')
    if (comma < 1 || comma > 100 || !format(url.href.slice(5, comma))) return
    if (url.href.length <= maxInline) return url.href
    return
  }
  if (
    url.href.length <= 4096 &&
    url.protocol === page.protocol &&
    url.origin === page.origin &&
    !url.username &&
    !url.password &&
    url.href !== page.href
  )
    return url.href
}

function rank(link: HTMLLinkElement) {
  const sizes = link.sizes
  if (sizes.contains('32x32')) return 0
  if (sizes.contains('any') || link.type.toLowerCase() === 'image/svg+xml') return 1
  if (sizes.contains('48x48') || sizes.contains('64x64')) return 2
  return 3
}

// The browser has already resolved link.href against the page's base URL.
// Use only declared icons. Do not guess /favicon.ico or consult an icon service.
export function iconSources(
  links: ArrayLike<HTMLLinkElement>,
  page: string,
  matchesMedia: (query: string) => boolean,
) {
  const current = URL.parse(page)
  if (!current || !/^https?:$/.test(current.protocol)) return []
  current.hash = ''
  const choices: { url: string; rank: number }[] = []
  // Last suitable declaration wins a tie, including icons appended by a site.
  const limit = Math.max(0, links.length - 16)
  for (let i = links.length - 1; i >= limit; i--) {
    const link = links[i]
    const raw = link.getAttribute('href')
    if (
      !raw ||
      raw.length > maxInline ||
      !raw.trim() ||
      typeof link.rel !== 'string' ||
      !/^(?:shortcut\s+)?icon$/i.test(link.rel.trim()) ||
      (link.media && (link.media.length > 256 || !matchesMedia(link.media)))
    )
      continue
    const url = iconURL(link.href, current)
    if (url) choices.push({ url, rank: rank(link) })
  }
  choices.sort((a, b) => a.rank - b.rank)
  return [...new Set(choices.map((item) => item.url))].slice(0, 3)
}

function inlineImage(url: string) {
  if (url.length > maxInline) return
  const comma = url.indexOf(',')
  const header = url.slice(5, comma)
  const type = format(header)
  if (!type) return
  // SVGs often contain literal percentages as well as URI escapes.
  const data = decodeURIComponent(url.slice(comma + 1).replace(/%(?![\da-f]{2})/gi, '%25'))
  const bytes = /;base64$/i.test(header)
    ? Uint8Array.from(atob(data), (character) => character.charCodeAt(0))
    : new TextEncoder().encode(data)
  if (bytes.length && bytes.length <= maxBytes) return new Blob([bytes], { type })
}

// Enforce the decoded byte limit even on compressed and chunked responses.
export async function readIcon(url: string, signal: AbortSignal, request = fetch) {
  signal.throwIfAborted()
  if (url.startsWith('data:')) return inlineImage(url)
  const response = await request(url, {
    signal,
    mode: 'same-origin',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
  })
  const reader = response.body?.getReader()
  if (!reader) return
  try {
    const type = format(response.headers.get('content-type') ?? '')
    if (
      !response.ok ||
      response.redirected ||
      !type ||
      Number(response.headers.get('content-length')) > maxBytes
    )
      return
    const bytes = new Uint8Array(maxBytes)
    let size = 0
    while (true) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      if (size + value.length > maxBytes) return
      bytes.set(value, size)
      size += value.length
    }
    if (size) return new Blob([bytes.subarray(0, size)], { type })
  } finally {
    void reader.cancel().catch(() => {})
  }
}
