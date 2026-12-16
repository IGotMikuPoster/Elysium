import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

// Each fixture creates its own seekable WAV from silent 16-bit PCM samples.
// The players stay muted even when the test unmutes the tab.
function fixture(title, host, kind, label, seconds, start) {
  const rate = 8000
  const size = seconds * rate * 2
  const header = Buffer.alloc(44)
  header.write('RIFF')
  header.writeUInt32LE(size + 36, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(size, 40)
  const html = `<!doctype html><title>${title}</title><style>body{background:#121721}</style>
    <${kind} controls preload="auto" muted playsinline aria-label="${label}"></${kind}>
    <script>
      const player = document.querySelector('${kind}')
      player.addEventListener('loadedmetadata', () => {player.currentTime = ${start}})
      player.src = URL.createObjectURL(new Blob(
        [new Uint8Array([${[...header]}]), new Uint8Array(${size})], {type:'audio/wav'}
      ))
    </script>`
  return { title, url: 'https://' + host + '.test/', label, html, seconds, start }
}
const travel = fixture('Travel Journal', 'waypoint', 'video', 'Kyoto in spring', 175, 42)
const studio = fixture('Studio Sessions', 'studio', 'audio', 'Rain on the rooftop', 204, 129)
const coast = fixture('Field Notes', 'drift', 'video', 'Walking the Oregon coast', 284, 87)
const radio = fixture('Late Night Radio', 'nightwave', 'audio', 'Midnight in Kyoto', 222, 91)
const sites = [travel, studio, coast, radio]

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/media-'))
const errors = []
let app, page
const send = (command) => page.evaluate((command) => window.elysium.send(command), command)
const state = () => page.evaluate(() => window.elysium.state())
const panel = () => page.getByRole('dialog', { name: 'Media controls', exact: true })
const button = (name) => panel().getByRole('button', { name, exact: true })
const row = (site) => button('Select ' + site.label)
const seek = () => panel().getByLabel('Seek', { exact: true })
// Native changes can arrive before the panel has rendered the corresponding reply.
const controlsReady = () =>
  page.waitForFunction(() => {
    const play = document.querySelector('.media-play')
    return play && !play.disabled && play.getAttribute('aria-disabled') !== 'true'
  })
const visits = () => app.evaluate(({ app }) => app.visits)
const playback = (site) =>
  app.evaluate(async ({ webContents }, id) => {
    const wc = webContents.fromId(id)
    const player = await wc.executeJavaScript(`({
      muted:player.muted, paused:player.paused, time:player.currentTime, ended:player.ended,
      rate:player.playbackRate, duration:player.duration, seeking:player.seeking,
      seekable:player.seekable.length, ready:player.readyState,
    })`)
    return { ...player, tabMuted: wc.isAudioMuted() }
  }, site.native)

async function until(site, description, matches) {
  const end = Date.now() + 6500
  let latest
  do {
    latest = await playback(site)
    if (matches(latest)) return latest
    await delay(30)
  } while (Date.now() < end)
  assert.fail(site.label + ' waiting for ' + description + ' got ' + JSON.stringify(latest))
}

async function shortcut(keyCode, modifiers) {
  await app.evaluate(
    ({ webContents }, { keyCode, modifiers }) => {
      const wc = webContents.getFocusedWebContents()
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers })
    },
    { keyCode, modifiers },
  )
}

async function open() {
  app = await launch(profile, {
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1'],
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ app, session, BrowserWindow }, sites) => {
    BrowserWindow.getAllWindows()[0].focus()
    app.visits = []
    session.fromPartition('persist:sites').protocol.handle('https', ({ url }) => {
      if (new URL(url).pathname === '/favicon.ico') return new Response(null, { status: 204 })
      app.visits.push(url)
      const site = sites.find((item) => item.url === url)
      if (!site) return new Response(null, { status: 404 })
      return new Response(site.html, {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      })
    })
  }, sites)
  for (const site of sites) {
    await page.evaluate((cmd) => window.elysium.send(cmd), {
      type: 'navigate',
      value: site.url,
      target: site === sites[0] ? undefined : 'new',
    })
    await page.locator('.tab.selected').getByTitle(site.title, { exact: true }).waitFor()
    await page.locator('.tab.selected .spin').waitFor({ state: 'detached' })
    site.tab = (await state()).active
    site.native = await app.evaluate(
      ({ webContents }, url) => webContents.getAllWebContents().find((wc) => wc.getURL() === url).id,
      site.url,
    )
    await until(
      site,
      'silent player ready',
      (p) =>
        p.ready >= 2 &&
        p.muted &&
        p.paused &&
        p.duration === site.seconds &&
        p.seekable &&
        !p.seeking &&
        Math.abs(p.time - site.start) < 0.1,
    )
  }
  await app.evaluate(async ({ webContents }, id) => {
    const wc = webContents.fromId(id)
    wc.focus()
    await wc.executeJavaScript('player.play()', true)
  }, radio.native)
  await until(radio, 'playing', (p) => !p.paused && p.time > radio.start)
  await shortcut('I', ['control', 'shift'])
  await panel().waitFor()
  for (const site of sites) await row(site).waitFor()
  await row(radio).click()
  await button('Pause').waitFor()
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
  await page.mouse.move(8, 102)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/' + name + '.png', animations: 'disabled', caret: 'hide' })
  const clipped = await panel().evaluate((el) => {
    const bounds = el.getBoundingClientRect()
    const issues = []
    if (bounds.left < 0 || bounds.top < 0 || bounds.right > innerWidth || bounds.bottom > innerHeight)
      issues.push('Dialog')
    for (const control of el.querySelectorAll('button, input, select')) {
      const box = control.getBoundingClientRect()
      if (box.width && (box.left < bounds.left - 1 || box.right > bounds.right + 1))
        issues.push(control.outerHTML.slice(0, 120))
    }
    return issues
  })
  assert.deepEqual(clipped, [])
}

try {
  await open()
  await shot('media', 1280, 886)
  await shot('media-small', 800, 540)
  await button('Pause').click()
  const paused = await until(radio, 'pause', (p) => p.paused)
  await button('Forward 10 seconds').click()
  await until(radio, 'forward', (p) => !p.seeking && Math.abs(p.time - paused.time - 10) < 0.25)
  await button('Back 10 seconds').click()
  await until(radio, 'back', (p) => !p.seeking && Math.abs(p.time - paused.time) < 0.25)
  // Hold a real drag through a polling cycle. The position is a preview until release.
  await page.waitForFunction((time) => {
    const slider = document.querySelector('[aria-label="Seek"]')
    return !slider.disabled && Math.abs(slider.valueAsNumber - time) < 0.25
  }, paused.time)
  const box = await seek().boundingBox()
  const move = (ratio) => page.mouse.move(box.x + box.width * ratio, box.y + box.height / 2, { steps: 5 })
  await move(paused.time / radio.seconds)
  await page.mouse.down()
  await move(0.25)
  await delay(1400)
  assert.ok(Math.abs(Number(await seek().inputValue()) / radio.seconds - 0.25) < 0.03)
  assert.ok(Math.abs((await playback(radio)).time - paused.time) < 0.25)
  await move(0.7)
  await page.mouse.up()
  await until(radio, 'timeline', (p) => !p.seeking && Math.abs(p.time / radio.seconds - 0.7) < 0.03)
  await panel().getByLabel('Playback speed', { exact: true }).selectOption('1.5')
  await until(radio, 'speed', (p) => p.rate === 1.5)
  await controlsReady()
  const position = Number(await seek().inputValue())
  await seek().press('ArrowLeft')
  await until(radio, 'one step back', (p) => !p.seeking && Math.abs(p.time - position + 0.1) < 0.02)
  await controlsReady()
  assert.equal(
    await seek().evaluate((el) => document.activeElement === el),
    true,
    'Slider lost focus after keyboard seek',
  )
  await button('Mute tab').click()
  await until(radio, 'muted tab', (p) => p.tabMuted && p.muted)
  await button('Unmute tab').click()
  await until(radio, 'unmuted tab', (p) => !p.tabMuted && p.muted)
  await button('Play').click()
  await until(radio, 'resumed', (p) => !p.paused && p.rate === 1.5)
  await button('Pause').waitFor()
  await seek().press('End')
  await until(radio, 'end', (p) => p.ended)
  await button('Replay').click()
  await until(radio, 'replay', (p) => !p.paused && p.time < 8)
  console.log(
    'Keyboard launch, compact player, pause, skip, timeline, speed, independent tab mute and replay passed',
  )

  await row(travel).click()
  const featured = panel().locator('.media-player')
  await featured.press('ArrowRight')
  await until(travel, 'keyboard seek', (p) => Math.abs(p.time - travel.start - 10) < 0.25)
  await controlsReady()
  await featured.press('Space')
  await until(travel, 'keyboard play', (p) => !p.paused)
  await row(studio).click()
  await button('Play').click()
  await until(studio, 'background playback', (p) => !p.paused)
  assert.equal((await state()).active, radio.tab)
  await shortcut('F', ['control'])
  const search = panel().getByLabel('Find media', { exact: true })
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Find media')
  await page.keyboard.insertText('KYOTO')
  await row(studio).waitFor({ state: 'hidden' })
  assert.equal(await panel().locator('.media-row').count(), 2)
  await button('Pause all').click()
  for (const site of [radio, travel]) await until(site, 'pause matching', (p) => p.paused)
  assert.equal((await playback(studio)).paused, false)
  assert.equal((await playback(coast)).time, coast.start)
  await search.press('Escape')
  await row(studio).waitFor()
  await button('Refresh media').click()
  await button('Pause all').click()
  await until(studio, 'pause remaining', (p) => p.paused)
  await row(travel).click()
  await button('Go to tab').click()
  await panel().waitFor({ state: 'hidden' })
  await page.locator('.tab.selected').getByTitle(travel.title, { exact: true }).waitFor()
  assert.equal((await state()).active, travel.tab)
  assert.deepEqual(
    await visits(),
    sites.map((site) => site.url),
  )
  assert.deepEqual(errors, [])
  console.log(
    'Queued audio and video, keyboard controls, filtered pause, refresh and tab jump without reloading passed',
  )
  await send({ type: 'panel', panel: 'spaces' })
  await send({ type: 'editSpace', id: 'personal', name: 'Personal', icon: 'Orbit', theme: 'Pearl' })
  await send({ type: 'split', id: radio.tab })
  const pair = (await state()).split
  assert.ok(pair)
  await app.evaluate(
    ({ webContents }, id) =>
      webContents.fromId(id).executeJavaScript(`
   player.setAttribute('aria-label','A very long video title '+ 'abcdefghijklmnopqrstuvwxyz'.repeat(4))
   const more=[]
   for(let i=0;i<14;i++){
     const item=document.createElement('audio')
     item.muted=true
     item.setAttribute('aria-label','Field recording '+(i+1))
     const ready =new Promise(resolve=>item.addEventListener('loadedmetadata',()=>resolve(true)))
     more.push(ready)
     item.src=player.src
     document.body.append(item)
   }
   Promise.all(more)
 `),
    travel.native,
  )
  await send({ type: 'panel', panel: 'commands' })
  const input = page.getByLabel('Search commands and pages')
  await input.fill('Media controls')
  await input.press('Enter')
  await panel().waitFor()
  await panel()
    .getByRole('button', { name: /Select A very long/ })
    .click()
  assert.equal(await panel().locator('.media-row').count(), 15)
  await panel().getByText('Showing a selection of loaded players.').waitFor()
  await shot('media-extra', 800, 540)
  await button('Play').click()
  await until(travel, 'travel play', (v) => !v.paused)
  await button('Go to tab').click()
  await panel().waitFor({ state: 'hidden' })
  await page.locator('.tab.selected').getByTitle(travel.title, { exact: true }).waitFor()
  assert.deepEqual((await state()).split, pair)
  assert.equal((await state()).prefs.theme, 'Pearl')
  assert.deepEqual(
    await visits(),
    sites.map((site) => site.url),
  )
  console.log(
    'Light theme, command palette, long video titles, 15 players including a capped tab, restored split and preserved pages passed',
  )

  assert.deepEqual(errors, [])
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1500), errors)
    await page.screenshot({ path: '.tmp/media-failure.png' }).catch(() => {})
  }
  throw error
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
