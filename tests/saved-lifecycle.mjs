import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/saved-lifecycle-'))
const folder = join(profile, 'saved-sessions')
const broken = join(folder, randomUUID() + '.session')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const panel = (panel) => send({ type: 'panel', panel })
const request = (id, request) =>
  page.evaluate(({ id, request }) => window.elysium.saved(id, request), { id, request })
const dialog = (name) => page.getByRole('dialog', { name, exact: true })
const library = () => dialog('Saved sessions')
const action = (name, area = library()) => area.getByRole('button', { name, exact: true })
const check = (name, area = library()) => area.getByRole('checkbox', { name: 'Select ' + name, exact: true })
const visits = () => app.evaluate(({ app }) => app.visits)
const draft = (code) =>
  app.evaluate(
    ({ webContents }, code) =>
      webContents
        .getAllWebContents()
        .find((w) => w.getURL().startsWith('https://draft.test/'))
        .executeJavaScript(code),
    code,
  )
async function until(description, condition) {
  const end = Date.now() + 6500
  do {
    if (await condition()) return
    await delay(25)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + description)
}
async function go(title, target) {
  await send({ type: 'navigate', value: 'https://' + title.toLowerCase() + '.test/', target })
  await page.locator('.tab.selected').getByTitle(title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  return (await state()).active
}
async function open() {
  await panel('saved')
  await library().waitFor()
  await until('library ready', () => action('Save current Space').isEnabled())
  return (await state()).savedId
}
async function close() {
  await action('Close saved sessions').click()
  await library().waitFor({ state: 'detached' })
}
async function submit(name, button = name) {
  const form = dialog(name)
  await action(button, form).click()
  await form.waitFor({ state: 'detached' })
}
async function rejected(id, cmd) {
  const result = await request(id, cmd)
  assert.ok(result.error, cmd.type)
  assert.equal(result.sessions, undefined)
}
try {
  await mkdir(folder)
  await writeFile(broken, 'Unreadable')
  await writeFile(join(folder, 'notes.txt'), 'Unrelated')
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ session, app }) => {
    app.visits = []
    session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
      const name = new URL(url).hostname.split('.')[0]
      if (new URL(url).pathname !== '/') return new Response(null, { status: 204 })
      app.visits.push(url)
      return new Response('<title>' + name[0].toUpperCase() + name.slice(1) + '</title><input>', {
        headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
      })
    })
  })
  const alpha = await go('Alpha')
  const beta = await go('Beta', 'new')
  const writing = await go('Draft', 'new')
  await draft('document.querySelector("input").value="still editing"')
  await panel('groups')
  const group = await page.evaluate(
    (ids) => window.elysium.tabGroups('personal', { type: 'create', ids, name: 'Project', color: 'Violet' }),
    [alpha, beta],
  )
  assert.ok(group.group)
  await panel(null)
  await send({ type: 'split', id: alpha })
  await page.locator('.pane.current').waitFor()
  const original = await state()
  await panel('spaces')
  await page.getByRole('button', { name: 'Saved sessions', exact: true }).click()
  await library()
    .getByText(/1 saved session is unreadable/)
    .waitFor()
  const first = (await state()).savedId
  await action('Save current Space').click()
  const form = dialog('Save session')
  await form.getByLabel('Session name', { exact: true }).fill('Project archive')
  await check('Draft', form).uncheck()
  await submit('Save session')
  await action('Project archive').waitFor()
  const snapshot = await request(first, { type: 'list' })
  assert.equal(snapshot.unreadable, 1)
  assert.equal(snapshot.sessions.length, 1)
  const [{ id, pages }] = snapshot.sessions
  assert.deepEqual(
    pages.map((t) => t.id),
    [alpha, beta],
  )
  assert.equal(snapshot.sessions[0].split, null)
  assert.equal(JSON.stringify(await state()).includes('Project archive'), false)
  for (const cmd of [
    { type: 'restore', id, ids: [alpha], spaceName: 'Private' },
    { type: 'restore', id, ids: [alpha], spaceName: 'PERSONAL' },
    { type: 'restore', id, ids: [-2], spaceName: 'Empty' },
    { type: 'add', id, ids: [alpha, alpha] },
    { type: 'open', id, tab: writing },
    { type: 'replace', id, ids: [] },
    { type: 'save', name: 'project ARCHIVE', ids: [beta] },
    { type: 'delete', id: randomUUID() },
  ])
    await rejected(first, cmd)
  assert.equal((await state()).spaces.length, 1)
  await check('group Project').uncheck()
  assert.ok(await action('Add to this Space').isDisabled())
  await check('Beta').check()
  const initialVisits = await visits()
  await action('Add to this Space').click()
  await library().waitFor({ state: 'detached' })
  const merged = await state()
  assert.deepEqual(merged.split, original.split)
  assert.equal(merged.active, original.active)
  assert.deepEqual(
    merged.tabGroups.map((g) => g.name),
    ['Project', 'Project (2)'],
  )
  assert.equal(merged.tabs.length, 4)
  const [extra] = merged.tabs.filter((t) => !original.tabs.some((p) => p.id === t.id))
  assert.equal(extra.group, merged.tabGroups[1].id)
  assert.equal(extra.url, 'https://beta.test/')
  assert.equal(extra.parent, undefined)
  assert.equal(extra.parked, true)
  assert.equal(await draft('document.querySelector("input").value'), 'still editing')
  assert.deepEqual(await visits(), initialVisits)
  console.log('Merged only selected tabs without replacing a live split, reloading pages or losing a draft')
  await rejected(first, { type: 'list' })
  const second = await open()
  assert.notEqual(first, second)
  await rejected(first, { type: 'clear' })
  await action('Open Alpha').click()
  await library().waitFor({ state: 'detached' })
  await until('a fresh individual tab', async () => (await visits()).length === initialVisits.length + 1)
  assert.equal((await state()).tabs.length, 5)
  assert.equal((await visits()).at(-1), 'https://alpha.test/')
  const third = await open()
  await draft('location.hash="different"')
  await until('in-page navigation', async () =>
    (await state()).tabs.find((t) => t.id === writing).url.endsWith('#different'),
  )
  await rejected(third, { type: 'replace', id, ids: [writing] })
  assert.equal((await request(third, { type: 'list' })).sessions[0].pages.length, 2)
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.equal((await state()).savedId, undefined)
  await rejected(third, { type: 'list' })
  await panel('saved')
  assert.notEqual((await state()).panel, 'saved')
  await panel('menu')
  await page.locator('.menu').waitFor()
  assert.equal(await page.locator('.menu').getByText('Saved sessions').count(), 0)
  await send({ type: 'endPrivate' })
  await until('original Space', async () => (await state()).space === 'personal')
  console.log('Private mode, changed addresses, stale panels and invalid restore targets rejected')
  await panel('spaces')
  await send({ type: 'restoreTabs', enabled: true })
  await until('startup restore on', async () => (await state()).restoreTabs)
  await send({ type: 'restoreTabs', enabled: false })
  await until('startup restore off', async () => !(await state()).restoreTabs)
  const last = await open()
  await action('Project archive').waitFor()
  await action('Replace session').click()
  await check('all tabs', dialog('Replace session')).uncheck()
  await check('Draft', dialog('Replace session')).check()
  await submit('Replace session')
  await action('Open Draft').waitFor()
  const updated = await request(last, { type: 'list' })
  assert.equal(updated.sessions[0].id, id)
  assert.deepEqual(
    updated.sessions[0].pages.map((p) => p.url),
    ['https://draft.test/#different'],
  )
  await action('Delete session').click()
  await submit('Delete session', 'Cancel')
  await action('Project archive').waitFor()
  await action('Delete session').click()
  await submit('Delete session')
  await action('Project archive').waitFor({ state: 'detached' })
  assert.equal(await readFile(broken, 'utf8'), 'Unreadable')
  await action('Clear all sessions').click()
  await dialog('Clear all sessions')
    .getByText(/1 unreadable entry/)
    .waitFor()
  await submit('Clear all sessions')
  assert.deepEqual(await readdir(folder), ['notes.txt'])
  await close()
  assert.equal((await state()).tabs.length, 5)
  assert.equal(await draft('document.querySelector("input").value'), 'still editing')
  assert.deepEqual(errors, [])
  console.log(
    'Replaced and deleted protected copies separately from startup restore, cleared only session files',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1250), errors)
    await page.screenshot({ path: '.tmp/saved-lifecycle-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
