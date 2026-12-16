import assert from 'node:assert/strict'
import test from 'node:test'
import { peekBounds, peekShortcut, isPeekAction } from '../src/peek-model.ts'

test('the preview stays between the trusted bars with matching whole-pixel gutters', () => {
  for (const [width, height] of [
    [800, 540],
    [999, 600],
    [1000, 721],
    [1277, 818],
    [1921, 1080],
    [3456, 1900],
  ]) {
    const rect = peekBounds(width, height)
    assert.equal(rect.y, 106)
    assert.ok(Object.values(rect).every(Number.isInteger))
    assert.ok(rect.width <= 1500)
    assert.ok(rect.x >= (width < 1000 ? 12 : 24))
    assert.equal(rect.y + rect.height + 62, height)
    assert.ok(Math.abs(width - rect.width - rect.x * 2) <= 1)
  }
  assert.equal(peekBounds(12, 40).height, 0)
})
test('only explicit preview actions can be sent by the shell', () => {
  for (const action of [
    'new',
    'split',
    'background',
    'close',
    'focus',
    'back',
    'forward',
    'reload',
    'mute',
    'copy',
  ])
    assert.ok(isPeekAction(action))
  for (const action of [
    undefined,
    null,
    12,
    '',
    'keep',
    'NEW',
    'new ',
    ['new'],
    { type: 'new' },
    'https://example.test/',
  ])
    assert.equal(isPeekAction(action), false)
})
test('preview navigation and commit shortcuts leave typing and unmodified Enter alone', () => {
  for (const [key, ctrl, alt, shift, action] of [
    ['enter', true, false, false, 'new'],
    ['enter', true, false, true, 'split'],
    ['enter', true, true, false, 'background'],
    ['arrowright', false, true, false, 'forward'],
    ['arrowleft', false, true, false, 'back'],
    ['r', true, false, false, 'reload'],
    ['f5', false, false, false, 'reload'],
    ['l', true, false, false, 'address'],
    ['f6', false, false, false, 'controls'],
    ['w', true, false, false, 'close'],
    ['escape', false, false, false, 'close'],
    ['m', true, false, true, 'mute'],
    ['c', true, false, true, 'copy'],
    ['enter', true, true, true],
    ['enter', false, false, true],
    ['enter', false, true, false],
    ['c', true, false, false],
  ])
    assert.equal(peekShortcut(key, ctrl, alt, shift), action)
  for (const key of ['w', 'l', 'r', 'm', 'c', 'enter', 'arrowleft', 'arrowright', 'p', ' '])
    assert.equal(peekShortcut(key, false, false, false), undefined)
})
