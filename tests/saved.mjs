import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

const reading = [
  { title: 'The art of mapmaking', url: 'https://folio.test/maps' },
  { title: 'Mountain journals', url: 'https://library.test/journals' },
]
const design = [
  { title: 'Type specimens', url: 'https://type.test/specimens' },
  { title: 'Poster collection', url: 'https://archive.test/posters' },
  { title: 'Gradient studies', url: 'https://palette.test/studies' },
]
const music = [
  { title: 'Late night jazz', url: 'https://radio.test/jazz' },
  { title: 'Piano sketches', url: 'https://tracks.test/piano' },
]
const trip = [
  { title: 'Kyoto city guide', url: 'https://kyoto.test/guide' },
  { title: 'Kamo River cycling route', url: 'https://routes.test/kamo' },
  { title: 'Arashiyama trail map', url: 'https://trails.test/arashiyama' },
  { title: 'Nishiki Market', url: 'https://markets.test/nishiki' },
  { title: 'Tea houses of Gion', url: 'https://teahouses.test/gion' },
  { title: 'Trains to Osaka', url: 'https://rail.test/timetable' },
]
const draft = { title: 'Packing list', url: 'https://notes.test/packing' }
const library = [...reading, ...design, ...music, ...trip]
const name = 'Kyoto field notes'
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/saved-'))
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const visits = () => app.evaluate(({ app }) => app.fixtureVisits)
const dialog = (name) => page.getByRole('dialog', { name, exact: true })
const panel = () => dialog('Saved sessions')
const button = (name) => panel().getByRole('button', { name, exact: true })
const selected = (name) => panel().getByRole('button', { name, exact: true, pressed: true })
const space = (name) => page.getByRole('button', { name: 'Spaces · ' + name })
const search = () => panel().getByLabel('Search saved sessions', { exact: true })

async function open() {
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(
    ({ app, BrowserWindow, session }, fixtures) => {
      BrowserWindow.getAllWindows()[0].focus()
      app.fixtureVisits = []
      session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
        if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
        app.fixtureVisits.push(url)
        const fixture = fixtures.find((site) => site.url === url)
        if (!fixture) return new Response(null, { status: 404 })
        return new Response(
          '<!doctype html><title>' + fixture.title + '</title><h1>' + fixture.title + '</h1><input>',
          {
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
          },
        )
      })
    },
    [...library, draft],
  )
}

async function quit() {
  const closed = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await closed
  app = undefined
}

async function visit(site, target) {
  await send({ type: 'navigate', value: site.url, target })
  await page.locator('.tab.selected').getByTitle(site.title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  return (await state()).active
}

async function createSpace(name, icon, theme) {
  await send({ type: 'panel', panel: 'spaces' })
  await send({ type: 'editSpace', name, icon, theme })
  await space(name).waitFor()
  await page.locator('.home').waitFor()
}

async function show() {
  await app.evaluate(({ webContents }) => {
    const wc = webContents.getFocusedWebContents()
    for (const type of ['keyDown', 'keyUp'])
      wc.sendInputEvent({ type, keyCode: 'O', modifiers: ['control', 'shift'] })
  })
  await panel().waitFor()
}

async function submit(editor, name) {
  await editor.getByRole('button', { name, exact: true }).click()
  await editor.waitFor({ state: 'detached' })
}

async function save(name, sites) {
  await show()
  await button('Save current Space').click()
  const editor = dialog('Save session')
  await editor.getByLabel('Session name', { exact: true }).fill(name)
  for (const site of sites) {
    await editor.getByRole('checkbox', { name: 'Select ' + site.title, exact: true, checked: true }).waitFor()
  }
  if (sites === trip) {
    await shot('saved-dialog', 1440, 900, editor)
    await shot('saved-dialog-small', 800, 540, editor)
  }
  await submit(editor, 'Save session')
  await selected(name).waitFor()
}

async function quickSave(name, sites) {
  for (const [index, site] of sites.entries()) await visit(site, index ? 'new' : undefined)
  await save(name, sites)
  await button('Close saved sessions').click()
  await panel().waitFor({ state: 'detached' })
}

async function arrangeTrip() {
  const [guide, river, trail, market, tea, rail] = trip
  const pin = await visit(guide)
  await send({ type: 'pin', id: pin })
  // Each new tab opens from the previous one, giving the canvas a real branch to remap.
  const route = await visit(river, 'new')
  const map = await visit(trail, 'new')
  const lunch = await visit(market, 'new')
  const cafe = await visit(tea, 'new')
  const train = await visit(rail, 'new')
  await send({ type: 'mute', id: train })
  await send({ type: 'panel', panel: 'groups' })
  const group = (request) =>
    page.evaluate(
      async (request) => window.elysium.tabGroups((await window.elysium.state()).space, request),
      request,
    )
  const routes = await group({ type: 'create', ids: [route, map], name: 'Routes', color: 'Teal' })
  const food = await group({ type: 'create', ids: [lunch, cafe], name: 'Food', color: 'Coral' })
  assert.ok(routes.group && food.group)
  await group({ type: 'toggle', id: food.group })
  await send({ type: 'panel', panel: 'tabs' })
  await send({ type: 'position', id: pin, x: 114, y: 140 })
  await send({ type: 'panel', panel: null })
  await send({ type: 'select', id: route })
  await send({ type: 'split', id: train })
  await send({ type: 'ratio', value: 0.62 })
  await page.locator('.pane.current').waitFor()
  const before = await state()
  assert.equal(before.active, train)
  assert.deepEqual(before.split, { ids: [route, train], ratio: 0.62 })
  assert.ok(before.tabGroups.find((item) => item.id === food.group).collapsed)
  assert.ok(before.tabs.some((item) => item.parent === route))
  assert.ok(before.tabs.some((item) => item.id === pin && item.pinned && item.position))
  assert.ok(before.tabs.some((item) => item.id === train && item.muted))
  return before
}

// Restoring in a new Space gives tabs and groups new IDs. Match the structure by unique URL and group name.
function layout({ active, tabs, tabGroups, split }) {
  const urlOf = (id) => tabs.find((tab) => tab.id === id)?.url
  return {
    active: urlOf(active),
    split: { urls: split.ids.map(urlOf), ratio: split.ratio },
    groups: tabGroups.map(({ name, color, collapsed }) => ({ name, color, collapsed })),
    tabs: tabs.map(({ url, title, pinned, muted, parent, group, position }) => ({
      url,
      title,
      pinned,
      muted,
      position,
      parent: urlOf(parent),
      group: tabGroups.find((item) => item.id === group)?.name,
    })),
  }
}

async function shot(name, width, height, surface = panel()) {
  await app.evaluate(
    ({ BrowserWindow }, { width, height }) => BrowserWindow.getAllWindows()[0].setContentSize(width, height),
    { width, height },
  )
  await page.waitForFunction(({ width, height }) => innerWidth === width && innerHeight === height, {
    width,
    height,
  })
  await page.mouse.move(35, 72)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  assert.ok(await surface.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await page.screenshot({ path: '.tmp/' + name + '.png', animations: 'disabled', caret: 'hide' })
}

// A parked tab has a title in the chrome before a native view has ever loaded it.
async function nativeViews(expected) {
  const end = Date.now() + 7500
  let views
  do {
    views = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]
        .contentView.children.map((view) => ({
          url: view.webContents.getURL(),
          muted: view.webContents.isAudioMuted(),
          loading: view.webContents.isLoading(),
          x: view.getBounds().x,
        }))
        .sort((a, b) => a.x - b.x),
    )
    if (
      views.length === expected.length &&
      views.every((view, i) => view.url === expected[i] && !view.loading)
    )
      return views
    await delay(30)
  } while (Date.now() < end)
  assert.fail('Expected visible pages ' + expected.join(', ') + ', got ' + JSON.stringify(views))
}

const draftValue = (write) =>
  app.evaluate(async ({ BrowserWindow }, write) => {
    const wc = BrowserWindow.getAllWindows()[0].contentView.children[0].webContents
    const value = await wc.executeJavaScript(
      write
        ? 'document.querySelector("input").value = "Still editing"'
        : 'document.querySelector("input").value',
    )
    return { id: wc.id, value }
  }, write)

try {
  await open()
  assert.equal((await state()).restoreTabs, false)
  await quickSave('Reading queue', reading)
  await createSpace('Studio', 'Code', 'Ocean')
  await quickSave('Studio references', design)
  await createSpace('Music', 'Music', 'Rose')
  await quickSave('Weekend playlists', music)
  await createSpace('Travel', 'Travel', 'Midnight')
  const before = await arrangeTrip()
  await save('Spring itinerary', trip)
  await button('Rename session').click()
  const rename = dialog('Rename session')
  await rename.getByLabel('Session name', { exact: true }).fill(name)
  await submit(rename, 'Save changes')
  await selected(name).waitFor()
  assert.equal(await button('Spring itinerary').count(), 0)
  await button('Close saved sessions').click()
  await panel().waitFor({ state: 'detached' })
  await show()
  await selected(name).waitFor()
  await shot('saved', 1440, 900)
  await shot('saved-small', 800, 540)
  assert.deepEqual((await visits()).sort(), library.map((site) => site.url).sort())
  await button('Close saved sessions').click()
  await send({ type: 'chooseSpace', space: 'personal' })
  await space('Personal').waitFor()
  await quit()

  assert.equal(existsSync(join(profile, 'tabs.session')), false)
  const folder = join(profile, 'saved-sessions')
  const files = await readdir(folder)
  assert.equal(files.length, 4)
  for (const file of files) {
    assert.match(file, /^[a-f0-9-]{36}\.session$/)
    const bytes = await readFile(join(folder, file))
    assert.ok(bytes.length > 0)
    for (const text of [name, ...library.map((site) => site.url)]) assert.equal(bytes.includes(text), false)
  }
  console.log('Saved four protected sessions and renamed one with startup restore off')

  await open()
  assert.equal((await state()).restoreTabs, false)
  assert.deepEqual(await visits(), [])
  await visit(draft)
  const originalSpace = (await state()).space
  const draftBefore = await draftValue(true)
  await page.getByTitle('Menu', { exact: true }).click()
  await page.locator('.menu').getByText('Saved sessions').click()
  await panel().waitFor()
  for (const label of ['Reading queue', 'Studio references', 'Weekend playlists', name])
    await button(label).waitFor()
  await button('Reading queue').click()
  await button('Open ' + reading[0].title).waitFor()
  await page.keyboard.press('Control+f')
  await page.locator('[aria-label="Search saved sessions"]:focus').waitFor()
  await search().fill('STUDIO REFERENCES')
  await selected('Studio references').waitFor()
  await button('Open ' + design[0].title).waitFor()
  await search().fill('trails.test')
  await button('Reading queue').waitFor({ state: 'hidden' })
  await button(name).click()
  await selected(name).waitFor()
  await page.keyboard.press('Escape')
  await button('Reading queue').waitFor()
  assert.equal(await search().inputValue(), '')
  for (const site of trip) await button('Open ' + site.title).waitFor()
  assert.deepEqual(await visits(), [draft.url])
  console.log('Searched and previewed the library after restart without loading any saved page')

  await button('Restore in new Space').click()
  const restore = dialog('Restore in new Space')
  await restore.getByLabel('Space name', { exact: true }).fill('Travel')
  assert.ok(await restore.getByRole('button', { name: 'Restore session' }).isDisabled())
  await restore.getByLabel('Space name', { exact: true }).fill('Kyoto')
  await submit(restore, 'Restore session')
  await panel().waitFor({ state: 'detached' })
  await space('Kyoto').waitFor()
  const expected = layout(before)
  const views = await nativeViews(expected.split.urls)
  assert.deepEqual(
    views.map((view) => view.muted),
    [false, true],
  )
  const restored = await state()
  assert.notEqual(restored.space, originalSpace)
  assert.equal(restored.spaces.find((item) => item.id === restored.space).icon, 'Travel')
  assert.equal(restored.prefs.theme, 'Midnight')
  assert.deepEqual(layout(restored), expected)
  assert.deepEqual(
    restored.tabs.filter((item) => !item.parked).map((item) => item.url),
    expected.split.urls,
  )
  assert.deepEqual((await visits()).sort(), [draft.url, ...expected.split.urls].sort())

  const pin = restored.tabs.find((item) => item.pinned)
  await send({ type: 'select', id: pin.id })
  await nativeViews([pin.url])
  assert.deepEqual((await visits()).sort(), [draft.url, ...expected.split.urls, pin.url].sort())
  await send({ type: 'chooseSpace', space: originalSpace })
  await nativeViews([draft.url])
  assert.deepEqual(await draftValue(false), draftBefore)
  assert.deepEqual(errors, [])
  await quit()
  console.log('Restored the original layout, loaded only visible tabs and kept the existing draft intact')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1200), errors)
    await page.screenshot({ path: '.tmp/saved-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
