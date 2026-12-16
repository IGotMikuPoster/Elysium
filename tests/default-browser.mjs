import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { launch } from './support/launch.mjs'

const profile = await mkdtemp(resolve('.tmp/default-browser-'))
const titles = new Map([
  ['/guide', 'Weekend guide'],
  ['/trails', 'Coastal trails'],
  ['/draft', 'Private draft'],
  ['/tides', 'Tide tables'],
])
const requests = []
const server = createServer((req, res) => {
  const title = titles.get(new URL(req.url, 'http://localhost').pathname)
  if (!title) return res.writeHead(204).end()
  requests.push(req.url)
  res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
  res.end('<!doctype html><title>' + title + '</title><input aria-label="Draft">')
})
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
const origin = 'http://127.0.0.1:' + server.address().port
const first = origin + '/guide?day=1&view=map#north'
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const active = (s) => s.tabs.find((tab) => tab.id === s.active)
const links = (s) => s.tabs.map((tab) => [tab.id, tab.url])

async function loaded(url) {
  const title = titles.get(new URL(url).pathname)
  await page.locator('.tab.selected').getByTitle(title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  const s = await state()
  assert.equal(active(s).url, url)
  assert(!active(s).error)
  return s
}

function openLink(url) {
  return app.evaluate(({ app }, url) => {
    app.emit('second-instance', {}, ['Elysium.exe', '--', url], '', {})
  }, url)
}

function draft(url, write = false) {
  return app.evaluate(
    ({ webContents }, { url, write }) => {
      const contents = webContents.getAllWebContents().find((tab) => tab.getURL() === url)
      return contents.executeJavaScript(
        write
          ? 'document.querySelector("input").value = "not finished"'
          : 'document.querySelector("input").value',
      )
    },
    { url, write },
  )
}

function shortcut(modifier, keyCode) {
  return app.evaluate(
    ({ BrowserWindow, webContents }, { modifier, keyCode }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.focus()
      const target = webContents.getFocusedWebContents() ?? win.webContents
      for (const type of ['keyDown', 'keyUp']) target.sendInputEvent({ type, keyCode, modifiers: [modifier] })
    },
    { modifier, keyCode },
  )
}

try {
  app = await launch(profile, {
    args: [
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--force-device-scale-factor=1',
      '--',
      first,
    ],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  const start = await loaded(first)
  assert.equal(start.space, 'personal')
  assert.deepEqual(links(start), [[start.active, first]])
  await draft(first, true)
  await openLink(origin + '/trails')
  const second = await loaded(origin + '/trails')
  assert.deepEqual(links(second), [...links(start), [second.active, origin + '/trails']])
  assert.equal(await draft(first), 'not finished')
  console.log('The first link opened on startup and a second link kept the original tab and its draft')

  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  await send({ type: 'navigate', value: origin + '/draft' })
  const privateTab = await loaded(origin + '/draft')
  assert.equal(privateTab.space, 'private')
  await draft(origin + '/draft', true)
  for (const invalid of [
    'file:///missing.html',
    'data:text/plain,example',
    'https://',
    'http://[',
    'a search phrase',
  ]) {
    await openLink(invalid)
    const unchanged = await state()
    assert.equal(unchanged.space, 'private')
    assert.equal(unchanged.active, privateTab.active)
    assert.deepEqual(links(unchanged), links(privateTab))
  }
  await openLink(origin + '/tides')
  const back = await loaded(origin + '/tides')
  assert.equal(back.space, start.space)
  assert.deepEqual(links(back), [...links(second), [back.active, origin + '/tides']])
  await send({ type: 'private' })
  const resumed = await loaded(origin + '/draft')
  assert.equal(resumed.active, privateTab.active)
  assert.equal(await draft(origin + '/draft'), 'not finished')
  await send({ type: 'endPrivate' })
  await loaded(origin + '/tides')
  assert.deepEqual(requests, ['/guide?day=1&view=map', '/trails', '/draft', '/tides'])
  console.log(
    'Invalid links did nothing and a valid link opened outside Private without disturbing its draft',
  )

  await send({ type: 'new' })
  await page.locator('.home').waitFor()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 840))
  await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 840)
  await shortcut('alt', 'F')
  const menu = page.getByRole('dialog', { name: 'Browser menu' })
  await menu.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  const button = (name) => settings.getByRole('button', { name, exact: true })
  await button('Get installer').waitFor()
  assert(await button('Check for updates').isEnabled())
  const automatic = settings.getByRole('switch', { name: 'Check automatically' })
  assert(await automatic.isDisabled())
  await button('Close settings').click()
  await settings.waitFor({ state: 'detached' })

  await shortcut('control', 'K')
  const search = page.getByRole('combobox', { name: 'Search commands and pages' })
  await search.fill('default browser')
  await page.getByRole('option', { name: /^Settings/, selected: true }).waitFor()
  await search.press('Enter')
  await button('Get installer').waitFor()
  assert.equal((await state()).panel, 'settings')

  await page.mouse.move(8, 120)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/settings.png', animations: 'disabled', caret: 'hide' })

  // Show the installed layout in this renderer only. Leave the real browser and Windows alone.
  const snapshot = await state()
  assert.equal(snapshot.browser.installed, false)
  await app.evaluate(({ BrowserWindow }, snapshot) => {
    const browser = { ...snapshot.browser, installed: true, auto: true, http: false, https: false }
    BrowserWindow.getAllWindows()[0].webContents.send('state', { ...snapshot, browser })
  }, snapshot)
  await button('Make default').waitFor()
  assert(await automatic.isEnabled())
  assert(await automatic.isChecked())
  await page.screenshot({ path: '.tmp/settings-installed.png', animations: 'disabled', caret: 'hide' })
  assert.equal((await state()).browser.installed, false)

  const showNotice = (phase) =>
    app.evaluate(
      ({ BrowserWindow }, { snapshot, phase }) => {
        const browser = {
          ...snapshot.browser,
          installed: true,
          auto: true,
          phase,
          latest: '1.0.0',
          size: 120000000,
          received: 60000000,
        }
        BrowserWindow.getAllWindows()[0].webContents.send('state', { ...snapshot, browser, panel: 'update' })
      },
      { snapshot, phase },
    )
  await showNotice('available')
  const notice = page.locator('.update-notice')
  await notice.getByRole('button', { name: 'Install and restart' }).waitFor()
  assert(await notice.getByRole('button', { name: 'Later' }).evaluate((el) => el === document.activeElement))
  await page.screenshot({ path: '.tmp/update-available.png', animations: 'disabled', caret: 'hide' })
  await showNotice('downloading')
  const progress = notice.getByRole('progressbar')
  await progress.waitFor()
  assert.equal(await progress.evaluate((el) => el.position), 0.5)
  await showNotice('available')
  await notice.getByRole('button', { name: 'Later' }).click()
  await notice.waitFor({ state: 'detached' })
  assert.equal((await state()).panel, null)
  assert.deepEqual(errors, [])
  console.log(
    'Settings opened from Alt+F and Ctrl+K. Checked source and installed layouts without calling Windows or GitHub',
  )
} finally {
  if (app) await app.close()
  server.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 5 })
}
