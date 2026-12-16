import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { openFixture } from './support/hotkeys.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/hotkeys-'))
const errors = []
let fixture
try {
  fixture = await openFixture(profile, errors)
  const {
    page,
    editor,
    button,
    search,
    dialog,
    edit,
    shortcut,
    current,
    state,
    disk,
    record,
    recorder,
    assign,
    shot,
    size,
    gone,
  } = fixture
  const rows = editor.locator('.hotkey-row')
  const ids = () => rows.evaluateAll((nodes) => nodes.map((node) => node.dataset.id))
  const keys = (id) =>
    editor.locator('.hotkey-row[data-id="' + id + '"] .hotkey-assign kbd').allTextContents()
  async function checkLayout() {
    assert.ok(
      await editor.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        const footer = el.querySelector('footer').getBoundingClientRect()
        const list = el.querySelector('.hotkey-list')
        return (
          rect.left >= 0 &&
          rect.top >= 0 &&
          rect.right <= innerWidth &&
          rect.bottom <= innerHeight + 1 &&
          footer.bottom <= rect.bottom &&
          list.scrollWidth <= list.clientWidth + 1 &&
          list.getBoundingClientRect().bottom <= footer.top + 1
        )
      }),
    )
  }
  await size(1280, 820)
  await edit()
  assert.equal(await rows.count(), 30)
  await checkLayout()
  assert.deepEqual(await current(), {})
  assert.ok(await button('Apply').isDisabled())
  await button('Unassigned').click()
  assert.deepEqual((await ids()).sort(), [
    'blocker',
    'duplicate',
    'engines',
    'previousTab',
    'switcher',
    'wallpaper',
  ])
  await button('Tabs').click()
  assert.equal(await rows.count(), 10)
  await button('All shortcuts').click()
  await page.keyboard.press('Control+f')
  assert.ok(await search.evaluate((el) => el === document.activeElement))
  await search.fill('Ctrl + Shift + U')
  assert.deepEqual(await ids(), ['memory'])
  await search.press('Enter')
  const memory = recorder('Memory saver')
  await memory.waitFor()
  await page.keyboard.press('Control+w')
  await memory.getByText(/shortcut is reserved/i).waitFor()
  assert.equal((await state()).tabs.length, 1)
  await page.keyboard.press('Escape')
  await gone(memory)
  await page.keyboard.press('Escape')
  assert.equal(await search.inputValue(), '')
  assert.equal(await rows.count(), 30)
  assert.ok(await button('Apply').isDisabled())
  console.log('Search, filters, keyboard selection and reserved Ctrl+W recording passed')

  await assign('Duplicate tab', 'F8')
  await assign('Tab canvas', 'Control+Alt+Q')
  assert.deepEqual(await keys('duplicate'), ['F8'])
  assert.deepEqual(await keys('tabs'), ['Ctrl', 'Alt', 'Q'])
  await search.focus()
  await shot('')
  await size(800, 540)
  await checkLayout()
  await shot('-small')
  await record('Split view')
  const split = recorder('Split view')
  await page.keyboard.press('F8')
  await split.getByText('Used by Duplicate tab').waitFor()
  await shot('-conflict')
  await button('Cancel', split).click()
  await gone(split)
  assert.deepEqual(await keys('duplicate'), ['F8'])
  await record('Split view')
  await page.keyboard.press('F8')
  await button('Reassign', split).click()
  await gone(split)
  assert.deepEqual(await keys('split'), ['F8'])
  assert.deepEqual(await keys('duplicate'), [])
  await assign('Duplicate tab', 'Control+Shift+s')
  await button('Reset shortcut for Split view').click()
  await split.getByText('Used by Duplicate tab').waitFor()
  await button('Reassign', split).click()
  await gone(split)
  assert.deepEqual(await keys('split'), ['Ctrl', 'Shift', 'S'])
  await button('Changed').click()
  assert.deepEqual(await ids(), ['tabs'])
  assert.deepEqual(await current(), {})
  await button('Cancel').click()
  await gone()
  assert.deepEqual(await current(), {})
  console.log('Compact layout, conflicts, reassignment, per-action reset and draft cancellation passed')

  await size(1280, 820)
  await shortcut('F', ['alt'])
  await dialog('Browser menu')
    .getByRole('button', { name: /^Keyboard shortcuts/ })
    .click()
  await editor.waitFor()
  await assign('History', 'F8')
  await assign('Duplicate tab', 'Control+Alt+Q')
  await button('Clear shortcut for Bookmarks').click()
  await button('Changed').click()
  assert.deepEqual(await ids(), ['duplicate', 'bookmarks', 'history'])
  await page.keyboard.press('Control+Enter')
  await gone()
  const saved = { bookmarks: '', history: 'F8', duplicate: 'Ctrl Alt Q' }
  assert.deepEqual(await disk(), saved)
  assert.deepEqual(await current(), saved)
  await page
    .locator('.toolbar [data-tool=history]')
    .getAttribute('title')
    .then((title) => assert.equal(title, 'History (F8)'))
  assert.equal(await page.locator('.toolbar [data-tool=bookmarks]').getAttribute('title'), 'Bookmarks')
  await shortcut('F8')
  await page.locator('.history-panel').waitFor()
  await shortcut('F8')
  await gone(page.locator('.history-panel'))
  await shortcut('K', ['control'])
  const palette = page.getByLabel('Search commands and pages')
  await palette.fill('Ctrl+Alt+Q')
  const top = page.getByRole('option').first()
  assert.match(await top.innerText(), /Duplicate tab/)
  await palette.fill('keyboard shortcuts')
  await palette.press('Enter')
  await editor.waitFor()
  await button('Reset all').click()
  await button('Apply').click()
  await gone()
  assert.deepEqual(await disk(), {})
  assert.deepEqual(await current(), {})
  await shortcut('H', ['control'])
  await page.locator('.history-panel').waitFor()
  assert.deepEqual(errors, [])
  console.log('Menu, Apply, tooltips, shortcut execution, command search and restoring defaults passed')
} catch (error) {
  if (fixture) {
    await fixture.shot('-failure').catch(() => {})
    console.error((await fixture.page.locator('body').innerText()).slice(-800), errors)
  }
  throw error
} finally {
  await fixture?.app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
