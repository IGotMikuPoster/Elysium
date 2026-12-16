import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

// All sites are intercepted inside the isolated profile. No public page is requested.
const fixtures = [
  { title: 'Spring issue draft', url: 'https://studio.test/issues/spring' },
  { title: 'Field guide outline', url: 'https://studio.test/field-guide' },
  { title: 'Typography tools', url: 'https://github.com/topics/typography' },
  { title: 'Color palette kits', url: 'https://github.com/topics/color-palette' },
  { title: 'Letterpress archive', url: 'https://archive.test/monographs' },
  { title: 'Coastal woodcuts', url: 'https://archive.test/prints' },
  { title: 'Bookbinding workshop', url: 'https://www.youtube.com/results?search_query=bookbinding' },
  { title: 'Focus mix', url: 'https://open.spotify.com/' },
]
const [draft, outline, typography, palettes, archive, prints, workshop, music] = fixtures
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/tab-groups-'))
const sessionFile = join(profile, 'tabs.session')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const panel = () => page.locator('.groups-panel')
const button = (name) => panel().getByRole('button', { name, exact: true })
const row = ({ title }) => panel().locator('.tg-row').filter({ hasText: title })
const selectBox = (site) => row(site).getByRole('checkbox', { name: 'Select tab', exact: true })
const strip = (site) => page.locator('.tabstrip .tab').getByTitle(site.title, { exact: true })
const chip = (title) => page.locator('.tabstrip').getByTitle(title, { exact: true })
const dialog = (name) => page.getByRole('dialog', { name, exact: true })
const visits = () => app.evaluate(({ app }) => app.fixtureVisits)
const tab = (snapshot, site) => snapshot.tabs.find((item) => item.url === site.url)
const group = (snapshot, site) => snapshot.tabGroups.find((item) => item.id === tab(snapshot, site).group)
const persisted = ({ active, split, tabGroups, tabs }) => ({
  active,
  split,
  tabGroups,
  tabs: tabs.map(({ url, id, pinned, group }) => ({ url, id, pinned, group })),
})

async function open() {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, session }, fixtures) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.fixtureVisits = []
    session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
      if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
      app.fixtureVisits.push(url)
      const fixture = fixtures.find((item) => item.url === url)
      if (!fixture) return new Response(null, { status: 404 })
      return new Response(
        '<!doctype html><title>' +
          fixture.title +
          '</title><h1>' +
          fixture.title +
          '</h1><input placeholder="Draft">',
        {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        },
      )
    })
  }, fixtures)
}

async function quit() {
  const closed = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await closed
  app = undefined
}

async function visit(site) {
  if (site !== draft) {
    await page.getByTitle('New tab (Ctrl + T)').click()
    await page.locator('.home').waitFor()
  }
  const field = page.getByLabel('Address bar', { exact: true })
  await field.fill(site.url)
  await field.press('Enter')
  await strip(site).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
}

async function shortcut(keyCode) {
  await app.evaluate(({ webContents }, keyCode) => {
    const contents = webContents.getFocusedWebContents()
    for (const type of ['keyDown', 'keyUp'])
      contents.sendInputEvent({ type, keyCode, modifiers: ['control', 'shift'] })
  }, keyCode)
}

async function showGroups() {
  await shortcut('G')
  await panel().waitFor()
}

async function waitForPage(site, previousId) {
  await page.waitForFunction(
    async ({ url, previousId }) => {
      const snapshot = await window.elysium.state()
      const active = snapshot.tabs.find((item) => item.id === snapshot.active)
      return (
        active.id !== previousId && active.url === url && !active.loading && !active.parked && !active.error
      )
    },
    { url: site.url, previousId },
  )
  // Parked tabs already have a saved title and URL before the first navigation starts.
  const committed = await app.evaluate(async ({ BrowserWindow }, url) => {
    const wc = BrowserWindow.getAllWindows()[0].contentView.children[0].webContents
    if (wc.getURL() !== url || wc.isLoading()) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Fixture did not finish loading')), 5000)
        wc.once('did-stop-loading', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
    return wc.getURL()
  }, site.url)
  assert.equal(committed, site.url)
}

async function dismiss() {
  await panel().getByTitle('Close tab groups', { exact: true }).click()
  await panel().waitFor({ state: 'detached' })
}

async function submit(editor, name) {
  await editor.getByRole('button', { name, exact: true }).click()
  await editor.waitFor({ state: 'detached' })
}

async function nameGroup(name, color, edit = false) {
  const action = edit ? 'Edit group' : 'New group'
  if (edit) await panel().getByTitle(action, { exact: true }).click()
  else await button(action).click()
  const editor = dialog(action)
  await editor.getByLabel('Group name', { exact: true }).fill(name)
  await editor.getByRole('button', { name: color, exact: true }).click()
  await submit(editor, edit ? 'Save changes' : 'Create group')
  await button(name).waitFor()
}

async function currentDraft(write = false) {
  return app.evaluate(
    async ({ BrowserWindow }, { url, write }) => {
      const visible = BrowserWindow.getAllWindows()[0].contentView.children
      const wc = visible.find((view) => view.webContents?.getURL() === url)?.webContents
      if (!wc) {
        throw new Error(
          'Expected the draft to be visible. Attached views ' +
            JSON.stringify(
              visible.map((view) => ({
                url: view.webContents?.getURL(),
                loading: view.webContents?.isLoading(),
                children: view.children.length,
              })),
            ),
        )
      }
      if (write) await wc.executeJavaScript('document.querySelector("input").value="still editing"')
      return { id: wc.id, value: await wc.executeJavaScript('document.querySelector("input").value') }
    },
    { url: draft.url, write },
  )
}

async function shot(name) {
  await page.mouse.move(50, 65)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)
  await page.screenshot({ path: '.tmp/' + name + '.png' })
}

try {
  await open()
  for (const site of fixtures) await visit(site)
  const initial = await state()
  assert.equal(initial.restoreTabs, false)
  await send({ type: 'pin', id: tab(initial, music).id })
  await strip(draft).click()
  const original = await currentDraft(true)
  await showGroups()
  assert.equal(await panel().getByRole('checkbox', { name: 'Select tab', checked: true }).count(), 0)
  assert.equal(await selectBox(music).isDisabled(), true)
  for (const site of [draft, outline]) await selectBox(site).check()
  await nameGroup('Spring issue', 'Blue')
  const created = await state()
  const id = tab(created, draft).group
  assert.ok(id)
  assert.equal(tab(created, outline).group, id)
  assert.deepEqual(created.tabGroups, [{ id, name: 'Spring issue', color: 'Blue', collapsed: false }])
  await nameGroup('Editorial', 'Pink', true)
  const edited = await state()
  assert.deepEqual(edited.tabGroups, [{ id, name: 'Editorial', color: 'Pink', collapsed: false }])
  await button('All tabs').click()
  await button('Group by site').click()
  const preview = dialog('Group by site')
  for (const host of ['github.com', 'archive.test']) await preview.getByText(host, { exact: true }).waitFor()
  assert.equal((await state()).tabGroups.length, 1)
  await submit(preview, 'Create groups')
  const grouped = await state()
  assert.equal(grouped.tabGroups.length, 3)
  assert.deepEqual(group(grouped, draft), edited.tabGroups[0])
  const code = group(grouped, typography)
  const art = group(grouped, archive)
  assert.equal(tab(grouped, palettes).group, code.id)
  assert.equal(tab(grouped, prints).group, art.id)
  assert.notEqual(code.id, art.id)
  assert.equal(tab(grouped, music).group, undefined)
  assert.equal(tab(grouped, workshop).group, undefined)
  await dismiss()
  assert.deepEqual(await currentDraft(), original)
  console.log(
    'Keyboard access, pinned exclusion, group creation, renaming, colors and site suggestions passed',
  )

  for (const item of [code, art]) await chip('Collapse ' + item.name).click()
  await strip(typography).waitFor({ state: 'detached' })
  await strip(archive).waitFor({ state: 'detached' })
  await chip('Collapse Editorial').click()
  await strip(outline).waitFor({ state: 'detached' })
  await strip(draft).waitFor()
  await send({ type: 'split', id: tab(initial, outline).id })
  await page.locator('.split-view').waitFor()
  await strip(draft).waitFor()
  await strip(outline).waitFor()
  assert.deepEqual((await state()).split.ids, [tab(initial, draft).id, tab(initial, outline).id])
  assert.deepEqual(await currentDraft(), original)
  await send({ type: 'unsplit' })
  await page.locator('.split-view').waitFor({ state: 'detached' })
  await chip('Expand Editorial').click()
  await strip(workshop).dragTo(chip('Collapse Editorial'))
  await page.waitForFunction(
    async ({ url, id }) => (await window.elysium.state()).tabs.find((item) => item.url === url)?.group === id,
    { url: workshop.url, id },
  )
  const arranged = await state()
  await chip('Expand ' + code.name).dragTo(chip('Expand ' + art.name))
  const reordered = await state()
  assert.deepEqual(
    reordered.tabGroups.map((item) => item.id),
    [id, art.id, code.id],
  )
  assert.deepEqual(
    reordered.tabs.map((item) => item.url),
    [music, draft, outline, workshop, archive, prints, typography, palettes].map((site) => site.url),
  )
  await page.getByTitle('Tab canvas (Ctrl + Space)').click()
  await page.locator('.canvas').getByTitle('Tab groups', { exact: true }).click()
  await panel().waitFor()
  await button('Undo').click()
  await panel().getByRole('button', { name: 'Undo', disabled: true, exact: true }).waitFor()
  assert.deepEqual(persisted(await state()), persisted(arranged))
  await button('All tabs').click()
  await shot('tab-groups')
  await button('Editorial').click()
  await panel().getByTitle('Save group to bookmarks', { exact: true }).click()
  await page.waitForFunction(async () => (await window.elysium.state()).prefs.bookmarks.length > 0)
  const { bookmarks, bookmarkFolders } = (await state()).prefs
  assert.deepEqual(bookmarkFolders, [['Editorial']])
  assert.deepEqual(
    bookmarks,
    [draft, outline, workshop].map((site) => ({ ...site, folder: ['Editorial'] })),
  )
  await dismiss()
  await strip(draft).click()
  assert.deepEqual(await currentDraft(), original)
  assert.deepEqual(
    await visits(),
    fixtures.map((site) => site.url),
  )
  console.log(
    'Collapse, split visibility, drag to group, reordering, undo, group bookmarks and live draft retention passed',
  )

  const draftId = tab(initial, draft).id
  await send({ type: 'branch', id: draftId })
  await page.locator('.home').waitFor()
  const branch = await state()
  const linked = branch.tabs.find((item) => item.id === branch.active)
  assert.equal(linked.group, id)
  assert.equal(linked.parent, draftId)
  await send({ type: 'close', id: linked.id })
  await page.getByTitle('New tab (Ctrl + T)').click()
  await page.locator('.home').waitFor()
  await chip('Collapse Editorial').click()
  await chip('Expand Editorial').waitFor()
  await page.locator('.home').click({ position: { x: 10, y: 15 } })
  await shot('group-strip')
  const before = await state()
  assert.equal(before.tabs.find((item) => item.id === before.active).group, undefined)
  assert.equal(existsSync(sessionFile), false)
  await page.locator('.space-button').click()
  await page.getByRole('switch', { name: 'Restore tabs on startup', checked: false }).click()
  await page.getByRole('switch', { name: 'Restore tabs on startup', checked: true }).waitFor()
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.equal(await page.locator('.tabstrip').count(), 1)
  assert.equal(await page.locator('.group-chip').count(), 0)
  assert.deepEqual((await state()).tabGroups, [])
  await showGroups()
  await selectBox({ title: 'New Tab' }).check()
  await nameGroup('Private notes', 'Teal')
  const temporary = (await state()).tabGroups
  assert.deepEqual(
    temporary.map((item) => item.name),
    ['Private notes'],
  )
  const stale = await page.evaluate(
    (id) => window.elysium.tabGroups('personal', { type: 'toggle', id }),
    temporary[0].id,
  )
  assert.ok(stale.error)
  assert.deepEqual((await state()).tabGroups, temporary)
  await quit()
  const file = await readFile(sessionFile)
  assert.ok(file.length)
  const catalog = await readFile(join(profile, 'spaces.json'), 'utf8')
  for (const text of ['Editorial', 'Private notes', draft.url]) {
    assert.equal(file.includes(text), false)
    assert.equal(catalog.includes(text), false)
  }

  // Keep the new tab active on restart so every fixture can be intercepted before it loads.
  await open()
  const restored = await state()
  assert.equal(restored.restoreError, '')
  assert.equal(restored.space, 'personal')
  assert.deepEqual(persisted(restored), persisted(before))
  assert.deepEqual(await visits(), [])
  assert.equal(restored.tabs.filter((item) => item.parked).length, fixtures.length)
  await chip('Expand ' + code.name).click()
  await chip('Collapse ' + code.name).waitFor()
  assert.deepEqual(await visits(), [])
  await send({ type: 'select', id: draftId })
  await strip(draft).waitFor()
  assert.equal((await currentDraft()).value, '')
  assert.deepEqual(await visits(), [draft.url])
  console.log('Linked and standalone tabs, protected restart, Private exclusion and lazy reopening passed')

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 540))
  await page.waitForFunction(() => innerWidth === 800 && innerHeight === 540)
  const contents = await currentDraft()
  for (const [direction, sign] of [
    ['right', 1],
    ['left', -1],
  ]) {
    const control = page.getByTitle('Scroll tabs ' + direction, { exact: true })
    await control.waitFor()
    const from = await page.locator('.tabstrip').evaluate((el) => el.scrollLeft)
    await control.click()
    await page.waitForFunction(
      async ({ from, sign }) => {
        const el = document.querySelector('.tabstrip')
        const moved = el.scrollLeft
        if (sign * (moved - from) <= 0) return false
        await new Promise(requestAnimationFrame)
        return el.scrollLeft === moved
      },
      { from, sign },
    )
    const scrolled = await state()
    assert.equal(scrolled.active, draftId)
    assert.equal(scrolled.tabs.filter((tab) => tab.parked).length, fixtures.length - 1)
    assert.deepEqual(await currentDraft(), contents)
    assert.deepEqual(await visits(), [draft.url])
  }
  console.log('Compact strip overflow buttons scrolled both ways without switching or loading tabs')
  await showGroups()
  assert.ok(await panel().evaluate((el) => el.scrollWidth <= el.clientWidth))
  await button('Editorial').click()
  await panel().getByTitle('Ungroup', { exact: true }).click()
  await button('Editorial').waitFor({ state: 'detached' })
  const ungrouped = await state()
  assert.equal(ungrouped.tabs.length, before.tabs.length)
  assert.equal(ungrouped.tabGroups.length, 2)
  for (const site of [draft, outline, workshop]) assert.equal(tab(ungrouped, site).group, undefined)
  await button('Undo').click()
  await button('Editorial').waitFor()
  await dismiss()
  console.log('Compact tab organizer and ungrouping without closing pages passed')

  const live = await currentDraft(true)
  await send({ type: 'panel', panel: 'spaces' })
  await send({ type: 'editSpace', name: 'Studio', icon: 'Work', theme: 'Forest' })
  await page.getByRole('button', { name: 'Spaces · Studio' }).waitFor()
  assert.equal(await page.locator('.tabstrip').count(), 1)
  const studio = (await state()).space
  await send({ type: 'chooseSpace', space: 'personal' })
  await send({ type: 'transfer', id: draftId, space: studio })
  const personal = await state()
  assert.equal(tab(personal, draft), undefined)
  assert.equal(group(personal, outline).name, 'Editorial')
  await send({ type: 'chooseSpace', space: studio })
  await strip(draft).waitFor()
  assert.equal(tab(await state(), draft).group, undefined)
  assert.deepEqual(await currentDraft(), live)
  await showGroups()
  await selectBox(draft).check()
  await nameGroup('Editorial', 'Amber')
  const incoming = group(await state(), draft)
  await send({ type: 'panel', panel: 'spaces' })
  await send({ type: 'removeSpace', space: studio })
  await page.getByRole('button', { name: 'Spaces · Personal' }).waitFor()
  assert.equal(await page.locator('.tabstrip').count(), 1)
  const merged = await state()
  assert.equal(merged.spaces.length, 1)
  assert.equal(group(merged, outline).id, id)
  assert.equal(group(merged, outline).name, 'Editorial')
  assert.equal(group(merged, draft).name, 'Editorial (2)')
  assert.equal(group(merged, draft).color, incoming.color)
  assert.notEqual(group(merged, draft).id, incoming.id)
  assert.deepEqual(await currentDraft(), live)
  console.log('Moving an individual tab and merging identically named groups preserved the live page')

  await page.getByTitle('Bookmarks (Ctrl + B)', { exact: true }).click()
  await page.locator('.bm-side').getByRole('button', { name: 'Editorial', exact: true }).click()
  const requests = await visits()
  await page.getByRole('button', { name: 'Open folder as group', exact: true }).click()
  await page.locator('.bookmarks-panel').waitFor({ state: 'detached' })
  await waitForPage(draft, draftId)
  const opened = await state()
  const folderGroup = opened.tabGroups.find((item) => item.name === 'Editorial (3)')
  assert.ok(folderGroup)
  assert.equal(opened.tabs.length, merged.tabs.length + 3)
  const copies = opened.tabs.filter((item) => item.group === folderGroup.id)
  assert.deepEqual(
    copies.map((item) => item.url),
    [draft.url, outline.url, workshop.url],
  )
  assert.ok(copies.every((item) => !merged.tabs.some((existing) => existing.id === item.id)))
  assert.equal(opened.active, copies[0].id)
  assert.deepEqual(
    copies.map((item) => item.parked),
    [false, true, true],
  )
  assert.deepEqual(await visits(), [...requests, draft.url])
  const fresh = await currentDraft()
  assert.notEqual(fresh.id, live.id)
  assert.equal(fresh.value, '')
  await send({ type: 'select', id: copies[1].id })
  await waitForPage(outline, copies[0].id)
  assert.deepEqual(await visits(), [...requests, draft.url, outline.url])
  await send({ type: 'select', id: draftId })
  await waitForPage(draft, copies[0].id)
  assert.deepEqual(await currentDraft(), live)
  assert.deepEqual(await visits(), [...requests, draft.url, outline.url])
  console.log(
    'Bookmark folder opened as a separate group, preserving the original draft and loading pages on demand',
  )

  for (const copy of copies) await send({ type: 'close', id: copy.id })
  assert.deepEqual((await state()).tabGroups, merged.tabGroups)
  await shortcut('T')
  await waitForPage(workshop, draftId)
  const reopened = await state()
  const last = reopened.tabs.find((item) => item.id === reopened.active)
  assert.deepEqual(
    reopened.tabGroups.find((item) => item.id === last.group),
    folderGroup,
  )
  assert.deepEqual(await visits(), [...requests, draft.url, outline.url, workshop.url])
  assert.deepEqual(errors, [])
  console.log('Ctrl+Shift+T restored the last closed tab and its group')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1200), errors)
    await shot('tab-groups-failure').catch(() => {})
  }
  throw error
} finally {
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
