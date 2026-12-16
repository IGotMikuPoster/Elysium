import { highlightMatch } from './highlights.ts'

export function HighlightExcerpt({ text, query }: { text: string; query: string }) {
  const hit = highlightMatch(text, query)
  if (!hit) return text
  // Keep matches near the end of long passages visible within the row.
  const prior = text.slice(0, hit.start)
  const snippet = prior.length > 36 || prior.includes('\n')
  const before = snippet ? '…' + Array.from(prior.replace(/\s+/gu, ' ')).slice(-22).join('') : prior
  return (
    <>
      {before}
      <mark>{text.slice(hit.start, hit.end)}</mark>
      {text.slice(hit.end)}
    </>
  )
}
