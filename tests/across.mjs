import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { launch } from './support/launch.mjs'

const forecast = {
  title: 'Arctic forecast',
  url: 'https://skywatch.test/forecast',
  paragraphs: [
    'Aurora activity is picking up as the last band of clouds drifts out over the ocean.',
    'The clearest skies tonight will be along the north shore. Look for an open beach with a view past the headland.',
    'Aurora watchers at the harbor reported a pale green arc just after sunset.',
  ],
}
const camera = {
  title: 'Night photography',
  url: 'https://aperture.test/field-guide',
  paragraphs: [
    'To photograph a fast-moving aurora, use a short exposure to keep the folds of light distinct.',
    'Set your focus on a bright star before the sky fills with color. Frame the shot around a curve in the shoreline.',
    'Aurora colors often look richer in a photograph than they do to the naked eye.',
  ],
}
const journal = {
  title: 'Letters from Tromsø',
  url: 'https://northbound.test/tromso',
  paragraphs: [
    'From the ferry we could see the aurora reflected in the dark water of the fjord.',
    'We stepped out onto the upper deck and watched the mountains fade into silhouettes as the town slipped out of view.',
    'At midnight the aurora swept overhead in a ribbon of green and violet.',
  ],
}
const list = {
  title: 'Packing list',
  url: 'https://notebook.test/winter',
  paragraphs: ['Spare batteries, a sturdy tripod, wool gloves and a flask of tea.'],
}
const articles = [forecast, camera, journal, list]
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/across-'))
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (command) => page.evaluate((cmd) => window.elysium.send(cmd), command)
const panel = () => page.getByRole('dialog', { name: 'Find across tabs', exact: true })
const search = () => panel().getByLabel('Search page text', { exact: true })
const find = () => page.locator('.find')
const field = () => find().getByLabel('Find in page', { exact: true })
const button = (name, root = panel()) => root.getByRole('button', { name, exact: true })
const result = (article) => button('Open ' + article.title)
const summary = (label) => panel().getByRole('status').getByText(label, { exact: true }).waitFor()

async function open() {
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, session }, articles) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.acrossVisits = []
    session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
      if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
      app.acrossVisits.push(url)
      const article = articles.find((item) => item.url === url)
      if (!article) return new Response(null, { status: 404 })
      return new Response(
        '<!doctype html><title>' +
          article.title +
          '</title>' +
          '<style>body{background:#121721;color:white}main{padding:1600px 48px}</style>' +
          '<main><h1>' +
          article.title +
          '</h1><p>' +
          article.paragraphs.join('</p><p>') +
          '</p></main>',
        { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
      )
    })
  }, articles)
  const ids = []
  for (const article of articles) {
    await send({ type: 'navigate', value: article.url, target: ids.length ? 'new' : undefined })
    await page.locator('.tab.selected').getByTitle(article.title, { exact: true }).waitFor()
    await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
    ids.push((await state()).active)
  }
  await send({ type: 'pin', id: ids[0] })
  await send({ type: 'panel', panel: 'groups' })
  const group = await page.evaluate(
    (ids) =>
      window.elysium.tabGroups('personal', {
        type: 'create',
        ids,
        name: 'Field notes',
        color: 'Teal',
      }),
    ids.slice(1, 3),
  )
  assert.ok(group.group)
  await send({ type: 'panel', panel: null })
  await page.locator('.tab.selected').getByTitle(list.title, { exact: true }).waitFor()
}

// Each page starts partway down the document with all matches still below the fold.
async function positions(initialize = false) {
  return app.evaluate(
    async ({ app, webContents }, { urls, initialize }) => {
      const views = webContents.getAllWebContents()
      const pages = await Promise.all(
        urls.map(async (url, i) => {
          const wc = views.find((view) => view.getURL() === url)
          if (initialize) await wc.executeJavaScript('scrollTo(0,' + (100 + 50 * i) + ')')
          return { id: wc.id, scroll: await wc.executeJavaScript('scrollY') }
        }),
      )
      return { pages, visits: app.acrossVisits }
    },
    { urls: articles.map((item) => item.url), initialize },
  )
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
  for (const control of [
    search(),
    button('Match case'),
    button('Refresh results'),
    button('Close find across tabs'),
  ]) {
    const box = await control.boundingBox()
    assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height)
  }
  await page.screenshot({ path: '.tmp/' + name + '.png', animations: 'disabled', caret: 'hide' })
}

async function match(label) {
  await find().getByText(label, { exact: true }).waitFor()
  assert.equal((await state()).matches, label)
}

try {
  await open()
  const initial = await positions(true)
  assert.deepEqual(
    initial.pages.map((item) => item.scroll),
    [100, 150, 200, 250],
  )
  assert.deepEqual(
    initial.visits,
    articles.map((item) => item.url),
  )
  await app.evaluate(({ webContents }) => {
    const wc = webContents.getFocusedWebContents()
    for (const type of ['keyDown', 'keyUp'])
      wc.sendInputEvent({ type, keyCode: 'F', modifiers: ['control', 'shift'] })
  })
  await panel().waitFor()
  await panel().locator('input:focus').waitFor()
  await search().fill('aurora')
  await summary('6 matches in 3 tabs')
  await summary('4 searched')
  for (const article of [forecast, camera, journal]) {
    await result(article).waitFor()
    assert.deepEqual(
      await result(article).locator('mark').allTextContents(),
      article.paragraphs.join(' ').match(/aurora/gi),
    )
  }
  assert.equal(await result(list).count(), 0)
  await shot('across', 1440, 900)
  await shot('across-small', 800, 540)
  await button('Match case').click()
  await summary('3 matches in 2 tabs')
  await result(forecast).waitFor({ state: 'detached' })
  await result(camera).waitFor()
  await result(journal).waitFor()
  assert.equal(await button('Match case').getAttribute('aria-pressed'), 'true')
  assert.ok((await panel().locator('.across-hit mark').allTextContents()).every((text) => text === 'aurora'))
  await button('Match case').click()
  await summary('6 matches in 3 tabs')
  await result(forecast).waitFor()
  await button('Refresh results').focus()
  await page.keyboard.press('Control+f')
  await panel().locator('input:focus').waitFor()
  assert.deepEqual(await positions(), initial)
  console.log('Searched loaded pages with case filters, highlighted results and no reloads or scroll changes')

  // Result order may depend on relevance. Open the second result from the keyboard.
  const rows = panel().locator('.across-hit')
  const second = await rows.nth(1).getAttribute('aria-label')
  const chosen = articles.find((article) => 'Open ' + article.title === second)
  assert.ok(chosen)
  await page.keyboard.press('ArrowUp')
  assert.equal(await rows.last().getAttribute('aria-current'), 'true')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  assert.equal(await rows.nth(1).getAttribute('aria-current'), 'true')
  await page.keyboard.press('Enter')
  await panel().waitFor({ state: 'detached' })
  await page.locator('.tab.selected').getByTitle(chosen.title, { exact: true }).waitFor()
  assert.equal(await field().inputValue(), 'aurora')
  await match('1 of 2')
  await field().press('Enter')
  await match('2 of 2')
  await field().press('Shift+Enter')
  await match('1 of 2')
  await button('Next', find()).click()
  await match('2 of 2')
  await button('Previous', find()).click()
  await match('1 of 2')
  await button('Match case', find()).click()
  await button('Find across tabs', find()).click()
  await result(camera).waitFor()
  assert.equal(await search().inputValue(), 'aurora')
  assert.equal(await button('Match case').getAttribute('aria-pressed'), 'true')
  assert.equal(await result(forecast).count(), 0)
  await result(camera).click()
  await match('1 of 1')
  assert.equal(await button('Match case', find()).getAttribute('aria-pressed'), 'true')
  await button('Close find', find()).click()
  await find().waitFor({ state: 'detached' })
  console.log('Keyboard result selection, native match navigation and case-sensitive round trip passed')

  await page.getByTitle('Menu', { exact: true }).click()
  await page.locator('.menu').getByText('Find across tabs').click()
  await search().fill('lens cloth')
  await panel().getByRole('heading', { name: 'No matches', exact: true }).waitFor()
  await app.evaluate(
    ({ webContents }, url) =>
      webContents
        .getAllWebContents()
        .find((wc) => wc.getURL() === url)
        .executeJavaScript('document.querySelector("main").append("A spare lens cloth.")'),
    list.url,
  )
  await button('Refresh results').click()
  await summary('1 match in 1 tab')
  await result(list).waitFor()
  await page.keyboard.press('Escape')
  await result(list).waitFor({ state: 'detached' })
  assert.equal(await search().inputValue(), '')
  await page.keyboard.press('Escape')
  await panel().waitFor({ state: 'detached' })
  assert.deepEqual((await positions()).visits, initial.visits)
  assert.deepEqual(errors, [])
  console.log('Menu access, changed text on refresh and clear-then-dismiss with Escape passed')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1600), errors)
    await page.screenshot({ path: '.tmp/across-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
