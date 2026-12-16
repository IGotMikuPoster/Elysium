import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/engines-'))
const errors = []
let app, page
const prefs = async () => (await page.evaluate(() => window.elysium.state())).prefs
const saved = async () => JSON.parse(await readFile(join(profile, 'preferences.json'), 'utf8'))
const button = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.getByLabel(name, { exact: true })
const dialog = (name) => page.getByRole('dialog', { name, exact: true })
const manager = () => dialog('Search engines')
const hits = () => app.evaluate(({ app }) => app.testRequests)

async function open() {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, session }) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.testRequests = []
    // Observe both local previews and submitted searches without leaving this profile.
    for (const partition of ['shell', 'persist:sites']) {
      session.fromPartition(partition).protocol.handle('https', (request) => {
        const url = new URL(request.url)
        if (url.pathname === '/favicon.ico') return new Response(null, { status: 204 })
        app.testRequests.push(request.url)
        const title = url.hostname === 'atlas.test' ? 'Atlas results' : 'Library results'
        return new Response('<title>' + title + '</title>', {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        })
      })
    }
  })
}

async function quit() {
  const closed = app.waitForEvent('close', { timeout: 10000 })
  await page.evaluate(() => window.elysium.send({ type: 'quit' }))
  await closed
  app = undefined
}

async function ctrl(keyCode) {
  await app.evaluate(({ BrowserWindow }, keyCode) => {
    const wc = BrowserWindow.getAllWindows()[0].webContents
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers: ['control'] })
  }, keyCode)
}

async function manage() {
  await ctrl(',')
  await dialog('Customize').waitFor()
  await button('Manage search engines').click()
  await manager().waitFor()
}

async function shot(name) {
  await page.mouse.move(60, 73)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/' + name + '.png', animations: 'disabled', caret: 'hide' })
}

async function checkFit() {
  const issues = await manager().evaluate((panel) => {
    const bounds = panel.getBoundingClientRect()
    const issues = []
    if (bounds.left < 0 || bounds.top < 0 || bounds.right > innerWidth || bounds.bottom > innerHeight)
      issues.push('Dialog extends outside viewport')
    for (const el of [panel, ...panel.querySelectorAll('*')]) {
      if (['auto', 'scroll'].includes(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1)
        issues.push('Horizontal scroll in ' + el.className)
      if (!el.matches('input, button')) continue
      const box = el.getBoundingClientRect()
      if (box.width && (box.left < bounds.left - 1 || box.right > bounds.right + 1))
        issues.push('Clipped control: ' + el.outerHTML.slice(0, 100))
    }
    return issues
  })
  assert.deepEqual(issues, [])
}

async function draft(name, alias, template) {
  await field('Engine name').fill(name)
  await field('Shortcut').fill(alias)
  await field('Search URL').fill(template)
}

async function save(name) {
  await button('Save engine').click()
  await field('Engine name').waitFor({ state: 'hidden' })
  await page.getByRole('button', { name, exact: true, pressed: true }).waitFor()
  const engine = (await prefs()).customEngines.find((engine) => engine.name === name)
  assert.ok(engine)
  return engine
}

async function remove(name, cancel = false) {
  await button(name).click()
  await button('Delete engine').click()
  const confirmation = dialog('Delete engine?')
  await confirmation.getByRole('button', { name: cancel ? 'Cancel' : 'Delete', exact: true }).click()
  await confirmation.waitFor({ state: 'hidden' })
  await button(name).waitFor({ state: cancel ? 'visible' : 'hidden' })
}

try {
  await open()
  await manage()
  await button('Add engine').click()
  const atlasTemplate = 'https://atlas.test/search?q={query}&lang=en'
  await draft('Atlas', '!yt', atlasTemplate)
  await manager()
    .getByText(/already uses !yt/)
    .waitFor()
  assert.ok(await button('Save engine').isDisabled(), 'Reserved shortcut')
  await field('Shortcut').fill('!map')
  await field('Search URL').fill('http://atlas.test/?q={query}')
  await manager()
    .getByText(/Use an HTTPS address/)
    .waitFor()
  assert.ok(await button('Save engine').isDisabled(), 'Insecure URL')
  await field('Search URL').fill('https://atlas.test/?q=sample')
  assert.ok(await button('Save engine').isDisabled(), 'Missing placeholder')
  await field('Search URL').fill('https://atlas.test/find?term={query}')
  await field('Preview query').fill('Tokyo & Kyoto')
  assert.equal(
    await manager().locator('.engine-preview-url').innerText(),
    'https://atlas.test/find?term=Tokyo%20%26%20Kyoto',
  )
  await checkFit()
  await shot('engine-editor')
  assert.deepEqual(await hits(), [])
  const first = await save('Atlas')
  assert.equal((await prefs()).engine, 'Google')
  await button('Make default').click()
  await page.waitForFunction(async (id) => (await window.elysium.state()).prefs.engine === id, first.id)
  await button('Edit engine').click()
  await draft('Atlas Maps', '!atlas', atlasTemplate)
  const atlas = await save('Atlas Maps')
  assert.deepEqual(atlas, { id: first.id, name: 'Atlas Maps', alias: '!atlas', template: atlasTemplate })
  assert.equal((await prefs()).engine, atlas.id)
  console.log('Engine validation, local URL preview, default selection and editing passed')

  await button('Duplicate engine').click()
  assert.equal(await field('Engine name').inputValue(), 'Atlas Maps copy')
  assert.equal(await field('Shortcut').inputValue(), '')
  assert.equal(await field('Search URL').inputValue(), atlasTemplate)
  await field('Shortcut').fill('!atlas')
  assert.ok(await button('Save engine').isDisabled(), 'Duplicate shortcut')
  await button('Cancel').click()
  assert.deepEqual((await prefs()).customEngines, [atlas])
  await button('Duplicate engine').click()
  await draft('Open Library', '!test', 'https://library.test/books/{query}?sort=year')
  const library = await save('Open Library')
  assert.notEqual(atlas.id, library.id)
  await button('Atlas Maps').click()
  await shot('engines')
  await checkFit()

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 540))
  await page.waitForFunction(() => innerWidth === 800 && innerHeight === 540)
  await button('Open Library').click()
  await button('Make default').waitFor()
  await shot('engines-small')
  await checkFit()
  await button('Edit engine').click()
  await checkFit()
  await field('Engine name').press('Escape')
  await field('Engine name').waitFor({ state: 'hidden' })
  await ctrl('F')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Find engines')
  await page.keyboard.insertText('!atlas')
  await button('Open Library').waitFor({ state: 'hidden' })
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Atlas Maps', exact: true, pressed: true }).waitFor()
  await button('Close search engines').click()
  await manager().waitFor({ state: 'hidden' })
  assert.deepEqual(await hits(), [])
  const before = (await prefs()).customEngines
  assert.equal(before.length, 2)
  await quit()
  const stored = await saved()
  assert.equal(stored.engine, atlas.id)
  assert.deepEqual(stored.customEngines, before)
  assert.ok(!JSON.stringify(stored).includes('Tokyo & Kyoto'))
  console.log('Duplicate cancellation, search, compact layout and saved engine catalog passed')

  await open()
  assert.equal((await prefs()).engine, atlas.id)
  assert.deepEqual((await prefs()).customEngines, before)
  const home = field('Search the web')
  const query = 'café & 東京 / 100%'
  await home.fill(query)
  await page.getByRole('option').filter({ hasText: 'Atlas Maps' }).waitFor()
  assert.deepEqual(await hits(), [])
  await home.press('Enter')
  await page.getByTitle('Atlas results', { exact: true }).waitFor()
  const firstURL = 'https://atlas.test/search?q=' + encodeURIComponent(query) + '&lang=en'
  assert.deepEqual(await hits(), [firstURL])

  const address = field('Address bar')
  await address.fill('!te')
  await page.getByRole('option').filter({ hasText: '!test' }).waitFor()
  await address.press('Tab')
  assert.equal(await address.inputValue(), '!test ')
  const book = '星 / Atlas & Co.'
  await page.keyboard.insertText(book)
  assert.equal(await address.inputValue(), '!test ' + book)
  await page.getByRole('option').filter({ hasText: 'Open Library' }).waitFor()
  assert.deepEqual(await hits(), [firstURL])
  await address.press('Enter')
  await page.getByTitle('Library results', { exact: true }).waitFor()
  const secondURL = 'https://library.test/books/' + encodeURIComponent(book) + '?sort=year'
  assert.deepEqual(await hits(), [firstURL, secondURL])
  assert.equal((await prefs()).engine, atlas.id)
  console.log('Restart, encoded default search and Tab-completed one-off shortcut passed')

  await ctrl('T')
  await page.locator('.home').waitFor()
  await manage()
  await remove('Open Library')
  assert.equal((await prefs()).engine, atlas.id)
  await remove('Atlas Maps', true)
  assert.deepEqual((await prefs()).customEngines, [atlas])
  await remove('Atlas Maps')
  assert.equal((await prefs()).engine, 'Google')
  assert.deepEqual((await prefs()).customEngines, [])
  assert.deepEqual(await hits(), [firstURL, secondURL])
  await quit()
  const final = await saved()
  assert.equal(final.engine, 'Google')
  assert.deepEqual(final.customEngines, [])
  assert.deepEqual(errors, [])
  console.log('Inactive deletion, cancelled deletion and persistent fallback to Google passed')

  const full = Array.from({ length: 24 }, (_, i) => ({
    id: 'custom-' + randomUUID(),
    name: 'Deep space observatory catalogue ' + i,
    alias: '!observatory-' + i,
    template: 'https://catalog.test/' + i + '?q={query}',
  }))
  const last = full.at(-1)
  await writeFile(
    join(profile, 'preferences.json'),
    JSON.stringify({
      customEngines: full,
      engine: last.id,
      tabLayout: { vertical: true, side: 'left', compact: false, width: 300 },
    }),
  )
  await open()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 540))
  await page.waitForFunction(() => innerWidth === 800)
  await button('Menu').click()
  await button('Search engines').click()
  await manager().waitFor()
  assert.ok(await button('Add engine').isDisabled())
  await checkFit()
  await button('Close search engines').click()
  await ctrl('K')
  const commands = field('Search commands and pages')
  await commands.fill('search engines')
  await commands.press('Enter')
  await button('Close search engines').click()
  await button('Search engine').click()
  await button(last.name).click()
  const search = field('Search the web')
  await search.fill('!')
  await search.press('ArrowUp')
  assert.equal(await page.getByRole('option').count(), 31)
  await search.press('Tab')
  assert.equal(await search.inputValue(), last.alias + ' ')
  assert.deepEqual(await hits(), [])
  assert.deepEqual(errors, [])
  console.log('Full engine list, compact picker, command palette, menu and keyboard wrap passed')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1200), errors)
    await shot('engines-failure').catch(() => {})
  }
  throw error
} finally {
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
