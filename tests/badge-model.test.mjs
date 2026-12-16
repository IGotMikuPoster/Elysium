import assert from 'node:assert/strict'
import test from 'node:test'
import {
  badgeColors,
  badgeInk,
  badgePalette,
  badgeSymbols,
  suggestedBadge,
  validBadge,
} from '../src/badge-model.ts'

test('all built-in site icon choices survive a preferences round trip', () => {
  for (const color of badgeColors)
    for (const symbol of badgeSymbols) {
      const badge = { color, symbol, letter: '7' }
      assert.ok(validBadge(JSON.parse(JSON.stringify(badge))))
    }
})

test('icon settings accept only known choices and a single capital letter or digit', () => {
  const valid = { color: 'mint', symbol: 'rocket', letter: 'M' }
  assert.ok(validBadge(valid))
  for (const bad of [
    null,
    undefined,
    [],
    3,
    'mint',
    Object.create(valid),
    Object.assign([], valid),
    { color: 'mint', symbol: 'rocket' },
    { ...valid, extra: true },
    { ...valid, color: 'constructor' },
    { ...valid, color: '#888888' },
    { ...valid, color: ['mint'] },
    { ...valid, symbol: 'toString' },
    { ...valid, symbol: null },
    { ...valid, symbol: ['rocket'] },
    ...['', 'L\n', 'ZZ', 'ß', 't', '٠', 'Ⅶ', '<', '1\u202e', 7, ['A']].map((letter) => ({
      ...valid,
      letter,
    })),
  ])
    assert.equal(validBadge(bad), false)
})

test('monograms stay consistent across visits and work without a normal domain name', () => {
  assert.deepEqual(suggestedBadge('www.Sketch.test'), suggestedBadge('sketch.test'))
  for (const [host, letter] of [
    ['www.Sketch.test', 'S'],
    ['wiki.test', 'W'],
    ['_music.test', 'M'],
    ['192.0.2.1', '1'],
    ['[::1]', '1'],
    ['[::]', 'E'],
  ]) {
    const badge = suggestedBadge(host)
    assert.ok(validBadge(badge))
    assert.equal(badge.symbol, 'letter')
    assert.equal(badge.letter, letter)
  }
  const names = ['library', 'concert', 'cafe', 'plane', 'desk', 'tunes', 'read']
  assert.ok(new Set(names.map((name) => suggestedBadge(name + '.test').color)).size > 3)
})

test('small symbols and letters have high contrast on every site icon swatch', () => {
  function luminance(color) {
    const [r, g, b] = color
      .slice(1)
      .match(/../g)
      .map((hex) => {
        const value = Number.parseInt(hex, 16) / 255
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  for (const color of badgeColors) {
    const ratio = (luminance(badgePalette[color]) + 0.05) / (luminance(badgeInk) + 0.05)
    assert.ok(ratio >= 7, color + ' contrast ' + ratio)
  }
})
