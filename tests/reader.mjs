import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

// Original fixtures hosted entirely in the disposable browser's protocol handlers.
const stories = [
  {
    url: 'https://fieldnotes.test/after-dark',
    title: 'Learning to Read the Night Sky',
    author: 'Mira Ellis',
    text: `
      <p>On the first clear night in October, I took a blanket and a notebook up the hill behind the old railway station. The town was still awake below me. From the crest, I could follow the river by the gaps it left in the streetlights.</p>
      <p>I had come to find a constellation. My neighbor Ruth had drawn it on the back of a receipt, five dots in blue ink with a crease running through the middle. She told me I would recognize it by the shape of the spaces between the stars.</p>
      <h2>Making room for the dark</h2>
      <p>At first all I saw was the reflection of my own kitchen window in the glass of my watch. I tucked it under my sleeve and sat down. A train crossed the bridge, its lit carriages gathering speed as they climbed out of the valley.</p>
      <p>Ruth had written one instruction beneath her little map. <strong>Give it twenty minutes.</strong> I wondered how often I had looked up on the way home, seen two or three stars, and decided that was all the sky had to offer.</p>
      <p>The change was gradual. A bright point acquired a faint companion. A patch of apparently empty sky filled with a scattering of fine, pale grains. I could see the tips of my boots and the damp grass where I had set down my bag.</p>
      <h2>A map drawn from memory</h2>
      <p>The drawing on the receipt was upside down. As soon as I turned it around, there was the unmistakable, uneven W of Cassiopeia. I held the paper out at arm’s length and laughed at the size of the real thing.</p>
      <blockquote>For the first time, I knew where I was looking.</blockquote>
      <p>I drew the five stars again in my notebook. Beside them I sketched a crooked chimney, a stand of poplars, and the red light on the radio mast. These were the landmarks I could trust myself to find again.</p>
      <p>Later, I compared the page with a <a href="/charts">chart of the northern sky</a>. My drawing had compressed the distances in a way that made the whole scene look like a view through a narrow doorway.</p>
      <h2>Returning to the hill</h2>
      <p>Two weeks later, the first leaves had blown across the platform. This time I brought a thermos and arrived before sunset. The southwest wind had swept the last low clouds into a long bank beyond the hills.</p>
      <p>My landmarks were exactly as I had drawn them. Above the chimney, however, the sky had shifted. I had to tilt my head back farther than I remembered to find those same five points of light.</p>
      <p>I added the date, the time, and the direction I was facing. A nearly blank page from a fortnight earlier suddenly felt like the beginning of a record I could keep for years.</p>
      <h2>A small winter ritual</h2>
      <p>By December, Ruth had started coming along. We took turns carrying the flask and comparing our sketches. The lamp at the old observatory blinked on just before the last train, a reliable signal that it was time to fold the blanket.</p>
      <p>Each evening ended with a small question for the next one. How far would the moon travel by Friday? Which star would appear first in the gap between the trees? How much of the sky could we learn to draw from memory?</p>
      <p>The receipt still lives inside the back cover of my notebook. The ink has faded where the paper folds, but I can trace those five dots now with my eyes closed.</p>`,
  },
  {
    url: 'https://journal.test/river',
    title: 'A River Through the City',
    author: 'Robin Park',
    text: `<p>From the tram, the canal is a silver line between two rows of houses. At walking pace, its banks turn into a patchwork of tiny gardens, mooring posts, bicycle ramps, and doors painted the color of apricots.</p>
    <p>We followed the towpath to the last bridge. Beyond it the paving stones gave way to a trail through the reeds, and the only sounds were the clatter of a loose pedal and the beating of wings against water.</p>`,
  },
  {
    url: 'https://studio.test/paper',
    title: 'The Sound of a Paper Workshop',
    author: 'June Reed',
    text: `<p>By the window, a wooden frame rests on the lip of a shallow vat. Each time the maker lifts it, the water runs through the screen in a brief, bright shower. The fibers catch in a thin sheet against the mesh.</p>
    <p>It takes a moment to hear the room again. The soft shuffle of felt, the ticking of the drying rack, and the low hum of the mill next door all return before the next sheet begins.</p>`,
  },
]
const [feature] = stories
const editor = { url: 'https://fieldnotes.test/edit', title: 'Unpublished draft' }
const fixtures = Object.fromEntries(
  stories.map(({ url, title, author, text }) => [
    url,
    `<!doctype html><meta charset="utf-8"><title>${title}</title><meta name="author" content="${author}">
   <style>.concealed {display:none}</style><nav>Excluded navigation</nav>
   <main><article><h1>${title}</h1>${text}
   <p class="concealed">Excluded hidden paragraph</p><p aria-hidden="true">Excluded decoration</p>
   <div contenteditable>Excluded editor</div><form>Excluded form<textarea id="draft">Excluded draft</textarea></form>
   <template><img src="https://unused.test/picture"></template></article></main>`,
  ]),
)
// The same long copy should never become readable when the entire document is editable.
fixtures[editor.url] = `<!doctype html><meta charset="utf-8"><title>${editor.title}</title>
  <body contenteditable="true"><article>${feature.text}</article></body>`
await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/reader-'))
const saved = join(profile, 'reading')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const read = (request) => page.evaluate((request) => window.elysium.reading(request), request)
const requests = () => app.evaluate(({ app }) => app.readerRequests)
const button = (name) => page.getByRole('button', { name, exact: true })
const story = () => page.locator('.reader-page article')
const entry = () => page.locator('.reading-entry').filter({ hasText: feature.title })
const key = (keyCode, modifiers = []) =>
  app.evaluate(
    ({ webContents }, { keyCode, modifiers }) => {
      const contents = webContents.getFocusedWebContents()
      for (const type of ['keyDown', 'keyUp']) contents.sendInputEvent({ type, keyCode, modifiers })
    },
    { keyCode, modifiers },
  )

async function open(offline = false) {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(
    ({ app, BrowserWindow, session }, { fixtures, offline }) => {
      BrowserWindow.getAllWindows()[0].focus()
      app.readerRequests = []
      function intercept(partition) {
        async function respond(req) {
          const url = new URL(req.url)
          if (url.hostname === 'slow.test') await new Promise((r) => setTimeout(r, 350))
          if (url.pathname === '/favicon.ico') return new Response(null, { status: 204 })
          app.readerRequests.push(req.url)
          if ((offline && partition.isPersistent()) || !Object.hasOwn(fixtures, req.url))
            return new Response(null, { status: 404 })
          return new Response(fixtures[req.url], {
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
          })
        }
        for (const scheme of ['http', 'https']) partition.protocol.handle(scheme, respond)
      }
      intercept(session.fromPartition('persist:sites'))
      intercept(session.fromPartition('shell'))
      app.on('session-created', intercept)
    },
    { fixtures: { ...fixtures, 'https://slow.test/': fixtures[feature.url] }, offline },
  )
}
async function close() {
  const closed = app.waitForEvent('close', { timeout: 10000 })
  await send({ type: 'quit' })
  await closed
  app = undefined
}
async function visit({ title, url }) {
  const address = page.getByLabel('Address bar', { exact: true })
  await address.fill(url)
  await address.press('Enter')
  await page.getByTitle(title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
}
async function enterReader() {
  await key('F9')
  await story().waitFor()
}
async function save() {
  await button('Save offline').click()
  await button('Saved offline').waitFor()
}
async function shot(name) {
  await page.mouse.move(50, 65)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(250)
  await page.screenshot({ path: '.tmp/' + name + '.png' })
}
try {
  await open()
  await send({ type: 'navigate', value: 'https://slow.test/' })
  await send({ type: 'panel', panel: 'reader' })
  await story().waitFor()
  assert.match(await story().innerText(), /Making room for the dark/)
  await button('Close reader').click()
  await app.evaluate(({ app }) => {
    app.readerRequests = []
  })
  await send({ type: 'new' })
  await page.locator('.home').waitFor()
  await send({ type: 'close', id: (await state()).tabs[0].id })
  await visit(feature)
  const original = await app.evaluate(async ({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows()[0].contentView.children[0].webContents
    await wc.executeJavaScript('document.querySelector("#draft").value="unfinished notes"')
    return wc.id
  })
  await enterReader()
  assert.equal(
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length),
    0,
  )
  assert.match(await story().innerText(), /Making room for the dark/)
  assert.doesNotMatch(await story().textContent(), /Excluded|unfinished notes/)
  assert.equal(await story().locator('form,textarea,iframe,img,script,[contenteditable]').count(), 0)
  const chart = story().getByRole('link', { name: 'chart of the northern sky' })
  assert.equal(await chart.getAttribute('href'), 'https://fieldnotes.test/charts')
  assert.equal(await story().locator('strong').filter({ hasText: 'Give it twenty minutes.' }).count(), 1)
  await story()
    .locator('blockquote')
    .getByText(/I knew where I was looking/)
    .waitFor()
  if (!(await button('A map drawn from memory').isVisible())) await button('Table of contents').click()
  await shot('reader')
  await button('A map drawn from memory').click()
  await page.waitForFunction(() => document.querySelector('.reader-scroll').scrollTop > 0)
  await button('Find in article').click()
  const find = page.getByLabel('Find text', { exact: true })
  await find.fill('observatory')
  await story().locator('mark[data-selected="true"]').filter({ hasText: 'observatory' }).waitFor()
  await find.press('Escape')
  await find.waitFor({ state: 'hidden' })
  await button('Reading appearance').click()
  await button('Paper').click()
  await button('Increase text size').click()
  await key('Escape')
  await button('Paper').waitFor({ state: 'hidden' })
  const settings = (await state()).prefs.reader
  assert.equal(settings.tone, 'Paper')
  assert.ok(settings.size > 20)
  await key('F9')
  await story().waitFor({ state: 'detached' })
  const live = await app.evaluate(async ({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows()[0].contentView.children[0].webContents
    return { id: wc.id, value: await wc.executeJavaScript('document.querySelector("#draft").value') }
  })
  assert.deepEqual(live, { id: original, value: 'unfinished notes' })
  assert.deepEqual(await requests(), [feature.url])
  assert.deepEqual(await readdir(saved), [])
  console.log('Reader extracted clean text, found a passage and preserved the original page and draft')

  await enterReader()
  await app.evaluate(
    ({ webContents }, id) =>
      webContents.fromId(id).executeJavaScript("history.pushState(null, '', '/revised-story')"),
    original,
  )
  await story().waitFor({ state: 'detached' })
  await page.waitForFunction(
    () => document.querySelector('.address input').value === 'https://fieldnotes.test/revised-story',
  )
  assert.equal((await state()).panel, null)
  assert.deepEqual(await requests(), [feature.url])
  await visit(editor)
  await key('F9')
  await page.getByText('Reader unavailable', { exact: true }).waitFor()
  assert.equal(await story().count(), 0)
  assert.equal((await read({ type: 'save', progress: 0 })).book, undefined)
  assert.deepEqual(await readdir(saved), [])
  await button('Return to page').click()
  console.log('Same-tab navigation dismisses Reader and a document-wide editor is excluded')

  for (const short of stories.slice(1)) {
    await visit(short)
    await enterReader()
    await save()
    await button(short === stories[1] ? 'Finish reading' : 'Close reader').click()
    await story().waitFor({ state: 'detached' })
  }
  await visit(feature)
  await enterReader()
  await save()
  await page.locator('.reader-scroll').evaluate((scroller) => {
    scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) * 0.43
  })
  await page.locator('.reader-percent').filter({ hasText: '43%' }).waitFor()
  await button('Reading list').click()
  await entry().waitFor()
  assert.equal(await page.locator('.reading-entry').count(), 3)
  await close()
  const files = await readdir(saved)
  assert.equal(files.length, 3)
  for (const file of files) {
    const data = await readFile(join(saved, file))
    for (const { url, title } of stories) {
      assert.equal(data.includes(url), false)
      assert.equal(data.includes(title), false)
    }
    assert.equal(data.includes('observatory'), false)
  }
  await open(true)
  assert.deepEqual((await state()).prefs.reader, settings)
  await key('L', ['control', 'shift'])
  await entry().waitFor()
  await shot('reading-list')
  await button('Finished').click()
  await page.locator('.reading-open').filter({ hasText: stories[1].title }).waitFor()
  assert.equal(await page.locator('.reading-entry').count(), 1)
  await button('All').click()
  await page.getByLabel('Search saved articles').fill('fieldnotes.test')
  assert.equal(await page.locator('.reading-entry').count(), 1)
  await entry().locator('.reading-open').click()
  await story()
    .getByText(/The receipt still lives/)
    .waitFor()
  await page.waitForFunction(() => {
    const node = document.querySelector('.reader-scroll')
    return Math.abs(node.scrollTop / (node.scrollHeight - node.clientHeight) - 0.43) < 0.02
  })
  assert.deepEqual(await requests(), [])
  await button('Back to reading list').click()
  await entry().waitFor()
  console.log('Protected offline save, restart, reading position and network-free reopening passed')

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 540))
  await page.waitForFunction(() => innerWidth === 800 && innerHeight === 540)
  assert.equal(
    await page.locator('.reading-library').evaluate((node) => node.scrollWidth <= node.clientWidth),
    true,
  )
  await entry().locator('.reading-open').click()
  await story().waitFor()
  await button('Table of contents').click()
  await button('Returning to the hill').click()
  await page.locator('.reader-outline').waitFor({ state: 'hidden' })
  await button('Reading appearance').click()
  const popup = await page.locator('.reader-settings').boundingBox()
  assert.ok(popup.x >= 0 && popup.x + popup.width <= 800 && popup.y + popup.height <= 540)
  assert.equal(
    await page.locator('.reader-bar').evaluate((node) => node.scrollWidth <= node.clientWidth),
    true,
  )
  assert.deepEqual(await requests(), [])
  console.log('Compact offline list, section navigation and appearance controls passed')

  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  await visit(feature)
  await enterReader()
  assert.equal(await button('Save offline').and(page.locator(':enabled')).count(), 0)
  assert.equal(await button('Saved offline').count(), 0)
  assert.equal((await read({ type: 'list' })).list, undefined)
  assert.equal((await read({ type: 'save', progress: 0 })).book, undefined)
  await send({ type: 'panel', panel: 'readingList' })
  assert.notEqual((await state()).panel, 'readingList')
  await send({ type: 'endPrivate' })
  await send({ type: 'panel', panel: 'readingList' })
  await entry().waitFor()
  assert.deepEqual(await requests(), [feature.url])
  await entry().getByTitle('Remove article', { exact: true }).click()
  await button('Cancel').click()
  assert.equal((await readdir(saved)).length, 3)
  await entry().getByTitle('Remove article', { exact: true }).click()
  await button('Remove').click()
  await entry().waitFor({ state: 'detached' })
  assert.equal((await readdir(saved)).length, 2)
  assert.equal(await page.locator('.reading-entry').count(), 2)
  assert.deepEqual(errors, [])
  console.log('Private reader isolation and confirmed offline removal passed')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 600), errors)
    await shot('reader-failure').catch(() => {})
  }
  throw error
} finally {
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
