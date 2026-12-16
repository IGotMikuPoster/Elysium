import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

const guide = { title: 'Fuji at daybreak', url: 'https://trailnotes.test/japan/fuji' }
const map = { title: 'Trail map', url: 'https://maps.test/loop' }

// A static CSS landscape, with solid color bands at the top and below the fold.
// No images, fonts or other resources are loaded from outside the fixture.
const article = `<!doctype html><meta charset="utf-8"><title>${guide.title}</title>
<style>
  *{box-sizing:border-box}
  html{scrollbar-width:none}
  body{margin:0;color:#fff4d8;background:#18283d;font-family:Georgia,serif}
  header,nav,footer{display:flex;align-items:center;justify-content:space-between}
  header{height:10vh;padding:0 7vw}
  header strong{font:italic 700 2.4vw Georgia;letter-spacing:-.08vw}
  header strong::before{content:"✳";color:#ffb574;font:normal 2.3vw Arial;margin-right:1vw}
  nav,b,footer{font:bold 1vw Arial;letter-spacing:.22vw;text-transform:uppercase}
  nav{gap:3.6vw}
  main{position:relative;overflow:hidden;height:90vh;background:linear-gradient(#8174ac,#ef9490 33%,#ffd192 60%)}
  i{display:block;position:absolute;inset:0}
  .sun{top:12%;left:73%;width:14vw;aspect-ratio:1;bottom:auto;border-radius:50%;background:#ffdf91;box-shadow:0 0 7vw #ffac58}
  .cloud{background:#ffdbbe88;clip-path:polygon(43% 17%,59% 16%,65% 17%,58% 17.5%,54% 17.5%,52% 18.5%,36% 19%,48% 18%,43% 17%,88% 18%,81% 20%,98% 20%,100% 21%,100% 22%,94% 22%,92% 23%,77% 23%,84% 21%,76% 21%,88% 18%)}
  .fuji{background:#675288;clip-path:polygon(33% 68%,49% 45%,56% 34%,62% 21%,65% 21%,73% 37%,80% 47%,96% 64%)}
  .fuji i{background:#a96991;clip-path:polygon(64% 21%,90% 15%,99% 64%,72% 45%,74% 49%,67% 39%,68% 42%,65% 35%)}
  .fuji b{position:absolute;inset:0;background:#ffeacf;clip-path:polygon(57% 19%,71% 19%,71% 31%,67% 27%,68% 32%,65% 27%,65% 33%,63% 28%,60% 36%,60% 31%,56% 35%,58% 31%,55% 32%)}
  .ridge{background:#514277;clip-path:polygon(0 60%,0 29%,15% 50%,31% 40%,41% 47%,48% 41%,64% 58%,68% 51%,72% 48%,78% 53%,86% 40%,91% 42%,100% 33%,100% 75%,0 70%)}
  .lake{top:61%;background:linear-gradient(#f7ad8a,#a4719d 35%,#3a3969)}
  .light{left:73%;width:14%;background:repeating-linear-gradient(#ffdd9c 0 .45vh,transparent .45vh 1.45vh);clip-path:polygon(12% 0,95% 0,58% 20%,86% 23%,37% 40%,70% 41%,41% 79%,23% 60%,52% 49%,14% 42%,40% 32%,8% 28%,40% 12%)}
  .shore{background:#262a52;clip-path:polygon(0 17%,20% 30%,36% 48%,42% 50%,52% 56%,54% 56%,65% 63%,51% 65%,0 76%)}
  .shore.right{transform:scaleX(-1);clip-path:polygon(0 40%,3% 43%,7% 47%,9% 47%,22% 64%,17% 65%,0 66%)}
  .gate{top:56%;left:70%;width:13%;height:28%;border-top:1vw solid #291f3f}
  .gate i{background:#b23837;clip-path:polygon(4% 0,96% 0,96% 8%,81% 8%,85% 99%,77% 99%,73% 8%,27% 8%,23% 99%,15% 99%,19% 8%,4% 8%)}
  .gate::before,.gate::after{content:"";position:absolute;background:#291f3f}
  .gate::before{left:-7%;width:114%;height:22%;bottom:100%;clip-path:polygon(0 20%,20% 60%,80% 60%,100% 20%,96% 90%,80% 100%,20% 100%,4% 90%)}
  .gate::after{left:6%;width:88%;height:8%;top:24%;background:#932d37}
  .bank{background:#16233e;clip-path:polygon(0 65%,18% 72%,35% 84%,44% 88%,48% 91%,35% 93%,49% 100%,65% 100%,71% 95%,85% 90%,89% 82%,95% 80%,100% 67%,100% 100%,0 100%)}
  article{position:absolute;inset:0;padding:13vh 8vw;background:linear-gradient(90deg,#18213ef5,#211d4d9c 28%,transparent 60%)}
  b{color:#ffd288;font-size:1.2vw}
  h1{font-size:8.7vw;line-height:.96;font-weight:400;letter-spacing:-.45vw;margin:4vh 0 5vh}
  p{font:1.8vw/1.5 Georgia;margin:0}
  section{height:420px;padding:55px 8vw;background:#fff3dd;color:#202942}
  h2{font-size:3.5vw;font-weight:400}
  footer{height:120px;padding:0 8vw;background:#226362}
</style>
<header><strong>Trailnotes</strong><nav>Journeys <span>Guides</span> Journal</nav></header>
<main>
  <i class="sun"></i><i class="cloud"></i><i class="fuji"><i></i><b></b></i>
  <i class="ridge"></i><i class="lake"><i class="light"></i></i>
  <i class="shore"></i><i class="shore right"></i><i class="gate"><i></i></i><i class="bank"></i>
  <article><b>Yamanashi &nbsp; / &nbsp; Japan</b>
    <h1>Fuji at<br><em>daybreak</em></h1>
    <p>A walk along the lakeshore<br>before the first ferry.</p>
  </article>
</main>
<section><h2>Start at the water’s edge</h2><p>The first light catches the snow on the summit.<br>Follow the shore until the trail turns into the pines.</p></section>
<footer>Trailnotes <span>Field guide 03</span></footer>`

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/capture-'))
const output = join(profile, 'daybreak.png')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const panel = () => page.getByRole('dialog', { name: 'Page capture', exact: true })
const button = (name) => panel().getByRole('button', { name, exact: true })
const preview = () => panel().locator('.capture-image')
const ready = () => page.locator('.capture-panel[data-state="ready"]').waitFor()
const closed = () => panel().waitFor({ state: 'detached' })
const log = () => app.evaluate(({ app }) => app.captureLog)

async function open() {
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(9500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(
    ({ app, BrowserWindow, session, clipboard, dialog }, { guide, map, article, output }) => {
      const log = (app.captureLog = { visits: [], copies: 0, saves: [] })
      // Keep the system clipboard and native file picker untouched.
      app.mockCopy = async (items) => {
        if (items.length !== 1 || items[0].types.join() !== 'image/png') throw Error('Expected only the PNG')
        const image = await items[0].getType('image/png')
        app.capturePNG = Buffer.from(await image.arrayBuffer()).toString('base64')
        log.copies++
      }
      clipboard.write = app.mockCopy
      if (clipboard.write !== app.mockCopy) throw Error('Missing clipboard mock')
      dialog.showSaveDialog = async (_win, options) => {
        log.saves.push(options)
        return { canceled: false, filePath: output }
      }
      session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
        if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
        log.visits.push(url)
        const body =
          url === guide.url
            ? article
            : url === map.url
              ? '<title>' + map.title + '</title><style>body{background:#135c83}</style>'
              : null
        return new Response(body, {
          status: body ? 200 : 404,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        })
      })
      BrowserWindow.getAllWindows()[0].focus()
    },
    { guide, map, article, output },
  )
}

async function resize(width, height) {
  await app.evaluate(
    ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size),
    [width, height],
  )
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
}

async function visit(site, target) {
  await send({ type: 'navigate', value: site.url, target })
  await page.locator('.tab.selected').getByTitle(site.title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  return app.evaluate(
    ({ webContents }, url) => webContents.getAllWebContents().find((wc) => wc.getURL() === url).id,
    site.url,
  )
}

async function layout(id, scroll = undefined) {
  return app.evaluate(
    ({ webContents }, { id, scroll }) =>
      webContents.fromId(id).executeJavaScript(`
    new Promise(resolve=>{
      if(${scroll !== undefined})scrollTo(0,${Number(scroll) || 0})
      requestAnimationFrame(()=>requestAnimationFrame(()=>resolve({
        width:innerWidth,height:innerHeight,total:document.documentElement.scrollHeight,y:scrollY
      })))
    })`),
    { id, scroll },
  )
}

async function shortcut(id) {
  await app.evaluate(({ webContents }, id) => {
    const wc = webContents.fromId(id)
    wc.focus()
    for (const type of ['keyDown', 'keyUp'])
      wc.sendInputEvent({ type, keyCode: 'X', modifiers: ['control', 'shift'] })
  }, id)
  await ready()
}

async function shot(name) {
  await page.mouse.move(35, 72)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await ready()
  assert.ok(await panel().evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await page.screenshot({ path: '.tmp/' + name + '.png', animations: 'disabled', caret: 'hide' })
}

async function drag(x0, y0, x1, y1) {
  const { x, y, width, height } = await preview().boundingBox()
  await page.mouse.move(x + x0 * width, y + y0 * height)
  await page.mouse.down()
  await page.mouse.move(x + x1 * width, y + y1 * height, { steps: 8 })
  await page.mouse.up()
}

// Sample actual image pixels. A mounted canvas alone does not prove that the
// right page, full scroll extent or opaque redactions made it to the exported PNG.
async function inspect(points, encoded) {
  return page.evaluate(
    async ({ points, encoded }) => {
      let canvas = document.querySelector('.capture-image canvas')
      if (encoded) {
        const png = Uint8Array.fromBase64(encoded)
        const image = await createImageBitmap(new Blob([png], { type: 'image/png' }))
        canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        canvas.getContext('2d').drawImage(image, 0, 0)
        image.close()
      }
      const { width, height } = canvas
      const context = canvas.getContext('2d')
      const pixels = points.map(([x, y]) =>
        Array.from(context.getImageData(Math.floor(x * width), Math.floor(y * height), 1, 1).data),
      )
      return { width, height, pixels }
    },
    { points, encoded },
  )
}

try {
  await open()
  await resize(1440, 900)
  const first = await visit(guide)
  const initial = await layout(first)
  assert.ok(initial.total > initial.height)
  await shortcut(first)
  assert.equal(await button('Visible area').getAttribute('aria-pressed'), 'true')
  const top = [24, 40, 61, 255]
  const sun = [255, 223, 145, 255]
  assert.deepEqual(
    await inspect([
      [0.02, 0.04],
      [0.8, 0.35],
    ]),
    { width: initial.width, height: initial.height, pixels: [top, sun] },
  )

  await drag(0.05, 0.145, 0.95, 0.94)
  await panel().locator('.capture-crop').waitFor()
  await shot('capture')
  await resize(800, 540)
  await shot('capture-small')
  await resize(1440, 900)
  await button('Reset edits').click()
  await panel().locator('.capture-crop').waitFor({ state: 'detached' })
  assert.ok(await button('Reset edits').isDisabled())
  assert.ok(await button('Undo').isEnabled())
  await button('Set coordinates').click()
  const form = page.getByRole('dialog', { name: 'Crop by pixels' })
  const apply = form.getByRole('button', { name: 'Apply crop' })
  await form.getByLabel('Left').fill('40')
  assert.ok(await apply.isDisabled())
  await form.getByLabel('Width').fill('701')
  await form.getByLabel('Height').fill('390')
  await apply.click()
  assert.equal(await panel().locator('.capture-size').innerText(), '701 × 390 px')
  await button('Full page').click()
  await page.getByRole('dialog', { name: 'Discard edits?' }).getByRole('button', { name: 'Cancel' }).click()
  assert.equal(await panel().locator('.capture-size').innerText(), '701 × 390 px')
  await button('Undo').click()
  await panel().locator('.capture-crop').waitFor({ state: 'detached' })
  // Reverse drag for a centered crop. The sun is inside the crop, at 87.5%, 31.25%.
  await drag(0.9, 0.9, 0.1, 0.1)
  await panel().locator('.capture-crop').waitFor()
  await button('Redact').click()
  await drag(0.48, 0.4, 0.59, 0.5)
  await panel().locator('.capture-redaction').waitFor()
  await page.keyboard.press('Control+z')
  await panel().locator('.capture-redaction').waitFor({ state: 'detached' })
  await drag(0.77, 0.33, 0.83, 0.37)
  await panel().locator('.capture-redaction').waitFor()
  await page.keyboard.press('Control+s')
  await closed()
  const png = await readFile(output)
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  const image = await inspect(
    [
      [0.875, 0.3125],
      [0.875, 0.18],
      [0.55, 0.43],
    ],
    png.toString('base64'),
  )
  assert.ok(Math.abs(image.width - initial.width * 0.8) < 5)
  assert.ok(Math.abs(image.height - initial.height * 0.8) < 5)
  assert.deepEqual(image.pixels[0], [0, 0, 0, 255])
  assert.deepEqual(image.pixels[1], sun)
  assert.notDeepEqual(image.pixels[2], [0, 0, 0, 255])
  const { saves, copies } = await log()
  assert.equal(saves.length, 1)
  assert.match(saves[0].defaultPath, /^Elysium \d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}\.png$/)
  assert.ok(saves[0].filters.some((item) => item.extensions.includes('png')))
  assert.equal(copies, 0)
  console.log('Visible capture, compact layout, reverse crop, undo and opaque redaction in saved PNG passed')

  const scrolled = await layout(first, 310)
  assert.equal(scrolled.y, 310)
  await shortcut(first)
  assert.notDeepEqual((await inspect([[0.02, 0.04]])).pixels[0], top)
  await button('Full page').click()
  await ready()
  assert.equal(await button('Full page').getAttribute('aria-pressed'), 'true')
  const edges = [
    [0.02, 0.02],
    [0.02, 0.98],
  ]
  const full = { width: scrolled.width, height: scrolled.total, pixels: [top, [34, 99, 98, 255]] }
  assert.deepEqual(await inspect(edges), full)
  await button('100%').click()
  await button('Fit').click()
  assert.ok(await app.evaluate(({ app, clipboard }) => clipboard.write === app.mockCopy))
  await button('Copy image').click()
  await closed()
  const encoded = await app.evaluate(({ app }) => app.capturePNG)
  assert.ok(encoded)
  assert.deepEqual(await inspect(edges, encoded), full)
  assert.equal((await log()).copies, 1)
  assert.deepEqual(await layout(first), scrolled)
  console.log(
    'Full page from a scrolled tab, real PNG copied to mock clipboard and scroll position preserved',
  )

  const second = await visit(map, 'split')
  const pair = (await state()).split
  assert.ok(pair)
  const pane = await layout(second)
  assert.ok(pane.width < initial.width)
  await page.getByTitle('Menu', { exact: true }).click()
  await page
    .locator('.menu')
    .getByRole('button', { name: /^Page capture/ })
    .click()
  await ready()
  assert.deepEqual(await inspect([[0.5, 0.5]]), {
    width: pane.width,
    height: pane.height,
    pixels: [[19, 92, 131, 255]],
  })
  await button('Close page capture').click()
  await closed()
  assert.deepEqual((await state()).split, pair)
  assert.equal((await log()).saves.length, 1)
  assert.equal((await log()).copies, 1)
  assert.deepEqual((await log()).visits, [guide.url, map.url])
  assert.deepEqual(errors, [])
  console.log('Menu capture isolated the active split pane and restored the original pair')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1100), errors)
    await page.screenshot({ path: '.tmp/capture-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
