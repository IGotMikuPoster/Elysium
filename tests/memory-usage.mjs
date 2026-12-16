import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

// Sample app-wide private memory with a fixed set of synthetic articles. Memory fluctuates,
// so assert on native page lifetime and report the measurements without a pass threshold.
const profile = await mkdtemp(resolve('.tmp/sample-'))
let app
try {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  const page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  await page.locator('.home').waitFor()
  const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
  await app.evaluate(({ BrowserWindow, session }) => {
    BrowserWindow.getAllWindows()[0].focus()
    session
      .fromPartition('persist:sites')
      .protocol.handle(
        'https',
        ({ url }) =>
          new Response(
            '<!doctype html><title>' +
              new URL(url).hostname +
              '</title><article>' +
              '<p>Some text to read. A sample page for Elysium.</p>'.repeat(400) +
              '</article>',
            { headers: { 'Content-Type': 'text/html' } },
          ),
      )
  })
  const sample = async () => {
    await delay(1200)
    return app.evaluate(({ app, webContents }) => {
      const all = app.getAppMetrics()
      return {
        pages: webContents.getAllWebContents().filter((wc) => wc.getURL().startsWith('https:')).length,
        renderers: all.filter((item) => item.type === 'Tab').length,
        privateKiB: all.reduce((total, item) => total + item.memory.privateBytes, 0),
      }
    })
  }
  for (let i = 1; i <= 9; i++) {
    const name = 'reading-' + i + '.test'
    await send({ type: 'navigate', value: 'https://' + name + '/', target: i > 1 ? 'new' : undefined })
    await page.locator('.tab.selected').getByTitle(name, { exact: true }).waitFor()
    await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  }
  await page.getByTitle('Menu', { exact: true }).click()
  await page.locator('.menu').getByText('Memory saver').click()
  const sleep = page.getByRole('button', { name: 'Sleep ready tabs' })
  await sleep.waitFor()
  await page.locator('.memory-usage').waitFor()
  const before = await sample()
  await sleep.click()
  await page.getByRole('button', { name: 'Confirm sleep' }).click()
  await page.waitForFunction(
    () => document.querySelectorAll('.memory-row[data-status=sleeping]').length === 8,
  )
  const after = await sample()
  console.table({ before, after })
  console.log('Private memory decrease (MiB)', ((before.privateKiB - after.privateKiB) / 1024).toFixed(1))
  assert.ok(before.privateKiB > 0 && after.privateKiB > 0)
  assert.equal(before.pages, 9)
  assert.equal(after.pages, 1)
  await send({ type: 'panel', panel: null })
  const input = (keyCode, modifiers, type) =>
    app.evaluate(
      ({ webContents }, [keyCode, modifiers, type]) => {
        const wc = webContents.getFocusedWebContents()
        for (const phase of type ? [type] : ['keyDown', 'keyUp'])
          wc.sendInputEvent({ keyCode, modifiers, type: phase })
      },
      [keyCode, modifiers, type],
    )
  const grid = page.getByRole('listbox', { name: 'Open tabs' })
  await input('Control', ['control'], 'keyDown')
  await input('Tab', ['control'])
  await grid.waitFor()
  assert.equal(await grid.getByRole('option', { name: /Sleeping/ }).count(), 8)
  for (let i = 1; i <= 8; i++) await input('Tab', ['control'])
  await grid.locator('[aria-current=true][aria-selected=true]').waitFor()
  assert.equal((await sample()).pages, 1)
  await input('Control', [], 'keyUp')
  await grid.waitFor({ state: 'detached' })
  assert.equal((await sample()).pages, 1)
  assert.equal(
    await page.evaluate(async () => (await window.elysium.state()).tabs.filter((t) => t.parked).length),
    8,
  )
  console.log('Cycling past eight sleeping tabs and returning to the original kept only one page loaded')
  await send({ type: 'panel', panel: 'commands' })
  await page.locator('.palette input').fill('sleep tabs')
  await page.keyboard.press('Enter')
  await sleep.waitFor()
  console.log('Command palette and menu access passed')
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
