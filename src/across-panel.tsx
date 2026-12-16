import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  CaseSensitive,
  CornerDownLeft,
  FileSearch,
  LockKeyhole,
  Pin,
  RefreshCw,
  Search,
  SearchX,
  TextSearch,
  VenetianMask,
  X,
} from 'lucide-react'
import { acrossQuery, acrossQueryLimit } from './across-model.ts'
import { IconButton, panel, SiteIcon } from './common.tsx'
import { webURL, type AcrossResult, type State } from './shared.ts'
import { spaceIconMap } from './spaces.tsx'

const countTabs = (count: number) => count + (count === 1 ? ' tab' : ' tabs')
const countMatches = (count: number) => count + (count === 1 ? ' match' : ' matches')
type SearchRun = NonNullable<State['across']> & { refresh: number }
type Answer = { run: SearchRun; result: AcrossResult }

export function AcrossPanel({ state }: { state: State }) {
  const { id, revision } = state.across!
  const [text, setText] = useState(state.across!.query)
  const [matchCase, setMatchCase] = useState(state.across!.matchCase)
  const [composing, setComposing] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [answer, setAnswer] = useState<Answer>()
  const [opening, setOpening] = useState<SearchRun>()
  const [cursor, setCursor] = useState(0)
  const [waiting, setWaiting] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const sampled = useRef(false)
  const lastRefresh = useRef(0)
  const enterPending = useRef<SearchRun | undefined>(undefined)
  const space = state.spaces.find((s) => s.id === state.space)!
  const SpaceIcon = space.id === 'private' ? VenetianMask : spaceIconMap[space.icon]
  const query = composing ? '' : acrossQuery(text)
  const run = useMemo(
    () => ({ id, revision, query, matchCase, refresh }),
    [id, revision, query, matchCase, refresh],
  )
  // A result belongs to one search and one set of documents, even if a later
  // request happens to use the same phrase. Never reuse stale tab targets.
  const result = answer?.run === run ? answer.result : undefined
  const hits = result?.hits ?? []
  const count = hits.reduce((sum, h) => sum + h.count, 0)
  // Keep the list stationary while typing. Previous rows are inert and
  // immediately disappear on a new document set, case change or refresh.
  const prior =
    !result &&
    !!query &&
    answer?.run.id === id &&
    answer.run.revision === revision &&
    answer.run.matchCase === matchCase &&
    answer.run.refresh === refresh
      ? answer.result.hits
      : undefined
  const rows = prior ?? hits
  const index = Math.max(0, Math.min(cursor, rows.length - 1))
  const tabs = new Map(state.tabs.map((tab) => [tab.id, tab]))
  const groups = new Map(state.tabGroups.map((group) => [group.id, group]))
  const loaded = state.tabs.filter((tab) => !tab.error && !tab.parked && webURL(tab.url)).length
  const pending = !!query && !result
  const busy = opening === run

  useEffect(() => {
    setWaiting(false)
    if (!run.query) {
      setAnswer(undefined)
      if (!composing && sampled.current) {
        sampled.current = false
        void window.elysium.across(run.id, { type: 'cancel' }).catch(() => {})
      }
      return
    }
    let ignore = false
    const force = run.refresh !== lastRefresh.current
    // Keep fast local searches quiet while typing.
    const indicator = window.setTimeout(() => setWaiting(true), 350)
    const timer = window.setTimeout(
      async () => {
        sampled.current = true
        lastRefresh.current = run.refresh
        try {
          const result = await window.elysium.across(run.id, {
            type: 'search',
            query: run.query,
            matchCase: run.matchCase,
            refresh: force,
          })
          if (!ignore) {
            setCursor(0)
            setAnswer({ run, result })
          }
        } catch {
          if (!ignore)
            setAnswer({ run, result: { error: 'Couldn’t search these tabs. Refresh to try again.' } })
        } finally {
          window.clearTimeout(indicator)
          if (!ignore) setWaiting(false)
        }
      },
      force ? 0 : 170,
    )
    return () => {
      ignore = true
      window.clearTimeout(timer)
      window.clearTimeout(indicator)
    }
  }, [run, composing])

  useLayoutEffect(() => {
    if (!result) return
    const row = list.current?.children[index] as HTMLButtonElement | undefined
    if (!row) return
    if (list.current?.contains(document.activeElement)) row.focus({ preventScroll: true })
    row.scrollIntoView({ block: 'nearest' })
  }, [index, result])

  function clear() {
    setText('')
    field.current?.focus()
  }

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.isComposing) return
      if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        field.current?.focus()
        field.current?.select()
      } else if (event.key === 'Escape') {
        event.preventDefault()
        if (text) clear()
        else panel(null)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [text])

  async function open(key: string) {
    if (busy || !result) return
    setOpening(run)
    try {
      const response = await window.elysium.across(id, { type: 'open', key })
      if (response.opened) return
      const error = response.error || 'This tab changed. Refresh to search it again.'
      setAnswer((current) => (current?.run === run ? { run, result: { error } } : current))
    } catch {
      setAnswer((current) =>
        current?.run === run
          ? { run, result: { error: 'Couldn’t open this result. Refresh to try again.' } }
          : current,
      )
    } finally {
      setOpening(undefined)
    }
  }

  // A fast Enter should open this phrase's first hit, never the older list
  // still on screen during the typing delay.
  useEffect(() => {
    if (enterPending.current !== run || !result) return
    enterPending.current = undefined
    const first = result.hits?.[0]
    if (first && document.hasFocus() && document.activeElement === field.current) void open(first.key)
  }, [run, result])

  const invalid = !composing && !!text.trim() && !query
  const details =
    result &&
    [
      (result.searched ?? 0) + ' searched',
      result.skipped && result.skipped + ' skipped',
      result.truncated && result.truncated + ' partial',
    ]
      .filter(Boolean)
      .join(' · ')
  return (
    <div
      className="shade"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) panel(null)
      }}
    >
      <section
        role="dialog"
        aria-label="Find across tabs"
        className="dialog across-panel"
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter' && pending && event.target === field.current) {
            event.preventDefault()
            enterPending.current = run
            return
          }
          if (event.key === 'Tab') {
            const controls = event.currentTarget.querySelectorAll<HTMLElement>(
              'button:enabled:not([tabindex="-1"]),input:enabled',
            )
            const first = controls[0]
            const last = controls[controls.length - 1]
            if (event.target === (event.shiftKey ? first : last)) {
              event.preventDefault()
              ;(event.shiftKey ? last : first).focus()
            }
            return
          }
          if (
            !hits.length ||
            (event.target !== field.current && !list.current?.contains(event.target as Node))
          )
            return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setCursor((index + (event.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length)
          } else if (event.key === 'Enter' && event.target === field.current) {
            event.preventDefault()
            void open(hits[index].key)
          }
        }}
      >
        <div className="across-head">
          <span className="across-emblem">
            <TextSearch />
          </span>
          <h2>Find across tabs</h2>
          <span className="across-space" title={space.name}>
            <SpaceIcon />
            <bdi>{space.name}</bdi>
          </span>
          <div className="spacer" />
          <IconButton title="Close find across tabs" onClick={() => panel(null)}>
            <X />
          </IconButton>
        </div>
        <div className="across-tools">
          <div className="across-field">
            <Search />
            <input
              ref={field}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              maxLength={acrossQueryLimit}
              aria-label="Search page text"
              placeholder="Search text in loaded tabs"
              value={text}
              aria-controls="across-results"
              aria-describedby="across-help"
              onBlur={() => {
                enterPending.current = undefined
              }}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={(event) => {
                setText(event.currentTarget.value)
                setComposing(false)
              }}
              onChange={(event) => setText(event.target.value)}
            />
            {text ? (
              <IconButton title="Clear search" onClick={clear}>
                <X />
              </IconButton>
            ) : (
              <kbd>Ctrl F</kbd>
            )}
          </div>
          <button
            className="secondary across-case"
            aria-label="Match case"
            title="Match case"
            aria-pressed={matchCase}
            disabled={busy}
            onClick={() => {
              setMatchCase(!matchCase)
              field.current?.focus()
            }}
          >
            <CaseSensitive />
            <span>Match case</span>
          </button>
          <IconButton
            className="across-refresh"
            title="Refresh results"
            disabled={!query || pending || busy}
            onClick={() => {
              setRefresh((n) => n + 1)
              field.current?.focus()
            }}
          >
            <RefreshCw />
          </IconButton>
        </div>
        <div className="across-summary" role="status" aria-atomic="true">
          {result && !result.error ? (
            <>
              <strong>
                {hits.length ? countMatches(count) + ' in ' + countTabs(hits.length) : '0 matches'}
              </strong>
              <span title="Sleeping or unavailable tabs are skipped. Very long pages are searched in part.">
                {details}
              </span>
            </>
          ) : pending ? (
            waiting || prior?.length ? (
              'Searching loaded tabs…'
            ) : (
              ''
            )
          ) : (
            !result?.error && countTabs(loaded) + ' loaded'
          )}
        </div>
        <div className="across-body" id="across-results" aria-busy={pending || busy}>
          {result?.error || invalid ? (
            <div className="across-empty">
              <SearchX />
              <p role="alert" className="warning">
                {result?.error || 'Use a word or phrase without control characters.'}
              </p>
            </div>
          ) : rows.length ? (
            <div className="across-list" ref={list} inert={pending} aria-hidden={pending}>
              {rows.map((hit, i) => {
                const tab = tabs.get(hit.tab)
                if (!tab) return null
                const host = webURL(tab.url)?.host ?? ''
                const title = tab.title || host
                const group = tab.group && groups.get(tab.group)
                const selected = i === index
                return (
                  <button
                    className="across-hit"
                    key={hit.key}
                    tabIndex={selected && !pending ? 0 : -1}
                    aria-current={selected ? 'true' : undefined}
                    aria-label={'Open ' + title}
                    aria-describedby={'across-context-' + tab.id}
                    onFocus={() => setCursor(i)}
                    onClick={() => void open(hit.key)}
                  >
                    <span className="across-icon">
                      <SiteIcon tab={tab.id} url={tab.url} />
                    </span>
                    <span className="across-content" id={'across-context-' + tab.id}>
                      <span className="across-meta">
                        <strong title={title}>
                          <bdi>{title}</bdi>
                        </strong>
                        {tab.pinned && <Pin aria-label="Pinned" />}
                        <small className="across-host">
                          <bdi>{host}</bdi>
                        </small>
                        {group && (
                          <span className="across-group" data-tab-color={group.color}>
                            <bdi>{group.name}</bdi>
                          </span>
                        )}
                        <span className="spacer" />
                        <span className="across-total">
                          {countMatches(hit.count)}
                          {hit.truncated ? ' · partial' : ''}
                        </span>
                        {selected ? <CornerDownLeft /> : <ArrowUpRight />}
                      </span>
                      {hit.snippets.map(({ before, hit, after }, n) => (
                        <bdi className="across-passage" key={n}>
                          {before}
                          <mark>{hit}</mark>
                          {after}
                        </bdi>
                      ))}
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            !pending &&
            !composing && (
              <div className="across-empty">
                {query ? <SearchX /> : <FileSearch />}
                <h2>{query ? 'No matches' : loaded ? 'Find a phrase you remember' : 'No loaded tabs'}</h2>
                <p>
                  {query
                    ? matchCase
                      ? 'Try a shorter phrase or turn off Match case.'
                      : 'Try a shorter phrase or refresh to include recent changes.'
                    : loaded
                      ? 'Search the text of loaded pages in this Space. Sleeping tabs stay asleep. Forms and editors are skipped.'
                      : 'Open a web page or wake a sleeping tab to search its text. Forms and editors are skipped.'}
                </p>
              </div>
            )
          )}
        </div>
        <div className="across-help" id="across-help">
          <span>
            <ArrowUp />
            <ArrowDown /> Move
          </span>
          <span>
            <CornerDownLeft /> Find in page
          </span>
          <span>
            <LockKeyhole /> Local to this Space
          </span>
        </div>
      </section>
    </div>
  )
}
