import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/offline-recovery-'))
const url = 'https://fieldnotes.test/northern-lights?edition=winter'
const title = 'Chasing the Northern Lights'
const quote = 'We waited for the town lights to vanish behind the ridge.'
const html =
  '<!doctype html><meta charset="utf-8"><title>' +
  title +
  '</title><article><h1>' +
  title +
  '</h1><p>' +
  quote +
  ' The map showed a track curving east across the hill, towards an abandoned stone shelter beside a narrow stream. There was still a little blue light on the snow. We found the track by following the prints of two dogs.</p>' +
  '<p>The old road ends at the edge of a lake. We carried a thermos of black tea and took turns watching the sky above the far shore. What looked like a pale cloud had begun to split into bands of light. For a moment I could see the outline of every pine.</p></article>'
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const panel = (panel) => send({ type: 'panel', panel })
const request = (req) => page.evaluate((req) => window.elysium.reading(req), req)
const button = (name) => page.getByRole('button', { name, exact: true })
const saved = () => button('Open saved copy')
const story = () => page.locator('.reader-page article')
const active = async () => {
  const s = await state()
  return s.tabs.find((t) => t.id === s.active)
}
const navCount = () => app.evaluate(({ app }) => app.visits.length)
async function start(offline) {
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(
    ({ app, BrowserWindow, session }, { offline, html }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.focus()
      win.setContentSize(1280, 820)
      const sites = session.fromPartition('persist:sites')
      app.visits = []
      app.on('web-contents-created', (_e, w) => {
        w.on('did-start-navigation', (details) => {
          if (details.isMainFrame) app.visits.push(details.url)
        })
      })
      if (offline) sites.enableNetworkEmulation({ offline: true })
      else
        sites.protocol.handle(
          'https',
          () => new Response(html, { headers: { 'content-type': 'text/html', 'cache-control': 'no-store' } }),
        )
    },
    { offline, html },
  )
}
async function quit() {
  const closed = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await closed
  app = undefined
}
async function fail(value, target) {
  const old = (await active()).recovery?.id
  await send({ type: 'navigate', value, target })
  const end = Date.now() + 6500
  do {
    const tab = await active()
    if (tab.recovery && tab.recovery.id !== old && !tab.loading && tab.url === value) return tab
    await delay(30)
  } while (Date.now() < end)
  assert.fail('Failed address not available')
}
async function capture(name) {
  await page.mouse.move(20, 115)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/' + name + '.png', caret: 'hide', animations: 'disabled' })
}

try {
  await start(false)
  await send({ type: 'navigate', value: url })
  await page.locator('.tab.selected').getByTitle(title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  await panel('reader')
  await story().waitFor()
  await button('Save offline').click()
  await button('Saved offline').waitFor()
  const data = await request({ type: 'extract' })
  const { book } = data
  assert.equal(book.url, url)
  const block = data.article.blocks.findIndex((b) => b.parts[0].text.startsWith(quote))
  assert.ok(block >= 0)
  const change = await request({
    type: 'annotate',
    reader: data.reader,
    progress: 0,
    change: {
      type: 'add',
      draft: {
        startBlock: block,
        endBlock: block,
        startOffset: 0,
        endOffset: quote.length,
        color: 'Mint',
        note: 'From the winter edition',
      },
    },
  })
  assert.equal(change.highlights.length, 1)
  await quit()

  await start(true)
  await fail(url)
  await saved().waitFor()
  const original = await active()
  assert.deepEqual(original.recovery.saved, { title: book.title, time: book.time })
  assert.equal(original.recovery.saved.id, undefined)
  const visits = await navCount()
  await capture('recovery-offline')
  await saved().click()
  await story().waitFor()
  assert.equal((await state()).recoveryReader, original.recovery.id)
  assert.equal(await story().locator('[data-highlight]').first().innerText(), quote)
  await page.getByText('Offline', { exact: true }).waitFor()
  await button('Open original').waitFor()
  assert.deepEqual(await request({ type: 'recover', id: 'stale' }), {})
  assert.deepEqual(await request({ type: 'extract' }), {})
  await button('Close reader').click()
  await saved().waitFor()
  assert.equal((await active()).id, original.id)
  assert.notEqual((await active()).recovery.id, original.recovery.id)
  await send({ type: 'recover', tab: original.id, id: original.recovery.id, action: 'offline' })
  assert.equal((await state()).panel, null)
  assert.equal(await navCount(), visits)
  console.log(
    'After restart, an exact match opened protected text and a highlight with no additional site navigation',
  )

  for (const other of [url.replace('winter', 'summer'), url + '#map', url.replace('https:', 'http:')]) {
    await fail(other)
    await delay(80)
    assert.equal((await active()).recovery.saved, undefined)
    assert.equal(await saved().count(), 0)
  }
  await fail(url)
  await saved().waitFor()
  const source = await active()
  await send({ type: 'private' })
  const priv = await fail(url)
  assert.equal(priv.recovery.saved, undefined)
  assert.equal(await saved().count(), 0)
  await send({ type: 'recover', tab: priv.id, id: priv.recovery.id, action: 'offline' })
  await send({ type: 'recover', tab: source.id, id: source.recovery.id, action: 'offline' })
  assert.equal((await state()).panel, null)
  assert.deepEqual(await request({ type: 'recover', id: source.recovery.id }), {})
  await send({ type: 'endPrivate' })
  await saved().waitFor()
  assert.equal((await active()).id, source.id)
  console.log('Other queries, fragments, protocols and Private never offered a regular saved copy')

  await send({ type: 'split' })
  await page.getByLabel('Search in pane').waitFor()
  const blank = (await state()).active
  await page.getByLabel('Search in pane').fill('Stay here')
  await saved().click()
  await story().waitFor()
  assert.equal((await state()).active, source.id)
  await button('Close reader').click()
  await saved().waitFor()
  assert.deepEqual((await state()).split.ids, [source.id, blank])
  await send({ type: 'unsplit' })

  const folder = join(profile, 'reading')
  const files = await readdir(folder)
  const file = join(
    folder,
    files.find((f) => f.endsWith('.article')),
  )
  const bytes = await readFile(file)
  assert.equal(bytes.includes(Buffer.from(quote)), false)
  await writeFile(file, 'invalid test fixture')
  const before = await navCount()
  await saved().click()
  await page.getByText('Could not open this saved copy. Check your Reading list.', { exact: true }).waitFor()
  assert.equal(await story().count(), 0)
  await button('Return to page').click()
  assert.equal(await navCount(), before)
  await writeFile(file, bytes)
  await saved().waitFor()
  await saved().click()
  await story().waitFor()
  await button('Back to reading list').click()
  await page.locator('.reading-entry').waitFor()
  const result = await request({ type: 'remove', id: book.id })
  assert.equal(result.list.length, 0)
  await panel(null)
  await page.locator('.recovery-panel').waitFor()
  await delay(120)
  assert.equal(await saved().count(), 0)
  assert.equal((await active()).recovery.saved, undefined)
  assert.deepEqual(errors, [])
  console.log(
    'Split recovery preserved the pair, unreadable copies showed an error and removal cleared the shortcut',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error(await active(), (await state()).panel, errors)
    await capture('recovery-offline-failure').catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
