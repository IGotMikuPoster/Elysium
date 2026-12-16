import { validBadge, type SiteBadge } from './badge-model.ts'
import { webURL } from './shared.ts'

export type SiteRule = {
  host: string
  zoom?: number
  muted?: true
  badge?: SiteBadge
  motion?: true
  awake?: true
}
export type SitePreferences = {
  siteRules: SiteRule[]
  defaultZoom: number
  allowedSites: string[]
}
export type SiteRequest =
  | { type: 'defaultZoom'; value: number }
  | { type: 'set'; host: string; key: 'muted' | 'motion' | 'awake' | 'allow'; value: boolean }
  | { type: 'badge'; host: string; value: SiteBadge | null }
  | { type: 'zoom'; host: string; value: number | null }
  | { type: 'reset'; host: string }
export type SiteResult = { error?: string; message?: string }

export const zoomLevels: readonly number[] = [50, 67, 75, 80, 90, 100, 110, 125, 133, 150, 175, 200, 225, 250]

function isZoom(value: unknown): value is number {
  return typeof value === 'number' && zoomLevels.includes(value)
}

export function readDefaultZoom(value: unknown): number {
  return isZoom(value) ? value : 100
}

// Keep the exact URL hostname. A parent domain, a sibling host, and a hostname
// with a final dot must not silently acquire one another's settings.
function hostShape(host: string) {
  if (host.startsWith('[')) return /^\[[0-9a-f:]+\]$/.test(host)
  const name = host.endsWith('.') ? host.slice(0, -1) : host
  if (name.length > 253 || ['__proto__', 'prototype', 'constructor'].includes(name)) return false
  return name.split('.').every((label) => /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/.test(label))
}

export function validSiteHost(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 254 &&
    hostShape(value) &&
    webURL('https://' + value)?.hostname === value
  )
}

export function siteHost(url: string): string | undefined {
  const host = typeof url === 'string' && webURL(url)?.hostname
  return host && hostShape(host) ? host : undefined
}

function hasSettings(rule: SiteRule) {
  return rule.badge !== undefined || rule.zoom !== undefined || rule.muted || rule.motion || rule.awake
}

export function readSiteRules(raw: unknown): SiteRule[] {
  if (!Array.isArray(raw)) return []
  const rules: SiteRule[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || !Object.hasOwn(item, 'host')) continue
    const { host } = item
    if (!validSiteHost(host) || seen.has(host)) continue
    const rule: SiteRule = { host }
    if (Object.hasOwn(item, 'badge') && validBadge(item.badge)) rule.badge = { ...item.badge }
    if (Object.hasOwn(item, 'zoom') && isZoom(item.zoom)) rule.zoom = item.zoom
    for (const key of ['muted', 'motion', 'awake'] as const) {
      if (Object.hasOwn(item, key) && item[key] === true) rule[key] = true
    }
    if (hasSettings(rule)) {
      seen.add(host)
      rules.push(rule)
    }
  }
  return rules
}

function fields(request: SiteRequest, ...names: string[]) {
  return Reflect.ownKeys(request).length === names.length && names.every((key) => Object.hasOwn(request, key))
}

// Plan a complete update before the caller writes preferences. Merely viewing a
// host or switching an option back to its default must leave no empty record.
export function changeSite(
  { siteRules, defaultZoom, allowedSites }: SitePreferences,
  activeHost: string | undefined,
  request: SiteRequest,
): SitePreferences | { error: string } {
  const invalid = { error: 'Choose a valid site setting.' }
  if (!request || typeof request !== 'object' || Array.isArray(request)) return invalid
  if (request.type === 'defaultZoom') {
    if (!fields(request, 'type', 'value') || !isZoom(request.value)) return invalid
    return { siteRules, defaultZoom: request.value, allowedSites }
  }
  const { host } = request
  if (!validSiteHost(host)) return invalid
  const existing = siteRules.find((rule) => rule.host === host)
  const allowed = allowedSites.includes(host)
  if (activeHost !== host && !existing && !allowed) return { error: 'Open this site to change its settings.' }

  const rule: SiteRule = existing ? { ...existing } : { host }
  switch (request.type) {
    case 'reset':
      if (!fields(request, 'type', 'host')) return invalid
      return {
        defaultZoom,
        siteRules: siteRules.filter((entry) => entry.host !== host),
        allowedSites: allowedSites.filter((entry) => entry !== host),
      }
    case 'badge':
      if (!fields(request, 'type', 'host', 'value')) return invalid
      if (request.value === null) delete rule.badge
      else if (validBadge(request.value)) rule.badge = { ...request.value }
      else return invalid
      break
    case 'zoom':
      if (!fields(request, 'type', 'host', 'value')) return invalid
      if (request.value === null) delete rule.zoom
      else if (isZoom(request.value)) rule.zoom = request.value
      else return invalid
      break
    case 'set': {
      const { key, value } = request
      if (!fields(request, 'type', 'host', 'key', 'value') || typeof value !== 'boolean') return invalid
      if (key === 'allow') {
        if (value && !allowed) allowedSites = [...allowedSites, host]
        if (!value && allowed) allowedSites = allowedSites.filter((entry) => entry !== host)
        return { siteRules, defaultZoom, allowedSites }
      }
      if (key !== 'muted' && key !== 'motion' && key !== 'awake') return invalid
      if (value) rule[key] = true
      else delete rule[key]
      break
    }
    default:
      return invalid
  }
  if (!hasSettings(rule)) siteRules = siteRules.filter((entry) => entry.host !== host)
  else if (existing) siteRules = siteRules.map((entry) => (entry === existing ? rule : entry))
  else siteRules = [...siteRules, rule]
  return { siteRules, defaultZoom, allowedSites }
}
