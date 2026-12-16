import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

const hits = []
let offline = true
const server = createServer((req, res) => {
  const path = req.url
  hits.push(path)
  if (path === '/slow') return
  if (path === '/retry' && offline) return res.destroy()
  if (path === '/download')
    return res
      .writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="test.bin"',
      })
      .end('test')
  if (path === '/bannerads/ads.js')
    return res.writeHead(200, { 'Content-Type': 'application/javascript' }).end('')
  if (path === '/favicon.ico') return res.writeHead(204).end()
  res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(
    '<title>Local ' +
      path +
      '</title><style>body{margin:0}a{display:block;width:240px;height:46px}</style>' +
      ['preview', 'slow', 'retry', 'download', 'alternate']
        .map((name) => '<a href="/' + name + '">' + name + '</a>')
        .join('') +
      '<input id="draft">' +
      (path === '/preview' ? '<script src="/bannerads/ads.js"></script>' : ''),
  )
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = 'http://peek.test:' + server.address().port
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/peek-lifecycle-'))
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const call = (id, action) =>
  page.evaluate(({ id, action }) => window.elysium.peek(id, action), { id, action })
const dialog = () => page.getByRole('dialog', { name: 'Link preview' })
const hidden = () => dialog().waitFor({ state: 'detached' })
const button = (name) => dialog().getByRole('button', { name, exact: true })
const execute = (id, code) =>
  app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id).executeJavaScript(code), {
    id,
    code,
  })
const native = () =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children.map((v) => v.webContents.id),
  )
const focus = () => app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.id)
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

async function until(read, label) {
  const deadline = Date.now() + 7500
  do {
    const found = await read()
    if (found) return found
    await delay(35)
  } while (Date.now() < deadline)
  assert.fail('Timed out waiting for ' + label)
}
const destroyed = (id) =>
  until(() => app.evaluate(({ webContents }, id) => !webContents.fromId(id), id), 'closed preview')
async function visit(path) {
  await send({ type: 'navigate', value: base + path })
  await page
    .locator('.tab.selected')
    .getByTitle('Local ' + path, { exact: true })
    .waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  return (await native())[0]
}
async function menu(id, n = 0) {
  await app.evaluate(
    async ({ app, BrowserWindow, webContents, Menu }, { id, n }) => {
      app.siteMenu = undefined
      Menu.prototype.popup = function () {
        app.siteMenu = this
      }
      BrowserWindow.getAllWindows()[0].focus()
      const wc = webContents.fromId(id)
      wc.focus()
      await wc.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>resolve(true)))')
      const point = { x: 22, y: n * 46 + 17 }
      wc.sendInputEvent({ type: 'mouseMove', ...point })
      for (const type of ['mouseDown', 'mouseUp'])
        wc.sendInputEvent({ type, button: 'right', clickCount: 1, ...point })
    },
    { id, n },
  )
  await until(
    () => app.evaluate(({ app }) => app.siteMenu?.items.some((i) => i.label === 'Preview link')),
    'Preview link menu item',
  )
}
const choose = () =>
  app.evaluate(({ app }) => app.siteMenu.items.find((i) => i.label === 'Preview link').click())
async function open(id, n = 0) {
  await menu(id, n)
  await choose()
  await dialog().waitFor()
}
async function loaded(path = '/preview') {
  return until(async () => {
    const s = await state()
    return (
      s.peek?.url === base + path &&
      s.peek.title === 'Local ' + path &&
      !s.peek.loading &&
      !s.peek.error &&
      s.peek
    )
  }, 'loaded preview ' + path)
}
async function history() {
  await send({ type: 'panel', panel: 'history' })
  await page.locator('.history-panel').waitFor()
  const { history, recentlyClosed } = await state()
  await send({ type: 'panel', panel: null })
  await page.locator('.history-panel').waitFor({ state: 'detached' })
  return { history: history.map((i) => i.url), recent: recentlyClosed.map((i) => i.url) }
}
async function start() {
  app = await launch(profile, {
    args: [
      '--no-proxy-server',
      '--host-resolver-rules=MAP peek.test 127.0.0.1, MAP * ~NOTFOUND',
      '--force-device-scale-factor=1.5',
    ],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.space-button').waitFor()
  await app.evaluate(({ app, BrowserWindow, session }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.focus()
    win.setContentSize(1001, 701)
    app.denied = []
    session.fromPartition('persist:sites').on('will-download', (event) => {
      app.denied.push(event.defaultPrevented)
      event.preventDefault()
    })
  })
}

try {
  await start()
  await page.locator('.home').waitFor()
  const original = await visit('/source')
  await execute(original, 'localStorage.setItem("fixture","regular");draft.value="keep me"')
  const baseline = await history()
  await app.evaluate(({ webContents }, id) => {
    const wc = webContents.fromId(id)
    wc.focus()
    wc.sendInputEvent({ type: 'mouseMove', x: 600, y: 340 })
  }, original)
  const toolbarBounds = () =>
    page.locator('.toolbar').evaluate((el) =>
      [...el.querySelectorAll('button')].map((button) => {
        const { x, width } = button.getBoundingClientRect()
        return [x, width]
      }),
    )
  const positions = await toolbarBounds()
  await shortcut('Tab')
  await page.locator('.link-target').filter({ hasText: 'peek.test' }).waitFor()
  assert.deepEqual(await toolbarBounds(), positions)
  await page.locator('.toolbar').screenshot({ path: '.tmp/peek-hint.png', animations: 'disabled' })
  assert.equal(await execute(original, 'document.activeElement.pathname'), '/preview')
  assert.ok(!hits.includes('/preview'))
  await shortcut('P', ['alt'])
  await dialog().waitFor()
  await loaded()
  await shortcut('Escape')
  await hidden()
  const opened = hits.filter((u) => u === '/preview').length
  assert.equal(opened, 1)
  await menu(original)
  await execute(original, 'history.replaceState(null,"",location.href)')
  await choose()
  assert.equal((await state()).peek, undefined)
  assert.equal(hits.filter((u) => u === '/preview').length, opened)
  await open(original)
  const first = await loaded()
  const [web] = await native()
  assert.notEqual(web, original)
  assert.equal(await execute(web, 'localStorage.getItem("fixture")'), 'regular')
  await until(async () => (await state()).peek.blocked === 1, 'ad blocked')
  assert.ok(!hits.includes('/bannerads/ads.js'))
  const rect = await dialog().locator('.peek-viewport').boundingBox()
  assert.deepEqual(
    rect,
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].contentView.children[0].getBounds(),
    ),
  )
  await call(first.id, { type: 'new' })
  await call('stale', 'close')
  assert.equal((await state()).peek.id, first.id)
  await shortcut('L', ['control'])
  await dialog().locator('input:focus').waitFor()
  assert.deepEqual(
    await dialog()
      .locator('input')
      .evaluate((input) => [input.selectionStart, input.selectionEnd]),
    [0, first.url.length],
  )
  await shortcut('F6')
  await until(async () => (await focus()) === web, 'preview focus')
  // Keep the operating system clipboard untouched. Observe the page's
  // editing commands before their default action can run.
  await execute(
    web,
    `draft.focus();window.commands=[];
    document.addEventListener("keydown",e=>{
      if(e.ctrlKey) { e.preventDefault(); window.commands.push(e.key.toLowerCase()) }
    })`,
  )
  for (const key of ['X', 'Y', 'Z']) await shortcut(key, ['control'])
  assert.deepEqual(await execute(web, 'window.commands'), ['x', 'y', 'z'])
  await shortcut('F6')
  await dialog().locator('.peek-close:focus').waitFor()
  await shortcut('M', ['control', 'shift'])
  await button('Mute preview').waitFor()
  assert.equal((await state()).tabs[0].muted, false)
  await shortcut('W', ['control'])
  await hidden()
  await destroyed(web)
  assert.deepEqual(await history(), baseline)
  assert.equal(await execute(original, 'draft.value'), 'keep me')
  console.log(
    'Context menu, stale picks, ad blocking, 150% bounds, preview shortcuts and discarded history passed',
  )

  await open(original, 1)
  await until(() => hits.includes('/slow'), 'pending load')
  const pending = (await state()).peek
  assert.ok(pending.loading)
  await dialog()
    .getByText(/Opening peek.test/)
    .waitFor()
  assert.deepEqual(await native(), [])
  assert.equal(await button('Keep tab').isDisabled(), true)
  await call(pending.id, 'new')
  assert.equal((await state()).tabs.length, 1)
  await button('Stop loading preview').click()
  await dialog().getByRole('alert').waitFor()
  await button('Close preview').click()
  await hidden()
  await open(original, 2)
  await dialog().getByRole('alert').waitFor()
  assert.deepEqual(await native(), [])
  assert.equal(await button('Split view').isDisabled(), true)
  offline = false
  await button('Try again').click()
  await loaded('/retry')
  await button('Close preview').click()
  await hidden()
  await open(original, 3)
  await until(() => app.evaluate(({ app }) => app.denied.length), 'download cancellation')
  assert.deepEqual(await app.evaluate(({ app }) => app.denied), [true])
  assert.deepEqual((await state()).downloads, [])
  await dialog().getByRole('alert').waitFor()
  await button('Close preview').click()
  await hidden()
  assert.deepEqual(await history(), baseline)
  console.log('Slow navigation stop, failed preview retry and cancelled file downloads passed')

  await open(original)
  const old = await loaded()
  const [before] = await native()
  await execute(before, 'history.pushState(null,"","/different")')
  const next = await until(async () => {
    const p = (await state()).peek
    return p?.url === base + '/different' && p
  }, 'in-page navigation')
  assert.notEqual(old.id, next.id)
  await call(old.id, 'background')
  assert.equal((await state()).peek.id, next.id)
  await execute(original, 'history.replaceState(null,"",location.href)')
  await hidden()
  await destroyed(before)
  await call(next.id, 'new')
  assert.deepEqual(await native(), [original])
  assert.equal((await state()).tabs.length, 1)
  await open(original)
  await loaded()
  await send({ type: 'new' })
  await hidden()
  await page.locator('.home').waitFor()
  await send({ type: 'close', id: (await state()).active })
  await open(original)
  const regular = await loaded()
  await send({ type: 'private' })
  await hidden()
  await page.locator('.private-note').waitFor()
  const privateSource = await visit('/private')
  await open(privateSource)
  await loaded()
  await dialog().locator('.peek-private').waitFor()
  const [privateView] = await native()
  assert.equal(await execute(privateView, 'localStorage.getItem("fixture")'), null)
  await call(regular.id, 'split')
  assert.equal((await state()).tabs.length, 1)
  await send({ type: 'endPrivate' })
  await hidden()
  await destroyed(privateView)
  assert.deepEqual(await native(), [original])
  assert.deepEqual(await history(), baseline)
  console.log(
    'Source navigation and tab changes close the preview, Private views use separate storage and end cleanly',
  )

  await open(original)
  const last = await loaded()
  const [promoted] = await native()
  await app.evaluate(async ({ webContents }, id) => {
    const view = webContents.fromId(id)
    await view.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>resolve(true)))')
    for (const type of ['mouseDown', 'mouseUp'])
      view.sendInputEvent({ type, button: 'left', x: 20, y: 200, clickCount: 1 })
  }, promoted)
  await loaded('/alternate')
  const stack = () =>
    app.evaluate(({ webContents }, id) => {
      const nav = webContents.fromId(id).navigationHistory
      return {
        urls: nav.getAllEntries().map((e) => e.url),
        canGoBack: nav.canGoBack(),
        index: nav.getActiveIndex(),
      }
    }, promoted)
  const trail = await stack()
  assert.deepEqual(trail, { urls: [base + '/preview', base + '/alternate'], canGoBack: true, index: 1 })
  const requests = hits.length
  await app.evaluate(({ app, BrowserWindow }) => {
    const host = BrowserWindow.getAllWindows()[0].contentView
    app.attached = []
    const add = host.addChildView.bind(host)
    host.addChildView = (view, ...args) => {
      app.attached.push(view.webContents?.id)
      return add(view, ...args)
    }
  })
  await shortcut('Enter', ['control'])
  await hidden()
  assert.deepEqual(await native(), [promoted])
  assert.deepEqual(
    await app.evaluate(({ app }) => app.attached),
    [promoted],
    'Keeping the preview should not paint the source in between',
  )
  assert.deepEqual(await stack(), trail)
  assert.equal(hits.length, requests)
  assert.equal((await state()).tabs.length, 2)
  await call(last.id, 'new')
  assert.deepEqual(await history(), { history: [base + '/alternate', base + '/source'], recent: [] })
  await send({ type: 'back' })
  await page.locator('.tab.selected').getByTitle('Local /preview', { exact: true }).waitFor()
  console.log('Only the kept address joined History, native Back survived promotion and the site loaded once')

  await send({ type: 'verticalTabs' })
  await send({ type: 'toggleBookmarkBar' })
  await send({ type: 'split', id: (await state()).tabs[0].id })
  await page.locator('.bookmark-bar').waitFor()
  const pair = (await state()).split
  assert.ok(pair)
  const panes = async () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].contentView.children.map((view) => [
        view.webContents.id,
        view.getBounds(),
      ]),
    )
  const prior = await panes()
  assert.equal(prior.length, 2)
  await open(original, 4)
  await loaded('/alternate')
  const [kept] = await native()
  assert.equal(await page.locator('.bookmark-bar').count(), 0)
  await shortcut('Enter', ['control', 'alt'])
  await hidden()
  const after = await state()
  assert.deepEqual(after.split, pair)
  assert.deepEqual((await panes()).sort(), prior.sort())
  assert.equal(after.tabs.length, 3)
  assert.equal(after.tabs.at(-1).parent, after.active)
  await open(original, 4)
  await loaded('/alternate')
  const [alongside] = await native()
  await shortcut('Enter', ['control', 'shift'])
  await hidden()
  assert.deepEqual(await native(), [original, alongside])
  assert.equal((await state()).tabs.length, 4)
  assert.equal(await execute(original, 'draft.value'), 'keep me')
  assert.equal(await execute(kept, 'document.title'), 'Local /alternate')
  assert.deepEqual(errors, [])
  console.log(
    'Background kept the original split geometry, bookmark bar and sidebar, keyboard split paired the correct source',
  )

  await send({ type: 'panel', panel: 'spaces' })
  await send({ type: 'restoreTabs', enabled: true })
  await send({ type: 'panel', panel: null })
  const saved = await state()
  assert.equal(saved.restoreTabs, true)
  await open(alongside, 2)
  await loaded('/retry')
  const closed = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await closed
  app = undefined
  hits.length = 0
  await start()
  await until(
    async () =>
      (await state()).tabs.filter((t) => !t.parked && !t.loading && t.title.startsWith('Local ')).length ===
      2,
    'restored split',
  )
  const restored = await state()
  assert.equal(restored.restoreError, '')
  assert.equal(restored.peek, undefined)
  assert.deepEqual(
    restored.tabs.map((t) => t.url),
    saved.tabs.map((t) => t.url),
  )
  assert.deepEqual(restored.split, saved.split)
  assert.deepEqual(hits.filter((path) => path !== '/favicon.ico').sort(), ['/alternate', '/source'])
  assert.deepEqual(errors, [])
  console.log(
    'Quitting during preview restored only the saved tabs and made no request for the discarded page',
  )
} catch (error) {
  if (page && !page.isClosed()) console.error((await state().catch(() => ({}))).peek, errors, hits)
  await page?.screenshot({ path: '.tmp/peek-lifecycle-failure.png' }).catch(() => {})
  throw error
} finally {
  await app?.close()
  server.closeAllConnections()
  server.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
