import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { launch as launchIsolated } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/layout-'))
const app = await launchIsolated(profile)
let page

async function screenshot(name) {
  await page.waitForTimeout(360)
  await page.screenshot({ path: '.tmp/' + name + '.png' })
}

try {
  page = await app.firstWindow({ timeout: 12000 })
  page.setDefaultTimeout(4500)
  page.on('pageerror', (err) => console.error(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text().slice(0, 200))
  })
  const click = (title) => page.getByTitle(title, { exact: true }).click()
  const button = (text) => page.getByRole('button', { name: text, exact: true }).click()
  const state = () => page.evaluate(() => window.elysium.state())
  const children = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].contentView.children.map((v) => ({
        bounds: v.getBounds(),
        url: v.webContents.getURL(),
        id: v.webContents.id,
        muted: v.webContents.isAudioMuted(),
      })),
    )
  const input = page.getByLabel('Address bar')
  const go = async (url, field = input) => {
    await field.fill(url)
    await field.press('Enter')
    await page.waitForFunction(async (url) => {
      const s = await window.elysium.state()
      const tab = s.tabs.find((t) => t.id === s.active)
      return tab.url === url && !tab.loading && !tab.error
    }, url)
  }
  await page.locator('.home').waitFor()
  assert.equal(resolve(await app.evaluate(({ app }) => app.getPath('userData'))), profile)
  await app.evaluate(({ session, BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].focus()
    const sites = session.fromPartition('persist:sites')
    sites.protocol.handle('https', (req) => {
      const url = new URL(req.url)
      if (!url.host.endsWith('.test')) return new Response(null, { status: 404 })
      const names = {
        studio: 'Design studio',
        notes: 'Field notes',
        atlas: 'World atlas',
        radio: 'Radio queue',
        docs: 'Reference library',
        lab: 'Color experiments',
      }
      const name = names[url.host.split('.')[0]]
      return new Response(
        '<title>' +
          name +
          '</title><style>body{font:18px system-ui;margin:60px;color:#403861;background:#f4f3fa}input{padding:10px;border:1px solid #bbafd2;border-radius:8px}a{display:block;margin:32px 0}</style><h1>' +
          name +
          '</h1><input placeholder="Draft"><a href="https://lab.test/" target="_blank">Follow</a>',
        { headers: { 'Content-Type': 'text/html' } },
      )
    })
  })
  const studio = 'https://studio.test/'
  const notes = 'https://notes.test/'
  await go(studio)
  const [original] = await children()
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(
      'document.querySelector("input").value="unfinished"',
    ),
  )
  await click('Split view (Ctrl + Shift + S)')
  await screenshot('split-picker')
  await go(notes, page.getByLabel('Search or open alongside'))
  await page.locator('.pane.current').waitFor()
  const both = await children()
  assert.equal(both.length, 2)
  assert.equal(both[0].id, original.id)
  assert.equal(both[0].bounds.y, 130)
  assert.equal(both[1].bounds.x, both[0].bounds.width + 12)
  await screenshot('split-layout')
  const grip = page.getByRole('separator')
  const handle = await grip.boundingBox()
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 20)
  await page.mouse.down()
  await page.mouse.move(handle.x - 82, handle.y + 20, { steps: 10 })
  await page.mouse.up()
  assert.ok((await state()).split.ratio < 0.46)
  await grip.press('Home')
  await grip.press('ArrowRight')
  await page.locator('.splitter[aria-valuenow="55"]').waitFor()
  assert.ok((await children())[0].bounds.width > both[0].bounds.width)
  // Process a burst before React sees the next main-process snapshot.
  await grip.evaluate((element) => {
    for (const key of ['Home', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft']) {
      element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    }
  })
  const moved = await state()
  assert.equal(Math.round(moved.split.ratio * 100), 60)
  await page.locator('.splitter[aria-valuenow="60"]').waitFor()
  await grip.dblclick()
  await page.locator('.splitter[aria-valuenow="50"]').waitFor()
  await click('Swap sides')
  await page.waitForFunction(() => document.querySelector('.pane-title bdi').textContent === 'notes.test')
  assert.equal((await children()).find((c) => c.url === notes).bounds.x, 0)
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]
      .contentView.children.find((v) => v.webContents.getURL() === 'https://studio.test/')
      .webContents.focus(),
  )
  await page.waitForFunction(() => document.querySelector('.address input').value === 'https://studio.test/')
  await click('Passwords (Ctrl + Shift + P)')
  await page.getByRole('dialog').waitFor()
  assert.equal((await children()).length, 0)
  await click('Close panel')
  await page.locator('.split-view').waitFor()
  assert.equal((await children()).length, 2)
  await click('New tab (Ctrl + T)')
  await page.locator('.home').waitFor()
  assert.equal((await children()).length, 0)
  await go('https://atlas.test/')
  await page.locator('.tab-select').first().click()
  await page.locator('.split-view').waitFor()
  assert.equal((await children()).length, 2)
  const preserved = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]
      .contentView.children.find((v) => v.webContents.getURL() === 'https://studio.test/')
      .webContents.executeJavaScript('document.querySelector("input").value'),
  )
  assert.equal(preserved, 'unfinished')
  console.log('Split focus, resizing, swap, panel isolation, and live page retention passed')

  await click('Exit split view (Ctrl + Shift + S)')
  await page.locator('.split-view').waitFor({ state: 'detached' })
  assert.equal((await children()).length, 1)
  await app.evaluate(({ webContents }) => {
    const wc = webContents.getFocusedWebContents()
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode: 'K', modifiers: ['control'] })
  })
  const query = page.getByRole('combobox', { name: 'Search commands and pages' })
  await query.waitFor()
  await screenshot('commands')
  await query.fill('field')
  await query.press('Enter')
  await page.waitForFunction(() => document.querySelector('.address input').value === 'https://notes.test/')
  await click('Command palette (Ctrl + K)')
  await query.fill('tab canvas')
  await query.press('Enter')
  await page.locator('.board').waitFor()
  console.log('Command palette switched tabs and opened the canvas from keyboard search')
  const node = (title) => page.locator('.node').filter({ hasText: title })
  const action = (title, action) => node(title).getByTitle(action, { exact: true }).click()
  const branch = async (title, url) => {
    await action(title, 'New linked tab')
    await page.locator('.home').waitFor()
    await go(url)
    await click('Tab canvas (Ctrl + Space)')
  }
  await branch('Design studio', 'https://docs.test/')
  await node('Design studio').locator('.node-link').click()
  await page.locator('.board').waitFor({ state: 'detached' })
  const opener = (await state()).active
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(
      'document.querySelector("a").click()',
      true,
    ),
  )
  await page.locator('.tab-select[title="Color experiments"]').waitFor()
  assert.equal((await state()).tabs.find((item) => item.title === 'Color experiments').parent, opener)
  await click('Tab canvas (Ctrl + Space)')
  await branch('Reference library', 'https://radio.test/')
  await page.locator('.node').nth(5).waitFor()
  assert.equal(await page.locator('.edges path').count(), 4)
  assert.equal((await children()).length, 0)
  await screenshot('canvas')
  const before = parseInt(await page.locator('.scale').innerText())
  await click('Zoom in')
  assert.ok(Math.abs(parseInt(await page.locator('.scale').innerText()) - before * 1.2) < 1.5)
  await click('Fit tabs')
  const dragTarget = node('Radio queue').locator('.node-link')
  const pos = await dragTarget.boundingBox()
  await page.mouse.move(pos.x + 20, pos.y + 20)
  await page.mouse.down()
  await page.mouse.move(pos.x + 52, pos.y + 43, { steps: 6 })
  await page.mouse.up()
  assert.ok(Math.abs((await dragTarget.boundingBox()).x - pos.x - 32) < 2)
  await button('Arrange')
  await action('Field notes', 'Pin tab')
  await page.locator('.tab.pinned').waitFor()
  await action('Field notes', 'Mute tab')
  await node('Field notes').getByTitle('Unmute tab').waitFor()
  assert.equal((await state()).tabs[0].url, notes)
  await click('List view')
  await page.getByLabel('Search tabs').fill('Radio')
  assert.equal(await page.locator('.list-link').count(), 1)
  await click('Map view')
  await page.getByLabel('Search tabs').fill('Studio')
  await page.getByLabel('Search tabs').press('Enter')
  await page.locator('.board').waitFor({ state: 'detached' })
  assert.equal((await children())[0].url, studio)
  await click('Tab canvas (Ctrl + Space)')
  await action('Field notes', 'Split with active tab')
  await page.locator('.split-view').waitFor()
  assert.equal((await children()).find((item) => item.url === notes).muted, true)
  await page.locator('.tab-select').nth(1).click()
  await page.locator('.tab.selected').getByTitle('Close tab').click()
  await page.locator('.split-view').waitFor({ state: 'detached' })
  assert.equal((await children())[0].url, notes)
  assert.equal((await state()).split, null)
  console.log('Linked tabs, map layout, zoom, drag, pin, mute, search, list and split close passed')

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 540))
  await click('Split view (Ctrl + Shift + S)')
  await button('New tab alongside')
  await page.getByLabel('Search in pane').waitFor()
  await screenshot('compact-split')
  await go('https://studio.test/', page.getByLabel('Search in pane'))
  assert.equal((await children()).length, 2)
  await click('Tab canvas (Ctrl + Space)')
  await page.locator('.board').waitFor()
  await screenshot('compact-canvas')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 800)
  console.log('Compact layout and new pane search passed')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 450))
    await screenshot('layout-failure').catch(() => {})
  }
  throw error
} finally {
  await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
