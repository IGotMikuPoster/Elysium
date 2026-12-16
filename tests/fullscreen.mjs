import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/fullscreen-'))
const notes = 'https://notes.test/draft'
const lesson = 'https://lesson.test/astronomy?section=3#orbits'
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const button = (name) => page.getByRole('button', { name, exact: true })
const address = () => page.getByLabel('Address bar', { exact: true })
const bar = () => page.locator('.fullscreen-bar')
const settle = () =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )

// Send keyboard input to the native view that actually owns focus, including site tabs.
async function key(keyCode, ...modifiers) {
  await app.evaluate(
    ({ webContents }, key) => {
      const wc = webContents.getFocusedWebContents()
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, ...key })
    },
    { keyCode, modifiers },
  )
}

async function go(url, input = address()) {
  await input.fill(url)
  await input.press('Enter')
  await page.locator('.tab.selected').getByTitle(new URL(url).hostname, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
}

// Measure native clipping independently of the React shell and the shared layout helpers.
async function native() {
  return app.evaluate(({ BrowserWindow, screen, webContents }) => {
    const win = BrowserWindow.getAllWindows()[0]
    const inspect = (view, clip) => ({
      id: view.webContents.id,
      url: view.webContents.getURL(),
      bounds: view.getBounds(),
      clip,
    })
    return {
      bounds: win.getBounds(),
      display: screen.getDisplayMatching(win.getBounds()).bounds,
      size: win.getContentSize(),
      full: win.isFullScreen(),
      focus: webContents.getFocusedWebContents()?.id,
      sites: win.contentView.children
        .flatMap((view) =>
          view.webContents ? [inspect(view)] : view.children.map((child) => inspect(child, view.getBounds())),
        )
        .sort((a, b) => a.bounds.x - b.bounds.x),
    }
  })
}

async function fullscreen(site, visible = true) {
  const origin = site ? new URL(site.url).origin : ''
  if (visible)
    await bar()
      .getByText(origin || 'New tab', { exact: true })
      .waitFor()
  else await bar().waitFor({ state: 'hidden', timeout: 8500 })
  const snap = await native()
  assert.ok(snap.full)
  assert.deepEqual(snap.bounds, snap.display)
  const [width, height] = snap.size
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, snap.size)
  await settle()
  assert.deepEqual((await state()).fullscreen, { kind: 'browser', origin, bar: visible })
  assert.equal(
    await page.locator('.titlebar:visible,.toolbar:visible,.split-view:visible,.tab-rail:visible').count(),
    0,
  )
  if (visible) {
    assert.deepEqual(await bar().boundingBox(), { x: 0, y: 0, width, height: 48 })
    assert.ok(await button('Exit full screen').isVisible())
    assert.ok(await button('Show address bar').isVisible())
  }
  if (!site) {
    assert.deepEqual(snap.sites, [])
    assert.deepEqual(await page.locator('.home').boundingBox(), { x: 0, y: 0, width, height })
    return
  }
  const top = visible ? 48 : 0
  assert.equal(snap.focus, site.id)
  assert.equal(snap.sites.length, 1)
  const [shown] = snap.sites
  assert.equal(shown.id, site.id)
  assert.equal(shown.url, site.url)
  assert.deepEqual(shown.bounds, { x: 0, y: top ? -top : 0, width, height })
  if (visible || shown.clip) assert.deepEqual(shown.clip, { x: 0, y: top, width, height: height - top })
  // Revealing the trusted strip must not resize the site's document.
  const viewport = await app.evaluate(
    ({ webContents }, id) => webContents.fromId(id).executeJavaScript('[innerWidth,innerHeight]'),
    site.id,
  )
  assert.deepEqual(viewport, snap.size)
}

async function restored(before) {
  await page.locator('.toolbar').waitFor()
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, before.size)
  await settle()
  const snap = await native()
  assert.equal((await state()).fullscreen, null)
  assert.equal(snap.full, false)
  assert.deepEqual(snap.bounds, before.bounds)
  assert.deepEqual(snap.sites, before.sites)
}

try {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(6500)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ BrowserWindow, session }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.focus()
    win.setContentSize(1067, 709)
    win.visits = []
    session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
      const { hostname, pathname } = new URL(url)
      if (pathname === '/favicon.ico') return new Response(null, { status: 204 })
      if (!['notes.test', 'lesson.test'].includes(hostname)) return new Response(null, { status: 404 })
      win.visits.push(hostname)
      return new Response(
        '<title>' + hostname + '</title><h1>Orbital mechanics</h1><input aria-label="Lecture notes">',
        {
          headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
        },
      )
    })
  })
  await page.waitForFunction(() => innerWidth === 1067 && innerHeight === 709)
  const home = await native()
  await button('Menu').click()
  await button('Full screen').click()
  await fullscreen()
  await page.mouse.move(75, 200)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/fullscreen.png', animations: 'disabled', caret: 'hide' })
  await key('Escape')
  await restored(home)
  await key('K', 'control')
  const query = page.getByRole('combobox', { name: 'Search commands and pages' })
  await query.fill('full screen')
  await page.getByRole('option', { name: /Full screen.*F11/i }).waitFor()
  await query.press('Enter')
  await fullscreen()
  await button('Exit full screen').click()
  await restored(home)
  await button('Maximize').click()
  await button('Restore').waitFor()
  const maximized = await native()
  await key('F11')
  await fullscreen()
  await key('Escape')
  await restored(maximized)
  await button('Restore').click()
  await restored(home)
  console.log('Menu, palette, Escape, trusted exit button and both regular and maximized windows passed')

  await go(notes)
  await button('Use vertical tabs (Ctrl + Alt + V)').click()
  await button('Move sidebar right').click()
  await button('Split view (Ctrl + Shift + S)').click()
  await go(lesson, page.getByLabel('Search or open alongside'))
  await page.getByRole('separator', { name: 'Resize split view' }).press('ArrowRight')
  await page.waitForFunction(
    () =>
      document.querySelector('.pane-bar') &&
      document.querySelector('.address input').value.includes('lesson.test'),
  )
  await settle()
  const pair = await native()
  const [left, right] = pair.sites
  assert.equal(left.url, notes)
  assert.equal(right.url, lesson)
  const original = await state()
  assert.equal(original.split.ratio, 0.55)
  assert.equal(original.prefs.tabLayout.side, 'right')
  await app.evaluate(
    async ({ webContents }, ids) => {
      for (const id of ids) {
        const wc = webContents.fromId(id)
        await wc.executeJavaScript('document.querySelector("input").value = location.hostname + " draft"')
        wc.focus()
      }
    },
    [left.id, right.id],
  )
  await page.mouse.move(150, 300)
  await key('F11')
  await fullscreen(right)
  await key('F11', 'isautorepeat')
  await fullscreen(right)
  // Explicitly leave the strip, even if the isolated desktop cursor started over it.
  await page.mouse.move(150, 25)
  await page.mouse.move(150, 300)
  await fullscreen(right, false)
  await app.evaluate(({ webContents }) => {
    const wc = webContents.getFocusedWebContents()
    for (const y of [125, 0]) wc.sendInputEvent({ type: 'mouseMove', x: 135, y })
  })
  await fullscreen(right)
  await key('Tab', 'control')
  await fullscreen(left)
  await key('L', 'control')
  await restored(pair)
  await page.waitForFunction(() => document.querySelector('.address input') === document.activeElement)
  assert.equal(await address().inputValue(), notes)
  assert.equal(await address().evaluate((el) => el.selectionEnd - el.selectionStart), notes.length)
  console.log(
    'F11, auto-repeat suppression, strip clipping, top-edge reveal, origin switching and Ctrl+L passed',
  )

  await key('F11')
  await fullscreen(left)
  await key('F11')
  await restored(pair)
  await key('F11')
  await fullscreen(left)
  await key('H', 'control')
  await page.getByRole('dialog', { name: 'History' }).waitFor()
  assert.equal((await state()).fullscreen, null)
  assert.equal((await native()).full, false)
  await key('Escape')
  await page.getByRole('dialog', { name: 'History' }).waitFor({ state: 'hidden' })
  await restored(pair)
  const after = await state()
  assert.deepEqual(after.split, original.split)
  assert.deepEqual(after.prefs.tabLayout, original.prefs.tabLayout)
  const drafts = await app.evaluate(
    async ({ BrowserWindow, webContents }, ids) => ({
      visits: BrowserWindow.getAllWindows()[0].visits,
      text: await Promise.all(
        ids.map((id) => webContents.fromId(id).executeJavaScript('document.querySelector("input").value')),
      ),
    }),
    [left.id, right.id],
  )
  assert.deepEqual(drafts, {
    visits: ['notes.test', 'lesson.test'],
    text: ['notes.test draft', 'lesson.test draft'],
  })
  console.log('Opening a panel restored vertical tabs and a resized split with both original drafts intact')

  await key('N', 'control', 'shift')
  await page.locator('.private-note').waitFor()
  await key('F11')
  await fullscreen()
  await bar().getByText('Private', { exact: true }).waitFor()
  await button('Show address bar').click()
  await page.waitForFunction(() => document.querySelector('.address input') === document.activeElement)
  assert.equal((await state()).space, 'private')
  assert.equal((await state()).fullscreen, null)
  console.log('Private indicator and mouse access to the address bar passed')
  await page.evaluate(() => window.elysium.send({ type: 'endPrivate' }))
  await page.locator('.split-view').waitFor()
  await page.evaluate(() => window.elysium.send({ type: 'unsplit' }))
  await page.evaluate(() => window.elysium.send({ type: 'new' }))
  await page.locator('.home').waitFor()
  await key('F11')
  await fullscreen()
  await page.getByLabel('Search the web', { exact: true }).fill(notes)
  await page.getByLabel('Search the web', { exact: true }).press('Shift+Enter')
  await page.getByRole('separator', { name: 'Resize split view' }).waitFor()
  assert.equal((await state()).fullscreen, null)
  assert.equal((await native()).full, false)
  assert.deepEqual(errors, [])
  console.log('Starting a new split from fullscreen immediately showed both panes')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error(
      (await page.locator('body').innerText()).slice(0, 600),
      await native(),
      (await state()).fullscreen,
      errors,
    )
    await page.screenshot({ path: '.tmp/fullscreen-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
