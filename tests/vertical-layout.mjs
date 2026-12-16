import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/vertical-layout-'))
const ridge = 'https://ridge.test/'
const lake = 'https://lake.test/'
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const savedWidth = async () =>
  JSON.parse(await readFile(resolve(profile, 'preferences.json'), 'utf8')).tabLayout.width
const click = (name) => page.getByTitle(name, { exact: true }).click()
const address = () => page.getByLabel('Address bar', { exact: true })
const separator = (name) => page.getByRole('separator', { name, exact: true })
const settle = () =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )

async function resize(width, height) {
  await app.evaluate(
    ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size),
    [width, height],
  )
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
}

async function go(url, input = address()) {
  await input.fill(url)
  await input.press('Enter')
  await page
    .locator('.tab.selected')
    .getByTitle('Field notes · ' + new URL(url).hostname, { exact: true })
    .waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
}

async function drag(handle, dx, whileHeld) {
  const box = await handle.boundingBox()
  assert.ok(box)
  const x = Math.floor(box.x + box.width / 2)
  const y = Math.floor(box.y + box.height / 2)
  await page.mouse.move(x, y)
  await page.mouse.down()
  try {
    await page.mouse.move(x + dx, y, { steps: 12 })
    await whileHeld?.()
  } finally {
    await page.mouse.up()
  }
}

// The suggestion list moves pages into a native clipping parent. Compare
// their absolute coordinates to the ordinary, unparented layout.
async function views() {
  return app.evaluate(({ BrowserWindow }) => {
    function inspect(view, clip) {
      const { x, y, width, height } = view.getBounds()
      return {
        id: view.webContents.id,
        url: view.webContents.getURL(),
        bounds: { x: x + (clip?.x ?? 0), y: y + (clip?.y ?? 0), width, height },
        clip,
      }
    }
    return BrowserWindow.getAllWindows()[0]
      .contentView.children.flatMap((view) =>
        view.webContents ? [inspect(view)] : view.children.map((child) => inspect(child, view.getBounds())),
      )
      .sort((a, b) => a.bounds.x - b.bounds.x)
  })
}

// Compute expected pixels independently of the layout helper used by both
// processes. Compare actual DOM rectangles and native view bounds to them.
const ids = new Map()
async function verify(side, width, urls = [ridge], ratio = 0.5, finding = false) {
  await settle()
  if (urls.length === 2) {
    // Let the split view's initial entrance transition settle before measuring.
    await page.waitForFunction(() => {
      const split = document.querySelector('.split-view')
      return split && getComputedStyle(split).transform === 'none'
    })
  }
  const { w, h, rail, surface, find, bars, grip } = await page.evaluate(() => {
    function rect(node) {
      if (!node) return null
      const { x, y, width, height } = node.getBoundingClientRect()
      return { x, y, width, height }
    }
    return {
      w: innerWidth,
      h: innerHeight,
      rail: rect(document.querySelector('.tab-rail')),
      surface: rect(document.querySelector('.surface')),
      find: rect(document.querySelector('.find')),
      bars: [...document.querySelectorAll('.pane-bar')].map(rect),
      grip: rect(document.querySelector('.splitter')),
    }
  })
  const x = side === 'left' ? width : 0
  const room = w - width
  assert.deepEqual(rail, width ? { x: side === 'left' ? 0 : room, y: 92, width, height: h - 92 } : null)
  assert.deepEqual(surface, { x, y: 92, width: room, height: h - 92 })
  assert.deepEqual(find, finding ? { x, y: 92, width: room, height: 42 } : null)
  const top = 92 + (finding ? 42 : 0)
  const split = urls.length === 2
  const y = top + (split ? 38 : 0)
  const first = split ? Math.round((room - 12) * ratio) : room
  const expected = [{ x, y, width: first, height: h - y }]
  if (split) expected.push({ x: x + first + 12, y, width: room - first - 12, height: h - y })
  assert.deepEqual(bars, split ? expected.map(({ x, width }) => ({ x, y: top, width, height: 38 })) : [])
  assert.deepEqual(grip, split ? { x: x + first, y: top, width: 12, height: h - top } : null)
  const attached = await views()
  assert.deepEqual(
    attached.map((view) => view.bounds),
    expected,
  )
  assert.deepEqual(
    attached.map((view) => view.url),
    urls,
  )
  for (const view of attached) {
    assert.ok(!view.clip)
    if (!ids.has(view.url)) ids.set(view.url, view.id)
    assert.equal(view.id, ids.get(view.url))
  }
}

async function checkSuggestions() {
  const before = await views()
  await address().fill('!')
  const popup = page.locator('.suggestions.at-top')
  await popup.waitFor()
  await settle()
  const box = await popup.boundingBox()
  const clipped = await views()
  assert.equal(clipped.length, before.length)
  for (const [index, view] of clipped.entries()) {
    assert.ok(view.clip)
    assert.ok(Math.abs(view.clip.y - box.y - box.height) < 1)
    assert.equal(view.id, before[index].id)
    assert.deepEqual(view.bounds, before[index].bounds)
  }
  await address().press('Escape')
  await popup.waitFor({ state: 'detached' })
  await settle()
  assert.deepEqual(await views(), before)
}

try {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(
    ({ BrowserWindow, session }, urls) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.focus()
      win.layoutVisits = []
      session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
        if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
        win.layoutVisits.push(url)
        if (!urls.includes(url)) return new Response(null, { status: 404 })
        const bird = url === urls[0] ? 'Magpie' : 'Swallow'
        return new Response(
          '<title>Field notes · ' + new URL(url).hostname + '</title><h1>' + bird + '</h1><input id="draft">',
          {
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
          },
        )
      })
    },
    [ridge, lake],
  )
  await resize(1123, 731)
  await go(ridge)
  await verify('none', 0)
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(
      'document.querySelector("#draft").value="still editing"',
    ),
  )

  await click('Use vertical tabs (Ctrl + Alt + V)')
  const handle = separator('Resize sidebar')
  await handle.waitFor()
  await verify('left', 260)
  await drag(handle, 48, async () => {
    await verify('left', 308)
    assert.equal(await savedWidth(), 260)
  })
  await verify('left', 308)
  assert.equal(await savedWidth(), 308)
  await handle.press('ArrowLeft')
  await verify('left', 292)
  await drag(handle, -40, async () => {
    await verify('left', 252)
    await page.keyboard.press('Escape')
  })
  await verify('left', 292)
  assert.equal(await savedWidth(), 292)
  await handle.press('End')
  await verify('left', 400)
  await handle.press('Home')
  await verify('left', 260)
  await click('Collapse sidebar')
  await verify('left', 56)
  await click('Expand sidebar')
  await click('Move sidebar right')
  await verify('right', 260)
  await drag(handle, -48)
  await verify('right', 308)
  await handle.press('ArrowRight')
  await verify('right', 292)
  await handle.dblclick()
  await verify('right', 260)
  await checkSuggestions()
  console.log(
    'Both sidebar positions, compact mode, mouse and keyboard sizing and single-page clipping passed',
  )

  await click('Split view (Ctrl + Shift + S)')
  await go(lake, page.getByLabel('Search or open alongside'))
  const split = separator('Resize split view')
  const pair = [ridge, lake]
  await verify('right', 260, pair)
  await handle.press('ArrowLeft')
  await verify('right', 276, pair)
  await handle.press('Home')
  await verify('right', 260, pair)
  await click('Move sidebar left')
  await verify('left', 260, pair)
  await drag(split, -80)
  await verify('left', 260, pair, 0.5 - 80 / (1123 - 260 - 12))
  await split.press('Home')
  await verify('left', 260, pair)
  await split.press('ArrowRight')
  await verify('left', 260, pair, 0.55)
  await split.dblclick()
  await verify('left', 260, pair)
  await app.evaluate(({ BrowserWindow }, id) => {
    const view = BrowserWindow.getAllWindows()[0].contentView.children.find((v) => v.webContents.id === id)
    view.webContents.focus()
  }, ids.get(ridge))
  await page.waitForFunction((url) => document.querySelector('.address input').value === url, ridge)
  await click('Swap sides')
  pair.reverse()
  await verify('left', 260, pair)
  assert.equal(await address().inputValue(), ridge)
  await app.evaluate(({ webContents }) => {
    const wc = webContents.getFocusedWebContents()
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode: 'F', modifiers: ['control'] })
  })
  await page.getByLabel('Find in page').fill('Magpie')
  await page.locator('.find').getByText('1 of 1', { exact: true }).waitFor()
  await verify('left', 260, pair, 0.5, true)
  await click('Close find')
  await verify('left', 260, pair)
  console.log('Odd-width split bounds, divider controls, native focus, swap and find passed')

  await resize(800, 540)
  await verify('left', 240, pair)
  assert.equal((await state()).prefs.tabLayout.width, 260)
  assert.equal(await savedWidth(), 260)
  await drag(split, -180)
  await verify('left', 240, pair, 0.28)
  assert.ok(
    await page
      .locator('.pane-bar')
      .first()
      .evaluate((node) => node.scrollWidth <= node.clientWidth),
  )
  await split.press('Home')
  await verify('left', 240, pair)
  await click('Move sidebar right')
  await verify('right', 240, pair)
  await click('Collapse sidebar')
  await verify('right', 56, pair)
  await checkSuggestions()
  await click('Bookmarks (Ctrl + B)')
  await page.locator('.bookmarks-panel').waitFor()
  assert.equal(await page.locator('.tab-rail').count(), 0)
  assert.deepEqual(await page.locator('.surface').boundingBox(), { x: 0, y: 92, width: 800, height: 448 })
  assert.deepEqual(await views(), [])
  await click('Close bookmarks')
  await verify('right', 56, pair)
  await click('Expand sidebar')
  await resize(1123, 731)
  await verify('right', 260, pair)
  await click('Use horizontal tabs (Ctrl + Alt + V)')
  await verify('none', 0, pair)
  const final = await app.evaluate(async ({ BrowserWindow }, id) => {
    const win = BrowserWindow.getAllWindows()[0]
    const wc = win.contentView.children.find((v) => v.webContents.id === id).webContents
    return {
      visits: win.layoutVisits,
      draft: await wc.executeJavaScript('document.querySelector("#draft").value'),
    }
  }, ids.get(ridge))
  assert.deepEqual(final, { visits: [ridge, lake], draft: 'still editing' })
  assert.deepEqual(errors, [])
  console.log(
    '800 × 540 width limits, split clipping, full panel isolation, original views and live draft passed',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 600), await views(), errors)
    await page.screenshot({ path: '.tmp/vertical-layout-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
