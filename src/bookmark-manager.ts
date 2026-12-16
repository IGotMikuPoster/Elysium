import { open } from 'node:fs/promises'
import { extname } from 'node:path'
import { bookmarkEdit, mergeBookmarks, reorderFavorites } from './bookmark-model.ts'
import { exportBookmarkHTML, parseBookmarkHTML } from './bookmark-html.ts'
import { writeAtomic } from './store.ts'
import {
  webURL,
  type Preferences,
  type BookmarkLibrary,
  type BookmarkRequest,
  type BookmarkResult,
  type Link,
} from './shared.ts'

type Context = {
  pickFile: (save: boolean) => Promise<string | undefined>
  pages: (Link & { home: boolean })[]
  openTab: (url: string) => void
}

async function readHTML(file: string) {
  const handle = await open(file, 'r')
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw new RangeError()
    const bytes = Buffer.alloc(stat.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) throw new Error()
      offset += bytesRead
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } finally {
    await handle.close()
  }
}

export class BookmarkManager {
  private prefs: Preferences
  private file?: string
  private changed: () => void
  private previous?: BookmarkLibrary
  private pending?: BookmarkLibrary
  private revision = 0
  private urls = new Set<string>()
  private favorites = new Set<string>()
  private preview: Link[] = []
  favoriteLinks: Link[] = []

  constructor(prefs: Preferences, changed: () => void, file?: string) {
    this.prefs = prefs
    this.file = file
    this.changed = changed
    this.index()
  }

  private index() {
    this.urls.clear()
    this.favorites.clear()
    this.preview = []
    for (const { url, title, favorite } of this.prefs.bookmarks) {
      this.urls.add(url)
      if (favorite) {
        this.favorites.add(url)
        if (this.preview.length < 32) this.preview.push({ title, url })
      }
    }
    this.favoriteLinks = this.preview.slice(0, 6)
  }

  bar(url: string) {
    return { favorites: this.preview, count: this.favorites.size, favorite: this.favorites.has(url) }
  }

  setFavorite(url: string, value: boolean, title?: string): BookmarkResult {
    const saved = this.urls.has(url)
    if (typeof value !== 'boolean' || (!saved && (!value || title === undefined)))
      return { error: 'Choose a current page or saved bookmark.' }
    if (this.favorites.has(url) === value) return {}
    try {
      const next = bookmarkEdit(
        this.library,
        saved
          ? { type: 'favorite', urls: [url], value }
          : { type: 'edit', bookmark: { url, title: (title?.trim() || url).slice(0, 256), favorite: true } },
      )
      return this.apply(next, value ? 'Added to favorites.' : 'Removed from favorites. Bookmark kept.')
    } catch (error) {
      return { error: (error as Error).message }
    }
  }
  reorder(url: string, to: string): BookmarkResult {
    try {
      const library = this.library
      const next = reorderFavorites(library, url, to)
      return next === library ? {} : this.apply(next, 'Favorites reordered.')
    } catch (error) {
      return { error: (error as Error).message }
    }
  }

  get canUndo() {
    return !!this.previous
  }
  private get library(): BookmarkLibrary {
    const { bookmarks, bookmarkFolders } = this.prefs
    return { bookmarks, bookmarkFolders }
  }

  starred(url: string) {
    return this.urls.has(url)
  }

  dismiss() {
    this.revision++
    this.pending = undefined
  }

  private apply(next: BookmarkLibrary, message: string, undo = false): BookmarkResult {
    if (this.file) {
      try {
        writeAtomic(this.file, JSON.stringify({ ...this.prefs, ...next }, null, 2))
      } catch {
        return { error: 'Could not save your bookmarks. Check your disk space and try again.' }
      }
    }
    this.previous = undo ? undefined : this.library
    Object.assign(this.prefs, next)
    this.index()
    this.dismiss()
    this.changed()
    return { message }
  }

  toggle(url: string, title: string) {
    const remove = this.starred(url)
    try {
      const next = bookmarkEdit(
        this.library,
        remove
          ? { type: 'remove', urls: [url] }
          : { type: 'edit', bookmark: { url, title: (title.trim() || url).slice(0, 256) } },
      )
      return this.apply(next, remove ? 'Bookmark removed. Undo in Bookmarks.' : 'Bookmark saved.')
    } catch (error) {
      return { error: (error as Error).message }
    }
  }

  private async transfer(save: boolean, pickFile: Context['pickFile']): Promise<BookmarkResult> {
    if (!this.file) return { error: 'File transfer is unavailable in Private.' }
    this.dismiss()
    const revision = this.revision
    let path: string | undefined
    try {
      path = await pickFile(save)
    } catch {
      return { error: 'Could not open the file picker.' }
    }
    if (!path || revision !== this.revision) return { cancelled: true }
    if (!['.html', '.htm'].includes(extname(path).toLowerCase()))
      return { error: 'Choose an HTML file ending in .html or .htm.' }
    if (save) {
      try {
        writeAtomic(path, exportBookmarkHTML(this.library))
      } catch {
        return { error: 'Could not export bookmarks. Choose another location.' }
      }
      return { message: 'Exported ' + this.prefs.bookmarks.length + ' bookmarks.' }
    }

    let html: string
    try {
      html = await readHTML(path)
    } catch (error) {
      return {
        error:
          error instanceof RangeError
            ? 'Choose a bookmarks file of 16 MB or less.'
            : 'Could not read the file. Choose a UTF-8 bookmark export.',
      }
    }
    if (revision !== this.revision) return { cancelled: true }
    const parsed = parseBookmarkHTML(html)
    if (!parsed.bookmarks.length && !parsed.bookmarkFolders.length && !parsed.skipped)
      return { error: 'No bookmarks found. Choose a bookmarks HTML export from your browser.' }
    const next = mergeBookmarks(this.library, parsed)
    const start = this.prefs.bookmarks.length
    const added = next.bookmarks.length - start
    const folders = next.bookmarkFolders.length - this.prefs.bookmarkFolders.length
    if (added || folders) this.pending = next
    return {
      preview: {
        added,
        folders,
        duplicates: parsed.duplicates + parsed.bookmarks.length - added,
        skipped: parsed.skipped,
        sample: next.bookmarks.slice(start, start + 4),
      },
    }
  }

  saveTabs(pages: Context['pages'], folder: string[]): BookmarkResult {
    try {
      const bookmarks = pages
        .filter((page) => !page.home && webURL(page.url))
        .map(({ url, title }) => ({
          url,
          title: (title.trim() || url).slice(0, 256),
          folder: folder,
        }))
      if (!bookmarks.length) return { error: 'Open a website to save it here.' }
      const next = mergeBookmarks(this.library, { bookmarks, bookmarkFolders: [] })
      const added = next.bookmarks.length - this.prefs.bookmarks.length
      if (!added) return { message: 'All open pages are already bookmarked.' }
      return this.apply(next, 'Saved ' + added + ' open ' + (added === 1 ? 'tab.' : 'tabs.'))
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Could not save open tabs.' }
    }
  }

  async run(cmd: BookmarkRequest, context: Context): Promise<BookmarkResult> {
    try {
      switch (cmd.type) {
        case 'importFile':
        case 'exportFile':
          return await this.transfer(cmd.type === 'exportFile', context.pickFile)
        case 'commitImport':
          if (!this.pending) return { error: 'This preview expired. Choose the file again.' }
          return this.apply(
            this.pending,
            'Imported ' + (this.pending.bookmarks.length - this.prefs.bookmarks.length) + ' bookmarks.',
          )
        case 'cancelImport':
          this.dismiss()
          return { cancelled: true }
        case 'undo':
          return this.previous
            ? this.apply(this.previous, 'Last change undone.', true)
            : { error: 'There is nothing to undo.' }
        case 'saveTabs':
          return this.saveTabs(context.pages, cmd.folder)
        case 'openTabs': {
          if (
            !Array.isArray(cmd.urls) ||
            !cmd.urls.length ||
            cmd.urls.length > 20 ||
            cmd.urls.some((url) => !this.urls.has(url))
          )
            return { error: 'Select between 1 and 20 saved bookmarks to open.' }
          for (const url of new Set(cmd.urls)) context.openTab(url)
          return { message: 'Opened in background tabs.' }
        }
        default:
          return this.apply(
            bookmarkEdit(this.library, cmd),
            {
              edit: 'Bookmark saved.',
              move: 'Bookmarks moved.',
              favorite:
                cmd.type === 'favorite' && cmd.value ? 'Added to favorites.' : 'Removed from favorites.',
              remove: 'Deleted. Use Undo to restore.',
              createFolder: 'Folder created.',
              removeFolder: 'Folder removed. Bookmarks kept.',
              renameFolder: 'Folder renamed.',
            }[cmd.type],
          )
      }
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Could not update bookmarks.' }
    }
  }
}
