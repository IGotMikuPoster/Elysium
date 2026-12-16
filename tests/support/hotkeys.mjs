import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { launch } from './launch.mjs'

export async function openFixture(profile, errors) {
  const app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(7500)
    page.on('pageerror', (err) => errors.push(err.message))
    await page.locator('.home').waitFor()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus())
    const state = () => page.evaluate(() => window.elysium.state())
    const current = async () => (await state()).prefs.hotkeys
    const disk = async () => JSON.parse(await readFile(join(profile, 'preferences.json'), 'utf8')).hotkeys
    const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
    const call = (id, value) =>
      page.evaluate(({ id, value }) => window.elysium.hotkeys(id, value), { id, value })
    const dialog = (name) => page.getByRole('dialog', { name, exact: true })
    const editor = dialog('Keyboard shortcuts')
    const button = (name, area = editor) => area.getByRole('button', { name, exact: true })
    const search = editor.getByLabel('Search shortcuts', { exact: true })
    const gone = (area = editor) => area.waitFor({ state: 'detached' })
    const recorder = (title) => dialog('Change shortcut for ' + title)
    const record = async (title) => {
      await button('Change shortcut for ' + title).click()
      await recorder(title).waitFor()
    }
    const assign = async (title, keys) => {
      await record(title)
      await page.keyboard.press(keys)
      await gone(recorder(title))
    }
    async function shot(name) {
      await page.mouse.move(8, 110)
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: '.tmp/hotkeys' + name + '.png', animations: 'disabled', caret: 'hide' })
    }
    async function size(width, height) {
      await app.evaluate(
        ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
        [width, height],
      )
      await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
    }
    async function shortcut(keyCode, modifiers = []) {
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
    async function edit() {
      await shortcut('K', ['control', 'alt'])
      await editor.waitFor()
      const id = (await state()).hotkeyId
      assert.ok(id)
      return id
    }
    async function close() {
      const exit = app.waitForEvent('close', { timeout: 10000 })
      await send({ type: 'quit' })
      await exit
    }
    return {
      app,
      page,
      state,
      current,
      disk,
      send,
      call,
      dialog,
      editor,
      button,
      search,
      gone,
      recorder,
      record,
      assign,
      shot,
      size,
      shortcut,
      edit,
      close,
    }
  } catch (error) {
    await app.close()
    throw error
  }
}
