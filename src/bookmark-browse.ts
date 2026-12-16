import type { Bookmark, BookmarkBarView, BookmarkLibrary } from './shared.ts'

type Folder = { path: string[]; count: number }
export type BrowseItem = Bookmark | Folder
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

// Folders are immediate children. Search and group counts include descendants.
export function browseBookmarks(
  { bookmarks, bookmarkFolders }: BookmarkLibrary,
  view: BookmarkBarView,
  path: string[],
  query: string,
) {
  const words = fold(query).trim().split(/\s+/).filter(Boolean).slice(0, 20)
  const favorites = view === 'favorites'
  const inside = (folder?: string[]) => path.every((name, i) => folder?.[i] === name)
  const children = new Map<string, Folder>()
  if (!favorites && !words.length) {
    for (const folder of bookmarkFolders) {
      if (folder.length === path.length + 1 && inside(folder))
        children.set(folder[path.length], { path: folder, count: 0 })
    }
  }
  const links: Bookmark[] = []
  let total = 0
  for (const bookmark of bookmarks) {
    if (favorites ? !bookmark.favorite : !inside(bookmark.folder)) continue
    total++
    if (words.length) {
      const text = fold([bookmark.title, bookmark.url, bookmark.folder?.join(' '), bookmark.note].join(' '))
      if (!words.every((word) => text.includes(word))) continue
    } else if (!favorites && bookmark.folder && bookmark.folder.length > path.length) {
      const child = children.get(bookmark.folder[path.length])
      if (child) child.count++
      continue
    }
    links.push(bookmark)
  }
  const folders = [...children.values()].sort((a, b) => a.path.at(-1)!.localeCompare(b.path.at(-1)!))
  const entries: BrowseItem[] = [...folders, ...links]
  return { entries, total }
}
