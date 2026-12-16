import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseBookmarkHTML } from '../src/bookmark-html.ts'
import { launch } from './support/launch.mjs'

// All sites, file pickers and bookmarks are local fixtures for this disposable profile.
const legacy = { title: 'Tide tables', url: 'https://tidebook.test/' }
const guide = {
  title: 'A field guide to rock pools',
  url: 'https://tidebook.test/guides/rock-pools',
  folder: ['Field trips'],
  note: 'Pack binoculars & check the tide before heading out.',
  favorite: true,
}
const studio = { title: 'Weave Studio', url: 'https://weave.test/' }
const atlas = { title: 'A pocket atlas of letterforms', url: 'https://letterpress.test/atlas' }
const journal = { title: 'A walking journal', url: 'https://ramble.test/coast' }
const fixture = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
  <DT><H3>Design &amp; type</H3>
  <DL><p>
    <DT><A HREF="https://pigment.test/palettes">Colour from the natural world</A>
    <DT><A HREF="https://www.youtube.com/results?search_query=sketchbook+tours">Sketchbook tours on YouTube</A>
    <DT><H3>Typography</H3>
    <DL><p>
      <DT><A HREF="${atlas.url}">${atlas.title}</A>
      <DT><A HREF="https://github.com/topics/variable-fonts">Variable font projects on GitHub</A>
    </DL><p>
  </DL><p>
  <DT><H3>Weekend reading</H3>
  <DL><p>
    <DT><A HREF="https://stargazer.test/guide">The night sky this month</A>
    <DT><A HREF="https://open.spotify.com/search/quiet%20piano">Quiet piano for reading</A>
    <DT><A HREF="https://inkwell.test/essays">Ink &amp; grain — collected essays</A>
  </DL><p>
  <DT><A HREF="https://WEAVE.test">Weave portfolio</A>
  <DT><A HREF="${atlas.url}">Letterforms</A>
  <DT><A HREF="file:///guide.pdf">Local guide</A>
</DL><p>`

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/bookmarks-'))
const input = join(profile, 'import.html')
const output = join(profile, 'export.html')
const prefs = join(profile, 'preferences.json')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const request = (type) => page.evaluate((type) => window.elysium.bookmarks({ type }), type)
const library = async () => {
  const { bookmarks, bookmarkFolders } = (await state()).prefs
  return { bookmarks, bookmarkFolders }
}
const panel = () => page.locator('.bookmarks-panel')
const button = (name) => panel().getByRole('button', { name, exact: true })
const destination = (name) => panel().locator('.bm-side').getByRole('button', { name, exact: true })
const field = (name) => panel().getByLabel(name, { exact: true })
const entries = () => panel().locator('.bookmark-entry')
const entry = ({ title }) =>
  entries().filter({ has: page.locator('.bookmark-open').filter({ hasText: title }) })
const dialog = (name) => page.getByRole('dialog', { name, exact: true })
const activity = () => app.evaluate(({ app }) => app.bookmarkActivity)

async function open() {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(
    ({ app, BrowserWindow, dialog, session }, { input, output, sites }) => {
      BrowserWindow.getAllWindows()[0].focus()
      const log = (app.bookmarkActivity = { imports: 0, exports: 0, visits: [] })
      dialog.showOpenDialog = async () => {
        log.imports++
        return { canceled: false, filePaths: [input] }
      }
      dialog.showSaveDialog = async () => {
        log.exports++
        return { canceled: false, filePath: output }
      }
      function intercept(partition) {
        async function respond({ url }) {
          if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
          log.visits.push(url)
          const site = sites.find((item) => item.url === url)
          if (!site) return new Response(null, { status: 404 })
          if (app.pendingBookmarkPage) await app.pendingBookmarkPage.promise
          return new Response('<!doctype html><title>' + site.title + '</title><h1>' + site.title + '</h1>', {
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          })
        }
        for (const scheme of ['http', 'https']) partition.protocol.handle(scheme, respond)
      }
      intercept(session.fromPartition('persist:sites'))
      intercept(session.fromPartition('shell'))
      app.on('session-created', intercept)
    },
    { input, output, sites: [studio, atlas, journal] },
  )
}

async function control(keyCode) {
  await app.evaluate(({ webContents }, keyCode) => {
    const contents = webContents.getFocusedWebContents()
    for (const type of ['keyDown', 'keyUp'])
      contents.sendInputEvent({ type, keyCode, modifiers: ['control'] })
  }, keyCode)
}

async function showBookmarks() {
  await control('B')
  await panel().waitFor()
}

async function visit(site) {
  const address = page.getByLabel('Address bar', { exact: true })
  await address.fill(site.url)
  await address.press('Enter')
  await page.locator('.tab.selected').getByTitle(site.title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
}

async function useFavoriteShortcuts(checked) {
  await page.getByRole('button', { name: 'Customize', exact: true }).click()
  const name = 'Use favorites as shortcuts'
  await dialog('Customize').getByRole('switch', { name, checked: !checked }).click()
  await dialog('Customize').getByRole('switch', { name, checked }).waitFor()
  await submit('Customize', 'Close panel')
  await page.locator('.home').waitFor()
}

async function submit(title, name = title) {
  const form = dialog(title)
  await form.getByRole('button', { name, exact: true }).click()
  await form.waitFor({ state: 'detached' })
}

async function undo(expected) {
  await button('Undo').click()
  await page.waitForFunction(async () => !(await window.elysium.state()).bookmarkUndo)
  assert.deepEqual(await library(), expected)
}

async function shot(name) {
  await page.mouse.move(50, 65)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.locator('.bm-feedback').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(250)
  await page.screenshot({ path: '.tmp/' + name + '.png' })
}

try {
  await writeFile(prefs, JSON.stringify({ bookmarks: [legacy] }))
  await writeFile(input, fixture)
  await open()
  assert.deepEqual(await library(), { bookmarks: [legacy], bookmarkFolders: [] })
  await visit(studio)
  await control('D')
  await page.waitForFunction(async () => (await window.elysium.state()).starred)
  await showBookmarks()
  await entry(studio).waitFor()
  await button('New folder').click()
  await field('Folder name').fill(guide.folder[0])
  await button('Create folder').click()
  await destination(guide.folder[0]).waitFor()
  await button('All bookmarks').click()
  await entry(legacy).getByTitle('Edit bookmark', { exact: true }).click()
  await field('Bookmark title').fill(guide.title)
  await field('Bookmark address').fill(guide.url)
  await field('Bookmark folder').selectOption({ label: guide.folder[0] })
  await field('Note').fill(guide.note)
  await button('Save bookmark').click()
  await entry(guide).getByTitle('Add to favorites', { exact: true }).click()
  await entry(guide).getByTitle('Remove from favorites', { exact: true }).waitFor()
  const before = await library()
  assert.deepEqual(
    before.bookmarks.find((item) => item.url === guide.url),
    guide,
  )
  assert.equal(before.bookmarks.length, 2)
  for (const filter of ['Favorites', guide.folder[0], 'Unfiled']) {
    await destination(filter).click()
    await entry(filter === 'Unfiled' ? studio : guide).waitFor()
    assert.equal(await entries().count(), 1)
  }
  await button('All bookmarks').click()
  const search = field('Search bookmarks')
  await search.fill('BINOCULARS')
  await entry(studio).waitFor({ state: 'detached' })
  await entry(guide).getByTitle('Delete bookmark', { exact: true }).click()
  await entry(guide).waitFor({ state: 'detached' })
  assert.deepEqual((await library()).bookmarks, [studio])
  await undo(before)
  await search.clear()
  await entry(guide).waitFor()
  console.log('Legacy bookmarks, Ctrl+D, Ctrl+B, editing, folders, favorites, note search and undo passed')

  await button('Import').click()
  const preview = dialog('Import bookmarks')
  await preview.waitFor()
  assert.deepEqual(await preview.locator('.bm-totals strong').allTextContents(), ['7', '3', '2', '1'])
  assert.deepEqual(await library(), before)
  await shot('bookmark-import')
  await submit('Import bookmarks', 'Cancel')
  assert.ok((await request('commitImport')).error)
  assert.deepEqual(await library(), before)
  await button('Import').click()
  await submit('Import bookmarks')
  await entry(atlas).waitFor()
  const saved = await library()
  assert.equal(saved.bookmarks.length, 9)
  assert.equal(new Set(saved.bookmarks.map((item) => item.url)).size, 9)
  assert.deepEqual(
    saved.bookmarks.find((item) => item.url === studio.url),
    studio,
  )
  const nested = ['Design & type', 'Typography']
  assert.deepEqual(
    saved.bookmarks.find((item) => item.url === atlas.url),
    { ...atlas, folder: nested },
  )
  assert.equal(saved.bookmarkFolders.length, 4)
  assert.equal(
    saved.bookmarks.every((item) => item.url.startsWith('https://')),
    true,
  )
  assert.deepEqual(await activity(), { imports: 2, exports: 0, visits: [studio.url] })
  await shot('bookmarks')
  await destination('Typography').click()
  await entry(atlas).waitFor()
  assert.equal(await entries().count(), 2)
  console.log('Import review, cancel, commit, nested folders, duplicate and unsupported links passed')

  const closed = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await closed
  app = undefined
  await open()
  assert.deepEqual(await library(), saved)
  const shortcuts = page.locator('.home .shortcuts .launch')
  const defaults = await shortcuts.allTextContents()
  await useFavoriteShortcuts(true)
  assert.deepEqual(await shortcuts.allTextContents(), [guide.title, 'Library'])
  assert.deepEqual((await state()).favoriteLinks, [{ title: guide.title, url: guide.url }])
  await page.getByRole('button', { name: 'Library', exact: true }).click()
  await entry(guide).waitFor()
  await button('Close bookmarks').click()
  await useFavoriteShortcuts(false)
  assert.deepEqual(await shortcuts.allTextContents(), defaults)
  assert.deepEqual((await state()).favoriteLinks, [])
  console.log('Favorite shortcuts, Library button and restoring regular shortcuts passed')

  await showBookmarks()
  await button('Export').click()
  await page.getByRole('status').filter({ hasText: 'Exported' }).waitFor()
  const html = await readFile(output, 'utf8')
  assert.match(html, /NETSCAPE-Bookmark-file-1/i)
  assert.match(html, /Design &amp; type/)
  assert.match(html, /binoculars &amp; check/)
  const exported = parseBookmarkHTML(html)
  assert.deepEqual(new Set(exported.bookmarks), new Set(saved.bookmarks))
  assert.deepEqual(new Set(exported.bookmarkFolders), new Set(saved.bookmarkFolders))
  assert.equal(exported.skipped + exported.duplicates, 0)
  assert.deepEqual(await activity(), { imports: 0, exports: 1, visits: [] })
  console.log('Persistence and HTML export including folders, notes and favorites passed')

  for (const item of [atlas, studio])
    await entry(item).getByRole('checkbox', { name: 'Select bookmark', exact: true }).check()
  await button('Move').click()
  await field('Move to').selectOption({ label: guide.folder[0] })
  await submit('Move bookmarks', 'Move here')
  const moved = await library()
  for (const item of [atlas, studio])
    assert.deepEqual(moved.bookmarks.find((entry) => entry.url === item.url).folder, guide.folder)
  await undo(saved)

  await destination(nested[0]).click()
  await button('Rename folder').click()
  await field('Folder name').fill('Art direction')
  await submit('Rename folder')
  await destination('Art direction').waitFor()
  const renamed = await library()
  assert.deepEqual(renamed.bookmarks.find((item) => item.url === atlas.url).folder, [
    'Art direction',
    'Typography',
  ])
  await undo(saved)
  await destination(nested[0]).click()
  await button('Remove folder').click()
  await submit('Remove folder')
  const removed = await library()
  assert.equal(removed.bookmarks.length, saved.bookmarks.length)
  assert.equal(removed.bookmarkFolders.length, saved.bookmarkFolders.length - 2)
  assert.deepEqual(
    removed.bookmarks.find((item) => item.url === atlas.url),
    atlas,
  )
  await undo(saved)
  await button('All bookmarks').click()
  await entry(studio).dragTo(destination(guide.folder[0]))
  await entry(studio).locator('.bm-tag').filter({ hasText: guide.folder[0] }).waitFor()
  await undo(saved)
  console.log('Multi-select move, nested folder rename, removal without losing links, drag and undo passed')

  // Hold a background response so the renderer must preserve the library across loading updates.
  const active = (await state()).active
  const rows = await entries().allTextContents()
  assert.equal(rows.length, saved.bookmarks.length)
  const background = page.locator('.tab:not(.selected)')
  await entry(studio).getByRole('checkbox', { name: 'Select bookmark', exact: true }).check()
  await app.evaluate(({ app }) => {
    app.pendingBookmarkPage = Promise.withResolvers()
  })
  try {
    await button('Open').click()
    await background.locator('.spin').waitFor()
    assert.deepEqual(await entries().allTextContents(), rows)
  } finally {
    await app.evaluate(({ app }) => {
      app.pendingBookmarkPage.resolve()
      delete app.pendingBookmarkPage
    })
  }
  await background.getByTitle(studio.title, { exact: true }).waitFor()
  await background.locator('.spin').waitFor({ state: 'detached' })
  assert.equal((await state()).active, active)
  assert.deepEqual(await entries().allTextContents(), rows)
  await destination('Typography').waitFor()

  await button('Close bookmarks').click()
  await visit(journal)
  await showBookmarks()
  await button('Save open tabs').click()
  const folder = ['Travel plans']
  await field('Folder name').fill(folder[0])
  await submit('Save open tabs', 'Save tabs')
  await entry(journal).waitFor()
  assert.deepEqual(await library(), {
    bookmarks: [...saved.bookmarks, { ...journal, folder }],
    bookmarkFolders: [...saved.bookmarkFolders, folder],
  })
  assert.equal((await state()).starred, true)
  await destination('All bookmarks').click()
  await control('Z')
  await entry(journal).waitFor({ state: 'detached' })
  assert.deepEqual(await library(), saved)
  assert.equal((await state()).starred, false)
  assert.deepEqual(await entries().allTextContents(), rows)
  console.log('Background tab loading, save open tabs without duplicates and Ctrl+Z passed')

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 540))
  await page.waitForFunction(() => innerWidth === 800 && innerHeight === 540)
  assert.ok(await panel().evaluate((node) => node.scrollWidth <= node.clientWidth))
  await field('Sort bookmarks').selectOption({ label: 'Favorites first' })
  await entries().first().getByText(guide.title, { exact: true }).waitFor()
  await control('F')
  await field('Search bookmarks').and(page.locator(':focus')).waitFor()
  await field('Search bookmarks').fill('letterpress.test')
  assert.equal(await entries().count(), 1)
  await entry(atlas).getByTitle('Edit bookmark', { exact: true }).click()
  const box = await dialog('Edit bookmark').boundingBox()
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 800 && box.y + box.height <= 540)
  await submit('Edit bookmark', 'Cancel')
  await entry(atlas).locator('.bookmark-open').click()
  await panel().waitFor({ state: 'detached' })
  await page.getByTitle(atlas.title, { exact: true }).waitFor()
  const visits = [studio.url, journal.url, atlas.url]
  assert.deepEqual((await activity()).visits, visits)
  console.log('Compact layout, sorting, Ctrl+F, domain search, editing and opening a bookmark passed')

  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  await showBookmarks()
  const empty = { bookmarks: [], bookmarkFolders: [] }
  assert.deepEqual(await library(), empty)
  assert.equal(await entries().count(), 0)
  for (const name of ['Import', 'Export']) {
    assert.equal(await button(name).count(), 0)
    assert.ok((await request(name.toLowerCase() + 'File')).error)
  }
  const temporary = { title: 'Private draft', url: 'https://draft.test/' }
  await button('New bookmark').click()
  await field('Bookmark title').fill(temporary.title)
  await field('Bookmark address').fill(temporary.url)
  await button('Save bookmark').click()
  await entry(temporary).waitFor()
  assert.deepEqual((await library()).bookmarks, [temporary])
  await send({ type: 'endPrivate' })
  assert.deepEqual(await library(), saved)
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.deepEqual(await library(), empty)
  await send({ type: 'endPrivate' })
  assert.deepEqual(await activity(), { imports: 0, exports: 1, visits })
  assert.equal((await readFile(prefs, 'utf8')).includes(temporary.url), false)
  assert.deepEqual(errors, [])
  console.log('Private library separation, disabled file operations and session teardown passed')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 900), errors)
    await shot('bookmarks-failure').catch(() => {})
  }
  throw error
} finally {
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
