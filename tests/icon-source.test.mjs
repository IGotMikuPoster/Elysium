import assert from 'node:assert/strict'
import test from 'node:test'
import { iconSources, readIcon } from '../src/icon-source.ts'

const page = 'https://travel.test/guides/walk?lang=en#intro'
const origin = new URL(page).origin
const address = origin + '/images/compass.png'
function link(path, { sizes = '', type = '', rel = 'icon', media = '' } = {}) {
  return {
    rel,
    media,
    type,
    sizes: { contains: (size) => sizes.split(' ').includes(size) },
    getAttribute: (name) => (name === 'href' ? path : null),
    href: new URL(path, page).href,
  }
}
function sources(links, url = page) {
  return iconSources(links, url, (query) => query === '(prefers-color-scheme: dark)')
}

test('icons use declared same-origin URLs, resolved relative to the document', () => {
  assert.deepEqual(sources([]), [])
  assert.deepEqual(sources([link('../../images/compass.png#fragment', { rel: ' Shortcut ICON ' })]), [
    address,
  ])
  assert.deepEqual(sources([link('https://travel.test:443/badge?size=16')]), [origin + '/badge?size=16'])
  assert.deepEqual(sources([link('http://travel.test/icon')], 'http://travel.test/'), [
    'http://travel.test/icon',
  ])
  assert.deepEqual(sources([link(address)], 'file:///local.html'), [])
  assert.deepEqual(sources([link(address)], 'about:blank'), [])
  for (const href of [
    '',
    ' ',
    '#sprite',
    page,
    '/guides/walk?lang=en',
    'https://cdn.travel.test/logo',
    '//travel.test:444/logo',
    'http://travel.test/logo',
    'https://name@travel.test/logo',
    'https://name:x@travel.test/logo',
    'blob:https://travel.test/icon',
    'file:///icon',
    'javascript:void(0)',
    'data:text/html,test',
    'data:image/svg+xml',
    '/a'.repeat(2100),
  ])
    assert.deepEqual(sources([link(href)]), [], href)
  for (const rel of ['apple-touch-icon', 'mask-icon', 'stylesheet', 'preload icon', 'shortcut'])
    assert.deepEqual(sources([link('/other', { rel })]), [])
})

test('icon candidates respect display mode, size, deduplication and the last declaration', () => {
  const links = [
    link('/too-small', { sizes: '16x16' }),
    link('/vector', { sizes: 'any' }),
    link('/larger', { sizes: '48x48' }),
    link('/dark', { media: '(prefers-color-scheme: dark)', sizes: '16x16 32x32' }),
    link('/dark#dup', { sizes: '32x32' }),
    link('/light', { media: '(prefers-color-scheme: light)', sizes: '32x32' }),
  ]
  assert.deepEqual(
    sources(links),
    ['/dark', '/vector', '/larger'].map((path) => origin + path),
  )
  assert.deepEqual(sources([link('/first'), link('/second')]), [origin + '/second', origin + '/first'])
  assert.deepEqual(sources([link('/old', { sizes: '32x32' }), ...Array(16).fill(link('/current'))]), [
    origin + '/current',
  ])
})

test('inline icon data stays local and has encoded and decoded size limits', async () => {
  const signal = new AbortController().signal
  const local = (url) => readIcon(url, signal, () => assert.fail('requested inline icon'))
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><title>ø</title></svg>'
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  const [source] = sources([link(url)])
  const blob = await local(source)
  assert.equal(blob.type, 'image/svg+xml')
  assert.equal(await blob.text(), svg)
  const percent = await local('data:image/svg+xml,%3Csvg%20width="100%"/%3E')
  assert.equal(await percent.text(), '<svg width="100%"/>')
  const encoded = await local('data:image/vnd.microsoft.icon;base64,AAECA/8=')
  assert.deepEqual(await encoded.bytes(), Uint8Array.of(0, 1, 2, 3, 255))
  assert.equal(await local('data:image/png;base64,'), undefined)
  assert.equal(await local('data:image/svg+xml,' + 'a'.repeat(262145)), undefined)
  assert.deepEqual(sources([link('data:image/png;base64,' + 'A'.repeat(384 * 1024))]), [])
  await assert.rejects(() => local('data:image/png;base64,!'))
})

test('network icon requests omit credentials and referrers, disallow redirects and skip the cache', async () => {
  const signal = new AbortController().signal
  for (const type of [
    'image/png',
    'image/x-icon',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'image/svg+xml',
  ]) {
    const blob = await readIcon(address, signal, async (url, options) => {
      assert.equal(url, address)
      assert.deepEqual(options, {
        signal,
        mode: 'same-origin',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        cache: 'no-store',
      })
      return new Response('body', { headers: { 'content-type': type.toUpperCase() + ';charset=UTF-8' } })
    })
    assert.equal(blob.type, type)
    assert.equal(await blob.text(), 'body')
  }
})

test('icon downloads stop on bad headers or oversized chunks even when content length is missing or incorrect', async () => {
  const signal = new AbortController().signal
  const max = 256 * 1024
  const headers = { 'content-type': 'image/png' }
  for (const [meta, status, size] of [
    [{ 'content-type': 'text/html' }, 200, 1],
    [headers, 404, 1],
    [{ ...headers, 'content-length': String(max + 1) }, 200, 1],
    [headers, 200, max + 1],
    [{ ...headers, 'content-length': '1' }, 200, max + 1],
  ]) {
    let cancelled = false
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(Uint8Array.of(0))
          controller.enqueue(new Uint8Array(size - 1))
        },
        cancel() {
          cancelled = true
        },
      }),
      { headers: meta, status },
    )
    assert.equal(await readIcon(address, signal, async () => response), undefined)
    assert.ok(cancelled)
  }
  const exact = await readIcon(address, signal, async () => new Response(new Uint8Array(max), { headers }))
  assert.equal(exact.size, max)
  assert.equal(await readIcon(address, signal, async () => new Response(null, { headers })), undefined)
})

test('aborted icon work cannot start requests or complete a partial download', async () => {
  const signal = AbortSignal.abort()
  await assert.rejects(() => readIcon(address, signal, () => assert.fail('already aborted')), {
    name: 'AbortError',
  })
  const stop = new AbortController()
  let cancelled = false
  const response = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(Uint8Array.of(1))
      },
      pull() {
        stop.abort()
      },
      cancel() {
        cancelled = true
      },
    }),
    { headers: { 'content-type': 'image/png' } },
  )
  await assert.rejects(() => readIcon(address, stop.signal, async () => response), { name: 'AbortError' })
  assert.ok(cancelled)
})
