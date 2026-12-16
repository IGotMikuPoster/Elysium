import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

// These synthetic pages are served in process. DNS stays disabled in the disposable profile.
const fixtures = [
  { title: 'Pocket planetarium', url: 'https://github.com/topics/planetarium' },
  { title: 'North ridge trailhead', url: 'https://atlas.test/north-ridge' },
  { title: 'Moonrise hiking trails', url: 'https://atlas.test/moonrise', long: true },
  { title: 'Summit overlook', url: 'https://atlas.test/overlook' },
  { title: 'Perseids in 4K', url: 'https://www.youtube.com/watch?v=meteors' },
  { title: 'Best spots to see the Perseids', url: 'https://www.reddit.com/r/astrophotography/' },
  { title: 'Soundtracks for stargazing', url: 'https://open.spotify.com/playlist/stars' },
  { title: 'Friday packing list', url: 'https://notes.test/packing-list', edit: true },
  { title: 'Cloud cover forecast', url: 'https://forecast.test/observatory' },
  { title: 'Tonight’s sky', url: 'https://observatory.test/star-chart' },
]
const [code, before, atlas, after, movie, photo, music, draft, forecast, sky] = fixtures
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/memory-'))
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const requests = () => app.evaluate(({ app }) => app.visited)
const panel = () => page.getByRole('dialog', { name: 'Memory saver', exact: true })
const button = (name) => page.getByRole('button', { name, exact: true })
const search = () => panel().getByLabel('Search tabs', { exact: true })
const timer = () => panel().getByLabel('Automatic sleep', { exact: true })
const status = (site, value) =>
  panel().locator('.memory-row[data-id="' + site.id + '"][data-status="' + value + '"]')
const nativeId = (site) =>
  app.evaluate(
    ({ webContents }, url) => webContents.getAllWebContents().find((w) => w.getURL() === url)?.id,
    site.url,
  )
const nativeHistory = (id) =>
  app.evaluate(({ webContents }, id) => {
    const history = webContents.fromId(id).navigationHistory
    return { urls: history.getAllEntries().map((entry) => entry.url), index: history.getActiveIndex() }
  }, id)

async function open() {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, session }, pages) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.visited = []
    session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
      if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
      app.visited.push(url)
      const fixture = pages.find((site) => site.url === url)
      if (!fixture) return new Response(null, { status: 404 })
      return new Response(
        '<!doctype html><title>' +
          fixture.title +
          '</title>' +
          (fixture.long ? '<body style="height:3000px">' : '') +
          '<h1>' +
          fixture.title +
          '</h1>' +
          (fixture.edit ? '<textarea></textarea>' : ''),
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

async function memory() {
  await shortcut('U', ['control', 'shift'])
  await panel().waitFor()
  await panel().locator('.memory-usage').waitFor()
  assert.match(await panel().locator('.memory-usage').innerText(), /\d MiB across Elysium/)
}

async function closeMemory() {
  await button('Close memory saver').click()
  await panel().waitFor({ state: 'detached' })
}

async function visits() {
  const history = page.locator('.history-panel')
  await send({ type: 'panel', panel: 'history' })
  await history.waitFor()
  const { history: entries } = await state()
  await send({ type: 'panel', panel: null })
  await history.waitFor({ state: 'detached' })
  return entries
}

async function loaded(site) {
  await page.locator('.tab.selected').getByTitle(site.title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
}

async function visit(site, minutesAgo, target = 'new') {
  // Give the panel a range of realistic idle durations while automatic sleep is off.
  await app.evaluate(({ app }, age) => {
    app.realNow ??= Date.now
    Date.now = () => app.realNow() - age * 60_000
  }, minutesAgo)
  await send({ type: 'navigate', value: site.url, target: target === 'current' ? undefined : target })
  await loaded(site)
}

async function arrangeTabs() {
  try {
    await visit(code, 92, 'current')
    await visit(before, 78)
    await visit(atlas, 71, 'current')
    await visit(after, 68, 'current')
    await send({ type: 'back' })
    await loaded(atlas)
    await app.evaluate(
      ({ webContents }, id) => webContents.fromId(id).executeJavaScript('window.scrollTo(0, 480)'),
      await nativeId(atlas),
    )
    await visit(movie, 59)
    await visit(photo, 43)
    await visit(music, 26)
    await visit(draft, 12)
    await app.evaluate(
      ({ webContents }, id) =>
        webContents.fromId(id).executeJavaScript(`
          const draft = document.querySelector('textarea')
          draft.value = 'Tripod and batteries'
          draft.dispatchEvent(new Event('input', { bubbles: true }))
        `),
      await nativeId(draft),
    )
    await visit(forecast, 4)
    await visit(sky, 0, 'split')
  } finally {
    await app.evaluate(({ app }) => {
      Date.now = app.realNow
    })
  }
  const { tabs } = await state()
  for (const site of [code, atlas, movie, photo, music, draft, forecast, sky]) {
    site.id = tabs.find((tab) => tab.url === site.url).id
    site.native = await nativeId(site)
    assert.ok(site.native)
  }
  await send({ type: 'pin', id: code.id })
  await send({ type: 'mute', id: atlas.id })
}

async function shot(name, width, height) {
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
  assert.ok(await panel().evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await page.screenshot({ path: '.tmp/' + name + '.png', animations: 'disabled', caret: 'hide' })
}

async function checkSleeping(sites) {
  for (const site of sites) await status(site, 'sleeping').waitFor()
  const { tabs } = await state()
  for (const site of sites) {
    assert.ok(tabs.find((tab) => tab.id === site.id && tab.url === site.url)?.parked)
    assert.equal(await app.evaluate(({ webContents }, id) => !!webContents.fromId(id), site.native), false)
  }
}

async function enableTimer(minutes) {
  await timer().selectOption(String(minutes))
  const confirm = button('Enable automatic sleep')
  await confirm.click()
  await confirm.waitFor({ state: 'hidden' })
  assert.equal(await timer().inputValue(), String(minutes))
}

async function menuAction(site, label) {
  await page.locator('.tab').getByTitle(site.title, { exact: true }).click({ button: 'right' })
  await state() // Let the tab's context-menu command reach the main process first.
  return app.evaluate(({ app }, label) => {
    const items = app.tabMenu.items.filter((item) => item.visible)
    app.tabMenu = undefined
    const keep = items.find((item) => item.label === 'Keep awake')
    const sleep = items.find((item) => item.label === 'Sleep tab…')
    const options = { kept: keep.checked, canSleep: sleep.enabled }
    const action = items.find((item) => item.label === label)
    if (!action?.enabled) throw Error('Missing or disabled menu action ' + label)
    action.click()
    return options
  }, label)
}

async function contextMenu() {
  // Capture Electron's real menu and invoke its actions in this isolated test process.
  await app.evaluate(({ app, Menu }) => {
    Menu.prototype.popup = function () {
      app.tabMenu = this
    }
  })
  await send({ type: 'navigate', value: before.url })
  await loaded(before)
  const site = { ...before, id: (await state()).active, native: await nativeId(before) }
  await send({ type: 'new' })
  await page.locator('.home').waitFor()
  const eligible = { kept: false, canSleep: true }
  assert.deepEqual(await menuAction(site, 'Keep awake'), eligible)
  assert.deepEqual(await menuAction(site, 'Keep awake'), { kept: true, canSleep: false })
  assert.deepEqual(await menuAction(site, 'Sleep tab…'), eligible)
  const confirm = button('Confirm sleep')
  await confirm.waitFor()

  // A background navigation must not transfer a pending confirmation to a different page.
  const next = { ...site, ...after }
  await app.evaluate(({ webContents }, { native, url }) => webContents.fromId(native).loadURL(url), next)
  await page.locator('.tab').getByTitle(next.title, { exact: true }).waitFor()
  await confirm.click()
  await confirm.waitFor({ state: 'hidden' })
  await status(next, 'ready').waitFor()
  assert.equal(await nativeId(next), site.native)
  await closeMemory()

  assert.deepEqual(await menuAction(next, 'Sleep tab…'), eligible)
  await confirm.click()
  await checkSleeping([next])
}

try {
  await open()
  assert.equal(await page.evaluate(() => window.elysium.memoryUsage()), null)
  await arrangeTabs()
  const original = await nativeHistory(atlas.native)
  assert.deepEqual(original, { urls: [before.url, atlas.url, after.url], index: 1 })
  const initialRequests = await requests()
  const initialVisits = await visits()
  assert.ok(initialVisits.some((entry) => entry.url === atlas.url))

  await memory()
  assert.equal(await timer().inputValue(), '0')
  for (const [site, value] of [
    [code, 'pinned'],
    [draft, 'edited'],
    [forecast, 'split'],
    [sky, 'current'],
    [atlas, 'ready'],
  ]) {
    await status(site, value).waitFor()
  }
  const keep = button('Keep awake ' + music.title)
  await keep.click()
  await status(music, 'kept').waitFor()
  assert.equal(await keep.getAttribute('aria-pressed'), 'true')
  await button('Protected').click()
  assert.equal(await panel().locator('.memory-row').count(), 5)
  await page.keyboard.press('Escape')
  await button('Sleep ' + atlas.title).click()
  await button('Cancel').click()
  await status(atlas, 'ready').waitFor()
  assert.equal(await nativeId(atlas), atlas.native)
  await button('Sleep ' + atlas.title).click()
  await button('Confirm sleep').click()
  await checkSleeping([atlas])
  await closeMemory()
  await memory()
  await shot('memory', 1440, 900)
  await shot('memory-small', 800, 540)

  // Music is eligible now, but outside the bulk action's search results.
  await keep.click()
  await status(music, 'ready').waitFor()
  await shortcut('F', ['control'])
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Search tabs')
  await search().fill('perseids')
  assert.equal(await panel().locator('.memory-row').count(), 2)
  await button('Sleep ready tabs').click()
  await button('Confirm sleep').click()
  await button('Confirm sleep').waitFor({ state: 'hidden' })
  await search().press('Escape')
  await checkSleeping([atlas, movie, photo])
  await status(music, 'ready').waitFor()
  await keep.click()
  await status(music, 'kept').waitFor()
  assert.deepEqual(await requests(), initialRequests)
  for (const site of [code, music, draft, forecast, sky]) assert.equal(await nativeId(site), site.native)
  assert.equal(
    await app.evaluate(
      ({ webContents }, id) =>
        webContents.fromId(id).executeJavaScript("document.querySelector('textarea').value"),
      draft.native,
    ),
    'Tripod and batteries',
  )
  assert.deepEqual((await state()).split.ids, [forecast.id, sky.id])
  assert.equal((await state()).active, sky.id)
  await closeMemory()
  console.log('Protected tabs, edited draft, keep awake, cancel, single and filtered sleep passed')

  await send({ type: 'verticalTabs' })
  const rail = page.locator('.tab-rail')
  await rail.getByLabel('Filter tabs', { exact: true }).fill('is:sleeping')
  assert.equal(await rail.locator('.tab').count(), 3)
  for (const site of [atlas, movie, photo]) await rail.getByTitle(site.title, { exact: true }).waitFor()
  await send({ type: 'verticalTabs' })
  await rail.waitFor({ state: 'detached' })
  await memory()
  await button('Sleeping').click()
  await button('Wake ' + atlas.title).click()
  await loaded(atlas)
  const restored = (await state()).tabs.find((tab) => tab.id === atlas.id)
  assert.equal(restored.parked, false)
  assert.equal(restored.muted, true)
  const replacement = await nativeId(atlas)
  assert.notEqual(replacement, atlas.native)
  assert.deepEqual(await nativeHistory(replacement), original)
  assert.deepEqual(await requests(), [...initialRequests, atlas.url])
  assert.deepEqual(await visits(), initialVisits)
  assert.equal(
    await app.evaluate(
      ({ webContents }, id) => webContents.fromId(id).executeJavaScript('window.scrollY'),
      replacement,
    ),
    480,
  )
  for (const [type, site] of [
    ['back', before],
    ['forward', atlas],
    ['forward', after],
  ]) {
    await send({ type })
    await loaded(site)
  }
  console.log('Native tab release, sleeping filter, one reload, scroll position and both histories passed')

  await memory()
  await timer().selectOption('15')
  await button('Cancel').click()
  assert.equal(await timer().inputValue(), '0')
  await enableTimer(15)
  await closeMemory()
  await send({ type: 'panel', panel: 'spaces' })
  await send({ type: 'editSpace', id: 'personal', name: 'Travel', icon: 'Travel', theme: 'Ocean' })
  await send({ type: 'panel', panel: 'spaces' })
  await send({ type: 'editSpace', name: 'Studio', icon: 'Code', theme: 'Ocean' })
  await page.locator('.home').waitFor()
  assert.notEqual((await state()).space, 'personal')
  await memory()
  assert.equal(await timer().inputValue(), '0')
  const stale = await page.evaluate(() => window.elysium.memory('personal', { type: 'timer', minutes: 60 }))
  assert.ok(stale.error)
  await closeMemory()
  const catalog = () => readFile(join(profile, 'spaces.json'), 'utf8')
  const saved = await catalog()
  const personal = JSON.parse(saved).spaces.find((item) => item.id === 'personal')
  assert.equal(personal.name, 'Travel')
  assert.equal(personal.sleepMinutes, 15)
  for (const first of [true, false]) {
    await send({ type: 'private' })
    await page.locator('.private-note').waitFor()
    await memory()
    assert.equal(await timer().inputValue(), '0')
    if (first) await enableTimer(30)
    await closeMemory()
    await send({ type: 'endPrivate' })
    await page.locator('.private-note').waitFor({ state: 'detached' })
    assert.equal(await catalog(), saved)
  }
  await send({ type: 'chooseSpace', space: 'personal' })
  await memory()
  assert.equal(await timer().inputValue(), '15')
  await quit()
  await open()
  await memory()
  assert.equal((await state()).space, 'personal')
  assert.equal(await timer().inputValue(), '15')
  await timer().selectOption('0')
  await closeMemory()
  await memory()
  assert.equal(await timer().inputValue(), '0')
  await closeMemory()
  console.log('Timer cancellation, Space edits, isolation, Private reset and restart passed')
  await contextMenu()
  await quit()
  assert.deepEqual(errors, [])
  console.log('Native Keep awake toggle, stale confirmation and tab menu sleep passed')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1250), errors)
    await page.screenshot({ path: '.tmp/memory-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
