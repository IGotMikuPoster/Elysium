import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import {
  BrowserUpdates,
  cleanSetups,
  externalLink,
  installedBrowser,
  protocolStatus,
} from '../src/browser-settings.ts'

async function temporary(t) {
  const root = await mkdtemp(join(tmpdir(), 'Elysium settings test-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  return root
}

test('external links keep their query and fragment and respect the Windows argument separator', () => {
  const exe = 'Elysium.exe'
  const link = 'https://example.test/a%20b?p=1&x=3#part'
  assert.equal(externalLink([exe, 'http://other.test', '--', link]), link)
  assert.equal(externalLink([exe, '--flag', 'HTTP://EXAMPLE.TEST']), 'http://example.test/')
  assert.equal(externalLink([exe, link, '--']), null)
  for (const arg of [
    'file:///C:/test',
    'about:blank',
    'example.test',
    'https:///example.test',
    'https://example.test/a b',
    'https://user@example.test',
    'https://example.test/"',
    'https://example.test/\\test',
  ]) {
    assert.equal(externalLink([exe, '--', arg]), null, arg)
  }
  for (const args of [null, link, [], [link], [exe, null, 123]]) assert.equal(externalLink(args), null)
})

test('only the packaged browser in the per-user Programs folder counts as installed', async (t) => {
  const local = await temporary(t)
  const folder = join(local, 'Programs', 'Elysium')
  const exe = join(folder, 'Elysium.exe')
  await mkdir(folder, { recursive: true })
  await writeFile(exe, 'fixture')
  assert.equal(installedBrowser(true, exe, local), false)
  await writeFile(join(folder, 'Uninstall.exe'), 'fixture')
  assert.equal(installedBrowser(true, exe, local.toUpperCase()), true)
  assert.equal(installedBrowser(false, exe, local), false)
  assert.equal(installedBrowser(true, exe, join(local, 'elsewhere')), false)
  assert.equal(installedBrowser(true, exe, ''), false)
})

test('Windows protocol defaults compare each handler path independently', async () => {
  const exe = 'C:\\Apps\\Elysium\\Elysium.exe'
  const handlers = {
    'http://example.com/': 'c:/APPS/Elysium/Elysium.exe',
    'https://example.com/': 'D:/Other/Elysium.exe',
  }
  assert.deepEqual(await protocolStatus(exe, async (link) => ({ path: handlers[link] })), {
    http: true,
    https: false,
  })
  assert.deepEqual(
    await protocolStatus(exe, async (link) => {
      if (link.startsWith('http:')) throw Error('No handler')
      return { path: exe }
    }),
    { http: false, https: true },
  )
})

const offer = { version: '1.1.0', size: 128, digest: 'fixture', signature: 'fixture' }
const setupName = 'Elysium-1.1.0-Setup-x64.exe'
const minute = 60_000
const sixHours = 360 * minute

async function fixture(t, changes = {}) {
  const folder = await temporary(t)
  const states = []
  const calls = []
  const service = new BrowserUpdates({
    installed: true,
    auto: true,
    version: '1.0.0',
    folder,
    canRestart: () => true,
    changed: () => states.push({ ...service.state }),
    check: async () => {
      calls.push('check')
      return offer
    },
    download: async (update, directory, signal, progress) => {
      calls.push('download')
      assert.deepEqual(update, offer)
      assert.equal(directory, folder)
      signal.throwIfAborted()
      const staged = await mkdtemp(join(directory, 'Elysium-Update-'))
      const path = join(staged, setupName)
      await writeFile(path, 'test fixture')
      progress(5)
      progress(offer.size)
      return path
    },
    run: async (path) => {
      calls.push('run')
      assert.equal(dirname(dirname(path)), folder)
    },
    quit: () => calls.push('quit'),
    ...changes,
  })
  t.after(() => service.dispose())
  return { service, folder, states, calls }
}

test('a late default browser lookup cannot undo a newer selection', async (t) => {
  const { service, states } = await fixture(t)
  const delayed = Promise.withResolvers()
  const old = service.defaults(() => delayed.promise)
  await service.defaults(async () => ({ path: process.execPath }))
  delayed.resolve({ path: 'another.exe' })
  await old
  assert.equal(service.state.http, true)
  assert.equal(service.state.https, true)
  assert.equal(states.length, 1)
})

test('automatic checks wait six hours, defer unseen notices and only announce a new version once', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  let checks = 0
  let latest = offer.version
  const { service } = await fixture(t, {
    check: async () => {
      checks++
      return { ...offer, version: latest }
    },
  })
  assert.equal(await service.poll(), true)
  assert.equal(await service.poll(), true)
  service.seen()
  now += sixHours - 1
  assert.equal(await service.poll(), false)
  assert.equal(checks, 1)
  now++
  assert.equal(await service.poll(), false)
  assert.equal(checks, 2)
  latest = '1.2.0'
  now += sixHours
  assert.equal(await service.poll(), true)
  assert.equal(service.state.latest, latest)
  assert.equal(checks, 3)
})

test('manual checks mark an offer seen and replace it when the feed no longer offers an upgrade', async (t) => {
  let latest = offer
  const { service, calls } = await fixture(t, { check: async () => latest, auto: false })
  assert.equal(await service.poll(), false)
  assert.equal(service.state.phase, 'idle')
  await service.check()
  assert.equal(service.state.phase, 'available')
  service.setAutomatic(true)
  assert.equal(await service.poll(), false)
  latest = { ...offer, version: '1.0.0' }
  await service.check()
  assert.equal(service.state.phase, 'current')
  assert.equal(service.state.latest, undefined)
  assert.equal(service.state.size, undefined)
  await service.install()
  assert.deepEqual(calls, [])
})

test('a failed background check retries after 30 minutes and a manual failure is visible', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  let checks = 0
  const { service } = await fixture(t, {
    check: async () => {
      checks++
      if (checks !== 2) throw Error('local test detail')
      return offer
    },
  })
  assert.equal(await service.poll(), false)
  assert.equal(service.state.phase, 'idle')
  assert.equal(service.state.error, undefined)
  now += 30 * minute - 1
  assert.equal(await service.poll(), false)
  assert.equal(checks, 1)
  now++
  assert.equal(await service.poll(), true)
  assert.equal(checks, 2)
  await service.check()
  assert.equal(service.state.phase, 'error')
  assert.ok(service.state.error)
  assert.doesNotMatch(service.state.error, /local test detail/)
})

test('a background failure preserves settings changed during the request', async (t) => {
  const delayed = Promise.withResolvers()
  const { service } = await fixture(t, { check: () => delayed.promise })
  const pending = service.poll()
  service.setAutomatic(false)
  await service.defaults(async () => ({ path: process.execPath }))
  delayed.reject(Error('offline'))
  assert.equal(await pending, false)
  assert.equal(service.state.auto, false)
  assert.equal(service.state.http, true)
  assert.equal(service.state.https, true)
})

test('a standalone copy can check manually but cannot update in place or query Windows defaults', async (t) => {
  const { service, calls } = await fixture(t, { installed: false })
  service.setAutomatic(true)
  assert.equal(service.state.auto, false)
  assert.equal(await service.poll(), false)
  await service.defaults(async () => {
    calls.push('lookup')
    return { path: process.execPath }
  })
  await service.check()
  assert.equal(service.state.latest, offer.version)
  await service.install()
  assert.deepEqual(calls, ['check'])
})

test('install requires a fresh offer and restart permission both before and after the download', async (t) => {
  for (const allowed of [0, 1]) {
    let checks = 0
    const { service, folder, calls } = await fixture(t, { canRestart: () => ++checks <= allowed })
    await service.install()
    assert.equal(checks, 0)
    await service.check()
    await service.install()
    assert.equal(service.state.phase, 'error')
    assert.ok(service.state.error)
    assert.deepEqual(calls, allowed ? ['check', 'download'] : ['check'])
    assert.deepEqual(await readdir(folder), [])
  }
})

test('a single installation reports progress, waits for setup to start and only then requests quit', async (t) => {
  const requested = Promise.withResolvers()
  const started = Promise.withResolvers()
  const { service, states, calls, folder } = await fixture(t, {
    run: async (installer) => {
      calls.push('run')
      requested.resolve(installer)
      await started.promise
    },
  })
  await service.check()
  const pending = service.install()
  await Promise.all([service.check(), service.install()])
  assert.equal(service.state.phase, 'downloading')
  const installer = await Promise.race([requested.promise, pending])
  assert.equal(dirname(dirname(installer)), folder)
  assert.equal(service.state.phase, 'installing')
  assert.deepEqual(calls, ['check', 'download', 'run'])
  started.resolve()
  await pending
  assert.deepEqual(calls, ['check', 'download', 'run', 'quit'])
  assert.deepEqual(
    states.filter((s) => s.phase === 'downloading').map((s) => s.received),
    [0, 5, offer.size],
  )
  assert.equal(service.state.phase, 'installing')
})

test('download and setup errors leave the browser open and clean up staged installers', async (t) => {
  const fail = async () => {
    throw Error('internal fixture detail')
  }
  for (const options of [{ download: fail }, { run: fail }]) {
    const { service, calls, folder } = await fixture(t, options)
    await service.check()
    await service.install()
    assert.equal(service.state.phase, 'error')
    assert.ok(service.state.error)
    assert.doesNotMatch(service.state.error, /internal fixture detail/)
    assert.equal(calls.includes('quit'), false)
    assert.deepEqual(await readdir(folder), [])
  }
})

test('closing the browser aborts a pending check and drops late results', async (t) => {
  const delayed = Promise.withResolvers()
  const requests = []
  const { service, states } = await fixture(t, {
    check: (signal) => {
      requests.push(signal)
      return delayed.promise
    },
  })
  const pending = service.poll()
  await service.check()
  service.dispose()
  delayed.resolve(offer)
  assert.equal(await pending, false)
  assert.equal(await service.poll(), false)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].aborted, true)
  assert.deepEqual(
    states.map((s) => s.phase),
    ['checking'],
  )
})

test('closing during a download ignores late progress and discards a late installer', async (t) => {
  const ready = Promise.withResolvers()
  const done = Promise.withResolvers()
  const { service, folder, calls, states } = await fixture(t, {
    download: async (update, dir, signal, progress) => {
      const staged = await mkdtemp(join(dir, 'Elysium-Update-'))
      const file = join(staged, setupName)
      await writeFile(file, 'test fixture')
      ready.resolve(signal)
      await done.promise
      progress(update.size)
      return file
    },
  })
  await service.check()
  const pending = service.install()
  const signal = await ready.promise
  const count = states.length
  service.dispose()
  assert.equal(signal.aborted, true)
  done.resolve()
  await pending
  assert.equal(states.length, count)
  assert.deepEqual(calls, ['check'])
  assert.deepEqual(await readdir(folder), [])
})

test('startup cleanup leaves unrelated files, folders and nested copies alone', async (t) => {
  const root = await temporary(t)
  const empty = join(root, 'Elysium-Update-abc123')
  const mixed = join(root, 'Elysium-Update-Wxy789')
  const unrelated = join(root, 'Elysium-Update-other')
  for (const dir of [empty, mixed, unrelated]) {
    await mkdir(dir)
    await writeFile(join(dir, setupName), 'test fixture')
  }
  await writeFile(join(mixed, 'keep.txt'), 'unrelated')
  await mkdir(join(mixed, 'nested'))
  await writeFile(join(mixed, 'nested', setupName), 'nested')
  await cleanSetups(root)
  assert.deepEqual((await readdir(root)).sort(), ['Elysium-Update-Wxy789', 'Elysium-Update-other'])
  assert.deepEqual((await readdir(mixed)).sort(), ['keep.txt', 'nested'])
  assert.deepEqual(await readdir(join(mixed, 'nested')), [setupName])
  assert.deepEqual(await readdir(unrelated), [setupName])
})
