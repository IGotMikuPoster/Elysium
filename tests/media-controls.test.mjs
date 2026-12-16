import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { MediaControls } from '../src/media-controls.ts'
import { maxEntries, readMediaReply, validMediaRequest } from '../src/media-model.ts'

function player(label) {
  return {
    token: randomUUID(),
    label,
    kind: 'audio',
    playing: false,
    ended: false,
    muted: false,
    time: 4,
    duration: 181,
    canSeek: true,
    live: false,
    rate: 1,
  }
}
const rejectJump = () => assert.fail('Unexpected navigation')

function fixture() {
  const sources = []
  const tabs = {
    space: { id: 'personal' },
    mediaPages: () => sources,
    pageRevision: (page) => page.revision,
    ownsMedia: (page, space) => sources.some((s) => s.page === page && s.space === space),
    mediaInteraction: (page, mute) => {
      if (mute) page.muted = !page.muted
    },
  }
  function add(players) {
    const id = sources.length + 1
    const page = {
      id,
      url: 'https://radio.test/channel?key=' + id,
      title: 'Listen',
      revision: 0,
      muted: false,
    }
    const wc = new EventEmitter()
    const info = { page, space: 'personal', spaceName: 'Personal', playing: false, players, actions: [] }
    page.view = { webContents: wc }
    Object.assign(wc, {
      ipc: new EventEmitter(),
      isDestroyed: () => false,
      isCrashed: () => false,
      isLoadingMainFrame: () => false,
      getURL: () => page.url,
      isAudioMuted: () => page.muted,
      mainFrame: {
        send(channel, key, url, op) {
          assert.equal(channel, 'media-request')
          assert.equal(url, page.url)
          const emit = (reply, senderFrame = wc.mainFrame) =>
            wc.ipc.emit('media-response', { sender: wc, senderFrame }, key, reply)
          if (info.intercept?.(emit, op)) return
          if (op.type !== 'list') {
            const match = info.players.find((p) => p.token === op.token)
            if (!match) return emit({ players: info.players, error: 'Player changed.' })
            if (op.type === 'pause' || op.type === 'play') match.playing = op.type === 'play'
            info.actions.push(op)
          }
          emit({ players: info.players })
        },
      },
    })
    sources.push(info)
    return info
  }
  const controls = new MediaControls(tabs)
  const run = (request) => controls.run(request, rejectJump)
  const list = () => run({ type: 'list' })
  return { controls, tabs, sources, add, run, list }
}

test('media actions accept only supported values and distinct opaque player keys', () => {
  const id = randomUUID()
  assert.ok(validMediaRequest({ type: 'rate', value: 1.75, id }))
  assert.ok(validMediaRequest({ type: 'seek', value: 0, id }))
  for (const request of [
    null,
    {},
    { type: 'volume', id },
    { type: 'pause', id: 'unknown' },
    { type: 'seek', value: Infinity, id },
    { type: 'seek', value: -1, id },
    { type: 'rate', value: 0, id },
    { type: 'rate', value: 4.01, id },
    { type: 'rate', value: '2', id },
    { type: 'pauseAll', ids: [] },
    { type: 'pauseAll', ids: [id, id] },
    { type: 'pauseAll', ids: Array.from({ length: maxEntries + 1 }, () => randomUUID()) },
  ]) {
    assert.equal(validMediaRequest(request), false)
  }
})

test('media replies discard unexpected fields and reject malformed player rows', () => {
  const row = player('Episode\u202e  5')
  const good = readMediaReply({ players: [{ ...row, source: 'omitted' }] })
  assert.deepEqual(good.players, [{ ...row, label: 'Episode 5' }])
  for (const change of [
    { duration: Infinity },
    { rate: NaN },
    { playing: 1 },
    { muted: '' },
    { token: 'invalid' },
    { kind: 'other' },
    { time: -2 },
    { label: 'a'.repeat(101) },
  ])
    assert.equal(readMediaReply({ players: [{ ...row, ...change }] }), undefined)
  assert.equal(readMediaReply({ players: [row, row] }), undefined)
  assert.equal(readMediaReply({ players: Array.from({ length: 13 }, () => player('large')) }), undefined)
})

test('player keys stay stable across polls and ordering changes, and never expose source tags', async () => {
  const { add, run, list } = fixture()
  const a = player('A'),
    b = player('B')
  const site = add([a, b])
  site.intercept = (reply) => {
    reply({ players: [player('Unrelated frame')] }, {})
  }
  const { entries: before } = await list()
  assert.deepEqual(
    before.map((row) => row.label),
    ['A', 'B'],
  )
  const id = before[1].id
  assert.notEqual(id, b.token)
  assert.doesNotMatch(JSON.stringify(before), /key=|token|source/)
  const after = await run({ type: 'play', id })
  assert.equal(after.entries[0].id, id)
  assert.ok(after.entries[0].playing)
  assert.equal(a.playing, false)
  assert.deepEqual(site.actions, [{ type: 'play', token: b.token }])
  assert.ok((await run({ type: 'mute', id })).entries.every((row) => row.tabMuted))
  assert.equal(site.page.view.webContents.ipc.listenerCount('media-response'), 0)
})

test('same-address reload, source replacement and moving a tab expire previous controls', async () => {
  const { add, list, run } = fixture()
  const site = add([player('Document')])
  const first = (await list()).entries[0]
  site.page.revision++
  assert.ok((await run({ type: 'play', id: first.id })).error)
  const second = (await list()).entries[0]
  assert.notEqual(first.id, second.id)
  site.players = [player('Replacement')]
  const stale = await run({ type: 'mute', id: second.id })
  assert.ok(stale.error)
  assert.equal(site.page.muted, false)
  const third = stale.entries[0]
  site.space = 'work'
  assert.ok((await run({ type: 'pause', id: third.id })).error)
  assert.deepEqual(site.actions, [])
})

test('pause all applies only to the selection and ignores unexpected new players', async () => {
  const { add, list, run } = fixture()
  const rows = ['A', 'B', 'C'].map((name) => ({ ...player(name), playing: true }))
  add(rows)
  const ids = (await list()).entries.slice(0, 2).map((row) => row.id)
  assert.ok((await run({ type: 'pauseAll', ids: [...ids, randomUUID()] })).error)
  assert.ok(rows.every((row) => row.playing))
  rows.push({ ...player('D'), playing: true })
  const result = await run({ type: 'pauseAll', ids })
  assert.deepEqual(
    result.entries.filter((row) => row.playing).map((row) => row.label),
    ['C', 'D'],
  )
})

test('controls dispose immediately during an unanswered request and release pending listeners', async () => {
  const { add, controls, run, list } = fixture()
  const info = add([player('Old')])
  const { id } = (await list()).entries[0]
  const { promise, resolve } = Promise.withResolvers()
  info.intercept = () => {
    resolve()
    return true
  }
  const pending = list()
  const later = run({ type: 'play', id })
  await promise
  controls.dispose()
  assert.ok((await pending).error)
  assert.ok((await later).error)
  assert.deepEqual(info.actions, [])
  const wc = info.page.view.webContents
  assert.equal(wc.ipc.listenerCount('media-response'), 0)
  assert.equal(wc.listenerCount('destroyed'), 0)
})

test('large lists prioritize playing entries and report missing or capped pages', async () => {
  const { add, list } = fixture()
  for (let i = 0; i < 11; i++) add(Array.from({ length: 12 }, () => player('Idle')))
  add([{ ...player('Live'), playing: true }])
  add([player('Closed')]).page.view = undefined
  const result = await list()
  assert.equal(result.entries.length, maxEntries)
  assert.equal(result.more, true)
  assert.equal(result.unavailable, 1)
  assert.equal(result.entries[0].label, 'Live')
})

test('auto refresh skips quiet documents but playback, navigation and manual refresh override it', async () => {
  const { add, run, list } = fixture()
  const poll = () => run({ type: 'list', poll: true })
  const site = add([])
  let contacts = 0
  site.intercept = () => {
    contacts++
  }
  await poll()
  await poll()
  await poll()
  assert.equal(contacts, 1)
  await list()
  assert.equal(contacts, 2)
  site.page.revision++
  await poll()
  assert.equal(contacts, 3)
  site.players = [{ ...player('Just started'), playing: true }]
  site.playing = true
  assert.equal((await poll()).entries[0].label, 'Just started')
  assert.equal(contacts, 4)
})
