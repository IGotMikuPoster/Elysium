import type { MenuItemConstructorOptions } from 'electron'
import type { BookmarkBarMode, BookmarkBarRequest } from './shared.ts'

export function bookmarkBarMenu(
  mode: BookmarkBarMode,
  url: string | undefined,
  first: string | undefined,
  run: (req: BookmarkBarRequest) => void,
  manage: () => void,
): MenuItemConstructorOptions[] {
  const menu: MenuItemConstructorOptions[] = []
  if (url) {
    menu.push(
      { label: 'Open in new tab', click: () => run({ type: 'open', url, target: 'new' }) },
      { label: 'Open in background', click: () => run({ type: 'open', url, target: 'background' }) },
      { label: 'Open in split view', click: () => run({ type: 'open', url, target: 'split' }) },
      { type: 'separator' },
      {
        label: 'Move to front',
        enabled: !!first && url !== first,
        click: () => first && run({ type: 'reorder', url, to: first }),
      },
      { label: 'Remove from favorites', click: () => run({ type: 'favorite', url, value: false }) },
      { type: 'separator' },
    )
  }
  menu.push({ label: 'Manage bookmarks', click: manage }, { type: 'separator' })
  for (const [key, label] of [
    ['always', 'Always show bar'],
    ['home', 'Show on new tabs only'],
    ['off', 'Hide bookmarks bar'],
  ] as const) {
    menu.push({ label, type: 'radio', checked: key === mode, click: () => run({ type: 'mode', mode: key }) })
  }
  return menu
}
