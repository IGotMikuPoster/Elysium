import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

const icon = await readFile('src/mark.svg')
const server = createServer((req, res) => {
  if (req.url === '/')
    return res
      .writeHead(200, { 'Content-Type': 'text/html' })
      .end(
        '<title>Download resources</title><style>a, img { display:block; width:80px; height:80px }</style>' +
          '<a href="/info.txt">Guide</a><img src="/mark.svg"><input value="Local draft">',
      )
  if (req.url === '/info.txt') return res.writeHead(200, { 'Content-Type': 'text/plain' }).end('Field guide')
  if (req.url === '/mark.svg') return res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(icon)
  res.writeHead(404).end()
})
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/save-link-'))
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const url = 'http://resources.test:' + server.address().port + '/'
const textFile = join(profile, 'guide.txt')
const imageFile = join(profile, 'mark.svg')
let app
async function menu(y) {
  return app.evaluate(async ({ app, BrowserWindow }, y) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.site.focus()
    await app.site.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => resolve(true)))')
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No page context menu')), 5000)
      app.captureMenu = (menu) => {
        clearTimeout(timer)
        app.siteMenu = menu
        resolve(menu.items.filter((item) => item.visible).map((item) => item.label))
      }
      app.site.sendInputEvent({ type: 'mouseMove', x: 30, y })
      app.site.sendInputEvent({
        type: 'mouseDown',
        button: 'right',
        modifiers: ['rightButtonDown'],
        clickCount: 1,
        x: 30,
        y,
      })
      setTimeout(
        () => app.site.sendInputEvent({ type: 'mouseUp', button: 'right', clickCount: 1, x: 30, y }),
        100,
      )
    })
  }, y)
}

try {
  app = await launch(profile, {
    downloadsPath: profile,
    args: ['--no-proxy-server', '--host-resolver-rules=MAP resources.test 127.0.0.1, MAP * ~NOTFOUND'],
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(6500)
  await page.locator('.home').waitFor()
  await app.evaluate(
    ({ app, BrowserWindow, Menu, dialog, shell, session }, paths) => {
      BrowserWindow.getAllWindows()[0].focus()
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
      Menu.prototype.popup = function () {
        app.captureMenu(this)
      }
      app.revealed = []
      const reveal = (path) => app.revealed.push(path)
      shell.showItemInFolder = reveal
      if (shell.showItemInFolder !== reveal) throw Error('Folder mock not installed')
      app.saved = []
      session.fromPartition('persist:sites').on('will-download', (event, item) => {
        if (event.defaultPrevented) return
        const path = paths[app.saved.length]
        if (!path) return event.preventDefault()
        app.saved.push(item.getURL())
        item.setSavePath(path)
        item.once('done', (_event, state) => app.receipt(state))
      })
    },
    [textFile, imageFile],
  )
  const address = page.getByLabel('Address bar')
  await address.fill(url)
  await address.press('Enter')
  await page.getByTitle('Download resources', { exact: true }).waitFor()
  await app.evaluate(async ({ app, BrowserWindow }) => {
    app.site = BrowserWindow.getAllWindows()[0].contentView.children[0].webContents
    await app.site.executeJavaScript(
      'document.querySelector("input").value = "My draft"; document.querySelector("img").decode()',
    )
  })
  for (const [y, label] of [
    [24, 'Save link as…'],
    [121, 'Save image as…'],
  ]) {
    assert.ok((await menu(y)).includes(label))
    const result = await app.evaluate(
      ({ app }, label) =>
        new Promise((resolve) => {
          const timer = setTimeout(() => resolve('Download timed out'), 6000)
          app.receipt = (status) => {
            clearTimeout(timer)
            resolve(status)
          }
          app.siteMenu.items.find((item) => item.label === label).click()
        }),
      label,
    )
    assert.equal(result, 'completed')
  }
  assert.equal(await readFile(textFile, 'utf8'), 'Field guide')
  assert.deepEqual(await readFile(imageFile), icon)
  assert.deepEqual(
    await app.evaluate(async ({ app }) => [
      app.saved,
      app.site.getURL(),
      await app.site.executeJavaScript('document.querySelector("input").value'),
    ]),
    [[url + 'info.txt', url + 'mark.svg'], url, 'My draft'],
  )
  console.log('Native Save link and Save image menus downloaded the expected bytes and preserved the page')

  // Non-web targets have no save action. Capture the audio and video items without downloading more files.
  const offered = await app.evaluate(({ app }) => {
    const menus = []
    app.captureMenu = (menu) =>
      menus.push(menu.items.map((item) => item.label).filter((label) => label.startsWith('Save ')))
    for (const [mediaType, srcURL] of [
      ['image', 'data:,sample'],
      ['audio', 'https://fixture.test/song.ogg'],
      ['video', 'https://fixture.test/movie.webm'],
    ])
      app.site.emit('context-menu', {}, { linkURL: 'mailto:example@example.test', srcURL, mediaType })
    return menus
  })
  assert.deepEqual(offered, [[], ['Save audio as…'], ['Save video as…']])
  await page.getByTitle('Downloads (Ctrl + J)').click()
  const guide = page.locator('.download-row').filter({ hasText: 'guide.txt' })
  const show = guide.getByTitle('Show in folder')
  await show.click()
  for (let n = 0; n < 40 && !(await app.evaluate(({ app }) => app.revealed.length)); n++)
    await page.waitForTimeout(50)
  assert.deepEqual(await app.evaluate(({ app }) => app.revealed), [textFile])
  await rename(textFile, join(profile, 'moved.txt'))
  await show.click()
  await guide.getByText('File unavailable').waitFor()
  assert.deepEqual(await app.evaluate(({ app }) => app.revealed), [textFile])
  console.log(
    'Non-web targets excluded, audio and video menus, mocked Explorer and moved-file handling passed',
  )
} finally {
  server.close()
  server.closeAllConnections()
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
