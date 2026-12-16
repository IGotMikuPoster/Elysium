import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const folder = await mkdtemp(resolve('.tmp/wallpaper-life-'))
const profile = join(folder, 'profile')
const copies = join(profile, 'wallpapers')
const file = join(copies, 'personal.bin')
const source = join(folder, 'local.jpg')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const send = (cmd) => page.evaluate((cmd) => window.elysium.send(cmd), cmd)
const panel = (panel) => send({ type: 'panel', panel })
const request = (id, request) =>
  page.evaluate(({ id, request }) => window.elysium.wallpaper(id, request), { id, request })
const button = (name) => page.getByRole('button', { name, exact: true })
const editor = () => page.getByRole('dialog', { name: 'New tab background', exact: true })
async function until(description, condition) {
  const end = Date.now() + 6500
  do {
    if (await condition()) return
    await delay(25)
  } while (Date.now() < end)
  assert.fail('Timed out waiting for ' + description)
}
async function select(mode) {
  await app.evaluate(
    ({ dialog, app }, { mode, source }) => {
      dialog.showOpenDialog = async () => {
        if (mode === 'pending')
          await new Promise((resolve) => {
            app.finishSelection = resolve
          })
        return mode === 'cancel'
          ? { canceled: true, filePaths: [] }
          : { canceled: false, filePaths: [source] }
      }
    },
    { mode, source },
  )
}
async function open() {
  await panel('wallpaper')
  await editor().waitFor()
  await until('editor', async () => !(await state()).wallpaperLoading)
  const { wallpaperId } = await state()
  assert.ok(wallpaperId)
  return wallpaperId
}
async function swatch(type) {
  const data = await page.evaluate((type) => {
    const canvas = document.createElement('canvas')
    canvas.width = 240
    canvas.height = 120
    const context = canvas.getContext('2d')
    context.fillStyle = '#ff3399'
    context.fillRect(0, 0, 240, 120)
    return canvas.toDataURL(type).split(',')[1]
  }, type)
  await writeFile(source, Buffer.from(data, 'base64'))
}
async function choose(id) {
  const result = await request(id, { type: 'choose' })
  assert.ok(result.image, JSON.stringify(result))
  assert.deepEqual(Object.keys(result), ['image'])
  assert.equal(result.image.width, 240)
  assert.equal(result.image.height, 120)
  return result.image
}
async function loads(token) {
  // Use the shell protocol directly. A second <img> can reuse pixels already decoded by Blink.
  const result = await app.evaluate(async ({ session }, token) => {
    const response = await session.fromPartition('shell').fetch('elysium://shell/wallpaper/' + token)
    return {
      status: response.status,
      cache: response.headers.get('cache-control'),
      length: (await response.arrayBuffer()).byteLength,
    }
  }, token)
  assert.equal(result.cache, 'no-store')
  assert.equal(result.status, result.length ? 200 : 404)
  return result.status === 200
}
async function apply(id, image) {
  const { token, settings } = image
  assert.deepEqual(await request(id, { type: 'save', token, settings }), { saved: true })
  await page.locator('.home.has-wallpaper img').waitFor()
  assert.equal((await state()).wallpaper.token, token)
}
async function remove() {
  await button('Remove background').click()
  await button('Keep background').click()
  await editor().waitFor()
  await button('Remove background').click()
  await button('Remove background').click()
  await page.locator('.home:not(.has-wallpaper)').waitFor()
  assert.equal((await state()).wallpaper, undefined)
}
try {
  await mkdir(copies, { recursive: true })
  await writeFile(file, 'Damaged copy')
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.locator('.home').waitFor()
  await select('cancel')
  assert.equal((await state()).wallpaperUnavailable, true)
  const broken = await open()
  await editor().getByRole('alert').waitFor()
  assert.deepEqual(await request(broken, { type: 'choose' }), { cancelled: true })
  assert.equal(await readFile(file, 'utf8'), 'Damaged copy')
  await remove()
  assert.deepEqual(await readdir(copies), [])
  const first = await open()
  assert.ok((await request(broken, { type: 'remove' })).error)
  await select('file')
  await writeFile(source, 'This is not a JPEG.')
  await button('Choose image').click()
  await editor().getByRole('alert').waitFor()
  assert.ok(!(await editor().innerText()).includes(source))
  await writeFile(source, Buffer.alloc(16 * 1024 * 1024 + 1))
  assert.ok((await request(first, { type: 'choose' })).error)
  await swatch('image/jpeg')
  const preview = await choose(first)
  assert.equal(await loads(preview.token), true)
  await panel(null)
  assert.equal(await loads(preview.token), false)
  assert.deepEqual(await readdir(copies), [])
  console.log('Handled unreadable copies, cancel, invalid and oversized inputs and a discarded JPEG draft')

  const second = await open()
  const original = await choose(second)
  await apply(second, original)
  const disk = await readFile(file)
  const edit = await open()
  await swatch('image/webp')
  const replacement = await choose(edit)
  assert.equal(await loads(replacement.token), true)
  await panel(null)
  assert.equal(await loads(replacement.token), false)
  assert.deepEqual((await state()).wallpaper, original)
  await panel('themes')
  const applied = await page.evaluate(() =>
    window.elysium.themes('personal', { type: 'apply', theme: 'Graphite' }),
  )
  assert.ok(!applied.error)
  await panel(null)
  assert.equal((await state()).prefs.theme, 'Graphite')
  assert.deepEqual(await readFile(file), disk)

  const waiting = await open()
  await select('pending')
  const late = request(waiting, { type: 'choose' })
  await until('picker', () => app.evaluate(({ app }) => !!app.finishSelection))
  await send({ type: 'private' })
  await page.locator('.private-note').waitFor()
  await app.evaluate(({ app }) => app.finishSelection())
  assert.ok((await late).error)
  assert.equal((await state()).wallpaperId, undefined)
  assert.equal((await state()).wallpaper, undefined)
  assert.equal(await loads(original.token), false)
  await panel('wallpaper')
  assert.equal((await state()).panel, null)
  assert.ok((await request(waiting, { type: 'remove' })).error)
  await panel('themes')
  await page.getByRole('dialog', { name: 'Customize' }).waitFor()
  assert.equal(await button('New tab background').count(), 0)
  await send({ type: 'endPrivate' })
  await page.locator('.home.has-wallpaper').waitFor()
  assert.notEqual((await state()).wallpaper.token, original.token)
  assert.deepEqual(await readFile(file), disk)
  console.log('Checked color-only changes, a cancelled WebP replacement and a late file picker in Private')

  await panel('spaces')
  await send({ type: 'editSpace', name: 'Study', icon: 'Study', theme: 'Graphite' })
  await page.locator('.home:not(.has-wallpaper)').waitFor()
  const study = (await state()).space
  assert.notEqual(study, 'personal')
  await select('file')
  const other = await open()
  await apply(other, await choose(other))
  assert.equal((await readdir(copies)).length, 2)
  await panel('spaces')
  await send({ type: 'removeSpace', space: study })
  await page.locator('.home.has-wallpaper').waitFor()
  assert.equal((await state()).space, 'personal')
  assert.deepEqual(await readdir(copies), ['personal.bin'])
  assert.deepEqual(await readFile(file), disk)
  await open()
  await remove()
  assert.deepEqual(await readdir(copies), [])
  assert.equal((await state()).prefs.theme, 'Graphite')
  assert.ok((await readFile(source)).length)
  assert.deepEqual(errors, [])
  console.log('Removed exactly the chosen Space copy and kept the original file and browser colors')
} finally {
  if (app) await app.close()
  await rm(folder, { recursive: true, force: true, maxRetries: 4 })
}
