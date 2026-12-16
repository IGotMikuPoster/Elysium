import { ChevronsRight } from 'lucide-react'
import { IconButton, panel, send } from './common.tsx'
import type { Tab, State } from './shared.ts'
import type { ToolbarItem } from './toolbar-model.ts'
import { toolInfo } from './toolbar-items.tsx'

export function ToolbarButtons({
  tab,
  state,
  visible,
  overflow,
}: {
  tab: Tab
  state: State
  visible: ToolbarItem[]
  overflow: ToolbarItem[]
}) {
  const hiddenStatus = overflow.flatMap((id) => toolInfo(id, state, tab).description ?? []).join(', ')
  return (
    <>
      {visible.map((id) => {
        const { label, Icon, description, pressed, disabled, className, command } = toolInfo(id, state, tab)
        return (
          <IconButton
            key={id}
            title={label}
            data-tool={id}
            className={className}
            aria-pressed={pressed}
            aria-description={description}
            disabled={disabled}
            onClick={() => (pressed ? panel(null) : send(command))}
          >
            <Icon />
            {id === 'downloads' && !!state.downloadCount && (
              <span className="download-count">{state.downloadCount}</span>
            )}
          </IconButton>
        )
      })}
      {overflow.length > 0 && (
        <IconButton
          title="More tools"
          className="toolbar-more"
          aria-description={hiddenStatus || undefined}
          aria-expanded={state.panel === 'overflow'}
          onClick={() => panel(state.panel === 'overflow' ? null : 'overflow')}
        >
          <ChevronsRight />
          {hiddenStatus && <i />}
        </IconButton>
      )}
      {!!visible.length && <i className="divider" />}
    </>
  )
}
