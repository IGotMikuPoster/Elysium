import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  ArrowUpRight,
  AudioLines,
  AudioWaveform,
  Headphones,
  ListMusic,
  MonitorPlay,
  Music2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  SearchX,
  VenetianMask,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { IconButton, Mark, panel } from './common.tsx'
import type { MediaEntry, MediaRequest, MediaResult } from './media-model.ts'
import type { State } from './shared.ts'

function clock(value: number) {
  const part = (n: number) => String(Math.floor(n) % 60).padStart(2, '0')
  const hours = Math.floor(value / 3600)
  return (hours ? hours + ':' + part(value / 60) : Math.floor(value / 60)) + ':' + part(value)
}

function nameOf(item: MediaEntry) {
  return item.label || item.title || item.host
}

function status(item: MediaEntry) {
  return item.ended ? 'Ended' : item.playing ? 'Playing' : 'Paused'
}

function usePlayers(id: State['mediaId']) {
  const [snapshot, setSnapshot] = useState<MediaResult>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef<Promise<void> | null>(null)
  const mounted = useRef(false)
  const action = useRef(false)

  // Serialize actions behind an in-flight poll. Actions target the original
  // player id even if the player list changes before the request can run.
  const send = useCallback(
    async (request: MediaRequest, poll = false) => {
      if (!id || !mounted.current || action.current || (poll && pending.current)) return
      if (!poll) {
        action.current = true
        setBusy(true)
        setError('')
        if (pending.current) await pending.current
        if (!mounted.current) return
      }
      const task = async () => {
        try {
          const result = await window.elysium.media(id, request)
          if (!mounted.current) return
          if (result.entries || request.type === 'list') setSnapshot(result)
          if (request.type !== 'list' && result.error) setError(result.error)
        } catch {
          if (!mounted.current) return
          const failure = 'Could not reach media controls. Refresh to try again.'
          if (request.type === 'list') setSnapshot({ error: failure })
          else setError(failure)
        }
      }
      pending.current = task()
      await pending.current
      pending.current = null
      if (!poll && mounted.current) {
        action.current = false
        setBusy(false)
      }
    },
    [id],
  )
  useEffect(() => {
    mounted.current = true
    const refresh = () => void send({ type: 'list', poll: true }, true)
    refresh()
    const timer = window.setInterval(refresh, 1200)
    return () => {
      mounted.current = false
      window.clearInterval(timer)
    }
  }, [send])
  return { snapshot, send, busy, error: error || snapshot?.error }
}

type Controls = {
  item: MediaEntry
  send: (request: MediaRequest) => Promise<void>
  busy: boolean
  player: RefObject<HTMLElement | null>
}

function Player({ item, send, busy, player }: Controls) {
  const { id, rate, tabMuted, playing, ended, duration, live } = item
  const [draft, setDraft] = useState<number>()
  const dragging = useRef(false)
  const time = draft ?? item.time
  const seekable = !!duration && item.canSeek
  const progress = duration ? Math.min(100, (time / duration) * 100) : 0
  const rates = Array.from(new Set([0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, rate])).sort((a, b) => a - b)
  const action = ended ? 'Replay' : playing ? 'Pause' : 'Play'
  const Kind = item.kind === 'video' ? MonitorPlay : Music2
  function toggle() {
    void send({ type: playing ? 'pause' : 'play', id })
  }
  async function seek(seconds: number) {
    if (!duration || !seekable || busy) return
    const value = Math.min(duration, Math.max(0, seconds))
    setDraft(value)
    await send({ type: 'seek', id, value })
    setDraft(undefined)
  }
  function cancelDrag() {
    if (!dragging.current) return
    dragging.current = false
    setDraft(undefined)
  }
  return (
    <section
      ref={player}
      className="media-player"
      tabIndex={0}
      aria-label="Selected player"
      aria-keyshortcuts="Space ArrowLeft ArrowRight"
      onKeyDown={(event) => {
        if (
          event.target !== event.currentTarget ||
          event.ctrlKey ||
          event.altKey ||
          event.metaKey ||
          event.shiftKey ||
          event.nativeEvent.isComposing
        )
          return
        if (event.key === ' ') {
          event.preventDefault()
          if (!event.repeat) toggle()
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          void seek(time + (event.key === 'ArrowLeft' ? -10 : 10))
        }
      }}
    >
      <div className="media-player-top">
        <span className="media-kind">
          <Kind />
          {item.kind === 'video' ? 'Video' : 'Audio'}
        </span>
        <span className="media-status" data-playing={playing}>
          {status(item)}
        </span>
        {(item.muted || tabMuted) && (
          <span className="media-silent">
            <VolumeX />
            {tabMuted ? 'Tab muted' : 'Player muted'}
          </span>
        )}
        <button aria-disabled={busy} onClick={() => send({ type: 'jump', id })}>
          Go to tab <ArrowUpRight />
        </button>
      </div>
      <div className="media-art" data-kind={item.kind} aria-hidden="true">
        <div className="media-cover">
          <span>
            <Mark />
          </span>
        </div>
      </div>
      <div className="media-description">
        <h3 title={nameOf(item)} dir="auto">
          {nameOf(item)}
        </h3>
        <small title={[item.title, item.host, item.spaceName].join(' · ')}>
          <bdi>{item.host}</bdi>
          <span>·</span>
          <bdi>{item.spaceName}</bdi>
        </small>
      </div>
      <div className="media-progress">
        <input
          type="range"
          aria-label="Seek"
          aria-valuetext={clock(time)}
          disabled={!seekable}
          aria-disabled={!seekable || busy}
          min={0}
          max={duration || 1}
          step="0.1"
          value={duration ? time : 0}
          style={{ backgroundSize: progress + '% 5px, 100% 5px' }}
          onPointerDown={(event) => {
            if (busy) return event.preventDefault()
            if (event.button !== 0) return
            setDraft(event.currentTarget.valueAsNumber)
            dragging.current = true
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onChange={(event) => {
            if (busy) return
            const value = event.target.valueAsNumber
            if (dragging.current) setDraft(value)
            else void seek(value)
          }}
          onPointerUp={(event) => {
            if (!dragging.current) return
            if (busy || !seekable) return cancelDrag()
            dragging.current = false
            void seek(event.currentTarget.valueAsNumber)
          }}
          onPointerCancel={cancelDrag}
          onLostPointerCapture={cancelDrag}
          onBlur={cancelDrag}
        />
        <div>
          <span>{clock(time)}</span>
          {live ? (
            <strong>Live</strong>
          ) : duration ? (
            <span>{clock(duration)}</span>
          ) : (
            <span>Duration unknown</span>
          )}
        </div>
      </div>
      <div className="media-transport">
        <select
          aria-label="Playback speed"
          title="Playback speed"
          value={rate}
          aria-disabled={busy}
          onChange={(event) => send({ type: 'rate', id, value: Number(event.target.value) })}
        >
          {rates.map((value) => (
            <option value={value} key={value}>
              {Number(value.toFixed(2))}×
            </option>
          ))}
        </select>
        <IconButton
          title="Back 10 seconds"
          disabled={!seekable}
          aria-disabled={!seekable || busy}
          className="media-skip"
          onClick={() => seek(time - 10)}
        >
          <RotateCcw />
          <span>10</span>
        </IconButton>
        <IconButton className="primary media-play" title={action} aria-disabled={busy} onClick={toggle}>
          {ended ? <RotateCcw /> : playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </IconButton>
        <IconButton
          title="Forward 10 seconds"
          disabled={!seekable}
          aria-disabled={!seekable || busy}
          className="media-skip"
          onClick={() => seek(time + 10)}
        >
          <RotateCw />
          <span>10</span>
        </IconButton>
        <IconButton
          title={tabMuted ? 'Unmute tab' : 'Mute tab'}
          aria-disabled={busy}
          aria-pressed={tabMuted}
          onClick={() => send({ type: 'mute', id })}
        >
          {tabMuted ? <VolumeX /> : <Volume2 />}
        </IconButton>
      </div>
    </section>
  )
}

export function MediaPanel({ state }: { state: State }) {
  const { snapshot, send, busy, error } = usePlayers(state.mediaId)
  const [query, setQuery] = useState('')
  const [current, setCurrent] = useState(false)
  const [selection, select] = useState<string>()
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const player = useRef<HTMLElement>(null)
  const focusPlayer = useRef<'initial' | 'chosen' | undefined>('initial')
  const privateMode = state.space === 'private'
  const words = query.trim().toLowerCase().split(/\s+/)
  const rows = (snapshot?.entries ?? []).filter((item) => {
    if ((item.space === 'private') !== privateMode || (current && item.space !== state.space)) return false
    const key = [item.title, item.host, item.label, item.spaceName, item.kind].join(' ').toLowerCase()
    return words.every((word) => key.includes(word))
  })
  const playing = rows.filter((item) => item.playing)
  const selected =
    rows.find((item) => item.id === selection) ??
    rows.find((item) => item.tab === state.mediaTab) ??
    playing.find((item) => item.tab === state.active) ??
    playing[0] ??
    rows[0]
  const scope = privateMode ? 'Private' : current ? 'this Space' : 'all Spaces'
  const filtered = !!query.trim()
  const index = selected ? rows.indexOf(selected) : -1
  const summary = !snapshot
    ? 'Looking for players…'
    : rows.length +
      (filtered ? ' matching' : '') +
      (rows.length === 1 ? ' player' : ' players') +
      ' in ' +
      scope +
      ' · ' +
      playing.length +
      ' playing'
  const notice = [
    snapshot?.more && 'Showing a selection of loaded players.',
    snapshot?.unavailable &&
      (snapshot.unavailable === 1 ? '1 tab unavailable.' : snapshot.unavailable + ' tabs unavailable.'),
  ]
    .filter(Boolean)
    .join(' ')
  function clearSearch() {
    setQuery('')
    search.current?.focus()
  }
  function choose(id: string) {
    if (id === selected?.id) return player.current?.focus({ preventScroll: true })
    focusPlayer.current = 'chosen'
    select(id)
  }
  useLayoutEffect(() => {
    if (!selected) return
    select(selected.id)
    if (
      focusPlayer.current === 'chosen' ||
      (focusPlayer.current === 'initial' && document.activeElement !== search.current)
    ) {
      player.current?.focus({ preventScroll: true })
    }
    focusPlayer.current = undefined
    list.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [selected?.id, index])
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (query) clearSearch()
        else panel(null)
      } else if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        search.current?.focus()
        search.current?.select()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [query])

  return (
    <div
      className="shade"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) panel(null)
      }}
    >
      <section role="dialog" aria-label="Media controls" className="dialog media-panel">
        <header>
          <span className="media-mark">{privateMode ? <VenetianMask /> : <AudioWaveform />}</span>
          <div>
            <h2>Media controls</h2>
            <small>{summary}</small>
          </div>
          <button
            className="secondary"
            disabled={!playing.length}
            aria-disabled={busy || !playing.length}
            aria-label="Pause all"
            title={
              'Pause all ' +
              playing.length +
              ' playing' +
              (filtered ? ' matches' : ' players') +
              ' in ' +
              scope
            }
            onClick={() => send({ type: 'pauseAll', ids: playing.map((item) => item.id) })}
          >
            <Pause /> Pause all
          </button>
          <IconButton title="Refresh media" aria-disabled={busy} onClick={() => send({ type: 'list' })}>
            <RefreshCw />
          </IconButton>
          <IconButton title="Close media controls" onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>
        <div className="media-body">
          <aside>
            <div className="media-find">
              <Search />
              <input
                ref={search}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Find media"
                maxLength={200}
                autoComplete="off"
                spellCheck={false}
                placeholder="Find media"
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return
                  if (event.key === 'ArrowDown') {
                    event.preventDefault()
                    list.current?.querySelector('button')?.focus()
                  } else if (event.key === 'Enter' && rows[0]) choose(rows[0].id)
                }}
              />
              {query ? (
                <IconButton title="Clear search" onClick={clearSearch}>
                  <X />
                </IconButton>
              ) : (
                <kbd>Ctrl F</kbd>
              )}
            </div>
            {privateMode ? (
              <span className="media-private">
                <VenetianMask /> Private tabs only
              </span>
            ) : (
              <div className="media-scope" role="group" aria-label="Filter by Space">
                <button aria-pressed={!current} onClick={() => setCurrent(false)}>
                  All Spaces
                </button>
                <button aria-pressed={current} onClick={() => setCurrent(true)}>
                  This Space
                </button>
              </div>
            )}
            <div
              ref={list}
              className="media-list"
              onKeyDown={(event) => {
                if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
                const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
                const index = buttons.indexOf(event.target as HTMLButtonElement)
                if (index < 0) return
                event.preventDefault()
                if (event.key === 'Home') buttons[0]?.focus()
                else if (event.key === 'End') buttons.at(-1)?.focus()
                else if (event.key === 'ArrowUp' && !index) search.current?.focus()
                else buttons[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
              }}
            >
              {rows.map((entry) => {
                const name = nameOf(entry)
                const Kind = entry.kind === 'video' ? MonitorPlay : Music2
                return (
                  <button
                    className="media-row"
                    key={entry.id}
                    aria-pressed={entry.id === selected?.id}
                    aria-label={'Select ' + name}
                    aria-description={[status(entry), entry.kind, entry.host, entry.spaceName].join(' · ')}
                    title={[name, entry.host, entry.spaceName].join(' · ')}
                    onClick={() => choose(entry.id)}
                  >
                    <span className="media-glyph">
                      <Kind />
                    </span>
                    <span className="media-line">
                      <bdi>{name}</bdi>
                      <small>
                        <bdi>{entry.host}</bdi>
                        <span>·</span>
                        <bdi>{entry.spaceName}</bdi>
                      </small>
                    </span>
                    <span className="media-row-status" data-playing={entry.playing} title={status(entry)}>
                      {entry.playing && <AudioLines />}
                      {entry.tabMuted && <VolumeX />}
                      {!entry.playing &&
                        !entry.tabMuted &&
                        (entry.live ? 'Live' : entry.duration ? clock(entry.duration) : status(entry))}
                    </span>
                  </button>
                )
              })}
              {snapshot && !rows.length && (
                <small className="media-list-empty">
                  <ListMusic /> No players to show
                </small>
              )}
            </div>
          </aside>
          <div className="media-featured">
            {selected ? (
              <Player key={selected.id} item={selected} send={send} busy={busy} player={player} />
            ) : (
              <div className="media-empty">
                {filtered ? <SearchX /> : <Headphones />}
                <h3>
                  {!snapshot ? 'Looking for media…' : filtered ? 'No matching players' : 'No media found'}
                </h3>
                {snapshot &&
                  (filtered ? (
                    <button className="secondary" onClick={clearSearch}>
                      Show all players
                    </button>
                  ) : current ? (
                    <button className="secondary" onClick={() => setCurrent(false)}>
                      Show all Spaces
                    </button>
                  ) : (
                    <p>
                      Open a tab with audio or video. Players in embedded frames and sleeping tabs stay out of
                      this list.
                    </p>
                  ))}
              </div>
            )}
            {(error || notice) && (
              <div className={'media-feedback' + (error ? ' warning' : '')} role={error ? 'alert' : 'status'}>
                {error || notice}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
