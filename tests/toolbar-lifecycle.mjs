import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'
import { defaultToolbar, privateToolbar } from '../src/toolbar-model.ts'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/toolbar-lifecycle-'))
const settings = join(profile, 'preferences.json')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const current = async () => (await state()).prefs.toolbar
const disk = async () => JSON.parse(await readFile(settings, 'utf8')).toolbar
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const call = (id, value) => page.evaluate(({ id, value }) => window.elysium.toolbar(id, value), { id, value })
const dialog = (name) => page.getByRole('dialog', { name, exact: true })
const button = (name, area = page) => area.getByRole('button', { name, exact: true })
const editor = () => dialog('Customize toolbar')
const menu = () => dialog('Browser menu')
const more = () => dialog('More tools')
const pin = (name, on = true) =>
  button((on ? 'Pin ' : 'Unpin ') + name + (on ? ' to toolbar' : ' from toolbar'), menu())
const tool = (id, area = page.locator('.toolbar')) => area.locator('[data-tool="' + id + '"]')
const gone = (area) => area.waitFor({ state: 'detached' })
const panes = () =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children.map((c) => [c.webContents.id, c.getBounds()]),
  )
async function shot(name) {
  await page.mouse.move(8, 110)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/toolbar-' + name + '.png', animations: 'disabled', caret: 'hide' })
}
async function size(width, height) {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [width, height],
  )
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
}
async function shortcut(keyCode, modifiers = []) {
  await app.evaluate(
    ({ BrowserWindow, webContents }, { keyCode, modifiers }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.focus()
      const wc = webContents.getFocusedWebContents() ?? win.webContents
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers })
    },
    { keyCode, modifiers },
  )
}
async function edit() {
  await shortcut('T', ['control', 'alt'])
  await editor().waitFor()
  const id = (await state()).toolbarId
  assert.ok(id)
  return id
}
async function layout(next) {
  const id = await edit()
  assert.deepEqual(await call(id, next), {})
  await gone(editor())
  assert.deepEqual(await current(), next)
}
async function activate(id) {
  await button('More tools').click()
  await tool(id, more()).click()
  await gone(more())
}

try {
  await writeFile(settings, JSON.stringify({ toolbar: ['spaces', 'spaces'], engine: 'Bing' }))
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, session, clipboard, BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].focus()
    clipboard.writeText = async (text) => {
      app.copied = text
    }
    session.fromPartition('persist:sites').protocol.handle(
      'https',
      ({ url }) =>
        new Response('<title>' + new URL(url).hostname + '</title><input id="draft">', {
          headers: { 'Content-Type': 'text/html' },
        }),
    )
  })
  await size(1230, 830)
  assert.deepEqual(await current(), defaultToolbar)
  assert.equal((await state()).prefs.engine, 'Bing')
  await shortcut('F', ['alt'])
  await menu().waitFor()
  const menuId = (await state()).toolbarId
  assert.ok((await call(menuId, ['tabs'])).error)
  await page.keyboard.press('End')
  assert.equal(await menu().locator('button:focus').innerText(), 'Clear browsing data')
  await page.keyboard.press('Home')
  await pin('Tab canvas').click()
  await pin('Tab canvas', false).waitFor()
  await tool('tabs').waitFor()
  assert.deepEqual(await disk(), [...defaultToolbar, 'tabs'])
  await page.keyboard.press('Enter')
  await pin('Tab canvas').waitFor()
  assert.deepEqual(await disk(), defaultToolbar)
  await button('Close menu').click()
  await gone(menu())
  await shortcut('K', ['control'])
  const search = page.getByLabel('Search commands and pages')
  await search.fill('customize toolbar')
  await search.press('Enter')
  await editor().waitFor()
  const old = (await state()).toolbarId
  assert.ok((await call(menuId, 'tabs')).error)
  for (const value of [
    null,
    'split',
    ['privateOptions'],
    ['invalid'],
    ['bookmarks', 'bookmarks'],
    ['vault', false],
  ]) {
    assert.ok((await call(old, value)).error)
  }
  await button('Focus', editor()).click()
  await rename(settings, settings + '.original')
  await mkdir(settings)
  try {
    await button('Apply', editor()).click()
    await editor().getByRole('alert').waitFor()
    assert.deepEqual(await current(), defaultToolbar)
  } finally {
    await rmdir(settings)
    await rename(settings + '.original', settings)
  }
  await button('Apply', editor()).click()
  await gone(editor())
  assert.deepEqual(await disk(), ['commands', 'fullscreen'])
  assert.ok((await call(old, [])).error)
  console.log(
    'Toolbar menu pins, command search, damaged settings, invalid and stale edits, and write retry passed',
  )

  // A second Space has a separate theme and shares the regular toolbar.
  await send({ type: 'panel', panel: 'spaces' })
  await dialog('Spaces').waitFor()
  await send({ type: 'editSpace', name: 'Morning', theme: 'Pearl', icon: 'Orbit' })
  await page.locator('.app[data-theme=Pearl]').waitFor()
  assert.deepEqual(await current(), ['commands', 'fullscreen'])
  await button('Customize').click()
  await button('Customize toolbar', dialog('Customize')).click()
  await editor().waitFor()
  await button('Classic', editor()).click()
  await shot('light')
  await button('Apply', editor()).click()
  await gone(editor())
  const outdated = await edit()
  await button('Research', editor()).click()
  await send({ type: 'chooseSpace', space: 'personal' })
  await gone(editor())
  await page.locator('.app[data-theme=Amethyst]').waitFor()
  assert.ok((await call(outdated, [])).error)
  assert.deepEqual(await current(), defaultToolbar)
  assert.deepEqual(await disk(), defaultToolbar)
  console.log(
    'Customize entry point, shared regular toolbar and pending edits across differently themed Spaces passed',
  )

  const tools = [
    'split',
    'vault',
    'bookmarks',
    'capture',
    'print',
    'mute',
    'verticalTabs',
    'copyLink',
    'fullscreen',
    'find',
    'media',
    'downloads',
  ]
  await layout(tools)
  await size(800, 540)
  await button('More tools').waitFor()
  assert.ok(await tool('capture').isDisabled())
  await button('More tools').click()
  await more().waitFor()
  assert.ok(await tool('copyLink', more()).isDisabled())
  await page.keyboard.press('ArrowDown')
  assert.equal(await more().locator('button:focus').getAttribute('data-tool'), 'verticalTabs')
  await size(1250, 830)
  await gone(more())
  assert.equal((await state()).panel, null)
  await tool('downloads').waitFor()
  await send({ type: 'navigate', value: 'https://draft.test/?utm_source=test&kept=1' })
  await page.locator('.tab.selected').getByTitle('draft.test', { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  const draft = (code) =>
    app.evaluate(
      ({ webContents }, code) =>
        webContents
          .getAllWebContents()
          .find((w) => w.getURL().startsWith('https://draft.test/'))
          .executeJavaScript(code),
      code,
    )
  await draft('document.querySelector("input").value="still here"')
  await button('Menu').click()
  await menu().waitFor()
  assert.ok(await pin('Tab canvas').isDisabled())
  assert.ok((await call((await state()).toolbarId, 'tabs')).error)
  await shot('menu')
  await size(800, 540)
  await shot('menu-small')
  assert.ok(
    await menu().evaluate(
      (el) => el.clientWidth >= el.scrollWidth && el.getBoundingClientRect().bottom <= innerHeight,
    ),
  )
  await button('Close menu').click()
  await activate('mute')
  assert.ok((await state()).tabs.find((t) => t.url.startsWith('https://draft.test/')).muted)
  await activate('verticalTabs')
  await page.locator('.tab-rail').waitFor()
  await activate('verticalTabs')
  await gone(page.locator('.tab-rail'))
  await activate('copyLink')
  assert.equal(await app.evaluate(({ app }) => app.copied), 'https://draft.test/?kept=1')
  await activate('find')
  await page.locator('.find-field').waitFor()
  await shortcut('Escape')
  await gone(page.locator('.find-field'))
  await activate('fullscreen')
  await page.locator('.app[data-fullscreen]').waitFor()
  await shortcut('Escape')
  await page.locator('.toolbar:visible').waitFor()
  await size(800, 540)
  await button('More tools').click()
  await more().waitFor()
  await shot('overflow')
  await button('Customize toolbar', more()).click()
  await editor().waitFor()
  await button('Cancel', editor()).click()
  assert.equal(await draft('document.querySelector("input").value'), 'still here')
  console.log(
    'Live overflow resizing, keyboard navigation, disabled tools, media mute, layout, link copy, Find and full screen passed',
  )

  await tool('split').click()
  const alongside = page.getByLabel('Search or open alongside')
  await alongside.fill('https://notes.test/')
  await alongside.press('Enter')
  await page.locator('.pane.current').waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  const before = await panes()
  assert.equal(before.length, 2)
  const regular = ['split', 'vault', 'wallpaper', 'readingList', 'saved', 'media', 'history']
  await layout(regular)
  await page.locator('.pane.current').waitFor()
  assert.deepEqual(await panes(), before)
  assert.equal(await draft('document.querySelector("input").value'), 'still here')
  const last = await edit()
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.deepEqual(await current(), privateToolbar(regular))
  await tool('privateOptions').click()
  await dialog('Spaces').waitFor()
  await shortcut('Escape')
  await gone(dialog('Spaces'))
  const temporary = await edit()
  assert.ok((await call(last, ['tabs'])).error)
  for (const id of ['vault', 'wallpaper', 'readingList', 'saved']) {
    assert.ok((await call(temporary, [id])).error)
    assert.equal(await tool(id, editor()).count(), 0)
  }
  await button('Media', editor()).click()
  await button('Apply', editor()).click()
  await gone(editor())
  assert.ok((await current()).includes('mute'))
  await button('Menu').click()
  await pin('Tab groups').click()
  await pin('Tab groups', false).waitFor()
  assert.deepEqual(await disk(), regular)
  await send({ type: 'endPrivate' })
  await page.locator('.pane.current').waitFor()
  assert.deepEqual(await current(), regular)
  assert.deepEqual(await panes(), before)
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.deepEqual(await current(), privateToolbar(regular))
  assert.deepEqual(errors, [])
  console.log(
    'Split views and draft survived edits. Private tool limits, temporary layout and clean re-entry passed',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1000), errors)
    await shot('lifecycle-failure').catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
