import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/memory-idle-'))
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const edit = (request) => page.evaluate((request) => window.elysium.memory('personal', request), request)
const show = () => send({ type: 'panel', panel: 'memory' })
const row = async (id) => (await state()).memory.find((entry) => entry.id === id)
const base = 'https://idle.test/'
async function until(description, check) {
  const end = Date.now() + 6500
  do {
    const value = await check()
    if (value) return value
    await delay(30)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + description)
}
async function visit(name, target = 'new') {
  const url = base + name
  await send({ type: 'navigate', value: url, target })
  const native = await until('native page ' + name, () =>
    app.evaluate(
      ({ webContents }, url) =>
        webContents.getAllWebContents().find((wc) => wc.getURL() === url && !wc.isLoading())?.id,
      url,
    ),
  )
  return { native, id: (await state()).active }
}
function run(site, code) {
  return app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id).executeJavaScript(code), {
    id: site.native,
    code,
  })
}
function exists(site) {
  return app.evaluate(({ webContents }, id) => !!webContents.fromId(id), site.native)
}
// Advance only this disposable app's wall clock, triggering the same sweep used on system resume.
async function advance(minutes) {
  await app.evaluate(({ app, powerMonitor }, minutes) => {
    app.clock += minutes * 60_000
    powerMonitor.emit('resume')
  }, minutes)
  await delay(150)
}

try {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, BrowserWindow, session }) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.clock = Date.now()
    Date.now = () => app.clock
    session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
      const name = new URL(url).pathname.slice(1)
      if (name === 'favicon.ico') return new Response(null, { status: 204 })
      const media = `<video muted playsinline></video><script>
      const video=document.querySelector('video')
      const canvas=document.createElement('canvas'), brush=canvas.getContext('2d')
      video.srcObject=canvas.captureStream(10)
      setInterval(()=>brush.fillRect(0,0,50,50),100)
      video.play()
      </script>`
      const guarded = `<button style="width:300px;height:120px">Start</button><script>
      document.querySelector('button').onclick=()=>{
        window.started=true
        window.addEventListener('beforeunload',event=>{
          window.attempt=true
          event.preventDefault()
          event.returnValue=true
        })
      }
      </script>`
      const body = name === 'media' ? media : name === 'editor' ? guarded : '<h1>Reading</h1>'
      return new Response('<!doctype html><title>' + name + '</title>' + body, {
        headers: { 'Content-Type': 'text/html' },
      })
    })
  })

  const editor = await visit('editor', 'current')
  await run(
    editor,
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
  )
  await app.evaluate(({ webContents }, id) => {
    const wc = webContents.fromId(id)
    wc.focus()
    wc.sendInputEvent({ type: 'mouseMove', x: 45, y: 40 })
    for (const type of ['mouseDown', 'mouseUp'])
      wc.sendInputEvent({ type, x: 45, y: 40, button: 'left', clickCount: 1 })
  }, editor.native)
  await until('editor activation', () =>
    run(editor, 'window.started && navigator.userActivation.hasBeenActive'),
  )
  const media = await visit('media')
  await until('muted playback', () => run(media, '!video.paused && video.readyState >= 2'))
  const article = await visit('article')
  const kept = await visit('kept')
  const foreground = await visit('current')
  assert.ok((await edit({ type: 'timer', minutes: 15 })).error)
  await show()
  assert.ok((await edit({ type: 'timer', minutes: 1 })).error)
  await edit({ type: 'keep', id: kept.id, value: true })
  await advance(120)
  for (const tab of [article, editor, media, kept, foreground]) assert.ok(await exists(tab))
  assert.equal((await row(media.id)).status, 'playing')
  assert.equal((await row(article.id)).idleMinutes, 120)
  assert.equal((await row(kept.id)).status, 'kept')
  assert.equal((await row(foreground.id)).status, 'current')
  assert.equal((await row(editor.id)).status, 'ready')

  await send({ type: 'select', id: article.id })
  await send({ type: 'select', id: foreground.id })
  await show()
  assert.equal((await edit({ type: 'timer', minutes: 15 })).error, undefined)
  await advance(14)
  assert.equal((await row(article.id)).idleMinutes, 14)
  assert.ok(await exists(article))
  await until('page refusal', () => run(editor, 'window.attempt'))
  await until('protected editor', async () => (await row(editor.id)).status === 'edited')
  await advance(1)
  await until('idle article release', async () => !(await exists(article)))
  assert.equal((await row(article.id)).status, 'sleeping')
  for (const tab of [editor, media, kept, foreground]) assert.ok(await exists(tab))
  console.log('Default off, exact idle threshold, muted playback and beforeunload protection passed')

  await run(media, 'video.pause()')
  await until('media idle', async () => (await row(media.id)).status === 'ready')
  await edit({ type: 'keep', id: kept.id, value: false })
  await advance(14)
  assert.ok(await exists(media))
  assert.ok(await exists(kept))
  await send({ type: 'panel', panel: 'spaces' })
  await send({ type: 'editSpace', name: 'Study', icon: 'Code', theme: 'Ocean' })
  await page.locator('.home').waitFor()
  assert.notEqual((await state()).space, 'personal')
  const study = await visit('study')
  await visit('notes')
  await advance(1)
  for (const tab of [kept, media]) await until('inactive Space timer', async () => !(await exists(tab)))
  await advance(120)
  for (const tab of [editor, foreground, study]) assert.ok(await exists(tab))
  await send({ type: 'chooseSpace', space: 'personal' })
  await show()
  assert.equal((await row(kept.id)).status, 'sleeping')
  assert.equal((await row(editor.id)).status, 'edited')
  assert.equal((await row(foreground.id)).status, 'current')
  assert.deepEqual(errors, [])
  console.log(
    'Protection resets the timer, inactive Spaces honor their own timers and keep their current tab',
  )
} catch (error) {
  if (page && !page.isClosed()) console.error((await state()).memory, errors)
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
