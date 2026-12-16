import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { defaultPrintSettings } from '../src/print-model.ts'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/print-lifecycle-'))
const output = join(profile, 'current.pdf')
const wrong = join(profile, 'wrong.txt')
const source = 'https://edition.test/issue'
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const submit = (id, request) =>
  page.evaluate(({ id, request }) => window.elysium.print(id, request), { id, request })
const printRequest = { type: 'preview', settings: defaultPrintSettings }
const button = (name) => page.getByRole('button', { name, exact: true })
const panel = () => page.locator('.print-panel')
const ready = () => page.locator('.print-panel[data-state=ready]').waitFor()
const dismissed = () => panel().waitFor({ state: 'detached' })
const execute = (code) => app.evaluate(({ app }, code) => app.site.executeJavaScript(code), code)
const calls = () => app.evaluate(({ app }) => app.calls)

async function waitForFlag(key) {
  const end = Date.now() + 6500
  while (!(await app.evaluate(({ app }, key) => !!app[key], key))) {
    if (Date.now() > end) assert.fail('Timed out waiting for ' + key)
    await delay(25)
  }
}

try {
  await writeFile(output, 'prior version')
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, dialog, webContents, BrowserWindow, session, Menu }, wrong) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.calls = { save: 0, print: 0, renders: [] }
    app.destination = wrong
    // No OS dialogs or print jobs in this test, even when exercising failures.
    dialog.showSaveDialog = async () => {
      app.calls.save++
      if (app.holdSave)
        await new Promise((resolve) => {
          app.releaseSave = resolve
        })
      return { canceled: false, filePath: app.destination }
    }
    function mock(wc) {
      wc.print = (_options, callback) => {
        app.calls.print++
        callback(false, 'cancelled')
      }
      const render = wc.printToPDF.bind(wc)
      wc.printToPDF = async (options) => {
        app.calls.renders.push(options.scale)
        if (app.holdPDF)
          await new Promise((resolve) => {
            app.releasePDF = resolve
          })
        if (app.failOnce) {
          app.failOnce = false
          throw new Error('test failure')
        }
        return render(options)
      }
    }
    webContents.getAllWebContents().forEach(mock)
    app.on('web-contents-created', (_event, wc) => mock(wc))
    Menu.prototype.popup = function () {
      app.context = this
    }
    session
      .fromPartition('persist:sites')
      .protocol.handle(
        'https',
        ({ url }) =>
          new Response(
            '<title>Quarterly report</title><h1>Edition ' +
              new URL(url).pathname +
              '</h1><input value="Original">',
            { headers: { 'Content-Type': 'text/html' } },
          ),
      )
  }, wrong)

  await send({ type: 'panel', panel: 'print' })
  assert.equal((await state()).panel, null)
  assert.ok((await submit('no-page', printRequest)).error)
  await send({ type: 'navigate', value: source })
  await page.locator('.tab.selected').getByTitle('Quarterly report', { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  await app.evaluate(({ app, webContents }, source) => {
    app.site = webContents.getAllWebContents().find((wc) => wc.getURL() === source)
    app.site.emit(
      'context-menu',
      {},
      { linkURL: '', mediaType: 'none', isEditable: false, selectionText: '' },
    )
    app.context.items.find((item) => item.label === 'Print…').click()
  }, source)
  await ready()
  const id = (await state()).printId
  assert.ok(id)
  const frame = page.frames().find((frame) => frame.url() === 'elysium://shell/print-frame.html')
  assert.ok(frame)
  assert.deepEqual(await frame.evaluate(() => [self.origin, typeof window.elysium]), ['null', 'undefined'])
  assert.equal(await execute('typeof window.elysium'), 'undefined')
  assert.equal(await page.locator('.print-preview iframe').getAttribute('sandbox'), 'allow-scripts')
  assert.ok((await submit('wrong', printRequest)).error)
  assert.ok((await submit(id, { type: 'save', token: 'wrong' })).error)
  assert.ok((await submit(id, { type: 'print', token: 'wrong' })).error)
  assert.deepEqual(await calls(), { save: 0, print: 0, renders: [1] })

  await button('Save PDF').click()
  await panel().getByRole('alert').waitFor()
  assert.match(await panel().getByRole('alert').innerText(), /\.pdf/i)
  await assert.rejects(readFile(wrong), { code: 'ENOENT' })
  assert.equal(await readFile(output, 'utf8'), 'prior version')
  await execute(
    "document.querySelector('input').value='Edited';document.querySelector('h1').insertAdjacentHTML('afterend','<section style=\"break-before:page\">Extra page</section>')",
  )
  await button('Refresh preview').click()
  await panel().locator('.print-preview[data-count="2"]').waitFor()
  assert.equal(await page.locator('iframe').count(), 1)
  console.log('Context menu, isolated renderer, refresh of live changes and wrong-extension rejection passed')

  const first = await submit(id, printRequest)
  assert.ok(first.token && first.bytes.length)
  assert.ok((await submit(id, { type: 'preview', settings: { ...defaultPrintSettings, scale: 0 } })).error)
  assert.ok((await submit(id, { type: 'save', token: first.token })).error)
  await app.evaluate(({ app }) => {
    app.holdPDF = true
  })
  const slow = submit(id, { type: 'preview', settings: { ...defaultPrintSettings, scale: 90 } })
  await waitForFlag('releasePDF')
  const later = submit(id, { type: 'preview', settings: { ...defaultPrintSettings, scale: 80 } })
  const last = submit(id, { type: 'preview', settings: { ...defaultPrintSettings, scale: 75 } })
  // A state round trip ensures the two requests have reached the main process.
  await state()
  await app.evaluate(({ app }) => {
    app.holdPDF = false
    app.releasePDF()
  })
  assert.ok((await slow).error)
  assert.ok((await later).error)
  const token = (await last).token
  assert.ok(token)
  assert.deepEqual((await calls()).renders.slice(-2), [0.9, 0.75])
  assert.equal((await calls()).save, 1)
  console.log('Only the latest queued settings produced a usable document')

  // Change the underlying document while a save prompt is pending. Never write
  // a stale page over an existing document, even if the filename is confirmed.
  await app.evaluate(({ app }, output) => {
    app.holdSave = true
    app.destination = output
  }, output)
  const save = submit(id, { type: 'save', token })
  await waitForFlag('releaseSave')
  assert.ok((await submit(id, { type: 'save', token })).error)
  assert.ok((await submit(id, printRequest)).error)
  await execute("history.pushState(null,'','/updated')")
  await dismissed()
  await app.evaluate(({ app }) => {
    app.releaseSave()
    app.holdSave = false
  })
  assert.ok((await save).error)
  assert.equal(await readFile(output, 'utf8'), 'prior version')
  assert.ok((await submit(id, { type: 'save', token })).error)
  assert.equal(await execute("document.querySelector('input').value"), 'Edited')
  assert.equal(await page.locator('.print-preview iframe').count(), 0)
  console.log('Pending save cancelled on navigation, existing file and edited live page preserved')

  await app.evaluate(({ app }) => {
    app.failOnce = true
  })
  await page.getByTitle('Menu', { exact: true }).click()
  await page
    .locator('.menu')
    .getByRole('button', { name: /^Print/ })
    .click()
  await page.locator('.print-panel[data-state=error]').waitFor()
  assert.ok(await button('Save PDF').isDisabled())
  await button('Try again').click()
  await ready()
  assert.notEqual((await state()).printId, id)
  // Same URL, new document.
  await app.evaluate(({ app }) => app.site.reload())
  await dismissed()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  await send({ type: 'panel', panel: 'commands' })
  await page.locator('.palette input').fill('save as pdf')
  await page.keyboard.press('Enter')
  await ready()
  await send({ type: 'new' })
  await dismissed()
  await page.locator('.home').waitFor()
  assert.equal((await state()).printId, undefined)
  assert.equal((await calls()).print, 0)
  assert.equal((await calls()).save, 2)
  assert.equal(
    (await readdir(profile)).some((name) => name.startsWith('.elysium-') && name.endsWith('.tmp')),
    false,
  )
  assert.deepEqual(errors, [])
  console.log('Menu, failed job retry, same-address reload, command palette and tab switch passed')
} catch (error) {
  if (page && !page.isClosed())
    console.error((await page.locator('body').innerText()).slice(0, 800), errors, await calls())
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
