import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/page-fullscreen-'))
const player = 'https://player.test/watch?episode=12'
const other = 'https://stage.test/second'
const destination = 'https://program.test/listings'
const embedded = 'https://stream.test/frame'
const incognito = 'https://cinema.test/private'
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (command) => page.evaluate((command) => window.elysium.send(command), command)
const bar = () => page.locator('.fullscreen-bar')

// A local muted video receives solid-color frames without fetching media or using devices.
const fixture = `<!doctype html>
  <title>Screening room</title>
  <style>body{margin:100px 40px}button,a{display:inline-block;padding:16px}section{padding:80px}video{display:block;width:220px;height:120px}</style>
  <button id="watch">Expand video</button>
  <button id="expand">Expand program</button>
  <video id="film" playsinline muted></video>
  <section id="stage"><a id="next" href="${destination}">View program</a>
    <button id="enlarge">Expand detail</button><article id="detail">Detail</article>
  </section>
  <script>
    const film=document.getElementById('film')
    const canvas=document.createElement('canvas')
    const brush=canvas.getContext('2d')
    film.srcObject=canvas.captureStream(10)
    setInterval(()=>brush.fillRect(0,0,canvas.width,canvas.height),100)
    film.play().catch(error=>window.failure=error.message)
    function listen(button,id) {
      document.getElementById(button).onclick=event=>{
        window.activated=event.isTrusted && navigator.userActivation.isActive
        document.getElementById(id).requestFullscreen().catch(error=>window.failure=error.message)
      }
    }
    listen('watch','film')
    listen('expand','stage')
    listen('enlarge','detail')
    addEventListener('keydown',event=>{
      if(event.key==='F11'||event.key==='Escape'){
        event.preventDefault()
        event.stopPropagation()
      }
    })
    if(location.pathname==='/watch')document.body.requestFullscreen().then(
      ()=>window.automatic='entered',()=>window.automatic='denied')
  </script>`

async function waitFor(description, observe, match) {
  const end = Date.now() + 7000
  let value
  do {
    value = await observe()
    if (match(value)) return value
    await delay(25)
  } while (Date.now() < end)
  assert.fail(description + ' timed out. Last observation ' + JSON.stringify(value))
}

async function loaded(url) {
  return waitFor(
    'Player document ' + url,
    () =>
      app.evaluate(({ webContents }, url) => {
        const site = webContents.getAllWebContents().find((wc) => wc.getURL() === url)
        if (site && !site.isLoading()) return site.id
      }, url),
    Number.isInteger,
  )
}

async function inspect(id) {
  const native = await app.evaluate(async ({ BrowserWindow, webContents }, id) => {
    const win = BrowserWindow.getAllWindows()[0]
    const wc = webContents.fromId(id)
    const documentState = await wc.executeJavaScript(`(() => {
      const video = document.querySelector('video')
      return {
        element: document.fullscreenElement?.id ?? null,
        playing: video && !video.paused && video.readyState >= 2,
        automatic: window.automatic,
        activated: window.activated,
        failure: window.failure,
      }
    })()`)
    return { window: win.isFullScreen(), focused: wc.isFocused(), url: wc.getURL(), ...documentState }
  }, id)
  assert.ok(!native.failure, native.failure)
  const { fullscreen } = await state()
  return { ...native, fullscreen }
}

async function verify(id, kind = null, element = null) {
  const seen = await waitFor(
    'Window, shell and document fullscreen state',
    () => inspect(id),
    (data) =>
      data.element === element &&
      data.window === !!kind &&
      (kind ? data.focused && data.fullscreen?.kind === kind : data.fullscreen === null),
  )
  const origin = new URL(element === 'embed' ? embedded : seen.url).origin
  if (kind) assert.equal(seen.fullscreen.origin, origin)
  if (element) {
    if (element !== 'embed') assert.equal(seen.activated, true)
    assert.equal(seen.fullscreen.bar, true)
    await bar().waitFor()
    assert.equal(await bar().locator('.fullscreen-origin').textContent(), origin)
    const { bounds, expected } = await app.evaluate(async ({ BrowserWindow, webContents }, id) => {
      const bounds = await webContents.fromId(id).executeJavaScript(`new Promise(resolve =>
        requestAnimationFrame(() => {
          const {x,y,width,height} = document.fullscreenElement.getBoundingClientRect()
          resolve([x,y,width,height])
        }))`)
      return { bounds, expected: [0, 0, ...BrowserWindow.getAllWindows()[0].getContentSize()] }
    }, id)
    assert.deepEqual(bounds, expected)
  }
  if (!kind) await bar().waitFor({ state: 'hidden' })
  return seen
}

// Deliver top-level gestures through the site's real WebContents.
async function click(id, button) {
  await app.evaluate(
    async ({ webContents }, { id, button }) => {
      const wc = webContents.fromId(id)
      const point = await wc.executeJavaScript(`new Promise(resolve=>requestAnimationFrame(()=>{
      const rect=document.getElementById('${button}').getBoundingClientRect()
      resolve({x:Math.round(rect.left+10),y:Math.round(rect.top+10)})
    }))`)
      wc.sendInputEvent({ type: 'mouseMove', ...point })
      for (const type of ['mouseDown', 'mouseUp'])
        wc.sendInputEvent({ type, button: 'left', clickCount: 1, ...point })
    },
    { id, button },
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

async function enter(id, element = 'film') {
  await click(id, element === 'film' ? 'watch' : 'expand')
  const seen = await verify(id, 'page', element)
  if (element === 'film') assert.equal(seen.playing, true)
}

async function playerExit(id, kind = null) {
  await app.evaluate(
    ({ webContents }, id) => webContents.fromId(id).executeJavaScript('document.exitFullscreen()'),
    id,
  )
  await verify(id, kind)
}

try {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(
    ({ app, BrowserWindow, session }, { fixture, urls, embedded, destination }) => {
      BrowserWindow.getAllWindows()[0].focus()
      const listing = `<title>Program</title><iframe id="embed" allowfullscreen width="600" height="360" src="${embedded}"></iframe>`
      function intercept(partition) {
        partition.protocol.handle('https', ({ url }) =>
          urls.includes(url)
            ? new Response(url === destination ? listing : fixture, {
                headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
              })
            : new Response(null, { status: 404 }),
        )
      }
      intercept(session.fromPartition('persist:sites'))
      app.on('session-created', intercept)
    },
    { fixture, urls: [player, other, destination, incognito, embedded], embedded, destination },
  )

  await send({ type: 'navigate', value: player })
  const first = await loaded(player)
  const ready = await waitFor(
    'Muted playback and automatic request',
    () => inspect(first),
    (v) => v.playing && v.automatic,
  )
  assert.equal(ready.automatic, 'denied')
  await verify(first)
  await enter(first)
  await key('Escape')
  assert.equal((await verify(first)).playing, true)
  await enter(first, 'stage')
  await click(first, 'enlarge')
  await verify(first, 'page', 'detail')
  await key('Escape')
  await verify(first)
  await enter(first, 'stage')
  await playerExit(first)
  console.log('Automatic fullscreen denied, user video playback and document exit passed')

  await key('F11')
  await verify(first, 'browser')
  await enter(first)
  await playerExit(first, 'browser')
  await key('Escape')
  await verify(first)
  await enter(first, 'stage')
  await key('F11')
  await verify(first)
  console.log('Nested player exit preserved browser fullscreen, Escape and F11 returned control')

  await enter(first, 'stage')
  await key('H', ['control'])
  await page.getByRole('dialog', { name: 'History', exact: true }).waitFor()
  await verify(first)
  await send({ type: 'panel', panel: null })
  await send({ type: 'navigate', value: other, target: 'new' })
  const second = await loaded(other)
  await waitFor(
    'Second video playback',
    () => inspect(second),
    (v) => v.playing,
  )
  await enter(second)
  await key('Tab', ['control'])
  await verify(second)
  const after = await state()
  assert.equal(after.tabs.find((tab) => tab.id === after.active).url, player)
  await enter(first, 'stage')
  await click(first, 'next')
  assert.equal(await loaded(destination), first)
  await verify(first)
  console.log(
    'Opening History, switching tabs and navigating out of a fullscreen document restored the shell',
  )

  // Dispatch a simulated click within the cross-origin player frame itself.
  await app.evaluate(async ({ webContents }, id) => {
    const frame = webContents.fromId(id).mainFrame.frames[0]
    await frame.executeJavaScript('document.querySelector("#watch").click()', true)
  }, first)
  await verify(first, 'page', 'embed')
  const childElement = () =>
    app.evaluate(
      ({ webContents }, id) =>
        webContents.fromId(id).mainFrame.frames[0].executeJavaScript('document.fullscreenElement?.id??null'),
      first,
    )
  assert.equal(await childElement(), 'film')
  await key('Escape')
  await verify(first)
  await waitFor('Embedded player exit', childElement, (element) => element === null)
  console.log('An embedded video displayed the requesting frame origin and left fullscreen on Escape')

  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  await send({ type: 'navigate', value: incognito })
  const temporary = await loaded(incognito)
  await waitFor(
    'Private playback',
    () => inspect(temporary),
    (v) => v.playing,
  )
  await enter(temporary)
  assert.match(await bar().innerText(), /private/i)
  await key('Escape')
  await verify(temporary)
  await send({ type: 'endPrivate' })
  await verify(first)
  assert.equal((await state()).space, 'personal')
  assert.deepEqual(errors, [])
  console.log('Private video fullscreen and session teardown passed')
} finally {
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
