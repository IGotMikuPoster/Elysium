import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, rename, rmdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/site-lifecycle-'))
const host = 'journal.test'
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const panel = (panel) => send({ type: 'panel', panel })
const sites = (id, request) =>
  page.evaluate(({ id, request }) => window.elysium.sites(id, request), { id, request })
const tab = async (site) => (await state()).tabs.find((t) => t.id === site.id)
const run = (site, code) =>
  app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id).executeJavaScript(code), {
    id: site.native,
    code,
  })

async function until(description, check) {
  const end = Date.now() + 6500
  do {
    const result = await check()
    if (result) return result
    await delay(30)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + description)
}

async function visit(path, target) {
  const url = 'https://' + host + '/' + path
  await send({ type: 'navigate', value: url, target })
  await page.locator('.tab.selected').getByTitle(path, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  const native = await app.evaluate(
    ({ webContents }, url) => webContents.getAllWebContents().find((wc) => wc.getURL() === url)?.id,
    url,
  )
  assert.ok(native)
  return { id: (await state()).active, native, url }
}

async function checkView(site, zoom, muted) {
  const actual = await app.evaluate(({ webContents }, id) => {
    const wc = webContents.fromId(id)
    return { zoom: Math.round(wc.getZoomFactor() * 100), muted: wc.isAudioMuted() }
  }, site.native)
  assert.deepEqual(actual, { zoom, muted }, site.url)
}

async function controls() {
  await panel('sites')
  await page.getByRole('dialog', { name: 'Site controls', exact: true }).waitFor()
  const { siteId } = await state()
  assert.ok(siteId)
  return siteId
}

async function change(request) {
  const { siteId } = await state()
  const command = request.type === 'defaultZoom' ? request : { host, ...request }
  assert.equal((await sites(siteId, command)).error, undefined)
}

async function shortcut(site, keyCode, zoom) {
  await app.evaluate(
    ({ webContents }, { id, keyCode }) => {
      const wc = webContents.fromId(id)
      wc.focus()
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers: ['control'] })
    },
    { id: site.native, keyCode },
  )
  await until('Ctrl+' + keyCode + ' setting zoom to ' + zoom, async () => (await tab(site)).zoom === zoom)
  await checkView(site, zoom, true)
}

async function freshPrivate() {
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  const site = await visit('private')
  await controls()
  const { prefs } = await state()
  assert.deepEqual(prefs.siteRules, [])
  assert.deepEqual(prefs.allowedSites, [])
  assert.equal(prefs.defaultZoom, 110)
  assert.equal((await tab(site)).siteAwake, false)
  await checkView(site, 110, false)
  return site
}

try {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, session }) => {
    BrowserWindow.getAllWindows()[0].focus()
    const serve = (partition) =>
      partition.protocol.handle('https', ({ url }) => {
        const title = new URL(url).pathname.slice(1)
        if (title === 'favicon.ico') return new Response(null, { status: 204 })
        return new Response('<!doctype html><title>' + title + '</title><input>', {
          headers: { 'Content-Type': 'text/html' },
        })
      })
    serve(session.fromPartition('persist:sites'))
    app.on('session-created', serve)
  })

  const article = await visit('article')
  const editor = await visit('editor', 'new')
  await run(editor, 'document.querySelector("input").value="Unfinished draft"')
  await panel('spaces')
  await send({ type: 'editSpace', name: 'Study', icon: 'Code', theme: 'Ocean' })
  await page.locator('.home').waitFor()
  assert.notEqual((await state()).space, 'personal')
  const study = await visit('study')
  await controls()
  await change({ type: 'defaultZoom', value: 110 })
  await change({ type: 'zoom', value: 125 })
  for (const key of ['muted', 'awake', 'allow']) await change({ type: 'set', key, value: true })
  await panel(null)
  // Check detached WebContents before switching back so showing them cannot mask missed updates.
  for (const site of [article, editor, study]) await checkView(site, 125, true)
  await send({ type: 'chooseSpace', space: 'personal' })
  assert.equal((await state()).active, editor.id)
  assert.equal(await run(editor, 'document.querySelector("input").value'), 'Unfinished draft')
  await shortcut(editor, '=', 133)
  assert.equal((await tab(editor)).temporaryZoom, true)
  await checkView(article, 125, true)
  await checkView(study, 125, true)
  await shortcut(editor, '0', 125)
  assert.equal((await tab(editor)).temporaryZoom, false)
  console.log(
    'Live changes reached hidden Spaces, draft survived, keyboard zoom stayed local and reset to saved zoom',
  )

  await panel('memory')
  assert.equal((await tab(article)).siteAwake, true)
  const row = (await state()).memory.find((entry) => entry.id === article.id)
  assert.equal(row.status, 'site')
  assert.equal(row.keepAwake, false)
  const keep = page.getByRole('button', { name: 'Keep awake article', exact: true })
  await keep.waitFor()
  assert.ok(await keep.isDisabled())
  assert.equal(await page.getByRole('button', { name: 'Sleep article', exact: true }).count(), 0)
  const result = await page.evaluate(
    ({ id, revision }) => window.elysium.memory('personal', { type: 'sleep', targets: [{ id, revision }] }),
    row,
  )
  assert.ok(result.error)
  assert.equal((await tab(article)).parked, false)
  await checkView(article, 125, true)
  await panel(null)

  const temporary = await freshPrivate()
  await change({ type: 'defaultZoom', value: 90 })
  await checkView(temporary, 90, false)
  await change({ type: 'zoom', value: 80 })
  await change({ type: 'set', key: 'motion', value: true })
  await checkView(temporary, 80, false)
  await checkView(article, 125, true)
  await send({ type: 'endPrivate' })
  assert.equal((await state()).active, editor.id)
  await freshPrivate()
  await send({ type: 'endPrivate' })
  assert.equal((await state()).space, 'personal')
  await checkView(editor, 125, true)
  assert.equal(await run(editor, 'document.querySelector("input").value'), 'Unfinished draft')
  console.log(
    'Site keep-awake blocked sleep and ending Private discarded its rules without changing regular tabs',
  )

  // Change origin from the page while controls are open. The old host is still saved,
  // so only stale panel validation can prevent the reset.
  await send({ type: 'mute', id: editor.id })
  await checkView(editor, 125, false)
  await checkView(article, 125, true)
  await send({ type: 'zoom', id: 1 })
  await checkView(editor, 133, false)
  const stale = await controls()
  await app.evaluate(
    ({ webContents }, id) => webContents.fromId(id).loadURL('https://another.test/away'),
    editor.native,
  )
  await until(
    'new host in the original tab',
    async () => (await tab(editor)).url === 'https://another.test/away',
  )
  assert.equal((await state()).active, editor.id)
  await checkView(editor, 110, false)
  assert.equal((await tab(editor)).siteAwake, false)
  if ((await state()).panel !== 'sites') await controls()
  assert.notEqual((await state()).siteId, stale)
  assert.ok((await sites(stale, { type: 'reset', host })).error)
  const { prefs } = await state()
  assert.deepEqual(prefs.siteRules, [{ host, zoom: 125, muted: true, awake: true }])
  assert.deepEqual(prefs.allowedSites, [host])
  await panel(null)
  await send({ type: 'back' })
  await until('Back to the saved host', async () => {
    const current = await tab(editor)
    return current.url === editor.url && !current.loading
  })
  await checkView(editor, 125, true)
  assert.equal((await tab(editor)).siteAwake, true)
  // Force a write failure inside this disposable profile. Neither the live tabs nor
  // the in-memory preferences should change if the file cannot be replaced.
  const path = resolve(profile, 'preferences.json')
  const original = await readFile(path)
  await rename(path, path + '.saved')
  await mkdir(path)
  try {
    const source = await controls()
    const result = await sites(source, { type: 'reset', host })
    assert.match(result.error, /could not save/i)
    assert.deepEqual((await state()).prefs.siteRules, prefs.siteRules)
    assert.deepEqual((await state()).prefs.allowedSites, prefs.allowedSites)
    await checkView(editor, 125, true)
  } finally {
    await rmdir(path)
    await rename(path + '.saved', path)
  }
  assert.deepEqual(await readFile(path), original)
  console.log('Site controls kept live settings on a failed preferences write')
  assert.deepEqual(errors, [])
  console.log('Same-tab navigation rejected stale site requests and Back restored the original site rules')
} catch (error) {
  console.error(errors)
  if (page && !page.isClosed()) console.error((await page.locator('body').innerText()).slice(0, 800))
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
