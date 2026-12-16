import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

const guide = { title: 'Lofoten Islands · Field Guide', url: 'https://wayfinder.test/guides/lofoten' }
const index = { title: 'Field guide index', url: 'https://wayfinder.test/guides/' }
const privateGuide = { title: 'Private reading', url: 'https://reading.test/private' }

// One in-process fixture with three print sheets and no external fonts or images.
const art = `<svg viewBox="0 0 720 445" xmlns="http://www.w3.org/2000/svg" aria-label="Fjord at sunset">
  <defs>
    <linearGradient id="sky" x2="0" y2="1">
      <stop stop-color="#f8c28e"/><stop offset="1" stop-color="#ffeac8"/>
    </linearGradient>
    <linearGradient id="sea" x2="0" y2="1">
      <stop stop-color="#8acaca"/><stop offset="1" stop-color="#276581"/>
    </linearGradient>
  </defs>
  <rect width="720" height="288" fill="url(#sky)"/>
  <circle cx="488" cy="111" r="73" fill="#f97346"/>
  <path d="M0 300V140L139 73 264 201 365 123 413 177 452 160 543 226 660 119 720 155V300" fill="#cf8b71"/>
  <path d="M0 300V249L159 134 234 179 318 96 395 212 432 188 536 257 686 110 720 166V300" fill="#708293"/>
  <path d="M0 309V80L45 121 179 24 231 111 269 123 302 194 415 286Z" fill="#3c687d"/>
  <path d="M21 142L179 24 132 153 94 174 17 268 0 270Z M179 24L231 111 273 132 235 146Z" fill="#23465c"/>
  <path d="M179 24L133 114 142 84 89 128 98 99 58 112Z M179 24L219 92 194 73 208 109Z" fill="#fff5dd"/>
  <path d="M0 188L53 125 110 219 141 172 218 231 257 239 327 287 0 318Z" fill="#173c4f"/>
  <path d="M430 302L554 201 606 85 653 151 720 48V331" fill="#32576a"/>
  <path d="M487 275L606 85 597 164 543 256Z M590 262L720 48V334Z" fill="#1e4051"/>
  <path d="M602 125L606 85 637 130 612 107Z M668 129L720 48V95L708 84Z" fill="#fff5dd"/>
  <path d="M538 295L720 184V310Z" fill="#113341"/>
  <path d="M0 291H720V445H0Z" fill="url(#sea)"/>
  <path d="M216 292H387L323 319 289 342 185 332Z M490 292H720V327L553 360Z" fill="#326176" opacity=".75"/>
  <path d="M435 300H525M452 306H540M418 313H503M477 321H538M459 333H494M435 352H513M466 370H515M383 392H415" fill="none" stroke="#ffd49d" stroke-width="4"/>
  <path d="M0 299L101 270 217 287 227 301 290 317 332 337 212 329 123 315 0 322Z" fill="#162d3c"/>
  <g fill="#e86b43" stroke="#132f3d" stroke-width="4">
    <path d="M40 305V262L68 239H124L147 269V304Z"/>
    <path d="M136 312V279L155 258H202L220 281V315Z"/>
    <path d="M221 321V294L235 276H274L288 296V323Z"/>
  </g>
  <path fill="#18384b" d="M68 239H124L148 269H94Z M155 258H202L222 281H176Z M235 276H274L289 296H251Z"/>
  <path stroke="#fff1cd" stroke-width="9" d="M63 269V284M115 276V291M154 283V296M196 289V303M236 296V311M270 304V316"/>
  <path fill="#142e3c" d="M0 360L57 341 149 363 215 396 302 400 384 445H0Z M720 383L682 386 603 409 581 445H720Z"/>
  <path d="M314 65q11 -2 17 7q3 -11 17 -13M373 85q9 -3 13 3q4 -8 12 -9" fill="none" stroke="#1b3642" stroke-width="3"/>
</svg>`
const pages = [
  [
    'Lofoten Islands',
    'A summer journey above the Arctic Circle',
    'Along the coast',
    'We follow the road across narrow bridges and out to the fishing villages. Red cabins line the shore. In the distance, a row of granite peaks rises straight from the water.',
  ],
  [
    'The harbour',
    'An afternoon among the boat sheds',
    'At the water’s edge',
    'A gull drops a shell on the quay. At the end of the pier, a small wooden boat returns to its mooring. We watch the tide carry ribbons of kelp past the lighthouse.',
  ],
  [
    'Midnight sun',
    'One last evening on the islands',
    'Through the night',
    'Outside the cabin, the sun skims the mountains. We walk to the last bend in the road for a view across the sound and find the water glowing orange.',
  ],
]
const fixture = `<!doctype html><meta charset="utf-8"><title>${guide.title}</title>
<style>
 body { margin:0 auto; max-width:790px; font-family:Georgia,serif; color:#15374a }
 main { padding:3% 4%; break-before:page }
 main:first-of-type {break-before:auto}
 header,footer { display:flex; align-items:center; justify-content:space-between; font: bold 15px Arial; letter-spacing:2.5px }
 header {padding-bottom:18px;border-bottom:2px solid #163745}
 footer {padding-top:18px;border-top:1px solid #839499}
 b {color:#b94a28}
 h1 {font-weight:normal; font-size:84px; line-height:1.04; letter-spacing:-4px; margin:34px 0 10px}
 em {font-size:29px; color:#4b6170}
 svg {display:block;width:100%;margin:32px 0}
 h2 {font-size:36px;font-weight:normal;margin:0 0 14px}
 p {font:23px/1.48 Arial;color:#2f4757;margin:0 0 30px}
 @media print and (orientation:landscape) {
   main{padding-block:1%} h1{font-size:52px;margin-top:12px} em{font-size:23px}
   svg{width:53%;float:left;margin:24px 24px 24px 0} h2{margin-top:24px;font-size:26px} p{font-size:18px} footer{clear:both}
 }
 @media print and (max-width:620px) {
   h1{font-size:52px} header,footer{font-size:11px} em,p{font-size:18px} h2{font-size:26px}
 }
</style>
${pages
  .map(
    ([title, subhead, heading, description], i) => `<main>
<header>WAYFINDER <b>FIELD GUIDE &nbsp; / &nbsp; 0${i + 1}</b></header>
<h1>${title}</h1><em>${subhead}</em>${art}
<h2>${heading}</h2><p>${description}</p>
<footer>NORWAY <span>68° N &nbsp; 14° E</span></footer>
</main>`,
  )
  .join('')}`

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/print-'))
const output = join(profile, 'guide.pdf')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const log = () => app.evaluate(({ app }) => app.printLog)
const panel = () => page.getByRole('dialog', { name: 'Print', exact: true })
const button = (name) => panel().getByRole('button', { name, exact: true })
const field = (name) => panel().getByLabel(name, { exact: true })
const ready = () => page.locator('.print-panel[data-state="ready"]').waitFor()

async function open() {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  await app.evaluate(
    (
      { app, BrowserWindow, webContents, dialog, session },
      { fixture, guide, index, privateGuide, output },
    ) => {
      const log = (app.printLog = { visits: [], renders: [], printed: [], saves: [] })
      // Keep every native dialog and system printer out of the test process. Exercise
      // Chromium's actual PDF generator and retain its bytes for exact comparison.
      app.mockPrint = function (options, callback) {
        log.printed.push({ url: this.getURL(), options })
        if (app.printMode === 'cancel') callback(false, 'Print job canceled')
        else if (app.printMode === 'fail') callback(false, 'Printer unavailable')
        else callback(true, '')
      }
      function instrument(wc) {
        Object.defineProperty(wc, 'print', { value: app.mockPrint })
        const render = wc.printToPDF.bind(wc)
        Object.defineProperty(wc, 'printToPDF', {
          value: async (options) => {
            const doc = await render(options)
            log.renders.push({ url: wc.getURL(), options, size: doc.length })
            app.lastPDF = doc.toString('base64')
            return doc
          },
        })
      }
      for (const wc of webContents.getAllWebContents()) instrument(wc)
      app.on('web-contents-created', (_event, wc) => instrument(wc))
      dialog.showSaveDialog = async (_win, options) => {
        log.saves.push(options)
        return app.allowSave ? { canceled: false, filePath: output } : { canceled: true, filePath: '' }
      }
      function respond({ url }) {
        if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
        log.visits.push(url)
        const doc =
          url === guide.url
            ? fixture
            : url === index.url
              ? '<title>' + index.title + '</title><h1>Islands</h1>'
              : url === privateGuide.url
                ? '<title>' + privateGuide.title + '</title><h1>Private document</h1>'
                : null
        return doc
          ? new Response(doc, {
              headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
            })
          : new Response(null, { status: 404 })
      }
      function intercept(partition) {
        for (const scheme of ['http', 'https']) partition.protocol.handle(scheme, respond)
      }
      intercept(session.fromPartition('persist:sites'))
      intercept(session.fromPartition('shell'))
      app.on('session-created', intercept)
      BrowserWindow.getAllWindows()[0].focus()
    },
    { fixture, guide, index, privateGuide, output },
  )
  page = await app.firstWindow()
  page.setDefaultTimeout(9500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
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

async function openPrint(id) {
  await app.evaluate(({ app, webContents }, id) => {
    const wc = webContents.fromId(id)
    if (!wc || wc.print !== app.mockPrint) throw Error('Missing system print mock')
    wc.focus()
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode: 'P', modifiers: ['control'] })
  }, id)
  await panel().waitFor()
}

async function sheet(number, count) {
  await ready()
  await panel()
    .locator('.print-preview[data-page="' + number + '"][data-count="' + count + '"]')
    .waitFor()
  assert.equal(await panel().locator('.print-count').innerText(), count + (count === 1 ? ' page' : ' pages'))
}

// A document can report three pages even when the canvas is blank. Check for the
// warm sky and cool water in the first sheet using a small downsample of the pixels.
async function checkIllustration() {
  const values = await panel()
    .locator('.print-preview canvas')
    .evaluate((sheet) => {
      const canvas = document.createElement('canvas')
      canvas.width = 96
      canvas.height = 128
      const context = canvas.getContext('2d')
      context.drawImage(sheet, 0, 0, 96, 128)
      const { data } = context.getImageData(0, 0, 96, 128)
      let warm = 0,
        cool = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] - data[i + 2] > 50) warm++
        if (data[i + 2] - data[i] > 35) cool++
      }
      return { warm, cool }
    })
  assert.ok(values.warm > 250 && values.cool > 250, 'Missing illustration pixels ' + JSON.stringify(values))
}

async function shot(name, width, height) {
  await app.evaluate(
    ({ BrowserWindow }, { width, height }) => BrowserWindow.getAllWindows()[0].setContentSize(width, height),
    { width, height },
  )
  await page.waitForFunction(({ width, height }) => innerWidth === width && innerHeight === height, {
    width,
    height,
  })
  await page.mouse.move(35, 75)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await sheet(1, 3)
  assert.ok(await panel().evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await page.screenshot({ path: '.tmp/' + name + '.png', animations: 'disabled', caret: 'hide' })
}

async function changed(action) {
  const before = (await log()).renders.length
  await action()
  const start = Date.now()
  while ((await log()).renders.length === before) {
    if (Date.now() > start + 9500) assert.fail('Print settings did not regenerate preview')
    await delay(50)
  }
  await ready()
  return (await log()).renders.at(-1).options
}

try {
  await open()
  const first = await visit(guide)
  await openPrint(first)
  await sheet(1, 3)
  const initialId = (await state()).printId
  assert.ok(initialId)
  assert.equal(await field('Paper size').inputValue(), 'A4')
  assert.equal(await button('Portrait').getAttribute('aria-pressed'), 'true')
  assert.ok(await button('Previous page').isDisabled())
  const initial = (await log()).renders
  assert.equal(initial.length, 1)
  assert.equal(initial[0].url, guide.url)
  assert.ok(initial[0].size > 1000)
  await shot('print', 1440, 900)
  await checkIllustration()
  await button('Next page').click()
  await sheet(2, 3)
  await button('Zoom in').click()
  await panel().locator('.print-preview[data-zoom="125"][data-page="2"]').waitFor()
  await button('Fit page').click()
  await panel().locator('.print-preview[data-zoom="100"][data-page="2"]').waitFor()
  await button('Next page').click()
  await sheet(3, 3)
  assert.ok(await button('Next page').isDisabled())
  await button('Previous page').click()
  await sheet(2, 3)
  await button('Previous page').click()
  await sheet(1, 3)
  await page.keyboard.press('PageDown')
  await sheet(2, 3)
  await page.keyboard.press('PageUp')
  await sheet(1, 3)
  await page.keyboard.press('Control+-')
  await panel().locator('.print-preview[data-zoom="75"]').waitFor()
  await page.keyboard.press('Control+0')
  await panel().locator('.print-preview[data-zoom="100"]').waitFor()
  await field('Preview page').fill('4')
  await field('Preview page').press('Enter')
  assert.equal(await field('Preview page').inputValue(), '1')
  await field('Preview page').fill('3')
  await field('Preview page').press('Enter')
  await sheet(3, 3)
  await field('Preview page').fill('1')
  await field('Preview page').press('Enter')
  await field('Preview page').blur()
  await shot('print-small', 800, 540)
  assert.equal((await log()).renders.length, 1)
  assert.equal((await state()).tabs[0].zoom, 100)
  console.log('Ctrl+P, three real PDF pages, keyboard navigation, zoom and compact view reused one document')

  assert.equal((await changed(() => button('Landscape').click())).landscape, true)
  assert.equal((await changed(() => button('Portrait').click())).landscape, false)
  assert.equal((await changed(() => field('Paper size').selectOption('Letter'))).pageSize, 'Letter')
  assert.equal((await changed(() => field('Scale').fill('90'))).scale, 0.9)
  assert.equal((await changed(() => field('Margins').selectOption('narrow'))).margins.top, 0.25)
  assert.equal((await changed(() => field('Background graphics').click())).printBackground, true)
  assert.equal((await changed(() => field('Page numbers').click())).displayHeaderFooter, true)
  await sheet(1, 3)
  const renderCount = (await log()).renders.length
  await field('Pages').selectOption('custom')
  await field('Page range').fill('3-1')
  await page.locator('.print-panel[data-state="invalid"]').waitFor()
  await panel().getByRole('alert').waitFor()
  assert.ok(await button('Save PDF').isDisabled())
  assert.ok(await button('Print…').isDisabled())
  assert.equal((await log()).renders.length, renderCount)
  const settings = await changed(() => field('Page range').fill('1, 3'))
  assert.equal(settings.pageRanges.replaceAll(' ', ''), '1,3')
  await sheet(1, 2)
  await button('Next page').click()
  await sheet(2, 2)
  console.log('Paper size, orientation, margins, scale, background, numbering and ranges passed')

  // Cancel leaves the same preview available. A subsequent save must write those
  // exact bytes, including the selected page subset, without printing a second time.
  const encoded = await app.evaluate(({ app }) => app.lastPDF)
  const count = (await log()).renders.length
  await button('Save PDF').click()
  await ready()
  const { saves } = await log()
  assert.equal(saves.length, 1)
  assert.match(saves[0].defaultPath, /\.pdf$/i)
  assert.ok(saves[0].filters.some((item) => item.extensions.includes('pdf')))
  await assert.rejects(readFile(output), { code: 'ENOENT' })
  await sheet(2, 2)
  await app.evaluate(({ app }) => {
    app.allowSave = true
  })
  await page.keyboard.press('Control+s')
  await panel().waitFor({ state: 'detached' })
  const saved = await readFile(output)
  assert.equal(saved.subarray(0, 5).toString(), '%PDF-')
  assert.ok(saved.equals(Buffer.from(encoded, 'base64')))
  assert.equal((await log()).saves.length, 2)
  assert.equal((await log()).renders.length, count)
  assert.deepEqual((await log()).visits, [guide.url])
  console.log('Cancelled file picker left no file. Save PDF wrote the exact selected preview bytes')

  const second = await visit(index, 'split')
  const pair = (await state()).split
  assert.ok(pair)
  await openPrint(second)
  await sheet(1, 1)
  assert.equal((await log()).renders.at(-1).url, index.url)
  assert.equal(await field('Pages').inputValue(), 'all')
  assert.notEqual((await state()).printId, initialId)
  await changed(() => button('Landscape').click())
  const jobs = (await log()).renders.length
  await app.evaluate(({ app }) => {
    app.printMode = 'cancel'
  })
  await button('Print…').click()
  await sheet(1, 1)
  assert.equal(await panel().getByRole('alert').count(), 0)
  await app.evaluate(({ app }) => {
    app.printMode = 'fail'
  })
  await button('Print…').click()
  await panel().getByRole('alert').waitFor()
  await sheet(1, 1)
  await app.evaluate(({ app }) => {
    app.printMode = 'ok'
  })
  await button('Print…').click()
  await panel().waitFor({ state: 'detached' })
  const { printed, renders } = await log()
  assert.equal(printed.length, 3)
  assert.equal(renders.length, jobs)
  for (const { url, options } of printed) {
    assert.equal(url, index.url)
    assert.equal(options.silent, false)
    assert.equal(options.landscape, true)
  }
  assert.deepEqual((await state()).split, pair)
  assert.ok(await app.evaluate(({ webContents }, id) => !!webContents.fromId(id), first))
  console.log('Mocked system dialog cancel, failure and retry targeted the active pane and kept the split')

  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  const temporary = await visit(privateGuide)
  await openPrint(temporary)
  await sheet(1, 1)
  assert.equal((await log()).renders.at(-1).url, privateGuide.url)
  assert.equal(await panel().locator('.print-private').innerText(), 'Private')
  assert.match(await panel().locator('.print-notice').innerText(), /disk/i)
  await page.keyboard.press('Escape')
  await panel().waitFor({ state: 'detached' })
  await send({ type: 'endPrivate' })
  await page.locator('.private-note').waitFor({ state: 'detached' })
  assert.deepEqual((await state()).split, pair)
  assert.equal((await log()).printed.length, 3)
  assert.equal((await log()).saves.length, 2)
  assert.deepEqual((await log()).visits, [guide.url, index.url, privateGuide.url])
  assert.deepEqual(errors, [])
  console.log('Private preview dismissal restored regular tabs without sending or saving a job')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error(
      (await page.locator('body').innerText()).slice(0, 1500),
      errors,
      (await log()).renders.at(-1),
    )
    await page.screenshot({ path: '.tmp/print-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
