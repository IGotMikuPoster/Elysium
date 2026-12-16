import assert from 'node:assert/strict'
import test from 'node:test'
import { themes } from '../src/shared.ts'
import {
  MAX_THEME_NAME,
  MAX_THEMES,
  isTheme,
  isThemeId,
  paletteFor,
  presets,
  readCustomThemes,
  themeColors,
  validateTheme,
} from '../src/theme-model.ts'

const id = (n) => 'custom-b5cb0d26-f9db-438d-b15a-' + String(n).padStart(12, '0')
const draft = { name: 'Moon garden', base: '#081514', accent: '#a1ffcc', glow: '#448766' }
const saved = { id: id(1), ...draft }

test('only an exact preset or a saved local theme ID can be applied', () => {
  const library = [saved]
  assert.ok(isTheme('Pearl', []))
  assert.ok(isTheme(saved.id, library))
  assert.ok(isThemeId(id(2)))
  assert.equal(isTheme(id(2), library), false)
  for (const value of [
    null,
    1,
    [],
    {},
    'pearl',
    'custom-',
    id(1).toUpperCase(),
    id(1) + 'x',
    id(1).slice(7),
    '__proto__',
    'constructor',
    saved.name,
  ]) {
    assert.equal(isThemeId(value), false)
    assert.equal(isTheme(value, library), false)
  }
  assert.deepEqual(paletteFor(id(1), library), { base: draft.base, accent: draft.accent, glow: draft.glow })
  assert.deepEqual(paletteFor(id(2), library), presets.Amethyst)
  assert.deepEqual(paletteFor('__proto__', []), presets.Amethyst)
})

test('drafts normalize spacing and case of hex digits and discard untrusted extra fields', () => {
  const raw = { ...saved, extra: true, name: ' Moon\u00a0  garden ', accent: '#A1FFcc' }
  assert.deepEqual(validateTheme(raw, []), { draft })
  for (const name of ['夕焼け 🌸', 'x'.repeat(MAX_THEME_NAME)]) {
    assert.equal(validateTheme({ ...draft, name }, []).draft.name, name)
  }
  for (const value of [null, 1, undefined, {}, [], '']) assert.ok(validateTheme(value, []).error)
  for (const name of [
    null,
    1,
    {},
    '',
    '  ',
    '\u200b',
    'x'.repeat(MAX_THEME_NAME + 1),
    'A\x00B',
    'A\x7fB',
    'A\u202eB',
    'A\u2069B',
    'A\nB',
    '\ud800',
  ]) {
    assert.ok(validateTheme({ ...draft, name }, []).error)
  }
})

test('edits keep their name but cannot claim another palette or a preset', () => {
  const second = { ...saved, name: 'Breeze', id: id(2) }
  const library = [saved, second]
  assert.deepEqual(validateTheme(draft, library, saved.id), { draft })
  assert.ok(validateTheme(draft, library, id(3)).error)
  assert.ok(validateTheme(draft, library, 'Forest').error)
  for (const name of [' mOOn   garden ', 'Moon garden', ' fOrEst ', 'Ｐearl', 'Ame\u200bthyst']) {
    assert.ok(validateTheme({ ...draft, name }, library).error)
    assert.ok(validateTheme({ ...draft, name }, library, second.id).error)
  }
})

test('every color channel accepts only six-digit hex and incomplete previews emit safe colors', () => {
  for (const channel of ['base', 'accent', 'glow']) {
    for (const value of [
      null,
      0,
      [],
      ['#123456'],
      {},
      '',
      'red',
      '#abc',
      'fff111',
      '#11111111',
      '#gggggg',
      '#123456\n',
      'var(--ink)',
      'url(image)',
    ]) {
      const bad = { ...draft, [channel]: value }
      assert.ok(validateTheme(bad, []).error)
      const { tone, ...colors } = themeColors(bad)
      for (const color of Object.values(colors)) assert.match(color, /^#[a-f0-9]{6}$/)
    }
  }
})

test('loading skips invalid records and duplicate IDs or names and bounds the library', () => {
  for (const value of [null, undefined, {}, 1, 'bad']) assert.deepEqual(readCustomThemes(value), [])
  const second = { ...saved, id: id(2), name: 'Marsh' }
  assert.deepEqual(
    readCustomThemes([
      null,
      {},
      { ...saved, id: 'custom-bad' },
      { ...saved, accent: '#abc' },
      { ...saved, extra: 1 },
      { ...saved, name: 'New' },
      { ...saved, id: id(2) },
      second,
    ]),
    [saved, second],
  )
  const entries = Array.from({ length: MAX_THEMES + 1 }, (_, i) => ({
    ...saved,
    id: id(i),
    name: 'Theme ' + i,
  }))
  const full = readCustomThemes(entries)
  assert.deepEqual(full, entries.slice(0, MAX_THEMES))
  assert.ok(validateTheme(draft, full).error)
  assert.deepEqual(validateTheme(draft, full, full[0].id), { draft })
})

function luminance(hex) {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)
    .map((part) => {
      const channel = parseInt(part, 16) / 255
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function checkContrast(palette) {
  const { tone, ...colors } = themeColors(palette)
  const levels = {}
  for (const [key, color] of Object.entries(colors)) {
    assert.match(color, /^#[a-f0-9]{6}$/)
    levels[key] = luminance(color)
  }
  function check(foreground, background, minimum) {
    const a = levels[foreground]
    const b = levels[background]
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    assert.ok(
      ratio >= minimum,
      `${tone} ${foreground} ${colors[foreground]} on ${background} ${colors[background]} has ratio ${ratio}`,
    )
  }
  for (const surface of ['base', 'card', 'chrome']) {
    for (const foreground of ['ink', 'accent', 'muted']) check(foreground, surface, 4.5)
  }
  check('ink', 'base', 7)
  check('contrast', 'accent', 4.5)
}

test('every preset keeps its base, accent and glow and passes the same contrast checks', () => {
  assert.deepEqual(Object.keys(presets), themes)
  assert.equal(themeColors(presets.Amethyst).cool, '#5253cb')
  for (const name of themes) {
    const palette = paletteFor(name, [])
    const { base, accent, tint, tone } = themeColors(palette)
    assert.deepEqual({ base, accent, glow: tint }, presets[name])
    assert.equal(tone, ['Pearl', 'Blossom', 'Sand', 'Mint'].includes(name) ? 'light' : 'dark')
    checkContrast(palette)
  }
})

test('contrast holds across every gray, saturated colors and a reproducible random sample', () => {
  const hex = (n) => '#' + n.toString(16).padStart(6, '0')
  for (let i = 0; i <= 255; i++) {
    const gray = hex(i * 0x010101)
    checkContrast({ base: gray, accent: gray, glow: gray })
  }
  for (const base of ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff']) {
    checkContrast({ base, accent: base, glow: base })
  }
  let seed = 113
  function next() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return hex(seed >>> 8)
  }
  for (let i = 0; i < 1024; i++) checkContrast({ base: next(), accent: next(), glow: next() })
})
