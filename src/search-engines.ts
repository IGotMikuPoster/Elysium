export type Engine =
  'Google' | 'DuckDuckGo' | 'Bing' | 'Brave' | 'YouTube' | 'GitHub' | 'Wikipedia' | `custom-${string}`
export type EngineDraft = { name: string; alias: string; template: string }
export type SearchEngine = EngineDraft & { id: Engine }

export const maxCustomEngines = 24
const token = '{query}'

function builtin(id: Engine, alias: string, prefix: string): SearchEngine {
  return { id, name: id, alias, template: prefix + token }
}

export const builtins: SearchEngine[] = [
  builtin('Google', '!g', 'https://www.google.com/search?q='),
  builtin('DuckDuckGo', '!d', 'https://duckduckgo.com/?q='),
  builtin('Bing', '!b', 'https://www.bing.com/search?q='),
  builtin('Brave', '!br', 'https://search.brave.com/search?q='),
  builtin('YouTube', '!yt', 'https://www.youtube.com/results?search_query='),
  builtin('GitHub', '!gh', 'https://github.com/search?q='),
  builtin('Wikipedia', '!w', 'https://en.wikipedia.org/wiki/Special:Search?search='),
]

function isCustomId(id: unknown): id is `custom-${string}` {
  return (
    typeof id === 'string' &&
    /^custom-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)
  )
}

export function engineFor(id: unknown, custom: SearchEngine[] = []): SearchEngine | undefined {
  return isCustomId(id) ? custom.find((entry) => entry.id === id) : builtins.find((entry) => entry.id === id)
}

const controls = /[\p{Cc}\p{Cs}\p{Bidi_Control}]/u

function nameKey(name: string) {
  return name
    .normalize('NFKC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLowerCase()
}

// Check dot segments before URL parsing, which would otherwise collapse them.
function hasDotSegment(path: string) {
  return path.split(/\/|%2f|%5c/i).some((segment) => /^(?:\.|%2e){1,2}$/i.test(segment))
}

function httpsAddress(raw: string) {
  if (controls.test(raw) || /[\s\\]/u.test(raw)) return
  const parts = /^https:\/\/([^/?#]+)(\/[^?#]*)?(?:\?([^#]*))?(?:#.*)?$/i.exec(raw)
  if (!parts || parts[1].includes('@') || parts[1].includes(token)) return
  const [, , path = '/', params] = parts
  if (hasDotSegment(path)) return
  try {
    const url = new URL(raw)
    if (url.protocol === 'https:' && !url.username && !url.password) return { url, path, params }
  } catch {
    return
  }
}

function parseTemplate(raw: string) {
  if (typeof raw !== 'string' || raw.length > 2048 || raw.includes('#')) return
  const normalized = raw.replaceAll('%s', token)
  const [before, after, ...extra] = normalized.split(token)
  if (
    after === undefined ||
    extra.length ||
    /[{}]/.test(before + after) ||
    /%(?![\da-f]{2})/i.test(normalized)
  )
    return
  const address = httpsAddress(normalized)
  if (!address) return
  const { url, path, params } = address
  const inPath = path.includes(token)
  if (
    !inPath &&
    !params?.split('&').some((param) => {
      const equals = param.indexOf('=')
      return equals > 0 && param.indexOf(token) > equals
    })
  )
    return
  // Store the exact destination origin that the browser will display and use.
  const template = url.origin + path + (params === undefined ? '' : '?' + params)
  if (template.length > 2048 || new URL(template.replace(token, 'x')).href.length > 16384) return
  return { template, origin: url.origin, inPath }
}

export function validateEngine(
  raw: EngineDraft,
  custom: SearchEngine[],
  editId?: Engine,
): { draft: EngineDraft } | { error: string } {
  if (editId !== undefined && (!isCustomId(editId) || !engineFor(editId, custom)))
    return { error: 'This custom engine no longer exists.' }
  if (editId === undefined && custom.length >= maxCustomEngines)
    return { error: 'You can save up to ' + maxCustomEngines + ' custom engines. Delete one to make room.' }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Invalid search engine.' }
  if (typeof raw.name !== 'string' || controls.test(raw.name))
    return { error: 'Choose a name without control characters.' }
  const name = raw.name.normalize('NFC').trim().replace(/\s+/gu, ' ')
  const key = nameKey(name)
  if (!key || name.length > 36) return { error: 'Use a name of 1 to 36 characters.' }
  const others = [...builtins, ...custom].filter((entry) => entry.id !== editId)
  if (others.some((entry) => nameKey(entry.name) === key))
    return { error: 'Another engine already uses that name.' }
  if (
    typeof raw.alias !== 'string' ||
    controls.test(raw.alias) ||
    !/^!?[a-z][a-z0-9-]{0,15}$/i.test(raw.alias.trim())
  )
    return { error: 'Start the shortcut with a letter. Use up to 16 letters, numbers or hyphens.' }
  const alias = '!' + raw.alias.trim().replace(/^!/, '').toLowerCase()
  if (others.some((entry) => entry.alias === alias))
    return { error: 'Another engine already uses ' + alias + '.' }
  const parsed = parseTemplate(raw.template)
  if (!parsed)
    return {
      error:
        'Use an HTTPS address with one {query} in the path or a parameter value. Leave out sign-in details, spaces and fragments.',
    }
  return { draft: { name, alias, template: parsed.template } }
}

export function readEngines(input: unknown): SearchEngine[] {
  const custom: SearchEngine[] = []
  if (!Array.isArray(input)) return custom
  for (const entry of input) {
    if (!isCustomId(entry?.id) || engineFor(entry.id, custom)) continue
    const result = validateEngine(entry, custom)
    if ('draft' in result) custom.push({ id: entry.id, ...result.draft })
    if (custom.length === maxCustomEngines) break
  }
  return custom
}

export function searchURL(engine: SearchEngine, query: string): string | null {
  if (typeof query !== 'string' || query.length > 16384 || !query.trim()) return null
  const parsed = parseTemplate(engine?.template)
  if (!parsed) return null
  const value = encodeURIComponent(query.trim().toWellFormed())
  const raw = parsed.template.replace(token, value)
  if (
    raw.length > 16384 ||
    (parsed.inPath && hasDotSegment(raw.slice(parsed.origin.length).split('?', 1)[0]))
  )
    return null
  const url = new URL(raw)
  return url.origin === parsed.origin && url.href.length <= 16384 ? url.href : null
}

const termKey = /^(?:q|s|query|term|search|search[_-]?(?:query|term|text)|keywords?)$/i

// A results page can contain unrelated personal parameters. Keep only the
// endpoint and one unambiguous search key, never the existing search value.
export function currentSearchTemplate(raw: string): string | undefined {
  if (typeof raw !== 'string' || raw.length > 16384) return
  const address = httpsAddress(raw)
  if (!address) return
  const { url } = address
  const terms = [...url.searchParams].filter(([key]) => termKey.test(key))
  if (terms.length !== 1 || !terms[0][1].trim()) return
  return parseTemplate(url.origin + url.pathname + '?' + terms[0][0] + '=' + token)?.template
}
