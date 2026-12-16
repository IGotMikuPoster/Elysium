import { useLayoutEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { linkTarget } from './peek-target.ts'
import type { State, Tab } from './shared.ts'

export function LinkTarget({ tab, state }: { tab: Tab; state: State }) {
  const [target, setTarget] = useState<ReturnType<typeof linkTarget>>()
  const available = !!tab.url && !tab.error && !state.fullscreen && (!state.panel || state.panel === 'find')
  useLayoutEffect(() => {
    const clear = () => setTarget(undefined)
    clear()
    if (!available) return
    const stop = window.elysium.onSignal((event) => {
      if (event.type === 'linkTarget' && event.tab === tab.id) setTarget(linkTarget(event.url))
    })
    window.addEventListener('blur', clear)
    return () => {
      stop()
      window.removeEventListener('blur', clear)
    }
  }, [available, tab.id, tab.url])

  if (!available || !target) return null
  return (
    <span className="link-target" inert>
      <ArrowUpRight />
      <span className="target-address">
        <span className="target-host">
          <bdi dir="ltr">{target.host}</bdi>
        </span>
        {target.path && (
          <span className="target-path" dir="ltr">
            {target.path}
          </span>
        )}
      </span>
      <kbd>Alt P</kbd>
    </span>
  )
}
