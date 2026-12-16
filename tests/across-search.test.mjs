import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { AcrossSearch } from '../src/across-search.ts'
import { acrossTextLimit } from '../src/across-model.ts'

function browser(count = 1) {
  const events = [],
    openings = []
  const pages = Array.from({ length: count }, (_, index) => {
    const id = index + 1
    const page = { id, url: 'https://guide.test/' + id, revision: 0 }
    const frame = {
      send(channel, key, url) {
        assert.equal(channel, 'across-sample')
        assert.equal(url, page.url)
        assert.equal(arguments.length, 3)
        events.push({
          id,
          key,
          reply: (text, overrides = {}) =>
            wc.ipc.emit('across-response', { sender: wc, senderFrame: frame, ...overrides }, key, {
              text,
              truncated: false,
            }),
        })
      },
    }
    const wc = Object.assign(new EventEmitter(), {
      ipc: new EventEmitter(),
      mainFrame: frame,
      isDestroyed: () => false,
      isCrashed: () => false,
      isLoadingMainFrame: () => false,
      getURL: () => page.url,
    })
    page.view = { webContents: wc }
    return page
  })
  const tabs = {
    space: { id: 'personal' },
    pages,
    pageRevision: (page) => page.revision,
    get: (id) => pages.find((p) => p.id === id),
  }
  const service = new AcrossSearch(tabs)
  const initial = service.state
  const run = (request) => service.run(request, (tab, options) => openings.push({ tab, ...options }))
  const find = (query, refresh = false) => run({ type: 'search', query, matchCase: false, refresh })
  const checkClean = () => {
    for (const page of pages) {
      const wc = page.view?.webContents
      if (!wc) continue
      assert.equal(wc.listenerCount('destroyed'), 0)
      assert.equal(wc.ipc.listenerCount('across-response'), 0)
    }
  }
  return { events, service, tabs, initial, find, run, openings, checkClean }
}

test('sampler requests contain no phrase and accept only the expected frame and request', async () => {
  const { find, events, checkClean, initial, service } = browser()
  const task = find('albatross')
  assert.equal(events.length, 1)
  const { reply, key } = events[0]
  assert.match(key, /^[a-f0-9-]{36}$/)
  reply('irrelevant', { senderFrame: {} })
  reply('irrelevant', { sender: {} })
  reply('albatross on the shore')
  const result = await task
  assert.equal(result.hits.length, 1)
  assert.equal(result.hits[0].snippets[0].hit, 'albatross')
  assert.deepEqual(service.state, initial)
  checkClean()
})

test('only the newest query can open a loaded page, even when replies arrive in reverse order', async () => {
  const { find, run, events, openings, checkClean } = browser()
  const old = find('snow')
  const next = find('gulls')
  events[1].reply('Snow gulls')
  events[0].reply('snow')
  assert.ok((await old).error)
  const [{ key }] = (await next).hits
  const second = await find('snow')
  assert.equal(events.length, 2)
  assert.ok((await run({ type: 'open', key })).error)
  const picked = second.hits[0].key
  assert.ok((await run({ type: 'open', key: picked })).opened)
  assert.deepEqual(openings, [{ tab: 1, query: 'snow', matchCase: false }])
  checkClean()
})

test('refresh, clearing and disposal release pending requests and sampled text', async () => {
  const { find, run, events, service, checkClean } = browser()
  const a = find('shore')
  events[0].reply('shore')
  const [{ key }] = (await a).hits
  const b = find('sea', true)
  events[1].reply('sea')
  assert.equal((await b).hits.length, 1)
  await run({ type: 'cancel' })
  assert.ok((await run({ type: 'open', key })).error)
  const c = find('shore')
  assert.equal(events.length, 3)
  service.dispose()
  assert.ok((await c).error)
  assert.equal(service.state, undefined)
  assert.ok((await find('shore')).error)
  checkClean()
})

test('a same-URL reload discards only the changed sample, closing a tab invalidates its old target', async () => {
  const { find, run, events, tabs, service, initial, checkClean } = browser(2)
  const a = find('cliff')
  events[0].reply('cliff')
  events[1].reply('cliff')
  const result = await a
  tabs.pages[1].revision++
  assert.ok((await run({ type: 'open', key: result.hits[1].key })).error)
  assert.ok(service.state.revision > initial.revision)
  const b = find('cliff')
  assert.equal(events.length, 3)
  assert.equal(events[2].id, 2)
  events[2].reply('beach')
  const current = await b
  assert.equal(current.hits.length, 1)
  tabs.pages.shift()
  assert.ok((await run({ type: 'open', key: current.hits[0].key })).error)
  checkClean()
})

test('an unfinished search cannot return passages after changing Spaces', async () => {
  const { find, events, tabs, service, checkClean } = browser(2)
  const a = find('notebook')
  events[0].reply('notebook')
  tabs.space.id = 'private'
  events[1].reply('notebook')
  const reply = await a
  assert.ok(reply.error)
  assert.equal(reply.hits, undefined)
  assert.equal(service.state, undefined)
  checkClean()
})

test('at most four concurrent samples, preserving tab order and skipping invalid or closed documents', async () => {
  const { find, events, tabs, checkClean } = browser(8)
  const task = find('tide')
  assert.equal(events.length, 4)
  events[3].reply('tide')
  events[2].reply('tide')
  events[1].reply('x'.repeat(acrossTextLimit + 1))
  tabs.pages[0].view.webContents.emit('destroyed')
  await new Promise((resolve) => setImmediate(resolve))
  for (let i = 4; i < 8; i++) {
    await new Promise((resolve) => setImmediate(resolve))
    events[i].reply('tide')
  }
  const result = await task
  assert.equal(result.skipped, 2)
  assert.deepEqual(
    result.hits.map((hit) => hit.tab),
    [3, 4, 5, 6, 7, 8],
  )
  checkClean()
})

test('the sample cache stops growing at eight million characters without hiding later pages', async () => {
  const { find, events, tabs, checkClean } = browser(43)
  const pageText = 'x'.repeat(acrossTextLimit - 8) + ' sunset.'
  for (const page of tabs.pages) {
    const wc = page.view.webContents
    const frame = wc.mainFrame
    const enqueue = frame.send
    frame.send = (...args) => {
      enqueue(...args)
      const job = events.at(-1)
      queueMicrotask(() => job.reply(pageText))
    }
  }
  assert.equal(events.length, 0)
  assert.ok((await find('   ')).error)
  assert.equal(events.length, 0)
  const first = await find('sunset')
  assert.equal(first.hits.length, 43)
  assert.equal(events.length, 43)
  const second = await find('SUNSET')
  assert.equal(second.hits.length, 43)
  assert.deepEqual(
    events.slice(43).map((job) => job.id),
    [41, 42, 43],
  )
  checkClean()
})
