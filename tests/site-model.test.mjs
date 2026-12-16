import assert from 'node:assert/strict'
import test from 'node:test'
import {
  changeSite,
  readDefaultZoom,
  readSiteRules,
  siteHost,
  validSiteHost,
  zoomLevels,
} from '../src/site-model.ts'

const host = 'www.atlas.test'
const other = 'atlas.test'
const empty = Object.freeze({
  defaultZoom: 100,
  siteRules: Object.freeze([]),
  allowedSites: Object.freeze([]),
})
const stored = Object.freeze({
  defaultZoom: 110,
  siteRules: Object.freeze([
    Object.freeze({ host: other, zoom: 150, muted: true }),
    Object.freeze({ host, motion: true, awake: true }),
  ]),
  allowedSites: Object.freeze([other, host, 'charts.test']),
})

test('URL hostname extraction preserves exact host boundaries and canonical spelling', () => {
  for (const [url, expected] of [
    ['https://WWW.Atlas.test:8443/path?q=abc#hello', host],
    ['http://www.atlas.test', host],
    ['http://atlas.test.', 'atlas.test.'],
    ['https://atlas.test/other?host=' + host, other],
    ['https://www.atlas.test.evil.test', 'www.atlas.test.evil.test'],
    ['http://localhost:3000/', 'localhost'],
    ['http://127.1:8080', '127.0.0.1'],
    ['http://[0:0:0:0:0:0:0:1]:81/', '[::1]'],
    ['https://[2001:DB8::7]/', '[2001:db8::7]'],
    ['https://BÜCHER.test/lernen', 'xn--bcher-kva.test'],
  ]) {
    assert.equal(siteHost(url), expected)
    assert.ok(validSiteHost(expected))
  }
  for (const url of [
    null,
    {},
    [host],
    host,
    'about:blank',
    'file:///readme',
    'ftp://atlas.test',
    'https://user:pass@atlas.test',
    'https://atlas.test\\other.test',
    'https://*.test',
    'https://constructor',
  ])
    assert.equal(siteHost(url), undefined)
})

test('stored keys must already be plain canonical hostnames', () => {
  for (const value of [
    null,
    undefined,
    0,
    true,
    [],
    {},
    '',
    ' ',
    'Atlas.test',
    'bücher.test',
    'atlas.test ',
    'atlas.\ntest',
    'https://atlas.test',
    '//atlas.test',
    'user@atlas.test',
    'atlas.test:443',
    'atlas.test/path',
    'atlas.test#fragment',
    'atlas.test?query',
    'atlas.test\\path',
    '%61tlas.test',
    'atlas.test%00',
    '..',
    '.atlas.test',
    'atlas..test',
    'atlas.test..',
    '*.atlas.test',
    'atlas*.test',
    'atlas;test',
    '__proto__',
    'constructor',
    'prototype',
    '127.1',
    '127.0.0.256',
    '[0:0:0:0:0:0:0:1]',
    '::1',
    '[:::]',
    '[::1]:80',
    'a'.repeat(64) + '.test',
    ('a'.repeat(60) + '.').repeat(5),
  ])
    assert.equal(validSiteHost(value), false, String(value))
})

test('only menu zoom percentages are accepted and malformed defaults become 100%', () => {
  assert.equal(zoomLevels[0], 50)
  assert.equal(zoomLevels.at(-1), 250)
  assert.deepEqual(
    zoomLevels,
    [...new Set(zoomLevels)].sort((a, b) => a - b),
  )
  for (const value of zoomLevels) {
    assert.equal(readDefaultZoom(value), value)
    assert.deepEqual(changeSite(empty, undefined, { type: 'defaultZoom', value }), {
      ...empty,
      defaultZoom: value,
    })
    assert.deepEqual(changeSite(empty, host, { type: 'zoom', host, value }).siteRules, [
      { host, zoom: value },
    ])
  }
  for (const value of [0, -50, 37, 100.5, 251, '150', NaN, Infinity, [], undefined, false]) {
    assert.equal(readDefaultZoom(value), 100)
    assert.ok(changeSite(stored, host, { type: 'defaultZoom', value }).error)
    assert.ok(changeSite(stored, host, { type: 'zoom', host, value }).error)
  }
  assert.ok(changeSite(stored, host, { type: 'defaultZoom', value: null }).error)
})

test('restoring keeps the first useful rule for a host and ignores unrelated or malformed data', () => {
  for (const raw of [undefined, null, true, 'sites', {}, { host, muted: true }])
    assert.deepEqual(readSiteRules(raw), [])
  const raw = [
    null,
    [],
    1,
    'entry',
    {},
    { host, muted: false, zoom: '125' },
    { host: other, foo: true },
    { host: 'example.test:8443', awake: true },
    { host: '*.test', motion: true },
    { host, zoom: 125, muted: true, awake: true, motion: true, allow: true, url: 'private' },
    { host, zoom: 250 },
    { host: other, muted: 1, zoom: 999, awake: 'true', motion: true },
    Object.create({ host: 'inherited.test', muted: true }),
    Object.assign(Object.create({ muted: true }), { host: 'ignored.test' }),
  ]
  const result = readSiteRules(raw)
  assert.deepEqual(result, [
    { host, zoom: 125, muted: true, motion: true, awake: true },
    { host: other, motion: true },
  ])
  assert.deepEqual(readSiteRules(result), result)
  assert.notEqual(result[0], raw[9])
})

test('the active host may opt in, while disabling the last setting leaves no hostname record', () => {
  const set = (key, value) => ({ type: 'set', host, key, value })
  for (const key of ['muted', 'motion', 'awake', 'allow']) {
    assert.deepEqual(changeSite(empty, host, set(key, false)), empty)
    const prefs = changeSite(empty, host, set(key, true))
    if (key === 'allow') assert.deepEqual(prefs, { ...empty, allowedSites: [host] })
    else assert.deepEqual(prefs, { ...empty, siteRules: [{ host, [key]: true }] })
    assert.deepEqual(changeSite(prefs, host, set(key, true)), prefs)
    assert.deepEqual(changeSite(prefs, undefined, set(key, false)), empty)
  }
  assert.deepEqual(changeSite(empty, host, { type: 'zoom', host, value: null }), empty)
  assert.deepEqual(changeSite(empty, host, { type: 'reset', host }), empty)
})

test('editing one saved hostname leaves siblings and the original frozen preferences untouched', () => {
  const changed = changeSite(stored, undefined, { type: 'set', host: other, key: 'motion', value: true })
  assert.deepEqual(changed.siteRules, [
    { host: other, zoom: 150, muted: true, motion: true },
    stored.siteRules[1],
  ])
  const less = changeSite(changed, host, { type: 'zoom', host: other, value: null })
  assert.deepEqual(less.siteRules, [{ host: other, muted: true, motion: true }, stored.siteRules[1]])
  const allowed = changeSite(less, other, { type: 'set', host, key: 'allow', value: false })
  assert.deepEqual(allowed.allowedSites, [other, 'charts.test'])
  assert.deepEqual(allowed.siteRules, less.siteRules)
  assert.deepEqual(changeSite(stored, undefined, { type: 'reset', host }), {
    defaultZoom: 110,
    siteRules: [stored.siteRules[0]],
    allowedSites: [other, 'charts.test'],
  })
  assert.deepEqual(
    changeSite(stored, other, { type: 'set', host: 'charts.test', key: 'muted', value: true }),
    {
      ...stored,
      siteRules: [...stored.siteRules, { host: 'charts.test', muted: true }],
    },
  )
})

test('global zoom changes do not erase explicit per-site zoom or track the active page', () => {
  const prefs = changeSite(stored, 'news.test', { type: 'defaultZoom', value: 150 })
  assert.deepEqual(prefs, { ...stored, defaultZoom: 150 })
  assert.deepEqual(changeSite(prefs, undefined, { type: 'defaultZoom', value: 110 }), stored)
})

test('stale or unrelated sites cannot create, reset or loosen any settings', () => {
  for (const target of ['new.test', 'atlas.test.', 'sub.atlas.test', 'charts.test.invalid']) {
    for (const request of [
      { type: 'set', host: target, key: 'allow', value: true },
      { type: 'set', host: target, key: 'muted', value: true },
      { type: 'zoom', host: target, value: 150 },
      { type: 'reset', host: target },
    ])
      assert.ok(changeSite(stored, host, request).error)
  }
  for (const target of ['*.test', 'ATLAS.TEST', 'atlas.test:80', 'constructor', 'not a host', undefined])
    assert.ok(changeSite(stored, target, { type: 'reset', host: target }).error)
})

test('rejects unknown requests, fields, option keys and non-boolean flag values', () => {
  const edit = { type: 'set', host, key: 'motion', value: true }
  for (const request of [
    undefined,
    null,
    [],
    true,
    {},
    { type: 'clear', host },
    Object.create(edit),
    { ...edit, key: '__proto__' },
    { ...edit, key: 'zoom' },
    { ...edit, key: 'allow', value: 1 },
    { ...edit, key: ['awake'] },
    { ...edit, value: null },
    { ...edit, value: 'true' },
    { ...edit, value: {} },
    { ...edit, extra: 1 },
    { type: 'reset', host, value: true },
    { type: 'defaultZoom', host, value: 100 },
    { type: 'zoom', host, value: null, key: 'muted' },
  ])
    assert.ok(changeSite(stored, host, request).error)
})
