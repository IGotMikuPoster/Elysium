import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { launch as launchIsolated } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/suggest-'))
const app = await launchIsolated(profile)
let page
async function shot(name) {
  await page.waitForTimeout(250)
  await page.screenshot({ path: '.tmp/' + name + '.png' })
}
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const hits = () =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].testRequests.filter((url) => !url.includes('favicon.ico')),
  )
const views = () =>
  app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    return win.contentView.children.flatMap((view) =>
      view.webContents
        ? [{ id: view.webContents.id, bounds: view.getBounds() }]
        : view.children.map((child) => ({
            id: child.webContents.id,
            bounds: child.getBounds(),
            clip: view.getBounds(),
          })),
    )
  })
const shortcut = (keyCode) =>
  app.evaluate(({ webContents }, keyCode) => {
    const wc = webContents.getFocusedWebContents()
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers: ['control'] })
  }, keyCode)
try {
  page = await app.firstWindow({ timeout: 12000 })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ BrowserWindow, session }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.focus()
    win.testRequests = []
    session.fromPartition('persist:sites').protocol.handle('https', (req) => {
      win.testRequests.push(req.url)
      const titles = {
        atlas: 'Atlas of the night sky',
        journal: 'Sky journal',
        studio: 'Night sky · Studio',
        docs: 'Sky maps and guides',
        landing: 'Workspace',
      }
      const title = titles[new URL(req.url).hostname.split('.')[0]] ?? 'Search results'
      return new Response(
        '<title>' +
          title +
          '</title><style>body{background:#1e2544;color:white;font:18px system-ui}</style><h1>' +
          title +
          '</h1><input value="untouched">',
        { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
      )
    })
  })
  const address = page.getByLabel('Address bar', { exact: true })
  const home = page.getByLabel('Search the web', { exact: true })
  const options = page.getByRole('option')
  const go = async (host, title, mode = 'Enter') => {
    await address.fill(host + '.test')
    await address.press(mode)
    await page.getByTitle(title, { exact: true }).waitFor()
  }
  await home.fill('= (22 + 15) * 2')
  await options.filter({ hasText: '74' }).waitFor()
  await home.press('Enter')
  assert.equal(await home.inputValue(), '74')
  await home.fill('2 mi in km')
  await options.filter({ hasText: '3.218688 km' }).waitFor()
  await shot('answer')
  await home.fill('dogs & cats')
  await page.getByTitle('Search a site once').click()
  await options.filter({ hasText: 'YouTube' }).click()
  assert.equal(await home.inputValue(), '!yt dogs & cats')
  assert.deepEqual(await hits(), [])
  await home.press('Enter')
  await page.getByTitle('Search results', { exact: true }).waitFor()
  assert.deepEqual(await hits(), ['https://www.youtube.com/results?search_query=dogs%20%26%20cats'])
  assert.equal((await state()).prefs.engine, 'Google')
  console.log('Home answers, site shortcut, encoded query and no requests while typing passed')
  // Stub clipboard access so no test reads or changes the Windows clipboard.
  await app.evaluate(({ clipboard, BrowserWindow, Menu }) => {
    const win = BrowserWindow.getAllWindows()[0]
    clipboard.writeText = async (value) => {
      win.testCopy = value
    }
    clipboard.readText = async () => 'https://docs.test/'
    Menu.prototype.popup = function () {
      win.testMenu = this
    }
  })
  const originalURL = 'https://landing.test/read?topic=sky&uTm_source=news&gclid=123#view'
  await address.fill(originalURL)
  await address.press('Enter')
  await page.getByTitle('Copy clean link (Ctrl + Shift + C)').click()
  await page.getByText('Copied link without 2 tracking parameters.').waitFor()
  assert.equal(
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].testCopy),
    'https://landing.test/read?topic=sky#view',
  )
  assert.equal(await address.inputValue(), originalURL)
  await address.click({ button: 'right' })
  await state()
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]
      .testMenu.items.find((item) => item.label === 'Paste and open web address')
      .click(),
  )
  await page.getByTitle('Sky maps and guides', { exact: true }).waitFor()
  console.log('Clean copy preserved the live URL, paste-and-open chose the expected page')
  await send({ type: 'bookmark' })
  await go('journal', 'Sky journal')
  await go('atlas', 'Atlas of the night sky')
  await go('studio', 'Night sky · Studio', 'Alt+Enter')
  assert.equal((await state()).tabs.length, 2)
  await go('landing', 'Workspace', 'Alt+Enter')
  const baseline = await views()
  const traffic = await hits()
  await shortcut('L')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Address bar')
  await address.fill('sky')
  await options.filter({ hasText: 'Sky journal' }).waitFor()
  await page.mouse.move(65, 68)
  await shot('suggestions')
  assert.equal(await options.count(), 5)
  assert.deepEqual(await hits(), traffic)
  const [present] = await views()
  const box = await page.locator('.suggestions').boundingBox()
  assert.ok(present.clip)
  assert.equal(present.id, baseline[0].id)
  assert.equal(present.bounds.height, baseline[0].bounds.height)
  assert.equal(present.bounds.y + present.clip.y, baseline[0].bounds.y)
  assert.ok(Math.abs(present.clip.y - box.y - box.height) < 1)
  await address.press('Escape')
  await page.locator('.suggestions').waitFor({ state: 'detached' })
  assert.deepEqual(await views(), baseline)
  assert.equal(await address.inputValue(), 'https://landing.test/')
  await address.fill('sky')
  await page.locator('.suggest-tools button').filter({ hasText: 'bookmarks' }).click()
  assert.equal(await address.inputValue(), '@bookmarks sky')
  assert.equal(await options.count(), 1)
  await options.first().click()
  await page.getByTitle('Sky maps and guides', { exact: true }).waitFor()
  await address.fill('@tabs sky')
  await address.press('ArrowDown')
  await address.press('Enter')
  await page.locator('.tab.selected .tab-select[title="Night sky · Studio"]').waitFor()
  console.log('Native clipping, dismiss, scoped bookmarks, keyboard switching and Alt+Enter passed')
  await address.fill('@history journal')
  await options.filter({ hasText: 'Sky journal' }).waitFor()
  await address.press('Shift+Enter')
  await page.locator('.pane.current').waitFor()
  const two = await views()
  assert.equal(two.length, 2)
  await address.fill('!')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 540))
  await shot('suggestions-compact')
  assert.ok((await views()).every((view) => view.clip))
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 800)
  await address.press('Escape')
  await send({ type: 'panel', panel: 'spaces' })
  await send({ type: 'editSpace', name: 'Testing', icon: 'Code', theme: 'Ocean' })
  await page.locator('.home').waitFor()
  await shortcut('T')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Address bar')
  await address.fill('@tabs personal atlas')
  await options.filter({ hasText: 'Switch · Personal' }).waitFor()
  const beforeSwitch = await hits()
  await address.press('Enter')
  await page.locator('.tab.selected .tab-select[title="Atlas of the night sky"]').waitFor()
  assert.equal((await state()).space, 'personal')
  assert.deepEqual(await hits(), beforeSwitch)
  console.log('New tab focus and cross-Space switch without reload passed')
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  await home.fill('@history')
  await page.getByText('No matching pages here.').waitFor()
  assert.equal(await options.count(), 0)
  await home.press('Enter')
  assert.equal((await state()).tabs[0].url, '')
  await home.fill('@tabs')
  assert.equal(await options.count(), 0)
  await home.fill('!')
  await shot('suggestions-private-compact')
  const bounds = await page.locator('.suggestions').boundingBox()
  assert.ok(bounds.y + bounds.height <= 540)
  assert.equal(await page.locator('footer').isVisible(), false)
  assert.deepEqual(errors, [])
  console.log('History in split view, compact dropdown and private search separation passed')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 600))
    await shot('suggestions-failure').catch(() => {})
  }
  throw error
} finally {
  await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
