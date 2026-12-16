import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/across-lifecycle-'))
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const panel = (panel) => send({ type: 'panel', panel })
const request = (id, request) =>
  page.evaluate(({ id, request }) => window.elysium.across(id, request), { id, request })
const search = (id, query, refresh = false) =>
  request(id, { type: 'search', query, matchCase: false, refresh })
const visits = () => app.evaluate(({ app }) => app.visits)
const dialog = () => page.getByRole('dialog', { name: 'Find across tabs', exact: true })
const input = () => page.getByLabel('Search page text', { exact: true })
const field = () => page.getByLabel('Find in page', { exact: true })
// Browser shortcuts go through Electron's before-input-event on the focused contents.
const shortcut = (keys) =>
  app.evaluate(({ webContents }, keys) => {
    const pieces = keys.split('+')
    const keyCode = pieces.pop().toUpperCase()
    const modifiers = pieces.map((k) => k.toLowerCase())
    const wc = webContents.getFocusedWebContents()
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers })
  }, keys)
const match = (label) => page.locator('.find').getByText(label, { exact: true }).waitFor()
const result = (title) => dialog().getByRole('button', { name: 'Open ' + title, exact: true })
const url = (title) => 'https://' + title.toLowerCase() + '.test/'
async function until(description, predicate) {
  const end = Date.now() + 6500
  do {
    if (await predicate()) return
    await delay(30)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + description)
}
async function go(title, target) {
  await send({ type: 'navigate', value: url(title), target })
  await page.locator('.tab.selected').getByTitle(title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  return (await state()).active
}
async function open() {
  await panel('across')
  await dialog().waitFor()
  return (await state()).across.id
}
async function reject(id, cmd) {
  const reply = await request(id, cmd)
  assert.ok(reply.error)
  assert.equal(reply.hits, undefined)
  assert.equal(reply.opened, undefined)
}
const html = {
  Dormant: '<p>permafrost</p>',
  Work: '<p>other workspace</p>',
  Private: '<p>secluded notebook</p>',
  Editor: '<p>omitfocus</p><script>document.designMode="on"</script>',
  Large: '<p>telescope ' + 'x'.repeat(205000) + ' beyondlimit</p>',
  Notebook: [
    '<main><p>Quiet <b>orb</b>it above the harbor.</p>',
    '<p>Equinox begins. Equinox returns. Equinox ends.</p>',
    '<form>omitfocus <input value="omitfocus"></form><textarea>omitfocus</textarea>',
    '<div contenteditable>omitfocus</div><div role="textbox">omitfocus</div>',
    '<span style="display:none">omitfocus</span><strong aria-hidden="true">omitfocus</strong>',
    '<div style="opacity:0">omitfocus</div><span style="visibility:hidden">omitfocus</span>',
    '<div hidden>omitfocus</div><div style="-webkit-text-security:disc">omitfocus</div>',
    '<details><summary>Visible summary</summary>omitfocus</details>',
    '<iframe srcdoc="<p>omitfocus</p>"></iframe><p>last line</p></main>',
  ].join(''),
}
try {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, session, Menu, BrowserWindow }, html) => {
    BrowserWindow.getAllWindows()[0].focus()
    Menu.prototype.popup = function () {
      app.context = this
    }
    app.visits = []
    app.fixtures = html
    function serve(partition) {
      partition.protocol.handle('https', ({ url }) => {
        const site = new URL(url)
        if (site.pathname !== '/') return new Response(null, { status: 204 })
        const title = site.hostname[0].toUpperCase() + site.hostname.split('.')[0].slice(1)
        app.visits.push(url)
        return new Response(
          '<!doctype html><title>' +
            title +
            '</title><style>body{background:#121721;color:white}</style>' +
            app.fixtures[title],
          { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
        )
      })
    }
    serve(session.fromPartition('persist:sites'))
    app.on('session-created', serve)
  }, html)
  const noPages = await open()
  await dialog().getByText('No loaded tabs', { exact: true }).waitFor()
  assert.deepEqual((await search(noPages, 'anything')).hits, [])
  await panel('spaces')
  await send({ type: 'editSpace', name: 'Work', icon: 'Work', theme: 'Ocean' })
  await until('Work Space', async () => (await state()).space !== 'personal')
  await go('Work')
  const workId = await open()
  assert.equal((await search(workId, 'other workspace')).hits.length, 1)
  await send({ type: 'chooseSpace', space: 'personal' })
  await page.locator('.home').waitFor()
  await reject(workId, { type: 'search', query: 'other', matchCase: false })

  const sleeping = await go('Dormant')
  await go('Editor', 'new')
  await go('Large', 'new')
  const writing = await go('Notebook', 'new')
  await panel('memory')
  const target = (await state()).memory.find((row) => row.id === sleeping)
  assert.equal(target.status, 'ready')
  const slept = await page.evaluate(
    ({ id, revision }) => window.elysium.memory('personal', { type: 'sleep', targets: [{ id, revision }] }),
    target,
  )
  assert.equal(slept.error, undefined)
  await until('sleeping page', async () => (await state()).tabs.find((t) => t.id === sleeping).parked)
  await panel(null)
  await app.evaluate(async ({ app, webContents }, url) => {
    app.notes = webContents.getAllWebContents().find((w) => w.getURL() === url)
    await app.notes.executeJavaScript('document.querySelector("textarea").value="still editing"')
  }, url('Notebook'))
  const loaded = await visits()
  const first = await open()
  const found = await search(first, 'quiet orbit')
  assert.equal(found.searched, 2)
  assert.equal(found.truncated, 1)
  assert.equal(found.skipped, 2)
  assert.equal(found.hits.length, 1)
  assert.equal(found.hits[0].tab, writing)
  assert.equal(found.hits[0].snippets[0].hit, 'Quiet orbit')
  assert.ok(!JSON.stringify(await state()).includes('above the harbor'))
  for (const query of ['permafrost', 'omitfocus', 'still editing', 'other workspace', 'beyondlimit']) {
    assert.deepEqual((await search(first, query)).hits, [], query)
  }
  await reject(first, { type: 'open', key: found.hits[0].key })
  await reject(first, { type: 'search', query: 'x'.repeat(161), matchCase: false })
  const huge = await search(first, 'telescope')
  assert.equal(huge.hits[0].truncated, true)
  assert.equal((await search(first, 'visible summary')).hits.length, 1)
  assert.deepEqual(await visits(), loaded)
  assert.equal((await state()).tabs.find((t) => t.id === sleeping).parked, true)
  console.log('Search skipped sleeping pages, forms, editors, hidden content, subframes and other Spaces')
  await panel(null)
  await reject(first, { type: 'open', key: huge.hits[0].key })
  await app.evaluate(({ app }) => {
    const invoke = (isEditable) =>
      app.notes.emit(
        'context-menu',
        {},
        { linkURL: '', mediaType: 'none', isEditable, selectionText: 'Quiet orbit' },
      )
    invoke(true)
    if (app.context.items.some((i) => i.label === 'Find selection across tabs'))
      throw new Error('editable menu')
    invoke(false)
    app.context.items.find((i) => i.label === 'Find selection across tabs').click()
  })
  await result('Notebook').waitFor()
  assert.equal(await input().inputValue(), 'Quiet orbit')
  await result('Notebook').click()
  await match('1 of 1')
  await field().fill('Equinox')
  await match('1 of 3')
  for (const [key, expected] of [
    ['Shift+F3', 3],
    ['F3', 1],
    ['Control+g', 2],
    ['Control+Shift+g', 1],
  ]) {
    await shortcut(key)
    await match(expected + ' of 3')
  }
  await shortcut('Control+f')
  await until('native find selection', () =>
    field().evaluate((input) => input.selectionEnd - input.selectionStart === 7),
  )
  assert.equal(await field().evaluate((input) => input.selectionEnd - input.selectionStart), 7)
  await field().fill('not found')
  await match('No matches')
  await field().fill('Equinox')
  await match('1 of 3')
  await shortcut('Control+Shift+f')
  await result('Notebook').waitFor()
  assert.equal(await input().inputValue(), 'Equinox')
  const before = (await state()).across
  console.log('Selection shortcut, F3, Ctrl+G, reverse matches and keyboard handoff passed')
  await app.evaluate(({ app }) => {
    app.fixtures.Notebook = '<p>The new page has solstice notes only.</p>'
    app.notes.reload()
  })
  await until(
    'same address reload',
    async () => (await state()).across.revision > before.revision && (await visits()).length > loaded.length,
  )
  await dialog().getByText('No matches', { exact: true }).waitFor()
  await input().fill('solstice')
  await result('Notebook').waitFor()
  await page.keyboard.press('Escape')
  await until('clear', async () => !(await input().inputValue()))
  const current = await search(before.id, 'solstice')
  const key = current.hits[0].key
  await app.evaluate(({ app }) => app.notes.executeJavaScript('location.hash="section"'))
  await until('hash change', async () =>
    (await state()).tabs.find((t) => t.id === writing).url.endsWith('#section'),
  )
  await reject(before.id, { type: 'open', key })
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  await reject(before.id, { type: 'search', query: 'solstice', matchCase: false })
  await go('Private')
  const privateId = await open()
  assert.equal((await search(privateId, 'secluded notebook')).hits.length, 1)
  assert.equal((await search(privateId, 'solstice')).hits.length, 0)
  await send({ type: 'endPrivate' })
  await until('returned to regular tabs', async () => (await state()).space === 'personal')
  await reject(privateId, { type: 'search', query: 'secluded', matchCase: false })
  const regular = await open()
  assert.deepEqual((await search(regular, 'secluded notebook')).hits, [])
  assert.equal((await search(regular, 'solstice')).hits.length, 1)
  assert.equal(await input().inputValue(), '')
  await panel('commands')
  const commands = page.getByLabel('Search commands and pages')
  await commands.fill('Find across tabs')
  await commands.press('Enter')
  await dialog().waitFor()
  await input().fill('solstice')
  await result('Notebook').waitFor()
  // Enter during the debounce should never choose the previous query's hit.
  await input().fill('telescope')
  await input().press('Enter')
  await match('1 of 1')
  assert.equal(await field().inputValue(), 'telescope')
  assert.equal((await state()).tabs.find((t) => t.title === 'Large').id, (await state()).active)
  const attached = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].contentView.children.map((view) => ({
        url: view.webContents.getURL(),
        y: view.getBounds().y,
      })),
    )
  assert.deepEqual(await attached(), [{ url: url('Large'), y: 134 }])
  await send({ type: 'split', id: writing })
  await page.locator('.pane.current').waitFor()
  const originalSplit = (await state()).split
  assert.ok(originalSplit)
  await open()
  assert.deepEqual(await attached(), [])
  await input().fill('telescope')
  await result('Large').click()
  await match('1 of 1')
  assert.deepEqual((await state()).split, originalSplit)
  assert.deepEqual(await attached(), [
    { url: url('Large'), y: 172 },
    { url: url('Notebook') + '#section', y: 172 },
  ])
  await panel(null)
  assert.equal((await state()).find, undefined)
  assert.equal((await state()).across, undefined)
  await shortcut('Control+Shift+g')
  await page.locator('.groups-panel').waitFor()
  assert.equal((await state()).panel, 'groups')
  assert.deepEqual(errors, [])
  console.log('Reload, stale result rejection, Private isolation and scoped panel teardown passed')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1250), errors)
    await page.screenshot({ path: '.tmp/across-lifecycle-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
