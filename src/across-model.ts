export const acrossTextLimit = 200000
export const acrossQueryLimit = 160

export function acrossQuery(raw: unknown) {
  if (
    typeof raw !== 'string' ||
    raw.length > acrossQueryLimit ||
    !raw.isWellFormed() ||
    /[\p{Cc}\p{Bidi_Control}]/u.test(raw) ||
    !/[^\s\p{Cf}]/u.test(raw)
  )
    return ''
  return raw.trim().replace(/\s+/gu, ' ')
}

type Snippet = { before: string; hit: string; after: string }

// Keep previews within a single block. Only inspect the context window even on
// very long pages, and avoid clipping a surrogate pair at either edge.
function preview(text: string, start: number, hit: string, previousEnd: number) {
  const end = start + hit.length
  let left = Math.max(previousEnd, start - 48)
  let right = Math.min(text.length, end + 80)
  if (/[\uDC00-\uDFFF]/.test(text.charAt(left))) left++
  if (/[\uDC00-\uDFFF]/.test(text.charAt(right))) right--

  const before = text.slice(left, start)
  const after = text.slice(end, right)
  const from = before.lastIndexOf('\n') + 1
  const to = after.indexOf('\n')
  const prefix = !from && left > 0 && text[left - 1] !== '\n' ? '…' : ''
  const suffix = to < 0 && right < text.length && text[right] !== '\n' ? '…' : ''
  return {
    snippet: {
      before: prefix + before.slice(from),
      hit,
      after: to < 0 ? after + suffix : after.slice(0, to),
    },
    until: to < 0 ? right : end + to,
  }
}

export function matchAcross(text: string, query: string, matchCase: boolean) {
  const snippets: Snippet[] = []
  const needle = acrossQuery(query)
  if (!needle || typeof text !== 'string' || typeof matchCase !== 'boolean') return { count: 0, snippets }

  // Escape every operator. Unicode case folding keeps offsets in the original
  // string even for characters whose lowercase form would change its length.
  const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'gu' : 'giu')
  const page = text.slice(0, acrossTextLimit)
  let count = 0
  let previousEnd = 0
  let match
  while ((match = pattern.exec(page))) {
    count++
    if (snippets.length === 3 || match.index < previousEnd) continue
    const { snippet, until } = preview(page, match.index, match[0], previousEnd)
    previousEnd = until
    if (
      !snippets.some((s) => s.before === snippet.before && s.hit === snippet.hit && s.after === snippet.after)
    )
      snippets.push(snippet)
  }
  return { count, snippets }
}
