import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, readFile, writeFile, rename, rmdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/hidden-lifecycle-'))
const settings = join(profile, 'preferences.json')
const host = 'museum.test'
const selector = 'aside#exhibit'
const rule = { host, selector, enabled: true }
const errors = []
let app, page, site
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const panel = (panel) => send({ type: 'panel', panel })
const pick = (id, action) =>
  page.evaluate(({ id, action }) => window.elysium.pick(id, action), { id, action })
const edit = (id, action) =>
  page.evaluate(({ id, action }) => window.elysium.hidden(id, action), { id, action })
const run = (code, id = site) =>
  app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id).executeJavaScript(code), {
    id,
    code,
  })
const disk = async () => JSON.parse(await readFile(settings, 'utf8')).hiddenElements
const closed = () => page.locator('.picker-bar').waitFor({ state: 'detached' })
const bounds = () =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children.map((v) => [v.webContents.id, v.getBounds()]),
  )
async function until(description, check) {
  const end = Date.now() + 6500
  do {
    const value = await check()
    if (value) return value
    await delay(35)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + description + ' ' + JSON.stringify((await state()).picker))
}
async function shown(value = true, id = site) {
  await until(
    'element visibility ' + value,
    async () =>
      (await run("getComputedStyle(document.getElementById('exhibit')).display!=='none'", id)) === value,
  )
}
async function start() {
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1.5'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, session, Menu, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.focus()
    win.setContentSize(1200, 820)
    Menu.prototype.popup = function () {
      app.context = this
    }
    const serve = (s) =>
      s.protocol.handle(
        'https',
        ({ url }) =>
          new Response(
            '<!doctype html><title>' +
              new URL(url).pathname.slice(1) +
              '</title>' +
              '<style>aside{position:absolute;top:104px;left:124px;width:62px;height:40px}form{margin:0}</style>' +
              '<form><span id="keep">Editor</span><input id="draft"></form>' +
              '<main><aside id="exhibit">One</aside></main>',
            { headers: { 'content-type': 'text/html', 'cache-control': 'no-store' } },
          ),
      )
    serve(session.fromPartition('persist:sites'))
    app.on('session-created', serve)
  })
}
async function quit() {
  const exit = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await exit
  app = undefined
}
async function visit(name, location = host, target = 'current') {
  const url = 'https://' + location + '/' + name
  await send({ type: 'navigate', value: url, target })
  await until('loaded ' + url, async () => {
    const s = await state()
    return (
      !s.panel &&
      s.tabs.some((t) => t.id === s.active && t.url === url && t.title === name && !t.loading && !t.error)
    )
  })
  site = await app.evaluate(
    ({ webContents }, url) => webContents.getAllWebContents().find((w) => w.getURL() === url)?.id,
    url,
  )
  await run('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))')
}
async function pointer(x, y, button = 'right') {
  await app.evaluate(
    ({ app, webContents }, { id, x, y, button }) => {
      app.context = undefined
      const wc = webContents.fromId(id)
      wc.focus()
      const point = { x: Math.round(x * wc.getZoomFactor()), y: Math.round(y * wc.getZoomFactor()) }
      wc.sendInputEvent({ type: 'mouseMove', ...point })
      for (const type of ['mouseDown', 'mouseUp'])
        wc.sendInputEvent({ type, ...point, button, clickCount: 1 })
    },
    { id: site, x, y, button },
  )
}
async function menu() {
  await pointer(142, 118)
  return until('native menu', () => app.evaluate(({ app }) => app.context?.items.map((i) => i.label)))
}
async function choose() {
  await app.evaluate(({ app }) => app.context.items.find((i) => i.label === 'Hide this element…').click())
}
async function contextPick() {
  assert.ok((await menu()).includes('Hide this element…'))
  await choose()
  await page.locator('.picker-bar').waitFor()
  const result = await until('context selection', async () => {
    const { picker } = await state()
    return picker?.options.length && picker
  })
  assert.equal(result.options[0].selector, selector)
  return result.id
}
async function library() {
  await panel('hidden')
  await page.locator('.hidden-panel').waitFor()
  return (await state()).hiddenId
}

try {
  await writeFile(
    settings,
    JSON.stringify({
      siteRules: [{ host, zoom: 150 }],
      bookmarkBar: 'always',
      tabLayout: { vertical: true, side: 'left', width: 200, compact: false },
      hiddenElements: [{ ...rule, selector: 'body' }],
    }),
  )
  await start()
  await visit('prints')
  assert.deepEqual((await state()).prefs.hiddenElements, [])
  assert.equal((await state()).tabs[0].zoom, 150)
  assert.equal(await run('devicePixelRatio'), 2.25)
  const original = await bounds()
  const first = await contextPick()
  assert.deepEqual(await bounds(), original)
  for (const action of [
    null,
    { type: 'select', index: 99 },
    { type: 'preview', value: 1 },
    { type: 'save', selector: 'div#unselected' },
  ])
    assert.ok((await pick(first, action)).error)
  assert.deepEqual(await pick(first, { type: 'preview', value: true }), {})
  await shown(false)
  await run("const item=document.getElementById('exhibit');item.replaceWith(item.cloneNode(true))")
  assert.ok((await pick(first, { type: 'save' })).error)
  assert.deepEqual((await state()).prefs.hiddenElements, [])
  await panel(null)
  await closed()
  await shown()
  assert.ok((await pick(first, { type: 'save' })).error)
  await menu()
  await run("history.replaceState(null,'','#next')")
  await choose()
  assert.equal((await state()).panel, null)
  await panel('picker')
  await page.locator('.picker-bar').waitFor()
  await pointer(18, 15, 'left')
  await until('protected field', async () => (await state()).picker?.error)
  const invalid = (await state()).picker.id
  await run("history.replaceState(null,'','#chapter')")
  await closed()
  assert.ok((await pick(invalid, { type: 'save' })).error)
  console.log('Zoomed context pick, unchanged viewport, replaced element, form guard and stale menus passed')

  const live = await contextPick()
  await rename(settings, settings + '.original')
  await mkdir(settings)
  try {
    assert.ok((await pick(live, { type: 'save' })).error)
    assert.deepEqual((await state()).prefs.hiddenElements, [])
    await shown()
  } finally {
    await rmdir(settings)
    await rename(settings + '.original', settings)
  }
  assert.deepEqual(await pick(live, { type: 'save' }), {})
  await closed()
  await shown(false)
  assert.deepEqual(await disk(), [rule])
  await panel('blocker')
  await send({ type: 'siteRule', host, allow: true })
  await panel(null)
  await shown()
  assert.ok(!(await menu()).includes('Hide this element…'))
  await panel('blocker')
  await send({ type: 'siteRule', host, allow: false })
  await panel(null)
  await shown(false)
  await send({ type: 'pref', key: 'adBlock', value: false })
  await shown()
  await panel('picker')
  assert.equal((await state()).panel, null)
  await send({ type: 'pref', key: 'adBlock', value: true })
  await shown(false)
  await visit('prints', 'sub.' + host)
  await shown()
  await visit('portraits')
  await shown(false)
  await run("document.getElementById('exhibit').innerHTML='<input type=password>'")
  await shown()
  await run("document.getElementById('exhibit').textContent='Another'")
  await shown(false)
  console.log(
    'Failed write preserved draft, exact hosts, page and global switches, dynamic password exclusion passed',
  )

  const regular = await library()
  assert.ok((await edit(regular, { type: 'add', host, selector })).error)
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.deepEqual((await state()).prefs.hiddenElements, [])
  await visit('private')
  await shown()
  const privatePicker = await contextPick()
  assert.deepEqual(await pick(privatePicker, { type: 'save' }), {})
  await closed()
  await shown(false)
  const secret = await library()
  assert.ok((await edit(regular, { type: 'clear', host })).error)
  await send({ type: 'endPrivate' })
  await page.locator('.hidden-panel').waitFor({ state: 'detached' })
  assert.deepEqual(await disk(), [rule])
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.deepEqual((await state()).prefs.hiddenElements, [])
  assert.ok((await edit(secret, { type: 'undo' })).error)
  await send({ type: 'endPrivate' })
  await quit()
  await start()
  await visit('restored')
  await shown(false)
  const fresh = await library()
  assert.equal((await state()).hiddenUndo, false)
  assert.ok((await edit(fresh, { type: 'undo' })).error)
  assert.ok(!(await edit(fresh, { type: 'remove', host, selector })).error)
  await panel(null)
  await shown()
  assert.deepEqual(await disk(), [])
  console.log('Private teardown, stale rule managers, restart, undo expiry and individual removal passed')
  const left = site
  const leftTab = (await state()).active
  await visit('collection', host, 'split')
  const right = site
  const rightTab = (await state()).active
  const split = await bounds()
  assert.deepEqual((await state()).split.ids, [leftTab, rightTab])
  const temporary = await contextPick()
  assert.deepEqual(await bounds(), split)
  assert.deepEqual(await pick(temporary, { type: 'preview', value: true }), {})
  await shown(false, right)
  await shown(true, left)
  await send({ type: 'select', id: leftTab })
  await closed()
  await shown(true, right)
  assert.ok((await pick(temporary, { type: 'save' })).error)
  assert.deepEqual(await disk(), [])
  site = left
  const shared = await contextPick()
  assert.deepEqual(await pick(shared, { type: 'save' }), {})
  await closed()
  await shown(false, right)
  await shown(false, left)
  assert.deepEqual((await state()).split.ids, [leftTab, rightTab])
  assert.deepEqual(await disk(), [rule])
  console.log('Split preview stayed in one pane, switching dismissed it and saving updated both panes')
  assert.deepEqual(errors, [])
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: '.tmp/hidden-lifecycle-failure.png' }).catch(() => {})
    console.error((await state()).picker, errors)
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
