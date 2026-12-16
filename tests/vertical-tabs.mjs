import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

// All links resolve to local fixtures in the disposable profile. Familiar hostnames
// exercise Elysium's bundled site icons without fetching anything from the web.
const fixtures = [
  { title: 'Field notebook', url: 'https://github.com/topics/field-notes' },
  { title: 'Base camp', url: 'https://discord.com/app' },
  { title: 'Trail mix', url: 'https://open.spotify.com/' },
  { title: 'Perseid meteor shower', url: 'https://observatory.test/meteor-calendar' },
  { title: 'Aurora time-lapse', url: 'https://www.youtube.com/results?search_query=aurora' },
  { title: 'Star charts', url: 'https://github.com/topics/star-charts' },
  { title: 'Alpine trail maps', url: 'https://atlas.test/alpine' },
  { title: 'Wildflower guide', url: 'https://www.reddit.com/r/wildflowers/' },
  { title: 'Sounds of the forest', url: 'https://www.youtube.com/results?search_query=forest' },
]
const [notebook, camp, mix, meteors, aurora, charts, trails, flowers, forest] = fixtures
const pins = [notebook, camp, mix]
const night = [meteors, aurora, charts]
const field = [trails, flowers]
const defaults = { vertical: false, side: 'left', compact: false, width: 260 }
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/vertical-tabs-'))
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const savedLayout = async () =>
  JSON.parse(await readFile(join(profile, 'preferences.json'), 'utf8')).tabLayout
const visits = () => app.evaluate(({ app }) => app.fixtureVisits)
const rail = () => page.locator('.tab-rail')
const compact = () => page.locator('.tab-rail.compact')
const filter = () => rail().getByLabel('Filter tabs', { exact: true })
const toggle = (orientation) =>
  page.getByTitle('Use ' + orientation + ' tabs (Ctrl + Alt + V)', { exact: true })
const chip = (title) => rail().getByTitle(title, { exact: true })
const tab = (site) =>
  rail()
    .locator('.tab-select')
    .and(rail().getByTitle(site.title, { exact: true }))
const row = (site) =>
  rail()
    .locator('.tab')
    .filter({ has: page.getByTitle(site.title, { exact: true }) })
const pageFor = (snapshot, site) => snapshot.tabs.find((item) => item.url === site.url)
const selected = async (site) => {
  await row(site).and(page.locator('.selected')).waitFor()
  const snapshot = await state()
  assert.equal(snapshot.active, pageFor(snapshot, site).id)
}

async function focusFilter() {
  await shortcut('A', ['control', 'shift'])
  await filter().waitFor()
  await page.waitForFunction(() => document.activeElement === document.querySelector('.tab-rail input'))
}

async function open() {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, session }, pages) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.fixtureVisits = []
    session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
      if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
      app.fixtureVisits.push(url)
      const fixture = pages.find((item) => item.url === url)
      if (!fixture) return new Response(null, { status: 404 })
      return new Response(
        '<!doctype html><title>' +
          fixture.title +
          '</title><h1>' +
          fixture.title +
          '</h1><input placeholder="Field notes">',
        {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        },
      )
    })
  }, fixtures)
}

async function quit() {
  const closed = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await closed
  app = undefined
}

async function shortcut(keyCode, modifiers) {
  await app.evaluate(
    ({ webContents }, { keyCode, modifiers }) => {
      const wc = webContents.getFocusedWebContents()
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers })
    },
    { keyCode, modifiers },
  )
}

async function newTab() {
  await page.getByTitle('New tab (Ctrl + T)', { exact: true }).click()
  await page.locator('.home').waitFor()
}

async function arrangeTabs() {
  for (const fixture of fixtures) {
    if (fixture !== notebook) await newTab()
    const address = page.getByLabel('Address bar', { exact: true })
    await address.fill(fixture.url)
    await address.press('Enter')
    await page.locator('.tab.selected').getByTitle(fixture.title, { exact: true }).waitFor()
    await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  }
  const initial = await state()
  const id = (site) => pageFor(initial, site).id
  for (const site of pins) await send({ type: 'pin', id: id(site) })
  await send({ type: 'mute', id: id(forest) })
  await send({ type: 'panel', panel: 'groups' })
  await page.locator('.groups-panel').waitFor()
  for (const [name, color, sites] of [
    ['Night sky', 'Violet', night],
    ['Fieldwork', 'Teal', field],
  ]) {
    const result = await page.evaluate(({ space, request }) => window.elysium.tabGroups(space, request), {
      space: initial.space,
      request: { type: 'create', name, color, ids: sites.map(id) },
    })
    assert.ok(result.group, result.error)
  }
  await page.getByTitle('Close tab groups', { exact: true }).click()
  await page.locator('.groups-panel').waitFor({ state: 'detached' })
  await newTab()
  await page.locator('.home').click({ position: { x: 12, y: 12 } })
}

async function shot(name) {
  await page.mouse.move(60, 73)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(280)
  await page.screenshot({ path: '.tmp/' + name + '.png' })
}

try {
  await open()
  assert.deepEqual((await state()).prefs.tabLayout, defaults)
  await toggle('vertical').waitFor()
  assert.equal(await rail().count(), 0)
  await arrangeTabs()
  const regular = await state()
  const layout = { ...defaults, vertical: true }
  await shortcut('V', ['control', 'alt'])
  await rail().waitFor()
  await toggle('horizontal').waitFor()
  assert.deepEqual((await state()).prefs.tabLayout, layout)
  assert.equal(await page.locator('.tabstrip').count(), 1)
  assert.equal(await rail().locator('.tab').count(), regular.tabs.length)
  assert.equal(await rail().locator('.tab.pinned').count(), pins.length)
  assert.equal(await rail().locator('.group-chip').count(), 2)
  assert.equal(await rail().locator('.tab.selected').count(), 1)
  assert.equal((await state()).active, regular.active)
  await shot('vertical-tabs')

  // Shortening the window must keep the active row in view, even without a tab change.
  const height = await page.evaluate(() => innerHeight)
  const setHeight = (value) =>
    app.evaluate(({ BrowserWindow }, h) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.setContentSize(win.getContentSize()[0], h)
    }, value)
  await setHeight(540)
  await page.waitForFunction(() => {
    const list = document.querySelector('.rail-frame .tabstrip')
    const row = list.querySelector('.tab.selected').getBoundingClientRect()
    const frame = list.getBoundingClientRect()
    return innerHeight === 540 && list.scrollTop > 0 && row.bottom <= frame.bottom && row.top >= frame.top
  })
  await setHeight(height)
  await page.waitForFunction((h) => innerHeight === h, height)

  await tab(camp).click()
  await selected(camp)
  await tab(trails).click()
  await selected(trails)
  await focusFilter()
  await chip('Filter by status').click()
  await rail()
    .getByRole('button', { name: /^Muted/ })
    .click()
  await tab(trails).waitFor({ state: 'hidden' })
  assert.equal((await filter().inputValue()).trim(), 'is:muted')
  assert.equal(await rail().locator('.tab').count(), 1)
  await tab(forest).waitFor()
  assert.equal((await state()).active, pageFor(regular, trails).id)
  await chip('Clear tab filter').click()
  await selected(trails)
  await row(forest).getByTitle('Unmute tab', { exact: true }).click()
  await row(forest).getByTitle('Unmute tab', { exact: true }).waitFor({ state: 'hidden' })
  assert.equal(pageFor(await state(), forest).muted, false)
  assert.equal((await state()).active, pageFor(regular, trails).id)
  console.log('Vertical selection, status filtering and mute controls preserved the active tab')

  await chip('Collapse Night sky').click()
  await chip('Expand Night sky').waitFor()
  await tab(meteors).waitFor({ state: 'hidden' })
  await filter().fill('observatory.test')
  await tab(meteors).waitFor()
  await tab(aurora).waitFor({ state: 'hidden' })
  await filter().press('Escape')
  assert.equal(await filter().inputValue(), '')
  await tab(meteors).waitFor({ state: 'hidden' })
  await filter().fill('Night sky')
  for (const site of night) await tab(site).waitFor()
  await tab(trails).waitFor({ state: 'hidden' })
  assert.equal((await state()).tabGroups[0].collapsed, true)
  await filter().press('ArrowDown')
  await filter().press('Enter')
  await selected(aurora)
  assert.equal(await filter().inputValue(), '')
  await chip('Expand Night sky').click()
  await tab(meteors).waitFor()
  await tab(charts).waitFor()
  console.log(
    'A collapsed group remained searchable by hostname and name, with Escape and keyboard activation',
  )

  await row(forest).dragTo(chip('Collapse Fieldwork'))
  await page.waitForFunction(async (url) => {
    const snapshot = await window.elysium.state()
    return (
      snapshot.tabs.find((item) => item.url === url)?.group ===
      snapshot.tabGroups.find((group) => group.name === 'Fieldwork')?.id
    )
  }, forest.url)
  assert.equal((await state()).active, pageFor(regular, aurora).id)
  await chip('Collapse Fieldwork').click()
  await tab(forest).waitFor({ state: 'hidden' })
  await chip('Expand Fieldwork').click()
  await tab(forest).waitFor()
  await newTab()
  assert.equal((await state()).tabs.length, regular.tabs.length + 1)
  await rail().locator('.tab.selected').getByTitle('Close tab', { exact: true }).click()
  await page.waitForFunction(
    (count) => document.querySelectorAll('.tab-rail .tab').length === count,
    regular.tabs.length,
  )
  assert.equal((await state()).active, regular.active)
  assert.deepEqual(
    await visits(),
    fixtures.map((site) => site.url),
  )
  console.log(
    'Vertical drag into a group, group toggles and creating and closing tabs passed without reloading pages',
  )

  await chip('Collapse sidebar').click()
  await compact().waitFor()
  await tab(notebook).click()
  await selected(notebook)
  await focusFilter()
  assert.equal((await state()).prefs.tabLayout.compact, false)
  await shortcut('B', ['control', 'alt'])
  await compact().waitFor()
  await shortcut('B', ['control', 'alt'])
  await filter().waitFor()
  await toggle('horizontal').click()
  await rail().waitFor({ state: 'detached' })
  await shortcut('A', ['control', 'shift'])
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Search tab groups')
  await page.getByTitle('Close tab groups', { exact: true }).click()
  await toggle('vertical').click()
  await selected(notebook)
  await filter().fill('meteor')
  await shortcut('N', ['control', 'shift'])
  await page.locator('.private-note').waitFor()
  assert.equal(await rail().count(), 1)
  assert.equal(await filter().inputValue(), '')
  assert.equal(await rail().locator('.tab').count(), 1)
  assert.equal(await rail().locator('.group-chip').count(), 0)
  assert.deepEqual((await state()).prefs.tabLayout, layout)
  await chip('Move sidebar right').click()
  await chip('Move sidebar left').waitFor()
  await chip('Collapse sidebar').click()
  await compact().waitFor()
  assert.deepEqual((await state()).prefs.tabLayout, { ...layout, side: 'right', compact: true })
  assert.deepEqual(await savedLayout(), layout)
  await send({ type: 'endPrivate' })
  await selected(notebook)
  assert.deepEqual((await state()).prefs.tabLayout, layout)
  assert.equal(await filter().inputValue(), '')
  assert.deepEqual(
    await visits(),
    fixtures.map((site) => site.url),
  )
  console.log('Compact selection, layout toggles and Private state isolation passed')

  await chip('Move sidebar right').click()
  await chip('Move sidebar left').waitFor()
  await chip('Collapse sidebar').click()
  await compact().waitFor()
  const expected = { ...layout, side: 'right', compact: true }
  await quit()
  assert.deepEqual(await savedLayout(), expected)
  await open()
  await compact().waitFor()
  assert.deepEqual((await state()).prefs.tabLayout, expected)
  assert.equal(await rail().locator('.tab').count(), 1)
  await chip('Expand sidebar').click()
  await filter().waitFor()
  await chip('Move sidebar left').waitFor()
  await shortcut('V', ['control', 'alt'])
  await rail().waitFor({ state: 'detached' })
  await toggle('vertical').waitFor()
  assert.equal(await page.locator('.tabstrip').count(), 1)
  assert.equal((await state()).prefs.tabLayout.vertical, false)
  await page.getByRole('button', { name: 'Customize', exact: true }).click()
  const chooser = page.getByLabel('Tab layout', { exact: true })
  await chooser.selectOption({ label: 'Vertical left' })
  await page.getByTitle('Close panel', { exact: true }).click()
  await filter().waitFor()
  assert.deepEqual((await state()).prefs.tabLayout, layout)
  assert.deepEqual(await savedLayout(), layout)
  assert.deepEqual(errors, [])
  console.log(
    'Vertical side and compact preference persisted independently of tab restore, and Customize switched layouts',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1200), errors)
    await shot('vertical-tabs-failure').catch(() => {})
  }
  throw error
} finally {
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
