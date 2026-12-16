import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { toolbarPresets } from '../src/toolbar-model.ts'
import { launch } from './support/launch.mjs'

const profile = await mkdtemp(resolve('.tmp/toolbar-'))
const errors = []
let app, page
const classic = ['split', 'vault', 'bookmarks', 'history', 'media', 'downloads']
const editor = () => page.getByRole('dialog', { name: 'Customize toolbar', exact: true })
const button = (name) => editor().getByRole('button', { name, exact: true })
const search = () => editor().getByLabel('Find tools', { exact: true })
const choice = (id) => editor().locator(`.toolbar-choice[data-tool="${id}"]`)
const tool = (id) => editor().locator(`.toolbar-preview [data-tool="${id}"]`)
const order = (selector) =>
  page
    .locator(selector + ' [data-tool]')
    .evaluateAll((buttons) => buttons.map((button) => button.dataset.tool))
const preview = () => order('.toolbar-preview')
const actual = () => order('.toolbar')
const current = async () => (await page.evaluate(() => window.elysium.state())).prefs.toolbar
const saved = async () => JSON.parse(await readFile(join(profile, 'preferences.json'), 'utf8')).toolbar

async function size(width, height) {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => {
      BrowserWindow.getAllWindows()[0].setContentSize(w, h)
    },
    [width, height],
  )
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
}

async function open() {
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus())
  await size(1280, 840)
}

async function quit() {
  const closed = app.waitForEvent('close', { timeout: 10000 })
  await page.evaluate(() => window.elysium.send({ type: 'quit' }))
  await closed
  app = undefined
}

async function edit() {
  await page.locator('.toolbar button[title=Home]').click({ button: 'right' })
  await editor().waitFor()
  assert.deepEqual(await preview(), await current())
  assert.ok(await button('Apply').isDisabled())
}

async function apply(items) {
  assert.deepEqual(await preview(), items)
  await button('Apply').click()
  await page.locator('.toolbar-editor').waitFor({ state: 'detached' })
  assert.deepEqual(await current(), items)
  assert.deepEqual(await saved(), items)
}

async function shot(name) {
  await page.mouse.move(8, 102)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/' + name + '.png', animations: 'disabled', caret: 'hide' })
}

async function checkFit() {
  const issues = await editor().evaluate((panel) => {
    const bounds = panel.getBoundingClientRect()
    const issues = []
    if (bounds.left < 0 || bounds.top < 0 || bounds.right > innerWidth || bounds.bottom > innerHeight)
      issues.push('Dialog extends outside viewport')
    for (const el of [panel, ...panel.querySelectorAll('*')]) {
      if (
        (el.matches('.toolbar-preview') || ['auto', 'scroll'].includes(getComputedStyle(el).overflowX)) &&
        el.scrollWidth > el.clientWidth + 1
      )
        issues.push('Horizontal scroll in ' + el.className)
      if (!el.matches('button, input')) continue
      const box = el.getBoundingClientRect()
      if (!box.width) continue
      if (
        box.left < bounds.left - 1 ||
        box.right > bounds.right + 1 ||
        (!el.closest('.toolbar-choice') && (box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1))
      )
        issues.push('Clipped control: ' + el.outerHTML.slice(0, 100))
    }
    return issues
  })
  assert.deepEqual(issues, [])
}

try {
  await open()
  assert.deepEqual(await actual(), classic)
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await page.getByRole('button', { name: 'Customize toolbar', exact: true }).click()
  await editor().waitFor()
  assert.deepEqual(await preview(), classic)
  for (const { name, items } of toolbarPresets) {
    await button(name).click()
    assert.deepEqual(await preview(), items)
    assert.deepEqual(await current(), classic)
    assert.deepEqual(await actual(), classic)
    if (name === 'Research') {
      await checkFit()
      await shot('toolbar')
    }
  }
  await button('Cancel').click()
  await editor().waitFor({ state: 'hidden' })
  assert.deepEqual(await current(), classic)
  console.log('Toolbar presets previewed in the editor and cancelled without changing the toolbar')

  await edit()
  await choice('history').click()
  assert.equal(await choice('history').getAttribute('aria-pressed'), 'false')
  assert.deepEqual(await preview(), ['split', 'vault', 'bookmarks', 'media', 'downloads'])
  await page.keyboard.press('Control+f')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Find tools')
  await search().fill('no such tool')
  assert.equal(await editor().locator('.toolbar-choice').count(), 0)
  await editor().getByRole('status').waitFor()
  await search().press('Enter')
  assert.equal((await preview()).length, 5)
  await search().press('Escape')
  assert.equal(await search().inputValue(), '')
  await search().fill('screenshot')
  await search().press('Enter')
  assert.equal(await choice('capture').getAttribute('aria-pressed'), 'true')
  await search().fill('')
  await tool('capture').dragTo(tool('vault'))
  assert.deepEqual(await preview(), ['split', 'capture', 'vault', 'bookmarks', 'media', 'downloads'])
  await tool('capture').press('Shift+ArrowLeft')
  assert.deepEqual(await preview(), ['capture', 'split', 'vault', 'bookmarks', 'media', 'downloads'])
  assert.ok(await tool('capture').evaluate((el) => el === document.activeElement))
  assert.ok(await button('Move left').isDisabled())
  await page.keyboard.press('Shift+ArrowRight')
  await tool('vault').press('Delete')
  await tool('split').click()
  await button('Move right').click()
  const custom = ['capture', 'split', 'bookmarks', 'media', 'downloads']
  assert.deepEqual(await preview(), custom)
  assert.deepEqual(await current(), classic)
  await apply(custom)
  assert.deepEqual(await actual(), custom)
  await quit()
  await open()
  assert.deepEqual(await actual(), custom)
  assert.ok(await page.locator('.toolbar [data-tool=capture]').isDisabled())
  console.log('Toolbar search, drag, keyboard and button reordering persisted through restart')

  await edit()
  await button('Classic').click()
  const full = [...classic, 'tabs', 'across', 'capture', 'readingList', 'print', 'saved']
  for (const id of full.slice(classic.length)) await choice(id).click()
  assert.deepEqual(await preview(), full)
  assert.ok(await choice('memory').isDisabled())
  await search().fill('Memory saver')
  await search().press('Enter')
  assert.deepEqual(await preview(), full)
  await search().press('Escape')
  await size(800, 540)
  await tool('downloads').and(page.locator('[data-overflow=true]')).waitFor()
  assert.equal(await editor().locator('.toolbar-preview [data-overflow=true]').count(), 7)
  await tool('downloads').press('Shift+ArrowLeft')
  assert.equal(await tool('downloads').getAttribute('data-overflow'), 'false')
  assert.equal(await tool('media').getAttribute('data-overflow'), 'true')
  await page.keyboard.press('Shift+ArrowRight')
  await checkFit()
  await shot('toolbar-small')
  await apply(full)
  await page.locator('.toolbar-more').waitFor()
  assert.deepEqual(await actual(), full.slice(0, 5))
  await size(1280, 840)
  await page.locator('.toolbar-more').waitFor({ state: 'hidden' })
  assert.deepEqual(await actual(), full)
  assert.deepEqual(await current(), full)
  console.log('All 12 tools fit the compact editor and returned to the toolbar after widening')

  await edit()
  await button('Focus').click()
  await tool('fullscreen').click()
  await button('Remove').click()
  await tool('commands').press('Backspace')
  await apply([])
  assert.deepEqual(await actual(), [])
  await edit()
  await button('Classic').click()
  await page.keyboard.press('Escape')
  await editor().waitFor({ state: 'hidden' })
  assert.deepEqual(await saved(), [])
  await edit()
  await button('Classic').click()
  await apply(classic)
  assert.deepEqual(await actual(), classic)
  assert.deepEqual(errors, [])
  console.log('An empty toolbar kept editing available and restored Classic after Escape cancellation')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1200), errors)
    await shot('toolbar-failure').catch(() => {})
  }
  throw error
} finally {
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
