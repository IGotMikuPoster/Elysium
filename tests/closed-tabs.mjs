import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { launch } from './support/launch.mjs'

const sites = {
  trails: 'Café trail guide',
  maps: 'Mountain contours',
  studio: 'Studio sketches',
  private: 'Private itinerary',
}
const url = (key) => 'https://atlas.test/' + key
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/closed-tabs-'))
let app, page
const errors = []
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const panel = () => page.locator('.history-panel')
const recent = () => panel().getByTitle('Recently closed', { exact: true })
const row = (key) => panel().locator('.closed-row').filter({ hasText: sites[key] })
const button = (name) => panel().getByRole('button', { name, exact: true })

async function open() {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(6500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, session }, sites) => {
    BrowserWindow.getAllWindows()[0].focus()
    function serve(partition) {
      partition.protocol.handle('https', ({ url }) => {
        const key = new URL(url).pathname.slice(1)
        if (!Object.hasOwn(sites, key)) return new Response(null, { status: 404 })
        return new Response('<title>' + sites[key] + '</title>', {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        })
      })
    }
    serve(session.fromPartition('persist:sites'))
    app.on('session-created', serve)
  }, sites)
}

async function selected(key) {
  await page.locator('.tab.selected').getByTitle(sites[key], { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  const snapshot = await state()
  const tab = snapshot.tabs.find((item) => item.id === snapshot.active)
  assert.equal(tab.url, url(key))
  return tab
}

// Keep the initial blank tab open so closing a page never ends its Space.
async function visit(key) {
  await send({ type: 'navigate', value: url(key), target: 'new' })
  return (await selected(key)).id
}

async function history() {
  await page.getByTitle('History (Ctrl + H)').click()
  await panel().waitFor()
  return (await state()).recentlyClosed
}

try {
  await open()
  const first = await visit('trails')
  const second = await visit('maps')
  await send({ type: 'mute', id: first })
  await send({ type: 'panel', panel: 'groups' })
  await page.locator('.groups-panel').waitFor()
  const created = await page.evaluate(
    (ids) => window.elysium.tabGroups('personal', { type: 'create', ids, name: 'Fieldwork', color: 'Teal' }),
    [first, second],
  )
  assert.ok(created.group, created.error)
  await page.getByTitle('Close tab groups', { exact: true }).click()
  await send({ type: 'close', id: first })
  await send({ type: 'close', id: second })
  const closed = await history()
  assert.deepEqual((await state()).tabGroups, [])
  assert.deepEqual(
    closed.map((item) => item.url),
    [url('maps'), url('trails')],
  )
  assert.notEqual(closed[0].id, closed[1].id)
  assert.ok(closed.every((item) => item.groupName === 'Fieldwork' && item.count === 1 && item.time > 0))
  await recent().click()
  await row('maps').waitFor()
  await panel().getByLabel('Search history', { exact: true }).fill('CAFE atlas')
  await row('maps').waitFor({ state: 'hidden' })
  await row('trails').locator('.hist-link').click()
  const restored = await selected('trails')
  assert.equal(restored.muted, true)
  assert.ok(restored.group)
  await app.evaluate(({ webContents }) => {
    const wc = webContents.getFocusedWebContents()
    for (const type of ['keyDown', 'keyUp'])
      wc.sendInputEvent({ type, keyCode: 'T', modifiers: ['control', 'shift'] })
  })
  const other = await selected('maps')
  assert.equal(other.group, restored.group)
  assert.equal(other.muted, false)
  assert.deepEqual(
    (await state()).tabGroups.map((group) => [group.name, group.color]),
    [['Fieldwork', 'Teal']],
  )
  console.log('Search, out-of-order reopening and Ctrl+Shift+T restored one shared group and mute state')

  await send({ type: 'close', id: restored.id })
  await send({ type: 'close', id: other.id })
  const [kept] = await history()
  const visits = (await state()).history
  await recent().click()
  await row('trails').getByTitle('Forget closed tab').click()
  await row('trails').waitFor({ state: 'hidden' })
  assert.deepEqual((await state()).recentlyClosed, [kept])
  await panel().getByTitle('Browsing history', { exact: true }).click()
  await panel().locator('.history-row').filter({ hasText: sites.trails }).waitFor()
  assert.deepEqual((await state()).history, visits)

  await send({ type: 'panel', panel: 'spaces' })
  await send({ type: 'editSpace', name: 'Studio', icon: 'Code', theme: 'Ocean' })
  await page.locator('.home').waitFor()
  const studio = (await state()).space
  const id = await visit('studio')
  await send({ type: 'pin', id })
  await send({ type: 'close', id })
  const studioClosed = await history()
  assert.deepEqual(
    studioClosed.map((item) => [item.url, item.pinned]),
    [[url('studio'), true]],
  )
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  await send({ type: 'close', id: await visit('private') })
  assert.deepEqual(await history(), [])
  assert.equal(await recent().count(), 0)
  assert.equal(await panel().locator('.closed-row').count(), 0)
  await send({ type: 'closedTab', action: 'forget', space: 'personal', id: kept.id })
  await send({ type: 'endPrivate' })
  await send({ type: 'chooseSpace', space: 'personal' })
  assert.deepEqual(await history(), [kept])
  await button('Clear session list').click()
  await button('Clear this Space').click()
  await panel().locator('.history-row').first().waitFor({ state: 'hidden' })
  assert.deepEqual((await state()).recentlyClosed, [])
  await send({ type: 'chooseSpace', space: studio })
  assert.deepEqual(await history(), studioClosed)
  await recent().click()
  await row('studio').locator('.hist-link').click()
  const pinned = await selected('studio')
  assert.equal(pinned.pinned, true)
  await send({ type: 'close', id: pinned.id })
  assert.equal((await history()).length, 1)
  console.log('Selective forgetting kept visits, Private hid closed entries and clearing stayed in one Space')

  await panel().getByLabel('Keep history').selectOption('7')
  await button('Save history').click()
  await button('Save history').waitFor({ state: 'hidden' })
  const exited = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await exited
  app = undefined
  await open()
  assert.deepEqual(await history(), [])
  assert.deepEqual(
    (await state()).history.map((item) => item.url),
    [url('studio')],
  )
  assert.deepEqual(errors, [])
  console.log('Recently closed tabs stayed in memory even with protected history enabled')
} finally {
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
