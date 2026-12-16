import { randomUUID } from 'node:crypto'
import { isTheme, isThemeId, validateTheme } from './theme-model.ts'
import type { CustomTheme, SpaceMeta, Theme, ThemeRequest } from './shared.ts'

export type ThemeLibrary = { customThemes: CustomTheme[]; spaces: SpaceMeta[] }

// Plan the complete change before writing. A failed catalog write must leave live
// tab groups and their shared Space metadata untouched.
export function changeThemes(
  { customThemes, spaces }: ThemeLibrary,
  active: string,
  request: ThemeRequest,
): ThemeLibrary | { error: string } {
  const current = spaces.find((item) => item.id === active)
  const stale = { error: 'Reopen Customize and choose a theme again.' }
  if (!current || !request) return stale
  let selected: Theme
  switch (request.type) {
    case 'apply':
      if (!isTheme(request.theme, customThemes)) return stale
      selected = request.theme
      break
    case 'remove': {
      const { id } = request
      if (!isThemeId(id) || id !== current.theme || !isTheme(id, customThemes)) return stale
      return {
        customThemes: customThemes.filter((theme) => theme.id !== id),
        spaces: spaces.map((item) =>
          item.theme === id ? { ...item, theme: active === 'private' ? 'Graphite' : 'Amethyst' } : item,
        ),
      }
    }
    case 'save': {
      if (request.id !== undefined && (!isThemeId(request.id) || request.id !== current.theme)) return stale
      const result = validateTheme(request.draft, customThemes, request.id)
      if ('error' in result) return result
      const saved: CustomTheme = { ...result.draft, id: request.id ?? `custom-${randomUUID()}` }
      selected = saved.id
      customThemes = request.id
        ? customThemes.map((theme) => (theme.id === saved.id ? saved : theme))
        : [...customThemes, saved]
      break
    }
    default:
      return stale
  }
  return {
    customThemes,
    spaces: spaces.map((item) => (item === current ? { ...item, theme: selected } : item)),
  }
}
