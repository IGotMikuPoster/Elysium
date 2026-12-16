import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/cleanup-lifecycle-'))
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const shortcut = (keyCode, modifiers = []) =>
  app.evaluate(
    ({ BrowserWindow, webContents }, { keyCode, modifiers }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.focus()
      const wc = webContents.getFocusedWebContents() ?? win.webContents
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers })
    },
    { keyCode, modifiers },
  )

const panel = () => page.locator('.cleanup-panel')
const call = (id, req) => page.evaluate(({ id, req }) => window.elysium.cleanup(id, req), { id, req })
const hits = () => app.evaluate(({ app }) => app.hits)
const base = 'https://cleanup.test/'
const tab = async (id) => (await state()).tabs.find((item) => item.id === id)
const row = async (id) => (await state()).memory.find((item) => item.id === id)
async function until(description, check) {
  const end = Date.now() + 6500
  do {
    const value = await check()
    if (value) return value
    await delay(30)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + description)
}
async function visit(name, target = 'new') {
  const url = base + name
  await send({ type: 'navigate', value: url, target })
  const native = await until('native page ' + name, () =>
    app.evaluate(
      ({ webContents }, url) =>
        webContents.getAllWebContents().find((wc) => wc.getURL() === url && !wc.isLoading())?.id,
      url,
    ),
  )
  return { native, id: (await state()).active }
}
function run(site, code) {
  return app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id).executeJavaScript(code), {
    id: site.native,
    code,
  })
}
async function show() {
  await send({ type: 'panel', panel: 'cleanup' })
  await panel().waitFor()
  return (await state()).cleanup
}
async function dismiss() {
  await send({ type: 'panel', panel: null })
  await panel().waitFor({ state: 'detached' })
}
async function review(id, tabs, mode = 'all', minutes = 30) {
  const { memory } = await state()
  const targets = tabs.map((t) => ({ id: t.id, revision: memory.find((row) => row.id === t.id).revision }))
  return call(id, { type: 'review', mode, minutes, targets })
}
async function close(id, tabs, mode, minutes) {
  const plan = await review(id, tabs, mode, minutes)
  assert.ok(plan.token, JSON.stringify(plan))
  assert.equal(plan.count, tabs.length)
  return call(id, { type: 'close', token: plan.token })
}
async function menu(anchor, label, mode) {
  await send({ type: 'tabMenu', id: anchor.id })
  await app.evaluate(({ app }, label) => {
    const item = app.menu.items.find((item) => item.label === label)
    if (!item?.enabled) throw new Error(label)
    item.click()
  }, label)
  await panel().waitFor()
  const { cleanup } = await state()
  assert.equal(cleanup.anchor, anchor.id)
  assert.equal(cleanup.mode, mode)
  return cleanup.id
}

try {
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, session, Menu, BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.clock = Date.now()
    Date.now = () => app.clock
    app.hits = []
    Menu.prototype.popup = function () {
      app.menu = this
    }
    const serve = (s) =>
      s.protocol.handle('https', ({ url }) => {
        const name = new URL(url).pathname.slice(1)
        if (name === 'favicon.ico') return new Response(null, { status: 204 })
        app.hits.push(url)
        const guarded = `<button style="width:300px;height:120px">Start</button><script>
      document.querySelector('button').onclick=()=>{
        window.started=true
        window.addEventListener('beforeunload',event=>{
          window.attempt=true
          event.preventDefault()
          event.returnValue=true
        })
      }
      </script>`
        const body = name === 'editor' ? guarded : '<input id="draft"><div style="height:6000px"></div>'
        return new Response('<!doctype html><title>' + name + '</title>' + body, {
          headers: { 'content-type': 'text/html' },
        })
      })
    serve(session.fromPartition('persist:sites'))
    app.on('session-created', serve)
  })
  const editor = await visit('editor', 'current')
  await run(
    editor,
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
  )
  await app.evaluate(({ webContents }, id) => {
    const wc = webContents.fromId(id)
    wc.focus()
    wc.sendInputEvent({ type: 'mouseMove', x: 45, y: 40 })
    for (const type of ['mouseDown', 'mouseUp'])
      wc.sendInputEvent({ type, x: 45, y: 40, button: 'left', clickCount: 1 })
  }, editor.native)
  await until('editor activation', () =>
    run(editor, 'window.started && navigator.userActivation.hasBeenActive'),
  )
  const left = await visit('left')
  const anchor = await visit('anchor')
  const article = await visit('chapter-1')
  await visit('chapter-2', 'current')
  await run(article, 'window.scrollTo(0,1234)')
  await until('article position', () => run(article, 'scrollY===1234'))
  const draft = await visit('draft')
  const current = await visit('current')
  const original = (await state()).tabs.map((t) => t.id)
  const right = await menu(anchor, 'Close tabs to the right…', 'right')
  assert.equal((await state()).active, current.id)
  for (const t of [current, left, anchor]) assert.ok((await review(right, [t], 'right')).error)
  const first = await review(right, [article], 'right')
  assert.ok(first.token)
  await dismiss()
  const others = await menu(anchor, 'Close other tabs…', 'others')
  assert.ok((await review(others, [anchor], 'all')).error)
  assert.ok((await call(right, { type: 'close', token: first.token })).error)
  assert.ok((await call(others, { type: 'close', token: first.token })).error)
  const second = await review(others, [left], 'others')
  assert.ok(second.token)
  await run(left, "history.replaceState(null, '', '#revised')")
  await until('updated address', async () => (await tab(left.id)).url.endsWith('#revised'))
  assert.ok((await call(others, { type: 'close', token: second.token })).error)
  await dismiss()
  const dup = await menu(anchor, 'Tab cleanup…', 'duplicates')
  assert.ok((await review(dup, [left], 'duplicates')).error)
  assert.ok((await call(dup, { type: 'review', mode: 'all', minutes: 1, targets: [] })).error)
  const third = await review(dup, [draft, article])
  assert.ok(third.token)
  await run(draft, "document.querySelector('input').dispatchEvent(new Event('input',{bubbles:true}))")
  await until('draft detection', async () => (await row(draft.id)).status === 'edited')
  assert.ok((await call(dup, { type: 'close', token: third.token })).error)
  assert.ok((await review(dup, [draft])).error)
  assert.deepEqual(
    (await state()).tabs.map((t) => t.id),
    original,
  )
  await dismiss()
  console.log('Context anchors, stale panels, navigation changes and late edits protected the selection')

  await send({ type: 'split', id: article.id })
  const split = await show()
  assert.ok((await review(split.id, [article])).error)
  assert.ok((await review(split.id, [current])).error)
  await dismiss()
  await send({ type: 'unsplit' })
  await send({ type: 'select', id: current.id })
  await shortcut('W', ['control', 'alt'])
  await panel().waitFor()
  const regular = (await state()).cleanup.id
  assert.ok((await review(regular, [article], 'idle', 30)).error)
  await app.evaluate(({ app }) => {
    app.clock += 31 * 60_000
  })
  const done = await close(regular, [article, editor], 'idle', 30)
  assert.equal(done.count, 1, JSON.stringify(done))
  assert.ok(await run(editor, 'window.attempt'))
  assert.equal((await row(editor.id)).status, 'edited')
  assert.equal(await tab(article.id), undefined)
  assert.equal((await state()).cleanup.undo, 1)
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  const hidden = await visit('private-note', 'current')
  await visit('private-foreground')
  const secret = await show()
  assert.equal(secret.undo, 0)
  assert.ok((await call(regular, { type: 'undo' })).error)
  assert.equal((await close(secret.id, [hidden])).count, 1)
  assert.equal((await state()).cleanup.undo, 1)
  await send({ type: 'endPrivate' })
  await until('return to regular Space', async () => (await state()).space === 'personal')
  const again = await show()
  assert.equal(again.undo, 1)
  assert.ok(!JSON.stringify(await state()).includes('private-note'))
  assert.ok((await call(secret.id, { type: 'undo' })).error)
  const before = await hits()
  assert.equal((await call(again.id, { type: 'undo' })).count, 1)
  assert.ok((await call(again.id, { type: 'undo' })).error)
  assert.deepEqual(
    (await state()).tabs.map((t) => t.id),
    original,
  )
  assert.equal((await tab(article.id)).parked, true)
  assert.deepEqual(await hits(), before)
  await send({ type: 'select', id: article.id })
  const restored = await until('restored native article', () =>
    app.evaluate(
      ({ webContents }, url) =>
        webContents.getAllWebContents().find((w) => w.getURL() === url && !w.isLoading())?.id,
      base + 'chapter-2',
    ),
  )
  await until('restored reading position', () => run({ native: restored }, 'scrollY===1234'))
  assert.deepEqual((await hits()).slice(before.length), [base + 'chapter-2'])
  await send({ type: 'back' })
  await until('restored back stack', async () => (await tab(article.id)).url === base + 'chapter-1')
  await send({ type: 'forward' })
  await until(
    'restored forward stack',
    async () => (await tab(article.id)).url === base + 'chapter-2' && !(await tab(article.id)).loading,
  )
  console.log(
    'Split protection, idle threshold, page refusal, Private isolation and lazy history restoration passed',
  )

  await send({ type: 'select', id: current.id })
  const session = await show()
  assert.equal((await close(session.id, [article])).count, 1)
  await dismiss()
  await shortcut('T', ['control', 'shift'])
  await until('reopened article', async () =>
    (await state()).tabs.some((t) => t.url === base + 'chapter-2' && !t.loading),
  )
  assert.equal((await show()).undo, 0)
  await dismiss()
  const final = await show()
  assert.equal((await close(final.id, [left])).count, 1)
  await send({ type: 'panel', panel: 'history' })
  await page.locator('.history-panel').waitFor()
  const [record] = (await state()).recentlyClosed
  assert.equal(record.url, base + 'left#revised')
  await send({ type: 'closedTab', action: 'forget', space: 'personal', id: record.id })
  assert.equal((await show()).undo, 0)
  console.log('Reopening or forgetting individual tabs discards whole-batch undo')
  await dismiss()

  const baseline = await hits()
  await shortcut('F', ['alt'])
  const browserMenu = page.getByRole('dialog', { name: 'Browser menu' })
  await browserMenu.getByRole('button', { name: 'Pin Tab cleanup to toolbar', exact: true }).click()
  const tool = page.locator('.toolbar [data-tool="cleanup"]')
  await tool.waitFor()
  await browserMenu.getByRole('button', { name: /^Tab cleanup/ }).click()
  await panel().waitFor()
  await dismiss()
  await tool.click()
  await panel().waitFor()
  await dismiss()
  await shortcut('K', ['control'])
  const palette = page.getByLabel('Search commands and pages')
  await palette.fill('close duplicates')
  await palette.press('Enter')
  await panel().waitFor()
  assert.deepEqual(await hits(), baseline)
  assert.equal((await close((await state()).cleanup.id, [anchor])).count, 1)
  await send({ type: 'panel', panel: 'history' })
  const history = page.locator('.history-panel')
  await history.getByRole('button', { name: 'Clear session list', exact: true }).click()
  await history.getByRole('button', { name: 'Clear this Space', exact: true }).click()
  await until('cleared history', async () => !(await state()).recentlyClosed.length)
  assert.equal((await show()).undo, 0)
  assert.deepEqual(errors, [])
  console.log('Menu, toolbar, command search and clearing the Space’s undo record with its history passed')
} catch (error) {
  await page?.screenshot({ path: '.tmp/cleanup-lifecycle-failure.png' }).catch(() => {})
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
