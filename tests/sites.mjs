import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { launch } from './support/launch.mjs'

const forecast = { title: 'Cloud cover forecast', url: 'https://weather.observatory.test/forecast' }
const archive = { title: 'Observation log', url: 'https://observatory.test:8443/archive' }
const chart = { title: 'Tonight’s sky', url: 'https://observatory.test/star-chart' }
const host = new URL(chart.url).hostname
// These seed entries exercise the local site icons and an exception-only row. Never visit them.
const seed = {
  siteRules: [
    { host: 'github.com', zoom: 110 },
    { host: 'open.spotify.com', awake: true },
    { host: 'reddit.com', motion: true },
    { host: 'www.youtube.com', muted: true, zoom: 125 },
  ],
  allowedSites: ['fieldnotes.test'],
}
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/sites-'))
const preferences = join(profile, 'preferences.json')
const errors = []
let app, page
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const prefs = () => page.evaluate(async () => (await window.elysium.state()).prefs)
const panel = () => page.getByRole('dialog', { name: 'Site controls', exact: true })
const confirmation = () => page.getByRole('dialog', { name: 'Reset site settings?', exact: true })
const button = (name) => panel().getByRole('button', { name, exact: true })
const field = (name) => panel().getByLabel(name, { exact: true })
const toggle = (name, checked) => panel().getByRole('switch', { name, checked, exact: true })

async function open() {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(
    ({ BrowserWindow, session }, fixtures) => {
      BrowserWindow.getAllWindows()[0].focus()
      session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
        if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
        const fixture = fixtures.find((site) => site.url === url)
        if (!fixture) return new Response(null, { status: 404 })
        // No audio or moving content. Probe only the computed duration of an unused transition.
        return new Response(
          '<!doctype html><title>' +
            fixture.title +
            '</title><style>h1{transition:color 4s}</style><h1>Night sky</h1><ad-slot>Ad space</ad-slot>',
          { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
        )
      })
    },
    [forecast, archive, chart],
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
  return app.evaluate(
    ({ webContents }, url) => webContents.getAllWebContents().find((wc) => wc.getURL() === url).id,
    site.url,
  )
}

// CSS injection and removal finish asynchronously, including in background views.
async function checkView(id, expected) {
  const end = Date.now() + 5000
  let actual
  do {
    actual = await app.evaluate(async ({ webContents }, id) => {
      const wc = webContents.fromId(id)
      const [duration, display] = await wc.executeJavaScript(`[
        getComputedStyle(document.querySelector('h1')).transitionDuration,
        getComputedStyle(document.querySelector('ad-slot')).display
      ]`)
      return {
        zoom: Math.round(wc.getZoomFactor() * 100),
        muted: wc.isAudioMuted(),
        duration,
        blocked: display === 'none',
      }
    }, id)
    if (isDeepStrictEqual(actual, expected)) return
    await delay(50)
  } while (Date.now() < end)
  assert.deepEqual(actual, expected, 'Unexpected site settings on WebContents ' + id)
}

async function change(name, value) {
  await toggle(name, !value).click()
  await toggle(name, value).waitFor()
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

async function largeLibrary() {
  const siteRules = Array.from({ length: 500 }, (_, i) => ({
    host: 'topic-' + String(i).padStart(3, '0') + '.test',
    muted: true,
  }))
  await writeFile(preferences, JSON.stringify({ siteRules }))
  await open()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 540))
  await send({ type: 'panel', panel: 'commands' })
  const search = page.locator('.palette input')
  await search.fill('site controls')
  await search.press('Enter')
  const input = field('Search saved sites')
  await input.waitFor()
  const list = panel().locator('.site-entry')
  const limit = await list.count()
  assert.ok(limit > 0 && limit < 500)
  await button('Show more sites').click()
  assert.ok((await list.count()) > limit)
  await input.fill('topic-49')
  await button('topic-490.test').waitFor()
  assert.equal(await list.count(), 10)
  await input.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.locator('#site-zoom:focus').waitFor()
  assert.equal(await panel().locator('.site-identity h3').innerText(), 'topic-491.test')
  await button('Reset site').click()
  await confirmation().getByRole('button', { name: 'Confirm reset' }).click()
  await page.locator('.site-search input:focus').waitFor()
  assert.equal(await list.count(), 9)
  await quit()
  console.log(
    '500 sites, compact layout, command search, pagination, keyboard navigation and reset focus passed',
  )
}

try {
  await writeFile(preferences, JSON.stringify(seed))
  await open()
  const sibling = await visit(forecast)
  const otherPort = await visit(archive, 'new')
  const current = await visit(chart, 'new')
  const original = { zoom: 100, muted: false, duration: '4s', blocked: true }
  const custom = { zoom: 125, muted: true, duration: '0s', blocked: true }
  const fallback = { ...original, zoom: 110 }
  await checkView(current, original)
  await send({ type: 'zoom', id: 1 })
  await checkView(current, fallback)
  await checkView(otherPort, original)
  await page.getByTitle('Site controls (Ctrl + Shift + Y)', { exact: true }).click()
  await panel().waitFor()
  assert.equal(await field('Site zoom').inputValue(), '')
  await button('Use current zoom').click()
  await checkView(otherPort, fallback)
  assert.equal(await field('Site zoom').inputValue(), '110')
  await field('Site zoom').selectOption({ value: '' })
  await checkView(current, original)
  await checkView(otherPort, original)
  assert.deepEqual((await prefs()).siteRules, seed.siteRules)
  await field('Site zoom').selectOption('125')
  await checkView(current, { ...original, zoom: 125 })
  await change('Mute site', true)
  await change('Reduce motion', true)
  await field('Default zoom').selectOption('110')
  await checkView(current, custom)
  await checkView(otherPort, custom)
  await checkView(sibling, fallback)
  await shot('sites', 1440, 900)
  await shot('sites-small', 800, 540)

  await change('Keep awake', true)
  await change('Block ads and trackers', false)
  const allowed = { ...custom, blocked: false }
  await checkView(current, allowed)
  await checkView(otherPort, allowed)
  await checkView(sibling, fallback)
  const rule = { host, zoom: 125, muted: true, motion: true, awake: true }
  assert.deepEqual(
    (await prefs()).siteRules.find((entry) => entry.host === host),
    rule,
  )
  await button('Open ad blocker').click()
  await page.getByRole('switch', { name: 'Block on ' + host, checked: false }).waitFor()
  await quit()

  // Persist settings by exact host, without recording a path or port in the rules.
  const saved = JSON.parse(await readFile(preferences, 'utf8'))
  assert.deepEqual(
    saved.siteRules.find((entry) => entry.host === host),
    rule,
  )
  assert.deepEqual(saved.allowedSites, [...seed.allowedSites, host])
  assert.equal(saved.adBlock, true)
  assert.equal(saved.defaultZoom, 110)
  await open()
  const restored = await visit(chart)
  await checkView(restored, allowed)
  // A queued New Tab focus must not steal focus or close a subsequently opened panel.
  await page.evaluate(() => {
    window.elysium.send({ type: 'new' })
    window.elysium.send({ type: 'panel', panel: 'sites' })
  })
  await panel().waitFor()
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
  await button(seed.allowedSites[0]).waitFor()
  assert.ok(await field('Search saved sites').evaluate((el) => el === document.activeElement))
  await button('Close site controls').click()
  await send({ type: 'new' })
  await page.locator('.home').waitFor()
  await page.locator('input[aria-label="Address bar"]:focus').waitFor()
  await app.evaluate(({ webContents }) => {
    const wc = webContents.getFocusedWebContents()
    for (const type of ['keyDown', 'keyUp'])
      wc.sendInputEvent({ type, keyCode: 'Y', modifiers: ['control', 'shift'] })
  })
  await panel().waitFor()
  await button(seed.allowedSites[0]).click()
  await toggle('Block ads and trackers', false).waitFor()
  await page.keyboard.press('Control+f')
  const search = field('Search saved sites')
  assert.ok(await search.evaluate((el) => el === document.activeElement))
  await search.fill('no-saved-site.test')
  await panel().getByText('No matching sites.').waitFor()
  await search.press('Escape')
  await button(host).waitFor()
  await search.fill('OBSERVATORY')
  await button(seed.allowedSites[0]).waitFor({ state: 'hidden' })
  await search.press('Enter')
  await toggle('Keep awake', true).waitFor()
  assert.equal(await field('Site zoom').inputValue(), '125')
  await button('Reset site').click()
  await confirmation().getByRole('button', { name: 'Cancel' }).click()
  await checkView(restored, allowed)
  await button('Reset site').click()
  await confirmation().getByRole('button', { name: 'Confirm reset' }).click()
  await checkView(restored, fallback)
  const reset = await prefs()
  assert.deepEqual(reset.siteRules, seed.siteRules)
  assert.deepEqual(reset.allowedSites, seed.allowedSites)
  await field('Default zoom').selectOption('100')
  await checkView(restored, original)
  await button('Close site controls').click()
  await panel().waitFor({ state: 'detached' })
  await quit()
  const final = JSON.parse(await readFile(preferences, 'utf8'))
  assert.deepEqual(final.siteRules, seed.siteRules)
  assert.deepEqual(final.allowedSites, seed.allowedSites)
  assert.equal(final.defaultZoom, 100)
  await largeLibrary()
  assert.deepEqual(errors, [])
  console.log(
    'Site controls, native zoom, mute, motion, blocker, host scope, restart, search and reset passed',
  )
} catch (error) {
  console.error(errors)
  if (page && !page.isClosed()) await page.screenshot({ path: '.tmp/sites-failure.png' })
  throw error
} finally {
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
