import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, readFile, rename, rmdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/engines-lifecycle-'))
const settings = join(profile, 'preferences.json')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const call = (id, request) =>
  page.evaluate(({ id, request }) => window.elysium.engines(id, request), { id, request })
const hits = () => app.evaluate(({ app }) => app.hits)
const dialog = () => page.getByRole('dialog', { name: 'Search engines', exact: true })
const button = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.getByLabel(name, { exact: true })
const selected = async (title) => {
  await page.locator('.tab.selected').getByTitle(title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
}
async function open() {
  await send({ type: 'panel', panel: 'engines' })
  await dialog().waitFor()
  const id = (await state()).enginesId
  assert.ok(id)
  return id
}
async function close() {
  await button('Close search engines').click()
  await dialog().waitFor({ state: 'detached' })
}
async function context(text, editable = false) {
  return app.evaluate(
    ({ app, webContents }, { text, editable }) => {
      app.context = null
      const site = webContents
        .getAllWebContents()
        .find((wc) => wc.getURL().startsWith('https://catalog.test/books?sort='))
      site.emit(
        'context-menu',
        {},
        { linkURL: '', mediaType: 'none', isEditable: editable, selectionText: text },
      )
      return app.context.items.map((item) => item.label)
    },
    { text, editable },
  )
}
const clickSearch = (alternate = false) =>
  app.evaluate(({ app }, alternate) => {
    const items = app.context.items
    const target = alternate
      ? items
          .find((item) => item.label === 'Search selection with…')
          .submenu.items.find((item) => item.label === 'Wikipedia')
      : items.find((item) => item.label.startsWith('Search with '))
    target.click()
  }, alternate)

try {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, session, Menu, BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.hits = []
    Menu.prototype.popup = function () {
      app.context = this
    }
    function serve(partition) {
      partition.protocol.handle('https', ({ url }) => {
        const site = new URL(url)
        if (site.pathname === '/favicon.ico') return new Response(null, { status: 204 })
        app.hits.push(url)
        const title = site.searchParams.has('sort')
          ? 'Catalog'
          : site.hostname === 'catalog.test'
            ? 'Matches'
            : site.hostname === 'vaulted.test'
              ? 'Private matches'
              : 'Wiki'
        return new Response('<title>' + title + '</title><p>Orion</p>', {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        })
      })
    }
    serve(session.fromPartition('persist:sites'))
    app.on('session-created', serve)
  })
  const results = 'https://catalog.test/books?sort=name&q=old-query&extra=omit'
  await send({ type: 'navigate', value: results + '#section' })
  await selected('Catalog')
  const original = (await state()).active
  const first = await open()
  await button('Add engine').click()
  await button('Use current search').click()
  assert.equal(await field('Search URL').inputValue(), 'https://catalog.test/books?q={query}')
  await field('Engine name').fill('Book catalog')
  await field('Shortcut').fill('lib-2')
  await button('Save engine').click()
  await button('Book catalog').waitFor()
  const [book] = (await state()).prefs.customEngines
  assert.equal(book.alias, '!lib-2')
  assert.deepEqual(
    (await hits()).map((url) => url.split('#')[0]),
    [results],
  )
  const persisted = await readFile(settings, 'utf8')
  assert.doesNotMatch(persisted, /old-query|extra=omit|sort=name|#section/)
  await close()
  const makeDefault = { type: 'default', id: book.id }
  assert.ok((await call(first, makeDefault)).error)
  const second = await open()
  assert.notEqual(first, second)
  assert.ok((await call(first, makeDefault)).error)
  assert.ok((await call(second, { type: 'remove', id: 'Google' })).error)
  // Block atomic replacement in this disposable profile only.
  await rename(settings, settings + '.original')
  await mkdir(settings)
  try {
    assert.ok((await call(second, makeDefault)).error)
    assert.ok((await call(second, { type: 'remove', id: book.id })).error)
    assert.equal((await state()).prefs.engine, 'Google')
    assert.deepEqual((await state()).prefs.customEngines, [book])
  } finally {
    await rmdir(settings)
    await rename(settings + '.original', settings)
  }
  assert.equal((await call(second, makeDefault)).id, book.id)
  await close()
  console.log('Current page detection, stale manager rejection and atomic write rollback passed')

  const address = field('Address bar')
  await address.fill('!lib-2 night sky')
  await button('Manage search engines').click()
  await dialog().waitFor()
  await close()
  await page.getByRole('option').filter({ hasText: 'Book catalog' }).waitFor()
  assert.equal(await address.inputValue(), '!lib-2 night sky')
  assert.ok(await address.evaluate((el) => document.activeElement === el && document.hasFocus()))
  await page.locator('.suggest-tools').getByText('bookmarks', { exact: true }).click()
  assert.equal(await address.inputValue(), '@bookmarks night sky')
  await address.press('Escape')
  const phrase = '章 & verse?'
  assert.ok(!(await context(phrase, true)).some((label) => label.startsWith('Search')))
  assert.ok(!(await context('x'.repeat(2049))).some((label) => label.startsWith('Search')))
  assert.ok((await context(phrase)).includes('Search with Book catalog · catalog.test'))
  assert.equal((await hits()).length, 1)
  await clickSearch(true)
  await selected('Wiki')
  assert.equal(
    (await hits()).at(-1),
    'https://en.wikipedia.org/wiki/Special:Search?search=' + encodeURIComponent(phrase),
  )
  assert.equal((await state()).prefs.engine, book.id)
  await send({ type: 'select', id: original })
  await selected('Catalog')
  await context('!g words')
  await clickSearch()
  await selected('Matches')
  assert.equal((await hits()).at(-1), 'https://catalog.test/books?q=!g%20words')
  await send({ type: 'select', id: original })
  await selected('Catalog')
  await context('stale selection')
  await send({ type: 'split', value: '!lib-2 split view' })
  await page.getByTitle('Matches', { exact: true }).last().waitFor()
  await page.waitForFunction(async () => !!(await window.elysium.state()).split)
  await clickSearch()
  await page.locator('.tab .spin').first().waitFor({ state: 'detached' })
  assert.equal((await hits()).at(-1), 'https://catalog.test/books?q=split%20view')
  assert.equal((await hits()).length, 4)
  await send({ type: 'unsplit' })
  console.log('Selection search, editable exclusion, alternate engine, split tab and stale menu passed')

  await send({ type: 'new' })
  await page.locator('.home').waitFor()
  await button('Search engine').click()
  await page.locator('.engine .dropdown').getByRole('button', { name: 'GitHub', exact: true }).click()
  assert.equal((await state()).prefs.engine, 'GitHub')
  await button('Search engine').click()
  await page.locator('.engine .dropdown').getByRole('button', { name: 'Book catalog', exact: true }).click()
  assert.equal((await state()).prefs.engine, book.id)
  const home = field('Search the web')
  await home.fill('!lib-2 night sky')
  await page.getByTitle('Search a site once').click()
  await page.getByRole('option').filter({ hasText: 'Wikipedia' }).click()
  assert.equal(await home.inputValue(), '!w night sky')
  await button('Manage search engines').click()
  await dialog().waitFor()
  await close()
  await page.getByRole('option').filter({ hasText: 'Wikipedia' }).waitFor()
  assert.equal(await home.inputValue(), '!w night sky')
  assert.ok(await home.evaluate((el) => document.activeElement === el && document.hasFocus()))
  await button('Manage search engines').click()
  await dialog().waitFor()
  const previous = (await state()).enginesId
  const saved = await readFile(settings, 'utf8')
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.equal(await home.inputValue(), '')
  assert.deepEqual((await state()).prefs.customEngines, [])
  assert.equal((await state()).prefs.engine, 'Google')
  assert.ok((await call(previous, makeDefault)).error)
  await home.fill('!lib-2 hidden query')
  await page.locator('.suggest-empty').waitFor()
  await home.press('Enter')
  assert.equal((await hits()).length, 4)
  await home.press('Escape')
  const temporary = await open()
  assert.ok((await call(temporary, makeDefault)).error)
  const draft = { name: 'Temporary', alias: 'lib-2', template: 'https://vaulted.test/find?q={query}' }
  const engine = await call(temporary, { type: 'save', draft })
  assert.ok(engine.id)
  assert.equal((await call(temporary, { type: 'default', id: engine.id })).id, engine.id)
  await close()
  await home.fill('stargazing')
  await home.press('Enter')
  await selected('Private matches')
  assert.equal((await hits()).at(-1), 'https://vaulted.test/find?q=stargazing')
  await send({ type: 'endPrivate' })
  await page.locator('.home').waitFor()
  assert.deepEqual((await state()).prefs.customEngines, [book])
  assert.equal((await state()).prefs.engine, book.id)
  assert.equal(await readFile(settings, 'utf8'), saved)
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.deepEqual((await state()).prefs.customEngines, [])
  assert.equal((await state()).prefs.engine, 'Google')
  assert.deepEqual(errors, [])
  console.log('New tab picker, shortcut switching, unknown shortcuts and disposable Private engines passed')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1200), errors)
    await page.screenshot({ path: '.tmp/engines-lifecycle-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
