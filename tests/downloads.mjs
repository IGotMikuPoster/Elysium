import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

// Hold the responses open until the test finishes or cancels them. No production
// download hosts, file pickers or real download folders are used.
const mb = 1024 * 1024
const files = {
  guide: { name: 'Perseids field guide.pdf', size: 1.75 * mb },
  photo: { name: 'Aurora over Iceland.jpg', size: 824 * 1024 },
  audio: { name: 'Observatory ambience.mp3', size: 8 * mb, hold: 2 * mb },
  maps: { name: 'Northern sky maps.zip', size: 16 * mb, hold: 9 * mb },
  stream: { name: 'Stream.dat', hold: 96 * 1024 },
  notes: { name: 'Private notes.txt', size: mb, hold: mb / 2 },
}
const streams = new Map()
const server = createServer((req, res) => {
  const key = new URL(req.url, 'http://localhost').pathname.slice(1)
  if (key === 'library')
    return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Night sky collection</title>')
  if (!Object.hasOwn(files, key)) return res.writeHead(404).end()
  const { name, size, hold } = files[key]
  res.writeHead(200, {
    'Content-Disposition': 'attachment; filename="' + (key === 'guide' ? 'guide.pdf' : name) + '"',
    ...(size ? { 'Content-Length': size } : {}),
    'Content-Type': 'application/octet-stream',
    'Cache-Control': 'no-store',
    'Accept-Ranges': 'bytes',
  })
  if (!hold) return res.end(Buffer.alloc(size, 7))
  streams.set(key, res)
  res.write(Buffer.alloc(hold, 7))
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const host = 'http://observatory.test:' + server.address().port
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/downloads-'))
const target = (key) => join(profile, files[key].name)
let app, page
const errors = []
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const state = () => page.evaluate(() => window.elysium.state())
const entries = async () => (await state()).downloads
const panel = () => page.locator('.downloads-panel')
const rows = () => panel().locator('.download-row')
const row = (key) => rows().filter({ hasText: files[key].name })
const action = (key, title) => row(key).getByTitle(title, { exact: true }).click()
const button = (name) => panel().getByRole('button', { name }).click()
const badge = (n) => page.locator('.download-count').filter({ hasText: new RegExp('^' + n + '$') })
const field = () => panel().getByLabel('Search downloads', { exact: true })

async function open() {
  app = await launch(profile, {
    downloadsPath: profile,
    args: ['--no-proxy-server', '--host-resolver-rules=MAP observatory.test 127.0.0.1, MAP * ~NOTFOUND'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, dialog }) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.receipts = {}
    app.questions = []
    dialog.showMessageBox = async (_win, options) => {
      app.questions.push(options.message)
      return { response: 0, checkboxChecked: false }
    }
  })
}

async function shortcut(keyCode) {
  await app.evaluate(({ webContents }, code) => {
    const wc = webContents.getFocusedWebContents()
    for (const type of ['keyDown', 'keyUp'])
      wc.sendInputEvent({ type, keyCode: code, modifiers: ['control'] })
  }, keyCode)
}

async function visit() {
  const address = page.getByLabel('Address bar')
  await address.fill(host + '/library')
  await address.press('Enter')
  await page.getByTitle('Night sky collection', { exact: true }).waitFor()
}

async function begin(key) {
  await app.evaluate(
    ({ app, BrowserWindow }, { key, url, path }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.focus()
      const wc = win.contentView.children[0].webContents
      app.receipts[key] = new Promise((resolve) => {
        wc.session.once('will-download', (event, item) => {
          if (event.defaultPrevented) return resolve('blocked')
          item.setSavePath(path)
          item.once('done', (_event, status) => resolve(status))
        })
      })
      wc.loadURL(url).catch(() => {})
    },
    { key, url: host + '/' + key + '?request=fixture-only', path: target(key) },
  )
}

async function receipt(key, expected) {
  const status = await app.evaluate(
    ({ app }, key) =>
      Promise.race([
        app.receipts[key],
        new Promise((resolve) => setTimeout(() => resolve('timed out'), 7500)),
      ]),
    key,
  )
  assert.equal(status, expected, key + ' download')
}

async function waitFor(key, status, bytes = 0) {
  const match = row(key).and(page.locator('[data-state="' + status + '"]'))
  await match.waitFor()
  if (bytes && status === 'progressing') {
    const percent = Math.round((100 * bytes) / files[key].size)
    await match.locator('progress[value="' + percent + '"]').waitFor()
  }
  const entry = (await entries()).find((item) => item.file === files[key].name)
  assert.equal(entry.state, status)
  if (bytes) assert.equal(entry.received, bytes)
}

async function checkProtection(source, other, expected) {
  await send({ type: 'panel', panel: 'memory' })
  await page.getByRole('dialog', { name: 'Memory saver' }).waitFor()
  const { active, memory } = await state()
  assert.notEqual(active, source)
  assert.notEqual(active, other)
  assert.equal(memory.find((tab) => tab.id === source)?.status, expected, 'download source tab')
  assert.equal(memory.find((tab) => tab.id === other)?.status, 'ready', 'another tab at the same address')
  await send({ type: 'panel', panel: 'downloads' })
}

async function shot(name) {
  await page.mouse.move(30, 70)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(280)
  await page.screenshot({ path: '.tmp/' + name + '.png' })
}

try {
  await open()
  await visit()
  const source = (await state()).active
  for (const key of ['guide', 'photo']) {
    await begin(key)
    await receipt(key, 'completed')
  }
  await begin('audio')
  await badge(1).waitFor()
  await begin('maps')
  await badge(2).waitFor()
  await shortcut('J')
  await panel().waitFor()
  await row('guide').waitFor()
  await waitFor('audio', 'progressing', files.audio.hold)
  await waitFor('maps', 'progressing', files.maps.hold)
  const snapshot = await entries()
  assert.equal(snapshot.length, 4)
  assert.doesNotMatch(JSON.stringify(snapshot), /[\\/]|fixture-only/)
  for (const entry of snapshot) assert.match(entry.host, /^observatory\.test(:\d+)?$/)
  const audio = snapshot.find((d) => d.file === files.audio.name)
  assert.equal(audio.progress, 25)
  assert.equal(audio.total, files.audio.size)
  assert.equal(snapshot.find((d) => d.file === files.guide.name).progress, 100)
  await button(/^Pause all/)
  for (const key of ['audio', 'maps']) await waitFor(key, 'paused')
  await send({ type: 'quit' })
  await button(/^Resume all/)
  for (const key of ['audio', 'maps']) await waitFor(key, 'progressing')
  const questions = await app.evaluate(({ app }) => app.questions)
  assert.equal(questions.length, 1)
  assert.match(questions[0], /download/i)
  await action('audio', 'Pause download')
  await waitFor('audio', 'paused')
  streams.get('maps').write(Buffer.alloc(mb, 7))
  await waitFor('maps', 'progressing', files.maps.hold + mb)
  await shot('downloads')
  console.log('Save As names, live bytes, active badge, bulk controls and cancelled quit passed')

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 540))
  await page.waitForFunction(() => innerWidth === 800 && innerHeight === 540)
  await shot('downloads-compact')
  const clipped = await panel().evaluate((panel) =>
    [panel, ...panel.querySelectorAll('header, .dl-tools, .download-row, .dl-actions, .dl-footer')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.className || el.tagName),
  )
  assert.deepEqual(clipped, [])
  await button(/^Active/)
  await row('guide').waitFor({ state: 'hidden' })
  assert.equal(await rows().count(), 2)
  await button(/^Completed/)
  await row('guide').waitFor()
  assert.equal(await rows().count(), 2)
  await button(/^All/)
  await shortcut('F')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Search downloads')
  await field().fill('observatory PERSEIDS')
  await row('photo').waitFor({ state: 'hidden' })
  assert.equal(await rows().count(), 1)
  await row('guide').getByTitle('Show in folder', { exact: true }).waitFor()
  await field().press('Escape')
  await row('photo').waitFor()
  assert.equal(await field().inputValue(), '')
  await action('guide', 'Remove from list')
  await row('guide').waitFor({ state: 'hidden' })
  assert.ok((await readFile(target('guide'))).equals(Buffer.alloc(files.guide.size, 7)))
  await action('maps', 'Cancel download')
  await receipt('maps', 'cancelled')
  await waitFor('maps', 'cancelled')
  await badge(1).waitFor()
  await button(/^Stopped/)
  await row('audio').waitFor({ state: 'hidden' })
  await row('maps').waitFor()
  assert.equal(await rows().count(), 1)
  await button(/^All/)
  await button(/^Clear finished/)
  await row('photo').waitFor({ state: 'hidden' })
  assert.deepEqual(
    (await entries()).map((item) => item.id),
    [audio.id],
  )
  assert.equal((await readFile(target('photo'))).length, files.photo.size)
  await page.keyboard.press('Escape')
  await panel().waitFor({ state: 'detached' })
  console.log(
    'Search, filters, cancellation and clearing finished rows preserved files and pending transfers',
  )

  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.deepEqual(await entries(), [])
  assert.equal(await page.locator('.download-count').count(), 0)
  await visit()
  await begin('notes')
  await badge(1).waitFor()
  await page.getByTitle('Downloads (Ctrl + J)', { exact: true }).click()
  await waitFor('notes', 'progressing', files.notes.hold)
  assert.equal((await entries()).length, 1)
  await send({ type: 'download', action: 'cancel', id: audio.id })
  await send({ type: 'endPrivate' })
  await receipt('notes', 'cancelled')
  await panel().waitFor({ state: 'detached' })
  await shortcut('J')
  await row('audio').waitFor()
  assert.deepEqual(
    (await entries()).map((item) => item.id),
    [audio.id],
  )
  await waitFor('audio', 'paused')

  // Leave two copies of the library in the background. Only one started the transfer.
  await send({ type: 'navigate', value: host + '/library', target: 'new' })
  await panel().waitFor({ state: 'detached' })
  await page.locator('.tab.selected').getByTitle('Night sky collection', { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  const other = (await state()).active
  await send({ type: 'new' })
  await page.getByLabel('Address bar').waitFor()
  await page.locator('.home').waitFor()
  await page.getByLabel('Address bar').press('Escape')
  await checkProtection(source, other, 'download')
  await action('audio', 'Resume download')
  await waitFor('audio', 'progressing')
  await checkProtection(source, other, 'download')
  streams.get('audio').end(Buffer.alloc(files.audio.size - files.audio.hold, 7))
  await receipt('audio', 'completed')
  await waitFor('audio', 'completed', files.audio.size)
  await checkProtection(source, other, 'ready')
  console.log(
    'Only the transfer source stayed awake while paused and running, then became eligible for sleep',
  )
  await page.locator('.download-count').waitFor({ state: 'hidden' })
  assert.ok((await readFile(target('audio'))).equals(Buffer.alloc(files.audio.size, 7)))
  console.log('Private list isolation, private cancellation and resumed file contents passed')

  const closed = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await closed
  app = undefined
  await open()
  await shortcut('J')
  await panel().waitFor()
  assert.deepEqual(await entries(), [])
  assert.equal(await rows().count(), 0)
  assert.deepEqual(errors, [])
  console.log('Download list reset across restart')

  // Unknown lengths should expose only bytes and a native indeterminate progress bar.
  await page.keyboard.press('Escape')
  await panel().waitFor({ state: 'detached' })
  await visit()
  await begin('stream')
  await badge(1).waitFor()
  await shortcut('J')
  await row('stream').locator('progress:not([value])').waitFor()
  assert.equal((await entries())[0].total, 0)
  assert.doesNotMatch(await row('stream').innerText(), /%|sec left|min left/)
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  })
  const closing = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await closing
  app = undefined
  console.log('Unknown download length and confirmed quit during an active transfer passed')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1200), errors)
    await shot('downloads-failure').catch(() => {})
    // Let cleanup cancel any held fixtures after an assertion failure.
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
    })
  }
  throw error
} finally {
  server.close()
  server.closeAllConnections()
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
