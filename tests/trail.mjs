import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

// Serve all addresses locally, including the sites with recognizable icons.
// The same URL occurs twice, on opposite sides of the current entry.
const community = { title: 'Astrophotography community', url: 'https://www.reddit.com/r/astrophotography/' }
const pages = [
  { title: 'Dark sky map of Hawaiʻi', url: 'https://nightfall.test/maps/hawaii' },
  community,
  { title: 'How to photograph star trails', url: 'https://www.youtube.com/watch?v=star-trails' },
  { title: 'Perseid meteor shower calendar', url: 'https://observe.test/calendar/perseids' },
  { title: 'Nightfall · Exposure calculator', url: 'https://github.com/nightfall/exposure' },
  { title: 'Stargazing · Late night mix', url: 'https://open.spotify.com/playlist/stargazing' },
  community,
  { title: 'Live from the observatory', url: 'https://www.twitch.tv/observatory' },
]
const urls = pages.map((item) => item.url)
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/trail-'))
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const hits = () => app.evaluate(({ app }) => app.visits)
const dialog = () => page.getByRole('dialog', { name: 'Tab history', exact: true })
const closed = () => dialog().waitFor({ state: 'detached' })
const field = () => dialog().getByLabel('Search tab history', { exact: true })
const back = () => page.getByTitle('Back (Alt + Left)', { exact: true })
const forward = () => page.getByTitle('Forward (Alt + Right)', { exact: true })
const row = (index) => dialog().locator('.trail-row[data-index="' + index + '"]')
const selectedRow = (index) =>
  dialog()
    .locator('.trail-row[aria-selected="true"][data-index="' + index + '"]')
    .waitFor()
const results = () =>
  dialog()
    .getByRole('option')
    .evaluateAll((rows) => rows.map((el) => Number(el.dataset.index)))
const native = (id) =>
  app.evaluate(({ webContents }, id) => {
    const wc = webContents.fromId(id)
    const history = wc.navigationHistory
    return { urls: history.getAllEntries().map((entry) => entry.url), index: history.getActiveIndex() }
  }, id)
async function size(width, height) {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [width, height],
  )
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
}
async function shortcut(keyCode, modifiers) {
  await app.evaluate(
    ({ BrowserWindow, webContents }, { keyCode, modifiers }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.focus()
      const wc = webContents.getFocusedWebContents() ?? win.webContents
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers })
    },
    { keyCode, modifiers },
  )
}
async function shot(name) {
  await page.mouse.move(712, 120)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/trail' + name + '.png', animations: 'disabled', caret: 'hide' })
}
async function fit() {
  await page.waitForFunction(() => {
    const el = document.querySelector('.trail-panel')
    const bounds = el.getBoundingClientRect()
    const chosen = el.querySelector('[aria-selected="true"]').getBoundingClientRect()
    const list = el.querySelector('.trail-scroll').getBoundingClientRect()
    return (
      bounds.left >= 0 &&
      bounds.top >= 0 &&
      bounds.right <= innerWidth &&
      bounds.bottom <= innerHeight &&
      el.scrollWidth <= el.clientWidth + 1 &&
      el.scrollHeight <= el.clientHeight + 1 &&
      chosen.top >= list.top - 1 &&
      chosen.bottom <= list.bottom + 1
    )
  })
}
async function ready(index) {
  await page.locator('.tab.selected').getByTitle(pages[index].title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  const data = await state()
  const current = data.tabs.find((item) => item.id === data.active)
  assert.equal(current.url, urls[index])
  assert.equal(current.error, undefined)
  return data.active
}
async function open(direction, current, selected = current) {
  if (direction === 'all') await shortcut('H', ['control', 'alt'])
  else await (direction === 'back' ? back() : forward()).click({ button: 'right' })
  await dialog().waitFor()
  await selectedRow(selected)
  const { trail } = await state()
  assert.equal(trail.direction, direction)
  assert.equal(trail.current, current)
  assert.equal(trail.total, pages.length)
  assert.deepEqual(
    trail.entries.map((item) => item.url),
    urls,
  )
  assert.deepEqual(
    await results(),
    pages.map((_, i) => i),
  )
  assert.equal(await row(current).getAttribute('aria-current'), 'page')
}
async function branch(target, index, gesture, sourceId, sourceContents) {
  const before = await hits()
  const initial = await state()
  await gesture()
  await closed()
  const source = initial.active
  assert.equal(source, sourceId)
  // A restored title can appear in the strip before the new renderer commits.
  // Wait for that specific branch to finish before checking its native stack.
  let child
  const deadline = Date.now() + 6500
  do {
    child = await app.evaluate(
      ({ webContents }, { sourceContents, url }) =>
        webContents
          .getAllWebContents()
          .find((wc) => wc.id !== sourceContents && wc.getURL() === url && !wc.isLoading())?.id,
      { sourceContents, url: urls[index] },
    )
    if (child) break
    await delay(25)
  } while (Date.now() < deadline)
  assert.ok(child, 'The ' + target + ' branch should finish loading')
  const after = await state()
  assert.equal(after.tabs.length, initial.tabs.length + 1)
  const added = after.tabs.find((item) => !initial.tabs.some((t) => t.id === item.id))
  assert.equal(added.parent, source)
  assert.equal(added.url, urls[index])
  assert.equal(after.active, target === 'background' ? source : added.id)
  if (target === 'split') assert.deepEqual(after.split.ids, [source, added.id])
  else assert.deepEqual(after.split, initial.split)
  assert.deepEqual((await hits()).slice(before.length), [urls[index]])
  assert.deepEqual(await native(child), { urls: urls.slice(0, index + 1), index })
  if (index === 3) {
    const value = await app.evaluate(
      ({ webContents }, id) =>
        webContents.fromId(id).executeJavaScript('document.querySelector("input").value'),
      child,
    )
    assert.equal(value, '')
  }
  if (target === 'new') {
    await ready(index)
    await back().click()
    await ready(index - 1)
    assert.deepEqual(await native(child), { urls: urls.slice(0, index + 1), index: index - 1 })
    await forward().click()
    await ready(index)
  }
  await send({ type: 'close', id: added.id })
  assert.equal(await ready(3), source)
  assert.deepEqual(await native(sourceContents), { urls, index: 3 })
  assert.equal((await state()).split, null)
}

try {
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, session }, pages) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.visits = []
    session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
      if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
      app.visits.push(url)
      const fixture = pages.find((item) => item.url === url)
      if (!fixture) return new Response('Unexpected page', { status: 404 })
      return new Response(
        '<title>' + fixture.title + '</title><h1>' + fixture.title + '</h1><input id="draft">',
        { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
      )
    })
  }, pages)
  await size(1280, 820)
  const source = (await state()).active
  for (const [index, url] of urls.entries()) {
    await send({ type: 'navigate', value: url })
    assert.equal(await ready(index), source)
  }
  const wc = await app.evaluate(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.id,
  )
  assert.deepEqual(await native(wc), { urls, index: 7 })
  assert.deepEqual(await hits(), urls)
  await open('back', 7, 6)
  await row(3).click()
  await closed()
  assert.equal(await ready(3), source)
  assert.deepEqual(await native(wc), { urls, index: 3 })
  const afterJump = await hits()
  await open('forward', 3, 4)
  await fit()
  await shot('')
  await size(800, 540)
  await fit()
  await shot('-small')
  await field().press('ArrowDown')
  await selectedRow(5)
  await field().press('ArrowUp')
  await selectedRow(4)
  await field().press('End')
  await selectedRow(7)
  await field().press('Home')
  await selectedRow(0)
  await dialog().getByRole('button', { name: 'Branch to new tab', exact: true }).focus()
  await shortcut('F', ['control'])
  await dialog().locator('input:focus').waitFor()
  await field().fill('no match here')
  await dialog().locator('.trail-empty').waitFor()
  assert.deepEqual(await results(), [])
  await field().press('Enter')
  await field().press('Escape')
  assert.equal(await field().inputValue(), '')
  assert.equal((await results()).length, pages.length)
  await field().press('Escape')
  await closed()
  assert.deepEqual(await hits(), afterJump)
  assert.deepEqual(await native(wc), { urls, index: 3 })
  console.log(
    'Back and Forward menus, direct jump, preserved forward entries, keyboard selection and compact layout passed',
  )

  await size(1280, 820)
  await back().hover()
  await page.mouse.down()
  try {
    await dialog().waitFor()
  } finally {
    await page.mouse.up()
  }
  await selectedRow(2)
  await field().press('Escape')
  await closed()
  assert.deepEqual(await native(wc), { urls, index: 3 })
  await open('all', 3)
  await field().fill('COMMUNITY')
  assert.deepEqual(await results(), [1, 6])
  await selectedRow(1)
  await field().press('ArrowDown')
  await selectedRow(6)
  await field().press('Enter')
  await closed()
  await ready(6)
  assert.deepEqual(await native(wc), { urls, index: 6 })
  await open('back', 6, 5)
  await row(1).click()
  await closed()
  // Both visits have the same title and address. Wait for Chromium's index
  // to identify the destination unambiguously.
  const deadline = Date.now() + 6500
  while (
    Date.now() < deadline &&
    !(await app.evaluate(({ webContents }, id) => {
      const source = webContents.fromId(id)
      return source.navigationHistory.getActiveIndex() === 1 && !source.isLoading()
    }, wc))
  )
    await delay(25)
  await ready(1)
  assert.deepEqual(await native(wc), { urls, index: 1 })
  await open('forward', 1, 2)
  await field().fill('observe.test/calendar/perseids')
  assert.deepEqual(await results(), [3])
  await field().press('Enter')
  await closed()
  await ready(3)
  assert.deepEqual(await native(wc), { urls, index: 3 })
  console.log(
    'Long press, Ctrl+Alt+H, title and path search and repeated URLs at distinct native indices passed',
  )

  await app.evaluate(
    ({ webContents }, id) =>
      webContents.fromId(id).executeJavaScript('document.querySelector("input").value="unfinished"'),
    wc,
  )
  await open('all', 3)
  await branch('new', 4, () => row(4).click({ modifiers: ['Alt'] }), source, wc)
  await open('all', 3)
  await branch(
    'new',
    3,
    () => dialog().getByRole('button', { name: 'Branch to new tab', exact: true }).click(),
    source,
    wc,
  )
  await open('all', 3)
  await branch('background', 2, () => row(2).click({ modifiers: ['Control'] }), source, wc)
  await open('all', 3)
  await branch('background', 6, () => row(6).click({ button: 'middle' }), source, wc)
  await open('all', 3)
  await branch('split', 5, () => row(5).click({ modifiers: ['Shift'] }), source, wc)
  await open('all', 3)
  await field().press('Home')
  await selectedRow(0)
  await branch(
    'split',
    0,
    () => dialog().getByRole('button', { name: 'Open in split view', exact: true }).click(),
    source,
    wc,
  )
  for (const [target, index, select, key] of [
    ['new', 7, 'End', 'Alt+Enter'],
    ['background', 2, 'ArrowUp', 'Control+Enter'],
    ['split', 4, 'ArrowDown', 'Shift+Enter'],
  ]) {
    await open('all', 3)
    await field().press(select)
    await selectedRow(index)
    await branch(target, index, () => field().press(key), source, wc)
  }
  assert.equal(
    await app.evaluate(
      ({ webContents }, id) =>
        webContents.fromId(id).executeJavaScript('document.querySelector("input").value'),
      wc,
    ),
    'unfinished',
  )
  assert.deepEqual(errors, [])
  console.log(
    'Active, background, middle-click and split branches fetched one page each, kept earlier entries and preserved the original draft',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1250), errors)
    await shot('-failure').catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
