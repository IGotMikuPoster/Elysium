import { webURL } from './shared.ts'

export function previewClick(event: MouseEvent) {
  return (
    event.isTrusted &&
    event.cancelable &&
    !event.defaultPrevented &&
    event.button === 0 &&
    event.detail === 1 &&
    event.altKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.metaKey
  )
}

// Keep the address bar compact. Never pass the hover label back as a navigation target.
export function linkTarget(raw: string) {
  const url = webURL(raw)
  if (!url) return
  return { host: url.host, path: url.pathname === '/' ? '' : url.pathname }
}
