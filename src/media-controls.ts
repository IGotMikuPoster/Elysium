import { randomUUID } from 'node:crypto'
import type { WebContents, WebFrameMain } from 'electron'
import { webURL } from './shared.ts'
import type { Page, Tabs } from './tabs.ts'
import {
  maxEntries,
  mediaText,
  readMediaReply,
  validMediaRequest,
  type MediaOperation,
  type MediaReply,
  type MediaRequest,
  type MediaResult,
  type MediaEntry,
} from './media-model.ts'

type PageInfo = ReturnType<Tabs['mediaPages']>[number]
type Source = PageInfo & { revision: number; url: string; contents: WebContents; frame: WebFrameMain }
type Target = { source: Source; token: string }
const expired = { error: 'The media list changed. Refresh and try again.' }
const stopped = { error: 'This player is no longer available.' }

function identify(tabs: Tabs, info: PageInfo): Source | undefined {
  const { page } = info
  const contents = page.view?.webContents
  if (
    !contents ||
    page.error ||
    !webURL(page.url) ||
    contents.isDestroyed() ||
    contents.isCrashed() ||
    contents.isLoadingMainFrame() ||
    contents.getURL() !== page.url
  )
    return
  return { ...info, url: page.url, revision: tabs.pageRevision(page), contents, frame: contents.mainFrame }
}

function sameDocument(left: Source, right: Source) {
  return (
    left.page === right.page &&
    left.space === right.space &&
    left.revision === right.revision &&
    left.url === right.url &&
    left.contents === right.contents &&
    left.frame === right.frame
  )
}

// Only accept the paired response from the exact frame that received the operation.
function contact(
  source: Source,
  operation: MediaOperation,
  signal: AbortSignal,
): Promise<MediaReply | undefined> {
  const { contents, frame, url } = source
  if (signal.aborted || contents.isDestroyed()) return Promise.resolve(undefined)
  return new Promise((resolve) => {
    const key = randomUUID()
    const channel = contents.ipc
    function done(reply?: MediaReply) {
      clearTimeout(timer)
      channel.removeListener('media-response', receive)
      contents.off('destroyed', cancel)
      signal.removeEventListener('abort', cancel)
      resolve(reply)
    }
    function cancel() {
      done()
    }
    function receive(event: Electron.IpcMainEvent, nonce: string, data: MediaReply) {
      if (nonce !== key || event.sender !== contents || event.senderFrame !== frame) return
      done(readMediaReply(data))
    }
    const timer = setTimeout(cancel, operation.type === 'play' ? 1700 : 850)
    signal.addEventListener('abort', cancel, { once: true })
    contents.once('destroyed', cancel)
    channel.on('media-response', receive)
    try {
      frame.send('media-request', key, url, operation)
    } catch {
      cancel()
    }
  })
}

// Keep concurrent frame requests bounded even when a page contains many players.
async function visit<T>(items: T[], signal: AbortSignal, work: (item: T) => Promise<void>) {
  let cursor = 0
  async function worker() {
    while (!signal.aborted && cursor < items.length) await work(items[cursor++])
  }
  await Promise.all(Array.from({ length: Math.min(items.length, 6) }, worker))
}

export class MediaControls {
  readonly id = randomUUID()
  readonly space: string
  readonly preferredTab?: number
  private tabs: Tabs
  private lifetime = new AbortController()
  private targets = new Map<string, Target>()
  private quiet = new WeakMap<Page, { source: Source; until: number; unavailable: boolean }>()
  private queue = Promise.resolve()

  constructor(tabs: Tabs, preferredTab?: number) {
    this.preferredTab = preferredTab
    this.tabs = tabs
    this.space = tabs.space.id
  }

  dispose() {
    this.lifetime.abort()
    this.targets.clear()
    this.quiet = new WeakMap()
  }

  private current() {
    return !this.lifetime.signal.aborted && this.tabs.space.id === this.space
  }

  private valid(source: Source) {
    if (!this.current() || !this.tabs.ownsMedia(source.page, source.space)) return false
    const now = identify(this.tabs, source)
    return !!now && sameDocument(source, now)
  }

  private async list(poll = false): Promise<MediaResult> {
    const pages = this.tabs.mediaPages()
    const replies = new Map<Source, MediaReply>()
    const sources: Source[] = []
    for (const info of pages) {
      const source = identify(this.tabs, info)
      if (source) sources.push(source)
    }
    // Prioritize playback. Give a slow document a break between attempts and
    // skip redundant checks on quiet tabs until playback starts or the user refreshes.
    const deadline = performance.now() + 1400
    await visit(
      sources.sort((a, b) => Number(b.playing) - Number(a.playing)),
      this.lifetime.signal,
      async (source) => {
        if (!this.valid(source)) return
        const quiet = this.quiet.get(source.page)
        const now = performance.now()
        if (
          poll &&
          quiet &&
          now < quiet.until &&
          sameDocument(source, quiet.source) &&
          source.playing === quiet.source.playing
        ) {
          if (!quiet.unavailable) replies.set(source, { players: [] })
          return
        }
        if (now > deadline) return
        const reply = await contact(source, { type: 'list' }, this.lifetime.signal)
        if (!this.current()) return
        if (reply && !reply.error) replies.set(source, reply)
        const unavailable = !reply || !!reply.error
        if (unavailable || (!source.playing && !reply?.players.length && !reply?.more)) {
          this.quiet.set(source.page, {
            source,
            until: performance.now() + (unavailable ? 10000 : 3600),
            unavailable,
          })
        } else this.quiet.delete(source.page)
      },
    )
    if (!this.current()) return expired
    const previous = new Map<string, { id: string; source: Source }>()
    for (const [id, target] of this.targets)
      previous.set(target.source.page.id + ':' + target.token, { id, source: target.source })
    this.targets.clear()
    const rows: { entry: MediaEntry; target: Target }[] = []
    let more = false,
      unavailable = pages.length
    for (const source of sources) {
      const reply = replies.get(source)
      if (!reply || !this.valid(source)) continue
      unavailable--
      if (reply.more) more = true
      const { page, space, spaceName } = source
      const host = new URL(source.url).host
      const title = (page.title !== source.url && mediaText(page.title, 180)) || host
      const tabMuted = source.contents.isAudioMuted()
      for (const { token, ...player } of reply.players) {
        const last = previous.get(page.id + ':' + token)
        const id = last && sameDocument(source, last.source) ? last.id : randomUUID()
        const entry = { ...player, id, tab: page.id, space, spaceName, host, title, tabMuted }
        rows.push({ entry, target: { source, token } })
      }
    }
    rows.sort((a, b) => Number(b.entry.playing) - Number(a.entry.playing))
    const entries = rows.slice(0, maxEntries).map(({ entry, target }) => {
      this.targets.set(entry.id, target)
      return entry
    })
    return { entries, unavailable, more: more || rows.length > maxEntries }
  }

  private async act(
    target: Target,
    request: Exclude<MediaRequest, { type: 'list' }>,
    jump: (page: Page) => void,
  ) {
    const { source, token } = target
    if (!this.valid(source)) return stopped
    const kind = request.type
    let operation: MediaOperation
    if (kind === 'mute' || kind === 'jump') operation = { type: 'list' }
    else if (request.type === 'rate' || request.type === 'seek')
      operation = { type: request.type, value: request.value, token }
    else operation = { type: kind === 'play' ? 'play' : 'pause', token }
    const reply = await contact(source, operation, this.lifetime.signal)
    if (!this.valid(source) || !reply) return stopped
    if (reply.error) return { error: reply.error }
    if (kind === 'mute' || kind === 'jump') {
      if (!reply.players.some((player) => player.token === token)) return stopped
      if (kind === 'jump') {
        jump(source.page)
        return
      }
    }
    this.tabs.mediaInteraction(source.page, kind === 'mute')
  }

  private async execute(request: MediaRequest, jump: (page: Page) => void): Promise<MediaResult> {
    if (!this.current()) return expired
    if (request.type === 'list') return this.list(request.poll)
    const ids = request.type === 'pauseAll' ? request.ids : [request.id]
    const targets = ids.flatMap((id) => this.targets.get(id) ?? [])
    if (targets.length !== ids.length) return expired
    let error: string | undefined
    await visit(targets, this.lifetime.signal, async (target) => {
      const result = await this.act(target, request, jump)
      if (result?.error) error = result.error
    })
    if (request.type === 'jump' && !error) return {}
    if (!this.current()) return expired
    const result = await this.list(true)
    if (error && !result.error) result.error = error
    return result
  }

  run(request: MediaRequest, jump: (page: Page) => void): Promise<MediaResult> {
    if (!this.current() || !validMediaRequest(request)) return Promise.resolve(expired)
    // Keep an older poll from overwriting an action or reviving discarded targets.
    const next = this.queue.then(() => this.execute(request, jump))
    this.queue = next.then(
      () => {},
      () => {},
    )
    return next
  }
}
