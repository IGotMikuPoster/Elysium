import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

// All URLs are served locally, including the sites with recognizable icons.
const music = { title: 'Midnight sun · Nordic mix', url: 'https://open.spotify.com/playlist/midnight-sun' }
const lesson = { title: 'How to photograph the aurora', url: 'https://www.youtube.com/watch?v=aurora' }
const advice = { title: 'Iceland road trip · Route advice', url: 'https://www.reddit.com/r/VisitingIceland/' }
const kit = { title: 'Long exposure field guide', url: 'https://github.com/lightroom/field-guide' }
const map = { title: 'Aurora forecast · Tonight', url: 'https://north.test/forecast' }
const chapter = { title: 'Aurora photography · Camera setup', url: lesson.url + '&t=140' }
const fixtures = [music, lesson, kit, music, lesson, advice, map, advice, chapter]
// Each visit puts the previous page in the background, starting its idle clock.
const ages = [110, 95, 85, 80, 65, 58, 43, 23, 9]
const urls = fixtures.map((site) => site.url)

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/cleanup-'))
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const groupChange = (request) =>
  page.evaluate((request) => window.elysium.tabGroups('personal', request), request)
const visits = () => app.evaluate(({ app }) => app.visits)
const panel = () => page.getByRole('dialog', { name: 'Tab cleanup', exact: true })
const confirm = () => page.locator('dialog.cleanup-confirm')
const button = (name, area = panel()) => area.getByRole('button', { name, exact: true })
const field = () => panel().getByLabel('Search cleanup', { exact: true })
const rows = () => panel().locator('.cleanup-row')
const check = (id) => panel().locator('.cleanup-row[data-id="' + id + '"] input[type=checkbox]')
const selectAll = () => panel().getByRole('checkbox', { name: 'Select all', exact: true })
const ordered = (ids) => [...ids].sort((a, b) => a - b)
const displayed = async () =>
  ordered(await rows().evaluateAll((nodes) => nodes.map((el) => Number(el.dataset.id))))
const selection = async () =>
  ordered(
    await rows().evaluateAll((nodes) =>
      nodes.filter((el) => el.querySelector('input:checked')).map((el) => Number(el.dataset.id)),
    ),
  )
const layout = ({ active, split, tabGroups, tabs }) => ({
  active,
  split,
  tabGroups,
  tabs: tabs.map(({ id, title, url, pinned, muted, group, parent, position }) => ({
    id,
    title,
    url,
    pinned,
    muted,
    group,
    parent,
    position,
  })),
})
const live = () =>
  app.evaluate(({ webContents }) =>
    webContents
      .getAllWebContents()
      .filter((wc) => wc.getURL().startsWith('https://'))
      .map((wc) => wc.id)
      .sort((a, b) => a - b),
  )
async function until(read, description) {
  const end = Date.now() + 7500
  do {
    const found = await read()
    if (found) return found
    await delay(30)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + description)
}
async function shortcut(keyCode, modifiers) {
  await app.evaluate(
    ({ BrowserWindow, webContents }, { keyCode, modifiers }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.focus()
      const wc = webContents.getFocusedWebContents() ?? win.webContents
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers })
    },
    { keyCode, modifiers },
  )
}
async function size(width, height) {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [width, height],
  )
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
}
async function shot(suffix = '') {
  await page.mouse.move(4, 110)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => {
    const panel = document.querySelector('.cleanup-panel')
    const bounds = panel.getBoundingClientRect()
    return (
      bounds.left >= 0 &&
      bounds.top >= 0 &&
      bounds.right <= innerWidth &&
      bounds.bottom <= innerHeight &&
      panel.scrollWidth <= panel.clientWidth + 1 &&
      panel.scrollHeight <= panel.clientHeight + 1
    )
  })
  const bounds = await panel().boundingBox()
  const body = await panel().locator('.cleanup-body').boundingBox()
  const footer = panel().locator('footer')
  assert.ok((await footer.boundingBox()).y >= body.y + body.height, 'Footer must not cover tabs')
  for (const control of [footer, button('Review tabs'), button('Close tab cleanup')]) {
    const rect = await control.boundingBox()
    assert.ok(
      rect &&
        rect.x >= bounds.x &&
        rect.x + rect.width <= bounds.x + bounds.width &&
        rect.y >= bounds.y &&
        rect.y + rect.height <= bounds.y + bounds.height,
      'Controls fit inside the cleanup panel',
    )
  }
  await page.screenshot({ path: '.tmp/cleanup' + suffix + '.png', animations: 'disabled', caret: 'hide' })
}
async function open() {
  await shortcut('W', ['control', 'alt'])
  await panel().waitFor()
}
async function dismiss() {
  await button('Close tab cleanup').click()
  await panel().waitFor({ state: 'detached' })
}
async function arrange() {
  const ids = []
  const views = []
  try {
    for (const [index, site] of fixtures.entries()) {
      // Age only the isolated main process, while the automatic timer is off.
      await app.evaluate(({ app }, age) => {
        app.realNow ??= Date.now
        Date.now = () => app.realNow() - age * 60_000
      }, ages[index])
      await send({ type: 'navigate', value: site.url, target: index ? 'new' : undefined })
      await page.locator('.tab.selected').getByTitle(site.title, { exact: true }).waitFor()
      await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
      ids.push((await state()).active)
      views.push(
        await app.evaluate(
          ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.id,
        ),
      )
    }
  } finally {
    await app.evaluate(({ app }) => {
      Date.now = app.realNow
    })
  }
  await send({ type: 'pin', id: ids[0] })
  await send({ type: 'mute', id: ids[4] })
  await send({ type: 'select', id: ids[1] })
  await send({ type: 'panel', panel: 'groups' })
  await page.locator('.groups-panel').waitFor()
  const notes = await groupChange({
    type: 'create',
    ids: [ids[1], ids[2], ids[7]],
    name: 'Field notes',
    color: 'Teal',
  })
  const extra = await groupChange({
    type: 'create',
    ids: ids.slice(3, 6),
    name: 'Inspiration',
    color: 'Coral',
  })
  assert.ok(notes.group, notes.error)
  assert.ok(extra.group, extra.error)
  assert.deepEqual(await groupChange({ type: 'toggle', id: extra.group }), {})
  await send({ type: 'panel', panel: null })
  await page.locator('.groups-panel').waitFor({ state: 'detached' })
  return { ids, views }
}

try {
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
      if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
      app.visits.push(url)
      const fixture = fixtures.find((item) => item.url === url)
      if (!fixture) return new Response(null, { status: 404 })
      return new Response(
        '<!doctype html><title>' + fixture.title + '</title><h1>' + fixture.title + '</h1>',
        {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        },
      )
    })
  }, fixtures)
  await size(1280, 820)
  const { ids, views } = await arrange()
  const before = layout(await state())
  const extras = ids.slice(3, 6)
  const keep = [ids[0], ids[1], ids[7]]
  assert.deepEqual(await visits(), urls)
  assert.deepEqual(await live(), ordered(views))
  assert.ok(before.tabGroups.find((g) => g.name === 'Inspiration').collapsed)
  assert.ok(before.tabs.find((t) => t.id === ids[4]).muted)
  assert.equal(before.tabs.find((t) => t.id === ids[6]).parent, ids[5])

  await open()
  const { cleanup } = await state()
  assert.equal(cleanup.anchor, ids[1])
  assert.equal(cleanup.mode, 'duplicates')
  assert.deepEqual(await displayed(), ordered([...extras, ...keep]))
  assert.deepEqual(await selection(), extras)
  for (const id of keep) assert.equal(await check(id).isDisabled(), true)
  await shot()
  await size(800, 540)
  await shot('-small')
  assert.deepEqual(await visits(), urls)
  console.log('Exact duplicates, pinned and active protections, automatic keeper and compact layout passed')

  await button('All tabs').click()
  assert.deepEqual(await displayed(), ordered(ids))
  assert.deepEqual(await selection(), [])
  await selectAll().click()
  assert.deepEqual(await selection(), ids.slice(2))
  await selectAll().click()
  await check(ids[3]).click()
  await check(ids[5]).click({ modifiers: ['Shift'] })
  assert.deepEqual(await selection(), extras)
  await button('Other tabs').click()
  assert.deepEqual(
    await displayed(),
    ids.filter((id) => id !== ids[1]),
  )
  await button('Tabs to right').click()
  assert.deepEqual(await displayed(), ids.slice(2))
  await button('Inactive').click()
  const age = panel().getByLabel('Inactive for', { exact: true })
  assert.equal(await age.inputValue(), '30')
  assert.deepEqual(await displayed(), ids.slice(2, 6))
  await age.selectOption('15')
  assert.deepEqual(await displayed(), ids.slice(2, 7))
  await age.selectOption('60')
  assert.deepEqual(await displayed(), ids.slice(2, 4))
  await age.selectOption('120')
  assert.deepEqual(await displayed(), [])
  assert.ok(await button('Review tabs').isDisabled())
  console.log('Select all, Shift range, relative tab positions and idle thresholds passed')

  await button('Duplicates').click()
  await shortcut('F', ['control'])
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Search cleanup')
  await field().fill('INSPIRATION aurora')
  assert.deepEqual(await displayed(), [ids[4]])
  assert.deepEqual(await selection(), [ids[4]])
  await check(ids[4]).click()
  assert.ok(await button('Review tabs').isDisabled())
  await check(ids[4]).click()
  await button('Review tabs').click()
  await confirm().waitFor()
  assert.ok(await button('Cancel', confirm()).evaluate((el) => el === document.activeElement))
  assert.ok((await confirm().innerText()).includes(lesson.title))
  assert.ok(!(await confirm().innerText()).includes(music.title))
  await button('Cancel', confirm()).click()
  await confirm().waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Review tabs')
  assert.deepEqual(layout(await state()), before)
  assert.deepEqual(await live(), ordered(views))
  assert.deepEqual(await visits(), urls)
  await field().press('Escape')
  assert.equal(await field().inputValue(), '')
  assert.deepEqual(await selection(), [ids[4]])
  await selectAll().click()
  assert.deepEqual(await selection(), extras)
  await size(1280, 820)
  await button('Review tabs').click()
  await button('Confirm close', confirm()).click()
  await confirm().waitFor({ state: 'hidden' })
  await button('Undo cleanup').waitFor()
  const reduced = await state()
  assert.equal(reduced.cleanup.undo, 3)
  assert.equal(reduced.active, before.active)
  assert.deepEqual(
    reduced.tabs.map((tab) => tab.id),
    before.tabs.filter((tab) => !extras.includes(tab.id)).map((tab) => tab.id),
  )
  assert.deepEqual(
    reduced.tabGroups.map((g) => g.name),
    ['Field notes'],
  )
  assert.equal(reduced.tabs.find((t) => t.id === ids[6]).parent, ids[2])
  const remaining = ordered(views.filter((_, index) => !extras.includes(ids[index])))
  assert.deepEqual(await live(), remaining)
  assert.deepEqual(await visits(), urls)
  console.log(
    'Search excluded hidden tabs, Cancel kept every view, confirmed cleanup released only the selected group',
  )

  await dismiss()
  await open()
  await button('Undo cleanup').click()
  await until(async () => !(await state()).cleanup.undo, 'undo')
  const restored = await state()
  assert.deepEqual(layout(restored), before)
  assert.deepEqual(
    restored.tabs.filter((t) => t.parked).map((t) => t.id),
    extras,
  )

  // Closing an already sleeping tab should work without waking it. Ctrl+Z
  // belongs to text editing until the user moves focus out of the search box.
  await button('Undo cleanup').waitFor({ state: 'detached' })
  await button('All tabs').click()
  await check(ids[4]).click()
  await button('Review tabs').click()
  await button('Confirm close', confirm()).click()
  await button('Undo cleanup').waitFor()
  assert.equal((await state()).cleanup.undo, 1)
  await field().press('a')
  assert.equal(await field().inputValue(), 'a')
  await field().press('Control+z')
  assert.equal(await field().inputValue(), '')
  assert.equal((await state()).cleanup.undo, 1)
  await button('Undo cleanup').focus()
  await shortcut('Z', ['control'])
  await button('Undo cleanup').waitFor({ state: 'detached' })
  assert.deepEqual(layout(await state()), before)
  await dismiss()
  assert.deepEqual(await live(), remaining)
  assert.deepEqual(await visits(), urls)
  await send({ type: 'select', id: ids[4] })
  await until(async () => {
    const snapshot = await state()
    const tab = snapshot.tabs.find((item) => item.id === ids[4])
    return (
      snapshot.active === tab.id &&
      !tab.parked &&
      !tab.loading &&
      !tab.error &&
      (await visits()).length > urls.length
    )
  }, 'one restored tab to load')
  assert.deepEqual(await visits(), [...urls, lesson.url])
  assert.equal((await live()).length, remaining.length + 1)
  assert.deepEqual(
    (await state()).tabs.filter((t) => t.parked).map((t) => t.id),
    [ids[3], ids[5]],
  )
  assert.deepEqual(errors, [])
  console.log(
    'Undo restored exact order, groups, parent links and mute state without requests. Selecting one tab loaded it once',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1200), errors, await visits())
    await page.screenshot({ path: '.tmp/cleanup-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
