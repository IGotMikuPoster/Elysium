import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/capture-lifecycle-'))
const output = join(profile, 'prior.png')
const url = 'https://lake.test/view'
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const submit = (id, request) =>
  page.evaluate(({ id, request }) => window.elysium.capture(id, request), { id, request })
const editor = () => page.locator('.capture-panel')
const ready = () => page.locator('.capture-panel[data-state=ready]').waitFor()
const button = (name) => editor().getByRole('button', { name, exact: true })
const dismissed = () => editor().waitFor({ state: 'detached' })
const execute = (code) => app.evaluate(({ app }, code) => app.site.executeJavaScript(code), code)
const calls = () => app.evaluate(({ app }) => app.calls)
const visible = { type: 'preview', mode: 'visible' }
const edits = { redactions: [] }

async function visit() {
  await send({ type: 'navigate', value: url })
  await page.locator('.tab.selected').getByTitle('Lake survey', { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
}
async function coordinates(label, x, y, w, h) {
  await button('Set coordinates').click()
  const modal = page.getByRole('dialog', { name: label, exact: true })
  const fields = { Left: x, Top: y, Width: w, Height: h }
  for (const [name, value] of Object.entries(fields))
    await modal.getByLabel(name, { exact: true }).fill(String(value))
  await modal.getByRole('button', { name: label.startsWith('Crop') ? 'Apply crop' : 'Add redaction' }).click()
  await modal.waitFor({ state: 'detached' })
}
async function waitForFlag(key) {
  const end = Date.now() + 6500
  while (!(await app.evaluate(({ app }, key) => !!app[key], key))) {
    if (Date.now() > end) assert.fail('Timeout waiting for ' + key)
    await delay(20)
  }
}

try {
  await writeFile(output, 'earlier file')
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1.5'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(9500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, session, clipboard, dialog, Menu }, output) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.focus()
    win.setContentSize(1000, 700)
    app.calls = { copies: 0, saves: 0 }
    const write = async (items) => {
      app.calls.copies++
      const blob = await items[0].getType('image/png')
      app.copied = Buffer.from(await blob.arrayBuffer())
    }
    clipboard.write = write
    if (clipboard.write !== write) throw Error('Missing test clipboard')
    dialog.showSaveDialog = async () => {
      app.calls.saves++
      if (app.hold) {
        await new Promise((resolve) => (app.release = resolve))
        return { canceled: false, filePath: output }
      }
      if (app.wrong) return { canceled: false, filePath: output + '.txt' }
      return { canceled: true }
    }
    Menu.prototype.popup = function () {
      app.context = this
    }
    const serve = (partition) =>
      partition.protocol.handle(
        'https',
        () =>
          new Response(
            '<!doctype html><title>Lake survey</title><style>html{scrollbar-width:none}body{margin:0;height:2000px;background:#224466}</style><input>',
            { headers: { 'Content-Type': 'text/html' } },
          ),
      )
    serve(session.fromPartition('persist:sites'))
    app.on('session-created', serve)
  }, output)
  await send({ type: 'panel', panel: 'capture' })
  assert.equal((await state()).panel, null)
  assert.ok((await submit('no-page', visible)).error)
  await visit()
  for (let i = 0; i < 2; i++) await send({ type: 'zoom', id: 1 })
  await app.evaluate(async ({ app, webContents }, url) => {
    app.site = webContents.getAllWebContents().find((wc) => wc.getURL() === url)
    await app.site.executeJavaScript('document.querySelector("input").value="Draft";window.scrollTo(0,320)')
    app.site.emit(
      'context-menu',
      {},
      { linkURL: '', mediaType: 'none', isEditable: false, selectionText: '' },
    )
    app.context.items.find((item) => item.label === 'Page capture…').click()
  }, url)
  await ready()
  const initial = await state()
  const id = initial.captureId
  assert.ok(id)
  assert.equal(initial.tabs[0].zoom, 125)
  const size = () =>
    editor()
      .locator('canvas')
      .evaluate((canvas) => [canvas.width, canvas.height])
  assert.deepEqual(await size(), [1500, 912])
  await button('Full page').click()
  await ready()
  assert.deepEqual(await size(), [1500, 3750])
  assert.equal(await app.evaluate(({ app }) => app.site.debugger.isAttached()), false)
  assert.equal(await execute('document.querySelector("input").value'), 'Draft')
  assert.equal(await execute('Math.round(scrollY)'), 320)
  console.log(
    'Context menu, 150% display scale, 125% zoom, detached capture session and original scroll passed',
  )

  await coordinates('Crop by pixels', 410, 410, 120, 98)
  await button('Redact').click()
  await coordinates('Redact by pixels', 409, 409, 2, 2)
  await button('Refresh preview').click()
  await page.getByRole('dialog', { name: 'Discard edits?' }).getByRole('button', { name: 'Cancel' }).click()
  await editor().locator('.capture-redaction').waitFor()
  await button('Save PNG').click()
  await ready()
  await app.evaluate(({ app }) => {
    app.wrong = true
  })
  await button('Save PNG').click()
  await editor()
    .getByText(/ending in .png/)
    .waitFor()
  assert.equal(await readFile(output, 'utf8'), 'earlier file')
  assert.equal((await readdir(profile)).includes('prior.png.txt'), false)
  await page.keyboard.press('Control+c')
  await dismissed()
  const copied = await app.evaluate(({ app, nativeImage }) => {
    const image = nativeImage.createFromBuffer(app.copied)
    return [image.getSize(), [...image.toBitmap().subarray(0, 8)]]
  })
  assert.deepEqual(copied, [{ width: 120, height: 98 }, [0, 0, 0, 255, 102, 68, 34, 255]])
  assert.deepEqual(await calls(), { copies: 1, saves: 2 })
  assert.ok((await submit(id, visible)).error)
  console.log(
    'Cancelled and invalid file pickers, edit retention and one-pixel redaction on mock clipboard passed',
  )

  await send({ type: 'panel', panel: 'commands' })
  await page.locator('.palette input').fill('screenshot')
  await page.keyboard.press('Enter')
  await ready()
  const second = (await state()).captureId
  assert.notEqual(id, second)
  await page.keyboard.press('Control+=')
  await button('100%').and(page.locator('[aria-pressed=true]')).waitFor()
  await page.keyboard.press('Control+0')
  await button('Fit').and(page.locator('[aria-pressed=true]')).waitFor()
  assert.equal((await state()).tabs[0].zoom, 125)
  await editor()
    .locator('canvas')
    .evaluate((canvas) => canvas.dispatchEvent(new Event('contextlost')))
  await editor().getByRole('alert').waitFor()
  assert.ok(await button('Save PNG').isDisabled())
  await button('Try again').click()
  await ready()
  const first = await submit(second, visible)
  assert.ok(first.token && first.bytes.length)
  const { token } = await submit(second, visible)
  assert.ok(token && token !== first.token)
  assert.ok((await submit(second, { type: 'copy', token: first.token, edits })).error)
  assert.ok(
    (
      await submit(second, {
        type: 'copy',
        token,
        edits: { redactions: [{ x: 0, y: 0, width: 1, height: 99999 }] },
      })
    ).error,
  )
  assert.ok((await submit(second, { type: 'save', token, edits: { crop: null, redactions: [] } })).error)
  assert.deepEqual(await calls(), { copies: 1, saves: 2 })
  await app.evaluate(({ app }) => {
    app.hold = true
  })
  const save = submit(second, { type: 'save', token, edits })
  await waitForFlag('release')
  assert.ok((await submit(second, visible)).error)
  await execute("history.pushState(null,'','/edited')")
  await dismissed()
  await app.evaluate(({ app }) => app.release())
  assert.ok((await save).error)
  assert.equal(await readFile(output, 'utf8'), 'earlier file')
  assert.equal(await execute('document.querySelector("input").value'), 'Draft')
  assert.ok(!(await readdir(profile)).some((name) => name.startsWith('.elysium-') && name.endsWith('.tmp')))
  console.log('Stale tokens, invalid geometry and navigation during Save left prior file intact')

  await execute('document.body.style.height="70000px"')
  await send({ type: 'panel', panel: 'capture' })
  await ready()
  await button('Full page').click()
  await editor()
    .getByRole('alert')
    .getByText(/too large/)
    .waitFor()
  assert.ok(await button('Copy image').isDisabled())
  assert.equal(await app.evaluate(({ app }) => app.site.debugger.isAttached()), false)
  await button('Visible area').click()
  await ready()
  await app.evaluate(({ app }) => app.site.reload())
  await dismissed()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  // Full-page rendering temporarily changes native page bounds. Close while
  // Chromium is drawing and hold the reply so early teardown is detectable.
  await execute('document.body.style.width="1800px";window.scrollTo(240,320)')
  const viewport = '[innerWidth,innerHeight,Math.round(scrollX),Math.round(scrollY)]'
  const original = await execute(viewport)
  assert.deepEqual(original.slice(2), [240, 320])
  await send({ type: 'panel', panel: 'capture' })
  await ready()
  await app.evaluate(({ app }) => {
    const protocol = app.site.debugger
    const send = protocol.sendCommand.bind(protocol)
    protocol.sendCommand = async (method, options) => {
      if (method !== 'Page.captureScreenshot') return send(method, options)
      protocol.sendCommand = send
      const hold = new Promise((resolve) => (app.releaseFull = resolve))
      const result = await send(method, options)
      await hold
      return result
    }
  })
  const rendering = submit((await state()).captureId, { type: 'preview', mode: 'full' })
  await waitForFlag('releaseFull')
  await send({ type: 'panel', panel: null })
  await dismissed()
  const kept = await app.evaluate(({ app, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    const view = win.contentView.children.find((item) => item.webContents === app.site)
    const b = view?.getBounds()
    const active = app.site.debugger.isAttached()
    app.releaseFull()
    return !!b && b.x + b.width <= 0 && active
  })
  assert.ok(kept)
  assert.ok((await rendering).error)
  assert.equal(await app.evaluate(({ app }) => app.site.debugger.isAttached()), false)
  assert.deepEqual(await execute(viewport), original)
  console.log(
    'Closing mid-capture preserved horizontal and vertical scroll and restored the original viewport',
  )

  await send({ type: 'panel', panel: 'capture' })
  await ready()
  const regular = (await state()).captureId
  // Delay the last preview until the user has left this session. A late image
  // belongs to the old tab and must never reach the next editor.
  await app.evaluate(({ app }) => {
    const real = app.site.capturePage.bind(app.site)
    app.site.capturePage = async (...args) => {
      const result = await real(...args)
      app.site.capturePage = real
      await new Promise((resolve) => (app.releaseImage = resolve))
      return result
    }
  })
  const slow = submit(regular, visible)
  await waitForFlag('releaseImage')
  await send({ type: 'private' })
  await dismissed()
  await page.locator('.private-note').waitFor()
  await visit()
  await send({ type: 'panel', panel: 'capture' })
  await ready()
  await editor().getByText('Private', { exact: true }).waitFor()
  const privateId = (await state()).captureId
  assert.notEqual(regular, privateId)
  await app.evaluate(({ app }) => app.releaseImage())
  const stale = await slow
  assert.ok(stale.error && !stale.bytes && !stale.token)
  assert.ok((await submit(regular, visible)).error)
  await send({ type: 'endPrivate' })
  await dismissed()
  assert.ok((await submit(privateId, visible)).error)
  assert.deepEqual(await calls(), { copies: 1, saves: 3 })
  assert.equal((await state()).captureId, undefined)
  assert.deepEqual(errors, [])
  console.log('Oversized page recovery, same-address reload and Private capture teardown passed')
} catch (error) {
  if (page && !page.isClosed()) console.error((await page.locator('body').innerText()).slice(0, 900), errors)
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
