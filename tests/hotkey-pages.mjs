import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

const hotkeys = {
  bookmarks: '',
  history: 'F2',
  duplicate: 'F4',
  trail: 'F7',
  reader: 'F8',
  capture: 'Ctrl Alt C',
  print: 'Ctrl Alt P',
  groups: 'Ctrl Alt G',
  memory: 'Ctrl Shift G',
  split: 'Ctrl Alt S',
  sites: 'Ctrl Alt Y',
  blocker: 'Ctrl Alt A',
}
const base = 'https://keys.test/'
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/hotkey-pages-'))
let app, page
const errors = []
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const hits = () => app.evaluate(({ app }) => app.hits)
const native = () =>
  app.evaluate(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children[0]?.webContents?.id,
  )
const execute = (id, code) =>
  app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id).executeJavaScript(code), {
    id,
    code,
  })
async function until(description, check) {
  const end = Date.now() + 7000
  do {
    const result = await check()
    if (result) return result
    await delay(35)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + description)
}

// Send real key events to a live web view, or to the focused shell control.
const press = (chord, id) =>
  app.evaluate(
    ({ BrowserWindow, webContents }, { id, chord }) => {
      BrowserWindow.getAllWindows()[0].focus()
      const wc = id ? webContents.fromId(id) : webContents.getFocusedWebContents()
      if (id) wc.focus()
      const parts = chord.replace('Ctrl', 'Control').split(' ')
      const keyCode = parts.pop()
      const modifiers = parts.map((part) => part.toLowerCase())
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers })
    },
    { id, chord },
  )

// A restored document can report "loaded" before Chromium routes keys to it.
async function waitForInput(id) {
  await until('page receiving keyboard input', async () => {
    await press('Q', id)
    return execute(id, 'window.keysReady')
  })
}

async function ready(name, previous) {
  return until('active page ' + name, async () => {
    const s = await state()
    const tab = s.tabs.find((t) => t.id === s.active)
    if (
      !s.panel &&
      s.active !== previous &&
      tab?.url === base + name &&
      tab.title === name &&
      !tab.loading &&
      !tab.error
    )
      return tab
  })
}
async function show(id, tool, selector) {
  await press(hotkeys[tool], id)
  await page.locator(selector).waitFor()
  assert.equal((await state()).panel, tool)
  await press('Escape')
  await page.locator(selector).waitFor({ state: 'detached' })
  assert.equal(await native(), id)
}
async function menu(id) {
  await app.evaluate(async ({ webContents }, id) => {
    const wc = webContents.fromId(id)
    wc.focus()
    await wc.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>resolve(true)))')
    wc.sendInputEvent({ type: 'mouseMove', x: 20, y: 14 })
    for (const type of ['mouseDown', 'mouseUp'])
      wc.sendInputEvent({ type, button: 'right', clickCount: 1, x: 20, y: 14 })
  }, id)
  return until('native link menu', () =>
    app.evaluate(
      ({ app }) =>
        app.siteMenu && Object.fromEntries(app.siteMenu.items.map((i) => [i.label, i.accelerator])),
    ),
  )
}

try {
  await writeFile(join(profile, 'preferences.json'), JSON.stringify({ hotkeys }))
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  assert.deepEqual((await state()).prefs.hotkeys, hotkeys)
  await app.evaluate(({ app, session, Menu, BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.hits = []
    Menu.prototype.popup = function () {
      app.siteMenu = this
    }
    session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
      const name = new URL(url).pathname.slice(1)
      if (name === 'favicon.ico') return new Response(null, { status: 204 })
      app.hits.push(name)
      return new Response(
        `<!doctype html><title>${name}</title>
      <style>body{margin:0}a{display:block;width:240px;height:40px}</style>
      <a href="/reference">Reference</a><input id="draft">
      <main><article><h1>${name}</h1>
      <p>The Island ferry left just after sunrise, carrying two fresh loaves, a bicycle and the first visitors of the week. We watched the houses on the shore turn into a row of white dots.</p>
      <p>Island life used to follow the tide. Even today, the road from the harbor curves toward the old slipway, a mossy structure almost hidden beneath the new passenger bridge.</p>
      <p>From the hill, we picked out every Island landmark on the map. A flight of geese flew over the field behind us, heading for the sheltered water on the far side of the peninsula.</p>
      </article></main>
      <script>
        window.pressed=[]
        document.addEventListener('keydown',e=>{
          e.preventDefault()
          const key=e.key.toUpperCase()
          if(key==='Q') window.keysReady=true
          else window.pressed.push(key)
        })
      </script>`,
        { headers: { 'content-type': 'text/html', 'cache-control': 'no-store' } },
      )
    })
  })
  const chapters = ['Crossing', 'Harbor', 'Summit']
  for (const name of chapters) {
    await send({ type: 'navigate', value: base + name })
    await ready(name)
  }
  await send({ type: 'back' })
  const source = await ready('Harbor')
  const wc = await native()
  await execute(wc, 'draft.focus();draft.value="keep this draft"')
  await waitForInput(wc)
  const before = await hits()
  for (const key of ['Ctrl B', 'Ctrl H', 'Ctrl P', 'F9', 'Ctrl Shift X']) await press(key, wc)
  await until('disabled and replaced shortcuts passed to the site', () => execute(wc, 'pressed.length>=5'))
  assert.deepEqual(await execute(wc, 'pressed'), ['B', 'H', 'P', 'F9', 'X'])
  assert.equal((await state()).panel, null)
  await show(wc, 'history', '.history-panel')
  await show(wc, 'groups', '.groups-panel')
  await show(wc, 'reader', '.reader-page article')
  await show(wc, 'capture', '.capture-panel[data-state="ready"]')
  await show(wc, 'trail', '.trail-panel')
  assert.deepEqual(await hits(), before)
  assert.deepEqual(await execute(wc, 'pressed'), ['B', 'H', 'P', 'F9', 'X'])
  assert.equal(await execute(wc, 'draft.value'), 'keep this draft')
  console.log(
    'Replaced and disabled keys reached the live site. Remapped tools kept its view and draft intact',
  )

  await press('Ctrl F', wc)
  const find = page.locator('.find')
  await find.getByLabel('Find in page', { exact: true }).fill('Island')
  await find.getByText('1 of 3', { exact: true }).waitFor()
  await press('Ctrl Shift G')
  await find.getByText('3 of 3', { exact: true }).waitFor()
  assert.equal((await state()).panel, 'find')
  await find.getByRole('button', { name: 'Close find', exact: true }).click()
  await find.waitFor({ state: 'detached' })
  await show(wc, 'memory', '.memory-panel')
  console.log('Find retained Ctrl+Shift+G for reverse matches while its new binding worked outside Find')

  const labels = await menu(wc)
  assert.equal(labels['Preview link'], 'Alt+P')
  assert.equal(labels['Page capture…'], 'Ctrl+Alt+C')
  assert.equal(labels['Print…'], 'Ctrl+Alt+P')
  await app.evaluate(({ app }) => app.siteMenu.items.find((i) => i.label === 'Preview link').click())
  await page.getByRole('dialog', { name: 'Link preview' }).waitFor()
  const preview = await until('reference page', async () => {
    const { peek } = await state()
    return peek?.title === 'reference' && !peek.loading && peek
  })
  const web = await native()
  assert.notEqual(web, wc)
  await waitForInput(web)
  for (const tool of ['capture', 'print', 'reader', 'trail', 'split', 'sites', 'blocker', 'duplicate']) {
    await press(hotkeys[tool], web)
    assert.equal((await state()).peek?.id, preview.id)
  }
  // An unbound key reaching the page confirms the queued events have run.
  await press('F9', web)
  await until('preview key delivery', () => execute(web, 'pressed.includes("F9")'))
  assert.deepEqual(await execute(web, 'pressed'), ['F9'])
  assert.match((await state()).peek.notice, /Keep this tab/)
  assert.equal((await state()).tabs.length, 1)
  await press('Escape', web)
  await page.getByRole('dialog', { name: 'Link preview' }).waitFor({ state: 'detached' })
  assert.equal(await native(), wc)
  assert.deepEqual(await hits(), [...before, 'reference'])
  console.log('Native menu hints reflected remaps. Page shortcuts in Link preview left the source untouched')

  await press(hotkeys.duplicate, wc)
  const copy = await ready('Harbor', source.id)
  assert.equal(copy.parent, source.id)
  assert.equal(copy.forward, true)
  const clone = await native()
  assert.notEqual(clone, wc)
  const stack = await app.evaluate(({ webContents }, id) => {
    const nav = webContents.fromId(id).navigationHistory
    return { urls: nav.getAllEntries().map((entry) => entry.url), current: nav.getActiveIndex() }
  }, clone)
  assert.deepEqual(stack, { urls: chapters.map((name) => base + name), current: 1 })
  assert.deepEqual(await hits(), [...before, 'reference', 'Harbor'])
  assert.equal(await execute(clone, 'draft.value'), '')
  assert.equal(await execute(wc, 'draft.value'), 'keep this draft')
  assert.deepEqual(errors, [])
  console.log('Assigned Duplicate tab copied both navigation directions and fetched only the current address')
} catch (error) {
  await page?.screenshot({ path: '.tmp/hotkey-pages-failure.png' }).catch(() => {})
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
