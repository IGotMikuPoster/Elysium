import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { iconPNG } from '../src/page-icons.ts'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/icon-lifecycle-'))
const settings = join(profile, 'preferences.json')
const errors = []
const requests = []
const count = (name) => requests.filter((r) => r.path === name).length
const badge = { color: 'violet', symbol: 'star', letter: 'S' }
let app, page, origin, pending
const server = createServer((req, res) => {
  const path = req.url
  requests.push({ path, headers: req.headers })
  const svg = (color, size = 32) =>
    '<svg width="' +
    size +
    '" height="' +
    size +
    '" xmlns="http://www.w3.org/2000/svg"><rect fill="' +
    color +
    '" width="100%" height="100%"/></svg>'
  res.setHeader('Cache-Control', 'no-store')
  if (path === '/tile.ico' || path === '/tile.png') {
    // Serve the same solid 32 px bitmap in two common browser formats.
    const png = iconPNG(Buffer.alloc(4096, Buffer.from([255, 0, 0, 255])))
    if (path === '/tile.png') {
      res.setHeader('Content-Type', 'image/png')
      return res.end(png)
    }
    const header = Buffer.from('00000100010020200000010020000000000016000000', 'hex')
    header.writeUInt32LE(png.length, 14)
    res.setHeader('Content-Type', 'image/x-icon')
    return res.end(Buffer.concat([header, png]))
  }
  if (path.endsWith('.svg')) {
    res.setHeader('Content-Type', 'image/svg+xml')
    if (path === '/slow.svg') {
      pending = () => res.end(svg('#f0d'))
      return
    }
    if (path === '/redirect.svg') {
      res.writeHead(302, { Location: '/never.svg' })
      return res.end()
    }
    if (path === '/too-large.svg') return res.end(svg('#fff', 1025))
    if (path === '/blank.svg') return res.end(svg('transparent'))
    if (path === '/oversize.svg') return res.end(' '.repeat(262145) + svg('red'))
    res.setHeader('Set-Cookie', 'iconOnly=1; Path=/')
    return res.end(svg(path === '/red.svg' ? '#ff0000' : '#0066ff'))
  }
  const link = (url) => '<link rel="icon" href="' + url + '">'
  const fixtures = {
    '/raster': link('/tile.png'),
    '/packed': link('/tile.ico'),
    '/red': link('/red.svg'),
    '/blue': link('/blue.svg'),
    '/mix': link('/red.svg') + link('/oversize.svg') + link('/redirect.svg'),
    '/slow': link('/slow.svg'),
    '/fallback': link('/too-large.svg') + link('/blank.svg'),
    '/frame': link('/child.svg'),
    '/other': link(origin.replace('127.0.0.1', 'localhost') + '/third-party.svg'),
    '/link': '',
  }
  res.setHeader('Content-Type', 'text/html')
  res.setHeader('Set-Cookie', 'regular=1; Path=/')
  res.end(
    '<!doctype html><title>' +
      path +
      '</title>' +
      (fixtures[path] || '') +
      '<body style="margin:0"><a style="display:block;width:160px;height:76px" href="/blue">Read</a><input id="draft">' +
      (path === '/other' ? '<iframe src="/frame"></iframe>' : '') +
      '</body>',
  )
})
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const panel = (panel) => send({ type: 'panel', panel })
const selected = async () => {
  const s = await state()
  return s.tabs.find((t) => t.id === s.active)
}
const view = async (path, script) =>
  app.evaluate(
    ({ webContents }, { url, script }) => {
      const w = webContents.getAllWebContents().find((w) => w.getURL() === url)
      return w.executeJavaScript(script)
    },
    { url: origin + path, script },
  )
async function wait(name, check) {
  const end = Date.now() + 6200
  do {
    const value = await check()
    if (value) return value
    await delay(32)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + name)
}
async function visit(path, target) {
  await send({ type: 'navigate', value: origin + path, target })
  return wait(path, async () => {
    const tab = await selected()
    return !tab.error && !tab.loading && tab.url === origin + path && tab.title === path && tab
  })
}
async function start() {
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus())
}
async function quit() {
  const exit = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await exit
  app = undefined
}
const icon = (path) => page.locator('.tab-select[title="' + path + '"] .site-favicon image')
const sample = async (path, color) => {
  const handle = icon(path)
  await handle.waitFor()
  const rgba = await handle.evaluate(async (image) => {
    await image.decode()
    const frame = new Image()
    frame.src = image.href.baseVal
    await frame.decode()
    const ctx = new OffscreenCanvas(32, 32).getContext('2d')
    ctx.drawImage(frame, 0, 0)
    return Array.from(ctx.getImageData(16, 16, 1, 1).data)
  })
  assert.deepEqual(rgba, color)
}
const red = [255, 0, 0, 255]
const blue = [0, 102, 255, 255]
async function toggle(value) {
  await panel('themes')
  const box = page.getByRole('switch', { name: 'Load icons from websites' })
  assert.equal(await box.isChecked(), !value)
  await box.click()
  await wait('website icon preference', async () => (await state()).prefs.webIcons === value)
  await wait('website icon switch', async () => (await box.isChecked()) === value)
  await panel(null)
}
async function customize(value) {
  await panel('sites')
  const { siteId } = await wait('open Site controls', async () => {
    const s = await state()
    return s.siteId && s
  })
  const result = await page.evaluate(
    ({ siteId, value }) => window.elysium.sites(siteId, { type: 'badge', host: '127.0.0.1', value }),
    { siteId, value },
  )
  assert.deepEqual(result, {})
  await panel(null)
}
const disk = async () => JSON.parse(await readFile(settings, 'utf8'))
try {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = 'http://127.0.0.1:' + server.address().port
  await writeFile(
    settings,
    JSON.stringify({
      bookmarks: [{ url: origin + '/unvisited', title: 'Unvisited', favorite: true }],
      bookmarkBar: 'always',
    }),
  )
  await start()
  await page.locator('.bar-link .site-letter').waitFor()
  assert.equal(requests.length, 0)
  await visit('/red')
  await sample('/red', red)
  const first = (await selected()).icon
  assert.ok(first)
  assert.equal(count('/red.svg'), 1)
  const { headers } = requests.find((r) => r.path === '/red.svg')
  assert.equal(headers.cookie, undefined)
  assert.equal(headers.referer, undefined)
  assert.equal(await view('/red', 'document.cookie'), 'regular=1')
  await page.locator('.bar-link .site-favicon').waitFor()
  await visit('/blue', 'new')
  await sample('/blue', blue)
  await sample('/red', red)
  assert.notEqual((await selected()).icon, first)
  await view('/blue', "document.getElementById('draft').value='Keep me'")
  const oldBlue = (await selected()).icon
  await view('/blue', "document.querySelector('link').href='/red.svg'")
  await wait('updated icon', () => count('/red.svg') === 2)
  await wait(
    'new image key',
    async () =>
      (await selected()).icon !== oldBlue &&
      (await icon('/blue').getAttribute('href')) === 'elysium://shell/site-icon/' + (await selected()).icon,
  )
  await sample('/blue', red)
  await view('/blue', "document.querySelector('link').remove()")
  await page.locator('.tab-select[title="/blue"] .site-letter').waitFor()
  await sample('/red', red)
  assert.equal(await view('/blue', "document.getElementById('draft').value"), 'Keep me')
  console.log('Same-origin icon pixels, request privacy, independent tabs, icon change and removal passed')

  await visit('/other')
  await page.locator('.tab-select[title="/other"] .site-letter').waitFor()
  await wait('child frame', () => count('/frame') > 0)
  await visit('/fallback')
  await wait('transparent and large candidates', () => count('/too-large.svg') && count('/blank.svg'))
  await page.locator('.tab-select[title="/fallback"] .site-letter').waitFor()
  await visit('/mix')
  await sample('/mix', red)
  assert.equal(count('/oversize.svg'), 1)
  assert.equal(count('/redirect.svg'), 1)
  for (const path of ['/never.svg', '/third-party.svg', '/child.svg', '/favicon.ico', '/unvisited'])
    assert.equal(count(path), 0, path)
  await visit('/slow')
  await wait('pending image', () => pending)
  await visit('/blue')
  await sample('/blue', blue)
  const fresh = (await selected()).icon
  pending()
  await delay(150)
  assert.equal((await selected()).icon, fresh)
  assert.equal(await view('/blue', 'document.cookie'), 'regular=1')
  console.log(
    'Skipped third-party, child-frame, redirected and oversized resources. Late responses left the new tab unchanged',
  )

  await toggle(false)
  await page.locator('.tab-select[title="/red"] .site-letter').waitFor()
  assert.equal(await page.locator('.site-favicon').count(), 0)
  const before = count('/red.svg')
  await visit('/red')
  await delay(180)
  assert.equal(count('/red.svg'), before)
  await toggle(true)
  await page.locator('.tab-select[title="/red"] .site-favicon').first().waitFor()
  await wait('both tabs picked up settings', async () => (await state()).tabs.every((t) => t.icon))
  await customize(badge)
  await page.locator('.bar-link .site-badge').waitFor()
  assert.equal(await page.locator('.tab-select .site-badge').count(), 2)
  assert.equal(await page.locator('.site-favicon').count(), 0)
  const saved = await disk()
  assert.deepEqual(saved.siteRules, [{ host: '127.0.0.1', badge }])
  assert.ok(!JSON.stringify(saved).includes('red.svg'))
  assert.ok(!JSON.stringify(saved).includes(first))
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.deepEqual((await state()).badges, [])
  await visit('/blue')
  await sample('/blue', blue)
  const secret = (await selected()).icon
  await customize({ ...badge, letter: 'B', symbol: 'letter' })
  await page.locator('.tab-select .site-badge[data-symbol="letter"]').waitFor()
  await toggle(false)
  await send({ type: 'endPrivate' })
  await page.locator('.tab-select .site-badge[data-symbol="star"]').first().waitFor()
  assert.deepEqual(await disk(), saved)
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.deepEqual((await state()).badges, [])
  await visit('/blue')
  await sample('/blue', blue)
  assert.notEqual((await selected()).icon, secret)
  await send({ type: 'endPrivate' })
  await toggle(false)
  await quit()
  await start()
  await page.locator('.bar-link .site-badge').waitFor()
  assert.equal((await state()).prefs.webIcons, false)
  const startCount = count('/blue.svg')
  await visit('/blue')
  await page.locator('.tab-select .site-badge').waitFor()
  await toggle(true)
  assert.equal(count('/blue.svg'), startCount)
  await customize(null)
  await sample('/blue', blue)
  assert.equal(count('/blue.svg'), startCount + 1)
  assert.deepEqual((await disk()).siteRules, [])
  console.log('Website icon setting, custom precedence, live reset, Private disposal and restart passed')

  await visit('/link')
  const baseline = count('/blue.svg')
  await app.evaluate(({ webContents }, url) => {
    const w = webContents.getAllWebContents().find((w) => w.getURL() === url)
    w.focus()
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp'])
      w.sendInputEvent({ type, x: 24, y: 12, button: 'left', clickCount: 1, modifiers: ['alt'] })
  }, origin + '/link')
  const preview = await wait('loaded preview', async () => {
    const p = (await state()).peek
    return p?.title === '/blue' && !p.loading && p
  })
  await delay(170)
  assert.equal(count('/blue.svg'), baseline)
  await page.evaluate((id) => window.elysium.peek(id, 'new'), preview.id)
  await sample('/blue', blue)
  assert.equal(count('/blue.svg'), baseline + 1)
  const created = await selected()
  await send({ type: 'close', id: created.id })
  await page.locator('.bar-link .site-letter').waitFor()
  assert.equal(count('/unvisited'), 0)
  console.log(
    'Preview made no icon request until kept, closing removed the last live image without any bookmark requests',
  )
  await visit('/raster')
  await sample('/raster', red)
  await visit('/packed')
  await sample('/packed', red)
  assert.equal(count('/tile.ico'), 1)
  await panel('spaces')
  const base = (await state()).space
  await send({ type: 'editSpace', name: 'Library', theme: 'Ocean', icon: 'Study' })
  await page.locator('.home').waitFor()
  await page.locator('.bar-link .site-letter').waitFor()
  assert.notEqual((await state()).space, base)
  await visit('/blue')
  await sample('/blue', blue)
  await customize(badge)
  await send({ type: 'chooseSpace', space: base })
  await page.locator('.tab-select[title="/packed"] .site-badge').waitFor()
  assert.equal((await selected()).icon, undefined)
  await customize(null)
  await sample('/packed', red)
  assert.equal(count('/tile.ico'), 2)
  assert.equal(count('/packed'), 1)
  assert.equal(count('/unvisited'), 0)
  assert.deepEqual(errors, [])
  console.log(
    'PNG and ICO pixels, automatic icons scoped to open tabs in this Space and shared custom icons passed',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: '.tmp/icon-lifecycle-failure.png' }).catch(() => {})
    console.error(
      (await state()).tabs,
      errors,
      requests.map((r) => r.path),
    )
  }
  throw error
} finally {
  await app?.close()
  server.close()
  server.closeAllConnections()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
