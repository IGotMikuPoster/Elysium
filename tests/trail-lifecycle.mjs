import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/trail-lifecycle-'))
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const call = (id, req) => page.evaluate(({ id, req }) => window.elysium.trail(id, req), { id, req })
const go = (id, index, target = 'current') => call(id, { index, target })
const address = (host) => 'https://' + host + '.test/'
const trailPanel = () => page.locator('.trail-panel')
const gone = () => trailPanel().waitFor({ state: 'detached' })
const current = (s) => s.tabs.find((t) => t.id === s.active)
const hits = () => app.evaluate(({ app }) => app.hits)
const shortcut = (keyCode, modifiers = []) =>
  app.evaluate(
    ({ BrowserWindow, webContents }, { keyCode, modifiers }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.focus()
      const wc = webContents.getFocusedWebContents() ?? win.webContents
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers })
    },
    { keyCode, modifiers },
  )

const appCommand = (key) =>
  app.evaluate(({ BrowserWindow }, key) => {
    const event = {
      preventDefault() {
        this.cancelled = true
      },
    }
    BrowserWindow.getAllWindows()[0].emit('app-command', event, key)
    return !!event.cancelled
  }, key)
const activeWC = () =>
  app.evaluate(({ BrowserWindow }) => {
    const view = BrowserWindow.getAllWindows()[0].contentView.children[0]
    return (view.webContents ?? view.children[0].webContents).id
  })
const execute = (id, code) =>
  app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id).executeJavaScript(code), {
    id,
    code,
  })
async function ready(host, previous) {
  const url = address(host)
  for (let n = 0; n < 150; n++) {
    const s = await state()
    const tab = current(s)
    if (
      s.active !== previous &&
      tab?.url === url &&
      !tab.loading &&
      tab.title === host + '.test' &&
      !tab.error &&
      !s.panel
    ) {
      await page
        .locator('.tab.selected')
        .getByTitle(host + '.test', { exact: true })
        .waitFor()
      await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
      return tab
    }
    await delay(50)
  }
  assert.fail('Failed to select ' + url + ' ' + JSON.stringify(current(await state())))
}
async function visit(host) {
  await send({ type: 'navigate', value: address(host) })
  return ready(host)
}
async function inspect(hosts, index, home = false) {
  await send({ type: 'panel', panel: 'trail' })
  await trailPanel().waitFor()
  const { trail } = await state()
  assert.equal(trail.home, home)
  assert.equal(trail.current, index)
  assert.deepEqual(
    trail.entries.map((entry) => entry.url),
    hosts.map(address),
  )
  for (const entry of trail.entries) assert.deepEqual(Object.keys(entry).sort(), ['index', 'title', 'url'])
  return trail.id
}
async function dismiss() {
  await send({ type: 'panel', panel: null })
  await gone()
}
async function verifyStack(hosts, index) {
  const id = await activeWC()
  const native = await app.evaluate(({ webContents }, id) => {
    const history = webContents.fromId(id).navigationHistory
    return { urls: history.getAllEntries().map((e) => e.url), index: history.getActiveIndex() }
  }, id)
  assert.deepEqual(native, { urls: hosts.map(address), index })
  return id
}
try {
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, session, BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.hits = []
    const serve = (s) =>
      s.protocol.handle('https', ({ url }) => {
        if (new URL(url).pathname === '/') app.hits.push(url)
        return new Response('<title>' + new URL(url).hostname + '</title><input id="draft">', {
          headers: { 'content-type': 'text/html' },
        })
      })
    serve(session.fromPartition('persist:sites'))
    app.on('session-created', serve)
  })
  const home = page.getByLabel('Search the web', { exact: true })
  await home.fill('word in progress')
  const empty = await inspect([], -1, true)
  assert.ok((await go(empty, 0)).error)
  await page.keyboard.press('Escape')
  await gone()
  assert.equal(await home.inputValue(), 'word in progress')

  const hosts = ['alpha', 'beta', 'gamma']
  for (const name of hosts) await visit(name)
  assert.equal(await appCommand('browser-backward'), true)
  await ready('beta')
  assert.equal(await appCommand('browser-forward'), true)
  await ready('gamma')
  const wc = await verifyStack(hosts, 2)
  await send({ type: 'home' })
  await home.waitFor()
  const resume = await inspect(hosts, 2, true)
  assert.deepEqual(await go(resume, 2), {})
  await ready('gamma')
  assert.equal(await activeWC(), wc)

  const before = await hits()
  await shortcut('F', ['alt'])
  const menu = page.getByRole('dialog', { name: 'Browser menu' })
  await menu.getByRole('button', { name: 'Pin Tab history to toolbar', exact: true }).click()
  const tool = page.locator('.toolbar [data-tool="trail"]')
  await tool.waitFor()
  await menu.getByRole('button', { name: /^Tab history/ }).click()
  await trailPanel().waitFor()
  await dismiss()
  await tool.click()
  await trailPanel().waitFor()
  await dismiss()
  await shortcut('K', ['control'])
  const palette = page.getByLabel('Search commands and pages')
  await palette.fill('tab history')
  await palette.press('Enter')
  await trailPanel().waitFor()
  assert.equal((await state()).trail.current, 2)
  await dismiss()
  console.log('Menu, toolbar pin and command palette open Tab history without a page request')

  const stale = await inspect(hosts, 2)
  assert.ok((await go(stale, 20, 'new')).error)
  assert.ok((await call(stale, { index: 0, target: 'new', url: address('unlisted') })).error)
  assert.ok((await go(resume, 0)).error)
  assert.equal(await appCommand('browser-backward'), true)
  await gone()
  assert.equal(await verifyStack(hosts, 2), wc)
  assert.ok((await go(stale, 0, 'new')).error)
  const prior = await inspect(hosts, 2)
  await execute(wc, 'history.replaceState({revision:2},"",location.href)')
  await gone()
  assert.ok((await go(prior, 0)).error)
  assert.deepEqual(await hits(), before)
  assert.equal((await state()).tabs.length, 1)
  console.log('Home resume, Windows app commands, stale picks and same-URL navigation passed')

  const fresh = await inspect(hosts, 2)
  assert.deepEqual(await go(fresh, 1), {})
  const source = (await ready('beta')).id
  await execute(wc, 'document.querySelector("input").value="original draft"')
  await send({ type: 'mute', id: source })
  const start = (await hits()).length
  await send({ type: 'duplicate', id: source })
  const copy = await ready('beta', source)
  assert.equal(copy.parent, source)
  assert.equal(copy.muted, true)
  assert.equal(copy.forward, true)
  const clone = await verifyStack(hosts, 1)
  assert.notEqual(wc, clone)
  assert.equal(await execute(clone, 'document.querySelector("input").value'), '')
  assert.equal(await execute(wc, 'document.querySelector("input").value'), 'original draft')
  assert.deepEqual((await hits()).slice(start), [address('beta')])
  await send({ type: 'back' })
  await ready('alpha')
  await send({ type: 'forward' })
  await ready('beta')
  await send({ type: 'close', id: copy.id })
  await ready('beta', copy.id)
  await send({ type: 'panel', panel: 'history' })
  const recent = (await state()).recentlyClosed[0]
  assert.equal(recent.url, address('beta'))
  assert.ok(!('navigation' in recent))
  await dismiss()
  await shortcut('T', ['control', 'shift'])
  const reopened = await ready('beta', source)
  assert.notEqual(reopened.id, copy.id)
  assert.equal(reopened.parent, source)
  assert.equal(reopened.muted, true)
  await verifyStack(hosts, 1)
  await send({ type: 'forward' })
  await ready('gamma')
  assert.equal(await execute(wc, 'document.querySelector("input").value'), 'original draft')
  console.log(
    'Duplicate and Ctrl+Shift+T preserve Back and Forward without copying drafts or preloading other pages',
  )

  await send({ type: 'select', id: source })
  await ready('beta')
  await send({ type: 'panel', panel: 'memory' })
  const { space, memory } = await state()
  const { id, revision } = memory.find((t) => t.id === reopened.id)
  const sleep = await page.evaluate(
    ({ space, id, revision }) => window.elysium.memory(space, { type: 'sleep', targets: [{ id, revision }] }),
    { space, id, revision },
  )
  assert.equal(sleep.error, undefined)
  await dismiss()
  const parked = async () => (await state()).tabs.find((t) => t.id === reopened.id).parked
  assert.ok(await parked())
  await send({ type: 'duplicate', id: reopened.id })
  await ready('gamma', source)
  await verifyStack(hosts, 2)
  assert.ok(await parked())
  const live = (await state()).active
  const requests = (await hits()).length
  await send({ type: 'close', id: reopened.id })
  await inspect(hosts, 2)
  await trailPanel().getByRole('button', { name: 'Open History' }).click()
  const history = page.locator('.history-panel')
  await history.getByTitle('Recently closed', { exact: true }).click()
  const row = history.locator('.closed-row').filter({ hasText: 'gamma.test' })
  await row.waitFor()
  assert.deepEqual(
    (await state()).recentlyClosed.map((item) => item.url),
    [address('gamma')],
  )
  assert.equal((await hits()).length, requests)
  await row.locator('.hist-link').click()
  await ready('gamma', live)
  await verifyStack(hosts, 2)
  assert.deepEqual((await hits()).slice(requests), [address('gamma')])
  console.log('Recently closed restored a sleeping tab’s history after a single request')

  const regular = await inspect(hosts, 2)
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.ok((await go(regular, 1)).error)
  const hidden = ['private-first', 'private-second']
  await visit(hidden[0])
  const temp = await visit(hidden[1])
  const secret = await inspect(hidden, 1)
  assert.equal(await trailPanel().getByRole('button', { name: 'Open History' }).count(), 0)
  await dismiss()
  await send({ type: 'new' })
  await page.locator('.private-note').waitFor()
  await send({ type: 'close', id: temp.id })
  await send({ type: 'reopen' })
  await ready(hidden[1], temp.id)
  await verifyStack(hidden, 1)
  await send({ type: 'endPrivate' })
  await ready('gamma')
  await inspect(hosts, 2)
  assert.ok((await go(secret, 0, 'new')).error)
  assert.ok(!JSON.stringify(await state()).includes('private-second'))
  assert.deepEqual(errors, [])
  console.log('Sleeping source stays asleep, Private reopening and Space isolation passed')
} catch (error) {
  await page?.screenshot({ path: '.tmp/trail-lifecycle-failure.png' }).catch(() => {})
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
