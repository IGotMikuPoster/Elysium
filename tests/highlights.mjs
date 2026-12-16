import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

const url = 'https://soundwalks.test/market-square'
const title = 'Before the First Tram'
const fixture = `<!doctype html><meta charset="utf-8"><title>${title}</title>
<meta name="author" content="Lena Park">
<main><article><h1>${title}</h1>
<p>At five in the morning I set a recorder on the rim of the fountain. The market stalls were still folded up. Across the square, a baker lifted the shutter just far enough to let a cat slip under it.</p>
<p>On the recording, the shutter sounds like a handful of coins landing on a table. I closed my eyes. I could <strong>hear the square filling up.</strong></p>
<p>Every doorway had a sound. The florist kept a brass bell over hers. The grocer’s door scraped the pavement in a slow arc, and the café had a pair of swinging doors that clapped twice.</p>
<h2>A change of pace</h2>
<p>A bicycle bell rang twice as a courier crossed the square. For a moment I could follow her ride just by listening to the tires on the cobbles. The sound stopped at the smooth strip beside the tracks.</p>
<p>By six, the vendors were leaning over the wooden counters to trade stories. Someone asked for a pencil. A stack of paper bags fell over in the breeze and scattered under the flower stand.</p>
<p>I moved the recorder a few feet to the left. From there the fountain nearly drowned out the voices, and the small sounds of the square seemed to belong to a different street.</p>
<h2>At the platform</h2>
<p>The first passengers arrived in pairs. A woman in a yellow coat held a newspaper open for the man beside her. They turned each page together, slowly, with a sharp crackle at the fold.</p>
<p>I had been waiting all morning for the steel wheels to sing on the bend. The tram was quieter than the people waiting for it. I only noticed it when the newspaper snapped shut.</p>
<p>On the ride home I played back the first five minutes. Somewhere behind the rattle of the bakery shutter, almost too soft to hear, the cat had asked to come inside.</p>
</article></main>`
const gold = {
  color: 'Gold',
  quote: 'I could hear the square filling up. Every doorway had a sound.',
  note: 'Open the episode with the bakery shutter.',
}
const mint = {
  color: 'Mint',
  quote: 'A bicycle bell rang twice',
  note: 'Use the bell to cut to the next scene.',
}
const sky = {
  color: 'Sky',
  quote: 'The tram was quieter than the people waiting for it.',
  note: 'Leave a beat here before the newspaper snaps shut.',
}
const rose = { ...mint, color: 'Rose', note: 'Match the bicycle bell to the florist’s door.' }

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/highlights-'))
const saved = join(profile, 'reading')
const errors = []
let app, page
const story = () => page.locator('.reader-page article')
const sidebar = () => page.locator('.highlight-panel')
const button = (name, root = page) => root.getByRole('button', { name, exact: true })
const note = () => sidebar().getByLabel('Note', { exact: true })
const entry = ({ color }) => sidebar().locator(`.highlight-entry[data-color="${color}"]`)
const requests = () => app.evaluate(({ app }) => app.visits)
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
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(
    ({ app, BrowserWindow, session }, { url, fixture, offline }) => {
      BrowserWindow.getAllWindows()[0].focus()
      app.visits = []
      function serve({ url: address }) {
        if (new URL(address).pathname === '/favicon.ico') return new Response(null, { status: 204 })
        app.visits.push(address)
        if (offline || address !== url) return new Response(null, { status: 404 })
        return new Response(fixture, {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        })
      }
      for (const partition of ['persist:sites', 'shell'])
        for (const scheme of ['http', 'https'])
          session.fromPartition(partition).protocol.handle(scheme, serve)
    },
    { url, fixture, offline },
  )
}
async function quit() {
  const closed = app.waitForEvent('close', { timeout: 10000 })
  await page.evaluate(() => window.elysium.send({ type: 'quit' }))
  await closed
  app = undefined
}
async function shot(name) {
  await page.mouse.move(50, 65)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/' + name + '.png', animations: 'disabled', caret: 'hide' })
}
async function checkLayout() {
  const failed = await page.locator('.reader-bar,.reader-body,.highlight-panel').evaluateAll((nodes) =>
    nodes
      .filter((node) => {
        const box = node.getBoundingClientRect()
        return (
          box.left < 0 ||
          box.top < 0 ||
          box.right > innerWidth ||
          box.bottom > innerHeight ||
          node.scrollWidth > node.clientWidth + 1
        )
      })
      .map((node) => node.className),
  )
  assert.deepEqual(failed, [])
}

// Drag over a word, a bold phrase and a paragraph break using the real text geometry.
async function drag() {
  await story().locator('[data-block]').filter({ hasText: 'Every doorway' }).scrollIntoViewIfNeeded()
  const [start, end] = await story().evaluate((article) => {
    function point(word, after) {
      const walk = document.createTreeWalker(article, NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) {
        const node = walk.currentNode
        const at = node.textContent.indexOf(word)
        if (at < 0) continue
        const range = document.createRange()
        range.setStart(node, at)
        range.setEnd(node, at + word.length)
        const rects = range.getClientRects()
        const rect = rects[after ? rects.length - 1 : 0]
        return { x: after ? rect.right - 1 : rect.left + 1, y: rect.top + rect.height / 2 }
      }
      throw new Error('Missing fixture word ' + word)
    }
    return [point('I could ', false), point('sound.', true)]
  })
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 10 })
  await page.mouse.up()
  assert.equal(await page.evaluate(() => getSelection().toString().replace(/\s+/g, ' ')), gold.quote)
}

// Also exercise a right-to-left selection where focus precedes the anchor.
async function selectBackward({ quote }) {
  const block = story().locator('[data-block]').filter({ hasText: quote })
  await block.scrollIntoViewIfNeeded()
  await block.evaluate((block, quote) => {
    const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) {
      const node = walk.currentNode
      const at = node.textContent.indexOf(quote)
      if (at >= 0) {
        getSelection().setBaseAndExtent(node, at + quote.length, node, at)
        return
      }
    }
    throw new Error('Missing passage')
  }, quote)
}
async function edit(item, first = false) {
  await button(item.color, sidebar()).click()
  await note().fill(item.note)
  if (first) await shot('highlights-editor')
  if (item === sky) await note().press('Control+Enter')
  else await button(first ? 'Save article and highlight' : 'Save highlight', sidebar()).click()
  await entry(item).getByText(item.note, { exact: true }).waitFor()
}
async function verify(items) {
  assert.equal(await sidebar().locator('.highlight-entry').count(), items.length)
  const ids = new Set()
  for (const item of items) {
    const row = entry(item)
    await row.getByText(item.note, { exact: true }).waitFor()
    const fragments = await story()
      .locator(`[data-highlight][data-color="${item.color}"]`)
      .evaluateAll((nodes) =>
        nodes.map((node) => ({
          id: node.dataset.highlight,
          block: node.closest('[data-block]').dataset.block,
          text: node.textContent,
        })),
      )
    const quote = fragments
      .map(
        (fragment, index) =>
          (index && fragment.block !== fragments[index - 1].block ? ' ' : '') + fragment.text,
      )
      .join('')
    assert.equal(quote, item.quote)
    const id = fragments[0].id
    assert.ok(id && !ids.has(id))
    assert.ok(fragments.every((fragment) => fragment.id === id))
    ids.add(id)
  }
  assert.equal(
    await story()
      .locator('[data-highlight]')
      .evaluateAll((nodes) => new Set(nodes.map((n) => n.dataset.highlight)).size),
    items.length,
  )
  return [...ids]
}
async function readSaved() {
  await page.locator('.reading-open').filter({ hasText: title }).click()
  await story().waitFor()
  await button('Highlights').click()
  await sidebar().waitFor()
}

try {
  await open()
  const address = page.getByLabel('Address bar', { exact: true })
  await address.fill(url)
  await address.press('Enter')
  await page.getByTitle(title, { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  await key('F9')
  await story().waitFor()
  await page.evaluate(() => document.fonts.ready)
  const plain = await story().locator('[data-block]').allTextContents()
  await drag()
  await button('Highlight').click()
  await note().waitFor()
  assert.deepEqual(await readdir(saved), [])
  await edit(gold, true)
  await button('Saved offline').waitFor()
  await verify([gold])
  assert.equal(await story().locator('strong').innerText(), 'hear the square filling up.')
  await selectBackward({ quote: 'hear the square' })
  await page
    .locator('.highlight-tools [role=status]')
    .filter({ hasText: 'already includes a highlight' })
    .waitFor()
  assert.equal(await button('Highlight').count(), 0)
  await key('Escape')
  await page.locator('.highlight-tools').waitFor({ state: 'detached' })
  for (const item of [mint, sky]) {
    await selectBackward(item)
    await button('Highlight').waitFor()
    if (item === sky) await key('H', ['control', 'shift'])
    else await button('Highlight').click()
    await edit(item)
  }
  const ids = await verify([gold, mint, sky])
  assert.deepEqual(await story().locator('[data-block]').allTextContents(), plain)
  const search = sidebar().getByLabel('Search highlights', { exact: true })
  await search.fill('BAKERY')
  assert.equal(await sidebar().locator('.highlight-entry').count(), 1)
  assert.equal(await entry(gold).count(), 1)
  await search.fill('')
  await button('Filter by Mint', sidebar()).click()
  assert.equal(await sidebar().locator('.highlight-entry').count(), 1)
  assert.equal(await entry(mint).count(), 1)
  await button('Filter by Mint', sidebar()).click()
  await entry(gold).locator('.highlight-jump').click()
  await page.waitForFunction(() => {
    const area = document.querySelector('.reader-scroll').getBoundingClientRect()
    const mark = document
      .querySelector('[data-highlight][data-color="Gold"][data-current="true"]')
      ?.getBoundingClientRect()
    return mark && mark.top >= area.top && mark.bottom <= area.bottom
  })
  await page.locator('.reader-scroll').evaluate((node) => {
    node.scrollTop = 0
  })
  await checkLayout()
  await shot('highlights')
  await button('Find in article').click()
  const find = page.getByLabel('Find text', { exact: true })
  await find.fill('hear the square')
  await story().locator('mark[data-selected="true"]').filter({ hasText: 'hear the square' }).waitFor()
  await find.press('Escape')
  await find.waitFor({ state: 'hidden' })
  assert.deepEqual(await story().locator('[data-block]').allTextContents(), plain)
  if (!(await sidebar().isVisible())) await button('Highlights').click()
  assert.deepEqual(await verify([gold, mint, sky]), ids)
  assert.deepEqual(await requests(), [url])
  console.log(
    'Mouse and backwards text selections, multi-paragraph emphasis, note and color filters, jumps and Reader search passed',
  )

  await quit()
  const files = await readdir(saved)
  assert.equal(files.length, 1)
  const record = await readFile(join(saved, files[0]))
  for (const value of [gold.note, mint.note, sky.note, url, title]) {
    assert.ok(!record.includes(value))
    assert.ok(!record.includes(Buffer.from(value, 'utf16le')))
  }
  await open(true)
  // Verify that the operating system can unwrap the single test article with its notes.
  const stored = await app.evaluate(async ({ safeStorage }, sample) => {
    const { result } = await safeStorage.decryptStringAsync(Buffer.from(sample, 'base64'))
    return JSON.parse(result).highlights.map(({ id, color, note }) => ({ id, color, note }))
  }, record.toString('base64'))
  assert.deepEqual(
    stored,
    [gold, mint, sky].map(({ color, note }, index) => ({ id: ids[index], color, note })),
  )
  await key('L', ['control', 'shift'])
  await readSaved()
  assert.deepEqual(await verify([gold, mint, sky]), ids)
  assert.deepEqual(await requests(), [])
  console.log('One protected article retained highlights, notes and colors across an offline restart')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 540))
  await page.waitForFunction(() => innerWidth === 800 && innerHeight === 540)
  await checkLayout()
  await shot('highlights-small')
  await button('Edit highlight', entry(mint)).click()
  assert.equal(await note().inputValue(), mint.note)
  await checkLayout()
  await shot('highlights-editor-small')
  await note().fill('Discarded edit')
  await button('Cancel', sidebar()).click()
  await entry(mint).getByText(mint.note, { exact: true }).waitFor()
  await button('Edit highlight', entry(mint)).click()
  await edit(rose)
  assert.deepEqual(await verify([gold, rose, sky]), ids)
  await button('Edit highlight', entry(sky)).click()
  await button('Remove highlight', sidebar()).click()
  await button('Keep highlight', sidebar()).click()
  assert.equal(await note().inputValue(), sky.note)
  await button('Remove highlight', sidebar()).click()
  await button('Remove', sidebar()).click()
  await entry(gold).waitFor()
  assert.deepEqual(await verify([gold, rose]), ids.slice(0, 2))
  await button('Back to reading list').click()
  await readSaved()
  assert.deepEqual(await verify([gold, rose]), ids.slice(0, 2))
  assert.deepEqual(await story().locator('[data-block]').allTextContents(), plain)
  assert.deepEqual(await requests(), [])
  assert.deepEqual(errors, [])
  console.log(
    'Compact Reader edits, cancelled deletion and confirmed removal survived reopening without network requests',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(-1200), errors)
    await shot('highlights-failure').catch(() => {})
  }
  throw error
} finally {
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
