import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, readFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { _electron as electron } from 'playwright-core'
import executablePath from 'electron'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/profile-'))
const server = createServer((req, res) => {
  if (req.url === '/download') {
    res.setHeader('content-disposition', 'attachment; filename="test.txt"')
    res.end('local fixture file')
    return
  }
  res.setHeader('content-type', 'text/html')
  res.end(
    '<title>Local page ' +
      req.url +
      '</title><h1>Elysium test</h1><a href="/two">Next</a><input type="text">',
  )
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const host = 'http://127.0.0.1:' + server.address().port
let instance
let page
const click = (title) => page.getByTitle(title, { exact: true }).click()
const button = async (name) => {
  if (name.includes('vault') || name === 'Save login') {
    await instance.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus())
  }
  await page.getByRole('button', { name, exact: true }).click()
}
const key = async (keys) => {
  if (!keys.startsWith('Control+')) return page.keyboard.press(keys)
  await instance.evaluate(({ webContents, BrowserWindow }, keys) => {
    const wc = webContents.getFocusedWebContents() || BrowserWindow.getAllWindows()[0].webContents
    const parts = keys.split('+')
    const keyCode = parts.pop().toUpperCase()
    const modifiers = parts.map((p) => p.toLowerCase())
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers })
  }, keys)
}
const wait = (text) => page.getByText(text, { exact: true }).first().waitFor()
const shot = async (name) => {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)
  await page.screenshot({ path: '.tmp/' + name + '.png' })
}
const launch = async () => {
  instance = await electron.launch({
    executablePath,
    downloadsPath: profile,
    args: ['.', '--user-data-dir=' + profile],
    timeout: 18000,
  })
  page = await instance.firstWindow({ timeout: 12000 })
  page.setDefaultTimeout(4500)
  page.on('pageerror', (err) => console.error(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text().slice(0, 170))
  })
  await page.bringToFront()
  await instance.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].focus()
  })
  await wait('Elysium')
  const dir = await instance.evaluate(({ app }) => app.getPath('userData'))
  assert.equal(resolve(dir), profile)
}
try {
  await launch()
  await shot('home')
  await button('Customize')
  await shot('customize')
  await button('Pearl')
  await key('Escape')
  await shot('light')
  await click('Passwords (Ctrl + Shift + P)')
  await shot('passwords')
  await wait('Create your local vault')
  console.log('Shell and themes passed')
  const pass = 'Only for automated testing'
  const dummy = 'Dummy-value-for-local-test-447'
  const master = () => page.getByLabel('Master passphrase', { exact: true })
  await master().fill(pass)
  await page.getByLabel('Confirm passphrase').fill(pass)
  await button('Create vault')
  await button('Add login')
  await page.getByLabel('Website').fill('https://elysium.test/')
  await page.getByLabel('Username or email').fill('test-user')
  await click('Generate password')
  const field = page.locator('.input-row input')
  assert.equal((await field.inputValue()).length, 24)
  await field.fill(dummy)
  await button('Save login')
  await wait('test-user')
  await click('Reveal for 15 seconds')
  await wait(dummy)
  await click('Hide password')
  await button('Lock')
  await wait('Vault locked')
  const encrypted = await readFile(join(profile, 'logins.vault'))
  for (const text of [pass, dummy, 'test-user', 'elysium.test']) assert(!encrypted.includes(text))
  await instance.close()
  await launch()
  assert.equal(await page.locator('.app').getAttribute('data-theme'), 'Pearl')
  await click('Passwords (Ctrl + Shift + P)')
  await wait('Vault locked')
  await master().fill('A clearly incorrect passphrase')
  await button('Unlock vault')
  await page.getByText('Could not unlock.', { exact: false }).waitFor()
  await master().fill(pass)
  await button('Unlock vault')
  await wait('test-user')
  await instance.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].emit('blur'))
  await wait('Vault locked')
  await key('Escape')
  console.log('Windows vault create, save, reveal, restart, wrong passphrase and lock passed')

  const address = page.getByLabel('Address bar')
  const navigate = async (url) => {
    await address.fill(url)
    await key('Enter')
    await page.waitForFunction(
      (url) =>
        document.querySelector('.tab.selected .tab-select').title === 'Local page ' + new URL(url).pathname,
      url,
    )
  }
  await navigate(host + '/one')
  await key('Control+d')
  await page.locator('.starred').waitFor()
  await click('Bookmarks (Ctrl + B)')
  await wait(host + '/one')
  await key('Escape')
  await navigate(host + '/two')
  await click('Back (Alt + Left)')
  await wait('Local page /one')
  await click('Forward (Alt + Right)')
  await wait('Local page /two')
  await key('Control+f')
  await page.getByLabel('Find in page').fill('Elysium')
  await wait('1 of 1')
  await key('Escape')
  await key('Control+t')
  await wait('Elysium')
  await key('Control+1')
  await wait('Local page /two')
  await key('Control+w')
  await wait('Elysium')
  await key('Control+Shift+t')
  await wait('Local page /two')
  await click('History (Ctrl + H)')
  await wait(host + '/two')
  await button('Clear session list')
  await wait('No pages visited this session')
  await key('Escape')
  console.log('Local browsing, navigation, find, bookmarks, tabs and history passed')

  if (process.env.ELYSIUM_NETWORK_TEST === '1') {
    await address.fill('https://example.com/')
    await key('Enter')
    await wait('Example Domain')
    console.log('Public HTTPS page passed')
  }

  // Only this disposable profile serves a synthetic HTTPS form. No network or test credentials leave the process.
  await instance.evaluate(({ session }) => {
    session.fromPartition('persist:sites').protocol.handle('https', (req) => {
      if (new URL(req.url).hostname !== 'elysium.test') return new Response(null, { status: 404 })
      return new Response(
        '<title>Local page /login</title><form method="post" action="/login"><input name="username"><input type="password"></form>',
        { headers: { 'Content-Type': 'text/html' } },
      )
    })
  })
  await navigate('https://elysium.test/login')
  await click('Split view (Ctrl + Shift + S)')
  const side = page.getByLabel('Search or open alongside')
  await side.fill(host + '/other-pane')
  await side.press('Enter')
  await page.locator('.tab.selected .tab-select[title="Local page /other-pane"]').waitFor()
  await click('Passwords (Ctrl + Shift + P)')
  await master().fill(pass)
  await button('Unlock vault')
  await wait('test-user')
  assert.equal(await page.getByText('Fill on https://elysium.test').count(), 0)
  await click('Close panel')
  await page.locator('.pane-title').first().click()
  await page.waitForFunction(
    () => document.querySelector('.address input').value === 'https://elysium.test/login',
  )
  await click('Passwords (Ctrl + Shift + P)')
  await master().fill(pass)
  await button('Unlock vault')
  await button('Fill on https://elysium.test')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  const filled = await instance.evaluate(async ({ webContents }) => {
    const fixture = webContents.getAllWebContents().find((wc) => wc.getURL() === 'https://elysium.test/login')
    return fixture.executeJavaScript(
      '[document.querySelector("input").value,document.querySelector("input[type=password]").value,typeof window.elysium,typeof window.require]',
    )
  })
  assert.deepEqual(filled, ['test-user', dummy, 'undefined', 'undefined'])
  await click('Exit split view (Ctrl + Shift + S)')
  await page.locator('.split-view').waitFor({ state: 'detached' })
  await navigate(host + '/different')
  await click('Passwords (Ctrl + Shift + P)')
  await master().fill(pass)
  await button('Unlock vault')
  await wait('test-user')
  assert.equal(await page.getByText('Fill on https://elysium.test').count(), 0)
  await click('Delete login')
  await button('Delete')
  await wait('Add your first login')
  await click('Close panel')
  console.log('Explicit same-origin fill, page isolation, site mismatch and deletion passed')

  await page.getByRole('dialog').waitFor({ state: 'detached' })
  const downloaded = await instance.evaluate(
    async ({ session, webContents, BrowserWindow }, { host, target }) => {
      BrowserWindow.getAllWindows()[0].focus()
      const partition = session.fromPartition('persist:sites')
      const tab = webContents.getAllWebContents().find((wc) => wc.getURL() === host + '/different')
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Fixture download timed out')), 5000)
        partition.once('will-download', (_event, item) => {
          item.setSavePath(target)
          item.once('done', (_event, status) => {
            clearTimeout(timer)
            resolve({ path: item.getSavePath(), bytes: item.getReceivedBytes(), status })
          })
        })
        tab.loadURL(host + '/download').catch(() => {})
      })
    },
    { host, target: join(profile, 'test.txt') },
  )
  assert.equal(downloaded.status, 'completed')
  assert.equal(downloaded.bytes, 'local fixture file'.length)
  assert.equal(downloaded.path, join(profile, 'test.txt'))
  assert.equal(await readFile(downloaded.path, 'utf8'), 'local fixture file')
  await click('Downloads (Ctrl + J)')
  await wait('test.txt')
  await key('Escape')
  // Only test against the disposable profile checked by launch().
  await instance.evaluate(async ({ dialog, session }, host) => {
    await session.fromPartition('persist:sites').cookies.set({ url: host, name: 'fixture', value: 'sample' })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, host)
  await click('Menu')
  await button('Clear browsing data')
  await wait('Site data cleared.')
  await wait('Elysium')
  const count = await instance.evaluate(
    async ({ session }) =>
      (await session.fromPartition('persist:sites').cookies.get({ name: 'fixture' })).length,
  )
  assert.equal(count, 0)
  assert.equal(await page.evaluate(async () => (await window.elysium.state()).prefs.bookmarks.length), 1)
  console.log('Download and clearing site data while retaining bookmarks passed')
} catch (error) {
  if (page && !page.isClosed()) await shot('failure').catch(() => {})
  throw error
} finally {
  server.close()
  if (instance) await instance.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 3 })
}
