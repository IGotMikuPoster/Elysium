import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

// All URLs are served by a local protocol handler, even the ones with familiar icons.
const github = { title: 'GitHub', url: 'https://github.com/', favorite: true }
const notes = {
  title: 'Design notes',
  url: 'https://design.test/notes',
  folder: ['Design studio'],
  favorite: true,
}
const music = { title: 'Focus mix', url: 'https://open.spotify.com/playlist/focus', favorite: true }
const video = { title: 'Film essays', url: 'https://www.youtube.com/playlist?list=essays', favorite: true }
const channel = { title: 'Discord', url: 'https://discord.com/app', favorite: true }
const journal = { title: 'Weekend reading', url: 'https://reading.test/', favorite: true }
const forms = {
  title: 'An atlas of letterforms',
  url: 'https://type.test/atlas',
  folder: ['Design studio', 'Typography', 'Books'],
  note: 'Second edition',
}
const sketch = {
  title: 'Urban sketching',
  url: 'https://www.reddit.com/r/urbansketchers/',
  folder: ['Art & illustration'],
  favorite: true,
}
const links = [
  github,
  forms,
  notes,
  music,
  video,
  channel,
  journal,
  sketch,
  { title: 'Live channels', url: 'https://www.twitch.tv/directory', favorite: true },
  { title: 'Sketchbooks', url: 'https://ink.test/archive', folder: ['Art & illustration'], favorite: true },
  { title: 'Release notes', url: 'https://github.com/IGotMikuPoster/Elysium', favorite: true },
  { title: 'Night sky', url: 'https://orbit.test/', folder: ['Observatory'], favorite: true },
  ...Array.from({ length: 155 }, (_, i) => ({
    title: 'Expedition ' + (i + 1),
    url: 'https://orbit.test/expeditions/' + (i + 1),
    folder: ['Observatory', 'Expeditions'],
    favorite: i % 4 === 2,
  })),
]
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/bookmark-bar-'))
const preferences = join(profile, 'preferences.json')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const saved = async () => JSON.parse(await readFile(preferences, 'utf8'))
const visits = () => app.evaluate(({ app }) => app.visits)
const bar = () => page.locator('.bookmark-bar')
const visible = () =>
  bar()
    .locator('.bar-link')
    .evaluateAll((elements) => elements.map((el) => el.dataset.url))
const favorite = (item) => bar().locator('.bar-link[data-url="' + item.url + '"]')
const flyout = () => page.getByRole('dialog', { name: 'Browse bookmarks', exact: true })
const button = (name) => flyout().getByRole('button', { name, exact: true })
const field = () => flyout().getByLabel('Search bookmarks', { exact: true })
const closed = () => flyout().waitFor({ state: 'detached' })
const pressed = (name) => flyout().getByRole('button', { name, exact: true, pressed: true }).waitFor()
const focused = (area) => area.evaluate((el) => document.activeElement === el)

async function size(width, height) {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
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
  await app.evaluate(({ app, BrowserWindow, session }, sites) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.visits = []
    session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
      if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
      app.visits.push(url)
      const site = sites.find((s) => s.url === url)
      if (!site) return new Response(null, { status: 404 })
      return new Response('<title>' + site.title + '</title><h1>' + site.title + '</h1>', {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      })
    })
  }, links)
  await size(1350, 840)
}

async function quit() {
  const done = app.waitForEvent('close', { timeout: 10000 })
  await page.evaluate(() => window.elysium.send({ type: 'quit' }))
  await done
  app = undefined
}

async function shortcut(keyCode, modifiers) {
  await app.evaluate(
    ({ webContents }, { keyCode, modifiers }) => {
      const wc = webContents.getFocusedWebContents()
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers })
    },
    { keyCode, modifiers },
  )
}

async function shot(name) {
  await page.mouse.move(8, 160)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/bookmark-bar' + name + '.png', animations: 'disabled', caret: 'hide' })
}

async function checkFit() {
  const overflow = await bar().locator('.bar-more').boundingBox()
  const controls = await bar()
    .locator('.bar-link')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().right))
  assert.ok(controls.length >= 3)
  assert.ok(controls.every((x) => x <= overflow.x + 1))
  assert.ok(
    await flyout().evaluate((el) => {
      const box = el.getBoundingClientRect()
      return (
        box.left >= 0 &&
        box.top >= 0 &&
        box.right <= innerWidth &&
        box.bottom <= innerHeight &&
        el.scrollWidth <= el.clientWidth
      )
    }),
  )
}

async function browse() {
  await bar().locator('.bar-all').click()
  await pressed('All bookmarks')
}

async function selected(item) {
  await page.locator('.tab.selected').getByTitle(item.title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  const data = await state()
  assert.equal(data.tabs.find((tab) => tab.id === data.active).url, item.url)
  return data.active
}

try {
  await writeFile(preferences, JSON.stringify({ bookmarks: links }))
  await open()
  assert.equal(await bar().count(), 0)
  await shortcut('B', ['control', 'shift'])
  await favorite(github).waitFor()
  await browse()
  await page.locator('.home').waitFor()
  await checkFit()
  await shot('')
  await button('Design studio').click()
  await button('Typography').click()
  await button('Books').click()
  await button(forms.title).waitFor()
  await button('Add ' + forms.title + ' to favorites').click()
  await favorite(forms).waitFor()
  await button('Remove ' + forms.title + ' from favorites').click()
  await favorite(forms).waitFor({ state: 'detached' })
  assert.deepEqual(
    (await saved()).bookmarks.find((item) => item.url === forms.url),
    forms,
  )
  await button('Back to parent folder').click()
  await button('Books').waitFor()
  await page.keyboard.press('Escape')
  await button('Typography').waitFor()
  await page.keyboard.press('Escape')
  await button('Design studio').waitFor()
  await button('Observatory').click()
  assert.equal(await button('Open folder as group').count(), 0)
  await field().press('ArrowDown')
  assert.ok(await focused(button('Expeditions')))
  await page.keyboard.press('ArrowRight')
  await button('Expedition 1').waitFor()
  await button('Next page').click()
  await button('Expedition 49').waitFor()
  await button('Previous page').click()
  await button('Expedition 1').waitFor()
  await field().press('PageDown')
  await button('Expedition 49').waitFor()
  await field().press('PageUp')
  await button('Expedition 1').waitFor()
  await field().press('ArrowDown')
  await page.keyboard.press('ArrowLeft')
  await button('Expeditions').waitFor()
  await button('Back to parent folder').click()
  await field().fill('no such match')
  assert.equal(await flyout().locator('.bf-open').count(), 0)
  await field().press('Escape')
  await button('Design studio').waitFor()
  await field().press('Escape')
  await closed()
  assert.deepEqual(await visits(), [])
  console.log('Bookmarks bar toggle, nested folders, Escape, favorite changes and metadata retention passed')

  await shortcut('B', ['alt', 'shift'])
  await bar().locator('.bar-link:focus').waitFor()
  assert.ok(await focused(favorite(github)))
  await page.keyboard.press('End')
  assert.ok(await focused(bar().locator('.bar-link').last()))
  await page.keyboard.press('Home')
  assert.ok(await focused(favorite(github)))
  await page.keyboard.press('ArrowRight')
  assert.ok(await focused(favorite(notes)))
  await page.keyboard.press('Shift+ArrowRight')
  await page.waitForFunction(
    (url) => document.querySelectorAll('.bar-link')[2]?.dataset.url === url,
    notes.url,
  )
  assert.ok(await focused(favorite(notes)))
  await favorite(video).dragTo(favorite(github))
  await page.waitForFunction((url) => document.querySelector('.bar-link')?.dataset.url === url, video.url)
  const order = [video.url, github.url, music.url, notes.url]
  assert.deepEqual((await visible()).slice(0, 4), order)
  assert.deepEqual(
    (await saved()).bookmarks
      .filter((item) => item.favorite)
      .slice(0, 4)
      .map((item) => item.url),
    order,
  )
  assert.deepEqual(await visits(), [])
  await quit()
  await open()
  await favorite(video).waitFor()
  assert.deepEqual((await visible()).slice(0, 4), order)
  console.log('Keyboard focus, Shift reordering, pointer drag and restart preserved the chosen order')

  const wide = await visible()
  await size(800, 540)
  await page.waitForFunction((count) => document.querySelectorAll('.bar-link').length < count, wide.length)
  await bar().locator('.bar-more').click()
  await pressed('Favorites')
  await checkFit()
  await shot('-small')
  await button('All bookmarks').click()
  await pressed('All bookmarks')
  await bar().locator('.bar-all[aria-expanded=true]').waitFor()
  await bar().locator('.bar-more').click()
  await pressed('Favorites')
  await field().fill('expedition 155')
  await button(links.at(-1).title).waitFor()
  await button('Move ' + links.at(-1).title + ' to front').click()
  await favorite(links.at(-1)).waitFor()
  assert.equal((await visible())[0], links.at(-1).url)
  await button('Manage bookmarks').click()
  await closed()
  await page.locator('.bm-undo').click()
  await page.locator('.bm-undo:disabled').waitFor()
  await closed()
  await page.locator('.bookmarks-panel').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.bookmarks-panel').waitFor({ state: 'detached' })
  await size(1350, 840)
  await page.waitForFunction((count) => document.querySelectorAll('.bar-link').length === count, wide.length)
  assert.deepEqual(await visible(), wide)
  assert.deepEqual(await visits(), [])
  console.log(
    'Compact overflow, search beyond the visible links, full manager and widening passed without visiting pages',
  )

  const initial = (await state()).active
  await favorite(github).click()
  assert.equal(await selected(github), initial)
  await favorite(notes).click({ modifiers: ['Control'] })
  await page.locator('.tab').getByTitle(notes.title, { exact: true }).waitFor()
  assert.equal((await state()).active, initial)
  await favorite(music).click({ modifiers: ['Alt'] })
  const newTab = await selected(music)
  assert.notEqual(newTab, initial)
  assert.equal((await state()).tabs.length, 3)
  await browse()
  await button(journal.title).click({ button: 'middle' })
  await page.locator('.tab').getByTitle(journal.title, { exact: true }).waitFor()
  assert.equal((await state()).active, newTab)
  await shortcut('F', ['control'])
  await flyout().locator('input:focus').waitFor()
  await field().fill('typography letterforms')
  await button(forms.title).waitFor()
  await field().press('Enter')
  await closed()
  assert.equal(await selected(forms), newTab)
  await favorite(video).click({ modifiers: ['Shift'] })
  const other = await selected(video)
  assert.deepEqual((await state()).split.ids, [newTab, other])
  assert.deepEqual(await visits(), [github.url, notes.url, music.url, journal.url, forms.url, video.url])
  console.log(
    'Current, background, middle click, Alt new tab, keyboard search and Shift split opened the intended pages',
  )

  await browse()
  await button('Design studio').click()
  await button('Open folder as group').click()
  await closed()
  const data = await state()
  const group = data.tabGroups.find((item) => item.name === 'Design studio')
  assert.ok(group)
  const members = data.tabs.filter((tab) => tab.group === group.id)
  assert.deepEqual(members.map((tab) => tab.url).sort(), [notes.url, forms.url].sort())
  assert.deepEqual(
    members.map((tab) => tab.parked),
    [false, true],
  )
  assert.deepEqual(errors, [])
  console.log('Opening a folder as a tab group included nested bookmarks and kept background pages asleep')

  await quit()
  const many = Array.from({ length: 20000 }, (_, index) => ({
    title: 'Atlas card ' + (index + 1),
    url: 'https://library.test/item/' + (index + 1),
    favorite: true,
    note: index === 19999 ? 'Dernière feuille' : '',
    folder: ['Archive', 'Volume ' + Math.floor(index / 50)],
  }))
  await writeFile(preferences, JSON.stringify({ bookmarks: many, bookmarkBar: 'always' }))
  await open()
  await bar().locator('.bar-more').click()
  await pressed('Favorites')
  assert.equal(await bar().locator('.bar-items button').count(), 32)
  assert.equal(await flyout().locator('.bf-open').count(), 48)
  await field().fill('derniere feuille')
  await button('Atlas card 20000').waitFor()
  await button('Move Atlas card 20000 to front').click()
  await favorite(many.at(-1)).waitFor()
  assert.equal((await visible())[0], many.at(-1).url)
  assert.equal((await saved()).bookmarks.length, 20000)
  assert.deepEqual(await visits(), [])
  assert.deepEqual(errors, [])
  console.log(
    'At 20,000 favorites, the last entry was searchable by note and could be promoted without opening any pages',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1500), errors)
    await shot('-failure').catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
