import { useEffect, useRef, useState } from 'react'
import {
  AppWindow,
  ArrowDownToLine,
  Check,
  CircleAlert,
  CircleSlash,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileText,
  FileVideo,
  FolderOpen,
  Info,
  ListX,
  Pause,
  Play,
  Search,
  SearchX,
  Timer,
  VenetianMask,
  X,
} from 'lucide-react'
import type { Download, DownloadAction, State } from './shared.ts'
import {
  activeDownload,
  downloadFilters,
  fileKind,
  filterDownloads,
  formatBytes,
  remainingTime,
  type DownloadFilter,
} from './download-model.ts'
import { IconButton, panel, send } from './common.tsx'

const kinds = {
  Archive: FileArchive,
  Audio: FileAudio,
  Video: FileVideo,
  App: AppWindow,
  Code: FileCode2,
  Image: FileImage,
  Document: FileText,
  Other: File,
}
const statuses = {
  progressing: 'Downloading',
  paused: 'Paused',
  interrupted: 'Interrupted',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
}
function run(action: DownloadAction, id?: string) {
  send({ type: 'download', action, id })
}

function Transfer({ item }: { item: Download }) {
  const { id, file, state, total, received, speed, progress, resumable, missing } = item
  const active = activeDownload(item)
  const running = state === 'progressing'
  const kind = fileKind(file)
  const Glyph = kinds[kind]
  const StatusIcon =
    missing || state === 'failed' || state === 'interrupted'
      ? CircleAlert
      : state === 'completed'
        ? Check
        : state === 'cancelled'
          ? CircleSlash
          : state === 'paused'
            ? Pause
            : ArrowDownToLine
  const details = [formatBytes(received) + (total && active ? ' of ' + formatBytes(total) : '')]
  if (speed && running) details.push(formatBytes(speed) + '/s')
  const estimate = remainingTime(item)
  if (estimate) details.push(estimate)
  if (item.finished)
    details.push(new Date(item.finished).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
  const suffix = file.lastIndexOf('.')
  const split = suffix > 0 && file.length - suffix <= 12
  const bytes = details.join('  ·  ')
  return (
    <li className="download-row" data-state={missing ? 'missing' : state}>
      <div className="dl-glyph" data-kind={kind}>
        <Glyph />
      </div>
      <div className="dl-content">
        <div className="dl-name">
          <strong title={file} dir="ltr">
            <bdi>{split ? file.slice(0, suffix) : file}</bdi>
            {split && file.slice(suffix)}
          </strong>
          <span className="dl-status">
            <StatusIcon />
            {missing ? 'File unavailable' : running && total ? progress + '%' : statuses[state]}
          </span>
        </div>
        <div className="dl-details">
          <bdi title={item.host}>{item.host}</bdi>
          <span title={bytes}>{bytes}</span>
        </div>
        {active && (
          <progress
            aria-label={'Download progress for ' + file}
            value={total ? progress : undefined}
            max={100}
          />
        )}
      </div>
      <div className="dl-actions">
        {active ? (
          <>
            {running ? (
              <IconButton title="Pause download" onClick={() => run('pause', id)}>
                <Pause />
              </IconButton>
            ) : (
              <IconButton title="Resume download" disabled={!resumable} onClick={() => run('resume', id)}>
                <Play />
              </IconButton>
            )}
            <IconButton title="Cancel download" onClick={() => run('cancel', id)}>
              <X />
            </IconButton>
          </>
        ) : (
          <>
            {state === 'completed' && (
              <IconButton title="Show in folder" onClick={() => run('show', id)}>
                <FolderOpen />
              </IconButton>
            )}
            <IconButton title="Remove from list" onClick={() => run('remove', id)}>
              <X />
            </IconButton>
          </>
        )}
      </div>
    </li>
  )
}

export function Downloads({ state }: { state: State }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<DownloadFilter>('All')
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const { downloads, downloadCount } = state
  const results = filterDownloads(downloads, filter, query)
  const speed = downloads.reduce((sum, item) => sum + item.speed, 0)
  const running = downloads.some((item) => item.state === 'progressing')
  const resumable = downloads.some((item) => item.resumable)
  const privateMode = state.space === 'private'
  function reset() {
    setQuery('')
    search.current?.focus()
  }
  useEffect(() => {
    list.current?.scrollTo(0, 0)
  }, [filter, query])
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.isComposing) return
      if (event.key === 'Escape') {
        if (query) reset()
        else panel(null)
      }
      if (event.ctrlKey && event.key.toLowerCase() === 'f') {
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
      <section role="dialog" aria-label="Downloads" className="dialog downloads-panel">
        <header>
          <div className="dl-brand">
            <ArrowDownToLine />
          </div>
          <div>
            <h2>Downloads</h2>
            <small>
              {downloadCount
                ? downloadCount + ' active' + (speed ? '  ·  ' + formatBytes(speed) + '/s' : '')
                : privateMode
                  ? 'Private session'
                  : 'This session'}
            </small>
          </div>
          <div className="dl-search">
            <Search />
            <input
              ref={search}
              aria-label="Search downloads"
              placeholder="Search files or sites"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              maxLength={256}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query ? (
              <IconButton title="Clear search" onClick={reset}>
                <X />
              </IconButton>
            ) : (
              <kbd>Ctrl F</kbd>
            )}
          </div>
          <IconButton title="Close downloads" onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>
        <div className="dl-tools">
          <div className="dl-filters" role="group" aria-label="Filter downloads">
            {downloadFilters.map((name) => {
              const count = filterDownloads(downloads, name, query).length
              return (
                <button key={name} aria-pressed={name === filter} onClick={() => setFilter(name)}>
                  {name}
                  <span>{count}</span>
                </button>
              )
            })}
          </div>
          <div className="spacer" />
          {running && (
            <button onClick={() => run('pauseAll')}>
              <Pause /> Pause all
            </button>
          )}
          {resumable && (
            <button onClick={() => run('resumeAll')}>
              <Play /> Resume all
            </button>
          )}
        </div>
        {results.length ? (
          <ul ref={list} className="dl-list" aria-label="Files">
            {results.map((item) => (
              <Transfer key={item.id} item={item} />
            ))}
          </ul>
        ) : (
          <div className="dl-empty">
            {!downloads.length ? (
              <>
                <ArrowDownToLine />
                <strong>No downloads this session</strong>
                <span>Files you save will appear here.</span>
              </>
            ) : (
              <>
                <SearchX />
                <strong>No matching downloads</strong>
                <button
                  onClick={() => {
                    setFilter('All')
                    reset()
                  }}
                >
                  Show all downloads
                </button>
              </>
            )}
          </div>
        )}
        <div className="dl-footer">
          {privateMode ? <VenetianMask /> : resumable ? <Timer /> : <Info />}
          <span>
            {privateMode
              ? 'Ending Private cancels unfinished downloads. Saved files stay on disk.'
              : resumable
                ? 'Some sites restart a download when you resume it.'
                : 'Clearing the list keeps your files on disk.'}
          </span>
          <button onClick={() => run('clear')} disabled={downloads.length === downloadCount}>
            <ListX />
            Clear finished
          </button>
        </div>
      </section>
    </div>
  )
}
