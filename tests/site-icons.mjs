import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

// Each page and its declared icon are self-contained. Editing icons, including
// reverting to the page's original icon, should leave every loaded page alone.
function favicon(background, art) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">' +
    '<rect width="32" height="32" rx="9" fill="' +
    background +
    '"/>' +
    art +
    '</svg>'
  return 'data:image/svg+xml,' + encodeURIComponent(svg)
}
const radio = {
  url: 'https://soundwave.test/focus',
  title: 'Morning radio',
  icon: favicon(
    '#f15d6d',
    '<path d="M7 14v4m5-9v14m5-18v22m5-16v10m5-7v4" stroke="white" stroke-width="3" stroke-linecap="round"/>',
  ),
}
const notebook = { url: 'https://launchpad.test:8443/notes', title: 'Flight notes' }
const club = { url: 'https://meetups.test/sky', title: 'Astronomy club' }
const walks = {
  url: 'https://wander.test/paths',
  title: 'Coastal trails',
  icon: favicon(
    '#2187d5',
    '<circle cx="22" cy="10" r="4" fill="#ffffbf"/><path d="m3 25 10-17 6 11 4-4 6 10Z" fill="white"/>',
  ),
}
const weather = { url: 'https://forecast.test/weekend', title: 'Clear skies' }
const news = { url: 'https://news.launchpad.test/latest', title: 'Space news' }
const calendar = {
  url: 'https://launchpad.test/calendar',
  title: 'Launch calendar',
  icon: favicon(
    '#5346cd',
    '<path d="M18 5a11 11 0 1 0 9 15A10 10 0 0 1 18 5" fill="#fff"/><circle cx="24" cy="10" r="3" fill="#fff"/>',
  ),
}
const tide = { url: 'https://tides.test/west', title: 'Tide tables' }
const atlas = {
  url: 'https://atlas.test/stars',
  title: 'Star map',
  icon: favicon('#bd4d8c', '<path d="m16 2 4 10 10 4-10 4-4 10-4-10-10-4 10-4Z" fill="white"/>'),
}
const pins = [radio, notebook, club]
const fixtures = [...pins, walks, weather, news, calendar, tide, atlas]
const host = new URL(calendar.url).hostname
const seed = {
  clock: false,
  bookmarkBar: 'always',
  favoriteShortcuts: true,
  shortcuts: [radio, calendar, news].map(({ title, url }) => ({ title, url })),
  bookmarks: [
    [radio, 'Radio'],
    [calendar, 'Launches'],
    [walks, 'Trails'],
    [club, 'Meetups'],
    [news, 'News'],
    [weather, 'Weather'],
    [tide, 'Tides'],
    [atlas, 'Star map'],
  ].map(([site, title]) => ({ title, url: site.url, favorite: true })),
  siteRules: [
    { host, zoom: 110 },
    { host: 'meetups.test', badge: { color: 'violet', symbol: 'heart', letter: 'M' } },
    { host: 'forecast.test', badge: { color: 'amber', symbol: 'sparkles', letter: 'F' } },
    { host: 'soundwave.test', awake: true },
    { host: 'wander.test', motion: true },
  ],
}
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/site-icons-'))
const preferences = join(profile, 'preferences.json')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const savedRule = async () =>
  JSON.parse(await readFile(preferences, 'utf8')).siteRules.find((r) => r.host === host)
const tab = (site) => page.locator('.tab-select').and(page.getByTitle(site.title, { exact: true }))
const bar = (site) => page.locator('.bar-link[data-url="' + site.url + '"]')
const controls = () => page.getByRole('dialog', { name: 'Site controls', exact: true })
const trigger = () => controls().getByRole('button', { name: 'Customize site icon', exact: true })
const editor = () => page.getByRole('dialog', { name: 'Site icon', exact: true })
const button = (name) => editor().getByRole('button', { name, exact: true })
const pressed = (name) => editor().getByRole('button', { name, pressed: true, exact: true }).waitFor()
const letter = () => editor().getByLabel('Letter or number', { exact: true })
const closed = () => editor().waitFor({ state: 'detached' })
const rocket = '.site-badge[data-symbol="rocket"][data-color="mint"]'

async function size(width, height) {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [width, height],
  )
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
}

async function screenshot(name) {
  await page.mouse.move(8, 177)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page
    .locator('.site-favicon image')
    .evaluateAll((icons) => Promise.all(icons.map((icon) => icon.decode())))
  await page.screenshot({ path: '.tmp/' + name + '.png', animations: 'disabled', caret: 'hide' })
}

async function editorShot(name) {
  assert.ok(
    await editor().evaluate((el) => {
      const box = el.getBoundingClientRect()
      return (
        box.x >= 0 &&
        box.y >= 0 &&
        box.right <= innerWidth &&
        box.bottom <= innerHeight &&
        el.scrollWidth <= el.clientWidth + 1
      )
    }),
  )
  await screenshot(name)
}

async function open() {
  await writeFile(preferences, JSON.stringify(seed))
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, session }, fixtures) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.visits = []
    session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
      app.visits.push(url)
      const fixture = fixtures.find((site) => site.url === url)
      if (!fixture) return new Response(null, { status: 404 })
      const link = fixture.icon ? '<link rel="icon" href="' + fixture.icon + '">' : ''
      return new Response(
        '<!doctype html><title>' + fixture.title + '</title>' + link + '<input aria-label="Draft">',
        { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
      )
    })
  }, fixtures)
  await size(1440, 900)
}

async function visit(site) {
  await send({ type: 'navigate', value: site.url, target: site === radio ? undefined : 'new' })
  await page.locator('.tab.selected').getByTitle(site.title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  if (site.icon) await tab(site).locator('.site-favicon').waitFor()
  if (pins.includes(site)) await send({ type: 'pin', id: (await state()).active })
}

async function openControls(native) {
  await app.evaluate(({ webContents }, native) => {
    const wc = webContents.fromId(native)
    wc.focus()
    for (const type of ['keyDown', 'keyUp'])
      wc.sendInputEvent({ type, keyCode: 'Y', modifiers: ['control', 'shift'] })
  }, native)
  await trigger().waitFor()
  assert.equal(await controls().locator('.site-identity h3').innerText(), host)
}

async function testFailedWrite() {
  // Temporarily make the destination unwritable inside this disposable profile.
  await rename(preferences, preferences + '.saved')
  await mkdir(preferences)
  try {
    await button('Save icon').click()
    await editor()
      .getByRole('alert')
      .filter({ hasText: /could not save/i })
      .waitFor()
    await pressed('Mint')
    await pressed('Rocket')
    await tab(calendar).locator('.site-favicon').waitFor()
    await tab(notebook).locator('.site-letter').waitFor()
    assert.deepEqual(
      (await state()).prefs.siteRules.find((rule) => rule.host === host),
      { host, zoom: 110 },
    )
  } finally {
    await rmdir(preferences)
    await rename(preferences + '.saved', preferences)
  }
}

async function groupTabs() {
  const { space, tabs } = await state()
  await send({ type: 'panel', panel: 'groups' })
  await page.locator('.groups-panel').waitFor()
  for (const [name, color, sites] of [
    ['Coast trip', 'Teal', [walks, tide, weather]],
    ['Night sky', 'Violet', [calendar, news, atlas]],
  ]) {
    const ids = sites.map((site) => tabs.find((tab) => tab.url === site.url).id)
    const result = await page.evaluate(({ space, request }) => window.elysium.tabGroups(space, request), {
      space,
      request: { type: 'create', name, color, ids },
    })
    assert.ok(result.group, result.error)
  }
  await page.getByTitle('Close tab groups', { exact: true }).click()
  await send({ type: 'new' })
  await page.locator('.home').waitFor()
  await send({ type: 'verticalTabs' })
  await page.locator('.tab-rail').waitFor()
  await page.locator('.home').click({ position: { x: 12, y: 12 } })
}

try {
  await open()
  for (const site of [...pins, walks, weather, news, calendar]) await visit(site)
  await tab(notebook).locator('.site-letter').waitFor()
  await tab(news).locator('.site-letter').waitFor()
  await tab(club).locator('.site-badge').waitFor()
  await bar(calendar).locator('.site-favicon').waitFor()
  const native = await app.evaluate(
    ({ webContents }, url) => webContents.getAllWebContents().find((wc) => wc.getURL() === url).id,
    calendar.url,
  )
  const draft = (code) =>
    app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id).executeJavaScript(code), {
      id: native,
      code,
    })
  await draft('document.querySelector("input").value = "Launch window"')
  await openControls(native)
  await trigger().click()
  assert.ok(await button('Use default icon').isDisabled())
  await letter().fill('!')
  assert.equal(await letter().getAttribute('aria-invalid'), 'true')
  assert.ok(await button('Save icon').isDisabled())
  await letter().fill('z')
  await pressed('Letter')
  assert.equal(await letter().inputValue(), 'Z')
  await letter().press('Escape')
  await closed()
  assert.ok(await trigger().evaluate((el) => el === document.activeElement))
  assert.deepEqual(await savedRule(), { host, zoom: 110 })

  await trigger().press('Enter')
  assert.equal(await letter().inputValue(), 'L')
  await button('Rocket').click()
  await page.keyboard.press('ArrowRight')
  assert.equal(await button('Rocket').getAttribute('aria-pressed'), 'false')
  await page.keyboard.press('ArrowLeft')
  await pressed('Rocket')
  await button('Mint').click()
  await pressed('Mint')
  await editor().locator(rocket).first().waitFor()
  await editorShot('site-icons')
  await testFailedWrite()
  await button('Save icon').click()
  await closed()
  await controls()
    .locator('.site-identity ' + rocket)
    .waitFor()
  assert.deepEqual(await savedRule(), {
    host,
    zoom: 110,
    badge: { color: 'mint', symbol: 'rocket', letter: 'L' },
  })
  await controls().getByRole('button', { name: 'Close site controls' }).click()
  for (const location of [tab(calendar), tab(notebook), bar(calendar)])
    await location.locator(rocket).waitFor()
  await tab(news).locator('.site-letter').waitFor()
  assert.equal(await draft('document.querySelector("input").value'), 'Launch window')
  console.log(
    'Keyboard selection, Escape, failed save and retry, live updates across ports and subdomain isolation passed',
  )

  await visit(tide)
  await visit(atlas)
  await groupTabs()
  await page.locator('.tab-rail .tab.pinned ' + rocket).waitFor()
  await tab(calendar).locator(rocket).waitFor()
  await page.locator('.home .tile ' + rocket).waitFor()
  assert.equal(await page.locator('.home .site-favicon').count(), 2)
  assert.equal(await page.locator('.home .site-letter').count(), 1)
  assert.equal(await page.locator('.home .site-badge').count(), 3)
  await screenshot('icon-tabs')
  await page.getByRole('button', { name: 'Customize', exact: true }).click()
  await page.getByRole('button', { name: 'Blossom', exact: true }).click()
  await page.locator('.app[data-tone="light"]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.dialog.themes').waitFor({ state: 'detached' })
  await send({ type: 'panel', panel: 'split' })
  const item = page.locator('.dialog.split .list-link').filter({ hasText: calendar.title })
  await item.locator(rocket).waitFor()
  await item.click()
  await page.locator('.pane.current .pane-title[title="' + calendar.url + '"]').waitFor()
  const pane = page.locator('.pane-home').getByTitle(calendar.title, { exact: true })
  await pane.locator(rocket).waitFor()
  const split = (await state()).split.ids
  console.log('Pinned and grouped vertical tabs, favorite tiles, bookmarks bar and split picker passed')

  await size(800, 540)
  await openControls(native)
  await trigger().click()
  await pressed('Rocket')
  await button('Rose').click()
  await letter().fill('q')
  await pressed('Letter')
  await editorShot('site-icons-small')
  await letter().press('Enter')
  await closed()
  assert.deepEqual((await savedRule()).badge, { color: 'rose', symbol: 'letter', letter: 'Q' })
  await controls().locator('.site-identity .site-badge[data-color="rose"] [data-letter="Q"]').waitFor()
  await trigger().click()
  await button('Gamepad').click()
  await button('Cancel').click()
  await closed()
  await trigger().click()
  await pressed('Letter')
  assert.equal(await letter().inputValue(), 'Q')
  await button('Use default icon').click()
  await closed()
  assert.deepEqual(await savedRule(), { host, zoom: 110 })

  // An inactive host with only a custom icon should disappear from Saved sites.
  await controls().getByRole('button', { name: 'meetups.test', exact: true }).click()
  await trigger().click()
  await pressed('Heart')
  await button('Use default icon').click()
  await closed()
  await controls().locator('.site-search input:focus').waitFor()
  assert.ok(!(await state()).prefs.siteRules.some((rule) => rule.host === 'meetups.test'))
  await controls().getByRole('button', { name: 'Close site controls' }).click()
  await tab(calendar).locator('.site-favicon').waitFor()
  await tab(notebook).locator('.site-letter').waitFor()
  await tab(club).locator('.site-letter').waitFor()
  await pane.locator('.site-favicon').waitFor()
  await bar(calendar).locator('.site-favicon').waitFor()
  assert.deepEqual((await state()).split.ids, split)
  assert.equal(await draft('document.querySelector("input").value'), 'Launch window')
  assert.deepEqual(
    await app.evaluate(({ app }) => app.visits),
    fixtures.map((site) => site.url),
  )
  assert.deepEqual(errors, [])
  console.log(
    'Compact letter editor, Enter, Cancel and icon reset preserved zoom, draft and split without extra requests',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error(errors)
    await page.screenshot({ path: '.tmp/site-icons-failure.png' })
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
