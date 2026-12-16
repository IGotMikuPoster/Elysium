import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Copy,
  Highlighter,
  LockKeyhole,
  MessageSquareText,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { IconButton } from './common.tsx'
import { HighlightExcerpt } from './highlight-excerpt.tsx'
import { highlightQuote, maxNoteChars, highlightSearchText as searchText } from './highlights.ts'
import {
  highlightColors,
  type Article,
  type Highlight,
  type HighlightChange,
  type HighlightColor,
  type HighlightDraft,
} from './shared.ts'

type Tools = { x: number; y: number; issue?: string; onAdd: () => void }

export function HighlightTools({ x, y, issue, onAdd }: Tools) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = ref.current!
    const place = () => {
      const { width, height } = node.getBoundingClientRect()
      node.style.left = Math.max(8, Math.min(x - width / 2, innerWidth - width - 8)) + 'px'
      node.style.top = Math.max(8, Math.min(y + 8, innerHeight - height - 8)) + 'px'
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(node)
    window.addEventListener('resize', place)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [x, y])

  return (
    <div className="highlight-tools" ref={ref} onMouseDown={(event) => event.preventDefault()}>
      {issue ? (
        <span role="status">{issue}</span>
      ) : (
        <button
          type="button"
          aria-keyshortcuts="Control+Shift+H"
          title="Highlight (Ctrl + Shift + H)"
          onClick={onAdd}
        >
          <Highlighter /> Highlight
        </button>
      )}
    </div>
  )
}

type Draft = HighlightDraft & { id?: string }
type Panel = {
  article: Article
  highlights: Highlight[]
  draft?: Draft
  current?: string
  onCopy: (id: string) => void
  onEdit: (highlight: Highlight) => void
  onJump: (id: string) => void
  onClose: () => void
  onCancel: () => void
  onSave: (change: HighlightChange) => void
  busy: boolean
  error: string
  requiresSave: boolean
}

function Swatch({ selected }: { selected: boolean }) {
  return (
    <i className="highlight-swatch" aria-hidden="true">
      {selected && <Check />}
    </i>
  )
}

function HighlightEditor({
  article,
  draft,
  busy,
  onCancel,
  onSave,
  requiresSave,
}: Pick<Panel, 'article' | 'busy' | 'onCancel' | 'onSave' | 'requiresSave'> & { draft: Draft }) {
  const [note, setNote] = useState(draft.note)
  const [color, setColor] = useState(draft.color)
  const [confirm, setConfirm] = useState(false)
  const { id } = draft
  const quote = useMemo(() => highlightQuote(article, draft), [article, draft])

  function commit() {
    if (busy) return
    if (id) onSave({ type: 'edit', id, note, color })
    else onSave({ type: 'add', draft: { ...draft, note, color } })
  }

  if (confirm && id)
    return (
      <div
        className="highlight-confirm"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            if (!busy) setConfirm(false)
          }
        }}
      >
        <strong>Remove highlight?</strong>
        <blockquote dir="auto" data-color={draft.color}>
          {quote}
        </blockquote>
        <p>
          {draft.note || note.trim() ? 'This also deletes your note. ' : ''}The article stays in your reading
          list.
        </p>
        <div className="highlight-actions">
          <button className="secondary" autoFocus disabled={busy} onClick={() => setConfirm(false)}>
            Keep highlight
          </button>
          <button className="danger" disabled={busy} onClick={() => onSave({ type: 'delete', id })}>
            Remove
          </button>
        </div>
      </div>
    )

  return (
    <form
      className="highlight-editor"
      onSubmit={(event) => {
        event.preventDefault()
        commit()
      }}
      onKeyDown={(event) => {
        if (event.ctrlKey && event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.stopPropagation()
          if (!event.repeat) commit()
        }
      }}
    >
      <div className="highlight-fields">
        <blockquote dir="auto" data-color={color}>
          {quote}
        </blockquote>
        <div className="highlight-colors" role="group" aria-label="Highlight color">
          {highlightColors.map((value) => (
            <button
              type="button"
              key={value}
              data-color={value}
              aria-pressed={color === value}
              disabled={busy}
              onClick={() => setColor(value)}
            >
              <Swatch selected={color === value} />
              {value}
            </button>
          ))}
        </div>
        <label className="highlight-note">
          <span>
            Note
            <small>{note ? note.length + ' / ' + maxNoteChars : 'Optional'}</small>
          </span>
          <textarea
            autoFocus
            dir="auto"
            aria-label="Note"
            placeholder="Add a thought or question…"
            spellCheck={false}
            autoComplete="off"
            maxLength={maxNoteChars}
            value={note}
            disabled={busy}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        {requiresSave && (
          <p className="highlight-storage">
            <LockKeyhole />
            This saves a Windows-protected copy of the article and your highlight in your reading list.
          </p>
        )}
      </div>
      <div className="highlight-actions">
        {id && (
          <IconButton title="Remove highlight" disabled={busy} onClick={() => setConfirm(true)}>
            <Trash2 />
          </IconButton>
        )}
        <button type="button" className="secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button
          className="primary"
          type="submit"
          disabled={busy}
          title="Save (Ctrl + Enter)"
          aria-keyshortcuts="Control+Enter"
        >
          {requiresSave ? 'Save article and highlight' : 'Save highlight'}
        </button>
      </div>
    </form>
  )
}

function HighlightList({
  highlights,
  article,
  current,
  onJump,
  onEdit,
  onCopy,
  busy,
}: Pick<Panel, 'onCopy' | 'highlights' | 'article' | 'current' | 'onJump' | 'onEdit' | 'busy'>) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<HighlightColor>()
  const selected = useRef<HTMLLIElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const entries = useMemo(
    () =>
      highlights.map((item) => {
        const quote = highlightQuote(article, item)
        return { item, quote, text: searchText(quote + ' ' + item.note) }
      }),
    [article, highlights],
  )
  const needle = searchText(query)
  const shown = entries.filter(
    ({ item, text }) => (!filter || item.color === filter) && text.includes(needle),
  )

  useLayoutEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [current])

  if (!highlights.length)
    return (
      <div className="highlight-empty">
        <Highlighter />
        <strong>Your highlights</strong>
        <p>
          Select text in the article and choose <b>Highlight</b>. You can add a note to each passage.
        </p>
      </div>
    )
  return (
    <div
      className="highlight-browser"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && (query || filter) && !event.nativeEvent.isComposing) {
          event.stopPropagation()
          if (query) setQuery('')
          else setFilter(undefined)
        }
      }}
    >
      <div className="highlight-search">
        <Search />
        <input
          ref={input}
          aria-label="Search highlights"
          placeholder="Search passages and notes"
          value={query}
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && shown.length && !busy && !event.nativeEvent.isComposing) {
              event.preventDefault()
              onJump(shown[0].item.id)
            }
          }}
        />
        {query && (
          <IconButton
            title="Clear search"
            onClick={() => {
              setQuery('')
              input.current?.focus()
            }}
          >
            <X />
          </IconButton>
        )}
      </div>
      <div className="highlight-filters" role="group" aria-label="Filter by color">
        <button aria-pressed={!filter} onClick={() => setFilter(undefined)}>
          All colors
        </button>
        {highlightColors.map((value) => (
          <button
            key={value}
            data-color={value}
            aria-pressed={filter === value}
            aria-label={'Filter by ' + value}
            title={value}
            onClick={() => setFilter(filter === value ? undefined : value)}
          >
            <Swatch selected={filter === value} />
          </button>
        ))}
        <small role="status">
          {shown.length}
          {shown.length !== entries.length && ' / ' + entries.length}
        </small>
      </div>
      {!shown.length ? (
        <div className="highlight-empty">
          <strong>No matching highlights</strong>
          <button
            className="secondary"
            onClick={() => {
              setFilter(undefined)
              setQuery('')
              input.current?.focus()
            }}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <ol className="highlight-list">
          {shown.map(({ item, quote }) => (
            <li
              className="highlight-entry"
              key={item.id}
              data-color={item.color}
              ref={current === item.id ? selected : undefined}
            >
              <button
                className="highlight-jump"
                aria-current={current === item.id}
                title={'Jump to ' + item.color.toLowerCase() + ' highlight'}
                disabled={busy}
                onClick={() => onJump(item.id)}
              >
                <span dir="auto">
                  <HighlightExcerpt text={quote} query={query} />
                </span>
                {item.note && (
                  <small>
                    <MessageSquareText />
                    <bdi>
                      <HighlightExcerpt text={item.note} query={query} />
                    </bdi>
                  </small>
                )}
              </button>
              <div className="highlight-commands">
                <IconButton title="Edit highlight" disabled={busy} onClick={() => onEdit(item)}>
                  <Pencil />
                </IconButton>
                <IconButton
                  title="Copy quote with source"
                  aria-description="Copies the selected passage, author, title and full web address."
                  disabled={busy}
                  onClick={() => onCopy(item.id)}
                >
                  <Copy />
                </IconButton>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

export function HighlightPanel(props: Panel) {
  const { draft, busy, error, onClose } = props
  return (
    <aside className="highlight-panel" aria-label="Highlights" aria-busy={busy}>
      <div className="highlight-heading">
        <Highlighter />
        <h2>{draft ? (draft.id ? 'Edit highlight' : 'New highlight') : 'Highlights'}</h2>
        <IconButton title="Close highlights" onClick={onClose} disabled={busy}>
          <X />
        </IconButton>
      </div>
      {error && (
        <p role="alert" className="warning">
          {error}
        </p>
      )}
      {draft ? (
        <HighlightEditor
          key={draft.id ?? [draft.startBlock, draft.startOffset, draft.endBlock, draft.endOffset].join('-')}
          {...props}
          draft={draft}
        />
      ) : (
        <HighlightList {...props} />
      )}
    </aside>
  )
}
