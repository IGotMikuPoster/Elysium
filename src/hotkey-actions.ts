import type { Input } from 'electron'
import { hotkeyFor, recordKey, binding, type HotkeyId, type Hotkeys } from './hotkey-model.ts'
import type { Command, Panel } from './shared.ts'

type Shortcut = HotkeyId | 'hotkeys'
type Keystroke = Pick<Input, 'key' | 'control' | 'alt' | 'shift' | 'meta' | 'modifiers' | 'isComposing'>

// Only consider command combinations and function keys. Plain text, IME
// composition and AltGraph input stay with the document or focused field.
export function matchTool(input: Keystroke, map: Hotkeys, panel: Panel | null): Shortcut | undefined {
  if (
    input.isComposing ||
    input.meta ||
    panel === 'hotkeys' ||
    (!input.control && !/^F\d+$/i.test(input.key)) ||
    input.modifiers?.some((key) => /^(altgr|altgraph)$/i.test(key))
  )
    return
  const chord = recordKey(input.key, input.control, input.alt, input.shift)
  if (!chord || (panel === 'find' && chord === 'Ctrl Shift G')) return
  if (chord === 'Ctrl Alt K') return 'hotkeys'
  return hotkeyFor(map, chord)
}

// A preview has its own live document. Page actions must never fall
// through to the source behind it, regardless of the assigned shortcut.
export function targetsSource(tool: Shortcut) {
  return ['sites', 'reader', 'capture', 'print', 'blocker', 'split', 'trail', 'duplicate'].includes(tool)
}

export function toolCommand(tool: Shortcut, panel: Panel | null, active: number): Command {
  switch (tool) {
    case 'split':
      return { type: 'toggleSplit' }
    case 'duplicate':
      return { type: 'duplicate', id: active }
    case 'previousTab':
    case 'filterTabs':
    case 'verticalTabs':
    case 'compactTabs':
      return { type: tool }
    default:
      return { type: 'panel', panel: panel === tool ? null : tool }
  }
}

export function toolAccelerator(map: Hotkeys, tool: HotkeyId) {
  return binding(map, tool).replaceAll(' ', '+') || undefined
}
