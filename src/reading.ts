import { webURL, type Article, type ReaderSettings, type Block, type Passage } from './shared.ts'

export function readerSettings(value?: ReaderSettings): ReaderSettings | undefined {
  if (
    !value ||
    !['Auto', 'Paper', 'Night'].includes(value.tone) ||
    !['Narrow', 'Standard', 'Wide'].includes(value.width) ||
    !['Serif', 'Sans'].includes(value.font) ||
    !Number.isInteger(value.size) ||
    value.size < 16 ||
    value.size > 30
  )
    return
  const { tone, font, width, size } = value
  return { tone, font, width, size }
}
export const maxArticleChars = 300000
export const minutes = (words: number) => Math.max(1, Math.ceil(words / 225))
const kinds = ['paragraph', 'heading', 'subheading', 'quote', 'code', 'item', 'caption']
// Rebuild a bounded text-only model at each trust boundary. Never interpret site HTML in the shell.
export function articleFrom(value: unknown, expectedURL?: string): Article | undefined {
  const raw = value as Article
  if (
    !raw ||
    typeof raw.url !== 'string' ||
    !webURL(raw.url) ||
    (expectedURL && raw.url !== expectedURL) ||
    typeof raw.title !== 'string' ||
    typeof raw.author !== 'string' ||
    !Array.isArray(raw.blocks) ||
    raw.blocks.length > 4000
  )
    return
  const blocks: Block[] = []
  let total = 0,
    spans = 0,
    chars = 0,
    words = 0
  for (const block of raw.blocks) {
    if (!block || !kinds.includes(block.kind) || !Array.isArray(block.parts)) return
    const parts: Passage[] = []
    for (const run of block.parts) {
      if (!run || typeof run.text !== 'string' || ++spans > 12000) return
      chars += run.text.length
      if (chars > maxArticleChars) return
      const part: Passage = { text: run.text }
      if (run.style && ['bold', 'italic', 'code'].includes(run.style)) part.style = run.style
      if (typeof run.href === 'string' && webURL(run.href)) {
        total += run.href.length
        if (total > maxArticleChars) return
        part.href = run.href
      }
      parts.push(part)
    }
    const text = parts
      .map((part) => part.text)
      .join('')
      .trim()
    if (!text) continue
    words += text.match(/[\u3000-\u9fff]|[^\s\u3000-\u9fff]+/gu)?.length ?? 0
    blocks.push({ kind: block.kind, parts })
  }
  if (chars < 220 || !words || !blocks.length) return
  return {
    title: raw.title.trim().slice(0, 320) || new URL(raw.url).hostname,
    author: raw.author.trim().slice(0, 160),
    url: raw.url,
    blocks,
    words,
  }
}
