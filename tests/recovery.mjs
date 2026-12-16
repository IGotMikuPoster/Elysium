import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/recovery-'))
const dns = 'https://atlas.test/routes/highlands?map=summer#skye'
const retryPath = '/return?view=map'
const requests = []
const errors = []
let app, page
let ready = false
let delayRetry = false
let previewReady = false

// Real HTTP responses, a real connection loss, and DNS failures confined to
// this test browser. No website or external name resolver is needed.
const server = createServer((req, res) => {
  const path = req.url
  requests.push(path)
  if (path === '/pending' || (delayRetry && path === retryPath)) return
  if (path === retryPath && !ready) return req.socket.destroy()
  if (path === '/preview' && !previewReady) return req.socket.destroy()
  const frame = path === '/frame' ? '<iframe src="https://broken.test/"></iframe>' : ''
  const missing = path === '/gone'
  const title = missing ? 'Our own 404' : path === retryPath ? 'Welcome back' : 'Field notes'
  res.writeHead(missing ? 404 : 200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
  const link =
    path === '/notes' ? '<a href="/preview" style="position:fixed;left:8px;top:8px">Preview map</a>' : ''
  res.end(
    '<!doctype html><title>' + title + '</title><h1>' + title + '</h1><input id="draft">' + frame + link,
  )
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const origin = 'http://127.0.0.1:' + server.address().port
const count = (path) => requests.filter((target) => target === path).length
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const go = (value, target) => send({ type: 'navigate', value, target })
const notice = () => page.locator('.recovery-panel')
const action = (name) => notice().getByRole('button', { name, exact: true })
const address = () => page.getByRole('combobox', { name: 'Address bar', exact: true })
const active = (s) => s.tabs.find((t) => t.id === s.active)
const recover = (tab, action) => send({ type: 'recover', id: tab.recovery.id, tab: tab.id, action })
const views = () =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children.map((v) => v.webContents?.getURL()),
  )
const draft = (script) =>
  app.evaluate(
    ({ webContents }, { url, script }) =>
      webContents
        .getAllWebContents()
        .find((w) => w.getURL() === url)
        .executeJavaScript(script),
    { url: origin + '/notes', script },
  )

async function until(label, check) {
  const end = Date.now() + 7500
  do {
    const s = await state()
    const tab = active(s)
    if (check(tab, s)) return tab
    await delay(32)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + label)
}
async function loaded(url, title) {
  const tab = await until(title, (t) => t.url === url && t.title === title && !t.loading && !t.error)
  assert.equal(tab.recovery, undefined)
  await notice().waitFor({ state: 'detached' })
  return tab
}
async function failed(url, kind, oldId) {
  const tab = await until(
    kind + ' error',
    (t) => t.url === url && !t.loading && t.error && t.recovery?.id && t.recovery.id !== oldId,
  )
  await page.locator('.recovery-panel[data-kind="' + kind + '"]').waitFor()
  const status = notice().getByRole('status')
  assert.equal(await notice().locator('.recovery-host').innerText(), new URL(url).hostname)
  const heading = await status.getByRole('heading').innerText()
  assert.ok(heading.length > 5 && !heading.includes('ERR_'))
  assert.equal(await notice().locator('code').innerText(), tab.error)
  assert.equal(await action('Go back').count(), tab.recovery.back ? 1 : 0)
  assert.equal(await action('Open saved copy').count(), 0)
  assert.ok(await action('Try again').isEnabled())
  return tab
}
async function size(width, height) {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [width, height],
  )
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
}
async function fit(name) {
  await page.mouse.move(8, 160)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/recovery' + name + '.png', caret: 'hide', animations: 'disabled' })
  const clipped = await notice().evaluate((el) => {
    const box = el.getBoundingClientRect()
    const issues = []
    if (
      box.left < 0 ||
      box.top < 0 ||
      box.right > innerWidth + 1 ||
      box.bottom > innerHeight + 1 ||
      el.scrollWidth > el.clientWidth + 1
    )
      issues.push('panel')
    for (const node of el.querySelectorAll('button,h2,p')) {
      const rect = node.getBoundingClientRect()
      if (
        rect.left < box.left - 1 ||
        rect.right > box.right + 1 ||
        node.scrollWidth > node.clientWidth + 1 ||
        (el.scrollHeight <= el.clientHeight + 1 && (rect.top < box.top - 1 || rect.bottom > box.bottom + 1))
      )
        issues.push(node.textContent)
    }
    return issues
  })
  assert.deepEqual(clipped, [])
}
async function edit(expected) {
  await action('Edit address').click()
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Address bar')
  assert.equal(await address().inputValue(), expected)
  assert.deepEqual(await address().evaluate((el) => [el.selectionStart, el.selectionEnd]), [
    0,
    expected.length,
  ])
}

try {
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.subframeFailure = false
    app.on('web-contents-created', (_e, w) => {
      w.on('did-fail-load', (_e, _code, error, url, main) => {
        if (!main && url === 'https://broken.test/' && error === 'ERR_NAME_NOT_RESOLVED')
          app.subframeFailure = true
      })
    })
  })
  await size(1280, 820)
  await go(origin + '/start')
  const first = await loaded(origin + '/start', 'Field notes')
  await go(dns)
  const missing = await failed(dns, 'address')
  assert.equal(missing.id, first.id)
  assert.equal(missing.error, 'ERR_NAME_NOT_RESOLVED')
  assert.equal(missing.recovery.back, true)
  assert.doesNotMatch(await notice().innerText(), /highlands|summer|skye/)
  assert.deepEqual(await views(), [])
  await fit('')
  await edit(dns)
  await address().press('Escape')
  await action('Go back').click()
  const previous = await loaded(first.url, first.title)
  assert.equal(previous.forward, true)
  await page.getByTitle('Forward (Alt + Right)', { exact: true }).click()
  const again = await failed(dns, 'address', missing.recovery.id)
  assert.equal(again.id, missing.id)
  for (const verb of ['retry', 'edit', 'back', 'offline']) await recover(missing, verb)
  await recover(again, 'unknown')
  assert.equal(active(await state()).recovery?.id, again.recovery.id)
  assert.equal(await address().evaluate((el) => document.activeElement === el), false)
  console.log(
    'DNS failure exposed only the hostname in the panel. Edit, Back and Forward preserved the exact address and ignored stale actions',
  )

  await send({ type: 'panel', panel: 'history' })
  await recover(again, 'retry')
  const journal = await state()
  assert.equal(journal.panel, 'history')
  assert.equal(active(journal).recovery, undefined)
  assert.deepEqual([...new Set(journal.history.map((t) => t.url))], [first.url])
  assert.equal(journal.history[0].title, first.title)
  await send({ type: 'panel', panel: 'themes' })
  await page.getByRole('button', { name: 'Blossom', exact: true }).click()
  await page.locator('.app[data-tone=light]').waitFor()
  await send({ type: 'panel', panel: null })
  await size(800, 540)
  await notice().waitFor()
  const refreshed = active(await state())
  assert.notEqual(refreshed.recovery.id, again.recovery.id)
  await recover(again, 'back')
  assert.equal(active(await state()).recovery?.id, refreshed.recovery.id)
  await fit('-small')
  await send({ type: 'split' })
  await page.locator('.pane-home').waitFor()
  await fit('-split')
  await send({ type: 'verticalTabs' })
  await send({ type: 'ratio', value: 0.28 })
  await page.locator('.splitter[aria-valuenow="28"]').waitFor()
  await fit('-narrow')
  await send({ type: 'verticalTabs' })
  await send({ type: 'unsplit' })
  await notice().waitFor({ state: 'detached' })
  await recover(refreshed, 'retry')
  assert.equal(active(await state()).url, '')
  console.log('Compact light, split, and narrow sidebar layouts kept the recovery controls accessible')

  await go(origin + '/pending')
  await until('request to cancel', (t) => t.loading && count('/pending') > 0)
  await send({ type: 'reload' })
  await until('cancelled navigation', (t) => !t.loading)
  assert.equal(active(await state()).error, undefined)
  assert.equal(active(await state()).recovery, undefined)
  await go(origin + '/gone')
  await loaded(origin + '/gone', 'Our own 404')
  assert.deepEqual(await views(), [origin + '/gone'])
  await go(origin + '/frame')
  await loaded(origin + '/frame', 'Field notes')
  assert.ok(await app.evaluate(({ app }) => app.subframeFailure))
  assert.deepEqual(await views(), [origin + '/frame'])
  console.log('Cancelled requests, 404 response bodies and failing child frames avoided the recovery panel')

  await go(origin + '/notes')
  const notes = await loaded(origin + '/notes', 'Field notes')
  await draft('document.getElementById("draft").value="Keep this draft"')
  await app.evaluate(async ({ webContents }, url) => {
    const wc = webContents.getAllWebContents().find((w) => w.getURL() === url)
    wc.focus()
    await wc.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>resolve(true)))')
    for (const type of ['mouseDown', 'mouseUp'])
      wc.sendInputEvent({ type, button: 'left', clickCount: 1, x: 22, y: 15, modifiers: ['alt'] })
  }, notes.url)
  const preview = page.locator('.peek-error[role="alert"]')
  await preview.getByRole('heading', { name: 'Couldn’t reach this site' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Keep tab', exact: true }).isEnabled(), false)
  assert.equal((await state()).active, notes.id)
  previewReady = true
  await preview.getByRole('button', { name: 'Try again' }).click()
  await until(
    'working link preview',
    (_tab, s) => s.peek?.url === origin + '/preview' && !s.peek.loading && !s.peek.error,
  )
  await page.getByRole('button', { name: 'Close preview', exact: true }).click()
  await loaded(notes.url, notes.title)
  assert.equal(await draft('document.getElementById("draft").value'), 'Keep this draft')
  console.log('Retrying a failed link preview left the source page and draft in place')
  const returnUrl = origin + retryPath + '#island'
  await go(returnUrl, 'split')
  const lost = await failed(returnUrl, 'connection')
  assert.equal(lost.recovery.back, false)
  assert.deepEqual((await state()).split.ids, [notes.id, lost.id])
  assert.deepEqual(await views(), [notes.url])
  await action('Try again').click()
  const second = await failed(returnUrl, 'connection', lost.recovery.id)
  assert.equal(second.id, lost.id)
  const attempts = count(retryPath)
  assert.ok(attempts >= 2)
  await send({ type: 'select', id: notes.id })
  await page.waitForFunction((url) => document.querySelector('.address input')?.value === url, notes.url)
  await recover(lost, 'retry')
  await recover({ ...second, id: notes.id }, 'retry')
  assert.equal((await state()).active, notes.id)
  await edit(returnUrl)
  assert.equal((await state()).active, lost.id)
  await address().press('Escape')
  assert.equal(count(retryPath), attempts)
  delayRetry = true
  await action('Try again').click()
  const pending = await until(
    'pending retry',
    (t) => t.loading && t.recovery?.id && count(retryPath) > attempts,
  )
  assert.deepEqual(await views(), [notes.url])
  await action('Stop loading').waitFor()
  await recover(second, 'retry')
  assert.equal((await state()).tabs.find((t) => t.id === lost.id).loading, true)
  await action('Stop loading').click()
  const stopped = await failed(returnUrl, 'connection', pending.recovery.id)
  await recover(pending, 'stop')
  assert.equal(active(await state()).recovery.id, stopped.recovery.id)
  const tries = count(retryPath)
  console.log(
    'Stopping a slow retry left the error controls available and kept the native error page detached',
  )
  delayRetry = false
  ready = true
  await action('Try again').press('Enter')
  const returned = await loaded(returnUrl, 'Welcome back')
  assert.equal(returned.id, lost.id)
  assert.equal(count(retryPath), tries + 1)
  await recover(second, 'retry')
  assert.deepEqual((await state()).split.ids, [notes.id, lost.id])
  assert.deepEqual((await views()).sort(), [notes.url, returned.url].sort())
  assert.equal(await draft('document.getElementById("draft").value'), 'Keep this draft')
  assert.equal(count('/notes'), 1)
  assert.equal(count(retryPath), tries + 1)
  console.log(
    'Retry after a real disconnect restored only the failed pane, preserving the adjacent live page and its draft',
  )

  await send({ type: 'private' })
  await until('Private', (_t, s) => s.space === 'private')
  await go(dns)
  const priv = await failed(dns, 'address')
  assert.equal(priv.recovery.saved, undefined)
  assert.equal(priv.recovery.back, false)
  await recover(again, 'edit')
  assert.equal(active(await state()).id, priv.id)
  await send({ type: 'endPrivate' })
  await until('regular Space', (t, s) => s.space !== 'private' && t.id === returned.id)
  await recover(priv, 'retry')
  assert.equal(active(await state()).id, returned.id)
  assert.deepEqual(errors, [])
  console.log(
    'Fresh Private failures offered no saved article or history and actions stayed scoped to the current Space',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: '.tmp/recovery-failure.png' }).catch(() => {})
    const { space, active, tabs, panel, split } = await state()
    console.dir({ space, active, tabs, panel, split, errors, requests }, { depth: 4 })
  }
  throw error
} finally {
  await app?.close()
  server.closeAllConnections()
  server.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
