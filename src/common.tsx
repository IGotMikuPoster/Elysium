import { createContext, useContext, useMemo, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { BadgeGlyph } from './badge-editor.tsx'
import { suggestedBadge, type SiteBadge } from './badge-model.ts'
import {
  siDiscord,
  siGithub,
  siReddit,
  siSpotify,
  siTwitch,
  siYoutube,
  siDuckduckgo,
  siBrave,
} from 'simple-icons'
import { Globe2 } from 'lucide-react'
import type { Engine, Panel, State } from './shared.ts'

export const send = window.elysium.send
export const panel = (panel: Panel | null) => send({ type: 'panel', panel })
export function IconButton({ title, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={'icon ' + className} aria-label={title} title={title} {...props} />
}
export function Mark() {
  return <span aria-hidden="true" className="mark" />
}

const icons: Record<string, typeof siGithub> = {
  'youtube.com': siYoutube,
  'github.com': siGithub,
  'discord.com': siDiscord,
  'reddit.com': siReddit,
  'open.spotify.com': siSpotify,
  'twitch.tv': siTwitch,
}
function Brand({ icon }: { icon: typeof siGithub }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill={icon === siGithub ? 'currentColor' : '#' + icon.hex}>
      <path d={icon.path} />
    </svg>
  )
}
type IconLookup = {
  badges: Map<string, SiteBadge>
  tabs: Map<number, string>
  pages: Map<string, string>
  origins: Map<string, string>
}

const Icons = createContext<IconLookup | null>(null)

// Use only live tabs in this Space. Lists can reuse an existing icon without
// opening their entries, while two tabs at a single site keep distinct images.
export function SiteIcons({ state, children }: { state: State; children: ReactNode }) {
  const { badges, tabs } = state
  const lookup = useMemo(() => {
    const index: IconLookup = {
      badges: new Map(badges),
      tabs: new Map(),
      pages: new Map(),
      origins: new Map(),
    }
    for (const { id, url, icon } of tabs) {
      if (!icon || !url) continue
      index.tabs.set(id, icon)
      const origin = new URL(url).origin
      if (!index.pages.has(url)) index.pages.set(url, icon)
      if (!index.origins.has(origin)) index.origins.set(origin, icon)
    }
    return index
  }, [badges, tabs])
  return <Icons.Provider value={lookup}>{children}</Icons.Provider>
}

export function SiteIcon({ url, tab }: { url: string; tab?: number }) {
  const lookup = useContext(Icons)
  if (!url) return <Mark />
  const address = URL.parse(url)
  if (!address?.hostname) return <Globe2 />
  const badge = lookup?.badges.get(address.hostname)
  if (badge) return <BadgeGlyph badge={badge} />
  const key =
    tab !== undefined
      ? lookup?.tabs.get(tab)
      : (lookup?.pages.get(url) ?? lookup?.origins.get(address.origin))
  if (key)
    return (
      <svg className="site-favicon" viewBox="0 0 32 32" aria-hidden="true">
        <image width="32" height="32" href={'elysium://shell/site-icon/' + key} />
      </svg>
    )
  const host = address.hostname.replace(/^www\./, '')
  if (Object.hasOwn(icons, host)) return <Brand icon={icons[host]} />
  return <BadgeGlyph className="site-letter" badge={suggestedBadge(address.hostname)} />
}
export function EngineIcon({ engine }: { engine: Engine }) {
  if (engine === 'Bing') return <b className="bing">b</b>
  if (engine === 'GitHub') return <Brand icon={siGithub} />
  if (engine === 'YouTube') return <Brand icon={siYoutube} />
  if (engine === 'DuckDuckGo') return <Brand icon={siDuckduckgo} />
  if (engine === 'Brave') return <Brand icon={siBrave} />
  if (engine !== 'Google') return <Globe2 />
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5 5 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.23 1.05-3.72 1.05-2.86 0-5.29-1.93-6.16-4.53H2.16v2.84A11 11 0 0 0 12 23Z"
      />
      <path fill="#FBBC05" d="M5.84 14.1a6.63 6.63 0 0 1 0-4.2V7.06H2.16a11 11 0 0 0 0 9.88Z" />
      <path
        fill="#EA4335"
        d="M12 5.37c1.62 0 3.07.56 4.21 1.65l3.15-3.15A10.55 10.55 0 0 0 12 1a11 11 0 0 0-9.84 6.06L5.84 9.9C6.71 7.3 9.14 5.37 12 5.37Z"
      />
    </svg>
  )
}
