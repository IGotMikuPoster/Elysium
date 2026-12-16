import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { crc32, inflateSync } from 'node:zlib'
import { test } from 'node:test'
import { iconPNG, PageIcons } from '../src/page-icons.ts'
import { changeSite, readSiteRules } from '../src/site-model.ts'

const pixels = new Uint8Array(4096)
for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 3 + (i >>> 8)) % 256

test('only a fixed 32px raw frame becomes a still RGBA PNG with valid checksums', () => {
  for (const invalid of [
    null,
    undefined,
    'data:image/png,123',
    {},
    [1],
    new ArrayBuffer(4096),
    new Uint8Array(0),
    new Uint8Array(4095),
    new Uint8Array(4097),
    new Float32Array(4096),
  ])
    assert.equal(iconPNG(invalid), undefined)
  const png = iconPNG(pixels)
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  let offset = 8
  const chunks = {}
  const names = []
  while (offset < png.length) {
    const n = png.readUInt32BE(offset)
    const name = png.toString('ascii', offset + 4, offset + 8)
    names.push(name)
    chunks[name] = png.subarray(offset + 8, offset + 8 + n)
    assert.equal(crc32(png.subarray(offset + 4, offset + 8 + n)), png.readUInt32BE(offset + 8 + n))
    offset += 12 + n
  }
  assert.equal(offset, png.length)
  assert.deepEqual(names, ['IHDR', 'IDAT', 'IEND'])
  assert.equal(chunks.IHDR.toString('hex'), '00000020000000200806000000')
  const rows = inflateSync(chunks.IDAT)
  assert.equal(rows.length, 32 * 129)
  for (let y = 0; y < 32; y++) {
    assert.equal(rows[y * 129], 0)
    assert.deepEqual(
      rows.subarray(129 * y + 1, 129 * y + 129),
      Buffer.from(pixels.subarray(128 * y, 128 * y + 128)),
    )
  }
})

function createView(store, enabled = true) {
  const events = []
  const wc = Object.assign(new EventEmitter(), {
    ipc: new EventEmitter(),
    mainFrame: {},
    changes: 0,
    url: 'https://campus.test/one',
    isDestroyed: () => false,
    getURL: () => wc.url,
    send(channel, token) {
      assert.equal(channel, 'site-icon')
      events.push(token)
    },
  })
  store.attach(wc, enabled, () => {
    wc.changes++
  })
  wc.emit('dom-ready')
  return {
    wc,
    events,
    token: () => events.at(-1),
    key: () => store.key(wc, wc.url),
    send(bytes = pixels, id = events.at(-1), frame = wc.mainFrame) {
      wc.ipc.emit('site-icon-pixels', { senderFrame: frame }, id, bytes)
    },
  }
}

test('document icon updates deduplicate equal frames and forget replaced images', () => {
  const store = new PageIcons(() => true)
  const a = createView(store)
  a.send(pixels, undefined, {})
  a.send(pixels, 'stale')
  a.send('https://campus.test/img')
  assert.equal(a.wc.changes, 0)
  a.send()
  const key = a.key()
  assert.ok(key)
  assert.deepEqual(store.bytes(key), iconPNG(pixels))
  assert.equal(store.key(a.wc, 'https://campus.test:9000/'), undefined)
  assert.equal(store.key(a.wc, 'http://campus.test/one'), undefined)
  a.send()
  assert.equal(a.key(), key)
  assert.equal(a.wc.changes, 1)
  a.send(pixels.slice().reverse())
  assert.notEqual(a.key(), key)
  assert.equal(store.bytes(key), undefined)
  a.send(null)
  assert.equal(a.wc.changes, 3)
  assert.equal(a.key(), undefined)
})

test('icon requests start only on keeping a preview and stop when disabled or overridden', () => {
  let allowed = true
  const store = new PageIcons((host) => allowed && host === 'campus.test')
  const a = createView(store, false)
  assert.deepEqual(a.events, [])
  store.keep(a.wc)
  const first = a.token()
  assert.ok(first)
  a.send()
  const key = a.key()
  store.refresh()
  assert.equal(a.events.length, 1)
  allowed = false
  store.refresh()
  assert.equal(a.token(), null)
  assert.equal(store.bytes(key), undefined)
  allowed = true
  store.refresh()
  assert.notEqual(a.token(), first)
  a.send(pixels, first)
  assert.equal(a.key(), undefined)
  a.send()
  assert.ok(a.key())
})

test('navigation, failed loads and destruction retire tokens independently per view', () => {
  const store = new PageIcons(() => true)
  const a = createView(store)
  const b = createView(store)
  const first = a.token()
  b.send(pixels, first)
  assert.equal(b.key(), undefined)
  a.send()
  b.send()
  const key = a.key()
  assert.notEqual(key, b.key())
  a.wc.emit('did-fail-load', {}, -3, '', a.wc.url, true)
  a.wc.emit('did-fail-load', {}, -2, '', a.wc.url, false)
  assert.equal(a.key(), key)
  a.wc.emit('did-navigate')
  assert.equal(store.bytes(key), undefined)
  a.wc.emit('dom-ready')
  a.send(pixels, first)
  assert.equal(a.key(), undefined)
  a.send()
  const fresh = a.key()
  a.wc.emit('did-fail-load', {}, -2, '', a.wc.url, true)
  assert.equal(store.bytes(fresh), undefined)
  const other = b.key()
  assert.ok(store.bytes(other))
  b.wc.emit('destroyed')
  assert.equal(store.bytes(other), undefined)
  b.send()
  assert.equal(b.key(), undefined)
})

test('only validated icon choices persist and removal preserves unrelated settings', () => {
  const host = 'campus.test'
  const original = { defaultZoom: 100, siteRules: [{ host, muted: true }], allowedSites: [host] }
  const badge = { color: 'violet', symbol: 'star', letter: 'A' }
  const request = { type: 'badge', host, value: badge }
  for (const value of [
    false,
    '',
    undefined,
    [],
    { ...badge, color: '#fff' },
    { ...badge, src: 'external' },
  ]) {
    assert.ok(changeSite(original, host, { ...request, value }).error)
    assert.deepEqual(readSiteRules([{ host, badge: value, muted: true }]), original.siteRules)
  }
  assert.ok(changeSite(original, host, { ...request, host: 'unvisited.test' }).error)
  const next = changeSite(original, host, request)
  assert.deepEqual(next.siteRules, [{ host, muted: true, badge }])
  assert.deepEqual(changeSite(next, host, { ...request, value: null }), original)
  const only = changeSite({ ...original, siteRules: [] }, host, request)
  assert.deepEqual(readSiteRules(only.siteRules), [{ host, badge }])
  assert.deepEqual(changeSite(only, host, { ...request, value: null }).siteRules, [])
  assert.deepEqual(changeSite(only, host, { type: 'reset', host }).siteRules, [])
})
