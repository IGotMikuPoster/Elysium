import { useEffect, useRef } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { IconButton, send } from './common.tsx'
import type { Tab } from './shared.ts'

export function NavigationButton({ tab, direction }: { tab: Tab; direction: 'back' | 'forward' }) {
  const back = direction === 'back'
  const enabled = back ? !!tab.url : tab.forward
  const timer = useRef<number | undefined>(undefined)
  const held = useRef(false)
  const stop = () => {
    window.clearTimeout(timer.current)
    timer.current = undefined
  }
  useEffect(() => {
    window.addEventListener('blur', stop)
    return () => {
      stop()
      window.removeEventListener('blur', stop)
    }
  }, [tab.id, tab.url])
  const open = () => send({ type: 'showTrail', direction, tab: tab.id })

  return (
    <IconButton
      title={back ? 'Back (Alt + Left)' : 'Forward (Alt + Right)'}
      className="nav-step"
      aria-disabled={!enabled}
      aria-description="Hold or right-click for Tab history"
      aria-haspopup="dialog"
      onContextMenu={(event) => {
        event.preventDefault()
        event.stopPropagation()
        stop()
        open()
      }}
      onPointerDown={(event) => {
        stop()
        held.current = false
        if (event.button !== 0 || !event.isPrimary) return
        timer.current = window.setTimeout(() => {
          held.current = true
          open()
        }, 450)
      }}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onPointerUp={stop}
      onClick={(event) => {
        // Releasing a long press must not follow the link behind the dialog.
        if (enabled && (!held.current || event.detail === 0)) send({ type: direction })
        held.current = false
      }}
    >
      {back ? <ArrowLeft /> : <ArrowRight />}
    </IconButton>
  )
}
