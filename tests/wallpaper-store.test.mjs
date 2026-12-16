import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { defaultWallpaperSettings } from '../src/shared.ts'
import { WallpaperStore } from '../src/wallpaper-store.ts'

// Synthetic 3x2 WebP containers, with an EXIF chunk only in the picker input.
const bytes = Buffer.from('5249464612000000574542505650384c060000002f0240000000', 'hex')
const original = Buffer.concat([
  Buffer.from('524946463400000057454250565038580a00000008000000020000010000', 'hex'),
  bytes.subarray(12),
  Buffer.from('EXIF\x08\x00\x00\x00LOCATION'),
])
const palette = { base: '#123456', accent: '#aabbcc', glow: '#4499ff' }
const settings = { x: 100, y: 0, zoom: 200, tint: 90, blur: 24, fit: 'contain', align: 'right' }
const choose = { type: 'choose' }
const stage = (ticket, changes = {}) => ({ type: 'stage', ticket, bytes, palette, ...changes })
const save = (token, changes = {}) => ({ type: 'save', token, settings: { ...settings, ...changes } })

async function profile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'elysium-wallpaper-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }))
  const folder = join(dir, 'wallpapers')
  const file = join(folder, 'personal.bin')
  const source = join(dir, 'my-picture.webp')
  writeFileSync(source, original)
  const pick = async () => source

  // Stand in for OS protection. Only this test account can read its opaque records.
  const records = new Map()
  const protect = async (json) => {
    const key = randomUUID()
    records.set(key, json)
    return Buffer.from(key)
  }
  const unprotect = async (buffer) => {
    const value = records.get(buffer.toString())
    if (!value) throw new Error('Cannot open ' + file)
    return value
  }
  const open = (overrides = {}) => new WallpaperStore(dir, { protect, unprotect, ...overrides })
  const store = open()
  await store.select('personal')
  async function draft() {
    const id = store.begin()
    const picked = await store.run(id, choose, pick)
    assert.deepEqual(picked.bytes, original)
    assert.ok(picked.ticket)
    const { image } = await store.run(id, stage(picked.ticket))
    assert.deepEqual(image.settings, defaultWallpaperSettings)
    return { id, token: image.token }
  }
  async function commit() {
    const { id, token } = await draft()
    assert.deepEqual(await store.run(id, save(token)), { saved: true })
    return token
  }
  return { dir, folder, file, source, pick, protect, unprotect, open, store, draft, commit }
}

test('only the protected, normalized copy survives restart and the source can disappear', async (t) => {
  const { store, draft, folder, source, file, open, unprotect } = await profile(t)
  const { id, token } = await draft()
  assert.equal(existsSync(folder), false)
  assert.equal(store.snapshot('personal').wallpaper, undefined)
  assert.deepEqual(store.bytes('personal', token), bytes)
  assert.equal(store.bytes('work', token), undefined)
  assert.deepEqual(await store.run(id, save(token, { extra: source })), { saved: true })
  assert.deepEqual(readdirSync(folder), ['personal.bin'])
  const disk = readFileSync(file)
  assert.ok(!disk.includes(bytes) && !disk.includes(source) && !disk.includes(palette.accent))
  assert.deepEqual(JSON.parse(await unprotect(disk)), {
    version: 1,
    space: 'personal',
    settings,
    palette,
    bytes: bytes.toString('base64'),
  })
  unlinkSync(source)
  const restarted = open()
  await restarted.select('personal')
  const image = restarted.snapshot('personal').wallpaper
  assert.deepEqual(image, { token: image.token, width: 3, height: 2, palette, settings })
  assert.notEqual(image.token, token)
  assert.equal(restarted.bytes('personal', token), undefined)
  assert.deepEqual(restarted.bytes('personal', image.token), bytes)
  assert.deepEqual(await restarted.run(restarted.begin(), save(image.token, { zoom: 150 })), { saved: true })
  assert.equal(restarted.snapshot('personal').wallpaper.settings.zoom, 150)
})

test('a ticket is scoped to one selection and consumed even by an invalid conversion', async (t) => {
  const { store, pick, file, source } = await profile(t)
  const id = store.begin()
  const first = await store.run(id, choose, pick)
  assert.deepEqual(await store.run(id, choose, async () => undefined), { cancelled: true })
  assert.ok((await store.run(id, stage(first.ticket))).error)
  for (const invalid of [
    { bytes: original },
    { bytes: bytes.subarray(1) },
    { palette: { ...palette, glow: 'red' } },
  ]) {
    const { ticket } = await store.run(id, choose, pick)
    assert.ok((await store.run(id, stage(ticket, invalid))).error)
    assert.ok((await store.run(id, stage(ticket))).error)
  }
  const { ticket } = await store.run(id, choose, pick)
  assert.ok((await store.run(id, stage('unknown'))).error)
  const { image } = await store.run(id, stage(ticket))
  assert.ok((await store.run(id, stage(ticket))).error)
  assert.ok((await store.run(id, save('unknown'))).error)
  for (const invalid of [
    { x: -1 },
    { y: 101 },
    { zoom: 99 },
    { zoom: 201 },
    { tint: 91 },
    { blur: 25 },
    { x: 0.1 },
    { y: NaN },
    { align: 'start' },
    { fit: 'tile' },
  ]) {
    assert.ok((await store.run(id, save(image.token, invalid))).error)
  }
  assert.deepEqual(store.bytes('personal', image.token), bytes)
  store.dismiss()
  assert.equal(store.bytes('personal', image.token), undefined)
  assert.ok((await store.run(id, save(image.token))).error)
  writeFileSync(source, '<svg/>')
  assert.ok((await store.run(store.begin(), choose, pick)).error)
  assert.equal(existsSync(file), false)
})

test('switching Spaces revokes the previous editor, picker, and image access, including in Private', async (t) => {
  const { store, file, source, commit } = await profile(t)
  const token = await commit()
  const id = store.begin()
  const pending = Promise.withResolvers()
  const choosing = store.run(id, choose, () => pending.promise)
  await store.select('private')
  pending.resolve(source)
  assert.ok((await choosing).error)
  assert.equal(store.begin(), undefined)
  assert.equal(store.bytes('personal', token), undefined)
  assert.equal(store.bytes('private', token), undefined)
  assert.deepEqual(store.snapshot('private'), {})
  assert.deepEqual(store.snapshot('personal'), {})
  assert.ok((await store.run(id, { type: 'remove' })).error)
  await store.select('work')
  assert.equal(store.snapshot('work').wallpaper, undefined)
  assert.ok((await store.run(store.begin(), save(token))).error)
  const work = await commit()
  assert.equal(store.drop('personal'), true)
  assert.equal(existsSync(file), false)
  assert.deepEqual(store.bytes('work', work), bytes)
  assert.deepEqual(await store.run(store.begin(), { type: 'remove' }), { saved: true })
  assert.equal(store.bytes('work', work), undefined)
  await store.select('work')
  assert.equal(store.snapshot('work').wallpaper, undefined)
})

test('a pending save cannot overwrite a newer editor after switching away and back', async (t) => {
  const { open, commit, file, protect } = await profile(t)
  await commit()
  const before = readFileSync(file)
  const started = Promise.withResolvers()
  const pending = Promise.withResolvers()
  const store = open({
    protect: async (json) => {
      started.resolve()
      await pending.promise
      return protect(json)
    },
  })
  await store.select('personal')
  const id = store.begin()
  const saving = store.run(id, save(store.snapshot('personal').wallpaper.token, { blur: 12 }))
  await started.promise
  assert.ok((await store.run(id, { type: 'remove' })).error)
  await store.select('work')
  await store.select('personal')
  const next = store.begin()
  pending.resolve()
  assert.ok((await saving).error)
  assert.equal(store.snapshot('personal').wallpaperId, next)
  assert.deepEqual(store.snapshot('personal').wallpaper.settings, settings)
  assert.deepEqual(readFileSync(file), before)
})

test('a deferred read cannot restore a removed image or end a newer load', async (t) => {
  const { open, commit, unprotect } = await profile(t)
  await commit()
  const pause = () => ({ started: Promise.withResolvers(), release: Promise.withResolvers() })
  const first = pause()
  const second = pause()
  const queue = [first, second]
  const store = open({
    unprotect: async (disk) => {
      const request = queue.shift()
      request.started.resolve()
      await request.release.promise
      return unprotect(disk)
    },
  })
  const earlier = store.select('personal')
  await first.started.promise
  const later = store.select('personal')
  await second.started.promise
  first.release.resolve()
  await earlier
  assert.equal(store.snapshot('personal').wallpaperLoading, true)
  assert.equal(store.snapshot('personal').wallpaper, undefined)
  assert.equal(store.drop('personal'), true)
  second.release.resolve()
  await later
  const snapshot = store.snapshot('personal')
  assert.equal(snapshot.wallpaper, undefined)
  assert.equal(snapshot.wallpaperLoading, false)
  assert.equal(snapshot.wallpaperUnavailable, false)
})

test('unreadable records stay on disk until explicit removal, even when protection is unavailable', async (t) => {
  const { dir, file, commit, store, protect, unprotect, pick } = await profile(t)
  await commit()
  const record = JSON.parse(await unprotect(readFileSync(file)))
  for (const invalid of [
    { version: 2 },
    { space: 'work' },
    { bytes: record.bytes + '!' },
    { bytes: original.toString('base64') },
    { settings: { ...settings, tint: 100 } },
    { palette: {} },
  ]) {
    const damaged = await protect(JSON.stringify({ ...record, ...invalid }))
    writeFileSync(file, damaged)
    await store.select('personal')
    assert.equal(store.snapshot('personal').wallpaperUnavailable, true)
    assert.equal(store.snapshot('personal').wallpaper, undefined)
    assert.deepEqual(readFileSync(file), damaged)
  }
  writeFileSync(file, 'unknown account')
  await store.select('personal')
  assert.equal(store.snapshot('personal').wallpaperUnavailable, true)
  const locked = new WallpaperStore(dir, null)
  await locked.select('personal')
  const id = locked.begin()
  assert.ok((await locked.run(id, choose, pick)).error)
  assert.equal(readFileSync(file, 'utf8'), 'unknown account')
  assert.deepEqual(await locked.run(id, { type: 'remove' }), { saved: true })
  assert.equal(existsSync(file), false)
  assert.equal(locked.snapshot('personal').wallpaperUnavailable, false)
})

test('failed protection or blocked storage keeps the previous image and hides disk details', async (t) => {
  const { open, commit, file } = await profile(t)
  await commit()
  const before = readFileSync(file)
  for (const protect of [
    async () => {
      throw new Error('Failure at ' + file)
    },
    async () => Buffer.alloc(0),
  ]) {
    const failed = open({ protect })
    await failed.select('personal')
    const token = failed.snapshot('personal').wallpaper.token
    const { error } = await failed.run(failed.begin(), save(token, { tint: 1 }))
    assert.ok(error && !error.includes(file))
    assert.deepEqual(failed.snapshot('personal').wallpaper.settings, settings)
    assert.deepEqual(readFileSync(file), before)
  }
  const blocked = await profile(t)
  const { id, token } = await blocked.draft()
  mkdirSync(blocked.file, { recursive: true })
  assert.ok((await blocked.store.run(id, save(token))).error)
  assert.ok((await blocked.store.run(id, { type: 'remove' })).error)
  assert.deepEqual(blocked.store.bytes('personal', token), bytes)
  assert.equal(blocked.store.snapshot('personal').wallpaper, undefined)
  assert.deepEqual(readdirSync(blocked.file), [])
})
