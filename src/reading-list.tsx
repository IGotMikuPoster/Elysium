import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, BookOpen, Check, HardDrive, LibraryBig, Search, Trash2, X } from 'lucide-react'
import { IconButton, panel, send } from './common.tsx'
import { minutes } from './reading.ts'
import type { ReadingResult, SavedArticle } from './shared.ts'

const filters = ['All', 'Unread', 'In progress', 'Finished'] as const
const status = (progress: number) => (progress >= 0.99 ? 'Finished' : progress > 0 ? 'In progress' : 'Unread')
export function ReadingList({ open }: { open: (result: ReadingResult) => void }) {
  const [data, setData] = useState<ReadingResult>()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<(typeof filters)[number]>('All')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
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
        else if (query) setQuery('')
        else panel(null)
      }
      if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        input.current?.focus()
        input.current?.select()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [confirm, query])
  async function act(type: 'open' | 'remove', book: SavedArticle) {
    setBusy(true)
    setError('')
    try {
      const result = await window.elysium.reading({ type, id: book.id })
      if (result.error) setError(result.error)
      else if (type === 'open' && result.article) open(result)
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
          <h2>Saved articles</h2>
          <span>
            <HardDrive />
            Available offline
          </span>
        </div>
        <div className="shelf-filters">
          {filters.map((name) => (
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
          ))}
          <span className="spacer" />
          <div className="shelf-search">
            <Search />
            <input
              ref={input}
              placeholder="Search title or site"
              aria-label="Search saved articles"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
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
        ) : !data.error && !visible.length ? (
          <div className="shelf-empty">
            <BookOpen />
            <strong>{data.list?.length ? 'No matching articles' : 'Save something for later'}</strong>
            <p>
              {data.list?.length
                ? 'Try another title or filter.'
                : 'Open an article, press F9 and choose Save offline. Your reading position will be saved here too.'}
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
