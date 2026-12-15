import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'
import executablePath from 'electron'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/blocker-'))
const requests = []
const server = createServer((req, res) => {
  requests.push(req.url)
  res.setHeader('Cache-Control', 'no-store')
  if (req.url.endsWith('.js')) {
    res.setHeader('Content-Type', 'application/javascript')
    res.end(
      req.url === '/article.js'
        ? 'document.body.dataset.article="loaded"'
        : 'document.body.dataset.ad="loaded"',
    )
    return
  }
  res.setHeader('Content-Type', 'text/html')
  res.end(
    '<title>News desk</title><article>Local article</article><ad-slot>Ad space</ad-slot><script src="/article.js"></script><script src="/bannerads/ads.js"></script>',
  )
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const host = 'http://newsroom.test:' + server.address().port
let instance, page
async function start() {
  instance = await electron.launch({
    executablePath,
    args: ['.', '--user-data-dir=' + profile, '--host-resolver-rules=MAP newsroom.test 127.0.0.1'],
    timeout: 18000,
  })
  page = await instance.firstWindow({ timeout: 12000 })
  page.setDefaultTimeout(5000)
  await page.locator('.home').waitFor()
  assert.equal(resolve(await instance.evaluate(({ app }) => app.getPath('userData'))), profile)
}
const inspect = () =>
  instance.evaluate(({ BrowserWindow }) => {
    const [view] = BrowserWindow.getAllWindows()[0].contentView.children
    return view.webContents.executeJavaScript(
      '[document.body.dataset.article, document.body.dataset.ad, getComputedStyle(document.querySelector("ad-slot")).display]',
    )
  })
const click = (title) => page.getByTitle(title, { exact: true }).click()
const load = async () => {
  const field = page.getByLabel('Address bar')
  await field.fill(host + '/story')
  await field.press('Enter')
  await loaded()
}
const loaded = async () => {
  await page.waitForFunction(async () => {
    const s = await window.elysium.state()
    return !s.panel && !s.tabs[0].loading && s.tabs[0].title === 'News desk'
  })
  await page.waitForTimeout(200)
}
const reload = async () => {
  await page.getByRole('button', { name: 'Reload tab' }).click()
  await loaded()
}
try {
  await start()
  await load()
  assert.ok(requests.includes('/article.js'))
  assert.ok(!requests.includes('/bannerads/ads.js'), 'Ad request reached the local HTTP server')
  const result = await inspect()
  assert.equal(result[0], 'loaded')
  assert.ok(!result[1])
  assert.equal(result[2], 'none')
  await click('Ad blocker')
  await page.getByText('Blocked requests by host').waitFor()
  await page.waitForTimeout(250)
  await page.screenshot({ path: '.tmp/blocker.png' })
  const siteSwitch = () => page.getByRole('switch', { name: 'Block on newsroom.test' })
  await siteSwitch().click()
  await reload()
  assert.ok(requests.includes('/bannerads/ads.js'))
  const allowed = await inspect()
  assert.equal(allowed[1], 'loaded')
  assert.notEqual(allowed[2], 'none')
  await instance.close()
  await start()
  await load()
  assert.equal((await inspect())[1], 'loaded')
  await click('Ad blocker')
  assert.equal(await siteSwitch().isChecked(), false)
  await siteSwitch().click()
  await reload()
  assert.ok(!(await inspect())[1])
  await click('Ad blocker')
  await page.getByRole('switch', { name: 'Block ads and trackers' }).click()
  await reload()
  assert.equal((await inspect())[1], 'loaded')
  await click('Ad blocker')
  await page.getByRole('switch', { name: 'Block ads and trackers' }).click()
  await reload()
  assert.ok(!(await inspect())[1])
  assert.equal(requests.filter((url) => url === '/bannerads/ads.js').length, 3)
  console.log(
    'Ad request cancelled before server, regular script preserved, cosmetic filtering, saved exceptions and global toggle passed',
  )
} catch (error) {
  console.error(requests.slice(0, 20))
  if (page && !page.isClosed()) await page.screenshot({ path: '.tmp/blocker-failure.png' })
  throw error
} finally {
  server.close()
  if (instance) await instance.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
