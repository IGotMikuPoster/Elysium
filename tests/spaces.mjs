import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { _electron as electron } from 'playwright-core'
import executablePath from 'electron'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/spaces-'))
const sessionFile = join(profile, 'tabs.session')
const hits = []
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  if (path === '/favicon.ico') {
    res.writeHead(204).end()
    return
  }
  hits.push(path)
  res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
  res.end(
    '<input placeholder="Draft"><script>document.title="' +
      path +
      ' "+(localStorage.getItem("sample")||"fresh")</script>',
  )
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = 'http://127.0.0.1:' + server.address().port
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const button = (name) => page.getByRole('button', { name, exact: true }).click()
const snapshot = async (name) => {
  await page.waitForTimeout(280)
  await page.screenshot({ path: '.tmp/' + name + '.png' })
}
const open = async () => {
  app = await electron.launch({ executablePath, args: ['.', '--user-data-dir=' + profile], timeout: 18000 })
  page = await app.firstWindow({ timeout: 12000 })
  page.setDefaultTimeout(5500)
  page.on('pageerror', (err) => console.error(err.message))
  await page.locator('.space-button').waitFor()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus())
}
const quit = async () => {
  const closed = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await closed
  app = undefined
}
const shortcut = (keyCode) =>
  app.evaluate(({ webContents }, keyCode) => {
    const wc = webContents.getFocusedWebContents()
    for (const type of ['keyDown', 'keyUp'])
      wc.sendInputEvent({ type, keyCode, modifiers: ['control', 'shift'] })
  }, keyCode)
const spaces = async () => {
  await page.locator('.space-button').click()
  await page.getByRole('dialog', { name: 'Spaces' }).waitFor()
}
const go = async (path, title) => {
  const field = page.getByLabel('Address bar')
  await field.fill(base + path)
  await field.press('Enter')
  await page.getByTitle(title, { exact: true }).waitFor()
}
const writeDraft = () =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(
      'localStorage.setItem("sample","regular");document.querySelector("input").value="still editing"',
    ),
  )
async function setRestore(enabled) {
  assert.equal(await restore().isChecked(), !enabled)
  await restore().click()
  await page.waitForFunction(
    (value) => document.querySelector('.spaces [role=switch]')?.checked === value,
    enabled,
  )
}
const restore = () => page.getByRole('switch', { name: 'Restore tabs on startup' })
try {
  await open()
  assert.equal((await state()).restoreTabs, false)
  await go('/draft?test=regular-sample', '/draft fresh')
  await writeDraft()
  await shortcut('E')
  await button('New Space')
  await page.getByLabel('Space name').fill('Studio')
  await button('Code')
  await button('Forest')
  await snapshot('space-editor')
  await button('Create Space')
  await page.getByRole('button', { name: 'Spaces · Studio' }).waitFor()
  assert.equal((await state()).prefs.theme, 'Forest')
  await go('/projects', '/projects regular')
  await spaces()
  await button('Switch to Personal')
  assert.equal((await state()).prefs.theme, 'Amethyst')
  await spaces()
  await page.getByTitle('Move current tab to Studio').click()
  await page.locator('.home').waitFor()
  await spaces()
  await snapshot('spaces')
  await button('Switch to Studio')
  const draft = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(
      'document.querySelector("input").value',
    ),
  )
  assert.equal(draft, 'still editing')
  const studio = await state()
  const draftId = studio.active
  const projectId = studio.tabs.find((t) => t.id !== draftId).id
  await send({ type: 'pin', id: draftId })
  await send({ type: 'mute', id: draftId })
  await send({ type: 'panel', panel: 'tabs' })
  await send({ type: 'position', id: draftId, x: 114, y: 140 })
  await send({ type: 'split', id: projectId })
  await send({ type: 'ratio', value: 0.63 })
  await page.locator('.pane.current').waitFor()
  assert.equal(existsSync(sessionFile), false)
  console.log('Moved a live page with its draft intact, checked per-Space themes and opt-in default')
  await spaces()
  await button('Switch to Personal')
  await go('/start', '/start regular')
  await shortcut('N')
  await page.locator('.private-note').waitFor()
  await snapshot('private')
  assert.equal(await page.locator('.toast').count(), 0)
  await send({ type: 'panel', panel: 'commands' })
  assert.deepEqual((await state()).otherTabs, [])
  await send({ type: 'panel', panel: null })
  await go('/temporary?test=private-sample', '/temporary fresh')
  await writeDraft()
  await send({ type: 'bookmark' })
  await send({ type: 'pref', key: 'adBlock', value: false })
  await send({ type: 'panel', panel: 'history' })
  assert.deepEqual((await state()).history, [])
  await send({ type: 'panel', panel: 'vault' })
  assert.notEqual((await state()).panel, 'vault')
  await send({ type: 'endPrivate' })
  const regular = await state()
  assert.equal(regular.space, 'personal')
  assert.equal(regular.prefs.adBlock, true)
  assert.deepEqual(regular.prefs.bookmarks, [])
  await send({ type: 'private' })
  await go('/temporary?test=private-sample', '/temporary fresh')
  await send({ type: 'close', id: (await state()).active })
  assert.equal((await state()).space, 'personal')
  await spaces()
  assert.equal(await restore().isChecked(), false)
  await setRestore(true)
  await button('Open Private')
  await go('/secret?test=private-sample', '/secret fresh')
  await send({ type: 'chooseSpace', space: 'personal' })
  await send({ type: 'panel', panel: 'commands' })
  assert.equal(
    (await state()).otherTabs.some((tab) => tab.url.includes('private-sample')),
    false,
  )
  await send({ type: 'private' })
  console.log('Private storage, history, bookmarks, vault guard, blocker preferences and teardown passed')
  await quit()
  const file = await readFile(sessionFile)
  assert.ok(file.length > 0)
  assert.equal(file.includes('regular-sample'), false)
  assert.equal(file.includes('private-sample'), false)
  const catalog = await readFile(join(profile, 'spaces.json'), 'utf8')
  assert.equal(catalog.includes(base), false)
  hits.length = 0
  await open()
  await page.getByTitle('/start regular', { exact: true }).waitFor()
  const reopened = await state()
  assert.equal(reopened.spaces.length, 2)
  assert.equal(reopened.space, 'personal')
  assert.equal(reopened.restoreTabs, true)
  assert.equal(reopened.restoreError, '')
  assert.deepEqual(hits, ['/start'])
  await send({ type: 'panel', panel: 'commands' })
  const query = page.getByRole('combobox', { name: 'Search commands and pages' })
  await query.fill('studio /projects')
  await page.getByRole('option').filter({ hasText: 'Studio' }).waitFor()
  assert.deepEqual(hits, ['/start'])
  await query.press('Enter')
  await page.getByTitle('/draft regular', { exact: true }).waitFor()
  await page.getByTitle('/projects regular', { exact: true }).waitFor()
  const saved = await state()
  assert.deepEqual(saved.split, { ids: [draftId, projectId], ratio: 0.63 })
  assert.equal(saved.tabs[0].pinned, true)
  assert.equal(saved.tabs[0].muted, true)
  assert.deepEqual(saved.tabs[0].position, { x: 114, y: 140 })
  assert.equal(saved.prefs.theme, 'Forest')
  assert.deepEqual(hits.sort(), ['/draft', '/projects', '/start'])
  console.log('Protected restart restored split, mute, pin and canvas position, loaded only visible tabs')
  await spaces()
  await setRestore(false)
  await page.getByTitle('Edit Studio').click()
  await button('Merge…')
  await button('Merge tabs')
  const merged = await state()
  assert.equal(merged.space, 'personal')
  assert.equal(merged.spaces.length, 1)
  assert.equal(merged.tabs.length, 3)
  await quit()
  assert.equal(existsSync(sessionFile), false)
  await open()
  await page.locator('.home').waitFor()
  assert.equal((await state()).tabs.length, 1)
  console.log('Merge preserved live tabs and disabling restore removed the session across restart')
  await spaces()
  await setRestore(true)
  await quit()
  const unreadable = Buffer.from('test unreadable session')
  await writeFile(sessionFile, unreadable)
  await open()
  assert.match((await state()).restoreError, /paused/)
  await quit()
  assert.deepEqual(await readFile(sessionFile), unreadable)
  console.log('Unreadable restore files survive restart without being overwritten')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 480))
    await snapshot('spaces-failure').catch(() => {})
  }
  throw error
} finally {
  if (app) await app.close()
  server.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
