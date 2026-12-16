import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { openFixture } from './support/hotkeys.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/hotkey-lifecycle-'))
const settings = join(profile, 'preferences.json')
const errors = []
let fixture
const changed = { memory: 'Ctrl Alt J', cleanup: 'F8', reader: '', toolbar: 'F7' }
try {
  await writeFile(settings, JSON.stringify({ engine: 'Bing', hotkeys: { tabs: 'Ctrl B' } }))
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
    assign,
    shot,
    size,
    gone,
    send,
    call,
  } = fixture
  await size(1250, 830)
  assert.deepEqual(await current(), {})
  assert.equal((await state()).prefs.engine, 'Bing')
  const id = await edit()
  for (const value of [
    false,
    null,
    [],
    ['Ctrl Alt Q'],
    { nope: 'F8' },
    { memory: 22 },
    { tabs: 'Ctrl B' },
    { history: 'Ctrl K' },
    { tabs: 'F2', cleanup: 'F2' },
    { memory: 'ctrl+w' },
  ]) {
    assert.ok((await call(id, value)).error)
    assert.deepEqual(await current(), {})
  }
  await search.fill('Ctrl H')
  assert.deepEqual(
    await editor.locator('.hotkey-row').evaluateAll((rows) => rows.map((row) => row.dataset.id)),
    ['history'],
  )
  await search.press('Escape')
  await assign('Memory saver', 'Control+Alt+j')
  await assign('Tab cleanup', 'F8')
  await assign('Customize toolbar', 'F7')
  await button('Clear shortcut for Reader mode').click()
  await rename(settings, settings + '.original')
  await mkdir(settings)
  try {
    await button('Apply').click()
    await editor.getByRole('alert').waitFor()
    assert.ok(await search.evaluate((el) => document.activeElement === el))
    assert.deepEqual(await current(), {})
    assert.ok(await button('Apply').isEnabled())
  } finally {
    await rmdir(settings)
    await rename(settings + '.original', settings)
  }
  await button('Apply').click()
  await gone()
  assert.deepEqual(await current(), changed)
  assert.deepEqual(await disk(), changed)
  assert.ok((await call(id, {})).error)
  console.log(
    'Invalid settings, conflicts, exact key search, failed save with retry and dismissed edits passed',
  )

  await shortcut('F7')
  const toolbar = dialog('Customize toolbar')
  await toolbar.waitFor()
  await toolbar.getByLabel('Find tools').fill('Ctrl + Alt + J')
  const choices = toolbar.locator('.toolbar-choice')
  assert.equal(await choices.count(), 1)
  assert.equal(await choices.first().getAttribute('data-tool'), 'memory')
  await button('Cancel', toolbar).click()
  await gone(toolbar)

  await send({ type: 'panel', panel: 'spaces' })
  await dialog('Spaces').waitFor()
  await send({ type: 'editSpace', name: 'Morning', theme: 'Pearl', icon: 'Orbit' })
  await page.locator('.app[data-theme=Pearl]').waitFor()
  assert.deepEqual(await current(), changed)
  await button('Customize', page).click()
  await button('Keyboard shortcuts', dialog('Customize')).click()
  await editor.waitFor()
  await button('Changed').click()
  await shot('-light')
  await button('Reset all').click()
  const stale = (await state()).hotkeyId
  await send({ type: 'chooseSpace', space: 'personal' })
  await gone()
  assert.ok((await call(stale, {})).error)
  assert.deepEqual(await current(), changed)
  assert.deepEqual(await disk(), changed)
  console.log(
    'Updated toolbar shortcut search, Customize entry, shared regular layout and stale Space check passed',
  )

  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  const secret = await edit()
  assert.deepEqual(await current(), changed)
  assert.ok((await call(id, {})).error)
  await editor.getByText('Temporary until you end Private').waitFor()
  await editor.getByText('Regular only', { exact: true }).first().waitFor({ state: 'attached' })
  await assign('Tab cleanup', 'F2')
  await button('Apply').click()
  await gone()
  assert.deepEqual(await current(), { ...changed, cleanup: 'F2' })
  assert.deepEqual(await disk(), changed)
  await shortcut('F2')
  await dialog('Tab cleanup').waitFor()
  await send({ type: 'endPrivate' })
  await gone(dialog('Tab cleanup'))
  assert.deepEqual(await current(), changed)
  assert.ok((await call(secret, {})).error)
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.deepEqual(await current(), changed)
  await send({ type: 'endPrivate' })
  await gone(page.locator('.private-note'))
  await fixture.close()
  fixture = undefined

  fixture = await openFixture(profile, errors)
  assert.deepEqual(await fixture.current(), changed)
  assert.deepEqual(await fixture.disk(), changed)
  await fixture.shortcut('F8')
  await fixture.dialog('Tab cleanup').waitFor()
  await fixture.shortcut('F8')
  await fixture.gone(fixture.dialog('Tab cleanup'))
  await fixture.shortcut('J', ['control', 'alt'])
  await fixture.dialog('Memory saver').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Private copied and discarded its layout, regular shortcuts survived restart and launched their tools',
  )
} catch (error) {
  if (fixture) {
    await fixture.shot('-lifecycle-failure').catch(() => {})
    console.error((await fixture.page.locator('body').innerText()).slice(-800), errors)
  }
  throw error
} finally {
  await fixture?.app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
