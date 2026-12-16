import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile, readFile, rename, rmdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/switcher-lifecycle-'))
const settings = join(profile, 'preferences.json')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const panel = (panel) => send({ type: 'panel', panel })
const requestLog = () => app.evaluate(({ app }) => app.visits)
const draft = (script) =>
  app.evaluate(
    ({ webContents }, script) =>
      webContents
        .getAllWebContents()
        .find((w) => w.getURL() === 'https://example.test/a')
        .executeJavaScript(script),
    script,
  )

async function start() {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, session }) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.visits = []
    const serve = (s) =>
      s.protocol.handle('https', ({ url }) => {
        const path = new URL(url).pathname
        app.visits.push(path)
        return new Response('<!doctype html><title>' + path + '</title><input id="draft">', {
          headers: { 'content-type': 'text/html', 'cache-control': 'no-store' },
        })
      })
    serve(session.fromPartition('persist:sites'))
    app.on('session-created', serve)
  })
}

async function until(label, check) {
  const end = Date.now() + 6500
  do {
    const s = await state()
    if (check(s)) return s
    await delay(32)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + label)
}
const selected = (id) => until('selection of ' + id, (s) => !s.panel && s.active === id)
const cursor = (id) => until('highlight on ' + id, (s) => s.switcher?.selected === id)
async function visit(path, target) {
  await send({ type: 'navigate', value: 'https://example.test' + path, target })
  const s = await until(path, (s) =>
    s.tabs.some((t) => t.id === s.active && t.title === path && !t.loading && !t.error),
  )
  return s.active
}
const input = (keyCode, modifiers = [], type) =>
  app.evaluate(
    ({ webContents }, [keyCode, modifiers, type]) => {
      const wc = webContents.getFocusedWebContents()
      for (const phase of type ? [type] : ['keyDown', 'keyUp'])
        wc.sendInputEvent({ keyCode, modifiers, type: phase })
    },
    [keyCode, modifiers, type],
  )
const hold = async (reverse = false) => {
  await input('Control', ['control'], 'keyDown')
  await input('Tab', reverse ? ['control', 'shift'] : ['control'])
}
const release = () => input('Control', [], 'keyUp')
async function preference(mode) {
  await panel('themes')
  await page.getByLabel('Ctrl + Tab', { exact: true }).selectOption(mode)
  await until(mode, (s) => s.prefs.switchMode === mode)
  await panel(null)
}
async function sleep(id) {
  await panel('memory')
  const s = await until('ready to sleep', (s) => s.memory.some((m) => m.id === id && m.status === 'ready'))
  const { revision } = s.memory.find((m) => m.id === id)
  const result = await page.evaluate(
    ({ space, id, revision }) => window.elysium.memory(space, { type: 'sleep', targets: [{ id, revision }] }),
    { space: s.space, id, revision },
  )
  assert.equal(result.error, undefined)
  await until('sleeping', (s) => s.tabs.find((t) => t.id === id)?.parked)
  await panel(null)
}

try {
  await writeFile(
    settings,
    JSON.stringify({ hotkeys: { switcher: 'F7', previousTab: 'F8' }, switchMode: 'broken' }),
  )
  await start()
  const initial = await state()
  assert.equal(initial.prefs.switchMode, 'ordered')
  assert.equal(initial.previousTab, undefined)
  const a = await visit('/a'),
    b = await visit('/b', 'new'),
    c = await visit('/c', 'new')
  await send({ type: 'select', id: a })
  await sleep(b)
  await draft(
    'document.querySelector("input").focus(); document.querySelector("input").value="Keep this draft"',
  )
  // Send all phases in one turn so the 180 ms timer cannot expire.
  const quick = async (second) =>
    app.evaluate(({ webContents }, second) => {
      const press = (keyCode, modifiers, type = 'keyDown') =>
        webContents.getFocusedWebContents().sendInputEvent({ keyCode, modifiers, type })
      press('Control', ['control'])
      press('Tab', ['control'])
      press('Tab', ['control'], 'keyUp')
      if (second) press(second, ['control'])
      press('Control', [], 'keyUp')
    }, second)
  await quick('Escape')
  await selected(a)
  assert.equal(await draft('document.hasFocus() && document.activeElement.id === "draft"'), true)
  await quick('Tab')
  await selected(c)
  await quick()
  await selected(a)
  assert.deepEqual(await requestLog(), ['/a', '/b', '/c'])
  await hold()
  const first = await cursor(b)
  assert.equal(first.active, a)
  assert.equal(first.previousTab, c)
  assert.equal(first.tabs.find((t) => t.id === b).parked, true)
  await input('Tab', ['control'])
  await cursor(c)
  await release()
  assert.equal((await selected(c)).previousTab, a)
  assert.deepEqual(await requestLog(), ['/a', '/b', '/c'])
  await hold(true)
  await cursor(b)
  await input('Escape')
  await release()
  await selected(c)
  await input('F8')
  await selected(a)
  assert.equal(await draft('document.querySelector("input").value'), 'Keep this draft')
  console.log(
    'Cycling past a sleeping tab avoided any new request, preserved the draft and skipped cancelled choices',
  )

  await preference('recent')
  await hold()
  const recent = await cursor(c)
  assert.deepEqual(recent.switcher.ids, [a, c, b])
  await send({ type: 'switchTab', id: first.switcher.id, action: { type: 'open', tab: b } })
  assert.equal((await state()).switcher.selected, c)
  await input('Tab', ['control'])
  await cursor(b)
  await input('Tab', ['control', 'shift'])
  assert.equal((await cursor(c)).active, a)
  await release()
  await selected(c)
  await hold()
  await cursor(a)
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].emit('blur')
  })
  await selected(c)
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].emit('focus')
  })
  assert.equal(
    await app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL()),
    'https://example.test/c',
  )
  await release()
  assert.equal((await state()).active, c)
  assert.deepEqual(await requestLog(), ['/a', '/b', '/c'])
  await input('F7')
  assert.equal((await cursor(c)).switcher.held, false)
  await input('End')
  await cursor(b)
  await page.locator('.switcher-grid:focus').waitFor()
  await page.keyboard.press('Enter')
  await selected(b)
  await until('woken tab', (s) =>
    s.tabs.some((t) => t.id === b && !t.parked && !t.loading && t.title === '/b'),
  )
  assert.deepEqual(await requestLog(), ['/a', '/b', '/c', '/b'])
  console.log(
    'Recent mode kept a stable order, ignored stale choices, cancelled on blur and woke only the explicitly selected tab',
  )

  async function checkDraft(name, target, original) {
    const field = page.getByRole('combobox', { name, exact: true })
    if (name === 'Address bar') await input('L', ['control'])
    await field.click()
    await field.fill('A half-written query')
    await field.evaluate((input) => input.setSelectionRange(2, 6, 'backward'))
    await hold()
    await cursor(target)
    await page.locator('.switcher-grid:focus').waitFor()
    await input('Escape', ['control'])
    await release()
    await selected(original)
    await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, name)
    assert.equal(await field.inputValue(), 'A half-written query')
    assert.deepEqual(
      await field.evaluate((input) => [input.selectionStart, input.selectionEnd, input.selectionDirection]),
      [2, 6, 'backward'],
    )
    await field.press('Escape')
  }
  await checkDraft('Address bar', c, b)
  await send({ type: 'split', id: a })
  assert.deepEqual((await selected(a)).split.ids, [b, a])
  await input('PageDown', ['control'])
  assert.deepEqual((await selected(b)).split.ids, [b, a])
  await input('PageUp', ['control'])
  await selected(a)
  await hold()
  await cursor(b)
  await release()
  assert.deepEqual((await selected(b)).split.ids, [b, a])
  await send({ type: 'unsplit' })
  await panel('spaces')
  await send({ type: 'editSpace', name: 'Lab', theme: 'Ocean', icon: 'Study' })
  const lab = await until('new Space', (s) => s.space !== initial.space)
  assert.equal(lab.previousTab, undefined)
  await input('F7')
  assert.deepEqual((await cursor(lab.active)).switcher.ids, [lab.active])
  await input('Escape')
  await send({ type: 'new' })
  const second = await until('second new tab', (s) => s.tabs.length === 2)
  await checkDraft('Search the web', lab.active, second.active)
  await send({ type: 'chooseSpace', space: initial.space })
  assert.equal((await selected(b)).previousTab, a)
  await send({ type: 'private' })
  const priv = await until('private', (s) => s.space === 'private')
  assert.equal(priv.previousTab, undefined)
  assert.equal(priv.prefs.switchMode, 'recent')
  const p = await visit('/p'),
    q = await visit('/q', 'new')
  await hold()
  assert.deepEqual((await cursor(p)).switcher.ids, [q, p])
  await release()
  await selected(p)
  await preference('instant')
  await hold()
  await selected(q)
  await release()
  await send({ type: 'endPrivate' })
  const back = await selected(b)
  assert.equal(back.previousTab, a)
  assert.equal(back.prefs.switchMode, 'recent')
  await send({ type: 'private' })
  assert.equal((await until('fresh private Space', (s) => s.space === 'private')).previousTab, undefined)
  await send({ type: 'endPrivate' })
  await selected(b)
  console.log(
    'Page Up and Down switched immediately, split panes stayed paired and each Space kept separate recent tabs',
  )

  await send({ type: 'pref', key: 'switchMode', value: 'invalid' })
  assert.equal((await state()).prefs.switchMode, 'recent')
  await rename(settings, settings + '.old')
  await mkdir(settings)
  try {
    await send({ type: 'pref', key: 'switchMode', value: 'instant' })
    await page.getByText('Could not save your tab switching setting.', { exact: true }).waitFor()
    assert.equal((await state()).prefs.switchMode, 'recent')
  } finally {
    await rmdir(settings)
    await rename(settings + '.old', settings)
  }
  const exit = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await exit
  app = undefined
  const prefs = JSON.parse(await readFile(settings, 'utf8'))
  assert.equal(prefs.switchMode, 'recent')
  assert.equal(prefs.previousTab, undefined)
  assert.equal(prefs.switcher, undefined)
  await start()
  const restarted = await state()
  assert.equal(restarted.prefs.switchMode, 'recent')
  assert.equal(restarted.previousTab, undefined)
  assert.deepEqual(errors, [])
  console.log('A failed save kept the chosen mode and only the regular preference survived restart')
} catch (error) {
  if (page && !page.isClosed()) {
    const { panel, active, previousTab, switcher, prefs, space } = await state()
    console.error({ panel, active, previousTab, switcher, mode: prefs.switchMode, space, errors })
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
