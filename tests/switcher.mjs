import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

// Mock pages and their icons live inside the disposable sites partition.
function favicon(background, artwork) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32">' +
    '<rect width="32" height="32" rx="8" fill="' +
    background +
    '"/>' +
    artwork +
    '</svg>'
  return 'data:image/svg+xml,' + encodeURIComponent(svg)
}
const pages = [
  { title: 'Morning focus', url: 'https://open.spotify.com/playlist/focus' },
  { title: 'Elysium roadmap', url: 'https://github.com/IGotMikuPoster/Elysium' },
  {
    title: 'Quiraing trails',
    url: 'https://wander.test/skye',
    icon: favicon(
      '#2489dc',
      '<circle cx="23" cy="9" r="4" fill="#ffefae"/>' +
        '<path d="M3 25 12 8l6 11 4-5 7 11Z" fill="white"/>' +
        '<path d="m12 8 6 11-2 2-4-7-3 1Z" fill="#c6f4ff"/>',
    ),
  },
  {
    title: 'Ferry timetable',
    url: 'https://crossing.test/summer',
    icon: favicon(
      '#ee6552',
      '<rect x="5" y="7" width="22" height="20" rx="3" fill="white"/>' +
        '<path d="M10 5v4m12-4v4" stroke="white" stroke-width="3" stroke-linecap="round"/>' +
        '<path stroke="#ee6552" stroke-width="2" d="M5 13h22"/><path d="m11 20 3 3 7-7" fill="none" stroke="#ee6552" stroke-width="2.5"/>',
    ),
  },
  { title: 'Packing list', url: 'https://notes.test/gear' },
  {
    title: 'Aurora palette',
    url: 'https://pigment.test/aurora',
    icon: favicon(
      '#674cc9',
      '<path d="M2 19Q20-1 30 9Q14 10 2 23Z" fill="#80ffdd"/>' +
        '<path d="M7 25Q23 6 30 15Q19 15 7 25Z" fill="#ffd1ed"/>' +
        '<circle cx="8" cy="8" r="2" fill="white"/>',
    ),
  },
  { title: 'Photo selects', url: 'https://lens.test/highlands' },
  { title: 'Editing tips', url: 'https://www.youtube.com/watch?v=editing' },
  {
    title: 'Northern lights in the Scottish Highlands — field recording notes and equipment checklist',
    url: 'https://highlands.test/notes',
  },
  {
    title: 'Planning a return trip',
    url: 'https://a-long-unbroken-host-name-for-compact-layout-tests.test/plans',
  },
]
const preferences = {
  siteRules: [
    { host: 'notes.test', badge: { color: 'amber', symbol: 'bag', letter: 'N' } },
    { host: 'lens.test', badge: { color: 'mint', symbol: 'camera', letter: 'L' } },
  ],
}
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/switcher-'))
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const panel = (panel) => send({ type: 'panel', panel })
const dialog = () => page.getByRole('dialog', { name: 'Tab switcher', exact: true })
const button = (name) => dialog().getByRole('button', { name, exact: true })
const grid = () => dialog().getByRole('listbox')
const cards = () => dialog().getByRole('option')
const card = (id) => dialog().locator('.switcher-card[data-tab="' + id + '"]')
const active = (id) =>
  dialog()
    .locator('[data-tab="' + id + '"][aria-current="true"]')
    .waitFor()
const cursor = (id) =>
  dialog()
    .locator('[data-tab="' + id + '"][aria-selected="true"]')
    .waitFor()
// Electron handles these in before-input-event, which DOM-synthesized
// key events would bypass.
const input = (keyCode, modifiers = [], type) =>
  app.evaluate(
    ({ webContents }, [keyCode, modifiers, type]) => {
      const wc = webContents.getFocusedWebContents()
      for (const phase of type ? [type] : ['keyDown', 'keyUp']) {
        wc.sendInputEvent({ type: phase, keyCode, modifiers })
      }
    },
    [keyCode, modifiers, type],
  )

async function size(width, height) {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [width, height],
  )
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
}

async function start() {
  await writeFile(join(profile, 'preferences.json'), JSON.stringify(preferences))
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, session }, pages) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.visits = []
    session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
      app.visits.push(url)
      const fixture = pages.find((item) => item.url === url)
      if (!fixture) return new Response(null, { status: 404 })
      const icon = fixture.icon ? '<link rel="icon" href="' + fixture.icon + '">' : ''
      return new Response(
        '<!doctype html><title>' + fixture.title + '</title>' + icon + '<input placeholder="Draft">',
        {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        },
      )
    })
  }, pages)
  await size(1360, 860)
}

async function visit(index) {
  const { title, url, icon } = pages[index]
  await send({ type: 'navigate', value: url, target: index ? 'new' : undefined })
  const tab = page.locator('.tab.selected .tab-select').and(page.getByTitle(title, { exact: true }))
  await tab.waitFor()
  await tab.locator('.spin').waitFor({ state: 'detached' })
  if (icon) await tab.locator('.site-favicon').waitFor()
  if (index < 2) await send({ type: 'pin', id: (await state()).active })
}

async function groups(ids) {
  const { space } = await state()
  await panel('groups')
  await page.locator('.groups-panel').waitFor()
  for (const [name, color, subset] of [
    ['Skye trip', 'Teal', ids.slice(2, 5)],
    ['Studio', 'Violet', ids.slice(5, 8)],
  ]) {
    const result = await page.evaluate(({ space, request }) => window.elysium.tabGroups(space, request), {
      space,
      request: { type: 'create', name, color, ids: subset },
    })
    assert.ok(result.group, result.error)
  }
  await page.getByTitle('Close tab groups', { exact: true }).click()
  await page.locator('.groups-panel').waitFor({ state: 'detached' })
}

async function inspect(count, name) {
  await page.mouse.move(8, 160)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await dialog()
    .locator('.site-favicon image')
    .evaluateAll((nodes) => Promise.all(nodes.map((node) => node.decode())))
  assert.equal(await cards().count(), count)
  assert.ok(await grid().evaluate((element) => document.activeElement === element))
  assert.equal(await grid().getByRole('option', { selected: true }).count(), 1)
  const { switcher } = await state()
  assert.equal(
    await grid().getAttribute('aria-activedescendant'),
    await card(switcher.selected).getAttribute('id'),
  )
  assert.equal(
    Number(await card(switcher.selected).getAttribute('aria-posinset')),
    switcher.ids.indexOf(switcher.selected) + 1,
  )
  assert.equal(Number(await card(switcher.selected).getAttribute('aria-setsize')), switcher.ids.length)
  assert.equal(await dialog().locator('.switcher-commit kbd').textContent(), switcher.held ? 'Ctrl' : 'Enter')
  assert.ok(
    await dialog().evaluate((el) => {
      const rect = el.getBoundingClientRect()
      if (
        rect.x < 0 ||
        rect.y < 0 ||
        rect.right > innerWidth ||
        rect.bottom > innerHeight ||
        el.scrollWidth > el.clientWidth + 1 ||
        el.scrollHeight > el.clientHeight + 1
      )
        return false
      return [...el.querySelectorAll('.switcher-card,button')].every((item) => {
        const box = item.getBoundingClientRect()
        return (
          box.left >= rect.left &&
          box.top >= rect.top &&
          box.right <= rect.right + 1 &&
          box.bottom <= rect.bottom + 1
        )
      })
    }),
    'The switcher should fit within the available window',
  )
  if (name) await page.screenshot({ path: '.tmp/' + name + '.png', caret: 'hide', animations: 'disabled' })
}

async function manual() {
  await input('K', ['control'])
  const query = page.getByRole('combobox', { name: 'Search commands and pages' })
  await query.fill('tab switcher')
  await page
    .getByRole('option', { name: /Tab switcher/i })
    .first()
    .waitFor()
  await query.press('Enter')
  await dialog().waitFor()
  assert.equal((await state()).switcher.held, false)
}

async function pinTools(on) {
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  const menu = page.getByRole('dialog', { name: 'Browser menu' })
  for (const name of ['Tab switcher', 'Last used tab']) {
    const pinned = menu.getByRole('button', { name: 'Unpin ' + name + ' from toolbar', exact: true })
    const unpinned = menu.getByRole('button', { name: 'Pin ' + name + ' to toolbar', exact: true })
    await (on ? unpinned : pinned).click()
    await (on ? pinned : unpinned).waitFor()
  }
  await menu.getByRole('button', { name: 'Close menu' }).click()
  await menu.waitFor({ state: 'detached' })
}

async function closed(id) {
  await dialog().waitFor({ state: 'detached' })
  const next = await state()
  assert.equal(next.panel, null)
  assert.equal(next.switcher, undefined)
  assert.equal(next.active, id)
}

try {
  await start()
  for (let i = 0; i < 8; i++) await visit(i)
  const ids = (await state()).tabs.map((tab) => tab.id)
  await groups(ids)
  await send({ type: 'mute', id: ids[7] })
  await send({ type: 'select', id: ids[1] })
  await input('Control', ['control'], 'keyDown')
  await input('Tab', ['control'])
  await cursor(ids[2])
  await active(ids[1])
  const { switcher, active: origin } = await state()
  assert.equal(origin, ids[1])
  assert.equal(switcher.held, true)
  assert.deepEqual(switcher.ids, ids)
  assert.equal(await dialog().locator('.switcher-group').count(), 6)
  assert.equal(await dialog().locator('.site-favicon').count(), 3)
  assert.equal(await dialog().locator('.site-badge').count(), 2)
  assert.match(await card(ids[1]).getAttribute('aria-label'), /Current tab, Pinned/)
  assert.match(await card(ids[7]).getAttribute('aria-label'), /Studio, Muted/)
  await inspect(8, 'switcher')
  await input('Control', [], 'keyUp')
  await closed(ids[2])
  await manual()
  await cursor(ids[2])
  for (const [key, index] of [
    ['Home', 0],
    ['Right', 1],
    ['Down', 5],
    ['Left', 4],
    ['Up', 0],
    ['End', 7],
  ]) {
    await input(key)
    await cursor(ids[index])
    assert.equal((await state()).active, ids[2])
  }
  await button('Recently used').click()
  await dialog().getByRole('button', { name: 'Recently used', pressed: true }).waitFor()
  await cursor(ids[7])
  const recent = (await state()).switcher
  assert.deepEqual(recent.ids.slice(0, 3), [ids[2], ids[1], ids[7]])
  assert.deepEqual(
    await cards().evaluateAll((nodes) => nodes.map((el) => Number(el.dataset.tab))),
    recent.ids,
  )
  await button('Tab order').click()
  await dialog().getByRole('button', { name: 'Tab order', pressed: true }).waitFor()
  await cursor(ids[7])
  assert.deepEqual((await state()).switcher.ids, ids)
  await input('Escape')
  await closed(ids[2])
  console.log(
    'Held Ctrl+Tab, command palette, grid navigation, order switching and Escape preserved focus and selection',
  )

  await panel('switcher')
  await cursor(ids[2])
  await card(ids[6]).hover()
  await cursor(ids[2])
  await card(ids[6]).click()
  await closed(ids[6])
  await panel('switcher')
  await cursor(ids[6])
  await input('Left')
  await cursor(ids[5])
  await button('Recently used').click()
  await dialog().getByRole('button', { name: 'Recently used', pressed: true }).waitFor()
  assert.ok(await grid().evaluate((element) => element === document.activeElement))
  await page.keyboard.press('Enter')
  await closed(ids[5])
  await panel('switcher')
  await button('Close tab switcher').click()
  await closed(ids[5])
  await panel('switcher')
  await cursor(ids[5])
  await input('Down')
  await cursor(ids[1])
  await page.keyboard.press('Space')
  await closed(ids[1])
  console.log(
    'Hover kept the keyboard cursor, clicking, Enter and Space opened one tab, closing left the original active',
  )

  const originalToolbar = (await state()).prefs.toolbar
  await pinTools(true)
  await page.locator('.toolbar [data-tool="switcher"]').click()
  await cursor(ids[1])
  await card(ids[3]).click()
  await closed(ids[3])
  await page.locator('.toolbar [data-tool="previousTab"]').click()
  await page.locator('.tab.selected').getByTitle(pages[1].title, { exact: true }).waitFor()
  assert.equal((await state()).previousTab, ids[3])
  await visit(8)
  await visit(9)
  const all = (await state()).tabs.map((tab) => tab.id)
  assert.equal(all.length, 10)
  await send({ type: 'select', id: ids[4] })
  await panel('themes')
  await page.getByRole('button', { name: 'Blossom', exact: true }).click()
  await page.locator('.app[data-tone="light"]').waitFor()
  await input('Escape')
  await page.locator('.dialog.themes').waitFor({ state: 'detached' })
  await size(800, 540)
  await manual()
  await cursor(ids[4])
  await input('Right')
  await cursor(ids[5])
  await inspect(8, 'switcher-small')
  assert.ok(await button('Previous page').isDisabled())
  await input('PageDown')
  await cursor(all[9])
  await inspect(2, 'switcher-short')
  // Keep the entire name available even when the visible text is clipped.
  assert.ok((await card(all[8]).getAttribute('aria-label')).includes(pages[8].title))
  assert.ok((await card(all[9]).getAttribute('aria-label')).includes(new URL(pages[9].url).host))
  assert.ok(await button('Next page').isDisabled())
  await input('PageUp')
  await cursor(all[1])
  await button('Next page').click()
  await cursor(all[9])
  await button('Previous page').click()
  await cursor(all[1])
  await button('Next page').click()
  await card(all[8]).click()
  await closed(all[8])
  const more = page.getByRole('button', { name: 'More tools', exact: true })
  const overflow = page.getByRole('dialog', { name: 'More tools', exact: true })
  await more.click()
  await overflow.getByRole('button', { name: 'Tab switcher', exact: true }).click()
  await cursor(all[8])
  await input('Escape')
  await closed(all[8])
  await more.click()
  await overflow.getByRole('button', { name: 'Last used tab', exact: true }).click()
  await overflow.waitFor({ state: 'detached' })
  await page.locator('.tab.selected').getByTitle(pages[4].title, { exact: true }).waitFor()
  await pinTools(false)
  assert.deepEqual((await state()).prefs.toolbar, originalToolbar)
  console.log(
    'Pinning, activating and unpinning Tab switcher and Last used tab worked on wide and compact toolbars',
  )
  assert.deepEqual(
    await app.evaluate(({ app }) => app.visits),
    pages.map((item) => item.url),
  )
  assert.deepEqual(errors, [])
  console.log(
    'Compact light switcher, short last page, long titles, keyboard and pointer pagination worked without reloading pages',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: '.tmp/switcher-failure.png' }).catch(() => {})
    console.error((await state()).switcher, errors)
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
