import { webURL, type Bookmark, type BookmarkEdit, type BookmarkLibrary } from './shared.ts'

export function folderKey(path?: string[]): string {
  return JSON.stringify(path ?? [])
}

function folderPath(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length > 12) return
  const path: string[] = []
  for (const part of value) {
    const name = typeof part === 'string' ? part.trim() : ''
    if (!name || name.length > 80 || /[\x00-\x1f\x7f]/.test(name)) return
    path.push(name)
  }
  return path
}

function checkedPath(value: unknown) {
  const path = folderPath(value)
  if (!path) throw new Error('Use up to 12 folder levels with names of 1–80 characters.')
  return path
}

function checkedURL(value: unknown, existing = false) {
  const raw = typeof value === 'string' ? value : ''
  const url = webURL(raw)
  if (!url) throw new Error('Enter a valid HTTP or HTTPS address.')
  // Percent-encoding can expand a valid legacy URL past webURL's input limit.
  // Keep old links editable, but never save a new URL that fails on reload.
  if (url.href.length > 16384) {
    if (existing) return raw.trim()
    throw new Error('Use a shorter bookmark address.')
  }
  return url.href
}

function readBookmark(raw: Bookmark, recover = false): Bookmark {
  const url = checkedURL(raw?.url, recover)
  const title = typeof raw.title === 'string' ? raw.title.trim() : ''
  if (!title || (!recover && title.length > 256)) throw new Error('Use a title of 1–256 characters.')
  const bookmark: Bookmark = { title: title.slice(0, 256).trimEnd().toWellFormed(), url }
  if (raw.folder !== undefined) {
    const path = recover ? folderPath(raw.folder) : checkedPath(raw.folder)
    if (path?.length) bookmark.folder = path
  }
  if (raw.favorite === true) bookmark.favorite = true
  else if (!recover && raw.favorite !== undefined && raw.favorite !== false)
    throw new Error('Choose whether this bookmark is a favorite.')
  if (raw.note !== undefined) {
    const note = typeof raw.note === 'string' ? raw.note.trim() : ''
    if (!recover && (typeof raw.note !== 'string' || note.length > 500))
      throw new Error('Use a note of up to 500 characters.')
    if (note) bookmark.note = note.slice(0, 500).trimEnd().toWellFormed()
  }
  return bookmark
}

function includePath(folders: Map<string, string[]>, path?: string[]) {
  if (!path?.length || folders.has(folderKey(path))) return
  for (let depth = 1; depth <= path.length; depth++) {
    const parent = path.slice(0, depth)
    folders.set(folderKey(parent), parent)
  }
}

// Old profiles may already exceed a limit. They can still be organized or reduced.
function checkSize(before: BookmarkLibrary, after: BookmarkLibrary) {
  if (after.bookmarks.length > Math.max(20000, before.bookmarks.length))
    throw new Error('Remove some bookmarks first. The limit is 20,000 bookmarks.')
  if (after.bookmarkFolders.length > Math.max(2000, before.bookmarkFolders.length))
    throw new Error('Remove some folders first. The limit is 2,000 folders.')
  return after
}

function combine(library: BookmarkLibrary, incoming: BookmarkLibrary, recover: boolean): BookmarkLibrary {
  const bookmarks = library.bookmarks.slice()
  const urls = new Set(bookmarks.map((item) => item.url))
  const folders = new Map(library.bookmarkFolders.map((path) => [folderKey(path), path]))
  for (const path of incoming.bookmarkFolders)
    includePath(folders, recover ? folderPath(path) : checkedPath(path))
  for (const raw of incoming.bookmarks) {
    let bookmark: Bookmark
    try {
      bookmark = readBookmark(raw, recover)
    } catch (error) {
      if (recover) continue
      throw error
    }
    if (urls.has(bookmark.url)) continue
    urls.add(bookmark.url)
    bookmarks.push(bookmark)
    includePath(folders, bookmark.folder)
  }
  return { bookmarks, bookmarkFolders: [...folders.values()] }
}

export function loadBookmarks(raw: unknown): BookmarkLibrary {
  const data = raw as Partial<BookmarkLibrary> | null
  const bookmarks = Array.isArray(data?.bookmarks) ? data.bookmarks : []
  const bookmarkFolders = Array.isArray(data?.bookmarkFolders) ? data.bookmarkFolders : []
  return combine({ bookmarks: [], bookmarkFolders: [] }, { bookmarks, bookmarkFolders }, true)
}

export function mergeBookmarks(library: BookmarkLibrary, incoming: BookmarkLibrary): BookmarkLibrary {
  if (!Array.isArray(incoming?.bookmarks) || !Array.isArray(incoming.bookmarkFolders))
    throw new Error('Choose a valid bookmarks file.')
  return checkSize(library, combine(library, incoming, false))
}

function withPath(library: BookmarkLibrary, bookmarks: Bookmark[], path?: string[]) {
  if (!path?.length) return checkSize(library, { bookmarks, bookmarkFolders: library.bookmarkFolders })
  const folders = new Map(library.bookmarkFolders.map((folder) => [folderKey(folder), folder]))
  includePath(folders, path)
  return checkSize(library, { bookmarks, bookmarkFolders: [...folders.values()] })
}

function relocate(bookmark: Bookmark, path: string[]) {
  const next = { ...bookmark }
  if (path.length) next.folder = path
  else delete next.folder
  return next
}

// Preserve the library slots of non-favorites while moving one favorite to
// another's position. The new tab shortcuts use this same order.
export function reorderFavorites(library: BookmarkLibrary, url: string, to: string): BookmarkLibrary {
  const favorites = library.bookmarks.filter((item) => item.favorite)
  const from = favorites.findIndex((item) => item.url === url)
  const target = favorites.findIndex((item) => item.url === to)
  if (from < 0 || target < 0) throw new Error('Choose two saved favorites to reorder.')
  if (from === target) return library
  const [moved] = favorites.splice(from, 1)
  favorites.splice(target, 0, moved)
  let index = 0
  return {
    ...library,
    bookmarks: library.bookmarks.map((item) => (item.favorite ? favorites[index++] : item)),
  }
}

export function bookmarkEdit(library: BookmarkLibrary, cmd: BookmarkEdit): BookmarkLibrary {
  const { bookmarks, bookmarkFolders } = library
  switch (cmd?.type) {
    case 'edit': {
      const item = readBookmark(cmd.bookmark)
      const original = cmd.original === undefined ? undefined : checkedURL(cmd.original, true)
      const index = bookmarks.findIndex((entry) => entry.url === original)
      if (original && index < 0) throw new Error('This bookmark no longer exists.')
      if (item.url !== original && bookmarks.some((entry) => entry.url === item.url))
        throw new Error('This address is already bookmarked.')
      const next = index < 0 ? [item, ...bookmarks] : bookmarks.with(index, item)
      return withPath(library, next, item.folder)
    }
    case 'move':
    case 'favorite':
    case 'remove': {
      if (!Array.isArray(cmd.urls) || !cmd.urls.length) throw new Error('Select at least one bookmark.')
      const selected = new Set(Array.from(cmd.urls, (url) => checkedURL(url, true)))
      const existing = new Set(bookmarks.map((entry) => entry.url))
      for (const url of selected)
        if (!existing.has(url)) throw new Error('A selected bookmark no longer exists.')
      if (cmd.type === 'remove')
        return { bookmarks: bookmarks.filter((entry) => !selected.has(entry.url)), bookmarkFolders }
      if (cmd.type === 'move') {
        const path = checkedPath(cmd.folder)
        return withPath(
          library,
          bookmarks.map((entry) => (selected.has(entry.url) ? relocate(entry, path) : entry)),
          path,
        )
      }
      if (typeof cmd.value !== 'boolean') throw new Error('Choose whether to mark these as favorites.')
      const next = bookmarks.map((entry) => {
        if (!selected.has(entry.url)) return entry
        const copy = { ...entry }
        if (cmd.value) copy.favorite = true
        else delete copy.favorite
        return copy
      })
      return { bookmarks: next, bookmarkFolders }
    }
    case 'createFolder':
    case 'removeFolder':
    case 'renameFolder': {
      const path = checkedPath(cmd.path)
      if (!path.length) throw new Error('Choose a folder other than the root.')
      const exists = (target: string[]) => {
        const key = folderKey(target)
        return bookmarkFolders.some((folder) => folderKey(folder) === key)
      }
      if (cmd.type === 'createFolder') {
        if (exists(path)) throw new Error('This folder already exists.')
        return withPath(library, bookmarks, path)
      }
      if (!exists(path)) throw new Error('This folder no longer exists.')
      const inside = (target?: string[]) => path.every((name, i) => target?.[i] === name)
      const parent = path.slice(0, -1)
      if (cmd.type !== 'renameFolder') {
        return {
          bookmarks: bookmarks.map((entry) => (inside(entry.folder) ? relocate(entry, parent) : entry)),
          bookmarkFolders: bookmarkFolders.filter((folder) => !inside(folder)),
        }
      }
      const renamed = checkedPath([...parent, cmd.name])
      if (folderKey(renamed) !== folderKey(path) && exists(renamed))
        throw new Error('This folder already exists.')
      const rename = (folder: string[]) => [...renamed, ...folder.slice(path.length)]
      return {
        bookmarks: bookmarks.map((entry) =>
          entry.folder && inside(entry.folder) ? relocate(entry, rename(entry.folder)) : entry,
        ),
        bookmarkFolders: bookmarkFolders.map((folder) => (inside(folder) ? rename(folder) : folder)),
      }
    }
    default:
      throw new Error('Choose a valid bookmark action.')
  }
}
