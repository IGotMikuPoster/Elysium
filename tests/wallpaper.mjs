import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { defaultWallpaperSettings } from '../src/shared.ts'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const folder = await mkdtemp(resolve('.tmp/wallpaper-'))
const profile = join(folder, 'profile')
const filename = 'synthetic-color-swatch.png'
const source = join(folder, filename)
const background = join(profile, 'wallpapers', 'personal.bin')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const button = (name) => page.getByRole('button', { name, exact: true })
const slider = (name) => page.getByRole('slider', { name, exact: true })
const editor = () => page.getByRole('dialog', { name: 'New tab background', exact: true })
const preview = () => editor().locator('.wallpaper-preview')

async function open() {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus())
}

async function quit() {
  const closed = app.waitForEvent('close', { timeout: 10000 })
  await page.evaluate(() => window.elysium.send({ type: 'quit' }))
  await closed
  app = undefined
}

async function swatch() {
  // A local color sample exercises PNG import without shipping any artwork.
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = 540
    const context = canvas.getContext('2d')
    const colors = context.createLinearGradient(0, 0, canvas.width, canvas.height)
    colors.addColorStop(0, '#166db4')
    colors.addColorStop(0.52, '#6447ac')
    colors.addColorStop(1, '#ff8170')
    context.fillStyle = colors
    context.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await writeFile(source, Buffer.from(png, 'base64'))
  await app.evaluate(({ dialog }, source) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [source] })
  }, source)
}

async function ctrl(keyCode) {
  await app.evaluate(({ BrowserWindow }, keyCode) => {
    const wc = BrowserWindow.getAllWindows()[0].webContents
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers: ['control'] })
  }, keyCode)
}

async function customize() {
  await ctrl(',')
  await page.getByRole('dialog', { name: 'Customize', exact: true }).waitFor()
}

async function edit() {
  await customize()
  await button('New tab background').click()
  await editor().waitFor()
}

async function shot(name) {
  await page.mouse.move(60, 73)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/' + name + '.png', animations: 'disabled', caret: 'hide' })
}

async function checkImage(container, settings) {
  const image = container.locator('.wallpaper-layer > img')
  await image.waitFor()
  const rendered = await image.evaluate(async (el) => {
    await el.decode()
    const style = getComputedStyle(el)
    return {
      src: el.src,
      width: el.naturalWidth,
      height: el.naturalHeight,
      position: style.objectPosition,
      fit: style.objectFit,
      zoom: Math.round(new DOMMatrixReadOnly(style.transform).a * 100),
      tint: Math.round((1 - Number(style.opacity)) * 100),
      filter: style.filter,
    }
  })
  assert.match(rendered.src, /^elysium:\/\/shell\/wallpaper\//)
  assert.equal(rendered.width, 960)
  assert.equal(rendered.height, 540)
  assert.equal(rendered.position, settings.x + '% ' + settings.y + '%')
  assert.equal(rendered.fit, settings.fit)
  assert.equal(rendered.zoom, settings.zoom)
  assert.equal(rendered.tint, settings.tint)
  assert.equal(rendered.filter, settings.blur ? 'blur(' + settings.blur + 'px)' : 'none')
  return rendered.src
}

async function dragPreview() {
  const { x, y, width, height } = await preview().boundingBox()
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width * 0.75, y + height * 0.25, { steps: 4 })
  await page.mouse.up()
  await checkDraft({ ...defaultWallpaperSettings, x: 75, y: 25 })
  await preview().press('Home')
  await checkDraft(defaultWallpaperSettings)
}

async function checkDraft(settings) {
  await checkImage(preview(), settings)
  assert.equal(await preview().locator('.home').getAttribute('data-align'), settings.align)
  for (const name of ['Zoom', 'Tint', 'Blur'])
    assert.equal(Number(await slider(name).inputValue()), settings[name.toLowerCase()])
  assert.equal(await button('Align ' + settings.align).getAttribute('aria-pressed'), 'true')
  assert.equal(await button(settings.fit === 'cover' ? 'Fill' : 'Fit').getAttribute('aria-pressed'), 'true')
}

async function checkHome(settings) {
  await editor().waitFor({ state: 'hidden' })
  const home = page.locator('.home.has-wallpaper[data-align="' + settings.align + '"]')
  const src = await checkImage(home, settings)
  const { wallpaper, wallpaperId } = await state()
  assert.equal(wallpaperId, undefined)
  assert.equal(src, 'elysium://shell/wallpaper/' + wallpaper.token)
  assert.deepEqual(wallpaper.settings, settings)
  assert.ok(!JSON.stringify(wallpaper).includes(filename))
  return wallpaper.palette
}

async function checkLayout() {
  const issues = await editor().evaluate((panel) => {
    const box = panel.getBoundingClientRect()
    const issues = []
    if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight)
      issues.push('Dialog extends outside viewport')
    for (const element of [panel, ...panel.querySelectorAll('*')]) {
      const { overflowX } = getComputedStyle(element)
      if (['auto', 'scroll'].includes(overflowX) && element.scrollWidth > element.clientWidth + 1)
        issues.push('Horizontal scroll in ' + element.className)
    }
    return issues
  })
  assert.deepEqual(issues, [])
}

try {
  await mkdir(profile)
  await open()
  await swatch()
  await edit()
  await button('Choose image').click()
  await checkDraft(defaultWallpaperSettings)
  await dragPreview()
  await button('Fit').click()
  await button('Align right').click()
  await slider('Zoom').fill('140')
  await slider('Tint').fill('60')
  await slider('Blur').fill('8')
  await preview().press('Shift+ArrowLeft')
  await preview().press('ArrowDown')
  await checkDraft({ x: 40, y: 51, zoom: 140, tint: 60, blur: 8, fit: 'contain', align: 'right' })
  await button('Reset adjustments').click()
  await checkDraft(defaultWallpaperSettings)
  const settings = { x: 60, y: 40, zoom: 125, tint: 30, blur: 3, fit: 'cover', align: 'left' }
  await preview().press('Shift+ArrowRight')
  await preview().press('Shift+ArrowUp')
  await slider('Zoom').fill('125')
  await slider('Tint').fill('30')
  await slider('Blur').fill('3')
  await button('Align left').click()
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
  })
  await button('Replace image').click()
  await page.locator('.wallpaper-panel[aria-busy=false]').waitFor()
  await checkDraft(settings)
  assert.equal((await state()).wallpaper, undefined)
  await assert.rejects(readFile(background), { code: 'ENOENT' })
  await checkLayout()
  await shot('wallpaper')
  await button('Save background').click()
  const palette = await checkHome(settings)
  await rm(source)
  await shot('wallpaper-home')
  console.log(
    'Imported a synthetic color swatch, adjusted and reset the preview, and saved the new tab background',
  )

  const saved = await readFile(background)
  // Check the contents of the protected test swatch, including its metadata.
  const containsSource = await app.evaluate(
    async ({ safeStorage }, { sample, filename }) => {
      const { result } = await safeStorage.decryptStringAsync(Buffer.from(sample, 'base64'))
      return result.includes(filename)
    },
    { sample: saved.toString('base64'), filename },
  )
  assert.equal(containsSource, false)
  await edit()
  await slider('Blur').fill('18')
  await button('Align right').click()
  await page.keyboard.press('Escape')
  await checkHome(settings)
  assert.deepEqual(await readFile(background), saved)
  const before = (await state()).active
  await ctrl('T')
  await page.waitForFunction(async (id) => (await window.elysium.state()).active !== id, before)
  await checkHome(settings)
  await quit()
  assert.ok(!saved.includes(filename))
  for (const file of await readdir(profile)) {
    if (file.endsWith('.json')) assert.ok(!(await readFile(join(profile, file))).includes(filename), file)
  }
  await open()
  assert.deepEqual(await checkHome(settings), palette)
  console.log('Escape left the saved background intact across new tabs and a restart without the source file')

  await customize()
  await shot('wallpaper-customize')
  await button('Create theme from picture').click()
  assert.deepEqual(Object.keys(palette).sort(), ['accent', 'base', 'glow'])
  for (const [key, color] of Object.entries(palette)) {
    const label = key[0].toUpperCase() + key.slice(1) + ' color'
    assert.equal(
      (await page.getByLabel(label, { exact: true }).inputValue()).toLowerCase(),
      color.toLowerCase(),
    )
  }
  await page.getByLabel('Theme name', { exact: true }).fill('Twilight')
  await button('Save theme').click()
  await page.getByRole('button', { name: 'Twilight', pressed: true, exact: true }).waitFor()
  const { prefs, customThemes } = await state()
  assert.equal(customThemes.length, 1)
  assert.equal(customThemes[0].id, prefs.theme)
  for (const [key, color] of Object.entries(palette))
    assert.equal(customThemes[0][key].toLowerCase(), color.toLowerCase())
  await button('Close panel').click()
  await checkHome(settings)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 540))
  await page.waitForFunction(() => innerWidth === 800 && innerHeight === 540)
  await edit()
  await checkDraft(settings)
  await checkLayout()
  await shot('wallpaper-small')
  await button('Cancel').click()
  await customize()
  await shot('wallpaper-customize-small')
  await page.getByLabel('Tab layout', { exact: true }).selectOption('left')
  await button('Close panel').click()
  await checkHome(settings)
  await shot('wallpaper-vertical-small')
  await page.locator('.home .search input').fill('2 mi in km')
  await page.locator('.suggestions.at-home').waitFor()
  const bounds = await page.locator('.suggestions.at-home').boundingBox()
  assert.ok(
    bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 801 && bounds.y + bounds.height <= 541,
  )
  await shot('wallpaper-search-small')
  assert.deepEqual(errors, [])
  console.log('Saved the sampled colors as an active custom theme and verified the compact background editor')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1200), errors)
    await shot('wallpaper-failure').catch(() => {})
  }
  throw error
} finally {
  if (app) await app.close()
  await rm(folder, { recursive: true, force: true, maxRetries: 4 })
}
