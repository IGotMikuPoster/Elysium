import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

const source = 'https://observatory.test/notebook'
const atlas = 'https://orbits.test/atlas/saturn'
const notes = atlas + '/notes?view=full&utm_source=atlas'
const notebook = `<!doctype html><title>Observing notebook</title>
  <body style="height:2800px;padding:700px 0 0 100px">
  <input id="draft"><a href="${atlas}" style="display:inline-block;padding:20px"><strong>Saturn</strong></a>`

// A responsive, entirely local page. The rings, sky and planet are CSS
// gradients so a hover test can count every request, down to the last asset.
const article = `<!doctype html><meta charset="utf-8"><title>A world of rings · Orbits</title>
<style>
  *{box-sizing:border-box}
  html{scrollbar-width:none}
  body{margin:0;color:#242337;background:#faf5e9;font:max(12px,1.35vw)/1.55 'Segoe UI',sans-serif}
  main{display:grid;grid-template-columns:48% 52%;height:100vh}
  article{display:flex;flex-direction:column;justify-content:center;padding:0 5.2vw;position:relative}
  header{display:flex;align-items:center;gap:.8vw;position:absolute;top:6vh;font:700 2.1vw Georgia;letter-spacing:-.08vw}
  header i{width:2.2vw;aspect-ratio:1;border:2px solid;border-radius:100%;position:relative;transform:rotate(-30deg)}
  header i::before{content:'';position:absolute;inset:30% -37%;border:1.5px solid;border-radius:100%}
  h1{font:400 8vw/.95 Georgia;letter-spacing:-.38vw;margin:3.6vh 0}
  h1 em{color:#ae482c}
  p{color:#585468;margin:0 0 5vh;max-width:31vw}
  b,aside,small{font:600 max(9px,.94vw) 'Segoe UI';text-transform:uppercase;letter-spacing:.19vw}
  b{color:#a24528;display:flex;align-items:center;gap:1vw;margin-top:8vh}
  b::before{content:'';width:2.7vw;height:2px;background:currentColor}
  a{align-self:flex-start;border-bottom:1px solid;padding-bottom:.5vh;text-decoration:none;color:inherit;font-weight:600;font-size:max(11px,1.2vw)}
  a span{font-size:1.5vw;margin-left:1vw}
  figure{position:relative;margin:0;overflow:hidden;color:#f8eadd;background:radial-gradient(ellipse at 70% 115%,#995777,#43375e 47%,#262744 73%,#14162a)}
  figure::before{content:'';position:absolute;inset:0;background:
    radial-gradient(#fffd 1px,transparent 1.5px) 2vw 0/18vw 13vw,
    radial-gradient(#ffeede88 .7px,transparent 1.2px) 0/9vw 10vw,
    radial-gradient(#efddff70 .5px,transparent 1px) 0/4.2vw 5.2vw;transform:rotate(-14deg) scale(1.25)}
  aside,small{position:absolute;right:3.2vw;top:6.5vh;font-weight:500}
  small{inset:auto auto 6vh 3.2vw;opacity:.85}
  .sky{position:absolute;inset:0;transform:rotate(-24deg)}
  .planet,.ring,.moon{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);border-radius:100%}
  .planet{width:58%;aspect-ratio:1;background:
    radial-gradient(circle at 19% 23%,#fff5d5c7,transparent 28%,#45215423 48%,#261937b8 72%,#15172b 84%),
    repeating-linear-gradient(#ffdbb300 0 1.6%,#97534632 1.8% 2%,transparent 2.1% 3.2%),
    linear-gradient(#e59871,#f6bc83 12%,#f8d4a0 13% 22%,#ed9766 25%,#ef9767 32%,#ffd494 35% 41%,
      #e58361 43% 46%,#ffc586 50% 54%,#ed9a76 61%,#e37662 64% 72%,#fbb687 75%,#c96b68 79%,#803b54);
    box-shadow:inset .25vw .35vw .7vw #ffe7b69c,0 0 6vw #d5746138}
  .ring{width:137%;height:37%;background:radial-gradient(ellipse closest-side,
    transparent 0 55%,#ffd8bd55 55.5% 59%,transparent 60% 62%,#7c637e 62.5%,#f4c098 68%,
    #fae7bc 69%,#e08e73 72%,#8d5968 75%,#f5cb92 75.5% 76.5%,transparent 77% 79%,
    #d79270 80%,#ffc08a 87%,#ffe4b9 88%,#d2927c 91%,transparent 91.5% 93%,
    #d6af99 93.5% 94%,transparent 95% 98%,#e1bd9766 98.5% 99.3%,transparent 100%)}
  .ring:first-child{clip-path:inset(0 0 calc(50% - 1px) 0)}
  .front{clip-path:inset(50% 0 0)}
  .moon{left:76%;top:85%;width:7%;aspect-ratio:1;background:radial-gradient(circle at 22% 10%,#ffe6c1,#dfa685 34%,#5b425d 60%,#29243f)}
  .moon.tiny{left:26%;top:10%;width:3.5%}
  section{height:65vh;padding:7vh 6vw}
</style>
<main><article>
  <header><i></i>Orbits</header>
  <b>Planetary atlas &nbsp; / &nbsp; 06</b>
  <h1>A world<br>of <em>rings.</em></h1>
  <p>A field guide to the shadows, gaps and bands that give Saturn its unmistakable profile.</p>
  <a href="${notes}">Read field notes <span>→</span></a>
</article><figure>
  <div class="sky"><i class="ring"></i><i class="planet"></i><i class="ring front"></i><i class="moon"></i><i class="moon tiny"></i></div>
  <aside>Saturn &nbsp; / &nbsp; ♄</aside><small>Fig. 06 &nbsp; &nbsp; The ring system</small>
</figure></main>
<section><label>Observation <input id="draft"></label></section>`
const detail = '<!doctype html><title>Field notes</title><h1>Field notes</h1><input id="draft">'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/peek-'))
const errors = []
let app, page, original
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const hits = () => app.evaluate(({ app }) => app.visits)
const dialog = () => page.getByRole('dialog', { name: 'Link preview', exact: true })
const button = (name) => dialog().getByRole('button', { name, exact: true })
const hidden = () => dialog().waitFor({ state: 'detached' })
const execute = (id, code) =>
  app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id).executeJavaScript(code), {
    id,
    code,
  })
const native = () =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children.map((view) => ({
      id: view.webContents.id,
      bounds: view.getBounds(),
      url: view.webContents.getURL(),
      muted: view.webContents.isAudioMuted(),
    })),
  )
async function waitFor(read, description) {
  const end = Date.now() + 7000
  do {
    const found = await read()
    if (found) return found
    await delay(30)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + description)
}
async function size(width, height) {
  await app.evaluate(
    ({ BrowserWindow }, { width, height }) => BrowserWindow.getAllWindows()[0].setContentSize(width, height),
    { width, height },
  )
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
}
async function frame(id) {
  await execute(
    id,
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
  )
}
async function fit(id) {
  await frame(id)
  const [view] = await native()
  assert.equal(view.id, id)
  const box = await dialog().locator('.peek-viewport').boundingBox()
  assert.deepEqual(box, view.bounds)
  assert.deepEqual(await execute(id, '[innerWidth,innerHeight]'), [box.width, box.height])
  const clipped = await dialog().evaluate((el) =>
    [...el.querySelectorAll('button')]
      .filter((button) => {
        const rect = button.getBoundingClientRect()
        return (
          rect.left < 0 ||
          rect.top < 0 ||
          rect.bottom > innerHeight ||
          rect.right > innerWidth ||
          button.scrollWidth > button.clientWidth + 1 ||
          button.scrollHeight > button.clientHeight + 1
        )
      })
      .map((button) => button.ariaLabel),
  )
  assert.deepEqual(clipped, [])
}
async function shot(name = '') {
  await page.mouse.move(8, 104)
  await page.evaluate(() => document.fonts.ready)
  const png = await app.evaluate(async ({ BrowserWindow, nativeImage }) => {
    const win = BrowserWindow.getAllWindows()[0]
    const outer = await win.capturePage()
    // The shell and native page occupy separate Chromium surfaces.
    // Read each at 1x and put the native pixels at the verified coordinates.
    const view = win.contentView.children[0]
    const { x, y, width, height } = view.getBounds()
    const content = await view.webContents.capturePage()
    if (content.getSize().width !== width || content.getSize().height !== height)
      throw Error('Preview capture size changed')
    const frame = outer.toBitmap(),
      site = content.toBitmap(),
      size = outer.getSize()
    for (let row = 0; row < height; row++) {
      site.copy(frame, ((y + row) * size.width + x) * 4, row * width * 4, (row + 1) * width * 4)
    }
    return nativeImage.createFromBitmap(frame, size).toPNG().toString('base64')
  })
  await writeFile('.tmp/peek' + name + '.png', Buffer.from(png, 'base64'))
}
async function hover(id) {
  await frame(id)
  const point = await execute(
    id,
    `(()=>{
    const rect=document.querySelector('a').getBoundingClientRect()
    return {x:Math.round(rect.left+rect.width/2),y:Math.round(rect.top+rect.height/2)}
  })()`,
  )
  await app.evaluate(
    async ({ BrowserWindow, webContents }, { id, point }) => {
      const wc = webContents.fromId(id)
      BrowserWindow.getAllWindows()[0].focus()
      wc.focus()
      wc.sendInputEvent({ type: 'mouseMove', x: 10, y: 15 })
      // Reattached sources can already have a link under their previous cursor.
      // Let Chromium deliver the leave event before moving back over it.
      await wc.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => resolve(true)))')
      wc.sendInputEvent({ type: 'mouseMove', ...point })
    },
    { id, point },
  )
  return point
}
async function click(id, point, modifiers = []) {
  await app.evaluate(
    ({ webContents }, { id, point, modifiers }) => {
      const wc = webContents.fromId(id)
      for (const type of ['mouseDown', 'mouseUp'])
        wc.sendInputEvent({ type, button: 'left', clickCount: 1, ...point, modifiers })
    },
    { id, point, modifiers },
  )
}
async function key(keyCode, modifiers = []) {
  await app.evaluate(
    ({ webContents }, { keyCode, modifiers }) => {
      const wc = webContents.getFocusedWebContents()
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers })
    },
    { keyCode, modifiers },
  )
}
async function ready(address) {
  await dialog().waitFor()
  const peek = await waitFor(async () => {
    const { peek } = await state()
    return peek?.url === address && !peek.loading && peek
  }, address)
  assert.equal(peek.error, undefined)
  const views = await native()
  assert.equal(views.length, 1)
  assert.equal(views[0].url, address)
  return views[0]
}
async function open(keyboard = false) {
  const before = await hits()
  const point = await hover(original)
  await page.locator('.link-target').filter({ hasText: 'orbits.test' }).waitFor()
  assert.deepEqual(await hits(), before)
  assert.ok(!(await state()).peek)
  if (keyboard) await key('P', ['alt'])
  else await click(original, point, ['alt'])
  const view = await ready(atlas)
  assert.deepEqual((await hits()).slice(before.length), [atlas])
  assert.equal(view.muted, true)
  const s = await state()
  assert.equal(s.tabs.length, 1)
  assert.equal(s.peek.source, source)
  assert.equal(s.tabs[0].url, source)
  assert.notEqual(view.id, original)
  return view.id
}
async function checkOriginal() {
  const { tabs, active, split } = await state()
  assert.equal(tabs.length, 1)
  assert.equal(active, tabs[0].id)
  assert.equal(split, null)
  assert.equal((await native())[0].id, original)
  assert.deepEqual(await execute(original, '[draft.value,scrollY]'), ['Tonight’s list', 570])
}
async function keep(action) {
  const id = await open(action === 'Background')
  if (action === 'Keep tab') {
    await click(id, await hover(id))
    assert.equal((await ready(notes)).id, id)
    await button('Back in preview').click()
    assert.equal((await ready(atlas)).id, id)
  }
  await execute(id, 'draft.value="My observation";scrollTo(0,120)')
  const { active } = await state()
  const before = await hits()
  await button(action).click()
  await hidden()
  const s = await state()
  assert.equal(s.tabs.length, 2)
  const child = s.tabs.find((t) => t.id !== active)
  assert.equal(child.parent, active)
  assert.equal(child.url, atlas)
  assert.equal(child.forward, action === 'Keep tab')
  assert.equal(s.active, action === 'Background' ? active : child.id)
  if (action === 'Split view') assert.deepEqual(s.split.ids, [active, child.id])
  else assert.equal(s.split, null)
  if (action === 'Background') {
    assert.equal((await native())[0].id, original)
    await send({ type: 'select', id: child.id })
  }
  const views = await native()
  assert.deepEqual(
    views.map((view) => view.id),
    action === 'Split view' ? [original, id] : [id],
  )
  assert.deepEqual(await execute(id, '[draft.value,scrollY]'), ['My observation', 120])
  assert.deepEqual(await hits(), before)
  await send({ type: 'close', id: child.id })
  await checkOriginal()
}

try {
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(
    ({ app, BrowserWindow, session, clipboard }, pages) => {
      BrowserWindow.getAllWindows()[0].focus()
      app.visits = []
      const copy = async (value) => {
        app.copied = value
      }
      clipboard.writeText = copy
      if (clipboard.writeText !== copy) throw Error('Could not mock clipboard')
      session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
        if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
        app.visits.push(url)
        if (!Object.hasOwn(pages, url)) return new Response('Unexpected page', { status: 404 })
        return new Response(pages[url], {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        })
      })
    },
    { [source]: notebook, [atlas]: article, [notes]: detail },
  )
  await size(1280, 820)
  await send({ type: 'navigate', value: source })
  await page.locator('.tab.selected').getByTitle('Observing notebook', { exact: true }).waitFor()
  await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
  original = (await native())[0].id
  await execute(original, 'draft.value="Tonight’s list";scrollTo(0,570)')
  const first = await open()
  assert.deepEqual(await hits(), [source, atlas])
  await fit(first)
  await shot()
  await size(800, 540)
  await fit(first)
  await shot('-small')
  await size(1280, 820)
  await fit(first)
  console.log(
    'Hover with no requests, Alt+click, one muted live preview and exact native bounds at both sizes passed',
  )

  const link = await hover(first)
  const destination = dialog().locator('.peek-target')
  await destination.waitFor()
  assert.equal(await destination.textContent(), 'orbits.test/atlas/saturn/notes')
  assert.deepEqual(await hits(), [source, atlas])
  await click(first, link)
  assert.equal((await ready(notes)).id, first)
  await button('Copy clean link').click()
  assert.equal(
    await waitFor(() => app.evaluate(({ app }) => app.copied), 'mock clipboard'),
    atlas + '/notes?view=full',
  )
  assert.equal((await native())[0].url, notes)
  await button('Unmute preview').click()
  await button('Mute preview').waitFor()
  assert.equal((await native())[0].muted, false)
  await button('Mute preview').click()
  await button('Unmute preview').waitFor()
  assert.equal((await native())[0].muted, true)
  await button('Back in preview').click()
  assert.equal((await ready(atlas)).id, first)
  await button('Forward in preview').click()
  assert.equal((await ready(notes)).id, first)
  await key('Escape')
  await hidden()
  await waitFor(
    () => app.evaluate(({ webContents }, id) => !webContents.fromId(id), first),
    'closed preview renderer',
  )
  await checkOriginal()
  console.log('Preview navigation, clean copy, mute controls, dismissal, live source draft and scroll passed')

  for (const action of ['Keep tab', 'Split view', 'Background']) await keep(action)
  assert.deepEqual(errors, [])
  console.log(
    'Keep tab, split and background all retained native content, draft and scroll without reloading',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 900), errors, await hits())
    await page.screenshot({ path: '.tmp/peek-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
