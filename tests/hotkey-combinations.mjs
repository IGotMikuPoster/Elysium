import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { openFixture } from './support/hotkeys.mjs'
import { checkBinding, hotkeyDefaults } from '../src/hotkey-model.ts'

// A valid key in the editor must actually launch its tool in Electron.
// Give each combination to a single panel on a local new tab, so this
// exercises both keyboard paths without sending events to external pages.
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/hotkey-combinations-'))
const errors = []
let fixture
let chord
try {
  fixture = await openFixture(profile, errors)
  const { page, edit, call, record, recorder, button, shortcut, gone, dialog, current } = fixture
  const clear = Object.fromEntries(Object.keys(hotkeyDefaults).map((id) => [id, '']))
  const choices = ['Ctrl Space', 'Ctrl ,', ...Array.from({ length: 12 }, (_, i) => 'F' + (i + 1))]
  for (const prefix of ['Ctrl ', 'Ctrl Alt ', 'Ctrl Shift ']) {
    for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') choices.push(prefix + letter)
  }
  const allowed = choices.filter((value) => !checkBinding(clear, 'blocker', value).error)
  assert.equal(allowed.length, 54)
  const first = await edit()
  assert.deepEqual(await call(first, clear), {})
  await button('Cancel').click()
  await gone()
  const tool = dialog('Ad blocker')
  for (chord of allowed) {
    await edit()
    await record('Ad blocker')
    const keys = chord.replace('Ctrl', 'Control').split(' ')
    await page.keyboard.press(keys.join('+'))
    await gone(recorder('Ad blocker'))
    await page.keyboard.press('Control+Enter')
    await gone()
    assert.equal((await current()).blocker, chord)
    const keyCode = keys.pop()
    await shortcut(
      keyCode,
      keys.map((key) => key.toLowerCase()),
    )
    await tool.waitFor()
    await shortcut('Escape')
    await gone(tool)
  }
  assert.deepEqual(errors, [])
  console.log('Recorded and launched all ' + allowed.length + ' supported shortcuts with the same tool')
} catch (error) {
  console.error('Shortcut under test', chord, errors)
  await fixture?.shot('-combination-failure').catch(() => {})
  throw error
} finally {
  await fixture?.app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
