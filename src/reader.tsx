import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  Download,
  Highlighter,
  LibraryBig,
  List,
  Minus,
  Plus,
  Search,
  Type,
  X,
} from 'lucide-react'
import { IconButton, panel, send } from './common.tsx'
import { minutes } from './reading.ts'
import { HighlightPanel, HighlightTools } from './highlight-panel.tsx'
import { markedText, usePassage, type Match, type Segment } from './reader-marks.tsx'
import { highlightSegments } from './highlights.ts'
import { ReadingList, type LibraryView } from './reading-list.tsx'
import {
  defaultReader,
  type Article,
  type Block,
  type Highlight,
  type HighlightDraft,
  type HighlightChange,
  type Passage,
  type ReaderSettings,
  type ReadingResult,
  type State,
} from './shared.ts'

function Appearance({
  prefs,
  change,
}: {
  prefs: ReaderSettings
  change: (patch: Partial<ReaderSettings>) => void
}) {
  return (
    <section className="reader-settings" aria-label="Reading settings">
      <strong>Text size</strong>
      <div className="text-sizing">
        <IconButton
          title="Decrease text size"
          disabled={prefs.size <= 16}
          onClick={() => change({ size: prefs.size - 1 })}
        >
          <Minus />
        </IconButton>
        <span>{prefs.size} px</span>
        <IconButton
          title="Increase text size"
          disabled={prefs.size >= 30}
          onClick={() => change({ size: prefs.size + 1 })}
        >
          <Plus />
        </IconButton>
      </div>
      <strong>Typeface</strong>
      <div className="reader-choices">
        {(['Serif', 'Sans'] as const).map((font) => (
          <button
            key={font}
            data-font={font}
            aria-pressed={font === prefs.font}
            onClick={() => change({ font })}
          >
            {font}
          </button>
        ))}
      </div>
      <strong>Page width</strong>
      <div className="reader-choices">
        {(['Narrow', 'Standard', 'Wide'] as const).map((width) => (
          <button key={width} aria-pressed={width === prefs.width} onClick={() => change({ width })}>
            {width}
          </button>
        ))}
      </div>
      <strong>Page color</strong>
      <div className="reader-choices">
        {(['Auto', 'Paper', 'Night'] as const).map((tone) => (
          <button key={tone} aria-pressed={tone === prefs.tone} onClick={() => change({ tone })}>
            <i data-tone={tone} />
            {tone}
          </button>
        ))}
      </div>
      <button className="secondary" onClick={() => change(defaultReader)}>
        Reset appearance
      </button>
    </section>
  )
}

function decorated(part: Passage, content: ReactNode) {
  const child =
    part.style === 'bold' ? (
      <strong>{content}</strong>
    ) : part.style === 'italic' ? (
      <em>{content}</em>
    ) : part.style === 'code' ? (
      <code>{content}</code>
    ) : (
      content
    )
  if (!part.href) return child
  const url = part.href
  return (
    <a
      href={url}
      title={'Open in a new tab · ' + url}
      onClick={(event) => {
        event.preventDefault()
        send({ type: 'navigate', value: url, target: 'new' })
      }}
      onAuxClick={(event) => event.preventDefault()}
    >
      {child}
    </a>
  )
}
const tags = {
  paragraph: 'p',
  heading: 'h2',
  subheading: 'h3',
  quote: 'blockquote',
  item: 'p',
  code: 'pre',
  caption: 'figcaption',
} as const
const textOf = (block: Block) => block.parts.map((part) => part.text).join('')

function searchArticle(article: Article, query: string) {
  const matches = new Map<number, Match[]>()
  const needle = query.trim()
  let count = 0
  if (needle) {
    // Preserve original offsets even for characters that expand when lowercased.
    const literal = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
    for (let i = 0; i < article.blocks.length && count < 500; i++) {
      const text = textOf(article.blocks[i])
      const hits: Match[] = []
      let hit
      while (count < 500 && (hit = literal.exec(text)))
        hits.push({ start: hit.index, end: hit.index + hit[0].length, index: count++ })
      if (hits.length) matches.set(i, hits)
    }
  }
  return { matches, count }
}

const TextBlock = memo(function TextBlock({
  block,
  hits,
  selected,
  marks,
  active,
  index,
}: {
  marks?: Segment[]
  active?: string
  block: Block
  hits?: Match[]
  selected: number
  index: number
}) {
  const Tag = tags[block.kind]
  let offset = 0
  return (
    <Tag className={'read-' + block.kind} data-block={index} dir="auto">
      {block.parts.map((part, i) => {
        const start = offset
        offset += part.text.length
        return (
          <span key={i}>{decorated(part, markedText(part.text, start, hits, marks, selected, active))}</span>
        )
      })}
    </Tag>
  )
})

function Reader({
  data,
  state,
  back,
  openSaved,
  offline,
}: {
  data: ReadingResult
  state: State
  back: () => void
  openSaved: (result: ReadingResult) => void
  offline: boolean
}) {
  const article = data.article!
  const privateMode = state.space === 'private'
  const prefs = state.prefs.reader
  const [book, setBook] = useState(data.book)
  const enabled = !!data.reader && !privateMode && !data.changed
  const [highlights, setHighlights] = useState<Highlight[]>(() => data.highlights ?? [])
  const [showNotes, setShowNotes] = useState(!!data.selected)
  const [active, setActive] = useState(data.selected)
  const [draft, setDraft] = useState<HighlightDraft & { id?: string }>()
  const [noteError, setNoteError] = useState('')
  const [seek, setSeek] = useState(data.selected)
  const segments = useMemo(() => highlightSegments(highlights), [highlights])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(data.error ?? '')
  const [settings, setSettings] = useState(false)
  const [contents, setContents] = useState(window.innerWidth >= 1140 && !data.selected)
  const [finding, setFinding] = useState(false)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [section, setSection] = useState(-1)
  const [progress, setProgress] = useState(data.changed ? 0 : (data.book?.progress ?? 0))
  const position = useRef(progress)
  const area = useRef<HTMLDivElement>(null)
  const picked = usePassage(area, article, highlights, enabled && !busy && !draft)
  const input = useRef<HTMLInputElement>(null)
  const anchor = useRef<HTMLDivElement>(null)
  const { matches, count } = useMemo(() => searchArticle(article, query), [article, query])
  const headings = useMemo(
    () =>
      article.blocks.flatMap((block, i) =>
        ['heading', 'subheading'].includes(block.kind)
          ? [{ i, text: textOf(block), sub: block.kind === 'subheading' }]
          : [],
      ),
    [article],
  )
  const paragraphs = useMemo(
    () =>
      article.blocks.map((block, i) => (
        <TextBlock
          key={i}
          block={block}
          index={i}
          hits={matches.get(i)}
          selected={index}
          marks={segments.get(i)}
          active={active}
        />
      )),
    [article, index, matches, segments, active],
  )
  const change = (patch: Partial<ReaderSettings>) =>
    send({ type: 'readerSettings', value: { ...prefs, ...patch } })
  const closeFind = () => {
    setFinding(false)
    setQuery('')
    setIndex(0)
    area.current?.focus()
  }
  const next = (delta: number) => {
    if (count) setIndex((index + count + delta) % count)
  }
  function closeNotes() {
    if (busy) return
    setShowNotes(false)
    setDraft(undefined)
    setActive(undefined)
    setNoteError('')
    area.current?.focus({ preventScroll: true })
  }
  function browse(id?: string) {
    setShowNotes(true)
    setContents(false)
    setSettings(false)
    setNoteError('')
    setActive(id)
    setSeek(id)
  }
  function add() {
    if (!picked || picked.issue || busy || draft) return
    const range = picked.range
    window.getSelection()?.removeAllRanges()
    browse()
    setDraft({ ...range, color: 'Gold', note: '' })
  }
  function edit(mark?: Highlight) {
    if (busy) return
    setDraft(mark)
    setNoteError('')
    if (mark) {
      setActive(mark.id)
      setSeek(mark.id)
    }
  }
  async function annotate(change: HighlightChange) {
    if (!data.reader || busy) return
    setBusy(true)
    setNoteError('')
    try {
      const result = await window.elysium.reading({
        type: 'annotate',
        reader: data.reader,
        change,
        progress: position.current,
      })
      if (!result.book || !result.highlights) {
        setNoteError(result.error || 'Could not save your changes. Please try again.')
        return
      }
      setBook(result.book)
      setHighlights(result.highlights)
      setDraft(undefined)
      setActive(result.selected)
      setSeek(result.selected)
      setError('')
    } catch {
      setNoteError('Could not save your changes. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  async function copyQuote(id: string) {
    if (!data.reader || busy) return
    setNoteError('')
    try {
      const result = await window.elysium.reading({ type: 'copyQuote', id, reader: data.reader })
      if (result.error) setNoteError(result.error)
    } catch {
      setNoteError('Could not copy the quote.')
    }
  }
  async function loadSaved() {
    if (!book || busy) return
    setBusy(true)
    try {
      const result = await window.elysium.reading({ type: 'open', id: book.id })
      if (result.article) openSaved(result)
      else setError(result.error || 'Could not open the saved copy.')
    } finally {
      setBusy(false)
    }
  }
  function showFind() {
    setSettings(false)
    setFinding(true)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.select()
    })
  }
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'h' && enabled && !busy && !draft) {
        event.preventDefault()
        if (picked) add()
        else if (showNotes) closeNotes()
        else browse()
        return
      }
      if (event.key === 'Escape') {
        if (settings) setSettings(false)
        else if (picked) window.getSelection()?.removeAllRanges()
        else if (finding) closeFind()
        else if (draft) edit()
        else if (showNotes) closeNotes()
        else if (contents && window.innerWidth < 1140) setContents(false)
        else back()
      }
      if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        showFind()
      }
      if (event.ctrlKey && ['+', '=', '-', '0'].includes(event.key)) {
        event.preventDefault()
        change({
          size:
            event.key === '0' ? 20 : Math.max(16, Math.min(30, prefs.size + (event.key === '-' ? -1 : 1))),
        })
      }
    }
    function outside(event: PointerEvent) {
      if (!anchor.current?.contains(event.target as Node)) setSettings(false)
    }
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', outside)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('pointerdown', outside)
    }
  })
  useLayoutEffect(() => {
    const node = area.current!
    node.focus({ preventScroll: true })
    const restore = () => {
      node.scrollTop = position.current * Math.max(0, node.scrollHeight - node.clientHeight)
    }
    restore()
    const observer = new ResizeObserver(restore)
    observer.observe(node)
    return () => observer.disconnect()
  }, [prefs.size, prefs.width, prefs.font])
  useLayoutEffect(() => {
    if (count) area.current?.querySelector('mark[data-selected="true"]')?.scrollIntoView({ block: 'center' })
  }, [query, count, index])
  useLayoutEffect(() => {
    if (!seek) return
    const node = area.current!
    const mark = node.querySelector<HTMLElement>('[data-highlight="' + seek + '"]')
    if (mark) {
      mark.scrollIntoView({ block: 'center' })
      onScroll()
    }
    setSeek(undefined)
  }, [seek])
  function onScroll() {
    const node = area.current!
    const range = node.scrollHeight - node.clientHeight
    const value = range > 0 ? Math.max(0, Math.min(1, node.scrollTop / range)) : position.current
    const rounded = Math.round(value * 1000) / 1000
    if (rounded !== position.current) {
      position.current = rounded
      setProgress(rounded)
      if (book && !data.changed)
        void window.elysium.reading({
          type: 'position',
          reader: data.reader!,
          id: book.id,
          progress: rounded,
        })
    }
    if (headings.length) {
      const offset = node.getBoundingClientRect().top + 100
      let current = -1
      for (const heading of node.querySelectorAll<HTMLElement>('[data-block]:is(h2,h3)')) {
        if (heading.getBoundingClientRect().top > offset) break
        current = Number(heading.dataset.block)
      }
      setSection(current)
    }
  }
  function jump(id: number) {
    const node = area.current!
    if (id < 0) node.scrollTop = 0
    else node.querySelector('[data-block="' + id + '"]')?.scrollIntoView({ block: 'start' })
    if (window.innerWidth < 1140) setContents(false)
    node.focus({ preventScroll: true })
  }
  async function save() {
    setBusy(true)
    try {
      const result = await window.elysium.reading({
        type: 'save',
        reader: data.reader!,
        progress: position.current,
      })
      if (result.book) {
        setBook(result.book)
        setError('')
      } else setError(result.error || 'Unable to save this article.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="reader-page" role="dialog" aria-label="Reader mode" data-tone={prefs.tone}>
      <div className="reader-bar">
        {offline && (
          <IconButton
            title="Back to reading list"
            onClick={() => (state.panel === 'reader' ? panel('readingList') : back())}
          >
            <ArrowLeft />
          </IconButton>
        )}
        <span className="reader-brand">
          <BookOpen />
          {offline ? 'Offline' : 'Reader'}
        </span>
        {!!headings.length && (
          <IconButton
            title="Table of contents"
            aria-pressed={contents}
            disabled={!!draft}
            onClick={() => {
              if (showNotes) closeNotes()
              setContents(!contents)
            }}
          >
            <List />
          </IconButton>
        )}
        <span className="reader-source" title={article.url}>
          {new URL(article.url).hostname}
        </span>
        <span className="spacer" />
        <span className="reader-percent">{Math.round(progress * 100)}%</span>
        <IconButton
          title="Find in article"
          aria-pressed={finding}
          onClick={() => (finding ? closeFind() : showFind())}
        >
          <Search />
        </IconButton>
        {enabled && (
          <IconButton
            title="Highlights"
            aria-keyshortcuts="Control+Shift+H"
            aria-pressed={showNotes}
            disabled={busy}
            onClick={() => (showNotes ? closeNotes() : browse())}
          >
            <Highlighter />
          </IconButton>
        )}
        <div className="reader-anchor" ref={anchor}>
          <IconButton
            title="Reading appearance"
            aria-expanded={settings}
            onClick={() => setSettings(!settings)}
          >
            <Type />
          </IconButton>
          {settings && <Appearance prefs={prefs} change={change} />}
        </div>
        {!privateMode && (
          <IconButton
            title="Reading list"
            onClick={() => (state.panel === 'readingList' ? back() : panel('readingList'))}
          >
            <LibraryBig />
          </IconButton>
        )}
        {offline ? (
          <button
            className="secondary"
            onClick={() => send({ type: 'navigate', value: article.url, target: 'new' })}
          >
            Open original
            <ArrowUpRight />
          </button>
        ) : privateMode ? (
          <small>Private</small>
        ) : (
          <button
            className={book ? 'secondary' : 'primary'}
            disabled={busy || !!draft || !state.restoreAvailable || !data.reader || !!book}
            title={
              state.restoreAvailable
                ? 'Save a Windows-protected text copy on this device'
                : 'Windows protection is unavailable.'
            }
            onClick={() => void save()}
          >
            {book ? <Check /> : <Download />}
            {book ? 'Saved offline' : busy ? 'Saving…' : 'Save offline'}
          </button>
        )}
        <IconButton title="Close reader" onClick={() => panel(null)}>
          <X />
        </IconButton>
        <progress className="reader-progress" max={1} value={progress} />
      </div>
      {data.changed && (
        <div className="reader-different">
          <span>This page differs from your saved copy. Highlights stay with the saved text.</span>
          <button className="secondary" disabled={busy} onClick={() => void loadSaved()}>
            Open saved copy
          </button>
        </div>
      )}
      {error && (
        <div role="alert" className="reader-alert">
          {error}
        </div>
      )}
      {finding && (
        <div className="reader-find">
          <Search />
          <input
            ref={input}
            autoFocus
            aria-label="Find text"
            maxLength={1000}
            placeholder="Find in article"
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setIndex(0)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') next(event.shiftKey ? -1 : 1)
            }}
          />
          <small>
            {count ? index + 1 + ' of ' + count + (count === 500 ? '+' : '') : query ? 'No matches' : ''}
          </small>
          <IconButton title="Previous match" disabled={!count} onClick={() => next(-1)}>
            <ChevronUp />
          </IconButton>
          <IconButton title="Next match" disabled={!count} onClick={() => next(1)}>
            <ChevronDown />
          </IconButton>
          <IconButton title="Close article search" onClick={closeFind}>
            <X />
          </IconButton>
        </div>
      )}
      {picked && !draft && <HighlightTools x={picked.x} y={picked.y} issue={picked.issue} onAdd={add} />}
      <div className="reader-body" data-width={prefs.width} data-highlights={showNotes || undefined}>
        {contents && !!headings.length && (
          <nav aria-label="Article sections" className="reader-outline">
            <strong>Contents</strong>
            <button aria-current={section === -1} onClick={() => jump(-1)}>
              Introduction
            </button>
            {headings.map(({ i, text, sub }) => (
              <button
                key={i}
                title={text}
                className={sub ? 'subhead' : ''}
                aria-current={section === i}
                onClick={() => jump(i)}
              >
                {text}
              </button>
            ))}
          </nav>
        )}
        <div
          className="reader-scroll"
          ref={area}
          onScroll={onScroll}
          tabIndex={0}
          onPointerDown={() => {
            if (window.innerWidth < 1140) setContents(false)
          }}
        >
          <article
            data-font={prefs.font}
            style={{ fontSize: prefs.size + 'px' }}
            onClick={(event) => {
              if (draft || busy || !window.getSelection()?.isCollapsed) return
              const target = event.target as Element
              if (target.closest('a')) return
              const id = target.closest<HTMLElement>('[data-highlight]')?.dataset.highlight
              if (id) browse(id)
            }}
          >
            <div className="article-meta">
              <span>{new URL(article.url).hostname}</span>
              <Clock3 />
              {minutes(article.words)} min read
            </div>
            <h1 dir="auto">{article.title}</h1>
            {article.author && (
              <div className="article-author" dir="auto">
                {article.author}
              </div>
            )}
            <div className="article-rule" />
            {paragraphs}
            <div className="reader-end">
              <button onClick={() => jump(-1)}>
                Back to top <ChevronUp />
              </button>
              <button
                onClick={() => {
                  if (book && !data.changed)
                    void window.elysium.reading({
                      type: 'position',
                      reader: data.reader!,
                      id: book.id,
                      progress: 1,
                    })
                  back()
                }}
              >
                {book && !data.changed ? 'Finish reading' : offline ? 'Reading list' : 'Return to page'}
                <Check />
              </button>
            </div>
          </article>
        </div>
        {enabled && showNotes && (
          <HighlightPanel
            article={article}
            highlights={highlights}
            draft={draft}
            current={active}
            onCopy={copyQuote}
            onEdit={edit}
            onJump={browse}
            onClose={closeNotes}
            onCancel={() => edit()}
            onSave={annotate}
            busy={busy}
            error={noteError}
            requiresSave={!book}
          />
        )}
      </div>
    </section>
  )
}

export function ReaderPanel({ state }: { state: State }) {
  const offline = state.panel === 'readingList'
  const recovery = state.recoveryReader
  const [data, setData] = useState<ReadingResult>()
  const [showingCopy, setShowingCopy] = useState(false)
  const [library, setLibrary] = useState<LibraryView>({ query: '', offset: 0, highlights: false })
  useEffect(() => {
    if (offline) return
    let live = true
    void window.elysium
      .reading(recovery ? { type: 'recover', id: recovery } : { type: 'extract' })
      .then((result) => {
        if (live) setData(result)
      })
    return () => {
      live = false
    }
  }, [offline, recovery])
  useEffect(() => {
    if (data?.article || offline) return
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') panel(null)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [data, offline])
  if (data?.article)
    return (
      <Reader
        key={data.reader}
        data={data}
        state={state}
        offline={offline || showingCopy || !!recovery}
        openSaved={(result) => {
          setShowingCopy(true)
          setData(result)
        }}
        back={() => (offline ? setData(undefined) : panel(null))}
      />
    )
  if (offline) return <ReadingList open={setData} library={library} setLibrary={setLibrary} />
  return (
    <div className="reader-loading" role="status">
      <BookOpen />
      <strong>{data ? 'Reader unavailable' : 'Preparing your article…'}</strong>
      {data && <p>{data.error || 'Return to the page and try again.'}</p>}
      <button className="secondary" onClick={() => panel(null)}>
        Return to page
      </button>
    </div>
  )
}
