const papers = ['A4', 'Letter', 'Legal', 'A3', 'A5'] as const
const margins = ['default', 'none', 'narrow', 'wide'] as const

export type PrintSettings = {
  paper: (typeof papers)[number]
  landscape: boolean
  margins: (typeof margins)[number]
  scale: number
  range: string
  background: boolean
  numbers: boolean
}

export const defaultPrintSettings: PrintSettings = Object.freeze({
  paper: 'A4',
  landscape: false,
  margins: 'default',
  scale: 100,
  range: '',
  background: false,
  numbers: false,
})

type Range = { from: number; to: number }
const maxRangeLength = 160

// An empty list means all pages. Invalid input must never turn into that list.
export function printRanges(raw: string): Range[] | undefined {
  if (typeof raw !== 'string' || raw.length > maxRangeLength || /[^0-9,\- \t]/.test(raw)) return
  if (!raw.trim()) return []
  const parsed: Range[] = []
  for (const part of raw.split(',')) {
    const match = /^([1-9]\d{0,3})(?:\s*-\s*([1-9]\d{0,3}))?$/.exec(part.trim())
    if (!match) return
    const from = Number(match[1]) - 1
    const to = match[2] ? Number(match[2]) - 1 : from
    if (to < from) return
    parsed.push({ from, to })
  }
  const merged: Range[] = []
  for (const range of parsed.sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1)
    if (last && range.from <= last.to + 1) last.to = Math.max(last.to, range.to)
    else merged.push(range)
  }
  return merged
}

function rangeText(ranges: Range[]) {
  const parts = ranges.map(({ from, to }) => (from === to ? String(from + 1) : from + 1 + '-' + (to + 1)))
  const spaced = parts.join(', ')
  // Keep the canonical value valid even for a long list without separator spaces.
  return spaced.length <= maxRangeLength ? spaced : parts.join(',')
}

const keys = Object.keys(defaultPrintSettings)
export function printSettings(raw: unknown): PrintSettings | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
  if (Reflect.ownKeys(raw).length !== keys.length || !keys.every((key) => Object.hasOwn(raw, key))) return
  const data = raw as Record<string, unknown>
  const paper = papers.find((item) => item === data.paper)
  const margin = margins.find((item) => item === data.margins)
  const { landscape, scale, background, numbers, range } = data
  if (
    !paper ||
    !margin ||
    typeof landscape !== 'boolean' ||
    typeof background !== 'boolean' ||
    typeof numbers !== 'boolean' ||
    typeof scale !== 'number' ||
    !Number.isInteger(scale) ||
    scale < 25 ||
    scale > 200 ||
    typeof range !== 'string'
  )
    return
  const pages = printRanges(range)
  if (!pages) return
  return { paper, landscape, margins: margin, scale, range: rangeText(pages), background, numbers }
}

function checked(settings: PrintSettings) {
  const clean = printSettings(settings)
  if (!clean) throw new TypeError('Invalid print settings.')
  return clean
}

const inches = { default: 1 / 2.54, none: 0, narrow: 0.25, wide: 1 }
function sides(size: number) {
  return { top: size, right: size, bottom: size, left: size }
}

export function pdfOptions(settings: PrintSettings): Electron.PrintToPDFOptions {
  const clean = checked(settings)
  const pageMargins = sides(inches[clean.margins])
  if (clean.numbers) pageMargins.bottom = Math.max(0.4, pageMargins.bottom)
  return {
    pageSize: clean.paper,
    landscape: clean.landscape,
    scale: clean.scale / 100,
    pageRanges: clean.range,
    printBackground: clean.background,
    margins: pageMargins,
    preferCSSPageSize: false,
    generateTaggedPDF: true,
    displayHeaderFooter: clean.numbers,
    // Explicit, fixed templates suppress Chromium's default title, URL and date.
    ...(clean.numbers && {
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="width:100%;text-align:center;font:10px sans-serif"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    }),
  }
}

export function printerOptions(settings: PrintSettings): Electron.WebContentsPrintOptions {
  const clean = checked(settings)
  const margin = clean.margins
  return {
    silent: false,
    pageSize: clean.paper,
    landscape: clean.landscape,
    scaleFactor: clean.scale,
    pageRanges: printRanges(clean.range),
    printBackground: clean.background,
    margins:
      margin === 'none' || margin === 'default'
        ? { marginType: margin }
        : { marginType: 'custom', ...sides(inches[margin] * 96) },
  }
}

const reserved = /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|(?:com|lpt)\d)$/i

export function printFilename(title: string): string {
  // Normalize compatibility forms (including Windows device names with superscript digits)
  // before stripping controls, direction overrides, path separators and extra extensions.
  const stem = (typeof title === 'string' ? title : '')
    .slice(0, 512)
    .normalize('NFKC')
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}<>:"/\\|?*\u3002]/gu, ' ')
    .replace(/[.\s]+$/u, '')
    .replace(/(?:\.pdf)+$/i, '')
    .replace(/[.\s]+/gu, ' ')
    .trim()
    .slice(0, 120)
    .replace(/\p{Cs}$/u, '')
    .trimEnd()
  return (stem && !reserved.test(stem) ? stem : 'Page') + '.pdf'
}
