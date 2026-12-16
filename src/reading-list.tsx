import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  BookOpen,
  Check,
  HardDrive,
  Highlighter,
  LibraryBig,
  MessageSquareText,
  ChevronRight,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { IconButton, panel, send } from './common.tsx'
import { HighlightExcerpt } from './highlight-excerpt.tsx'
import { minutes } from './reading.ts'
import {
  highlightColors,
  highlightPageSize,
  type HighlightColor,
  type HighlightPage,
  type ReadingResult,
  type SavedArticle,
} from './shared.ts'

const filters = ['All', 'Unread', 'In progress', 'Finished'] as const
const status = (progress: number) => (progress >= 0.99 ? 'Finished' : progress > 0 ? 'In progress' : 'Unread')
export type LibraryView = { highlights: boolean; query: string; color?: HighlightColor; offset: number }
type Props = {
  open: (result: ReadingResult) => void
  library: LibraryView
  setLibrary: (value: LibraryView) => void
}
export function ReadingList({ open, library, setLibrary }: Props) {
  const [data, setData] = useState<ReadingResult>()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<(typeof filters)[number]>('All')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const [results, setResults] = useState<HighlightPage>()
  const [searchError, setSearchError] = useState('')
  const notes = library.highlights
  const filterNotes = (part: Partial<LibraryView>) => setLibrary({ ...library, offset: 0, ...part })
  useEffect(() => {
    if (!notes || !data?.list) return
    let live = true
    setResults(undefined)
    setSearchError('')
    const timer = setTimeout(
      async () => {
        try {
          const result = await window.elysium.reading({
            type: 'highlights',
            query: library.query,
            offset: library.offset,
            color: library.color,
          })
          if (!live) return
          const page = result.matches
          if (!page) {
            setSearchError(result.error || 'Could not search highlights.')
            return
          }
          if (page.offset > 0 && page.offset >= page.total) {
            setLibrary({ ...library, offset: 0 })
            return
          }
          setResults(page)
        } catch {
          if (live) setSearchError('Could not search highlights.')
        }
      },
      library.query ? 160 : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [library, data, notes, setLibrary])
  useEffect(() => {
    let live = true
    void window.elysium.reading({ type: 'list' }).then((result) => {
      if (live) setData(result)
    })
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (confirm) setConfirm('')
        else if (notes && library.query) filterNotes({ query: '' })
        else if (notes && library.color) filterNotes({ color: undefined })
        else if (notes) filterNotes({ highlights: false })
        else if (query) setQuery('')
        else panel(null)
      }
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'h') {
        event.preventDefault()
        setConfirm('')
        filterNotes({ highlights: !notes })
      }
      if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        input.current?.focus()
        input.current?.select()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [confirm, query, library])
  async function act(type: 'open' | 'remove', book: SavedArticle, selected?: string) {
    setBusy(true)
    setError('')
    try {
      const result = await window.elysium.reading({ type, id: book.id })
      if (result.error) setError(result.error)
      else if (type === 'open' && result.article) open({ ...result, selected })
      else if (result.list) setData(result)
    } finally {
      setBusy(false)
      setConfirm('')
    }
  }
  const visible =
    data?.list?.filter(
      (book) =>
        (filter === 'All' || filter === status(book.progress)) &&
        (book.title + ' ' + new URL(book.url).hostname).toLowerCase().includes(query.trim().toLowerCase()),
    ) ?? []
  const books = new Map(data?.list?.map((book) => [book.id, book]))
  const total = data?.list?.reduce((sum, book) => sum + (book.highlightCount ?? 0), 0) ?? 0
  return (
    <section className="reading-library" role="dialog" aria-label="Reading list">
      <div className="shelf-top">
        <LibraryBig />
        <h2>Reading list</h2>
        <span className="spacer" />
        <IconButton title="Close reading list" onClick={() => panel(null)}>
          <X />
        </IconButton>
      </div>
      <div className="shelf-inner">
        <div className="shelf-heading">
          <div className="reading-switch">
            <button aria-pressed={!notes} onClick={() => filterNotes({ highlights: false })}>
              Saved articles
            </button>
            <button
              aria-pressed={notes}
              onClick={() => {
                setConfirm('')
                filterNotes({ highlights: true })
              }}
              aria-keyshortcuts="Control+Shift+H"
            >
              <Highlighter /> Highlights <span aria-hidden="true">{total}</span>
            </button>
          </div>
          <span>
            <HardDrive />
            Available offline
          </span>
        </div>
        <div className="shelf-filters">
          {notes ? (
            <div className="shelf-colors" role="group" aria-label="Highlight color">
              <button aria-pressed={!library.color} onClick={() => filterNotes({ color: undefined })}>
                All colors
              </button>
              {highlightColors.map((color) => (
                <button
                  key={color}
                  data-color={color}
                  aria-pressed={library.color === color}
                  onClick={() => filterNotes({ color: library.color === color ? undefined : color })}
                >
                  <i />
                  {color}
                </button>
              ))}
            </div>
          ) : (
            filters.map((name) => (
              <button
                key={name}
                aria-pressed={name === filter}
                onClick={() => {
                  setFilter(name)
                  setConfirm('')
                }}
              >
                {name}
              </button>
            ))
          )}
          <span className="spacer" />
          <div className="shelf-search">
            <Search />
            <input
              ref={input}
              placeholder={notes ? 'Search quotes, notes or sites' : 'Search title or site'}
              aria-label={notes ? 'Search saved highlights' : 'Search saved articles'}
              value={notes ? library.query : query}
              maxLength={notes ? 160 : undefined}
              onChange={(event) =>
                notes ? filterNotes({ query: event.target.value }) : setQuery(event.target.value)
              }
            />
          </div>
        </div>
        {(data?.error || error) && (
          <p role="alert" className="warning">
            {data?.error || error}
          </p>
        )}
        {!!data?.unreadable && (
          <p role="status" className="warning">
            Could not open {data.unreadable} saved {data.unreadable === 1 ? 'file' : 'files'}. The originals
            are still on disk.
          </p>
        )}
        {!data ? (
          <div className="empty">Opening your reading list…</div>
        ) : notes && !data.error ? (
          <section aria-label="Saved highlights" className="saved-highlights">
            {searchError ? (
              <p role="alert" className="warning">
                {searchError}
              </p>
            ) : !results ? (
              <div role="status" className="empty">
                Looking up highlights…
              </div>
            ) : (
              <>
                {!!results.unavailable && (
                  <p role="alert" className="warning">
                    Some articles could not be read.
                  </p>
                )}
                {results.total ? (
                  <div className="highlights-pages">
                    <small role="status">
                      {results.offset + 1}–{results.offset + results.rows.length} of {results.total}{' '}
                      {results.total === 1 ? 'highlight' : 'highlights'}
                    </small>
                    {results.total > highlightPageSize && (
                      <>
                        <button
                          className="secondary"
                          disabled={!results.offset}
                          onClick={() => filterNotes({ offset: results.offset - highlightPageSize })}
                        >
                          Previous
                        </button>
                        <button
                          className="secondary"
                          disabled={results.offset + highlightPageSize >= results.total}
                          onClick={() => filterNotes({ offset: results.offset + highlightPageSize })}
                        >
                          Next
                        </button>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="shelf-empty">
                    <Highlighter />
                    <strong>
                      {total ? 'No matching highlights' : 'Save a passage to start your collection'}
                    </strong>
                    {total ? (
                      <button
                        className="secondary"
                        onClick={() => filterNotes({ query: '', color: undefined })}
                      >
                        Clear filters
                      </button>
                    ) : (
                      <p>Open an article in Reader, select some text and choose Highlight.</p>
                    )}
                  </div>
                )}
                {results.rows.map((hit) => {
                  const book = books.get(hit.bookId)
                  return (
                    book && (
                      <button
                        className="shelf-hit"
                        key={book.id + hit.id}
                        data-color={hit.color}
                        disabled={busy}
                        onClick={() => void act('open', book, hit.id)}
                      >
                        <span>
                          <small>
                            <bdi>{book.title}</bdi>
                            <span>{new URL(book.url).hostname}</span>
                          </small>
                          <span className="shelf-quote" dir="auto">
                            <HighlightExcerpt text={hit.quote} query={library.query} />
                          </span>
                          {hit.note && (
                            <span className="shelf-note-text">
                              <MessageSquareText />
                              <bdi>
                                <HighlightExcerpt text={hit.note} query={library.query} />
                              </bdi>
                            </span>
                          )}
                        </span>
                        <ChevronRight />
                      </button>
                    )
                  )
                })}
              </>
            )}
          </section>
        ) : !data.error && !visible.length ? (
          <div className="shelf-empty">
            <BookOpen />
            <strong>{data.list?.length ? 'No matching articles' : 'Save something for later'}</strong>
            <p>
              {data.list?.length
                ? 'Try another title or filter.'
                : 'Open an article in Reader mode and choose Save offline. Your reading position will be saved here too.'}
            </p>
          </div>
        ) : (
          visible.map((book) => (
            <div className="reading-entry" key={book.id}>
              <button className="reading-open" disabled={busy} onClick={() => void act('open', book)}>
                <span className="book-tile">
                  {status(book.progress) === 'Finished' ? <Check /> : <BookOpen />}
                </span>
                <span className="book-info">
                  <small>
                    {new URL(book.url).hostname} · {minutes(book.words)} min read
                    {!!book.highlightCount && (
                      <>
                        {' '}
                        · {book.highlightCount} {book.highlightCount === 1 ? 'highlight' : 'highlights'}
                      </>
                    )}
                  </small>
                  <strong dir="auto">{book.title}</strong>
                  <span className="book-progress">
                    <progress value={book.progress} max={1} />
                    {status(book.progress) === 'In progress'
                      ? Math.max(1, Math.round(book.progress * 100)) + '% read'
                      : status(book.progress)}
                  </span>
                </span>
              </button>
              {confirm === book.id ? (
                <div className="actions">
                  {!!book.highlightCount && <small>Also removes highlights and notes</small>}
                  <button className="secondary" onClick={() => setConfirm('')}>
                    Cancel
                  </button>
                  <button className="danger" disabled={busy} onClick={() => void act('remove', book)}>
                    Remove
                  </button>
                </div>
              ) : (
                <>
                  <IconButton
                    title="Open original in new tab"
                    onClick={() => send({ type: 'navigate', value: book.url, target: 'new' })}
                  >
                    <ArrowUpRight />
                  </IconButton>
                  <IconButton title="Remove article" disabled={busy} onClick={() => setConfirm(book.id)}>
                    <Trash2 />
                  </IconButton>
                </>
              )}
            </div>
          ))
        )}
        {!!data?.list?.length && (
          <p className="shelf-note">
            Saved text stays on this device. Opening an original or following a link connects to its website.
          </p>
        )}
      </div>
    </section>
  )
}
