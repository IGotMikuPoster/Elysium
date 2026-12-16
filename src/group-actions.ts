import { randomUUID } from 'node:crypto'
import { assignGroup, groupName, siteGroups, tidyGroups } from './tab-groups.ts'
import { tabColors, type GroupChange, type GroupResult, type TabGroup } from './shared.ts'

type Page = { id: number; group?: string; pinned: boolean; url: string; home: boolean }
type Arrangement = { groups: TabGroup[]; order: { id: number; group?: string }[] }
export type GroupState<T extends Page> = { pages: T[]; tabGroups: TabGroup[]; groupUndo?: Arrangement }

function snapshot(space: GroupState<Page>): Arrangement {
  return {
    groups: space.tabGroups.map((group) => ({ ...group })),
    order: space.pages.map(({ id, group }) => ({ id, group })),
  }
}

// Reuse the live page objects when applying an arrangement, including their native views.
function apply<T extends Page>(space: GroupState<T>, plan: Arrangement) {
  const pages = new Map(space.pages.map((page) => [page.id, page]))
  if (
    pages.size !== plan.order.length ||
    plan.order.some(({ id, group }) => !pages.has(id) || (group && pages.get(id)?.pinned))
  )
    return false
  space.pages = plan.order.map(({ id, group }) => {
    const page = pages.get(id)!
    page.group = group
    return page
  })
  space.tabGroups = plan.groups
  return true
}

export function uniqueGroupName(raw: string, groups: TabGroup[]) {
  const used = new Set(groups.map((g) => g.name.toLowerCase()))
  const base = raw.slice(0, 36).trimEnd().toWellFormed()
  let name = base
  for (let n = 2; used.has(name.toLowerCase()); n++) {
    const suffix = ' (' + n + ')'
    name =
      base
        .slice(0, 36 - suffix.length)
        .trimEnd()
        .toWellFormed() + suffix
  }
  return name
}

const stale = { error: 'The tabs changed. Review your selection and try again.' }

export function changeGroup<T extends Page>(space: GroupState<T>, request: GroupChange): GroupResult {
  if (request.type === 'undo') {
    const previous = space.groupUndo
    if (!previous || !apply(space, previous)) return { error: 'There is no group change to undo.' }
    space.groupUndo = undefined
    return {}
  }
  if (request.type === 'toggle') {
    const group = space.tabGroups.find((g) => g.id === request.id)
    if (!group) return stale
    group.collapsed = !group.collapsed
    return {}
  }
  const before = snapshot(space)
  const groups = space.tabGroups.map((g) => ({ ...g }))
  let pages = space.pages.map(({ id, group, pinned, url, home }) => ({ id, group, pinned, url, home }))
  let selected: string | undefined
  switch (request.type) {
    case 'create':
    case 'edit': {
      const name = groupName(request.name)
      if (!name || !tabColors.includes(request.color))
        return { error: 'Choose a color and a name of 1–36 characters.' }
      const id = request.type === 'edit' ? request.id : randomUUID()
      if (groups.some((g) => g.id !== id && g.name.toLowerCase() === name.toLowerCase()))
        return { error: 'A group in this Space already uses that name.' }
      if (request.type === 'edit') {
        const group = groups.find((g) => g.id === id)
        if (!group) return stale
        group.name = name
        group.color = request.color
      } else {
        groups.push({ id, name, color: request.color, collapsed: false })
        if (!assignGroup(pages, groups, request.ids, id)) return stale
      }
      selected = id
      break
    }
    case 'ungroup': {
      const ids = pages.filter((page) => page.group === request.id).map((page) => page.id)
      if (!groups.some((g) => g.id === request.id) || !assignGroup(pages, groups, ids)) return stale
      break
    }
    case 'move': {
      if (!assignGroup(pages, groups, request.ids, request.group)) return stale
      selected = request.group
      break
    }
    case 'sites': {
      if (!Array.isArray(request.sites) || !request.sites.length)
        return { error: 'Choose at least one website.' }
      const available = new Map(siteGroups(pages).map((site) => [site.host, site.ids]))
      const assignments = new Map<number, string>()
      for (const site of request.sites) {
        const ids = available.get(site?.host)
        if (
          !ids ||
          !Array.isArray(site.ids) ||
          site.ids.length !== ids.length ||
          ids.some((id, i) => site.ids[i] !== id)
        )
          return stale
        available.delete(site.host)
        const id = randomUUID()
        const color = tabColors[groups.length % tabColors.length]
        groups.push({ id, name: uniqueGroupName(site.host, groups), color, collapsed: false })
        for (const member of ids) assignments.set(member, id)
      }
      for (const page of pages) if (assignments.has(page.id)) page.group = assignments.get(page.id)
      tidyGroups(pages, groups)
      break
    }
    case 'reorder': {
      const from = groups.findIndex((group) => group.id === request.from)
      const to = groups.findIndex((group) => group.id === request.to)
      if (from < 0 || to < 0 || from === to) return stale
      const moving = pages.filter((page) => page.group === request.from)
      pages = pages.filter((page) => page.group !== request.from)
      const start = pages.findIndex((page) => page.group === request.to)
      const end = pages.findLastIndex((page) => page.group === request.to)
      pages.splice(from < to ? end + 1 : start, 0, ...moving)
      tidyGroups(pages, groups)
      break
    }
    default:
      return stale
  }
  if (!apply(space, { order: pages, groups })) return stale
  space.groupUndo = before
  return { group: selected }
}
