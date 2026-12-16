import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMediaController } from '../src/media-document.ts'
import { readMediaReply } from '../src/media-model.ts'

const list = { type: 'list' }
const source = 'https://media.test/play/song.ogg?foo=bar'

function ranges(...intervals) {
  return {
    length: intervals.length,
    start: (i) => intervals[i][0],
    end: (i) => intervals[i][1],
  }
}

class Player {
  localName = 'audio'
  readyState = 1
  isConnected = true
  error = null
  currentTime = 15
  duration = 100
  seekable = ranges([0, 100])
  playbackRate = 1
  paused = true
  ended = false
  muted = false
  volume = 0.25
  src = source
  currentSrc = source
  srcObject = null
  attrs = {}
  constructor(options = {}) {
    Object.assign(this, options)
  }
  getAttribute(name) {
    return this.attrs[name] ?? null
  }
  async play() {
    this.paused = false
    this.ended = false
  }
  pause() {
    this.paused = true
  }
}

function fixture(...nodes) {
  let reset
  const doc = {
    querySelectorAll(selector) {
      assert.equal(selector, 'audio,video')
      return nodes.slice()
    },
    addEventListener(name, fn, capture) {
      assert.equal(name, 'emptied')
      assert.equal(capture, true)
      reset = fn
    },
    defaultView: { HTMLMediaElement: Player },
  }
  for (const node of nodes) node.ownerDocument = doc
  const operation = createMediaController(doc)
  async function run(request = list) {
    const reply = await operation(request)
    assert.deepEqual(readMediaReply(reply), reply)
    return reply
  }
  return { nodes, run, reset: (target) => reset({ target }) }
}

test('the isolated player list only includes connected media with metadata and sends no sources', async () => {
  const video = new Player({
    localName: 'video',
    paused: false,
    muted: true,
    attrs: { 'aria-label': ' Night\u202e  sky \n  ', title: 'Other label' },
  })
  const audio = new Player({ attrs: { 'aria-label': source, title: '  ' } })
  const { run } = fixture(
    new Player({ readyState: 0 }),
    new Player({ isConnected: false }),
    new Player({ error: {} }),
    { localName: 'audio', isConnected: true, readyState: 4 },
    audio,
    video,
  )
  const reply = await run()
  assert.equal(reply.players.length, 2)
  const [first, second] = reply.players
  assert.deepEqual(first, {
    token: first.token,
    kind: 'video',
    label: 'Night sky',
    playing: true,
    ended: false,
    muted: true,
    time: 15,
    duration: 100,
    canSeek: true,
    live: false,
    rate: 1,
  })
  assert.equal(second.kind, 'audio')
  assert.equal(second.label, '')
  assert.equal(second.playing, false)
  assert.equal(audio.paused, true)
  assert.notEqual(first.token, second.token)
  assert.ok(!JSON.stringify(reply).includes('media.test'))
  assert.deepEqual(await run(), reply)
})

test('insecure-context UUID fallback, bounded labels, playing priority and per-document limits', async (t) => {
  const uuid = crypto.randomUUID
  t.after(() => {
    crypto.randomUUID = uuid
  })
  crypto.randomUUID = undefined
  const nodes = Array.from({ length: 260 }, () => new Player())
  Object.assign(nodes[255], { paused: false, attrs: { title: 'a'.repeat(99) + '🌌' } })
  nodes[256].paused = false
  const { run } = fixture(...nodes)
  const { players, more } = await run()
  assert.equal(more, true)
  assert.equal(players.length, 12)
  assert.equal(players.filter((p) => p.playing).length, 1)
  assert.equal(players[0].label, 'a'.repeat(99) + '\ufffd')
  assert.deepEqual((await run()).players, players)
})

test('same URL, stream replacements, emptied events and removed elements invalidate old controls', async () => {
  const first = new Player(),
    second = new Player()
  const { run, nodes, reset } = fixture(first, second)
  const [initial, other] = (await run()).players
  let token = initial.token
  for (const change of [
    () => (first.src = 'https://media.test/new'),
    () => (first.currentSrc = first.src),
    () => (first.srcObject = {}),
    () => (first.srcObject = {}),
    () => reset(first),
  ]) {
    change()
    const result = await run({ type: 'play', token })
    assert.ok(result.error)
    assert.ok(first.paused && second.paused)
    assert.notEqual(result.players[0].token, token)
    assert.equal(result.players[1].token, other.token)
    token = result.players[0].token
  }
  nodes.shift()
  const result = await run({ type: 'play', token })
  assert.ok(result.error)
  assert.deepEqual(result.players, [other])
  assert.ok(first.paused && second.paused)
})

test('play, pause and rate changes only affect the chosen element and respect volume and mute', async () => {
  const first = new Player(),
    target = new Player({ muted: true, ended: true })
  const { run } = fixture(first, target)
  const { token } = (await run()).players[1]
  const reply = await run({ type: 'play', token })
  assert.equal(reply.players[0].token, token)
  assert.equal(reply.players[0].playing, true)
  assert.equal(reply.players[0].ended, false)
  for (const value of [0.25, 1.5, 4]) {
    assert.equal((await run({ type: 'rate', value, token })).error, undefined)
    assert.equal(target.playbackRate, value)
  }
  for (const value of [0, 4.1, NaN, Infinity, '1'])
    assert.ok((await run({ type: 'rate', value, token })).error)
  assert.equal(target.playbackRate, 4)
  assert.equal(first.playbackRate, 1)
  assert.equal(first.paused, true)
  assert.equal((await run({ type: 'pause', token })).error, undefined)
  assert.equal(target.paused, true)
  assert.equal(target.volume, 0.25)
  assert.equal(target.muted, true)
})

test('seeks clamp to the latest available intervals, including gaps and duration changes', async () => {
  const media = new Player()
  const { run } = fixture(media)
  const { token } = (await run()).players[0]
  media.seekable = ranges([5, 12], [22, 104])
  for (const [value, time] of [
    [0, 5],
    [14, 12],
    [21, 22],
    [22.75, 22.75],
    [120, 100],
  ]) {
    const reply = await run({ type: 'seek', value, token })
    assert.equal(reply.error, undefined)
    assert.equal(reply.players[0].time, time)
    assert.equal(media.currentTime, time)
  }
  assert.ok((await run({ type: 'seek', value: NaN, token })).error)
  media.seekable = ranges()
  media.duration = 50
  const reply = await run({ type: 'seek', value: 30, token })
  assert.ok(reply.error)
  assert.equal(reply.players[0].canSeek, false)
  assert.equal(reply.players[0].time, 50)
  assert.equal(media.currentTime, 100)
  assert.equal(media.paused, true)
})

test('live media and unknown durations omit seek controls and report finite positions', async () => {
  const media = new Player({ duration: Infinity, volume: 0, paused: false, currentTime: 102 })
  const { run } = fixture(media)
  const [live] = (await run()).players
  assert.equal(live.duration, null)
  assert.equal(live.live, true)
  assert.equal(live.canSeek, false)
  assert.equal(live.muted, true)
  assert.equal(live.time, 102)
  assert.ok((await run({ type: 'seek', value: 2, token: live.token })).error)
  media.duration = NaN
  media.currentTime = NaN
  const [unknown] = (await run()).players
  assert.equal(unknown.live, false)
  assert.equal(unknown.duration, null)
  assert.equal(unknown.time, 0)
  media.srcObject = {}
  assert.equal((await run()).players[0].live, true)
})

test('rejected, pending and stale play requests return bounded errors without page details', async (t) => {
  const media = new Player({
    play: async () => {
      throw new Error(source)
    },
  })
  const { run, nodes } = fixture(media)
  const { token } = (await run()).players[0]
  const rejected = await run({ type: 'play', token })
  assert.ok(rejected.error)
  assert.ok(!JSON.stringify(rejected).includes('media.test'))
  t.mock.timers.enable({ apis: ['setTimeout'] })
  media.play = () => new Promise(() => {})
  const pending = run({ type: 'play', token })
  t.mock.timers.tick(1000)
  assert.ok((await pending).error)
  media.play = async () => {
    media.isConnected = false
    nodes.pop()
  }
  const removed = await run({ type: 'play', token })
  assert.ok(removed.error)
  assert.deepEqual(removed.players, [])
})
