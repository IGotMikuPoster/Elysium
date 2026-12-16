import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/bookmark-bar-lifecycle-'))
const settings = join(profile, 'preferences.json')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const call = ({ space, active }, req) =>
  page.evaluate(({ space, active, req }) => window.elysium.bookmarkBar(space, active, req), {
    space,
    active,
    req,
  })
const saved = async () => JSON.parse(await readFile(settings, 'utf8'))
const button = (name) => page.getByRole('button', { name, exact: true })
const gone = (area) => area.waitFor({ state: 'detached' })
const bar = () => page.locator('.bookmark-bar')
const flyout = () => page.locator('.bookmark-flyout')
const link = (host) => bar().locator('.bar-link[data-url="https://' + host + '.test/"]')
const selected = async (host) => {
  await page
    .locator('.tab.selected')
    .getByTitle(host + '.test', { exact: true })
    .waitFor()
  await gone(page.locator('.tab.selected .spin'))
}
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
const toggle = () => shortcut('B', ['control', 'shift'])
const quick = () => shortcut('D', ['control', 'shift'])
const visit = async (host) => {
  await send({ type: 'navigate', value: 'https://' + host + '.test/' })
  await selected(host)
}
const context = async (el) => {
  await app.evaluate(({ app }) => {
    app.menu = undefined
  })
  await el.click({ button: 'right' })
  return app.evaluate(({ app }) => app.menu.items.map((i) => i.label))
}
const choose = (label) =>
  app.evaluate(({ app }, label) => app.menu.items.find((i) => i.label === label).click(), label)
const draft = (code) =>
  app.evaluate(
    ({ webContents }, code) =>
      webContents
        .getAllWebContents()
        .find((w) => w.getURL() === 'https://draft.test/')
        .executeJavaScript(code),
    code,
  )
const views = () =>
  app.evaluate(({ BrowserWindow }) => {
    function read(view, parent) {
      const bounds = view.getBounds()
      return {
        id: view.webContents.id,
        x: bounds.x + (parent?.x ?? 0),
        y: bounds.y + (parent?.y ?? 0),
        width: bounds.width,
        height: bounds.height,
        clip: parent?.y,
      }
    }
    return BrowserWindow.getAllWindows()[0]
      .contentView.children.flatMap((view) =>
        view.webContents ? [read(view)] : view.children.map((c) => read(c, view.getBounds())),
      )
      .sort((a, b) => a.x - b.x)
  })
async function verify(top, count) {
  const windowSize = await page.evaluate(() => [innerWidth, innerHeight])
  const entries = await views()
  assert.equal(entries.length, count)
  for (const rect of entries) {
    assert.equal(rect.y, top)
    assert.equal(rect.height + rect.y, windowSize[1])
  }
  assert.equal(entries.at(-1).x + entries.at(-1).width, windowSize[0])
  if (count === 2) assert.equal(entries[0].x + entries[0].width + 12, entries[1].x)
  return entries
}

try {
  const atlas = {
    title: 'Maps',
    url: 'https://atlas.test/',
    favorite: true,
    note: 'Preserve',
    folder: ['Places'],
  }
  await writeFile(settings, JSON.stringify({ bookmarks: [atlas], bookmarkBar: 'legacy' }))
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, session, BrowserWindow, Menu }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.focus()
    win.setContentSize(1001, 690)
    Menu.prototype.popup = function () {
      app.menu = this
    }
    const serve = (s) =>
      s.protocol.handle(
        'https',
        ({ url }) =>
          new Response('<title>' + new URL(url).hostname + '</title><input id="draft">', {
            headers: { 'content-type': 'text/html' },
          }),
      )
    serve(session.fromPartition('persist:sites'))
    app.on('session-created', serve)
  })
  assert.equal((await state()).prefs.bookmarkBar, 'off')
  const home = page.getByLabel('Search the web', { exact: true })
  await home.fill('word in progress')
  await shortcut('B', ['alt', 'shift'])
  await flyout().waitFor()
  await button('Close bookmark menu').click()
  await gone(flyout())
  await gone(bar())
  assert.equal(await home.inputValue(), 'word in progress')
  await button('Customize').click()
  const picker = page.getByRole('combobox', { name: 'Bookmarks bar', exact: true })
  await picker.selectOption('home')
  await page.waitForFunction(() => document.querySelector('[aria-label="Bookmarks bar"]').value === 'home')
  await button('Close panel').click()
  await link('atlas').waitFor()
  assert.equal((await saved()).bookmarkBar, 'home')
  assert.equal((await bar().boundingBox()).height, 34)
  await visit('draft')
  await gone(bar())
  await verify(92, 1)
  await draft('document.querySelector("input").value="unfinished"')
  await quick()
  assert.equal((await state()).bar, undefined)
  await toggle()
  await link('draft').waitFor()
  assert.equal((await saved()).bookmarkBar, 'always')
  const [original] = await verify(126, 1)
  assert.equal((await state()).bar.favorite, true)
  await bar().locator('.bar-favorite').click()
  await gone(link('draft'))
  assert.equal((await state()).starred, true)
  assert.ok((await saved()).bookmarks.find((item) => item.url === 'https://draft.test/' && !item.favorite))
  await quick()
  await link('draft').waitFor()
  assert.ok((await context(link('atlas'))).includes('Move to front'))
  await choose('Move to front')
  await page.waitForFunction(() => document.querySelector('.bar-link')?.dataset.url === 'https://atlas.test/')
  assert.deepEqual((await saved()).bookmarks[0], atlas)
  await context(link('atlas'))
  await choose('Remove from favorites')
  await gone(link('atlas'))
  await shortcut('B', ['control'])
  await page.locator('.bookmarks-panel').waitFor()
  await page.locator('.bm-undo').click()
  await button('Close bookmarks').click()
  await link('atlas').waitFor()
  assert.deepEqual((await saved()).bookmarks[0], atlas)
  await context(bar().locator('.bar-all'))
  await choose('Hide bookmarks bar')
  await gone(bar())
  await shortcut('K', ['control'])
  const commands = page.getByLabel('Search commands and pages')
  await commands.fill('show bookmarks bar')
  await commands.press('Enter')
  await link('draft').waitFor()
  console.log('New tab mode, retained search, quick favorite, context menu, library Undo and palette passed')

  await send({ type: 'verticalTabs' })
  await page.locator('.tab-rail').waitFor()
  const [single] = await verify(126, 1)
  assert.equal(single.id, original.id)
  assert.ok(single.x >= 200)
  await link('atlas').click({ modifiers: ['Shift'] })
  await page.locator('.pane.current').waitFor()
  await page.waitForFunction(() => document.querySelector('.address input').value === 'https://atlas.test/')
  await gone(page.locator('.tab.selected .spin'))
  const pair = await verify(164, 2)
  assert.equal(pair[0].id, original.id)
  assert.equal(pair[0].x, single.x)
  await shortcut('F', ['control'])
  await page.locator('.find').waitFor()
  await verify(206, 2)
  await shortcut('Escape')
  await gone(page.locator('.find'))
  const address = page.getByLabel('Address bar', { exact: true })
  await address.fill('!')
  const suggestions = page.locator('.suggestions.at-top')
  await suggestions.waitFor()
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
  const box = await suggestions.boundingBox()
  const clipped = await verify(164, 2)
  for (const item of clipped) assert.ok(Math.abs(item.clip - box.y - box.height) < 1)
  await address.press('Escape')
  await gone(suggestions)
  await shortcut('F11')
  await page.locator('.app[data-fullscreen]').waitFor()
  await gone(bar())
  await verify(0, 1)
  await shortcut('Escape')
  await page.locator('.pane.current').waitFor()
  await link('atlas').waitFor()
  assert.deepEqual(await views(), pair)
  await bar().locator('.bar-all').click()
  await flyout().waitFor()
  assert.deepEqual(await views(), [])
  await button('Close bookmark menu').click()
  await page.locator('.pane.current').waitFor()
  assert.deepEqual(await views(), pair)
  assert.equal(await draft('document.querySelector("input").value'), 'unfinished')
  console.log(
    'Exact native bar geometry, vertical tabs, split, Find, suggestions, full screen and live form passed',
  )

  const regular = await state()
  const originalSettings = await readFile(settings, 'utf8')
  for (const req of [
    { type: 'mode', mode: 'invalid' },
    { type: 'favorite', url: 'https://unknown.test/', value: true },
    { type: 'open', url: 'https://unknown.test/', target: 'new' },
    { type: 'open', url: atlas.url, target: 'unknown' },
    { type: 'reorder', url: atlas.url, to: 'https://unknown.test/' },
  ])
    assert.ok((await call(regular, req)).error)
  await rename(settings, settings + '.original')
  await mkdir(settings)
  try {
    assert.ok((await call(regular, { type: 'mode', mode: 'off' })).error)
    assert.ok((await call(regular, { type: 'favorite', url: atlas.url, value: false })).error)
    assert.deepEqual((await state()).bar, regular.bar)
  } finally {
    await rmdir(settings)
    await rename(settings + '.original', settings)
  }
  await context(link('atlas'))
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  const temporary = await state()
  assert.equal(temporary.bar.count, 0)
  assert.equal(await bar().locator('.bar-link').count(), 0)
  assert.ok((await call(regular, { type: 'mode', mode: 'off' })).error)
  assert.ok((await call(temporary, { type: 'open', url: atlas.url, target: 'new' })).error)
  await choose('Hide bookmarks bar')
  assert.equal((await state()).prefs.bookmarkBar, 'always')
  await visit('temporary')
  await quick()
  await link('temporary').waitFor()
  await toggle()
  await gone(bar())
  await send({ type: 'endPrivate' })
  await link('atlas').waitFor()
  assert.deepEqual((await state()).bar, regular.bar)
  assert.deepEqual(await views(), pair)
  assert.equal(await readFile(settings, 'utf8'), originalSettings)
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.equal((await state()).bar.count, 0)
  assert.deepEqual(errors, [])
  console.log(
    'Invalid requests, blocked writes, stale menus, Private settings, empty library and fresh re-entry passed',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1000), errors)
    await page.screenshot({ path: '.tmp/bookmark-bar-lifecycle-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
