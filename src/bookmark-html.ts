import { Parser } from 'htmlparser2'
import { webURL, type Bookmark, type BookmarkLibrary } from './shared.ts'

const maxDepth = 12
const ignored = new Set(['script', 'style', 'template', 'noscript'])

// Netscape uses <p> as a separator after each list, including </DL><p>.
// Treating it as a container makes sibling folders appear nested to the parser.
class BookmarkParser extends Parser {
  protected override isVoidElement(name: string) {
    return name === 'p' || super.isVoidElement(name)
  }
}

function label(value: string, limit: number) {
  return value
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .trim()
    .slice(0, limit)
    .trimEnd()
    .toWellFormed()
}

function note(value: string) {
  return value
    .trim()
    .slice(0, 1024)
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
    .trim()
    .slice(0, 500)
    .trimEnd()
    .toWellFormed()
}

// Netscape files pair each folder heading with the following DL. DT and DD end
// tags are usually omitted. Read tokens only, without constructing a document.
export function parseBookmarkHTML(html: string): BookmarkLibrary & { skipped: number; duplicates: number } {
  const bookmarks: Bookmark[] = []
  const bookmarkFolders: string[][] = []
  const urls = new Set<string>()
  const folders = new Set<string>()
  const lists: string[][] = []
  let duplicates = 0
  let skipped = 0
  let depth = 0
  let ignoreDepth = 0
  let inEntry = false
  let heading = ''
  let bookmark: Bookmark | undefined
  let capture = ''
  let text = ''

  function append(value: string) {
    if (!capture || ignoreDepth || text.length >= 1024) return
    text += (text ? value : value.trimStart()).slice(0, 1024 - text.length)
  }

  function finish() {
    if (capture === 'h3') heading = label(text, 80)
    if (capture === 'a' && bookmark) bookmark.title = label(text, 256) || bookmark.title
    if (capture === 'dd' && bookmark && !bookmark.note) {
      const description = note(text)
      if (description) bookmark.note = description
    }
    capture = ''
    text = ''
  }

  function openList() {
    let path = lists.at(-1) ?? []
    if (heading && path.length < maxDepth) {
      path = [...path, heading]
      const key = JSON.stringify(path)
      if (!folders.has(key)) {
        folders.add(key)
        if (folders.size > 2_000) throw new Error('Choose a file with at most 2,000 folders.')
        bookmarkFolders.push(path)
      }
    }
    lists.push(path)
  }

  function readLink(attrs: Record<string, string>) {
    const url = webURL(attrs.href)
    if (!url || url.href.length > 16384) {
      skipped++
      return
    }
    if (urls.has(url.href)) {
      duplicates++
      return
    }
    urls.add(url.href)
    if (urls.size > 20_000) throw new Error('Choose a file with at most 20,000 bookmarks.')
    const item: Bookmark = { url: url.href, title: label(url.hostname, 256) }
    const path = lists.at(-1)
    if (path?.length) item.folder = [...path]
    if (attrs['data-elysium-favorite'] === 'true') item.favorite = true
    const description = note(attrs['data-elysium-note'] ?? '')
    if (description) item.note = description
    bookmarks.push(item)
    return item
  }

  const parser = new BookmarkParser({
    onopentag(name, attrs) {
      // Bound the parser's open-tag stack independently of folder depth.
      if (++depth > 256) throw new Error('This bookmark file contains too many nested HTML tags.')
      if (ignoreDepth || ignored.has(name)) {
        ignoreDepth++
        return
      }
      if (name === 'br') return append(capture === 'dd' ? '\n' : ' ')
      if (name === 'a' && capture === 'dd') return
      if (!['dl', 'dt', 'dd', 'hr', 'h3', 'a'].includes(name)) return
      finish()
      if (name === 'dd') {
        capture = 'dd'
        return
      }
      if (name === 'dl') openList()
      if (name === 'dt') inEntry = true
      heading = ''
      bookmark = undefined
      if (!inEntry && !lists.length) return
      if (name === 'a') bookmark = readLink(attrs)
      if (name === 'h3' || bookmark) capture = name
    },
    ontext: append,
    onclosetag(name) {
      depth--
      if (ignoreDepth) {
        ignoreDepth--
        return
      }
      if (capture === name) finish()
      if (name === 'dt') inEntry = false
      if (name === 'dl') {
        lists.pop()
        heading = ''
        bookmark = undefined
      }
    },
  })
  parser.end(html)
  return { bookmarks, bookmarkFolders, skipped, duplicates }
}

function escapeHTML(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('\n', '&#10;')
}

type Folder = { children: Map<string, Folder>; links: string[] }

export function exportBookmarkHTML(library: BookmarkLibrary): string {
  const root: Folder = { children: new Map(), links: [] }

  function folderAt(path: string[]) {
    let parent = root
    for (const segment of path.slice(0, maxDepth)) {
      const name = label(segment, 80)
      if (!name) continue
      let child = parent.children.get(name)
      if (!child) {
        child = { children: new Map(), links: [] }
        parent.children.set(name, child)
      }
      parent = child
    }
    return parent
  }

  for (const folder of library.bookmarkFolders) folderAt(folder)
  for (const bookmark of library.bookmarks) {
    const url = webURL(bookmark.url)
    if (!url) continue
    // Older profiles may have a valid address that exceeds the limit when encoded.
    const href = url.href.length > 16384 ? bookmark.url.trim() : url.href
    let attrs = `HREF="${escapeHTML(href)}"`
    if (bookmark.favorite) attrs += ' data-elysium-favorite="true"'
    const description = note(bookmark.note ?? '')
    if (description) attrs += ` data-elysium-note="${escapeHTML(description)}"`
    const title = label(bookmark.title, 256) || label(url.hostname, 256)
    folderAt(bookmark.folder ?? []).links.push(`<DT><A ${attrs}>${escapeHTML(title)}</A>`)
  }

  const lines = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
  ]
  function writeList(folder: Folder, indent: string) {
    lines.push(indent + '<DL><p>')
    for (const link of folder.links) lines.push(indent + '    ' + link)
    for (const [name, child] of folder.children) {
      lines.push(`${indent}    <DT><H3>${escapeHTML(name)}</H3>`)
      writeList(child, indent + '    ')
    }
    lines.push(indent + '</DL><p>')
  }
  writeList(root, '')
  return lines.join('\n') + '\n'
}
