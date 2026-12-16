import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, rmdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { launch } from './support/launch.mjs'

await mkdir('.tmp', { recursive: true })
const profile = await mkdtemp(resolve('.tmp/themes-'))
const catalog = join(profile, 'spaces.json')
const errors = []
let app, page
const state = () => page.evaluate(() => window.elysium.state())
const button = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.getByLabel(name, { exact: true })
const panel = () => page.getByRole('dialog', { name: 'Customize', exact: true })
const saved = async () => JSON.parse(await readFile(catalog, 'utf8'))
const request = (space, command) =>
  page.evaluate(({ space, command }) => window.elysium.themes(space, command), { space, command })

async function open() {
  app = await launch(profile, { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  page = await app.firstWindow()
  page.setDefaultTimeout(6500)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.locator('.home').waitFor()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus())
}

async function quit() {
  const closed = app.waitForEvent('close', { timeout: 10000 })
  await page.evaluate(() => window.elysium.send({ type: 'quit' }))
  await closed
  app = undefined
}

async function shot(name) {
  await page.mouse.move(60, 73)
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/' + name + '.png', animations: 'disabled', caret: 'hide' })
}

async function customize() {
  await button('Customize').click()
  await panel().waitFor()
}

async function spaces() {
  await page.locator('.space-button').click()
  await page.getByRole('dialog', { name: 'Spaces' }).waitFor()
}

async function chosen(name) {
  await page.getByRole('button', { name, pressed: true, exact: true }).waitFor()
  const { prefs, customThemes } = await state()
  const id = customThemes.find((item) => item.name === name)?.id ?? name
  assert.equal(prefs.theme, id)
  await page.locator('.app[data-theme="' + id + '"]').waitFor()
  return id
}

async function draft(name) {
  await button('Create theme').click()
  await field('Theme name').fill(name)
  await field('Base color').fill('#0a1628')
  await field('Accent color').fill('#79d4fa')
  await field('Glow color').fill('#3366cc')
  await panel().locator('.theme-preview[data-tone="dark"]').waitFor()
}

async function checkFit() {
  const issues = await panel().evaluate((panel) => {
    const box = panel.getBoundingClientRect()
    const issues = []
    if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight)
      issues.push('Dialog extends outside viewport')
    for (const element of [panel, ...panel.querySelectorAll('*')]) {
      const { overflowX } = getComputedStyle(element)
      if (['auto', 'scroll'].includes(overflowX) && element.scrollWidth > element.clientWidth + 1)
        issues.push('Horizontal scroll in ' + element.className)
    }
    for (const element of panel.querySelectorAll('button, input, select, [role=slider]')) {
      const rect = element.getBoundingClientRect()
      if (rect.width && (rect.left < box.left - 1 || rect.right > box.right + 1))
        issues.push('Control clipped: ' + element.outerHTML.slice(0, 100))
    }
    return issues
  })
  assert.deepEqual(issues, [])
}

async function withCatalogBlocked(check) {
  // Force the atomic rename to fail in this disposable profile only.
  await rename(catalog, catalog + '.bak')
  await mkdir(catalog)
  try {
    await check()
    assert.equal(
      (await readdir(profile)).some((file) => /^spaces\.json\..*\.tmp$/.test(file)),
      false,
    )
  } finally {
    await rmdir(catalog)
    await rename(catalog + '.bak', catalog)
  }
}

try {
  await open()
  await customize()
  await chosen('Amethyst')
  await shot('themes')
  await button('Amethyst').press('End')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  assert.ok(await button('Mint').evaluate((el) => el === document.activeElement))
  await chosen('Amethyst')
  await page.keyboard.press('Enter')
  await chosen('Mint')
  await page.locator('.app[data-tone="light"]').waitFor()
  await page.locator('.theme-grid button[aria-pressed=true]:focus').waitFor()
  const before = await saved()
  assert.equal(before.spaces[0].theme, 'Mint')
  await draft('Blue hour')
  await shot('theme-studio')
  await field('Theme name').fill('mInT')
  assert.ok(await button('Save theme').isDisabled())
  await field('Theme name').fill('Blue hour')
  await field('Glow color').fill('#99XX')
  assert.ok(await button('Save theme').isDisabled())
  await field('Glow color').fill('3366cc')
  assert.ok(await button('Save theme').isEnabled())
  await button('Adjust accent color').click()
  const accent = field('Accent color')
  const initialAccent = await accent.inputValue()
  const spectrum = page.getByRole('slider', { name: 'Saturation and brightness' })
  await spectrum.click({ position: { x: 45, y: 25 } })
  const clicked = await accent.inputValue()
  assert.notEqual(clicked, initialAccent)
  await spectrum.press('Shift+ArrowUp')
  const shifted = await accent.inputValue()
  assert.notEqual(shifted, clicked)
  await page.getByRole('slider', { name: 'Hue' }).press('ArrowRight')
  assert.notEqual(await accent.inputValue(), shifted)
  assert.equal((await state()).prefs.theme, 'Mint')
  assert.deepEqual(await saved(), before)
  await button('Cancel').click()
  await chosen('Mint')
  assert.deepEqual((await state()).customThemes, [])
  assert.deepEqual(await saved(), before)
  console.log('Live theme preview, duplicate names, invalid hex and cancel left saved colors intact')

  await draft('Unsaved theme')
  await field('Accent color').fill('bad')
  await button('Reset colors').click()
  assert.equal(await field('Base color').inputValue(), '#eefaf4')
  assert.equal(await field('Theme name').inputValue(), 'Unsaved theme')
  assert.ok(await button('Save theme').isEnabled())
  await page.keyboard.press('Escape')
  await chosen('Mint')
  assert.deepEqual(await saved(), before)

  await draft('Blue hour')
  await button('Save theme').click()
  const id = await chosen('Blue hour')
  assert.match(id, /^custom-[0-9a-f-]{36}$/)
  await page.locator('.app[data-tone="dark"]').waitFor()
  const [custom] = (await state()).customThemes
  assert.equal(custom.base.toLowerCase(), '#0a1628')
  assert.equal(custom.accent.toLowerCase(), '#79d4fa')
  assert.equal(custom.glow.toLowerCase(), '#3366cc')
  const persisted = await saved()
  const invalid = { ...custom, name: 'Invalid', glow: 'red' }
  assert.ok((await request('personal', { type: 'save', draft: invalid })).error)
  assert.ok((await request('private', { type: 'remove', id })).error)
  await withCatalogBlocked(async () => {
    assert.ok((await request('personal', { type: 'remove', id })).error)
    const unchanged = await state()
    assert.equal(unchanged.prefs.theme, id)
    assert.equal(unchanged.customThemes[0].id, id)
  })
  await button('Close panel').click()
  assert.ok((await request('personal', { type: 'remove', id })).error)
  assert.deepEqual(await saved(), persisted)
  await spaces()
  await button('New Space').click()
  await field('Space name').fill('Studio')
  await button('Blue hour').click()
  await withCatalogBlocked(async () => {
    await button('Create Space').click()
    const unchanged = await state()
    assert.equal(unchanged.panel, 'spaces')
    assert.equal(unchanged.spaces.length, 1)
    assert.equal(unchanged.space, 'personal')
    assert.equal(await field('Space name').inputValue(), 'Studio')
  })
  await button('Create Space').click()
  await button('Spaces · Studio').waitFor()
  assert.deepEqual(
    (await state()).spaces.map((item) => item.theme),
    [id, id],
  )
  await customize()
  await button('Edit theme').click()
  await field('Theme name').fill('After hours')
  await field('Accent color').fill('#abcdef')
  await button('Save theme').click()
  assert.equal(await chosen('After hours'), id)
  await quit()
  await open()
  const reopened = await state()
  assert.deepEqual(
    reopened.spaces.map((item) => item.theme),
    [id, id],
  )
  assert.equal(reopened.customThemes.length, 1)
  assert.equal(reopened.customThemes[0].name, 'After hours')
  assert.equal(reopened.customThemes[0].accent.toLowerCase(), '#abcdef')
  await spaces()
  const personal = button('Switch to Personal')
  assert.match(await personal.innerText(), /After hours/)
  await personal.click()
  await customize()
  assert.equal(await chosen('After hours'), id)
  await button('Close panel').click()
  console.log('Saved and edited one shared theme across two Spaces and a browser restart')

  await spaces()
  await button('Open Private').click()
  await page.locator('.private-note').waitFor()
  const regular = await saved()
  await customize()
  await chosen('Graphite')
  assert.deepEqual((await state()).customThemes, [])
  assert.equal(await button('After hours').count(), 0)
  assert.ok((await request('private', { type: 'apply', theme: id })).error)
  await draft('Private palette')
  await button('Save theme').click()
  assert.notEqual(await chosen('Private palette'), id)
  await button('Close panel').click()
  await spaces()
  await button('End Private').click()
  await button('Spaces · Personal').waitFor()
  assert.equal((await state()).prefs.theme, id)
  assert.deepEqual(await saved(), regular)
  await spaces()
  await button('Open Private').click()
  await page.locator('.private-note').waitFor()
  assert.deepEqual((await state()).customThemes, [])
  assert.equal((await state()).prefs.theme, 'Graphite')
  await spaces()
  await button('End Private').click()
  await button('Spaces · Personal').waitFor()
  console.log('Private themes stayed in memory and expired at the end of Private')

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 540))
  await page.waitForFunction(() => innerWidth === 800 && innerHeight === 540)
  await customize()
  await checkFit()
  await shot('themes-small')
  await button('Edit theme').click()
  await field('Theme name').fill('Discard me')
  await checkFit()
  await shot('theme-studio-small')
  assert.ok(
    await button('Save theme').evaluate(
      (el) => el.getBoundingClientRect().bottom <= el.closest('form').getBoundingClientRect().bottom,
    ),
  )
  await withCatalogBlocked(async () => {
    await button('Save theme').click()
    await panel().getByRole('alert').waitFor()
    await checkFit()
    assert.equal(await field('Theme name').inputValue(), 'Discard me')
    assert.equal((await state()).customThemes[0].name, 'After hours')
  })
  await button('Cancel').click()
  await chosen('After hours')
  await button('Delete theme').click()
  await button('Delete everywhere').waitFor()
  await page.keyboard.press('Escape')
  await button('Delete everywhere').waitFor({ state: 'hidden' })
  await chosen('After hours')
  await button('Delete theme').click()
  await button('Delete everywhere').click()
  await chosen('Amethyst')
  assert.deepEqual(
    (await state()).spaces.map((item) => item.theme),
    ['Amethyst', 'Amethyst'],
  )
  const removed = await saved()
  assert.deepEqual(removed.customThemes, [])
  assert.deepEqual(
    removed.spaces.map((item) => item.theme),
    ['Amethyst', 'Amethyst'],
  )
  assert.equal(JSON.stringify(removed).includes(id), false)
  console.log('At minimum window size, deleting a palette reset all assignments without losing Spaces')
  const longName = 'A long palette title for UI'
  for (let i = 1; i <= 12; i++) {
    const result = await request('personal', {
      type: 'save',
      draft: { ...custom, name: i === 12 ? longName : 'Theme ' + i },
    })
    assert.deepEqual(result, {})
  }
  await chosen(longName)
  assert.ok(await button('Create theme').isDisabled())
  assert.ok((await request('personal', { type: 'save', draft: { ...custom, name: 'Overflow' } })).error)
  await checkFit()
  await button(longName).press('End')
  await page.keyboard.press('Enter')
  await chosen('Blossom')
  await button('Close panel').click()
  await customize()
  await chosen('Blossom')
  assert.ok(
    await button('Blossom').evaluate((el) => {
      const rect = el.getBoundingClientRect()
      const list = el.closest('.theme-list').getBoundingClientRect()
      return rect.top >= list.top - 1 && rect.bottom <= list.bottom + 1
    }),
  )
  assert.deepEqual(errors, [])
  console.log('A full 12-theme library fit at minimum width and reopened with the selected preset visible')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 1200), errors)
    await shot('themes-failure').catch(() => {})
  }
  throw error
} finally {
  if (app) await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
