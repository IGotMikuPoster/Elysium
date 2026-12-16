import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

// Both site partitions serve these pages in process. DNS is disabled in this disposable profile.
const fixtures = [
  { title: 'The northern lights in real time', url: 'https://www.youtube.com/watch?v=aurora' },
  { title: 'Dark sky forecast', url: 'https://weather.atlas.test/forecast' },
  { title: 'Milky Way photography tips', url: 'https://www.reddit.com/r/astrophotography/' },
  { title: 'Aurora viewing spots', url: 'https://atlas.test/aurora' },
  { title: 'Night drive playlist', url: 'https://open.spotify.com/playlist/night-drive' },
  { title: 'Open source star maps', url: 'https://github.com/topics/star-maps' },
  { title: 'Café stops along the fjord', url: 'https://atlas.test/fjord-guide' },
]
const [movie, forecast, photo, spots, music, code, cafe] = fixtures
const yesterday = [forecast, photo, spots]
const today = [movie, music, code, cafe, movie]
const studioPage = { title: 'Studio sketches', url: 'https://studio.test/sketches' }
const privatePage = { title: 'Private itinerary', url: 'https://private.test/itinerary' }
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/history-'))
const saved = (space = 'personal') => join(profile, 'history-' + space + '.bin')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const requests = () => app.evaluate(({ app }) => app.visited)
const panel = () => page.locator('.history-panel')
const rows = () => panel().locator('.history-row')
const row = (site) => rows().filter({ hasText: site.title })
const button = (name) => page.getByRole('button', { name, exact: true })
const search = () => panel().getByLabel('Search history', { exact: true })
const keep = () => panel().getByLabel('Keep history', { exact: true })
const address = () => page.getByLabel('Address bar', { exact: true })

async function open() {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(6500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(
    ({ app, BrowserWindow, session }, pages) => {
      BrowserWindow.getAllWindows()[0].focus()
      app.visited = []
      function serve(partition) {
        partition.protocol.handle('https', ({ url }) => {
          if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
          app.visited.push(url)
          const fixture = pages.find((item) => item.url === url)
          if (!fixture) return new Response(null, { status: 404 })
          return new Response(
            '<!doctype html><title>' + fixture.title + '</title><h1>' + fixture.title + '</h1>',
            {
              headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
            },
          )
        })
      }
      serve(session.fromPartition('persist:sites'))
      app.on('session-created', serve)
    },
    [...fixtures, studioPage, privatePage],
  )
}

async function quit() {
  const closed = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await closed
  app = undefined
}

async function visit(site) {
  await address().fill(site.url)
  await address().press('Enter')
  await page.locator('.tab.selected').getByTitle(site.title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
}

// Only the isolated main process uses a fixture clock during these visits.
// The calendar boundaries are local, including on days with a DST change.
async function twoDays() {
  const times = await app.evaluate(({ app }) => {
    app.realNow = Date.now
    const now = Date.now()
    const start = new Date(now).setHours(0, 0, 0, 0)
    const prior = new Date(start)
    prior.setDate(prior.getDate() - 1)
    const evening = [18, 19, 21].map((h, i) => prior.setHours(h, 12 + i * 7))
    const morning = [0.13, 0.27, 0.5, 0.74, 0.96].map((f) => start + Math.floor((now - start) * f))
    return [...evening, ...morning]
  })
  try {
    for (const [i, site] of [...yesterday, ...today].entries()) {
      await app.evaluate((_electron, time) => {
        Date.now = () => time
      }, times[i])
      await visit(site)
    }
  } finally {
    await app.evaluate(({ app }) => {
      Date.now = app.realNow
    })
  }
}

async function shortcut(keyCode) {
  await app.evaluate(({ webContents }, keyCode) => {
    const wc = webContents.getFocusedWebContents()
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers: ['control'] })
  }, keyCode)
}

async function history() {
  await shortcut('H')
  await panel().waitFor()
}

async function closeHistory() {
  await panel().getByTitle('Close history', { exact: true }).click()
  await panel().waitFor({ state: 'detached' })
}

async function retention(days) {
  await keep().selectOption(String(days))
  const confirm = button(days ? 'Save history' : 'Use session only')
  await confirm.click()
  await confirm.waitFor({ state: 'hidden' })
  assert.equal((await state()).historyDays, days)
  assert.equal(await keep().inputValue(), String(days))
}

async function clear(label) {
  await button(label).click()
  await button('Clear this Space').click()
  await rows().first().waitFor({ state: 'hidden' })
  assert.deepEqual((await state()).history, [])
}

async function shot(name) {
  await page.mouse.move(35, 72)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(240)
  await page.screenshot({ path: '.tmp/' + name + '.png' })
}

try {
  await open()
  await visit(photo)
  await visit(music)
  await history()
  assert.equal((await state()).historyDays, 0)
  await row(photo).getByTitle('Open in new tab').click()
  await page.locator('.tab.selected').getByTitle(photo.title, { exact: true }).waitFor()
  assert.equal((await state()).tabs.length, 2)
  await history()
  await search().fill('playlist')
  await search().press('ArrowDown')
  await search().press('Shift+Enter')
  await page.locator('.pane.current').waitFor()
  await page.locator('.tab.selected').getByTitle(music.title, { exact: true }).waitFor()
  const split = await state()
  assert.equal(split.tabs.length, 3)
  assert.deepEqual(
    split.split.ids,
    split.tabs.slice(1).map((tab) => tab.id),
  )
  await send({ type: 'unsplit' })
  await history()
  await clear('Clear session list')
  await closeHistory()
  await visit(photo)
  await quit()
  assert.equal(existsSync(saved()), false)
  await open()
  await history()
  assert.deepEqual((await state()).history, [])
  await closeHistory()
  console.log('New tab, keyboard split and session-only reset after restart passed')

  await twoDays()
  await history()
  await row(movie).waitFor()
  const personal = (await state()).history
  assert.equal(personal.length, fixtures.length)
  assert.equal(personal[0].url, movie.url)
  assert.equal(personal[0].count, 2)
  for (const site of fixtures) await row(site).waitFor()
  await row(spots).getByTitle('Filter by this site').click()
  await row(forecast).waitFor({ state: 'hidden' })
  assert.equal(await rows().count(), 2)
  await row(cafe).waitFor()
  await panel().getByTitle('All sites', { exact: true }).click()
  await row(forecast).waitFor()
  await shortcut('F')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Search history')
  await search().fill('ATLAS cafe')
  await row(spots).waitFor({ state: 'hidden' })
  await row(cafe).waitFor()
  assert.equal(await rows().count(), 1)
  await search().press('Escape')
  await row(spots).waitFor()
  const range = panel().getByLabel('Time range', { exact: true })
  await range.selectOption('yesterday')
  await row(movie).waitFor({ state: 'hidden' })
  assert.equal(await rows().count(), yesterday.length)
  await panel().getByLabel('Select all matching entries').check()
  await button('Remove selected').click()
  await page.locator('.history-confirm').getByRole('button', { name: 'Remove selected' }).click()
  await row(forecast).waitFor({ state: 'hidden' })
  assert.deepEqual(
    (await state()).history,
    personal.filter((entry) => !yesterday.some((item) => item.url === entry.url)),
  )
  await button('Undo').waitFor()
  await shortcut('Z')
  await row(forecast).waitFor()
  assert.deepEqual((await state()).history, personal)
  await range.selectOption('today')
  await row(movie).waitFor()
  assert.equal(await rows().count(), today.length - 1)
  await row(movie).getByTitle('2 visits').waitFor()
  await range.selectOption('all')
  await row(movie).waitFor()
  assert.deepEqual(
    await requests(),
    [...yesterday, ...today].map((item) => item.url),
  )
  assert.equal(existsSync(saved()), false)
  await keep().selectOption('30')
  await button('Save history').waitFor()
  await page.keyboard.press('Escape')
  await button('Save history').waitFor({ state: 'hidden' })
  assert.equal((await state()).historyDays, 0)
  assert.equal(existsSync(saved()), false)
  await retention(30)
  await shot('history')
  await closeHistory()
  console.log('Repeat visits, exact host, accent-insensitive search, dates and opt-in passed')

  await send({ type: 'panel', panel: 'spaces' })
  await send({ type: 'editSpace', name: 'Studio', icon: 'Code', theme: 'Ocean' })
  await page.locator('.home').waitFor()
  const studio = (await state()).space
  assert.notEqual(studio, 'personal')
  await visit(studioPage)
  await history()
  assert.deepEqual(
    (await state()).history.map((item) => item.url),
    [studioPage.url],
  )
  assert.equal((await state()).historyDays, 0)
  await retention(7)
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  await visit(privatePage)
  await history()
  assert.deepEqual((await state()).history, [])
  assert.equal(await rows().count(), 0)
  if (await keep().count()) assert.equal(await keep().isEnabled(), false)
  const stale = await page.evaluate(() => window.elysium.history('personal', { type: 'clear' }))
  assert.ok(stale.error)
  await send({ type: 'endPrivate' })
  await send({ type: 'chooseSpace', space: 'personal' })
  await history()
  assert.deepEqual((await state()).history, personal)
  await quit()
  assert.equal(existsSync(saved('private')), false)
  for (const file of [saved(), saved(studio)]) {
    const data = await readFile(file)
    assert.ok(data.length > 0)
    for (const site of [...fixtures, studioPage, privatePage]) {
      assert.equal(data.includes(site.url), false)
      assert.equal(data.includes(site.title), false)
    }
  }
  console.log('Private exclusion and separate protected lists for two regular Spaces passed')

  await open()
  await address().fill('@history star maps')
  await page.getByRole('option').filter({ hasText: code.title }).waitFor()
  await address().press('Escape')
  await history()
  assert.deepEqual((await state()).history, personal)
  assert.equal((await state()).historyDays, 30)
  assert.deepEqual(await requests(), [])
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 540))
  await page.waitForFunction(() => innerWidth === 800 && innerHeight === 540)
  await shot('history-compact')
  assert.equal(await panel().evaluate((panel) => panel.scrollWidth <= panel.clientWidth + 1), true)
  await row(movie).getByTitle('Remove from history').click()
  await row(movie).waitFor({ state: 'hidden' })
  assert.equal((await state()).history.length, personal.length - 1)
  await button('Undo').click()
  await row(movie).waitFor()
  assert.deepEqual((await state()).history, personal)
  await row(code).getByTitle('Remove from history').click()
  await row(code).waitFor({ state: 'hidden' })
  await quit()
  await open()
  await history()
  assert.deepEqual(
    (await state()).history,
    personal.filter((item) => item.url !== code.url),
  )
  await clear('Clear history')
  assert.equal((await state()).historyDays, 30)
  await closeHistory()
  await visit(music)
  await history()
  await retention(0)
  assert.deepEqual((await state()).history, [])
  assert.equal(existsSync(saved()), false)
  await quit()
  console.log(
    'Protected restart, offline address suggestions, compact layout, removal, Undo and clearing passed',
  )

  await open()
  await history()
  assert.equal((await state()).historyDays, 0)
  assert.deepEqual((await state()).history, [])
  assert.equal(existsSync(saved()), false)
  await closeHistory()
  await visit(photo)
  await history()
  await retention(30)
  await send({ type: 'chooseSpace', space: studio })
  await history()
  assert.equal((await state()).historyDays, 7)
  assert.deepEqual(
    (await state()).history.map((item) => item.url),
    [studioPage.url],
  )
  // Only the disposable profile under .tmp is ever cleared.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  })
  await page.getByTitle('Menu', { exact: true }).click()
  await button('Clear browsing data').click()
  await page.getByText('Site data cleared.', { exact: true }).waitFor()
  for (const space of ['personal', studio]) {
    await send({ type: 'chooseSpace', space })
    await history()
    assert.equal((await state()).historyDays, 0)
    assert.deepEqual((await state()).history, [])
    assert.equal(existsSync(saved(space)), false)
    await closeHistory()
  }
  await visit(studioPage)
  await history()
  await retention(7)
  assert.ok(existsSync(saved(studio)))
  await send({ type: 'panel', panel: 'spaces' })
  await send({ type: 'removeSpace', space: studio })
  assert.equal((await state()).space, 'personal')
  await quit()
  assert.equal(existsSync(saved(studio)), false)
  assert.deepEqual(errors, [])
  assert.equal(existsSync(saved()), false)
  console.log('Clearing all Spaces, session-only mode and merging Spaces removed the expected files')

  // An unreadable history must survive new visits and shutdown until explicit deletion.
  const damaged = Buffer.from('Unreadable test fixture')
  await writeFile(saved(), damaged, { flag: 'wx' })
  await open()
  await visit(photo)
  await history()
  await row(photo).waitFor()
  assert.equal((await state()).historyPaused, true)
  assert.equal(await keep().isDisabled(), true)
  const discard = () => panel().locator('.hist-notice').getByRole('button', { name: 'Discard saved copy' })
  await discard().click()
  await button('Cancel').click()
  await quit()
  assert.deepEqual(await readFile(saved()), damaged)
  await open()
  await history()
  assert.equal((await state()).history.length, 0)
  await discard().click()
  await page.locator('.history-confirm').getByRole('button', { name: 'Discard saved copy' }).click()
  await discard().waitFor({ state: 'hidden' })
  assert.equal(await keep().isEnabled(), true)
  assert.equal(existsSync(saved()), false)
  await retention(90)
  await quit()
  await open()
  await history()
  assert.equal((await state()).historyDays, 90)
  assert.deepEqual((await state()).history, [])
  assert.deepEqual(errors, [])
  console.log('Unreadable history survived shutdown, explicit discard and 90-day opt-in passed')
} catch (error) {
  if (app && page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1000), errors)
    await shot('history-failure').catch(() => {})
  }
  throw error
} finally {
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
