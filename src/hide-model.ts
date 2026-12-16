import { validSiteHost } from './site-model.ts'

export type HiddenRule = { host: string; selector: string; enabled: boolean }
export type HiddenAction =
  | { type: 'remove' | 'toggle'; host: string; selector: string }
  | { type: 'clear'; host: string }
  | { type: 'undo' }
export type PickerAction =
  { type: 'select'; index: number } | { type: 'preview'; value: boolean } | { type: 'retry' | 'save' }
export type PickerOption = { selector: string; matches: number }
export type PickerState = {
  id: string
  host: string
  options: PickerOption[]
  index: number
  preview: boolean
  busy: boolean
  error?: string
}
export type HiddenResult = { error?: string; message?: string }

export const maxHidden = 250
export const maxHiddenSite = 32
const disallowed = new Set([
  'html',
  'body',
  'main',
  'head',
  'title',
  'script',
  'style',
  'meta',
  'base',
  'link',
  'form',
  'input',
  'textarea',
  'select',
  'option',
  'password',
  'noscript',
  'template',
])

// Only a short path of tag names, IDs, classes and sibling positions.
// Check page-derived selectors again in the browser and when loading preferences.
const part =
  /^([a-z][a-z0-9-]{0,30})(?:#[a-zA-Z_][a-zA-Z0-9_-]{0,47}|(?:\.[a-zA-Z_][a-zA-Z0-9_-]{0,47}){1,2})?(?::nth-of-type\([1-9][0-9]{0,2}\))?$/
export function validSelector(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > 240 ||
    !/[#.]/.test(value) ||
    /\d{5}|[^a-zA-Z0-9\-._#():> ]/.test(value)
  )
    return false
  const path = value.split(' > ')
  return (
    path.length <= 6 &&
    path.every((segment) => {
      const token = part.exec(segment)
      return !!token && !disallowed.has(token[1])
    })
  )
}

export function validOptions(input: unknown): input is PickerOption[] {
  if (!Array.isArray(input) || !input.length || input.length > 6) return false
  const seen = new Set<string>()
  for (const entry of input) {
    if (!entry || entry.matches !== 1 || !validSelector(entry.selector) || seen.has(entry.selector))
      return false
    seen.add(entry.selector)
  }
  return true
}

export function readHidden(input: unknown): HiddenRule[] {
  const rules: HiddenRule[] = []
  if (!Array.isArray(input)) return rules
  const hosts = new Map<string, Set<string>>()
  for (const entry of input) {
    if (
      !entry ||
      !validSiteHost(entry.host) ||
      !validSelector(entry.selector) ||
      typeof entry.enabled !== 'boolean'
    )
      continue
    const { host, selector, enabled } = entry
    const seen = hosts.get(host) ?? new Set<string>()
    if (seen.has(selector) || seen.size >= maxHiddenSite) continue
    seen.add(selector)
    hosts.set(host, seen)
    rules.push({ host, selector, enabled })
    if (rules.length === maxHidden) break
  }
  return rules
}

// Even a valid selector can match something new on a later visit. Leave
// editable regions and containers with password fields in view.
export function hideCSS(selectors: string[]) {
  const safe = selectors.filter(validSelector).slice(0, maxHiddenSite)
  if (!safe.length) return ''
  const exclusions =
    ':not([role="main"],[role="textbox"],[contenteditable],form *,[contenteditable] *,[role="textbox"] *):not(:has(main,[role="main"],input[type="password" i]))'
  return safe.map((selector) => selector + exclusions).join(',\n') + ' { display: none !important; }'
}

export function addHidden(
  rules: HiddenRule[],
  host: string,
  selector: string,
): HiddenRule[] | { error: string } {
  if (!validSiteHost(host) || !validSelector(selector)) return { error: 'Choose an element on this site.' }
  const index = rules.findIndex((rule) => rule.host === host && rule.selector === selector)
  if (index >= 0) {
    if (rules[index].enabled) return { error: 'This rule is already active. Try a different element.' }
    return rules.map((rule, i) => (i === index ? { ...rule, enabled: true } : rule))
  }
  if (rules.length >= maxHidden || rules.filter((r) => r.host === host).length >= maxHiddenSite)
    return { error: 'Rule limit reached. Remove a rule in Hidden elements first.' }
  return [{ host, selector, enabled: true }, ...rules]
}

export function editHidden(
  rules: HiddenRule[],
  previous: HiddenRule[] | undefined,
  request: unknown,
): { rules: HiddenRule[]; message: string; undo?: boolean } | { error: string } {
  const bad = { error: 'That rule is no longer available.' }
  if (!request || typeof request !== 'object' || Array.isArray(request)) return bad
  const action = request as HiddenAction
  const count = Object.keys(action).length
  if (action.type === 'undo') {
    if (count !== 1 || !previous) return { error: 'No change to undo.' }
    return { rules: previous, message: 'Last change undone.', undo: true }
  }
  if (!validSiteHost(action.host)) return bad
  const { host } = action
  if (action.type === 'clear') {
    if (count !== 2 || !rules.some((rule) => rule.host === host)) return bad
    return { rules: rules.filter((rule) => rule.host !== host), message: 'Removed rules for this site.' }
  }
  if (count !== 3 || !validSelector(action.selector)) return bad
  const target = rules.find((rule) => rule.host === host && rule.selector === action.selector)
  if (!target) return bad
  if (action.type === 'remove')
    return { rules: rules.filter((rule) => rule !== target), message: 'Rule removed.' }
  if (action.type === 'toggle')
    return {
      rules: rules.map((rule) => (rule === target ? { ...rule, enabled: !target.enabled } : rule)),
      message: target.enabled ? 'Rule paused.' : 'Rule resumed.',
    }
  return bad
}
