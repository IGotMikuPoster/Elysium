import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/media-lifecycle-'))
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (command) => page.evaluate((command) => window.elysium.send(command), command)
const panel = (panel) => send({ type: 'panel', panel })
const request = (id, cmd) => page.evaluate(({ id, cmd }) => window.elysium.media(id, cmd), { id, cmd })
const list = async (id) => (await request(id, { type: 'list' })).entries
const dialog = () => page.getByRole('dialog', { name: 'Media controls', exact: true })
const button = (name) => dialog().getByRole('button', { name, exact: true })
const visits = () => app.evaluate(({ app }) => app.visits)
const inspect = (site, code) =>
  app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id).executeJavaScript(code), {
    id: site.native,
    code,
  })
const absent = async (site) => app.evaluate(({ webContents }, id) => !webContents.fromId(id), site.native)
async function until(description, check) {
  const end = Date.now() + 7500
  do {
    const result = await check()
    if (result) return result
    await delay(35)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + description)
}
async function go(name, target = 'new') {
  const url = 'https://' + name.toLowerCase() + '.test/?page=hidden#day'
  await send({ type: 'navigate', value: url, target })
  await page.locator('.tab.selected').getByTitle(name, { exact: true }).waitFor()
  const native = await until('native ' + name, () =>
    app.evaluate(
      ({ webContents }, url) =>
        webContents.getAllWebContents().find((w) => w.getURL() === url && !w.isLoading())?.id,
      url,
    ),
  )
  const site = { tab: (await state()).active, native }
  await until('video metadata ' + name, () => inspect(site, 'window.ready===true'))
  return site
}
async function open() {
  await page.getByRole('button', { name: 'Media controls (Ctrl + Shift + I)', exact: true }).click()
  await dialog().waitFor()
  const id = (await state()).mediaId
  assert.ok(id)
  return id
}
async function space(id) {
  await send({ type: 'chooseSpace', space: id })
  await until('Space ' + id, async () => (await state()).space === id)
}

// A muted, silent canvas stream needs no camera, microphone, disk file or network player.
const fixture = `<!doctype html><meta charset="utf-8"><style>body{background:#121721}</style>
<title>NAME</title><textarea>untouched</textarea>
<video muted playsinline aria-label="NAME live"></video>
<script>
window.video=document.querySelector('video')
window.replaceStream=async function(element){
  const c=document.createElement('canvas'),b=c.getContext('2d')
  b.fillStyle='#242944'
  const draw=()=>b.fillRect(0,0,c.width,c.height)
  element.srcObject=c.captureStream(10)
  const timer=setInterval(draw,100)
  draw()
  await element.play()
  clearInterval(timer)
}
replaceStream(video).then(()=>{
  if(['Sleeping','Archive'].includes(document.title))video.pause()
  window.ready=true
})
</script>`

try {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, session }, fixture) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.visits = []
    function serve(partition) {
      partition.protocol.handle('https', ({ url }) => {
        const site = new URL(url)
        if (site.pathname === '/favicon.ico') return new Response(null, { status: 204 })
        const name = site.hostname[0].toUpperCase() + site.hostname.split('.')[0].slice(1)
        app.visits.push(url)
        const extra = name === 'Studio' ? '<iframe src="https://embedded.test/"></iframe>' : ''
        return new Response(fixture.replaceAll('NAME', name) + extra, {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        })
      })
    }
    serve(session.fromPartition('persist:sites'))
    app.on('session-created', serve)
  }, fixture)
  const blank = await open()
  await dialog().getByText('No media found', { exact: true }).waitFor()
  assert.deepEqual(await list(blank), [])
  await panel('spaces')
  await send({ type: 'editSpace', name: 'Work', icon: 'Work', theme: 'Ocean' })
  await until('new Space', async () => (await state()).space !== 'personal')
  const work = (await state()).space
  const archive = await go('Archive', 'current')
  await space('personal')
  const sleeping = await go('Sleeping', 'current')
  const studio = await go('Studio')
  await inspect(studio, 'document.querySelector("textarea").value="kept draft"')
  await panel('memory')
  const target = await until('ready to sleep', async () =>
    (await state()).memory.find((row) => row.id === sleeping.tab && row.status === 'ready'),
  )
  const slept = await page.evaluate(
    ({ id, revision }) => window.elysium.memory('personal', { type: 'sleep', targets: [{ id, revision }] }),
    target,
  )
  assert.equal(slept.error, undefined)
  await until('released sleeping page', () => absent(sleeping))
  await panel(null)
  await until('embedded stream', async () => (await visits()).some((url) => url.includes('embedded.test')))
  const before = await visits()
  await page.locator('.media-trigger.playing').waitFor()
  const first = await open()
  assert.ok((await request(blank, { type: 'list' })).error)
  const items = await list(first)
  assert.equal(items.length, 2)
  assert.deepEqual(
    items.map((item) => item.label),
    ['Studio live', 'Archive live'],
  )
  assert.doesNotMatch(JSON.stringify(items), /hidden|Embedded|Sleeping|kept draft|#day/)
  const [live, other] = items
  assert.equal(live.tab, studio.tab)
  assert.equal(other.space, work)
  assert.equal(live.live, true)
  assert.equal(live.canSeek, false)
  assert.ok(await dialog().getByLabel('Seek', { exact: true }).isDisabled())
  assert.ok((await request(first, { type: 'seek', id: live.id, value: 10 })).error)
  assert.ok((await request(first, { type: 'rate', id: live.id, value: Infinity })).error)
  assert.ok((await request(first, { type: 'pauseAll', ids: [live.id, live.id] })).error)
  await button('This Space').click()
  await button('Select Archive live').waitFor({ state: 'hidden' })
  await button('All Spaces').click()
  await button('Select Archive live').click()
  await button('Mute tab').click()
  await button('Unmute tab').waitFor()
  assert.equal((await state()).space, 'personal')
  assert.equal(await inspect(studio, 'video.paused'), false)
  assert.ok(await absent(sleeping))
  await button('Go to tab').click()
  await dialog().waitFor({ state: 'hidden' })
  assert.equal((await state()).active, archive.tab)
  assert.equal((await state()).space, work)
  assert.equal((await state()).tabs.find((tab) => tab.id === archive.tab).muted, true)
  assert.deepEqual(await visits(), before)
  assert.ok((await request(first, { type: 'play', id: other.id })).error)
  console.log(
    'Live stream, dormant tab, embedded frame exclusion, cross-Space mute, scope and tab jump passed',
  )

  await app.evaluate(({ webContents, Menu }, id) => {
    const original = Menu.prototype.popup
    try {
      let context
      Menu.prototype.popup = function () {
        context = this
      }
      webContents
        .fromId(id)
        .emit('context-menu', {}, { linkURL: '', mediaType: 'video', srcURL: '', isEditable: false })
      context.items.find((item) => item.label === 'Media controls…').click()
    } finally {
      Menu.prototype.popup = original
    }
  }, archive.native)
  await dialog().getByRole('button', { name: 'Select Archive live', pressed: true }).waitFor()
  await dialog().getByLabel('Find media').fill('Studio')
  await dialog().getByLabel('Find media').press('Enter')
  await page.waitForFunction(() => document.activeElement?.classList.contains('media-player'))
  await button('Close media controls').click()
  await space('personal')
  await send({ type: 'home' })
  await page.locator('.home').waitFor()
  const second = await open()
  const retained = (await list(second)).find((item) => item.tab === studio.tab)
  assert.ok(retained)
  await request(second, { type: 'jump', id: retained.id })
  await dialog().waitFor({ state: 'hidden' })
  assert.equal(await inspect(studio, 'document.querySelector("textarea").value'), 'kept draft')
  assert.deepEqual(await visits(), before)
  const third = await open()
  const current = (await list(third)).find((item) => item.tab === studio.tab)
  await inspect(studio, 'replaceStream(video)')
  assert.ok((await request(third, { type: 'pause', id: current.id })).error)
  assert.equal(await inspect(studio, 'video.paused'), false)
  const refreshed = (await list(third)).find((item) => item.tab === studio.tab)
  assert.notEqual(current.id, refreshed.id)
  await inspect(studio, 'video.setAttribute("aria-label","Updated stream")')
  await button('Select Updated stream').waitFor()
  await inspect(studio, 'video.remove()')
  await button('Select Updated stream').waitFor({ state: 'hidden' })
  assert.ok((await request(third, { type: 'mute', id: refreshed.id })).error)
  await inspect(studio, 'document.body.append(video)')
  await button('Select Updated stream').waitFor()
  const restored = (await list(third)).find((item) => item.tab === studio.tab)
  assert.notEqual(restored.id, refreshed.id)
  await app.evaluate(({ webContents }, id) => webContents.fromId(id).reload(), studio.native)
  await until('new visit', async () => (await visits()).length > before.length)
  await until('reloaded stream', () =>
    inspect(studio, 'window.ready===true && video.getAttribute("aria-label")==="Studio live"').catch(
      () => false,
    ),
  )
  assert.ok((await request(third, { type: 'pause', id: restored.id })).error)
  assert.equal(await inspect(studio, 'video.paused'), false)
  console.log(
    'Home return, live draft, replaced sources, dynamic labels, removal and same-address reload passed',
  )

  const regular = (await list(third)).find((item) => item.tab === studio.tab)
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  assert.ok((await request(third, { type: 'pause', id: regular.id })).error)
  assert.equal((await state()).mediaPlaying, false)
  const secret = await go('Secluded', 'current')
  const privatePanel = await open()
  assert.equal(await button('All Spaces').count(), 0)
  const visible = await list(privatePanel)
  assert.deepEqual(
    visible.map((item) => item.label),
    ['Secluded live'],
  )
  assert.ok((await request(privatePanel, { type: 'mute', id: regular.id })).error)
  const privateID = visible[0].id
  await request(privatePanel, { type: 'pause', id: privateID })
  assert.equal(await inspect(secret, 'video.paused'), true)
  assert.equal(await inspect(studio, 'video.paused'), false)
  await space('personal')
  const normal = await open()
  assert.ok(!(await list(normal)).some((item) => item.tab === secret.tab))
  assert.ok((await request(normal, { type: 'play', id: privateID })).error)
  assert.ok((await request(privatePanel, { type: 'play', id: privateID })).error)
  await send({ type: 'private' })
  await until('return to Private', async () => (await state()).space === 'private')
  await open()
  await send({ type: 'endPrivate' })
  await until('Private disposed', () => absent(secret))
  assert.equal((await state()).mediaId, undefined)
  assert.equal((await state()).space, 'personal')
  assert.ok(await absent(sleeping))
  assert.deepEqual(errors, [])
  console.log('Private media isolation, toolbar state, stale requests and teardown passed')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1250), errors)
    await page.screenshot({ path: '.tmp/media-lifecycle-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
