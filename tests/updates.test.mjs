import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { checkUpdate, downloadUpdate, isNewer, readManifest } from '../src/updates.ts'

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const key = publicKey.export({ type: 'spki', format: 'pem' })
const bytes = Buffer.from('A small test file with no executable code.')
const version = '1.10.3'
const fields = { version, size: bytes.length, digest: createHash('sha256').update(bytes).digest('base64') }
const release =
  'https://github.com/IGotMikuPoster/Elysium/releases/download/v1.10.3/Elysium-1.10.3-Setup-x64.exe'
const asset = 'https://release-assets.githubusercontent.com/github-production-release-asset/42?test=1'
const maxSize = 512 * 1024 * 1024

function signed(changes = {}) {
  const values = { ...fields, ...changes }
  const signature = sign('sha256', Buffer.from(JSON.stringify(values)), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  })
  return { ...values, signature: signature.toString('base64') }
}
const manifest = signed()

test('a manifest must match its publisher and every signed field', () => {
  const { signature, digest, size } = manifest
  assert.deepEqual(readManifest({ signature, size, version, digest }, key), manifest)
  assert.equal(readManifest(manifest), null)
  for (const change of [
    { version: '1.10.4' },
    { size: size + 1 },
    { digest: Buffer.alloc(32).toString('base64') },
    { signature: Buffer.alloc(64).toString('base64') },
    { url: asset },
  ])
    assert.equal(readManifest({ ...manifest, ...change }, key), null)
  for (const value of [null, 1, [], {}, [manifest], JSON.stringify(manifest), fields])
    assert.equal(readManifest(value, key), null)
})

test('only stable versions and supported installer sizes qualify, even when signed', () => {
  for (const version of ['0.0.0', '65535.65535.65535']) {
    for (const size of [1, maxSize]) {
      const offer = signed({ version, size })
      assert.deepEqual(readManifest(offer, key), offer)
    }
  }
  for (const version of [
    '1',
    '1.2',
    'v1.2.3',
    '1.02.3',
    '01.1.1',
    '1.2.03',
    '1.2.3.4',
    '-1.2.3',
    '1.2.3-beta',
    '1.2.3+4',
    '1.2.3 ',
    '1.2.65536',
    '65536.0.0',
    123,
    null,
  ]) {
    assert.equal(readManifest(signed({ version }), key), null, String(version))
    assert.equal(isNewer(version, '0.0.0'), false)
    assert.equal(isNewer('1.0.0', version), false)
  }
  for (const size of [0, -1, 0.1, maxSize + 1, '12', null])
    assert.equal(readManifest(signed({ size }), key), null)
})

test('base64 values require the correct length, padding and unused bits', () => {
  // Change an unused bit before the final padding. A permissive decoder returns the same bytes.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  for (const [field, length] of [
    ['digest', 32],
    ['signature', 64],
  ]) {
    const value = manifest[field]
    const alternate = value.replace(/.(?==+$)/, (c) => alphabet[alphabet.indexOf(c) + 1])
    assert.deepEqual(Buffer.from(alternate, 'base64'), Buffer.from(value, 'base64'))
    for (const bad of [
      alternate,
      value.replaceAll('=', ''),
      value + '\n',
      Buffer.alloc(length - 1).toString('base64'),
    ]) {
      const input = field === 'digest' ? signed({ digest: bad }) : { ...manifest, signature: bad }
      assert.equal(readManifest(input, key), null)
    }
  }
})

test('versions compare each number in order and never offer the same release twice', () => {
  for (const [next, current] of [
    ['2.0.0', '1.99.99'],
    ['1.10.0', '1.9.9'],
    ['0.1.11', '0.1.2'],
  ]) {
    assert.equal(isNewer(next, current), true)
    assert.equal(isNewer(current, next), false)
    assert.equal(isNewer(next, next), false)
  }
})

const realFetch = globalThis.fetch
before(() => {
  globalThis.fetch = () => assert.fail('Unexpected network request')
})
after(() => {
  globalThis.fetch = realFetch
})

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'Elysium update test-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  await writeFile(join(dir, 'keep.txt'), 'unrelated')
  return dir
}

const redirect = (location) => new Response(null, { status: 302, headers: { location } })

test('update checks use the project feed and discard redirects, unknown publishers and large responses', async () => {
  const { signal } = new AbortController()
  for (const response of [redirect(asset), new Response('bad json'), Response.json(manifest)]) {
    const calls = []
    await assert.rejects(
      checkUpdate(signal, async (input, init) => {
        calls.push(new Request(input, init))
        return response
      }),
    )
    assert.equal(calls.length, 1)
    assert.equal(
      calls[0].url,
      'https://raw.githubusercontent.com/IGotMikuPoster/Elysium/main/updates/windows.json',
    )
    assert.equal(calls[0].redirect, 'manual')
    assert.equal(calls[0].credentials, 'omit')
    assert.equal(calls[0].referrerPolicy, 'no-referrer')
    assert.equal(calls[0].cache, 'no-store')
  }
  let cancelled = false
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(4096))
      controller.enqueue(new Uint8Array(1))
    },
    cancel() {
      cancelled = true
    },
  })
  await assert.rejects(checkUpdate(signal, async () => new Response(body)))
  assert.equal(cancelled, true)
})

const stream = () =>
  new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.subarray(0, 12))
        controller.enqueue(bytes.subarray(12))
        controller.close()
      },
    }),
  )

test('downloads use the fixed release link, follow the asset redirect manually and keep separate installers', async (t) => {
  const dir = await fixture(t)
  const requests = []
  const request = async (input, init) => {
    const req = new Request(input, init)
    assert.equal(req.redirect, 'manual')
    assert.equal(req.credentials, 'omit')
    assert.equal(req.referrerPolicy, 'no-referrer')
    requests.push(req.url)
    return req.url === release ? redirect(asset) : stream()
  }
  const paths = []
  for (let i = 0; i < 2; i++) {
    const progress = []
    const path = await downloadUpdate(
      manifest,
      dir,
      new AbortController().signal,
      (count) => progress.push(count),
      request,
    )
    assert.equal(dirname(dirname(path)), dir)
    assert.equal(basename(path), 'Elysium-1.10.3-Setup-x64.exe')
    assert.deepEqual(await readdir(dirname(path)), [basename(path)])
    assert.deepEqual(progress, [12, bytes.length])
    paths.push(path)
  }
  assert.notEqual(dirname(paths[0]), dirname(paths[1]))
  assert.deepEqual(requests, [release, asset, release, asset])
  for (const path of paths) assert.deepEqual(await readFile(path), bytes)
})

async function failedDownload(dir, request, controller = new AbortController(), progress = () => {}) {
  await assert.rejects(downloadUpdate(manifest, dir, controller.signal, progress, request))
  assert.deepEqual(await readdir(dir), ['keep.txt'])
  assert.equal(await readFile(join(dir, 'keep.txt'), 'utf8'), 'unrelated')
}

test('rejects redirects outside the allowed HTTPS asset origin without contacting the destination', async (t) => {
  const dir = await fixture(t)
  for (const location of [
    'http://release-assets.githubusercontent.com/a',
    'https://release-assets.githubusercontent.com.example.test/a',
    'https://example.test/a',
    'https://release-assets.githubusercontent.com:8443/a',
    'https://user@release-assets.githubusercontent.com/a',
    'https://github.com/other/file',
  ]) {
    let calls = 0
    await failedDownload(dir, async () => (++calls === 1 ? redirect(location) : stream()))
    assert.equal(calls, 1, location)
  }
  let calls = 0
  await failedDownload(dir, async () => (++calls < 3 ? redirect(asset) : stream()))
  assert.equal(calls, 2)
})

test('incomplete, oversized or altered files leave no staged installer', async (t) => {
  const dir = await fixture(t)
  for (const response of [
    new Response(bytes, { status: 404 }),
    new Response(bytes, { headers: { 'content-length': '10000' } }),
    new Response(null, { status: 302 }),
    new Response(null),
    new Response(bytes.subarray(1)),
    new Response(Buffer.concat([bytes, bytes])),
    new Response(Buffer.alloc(bytes.length)),
  ])
    await failedDownload(dir, async () => response)
  await failedDownload(dir, async () => {
    throw new Error('Connection interrupted')
  })
})

test('stopping an update after bytes arrive removes only its own temporary files', async (t) => {
  const dir = await fixture(t)
  const stopped = new AbortController()
  stopped.abort()
  let requests = 0
  await failedDownload(
    dir,
    async () => {
      requests++
      return stream()
    },
    stopped,
  )
  assert.equal(requests, 0)
  const controller = new AbortController()
  await failedDownload(
    dir,
    async () => stream(),
    controller,
    (count) => {
      if (count > 0) controller.abort()
    },
  )
  assert.equal(controller.signal.aborted, true)
})
