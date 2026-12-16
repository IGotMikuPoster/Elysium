import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/highlight-lifecycle-'))
const folder = join(profile, 'reading')
const errors = []
let app, page
const button = (name) => page.getByRole('button', { name, exact: true })
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const panel = (panel) => send({ type: 'panel', panel })
const request = (cmd) => page.evaluate((cmd) => window.elysium.reading(cmd), cmd)
const visits = () => app.evaluate(({ app }) => app.visits)
const results = () => page.locator('.shelf-hit')
const search = () => page.getByLabel('Search saved highlights')
const article = () => page.locator('.reader-page article')
const key = (keyCode, modifiers = []) =>
  app.evaluate(
    ({ BrowserWindow }, { keyCode, modifiers }) => {
      const wc = BrowserWindow.getAllWindows()[0].webContents
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers })
    },
    { keyCode, modifiers },
  )
const pieces = [
  {
    url: 'https://islands.test/tide',
    title: 'Keeping Time with the Tide',
    text: 'At the edge of the causeway, a row of wooden posts disappears into the bay. Each one carries a line of white shells just above the reach of the smallest waves.',
    quote: 'The old ferry timetable followed the moon more closely than it followed the clock.',
    color: 'Gold',
    note: 'Compare the crossing times with the tide charts.',
  },
  {
    url: 'https://fieldnotes.test/salt',
    title: 'A Garden at the Water’s Edge',
    text: 'The sea lavender takes root in a narrow strip where the river loses its name. Salt settles on its leaves each time the water draws back across the mud.',
    quote: 'A wetland can change shape twice in a single afternoon.',
    color: 'Mint',
    note: 'Ask the gardener which plants survived the winter.',
  },
  {
    url: 'https://harbor.test/light',
    title: 'Letters from the Lighthouse',
    text: 'When the keeper had finished cleaning the curved glass, she wrote down the direction of the wind. She filled her days with tiny tasks, each one recorded in the same neat hand.',
    quote: 'Every letter began with a sketch of the horizon.',
    color: 'Sky',
    note: 'Look for the original drawings in the town archive.',
  },
]
const extra = [
  'We left the old station early that morning, carrying a folded map and the last of the bread. The first stretch of gravel was still dark with rain.',
  'From the bend in the road the fishing boats looked close enough to touch. A small red flag above the stone wall snapped in the breeze.',
  'Our guide had walked that path every Sunday for twelve years. At each turn there was another detail to point out and another name to write in the margins.',
  'A notebook lies open on the windowsill above the sink. Its pages are full of short entries written in pencil and careful drawings of the shoreline.',
  'What seemed like a single line from a distance turned out to be a series of low ridges with little pools of water between them.',
  'The weather was beginning to turn by the time we reached the village, so we waited in the little room above the post office.',
  'We were the only visitors that day. At noon a volunteer waved us over to a table covered with old maps, and the story began to take shape.',
]
async function until(description, condition) {
  const end = Date.now() + 6500
  do {
    if (await condition()) return
    await delay(25)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + description)
}
async function live(piece) {
  await send({ type: 'navigate', value: piece.url, target: 'new' })
  await page.locator('.tab.selected').getByTitle(piece.title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  await panel('reader')
  await article().waitFor()
}
async function close() {
  await panel(null)
  await page.locator('.reader-page,.reading-library').waitFor({ state: 'detached' })
}
function change(data, piece) {
  const texts = data.article.blocks.map((block) => block.parts.map((part) => part.text).join(''))
  const block = texts.findIndex((text) => text.includes(piece.quote))
  assert.ok(block >= 0)
  const start = texts[block].indexOf(piece.quote)
  return {
    type: 'annotate',
    reader: data.reader,
    progress: 0,
    change: {
      type: 'add',
      draft: {
        startBlock: block,
        endBlock: block,
        startOffset: start,
        endOffset: start + piece.quote.length,
        note: piece.note,
        color: piece.color,
      },
    },
  }
}
async function shot(name) {
  await page.mouse.move(50, 65)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/' + name + '.png', animations: 'disabled', caret: 'hide' })
}
try {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(
    ({ app, BrowserWindow, session, clipboard }, { pieces, extra }) => {
      app.copied = []
      clipboard.writeText = async (text) => {
        app.copied.push(text)
      }
      BrowserWindow.getAllWindows()[0].focus()
      app.visits = []
      function route(partition) {
        partition.protocol.handle('https', ({ url }) => {
          const item = pieces.find((x) => x.url === url)
          if (!item) return new Response(null, { status: 204 })
          app.visits.push(url)
          const text = [
            item.text,
            ...extra,
            app.revised
              ? 'This page was rewritten after the original article was saved. The earlier account came from a different visitor.'
              : item.quote,
            item.text,
          ]
          const html =
            '<meta charset=utf-8><title>' +
            item.title +
            '</title><article><h1>' +
            item.title +
            '</h1>' +
            text.map((p) => '<p>' + p + '</p>').join('') +
            '</article>'
          return new Response(html, {
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
          })
        })
      }
      route(session.fromPartition('persist:sites'))
      app.on('session-created', route)
    },
    { pieces, extra },
  )
  let previous, first
  for (const piece of pieces) {
    await live(piece)
    const data = await request({ type: 'extract' })
    const create = change(data, piece)
    if (previous) assert.ok((await request(previous)).error)
    const saved = await request(create)
    assert.equal(saved.highlights.length, 1)
    assert.equal(saved.highlights[0].note, piece.note)
    assert.ok((await request(create)).error)
    previous = create
    first ??= saved
    await close()
  }
  assert.equal((await readdir(folder)).length, 3)
  const initial = await visits()
  assert.deepEqual(
    initial,
    pieces.map((x) => x.url),
  )
  await panel('readingList')
  await page.locator('.reading-entry').first().waitFor()
  await key('H', ['control', 'shift'])
  await results().first().waitFor()
  assert.equal(await results().count(), 3)
  await shot('highlight-library')
  await button('Mint').click()
  await results().filter({ hasText: pieces[1].note }).waitFor()
  await until('one color', async () => (await results().count()) === 1)
  await button('All colors').click()
  await results().filter({ hasText: pieces[0].note }).waitFor()
  for (const query of ['islands.test', 'FOLLOWED THE MOON', 'tide charts']) {
    await search().fill(query)
    await until(
      'search settled',
      async () =>
        (await results().count()) === 1 &&
        (await results()
          .first()
          .innerText()
          .then((s) => s.includes(pieces[0].note))),
    )
  }
  await results().first().click()
  const mark = article().locator('[data-highlight][data-current=true]').first()
  await mark.waitFor()
  assert.equal(await mark.innerText(), pieces[0].quote)
  await until('selected quote visible', async () => {
    const box = await mark.boundingBox()
    return box && box.y > 140 && box.y + box.height < (await page.evaluate(() => innerHeight))
  })
  const copies = () => app.evaluate(({ app }) => app.copied)
  assert.deepEqual(await copies(), [])
  await button('Copy quote with source').click()
  await until('copied quote', async () => (await copies()).length === 1)
  assert.deepEqual(await copies(), ['“' + pieces[0].quote + '”\n— ' + pieces[0].title + '\n' + pieces[0].url])
  await button('Back to reading list').click()
  await results().first().waitFor()
  assert.equal(await search().inputValue(), 'tide charts')
  await search().press('Escape')
  await until('all highlights', async () => (await results().count()) === 3)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 540))
  await page.waitForFunction(() => innerWidth === 800 && innerHeight === 540)
  assert.ok(await page.locator('.reading-library').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await shot('highlight-library-small')
  await button('Saved articles').click()
  await page
    .locator('.reading-entry')
    .filter({ hasText: pieces[0].title })
    .getByRole('button', { name: 'Remove article' })
    .click()
  await page.getByText('Also removes highlights and notes').waitFor()
  await button('Cancel').click()
  assert.deepEqual(await visits(), initial)
  console.log(
    'Keyboard highlight library, color and text search, offline jump, query retention and compact view passed',
  )

  // Temporarily hold a protected write in this disposable profile. Closing Reader must
  // invalidate the edit even if the operation finishes after the next article opens.
  const current = await request({ type: 'open', id: first.book.id })
  const editing = {
    type: 'annotate',
    reader: current.reader,
    change: { type: 'edit', id: current.highlights[0].id, note: 'Abandoned draft', color: 'Rose' },
    progress: 0,
  }
  await app.evaluate(({ safeStorage, app }) => {
    const protect = safeStorage.encryptStringAsync.bind(safeStorage)
    safeStorage.encryptStringAsync = async (text) => {
      if (text.includes('Abandoned draft'))
        await new Promise((resolve) => {
          app.releaseWrite = resolve
        })
      return protect(text)
    }
  })
  const late = request(editing)
  await until('protected write', () => app.evaluate(({ app }) => !!app.releaseWrite))
  await close()
  await panel('readingList')
  await app.evaluate(({ app }) => app.releaseWrite())
  assert.ok(!(await late).book)
  await page.locator('.reading-entry').first().waitFor()
  const reopened = await request({ type: 'open', id: first.book.id })
  assert.notEqual(current.reader, reopened.reader)
  assert.deepEqual(reopened.highlights, current.highlights)
  assert.ok((await request(editing)).error)
  assert.ok(
    (await request({ type: 'copyQuote', reader: current.reader, id: current.highlights[0].id })).error,
  )
  assert.equal((await copies()).length, 1)
  await request({ type: 'position', reader: current.reader, id: first.book.id, progress: 1 })
  assert.equal((await request({ type: 'open', id: first.book.id })).book.progress, reopened.book.progress)
  await close()
  console.log('Closing Reader invalidated interrupted edits and stale progress updates to the same article')

  await live(pieces[0])
  await article().locator('[data-highlight]').waitFor()
  await close()
  await app.evaluate(({ app }) => {
    app.revised = true
  })
  await live(pieces[0])
  assert.equal(await article().locator('[data-highlight]').count(), 0)
  assert.equal(await button('Highlights').count(), 0)
  await button('Open saved copy').click()
  await article().locator('[data-highlight]').waitFor()
  assert.equal(await article().locator('[data-highlight]').innerText(), pieces[0].quote)
  assert.equal((await visits()).length, initial.length + 2)
  await close()
  await app.evaluate(({ app }) => {
    app.revised = false
  })
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  await live(pieces[0])
  assert.equal(await button('Highlights').count(), 0)
  assert.equal(await article().locator('[data-highlight]').count(), 0)
  assert.ok((await request(editing)).error)
  assert.equal((await request({ type: 'highlights', offset: 0, query: '' })).matches, undefined)
  await close()
  await send({ type: 'endPrivate' })
  await panel('readingList')
  await button('Highlights').click()
  await until('three regular highlights', async () => (await results().count()) === 3)
  assert.deepEqual(errors, [])
  console.log('Changed live text kept notes on the original copy. Private omitted saved marks and controls.')
} finally {
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
