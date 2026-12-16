import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

const coast = 'https://wayfinder.test/journal/skye'
const trains = 'https://northbound.test/routes'

// Two local sites share the same design and element IDs. The coast is drawn
// with CSS, so the document requests below must be the only network traffic.
const article = `<!doctype html><meta charset="utf-8"><title>The quiet coast of Skye</title>
<style nonce="bG9jYWw=">
*{box-sizing:border-box}
html{scrollbar-width:none;background:#f8f6ef;color:#143938}
body{margin:0 auto;width:85vw;font:1.15vw/1.6 'Segoe UI',sans-serif}
header,nav,aside a{display:flex;align-items:center}
header{height:6.7vw;justify-content:space-between;border-bottom:1px solid #163b382e}
header strong{display:flex;align-items:center;font:700 2vw Georgia;letter-spacing:-.08vw}
header i{width:1.88vw;height:1.88vw;border:1.5px solid;border-radius:100%;margin-right:.67vw;display:grid;place-items:center}
header i::before{content:'';width:.55vw;height:1.22vw;background:currentColor;transform:rotate(32deg);clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%)}
nav{gap:2.4vw;font-weight:600}
nav em{font-style:normal;border-bottom:1px solid;padding-block:.4vw}
main{display:grid;grid-template-columns:55vw 25vw;gap:5vw;margin-top:3vw}
small{display:block;color:#317265;text-transform:uppercase;letter-spacing:.18vw;font:700 .88vw 'Segoe UI'}
h1,h2{font:400 4.65vw/1.08 Georgia;letter-spacing:-.18vw;margin:1.1vw 0}
h1 em{color:#2c725f}
p{margin:0 0 1.8vw;color:#385854;font-size:1.36vw}
figure{height:22vw;margin:0;position:relative;overflow:hidden;border-radius:.65vw;
background:linear-gradient(#82bec7,#e6dbb9 48%,#ffcca1 55%,#afc9bd 55%,#69a4a4 69%,#367d81)}
figure::before{content:'';position:absolute;top:17%;left:56%;width:5.7vw;height:5.7vw;border-radius:50%;background:#fff2c4;box-shadow:0 0 4vw #ffe6bc}
figure::after{content:'';position:absolute;inset:55% 0 0;
background:repeating-linear-gradient(#ffebba2b 0 1px,transparent 1px .46vw),linear-gradient(90deg,transparent 48%,#fff5cd66 61%,transparent 73%)}
figure i{position:absolute;inset:0;background:#4f8586;clip-path:polygon(0 11%,19% 23%,25% 35%,37% 34%,47% 47%,61% 55%,0 55%)}
figure i+i{background:#386b70;clip-path:polygon(100% 19%,91% 29%,85% 50%,69% 58%,100% 58%)}
figure i+i+i{z-index:1;background:#245358;clip-path:polygon(0 33%,16% 39%,23% 60%,38% 65%,40% 72%,0 76%)}
figure i:last-child{background:#173f40;clip-path:polygon(0 79%,19% 84%,23% 92%,47% 100%,0 100%,100% 100%,100% 49%,89% 55%,88% 73%,73% 80%,63% 100%,0 100%)}
article p:last-child{margin:1.8vw 0;font:1.55vw/1.55 Georgia}
aside{padding:2.2vw;background:#f2d5b9;border-radius:.8vw;margin-bottom:2vw}
aside small{color:#824326}
h2{font-size:2.68vw;letter-spacing:-.09vw}
aside p{font-size:1.1vw}
aside a{background:#183c37;color:white;text-decoration:none;padding:.75vw 1.25vw;border-radius:.38vw;justify-content:space-between;font-weight:600}
aside a::after{content:'→';font-size:1.4vw}
section{padding:1.4vw 0;border-top:1px solid #163b3838}
section h3{margin:.5vw 0;font:1.6vw Georgia}
footer{padding:18vw 0 45vw}
footer div,iframe{background:#e8e4d8;width:50vw;border:0;margin:1vw 0;padding:2vw;height:7vw;font-size:1.45vw;display:block}
</style>
<header><strong><i></i>Wayfinder</strong><nav><em>Journal</em><span>Places</span><span>Field guides</span><span>About</span></nav></header>
<main><article>
<small>Scotland &nbsp; / &nbsp; Island walks</small>
<h1>The quiet coast of <em>Skye</em></h1>
<p>On the western edge of Scotland, an old footpath follows the cliffs above a string of sheltered bays.</p>
<figure><i></i><i></i><i></i><i></i></figure>
<p>At first light, the sea is almost still. A single fishing boat slips past the headland as we lace our boots.</p>
</article><div>
<aside id="weekend-letter">
<small>The weekend letter</small><h2>Find your next<br>escape.</h2>
<p>A new walking route, a local story and a place to stay, every Saturday.</p>
<a id="join-list" href="/subscribe">Sign me up</a>
</aside>
<section id="route-updates"><small>Field notes</small><h3>Where to watch the sunset</h3></section>
<section id="trip-tip"><small>Travel tips</small><h3>Getting around without a car</h3></section>
</div></main>
<footer><div id="app-invite">Try our travel app</div><div id="membership-note">Join the walking club</div>
<iframe id="field-guide" title="Walking guide" srcdoc="Walking guide"></iframe>
<label>My route <input id="draft"></label></footer>
<script nonce="bG9jYWw=">
window.events=[]
for(const type of ['pointerdown','mousedown','click'])window.addEventListener(type,()=>events.push(type),true)
window.addEventListener('load',()=>{
  document.querySelector('iframe').contentDocument.addEventListener('click',()=>events.push('frame'))
})
</script>`

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/hidden-elements-'))
let app, page, site
const errors = []
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const state = () => page.evaluate(() => window.elysium.state())
const hits = () => app.evaluate(({ app }) => app.hits)
const dialog = (name) => page.getByRole('dialog', { name, exact: true })
const manager = () => dialog('Hidden elements')
const picker = () => page.getByRole('toolbar', { name: 'Element picker' })
const button = (name, area = picker()) => area.getByRole('button', { name, exact: true })
const gone = (area) => area.waitFor({ state: 'detached' })
const row = (host, selector) =>
  manager().locator('.hidden-site[data-host="' + host + '"] .hidden-rule[data-selector="' + selector + '"]')
const execute = (code, id = site) =>
  app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id).executeJavaScript(code), {
    id,
    code,
  })
const frame = () =>
  execute('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))')
const view = () =>
  app.evaluate(({ BrowserWindow }) => {
    const [view] = BrowserWindow.getAllWindows()[0].contentView.children
    if (view) return { id: view.webContents.id, bounds: view.getBounds() }
  })
async function until(description, read) {
  const end = Date.now() + 6000
  do {
    const found = await read()
    if (found) return found
    await delay(30)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + description)
}
async function size(width, height) {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [width, height],
  )
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
}
async function visit(url, target) {
  await send({ type: 'navigate', value: url, target })
  await until(url, async () => {
    const s = await state()
    return (
      !s.panel &&
      s.tabs.some(
        (t) =>
          t.id === s.active &&
          t.url === url &&
          !t.loading &&
          !t.error &&
          t.title === (url === coast ? 'The quiet coast of Skye' : 'Highland railway guide'),
      )
    )
  })
  site = (await view()).id
  await frame()
}
async function fit(area) {
  const clipped = await area.evaluate((element) =>
    [element, ...element.querySelectorAll('button:enabled')]
      .filter((el) => {
        const rect = el.getBoundingClientRect()
        return (
          rect.left < 0 ||
          rect.right > innerWidth + 1 ||
          el.scrollWidth > el.clientWidth + 1 ||
          (el === element && (rect.bottom > innerHeight + 1 || rect.top < 0))
        )
      })
      .map((el) => el.ariaLabel || el.textContent),
  )
  assert.deepEqual(clipped, [])
  const aligned = await area.locator('.hidden-rule').evaluateAll((rows) =>
    rows.every((row) => {
      const center = (el) => {
        const box = el.getBoundingClientRect()
        return box.y + box.height / 2
      }
      return Math.abs(center(row.querySelector('code')) - center(row.querySelector('.hidden-toggle'))) < 1
    }),
  )
  assert.ok(aligned, 'Selector and pause button should share a center line')
}
async function liveShot() {
  await page.mouse.move(800, 16)
  await frame()
  const native = await view()
  assert.equal(native.id, site)
  const bar = await picker().boundingBox()
  assert.equal(bar.y + bar.height, native.bounds.y)
  // Native views are separate Chromium surfaces. Capture both at the
  // same scale and use the exact bounds Elysium assigned to the live view.
  const png = await app.evaluate(async ({ BrowserWindow, nativeImage }) => {
    const win = BrowserWindow.getAllWindows()[0]
    const [page] = win.contentView.children
    const outer = await win.capturePage()
    const content = await page.webContents.capturePage()
    const { x, y, width, height } = page.getBounds()
    const size = outer.getSize()
    if (
      content.getSize().width !== width ||
      content.getSize().height !== height ||
      size.height !== y + height
    )
      throw Error('Native page bounds changed')
    const shell = outer.toBitmap(),
      site = content.toBitmap()
    for (let i = 0; i < height; i++)
      site.copy(shell, ((y + i) * size.width + x) * 4, i * width * 4, (i + 1) * width * 4)
    return nativeImage.createFromBitmap(shell, size).toPNG().toString('base64')
  })
  await writeFile('.tmp/picker.png', Buffer.from(png, 'base64'))
}
async function shot(name = '') {
  if (name !== '-failure') await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.mouse.move(455, 8)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({
    path: '.tmp/hidden-elements' + name + '.png',
    caret: 'hide',
    animations: 'disabled',
  })
}

async function shield(name) {
  await page.getByTitle('Ad blocker', { exact: true }).click()
  await button(name, dialog('Ad blocker')).click()
}
async function start() {
  await shield('Hide an element')
  await picker().waitFor()
  await until('crosshair', () =>
    execute("getComputedStyle(document.elementFromPoint(10,10)).cursor==='crosshair'"),
  )
  assert.equal((await view()).id, site)
}
async function clickSite(selector, scroll = false, picking = true) {
  if (scroll) {
    await execute('document.querySelector(' + JSON.stringify(selector) + ').scrollIntoView({block:"center"})')
    await frame()
    assert.ok(await execute('scrollY>0'))
  }
  await frame()
  const point = await execute(`(()=>{
    const node=document.querySelector(${JSON.stringify(selector)})
    const box=node.getBoundingClientRect()
    return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+(node.matches('section')?6:box.height/2))}
  })()`)
  assert.equal(
    await execute(
      'getComputedStyle(document.elementFromPoint(' + point.x + ',' + point.y + ')).cursor==="crosshair"',
    ),
    picking,
  )
  await app.evaluate(
    ({ webContents, BrowserWindow }, { id, point }) => {
      BrowserWindow.getAllWindows()[0].focus()
      const wc = webContents.fromId(id)
      wc.focus()
      wc.sendInputEvent({ type: 'mouseMove', ...point })
    },
    { id: site, point },
  )
  await frame()
  await app.evaluate(
    ({ webContents }, { id, point }) => {
      const wc = webContents.fromId(id)
      for (const type of ['mouseDown', 'mouseUp'])
        wc.sendInputEvent({ type, button: 'left', clickCount: 1, ...point })
    },
    { id: site, point },
  )
}
async function pick(selector, scroll = false) {
  await clickSite(selector, scroll)
  await selected(selector)
  assert.deepEqual(await execute('window.events'), [])
}
async function selected(selector) {
  await until('selected ' + selector, async () => {
    const p = (await state()).picker
    if (p?.error) assert.fail(p.error)
    return p && !p.busy && p.options[p.index]?.selector === selector && p.options[p.index]?.matches === 1
  })
}
async function hidden(selector, value, id = site) {
  await until(
    selector + ' hidden=' + value,
    async () =>
      (await execute(
        'getComputedStyle(document.querySelector(' + JSON.stringify(selector) + ')).display==="none"',
        id,
      )) === value,
  )
}
async function save(selector) {
  await button('Hide element').click()
  await gone(picker())
  await hidden(selector, true)
  assert.equal((await view()).id, site)
}
async function closeManager() {
  await button('Close hidden elements', manager()).click()
  await gone(manager())
}

try {
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await size(1280, 820)
  await app.evaluate(({ app, session, BrowserWindow }, source) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.hits = []
    session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
      if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
      app.hits.push(url)
      const body =
        new URL(url).hostname === 'northbound.test'
          ? source
              .replace('The quiet coast of Skye', 'Highland railway guide')
              .replace('Wayfinder', 'Northbound')
          : source
      return new Response(body, {
        headers: {
          'content-type': 'text/html;charset=utf-8',
          'cache-control': 'no-store',
          'content-security-policy':
            "default-src 'none'; script-src 'nonce-bG9jYWw='; style-src 'nonce-bG9jYWw='; frame-src 'self'",
        },
      })
    })
  }, article)

  await visit(trains)
  const other = site
  await clickSite('iframe#field-guide', true, false)
  await until('normal frame input', () => execute('events.includes("frame")'))
  await execute('window.events=[]')
  await start()
  await pick('iframe#field-guide', true)
  await button('Pick again').click()
  await until('selection cleared', async () => (await state()).picker?.options.length === 0)
  await pick('div#app-invite', true)
  await save('div#app-invite')
  await start()
  await pick('div#membership-note', true)
  await save('div#membership-note')
  assert.deepEqual(await execute('window.events'), [])
  assert.deepEqual(await hits(), [trains])
  console.log(
    'Picker worked under a restrictive page policy, intercepted a frame click and hid two blocks without reloading',
  )

  await visit(coast, 'new')
  await hidden('div#app-invite', false)
  await hidden('div#membership-note', false)
  await execute('draft.value="Keep these notes"')
  const baseline = await view()
  const letter = 'aside#weekend-letter'
  const link = 'a#join-list'
  await start()
  await pick(link)
  await button('Select parent').click()
  await selected(letter)
  await button('Select child').click()
  await selected(link)
  await button('Select parent').click()
  await selected(letter)
  await fit(picker())
  assert.deepEqual(await view(), baseline)
  await liveShot()
  await button('Preview').click()
  await hidden(letter, true)
  await hidden('article', false)
  await button('Select child').click()
  await selected(link)
  await hidden(letter, false)
  await until('crosshair after leaving preview', () =>
    execute("getComputedStyle(document.elementFromPoint(10,10)).cursor==='crosshair'"),
  )
  await button('Select parent').click()
  await selected(letter)
  await button('Preview').click()
  await hidden(letter, true)
  await button('Preview').click()
  await hidden(letter, false)
  await button('Preview').click()
  await hidden(letter, true)
  await button('Cancel').click()
  await gone(picker())
  await hidden(letter, false)
  assert.deepEqual(await view(), baseline)
  assert.deepEqual(await execute('[window.events,draft.value,scrollY]'), [[], 'Keep these notes', 0])
  console.log(
    'Selected link, parent and child without navigation or page events. Preview and Cancel preserved the tab',
  )

  await size(800, 540)
  await start()
  await pick(link)
  await button('Select parent').click()
  await selected(letter)
  await fit(picker())
  await button('Preview').click()
  await hidden(letter, true)
  await save(letter)
  await size(1280, 820)
  for (const item of ['section#route-updates', 'section#trip-tip']) {
    await start()
    await pick(item)
    await save(item)
  }
  await hidden(letter, true)
  await hidden('article', false)
  assert.deepEqual(await execute('window.events'), [])
  assert.deepEqual(await hits(), [trains, coast])
  console.log('Compact picker, saving from preview and same IDs on two hosts passed')

  await shield('Hidden elements')
  await manager().waitFor()
  const rows = manager().locator('.hidden-rule')
  const search = manager().getByLabel('Search hidden elements', { exact: true })
  const host = new URL(coast).hostname
  const alternate = new URL(trains).hostname
  const active = row(host, letter)
  const remote = row(alternate, 'div#app-invite')
  await remote.waitFor()
  assert.equal(await rows.count(), 5)
  await fit(manager())
  await button('This site', manager()).click()
  assert.equal(await rows.count(), 3)
  await button('All sites', manager()).click()
  await page.keyboard.press('Control+f')
  await until('search field focus', () => search.evaluate((el) => document.activeElement === el))
  await search.fill('WEEKEND')
  assert.equal(await rows.count(), 1)
  await active.waitFor()
  await search.press('Escape')
  assert.equal(await rows.count(), 5)
  await search.fill('northbound.test')
  assert.equal(await rows.count(), 2)
  await search.fill('')
  await button('Pause', remote).click()
  await button('Resume', remote).waitFor()
  await hidden('div#app-invite', false, other)
  await shot()
  await button('Resume', remote).click()
  await hidden('div#app-invite', true, other)
  await button('Pause', active).click()
  await hidden(letter, false)
  await button('Resume', active).click()
  await hidden(letter, true)
  console.log('Current site, all sites, selector search and toggling a rule in a background tab passed')

  await size(800, 540)
  await fit(manager())
  await shot('-small')
  await button('Remove', active).click()
  await gone(active)
  await hidden(letter, false)
  const undo = button('Undo', manager())
  await undo.focus()
  await page.keyboard.press('Control+z')
  await active.waitFor()
  await hidden(letter, true)
  const clear = button('Remove all for ' + host, manager())
  const confirm = dialog('Remove rules for ' + host + '?')
  await clear.click()
  await button('Cancel', confirm).click()
  await gone(confirm)
  assert.equal(await rows.count(), 5)
  await clear.click()
  await button('Remove all', confirm).click()
  await gone(confirm)
  await gone(active)
  assert.equal(await rows.count(), 2)
  await hidden(letter, false)
  await hidden('section#route-updates', false)
  await hidden('div#app-invite', true, other)
  await undo.click()
  await active.waitFor()
  assert.equal(await rows.count(), 5)
  await closeManager()
  await hidden(letter, true)
  await hidden('section#route-updates', true)
  assert.deepEqual(await execute('[window.events,draft.value]'), [[], 'Keep these notes'])
  await clickSite('h1', false, false)
  await until('normal clicks restored', () => execute('events.includes("click")'))
  assert.deepEqual(await hits(), [trains, coast])
  assert.deepEqual(errors, [])
  console.log('Compact manager, removing one rule, confirmed site removal and both forms of undo passed')
} catch (error) {
  if (page && !page.isClosed()) {
    await shot('-failure').catch(() => {})
    console.error((await page.locator('body').innerText()).slice(-800), (await state()).picker, errors)
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
