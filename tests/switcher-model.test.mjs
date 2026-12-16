import assert from 'node:assert/strict'
import test from 'node:test'
import {
  moveSwitch,
  readSwitchMode,
  RecentTabs,
  switchColumns,
  switchPageSize,
  validSwitchAction,
} from '../src/switcher-model.ts'

test('only known Ctrl+Tab preferences persist and damaged settings use tab order', () => {
  for (const mode of ['ordered', 'instant', 'recent']) assert.equal(readSwitchMode(mode), mode)
  for (const invalid of [null, undefined, true, 1, {}, ['instant'], 'Recent', 'recent ', ''])
    assert.equal(readSwitchMode(invalid), 'ordered')
})

test('switcher accepts only an exact action with valid own fields', () => {
  for (const action of [
    { type: 'cancel' },
    { type: 'open', tab: 1 },
    { type: 'open', tab: Number.MAX_SAFE_INTEGER },
    { type: 'page', step: -1 },
    { type: 'page', step: 1 },
    { type: 'order', value: 'ordered' },
    { type: 'order', value: 'recent' },
  ]) {
    assert.ok(validSwitchAction(Object.freeze(action)))
    assert.equal(validSwitchAction({ ...action, id: 'foreign' }), false)
    assert.equal(validSwitchAction({ ...action, [Symbol()]: 'extra' }), false)
    assert.equal(validSwitchAction(Object.create(action)), false)
  }
  for (const value of [
    null,
    undefined,
    'cancel',
    true,
    [],
    {},
    { type: 'close' },
    { type: 'open' },
    { type: 'order', value: 'instant' },
    { type: 'order', value: ['recent'] },
    { type: 'page', step: 0 },
    { type: 'page', step: 2 },
    { type: 'page', step: '1' },
    Object.assign(Object.create({ tab: 42 }), { type: 'open', id: 21 }),
    Object.assign(Object.create({ type: 'cancel' }), { name: 'cancel' }),
  ])
    assert.equal(validSwitchAction(value), false)
  for (const tab of [-1, 0, '1', 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, null])
    assert.equal(validSwitchAction({ type: 'open', tab }), false)
})

test('repeated activity, background creation and strip reordering do not invent visits', () => {
  const recent = new RecentTabs()
  const ids = Object.freeze([24, 83, 16, 11, 42])
  recent.observe('read', [83], 83)
  recent.observe('read', ids, 83)
  assert.equal(recent.previous('read', ids, 83), undefined)
  assert.deepEqual(recent.order('read', ids, 83, 'recent'), [83, 24, 16, 11, 42])
  for (const active of [11, 16, 83, 83]) recent.observe('read', ids, active)
  assert.deepEqual(recent.order('read', ids, 83, 'recent'), [83, 16, 11, 24, 42])
  const moved = [42, 16, 11, 24, 83]
  recent.observe('read', moved, 83)
  assert.deepEqual(recent.order('read', moved, 83, 'recent'), [83, 16, 11, 42, 24])
  const strip = recent.order('read', moved, 83, 'ordered')
  assert.deepEqual(strip, moved)
  assert.notEqual(strip, moved)
  assert.equal(recent.previous('read', moved, 83), 16)
  recent.observe('read', moved, 16)
  assert.equal(recent.previous('read', moved, 16), 83)
})

test('previous skips closed tabs, prunes moved IDs and never falls through to an unvisited tab', () => {
  const recent = new RecentTabs()
  const ids = [18, 30, 66, 72]
  for (const active of [66, 30, 72]) recent.observe('read', ids, active)
  assert.equal(recent.previous('read', [72, 18, 66], 72), 66)
  assert.deepEqual(recent.order('read', [72, 18, 66], 72, 'recent'), [72, 66, 18])
  recent.observe('read', [72, 18], 72)
  recent.observe('read', ids, 72)
  assert.equal(recent.previous('read', ids, 72), undefined)
  assert.deepEqual(recent.order('read', ids, 72, 'recent'), [72, 18, 30, 66])
  recent.observe('read', [], 72)
  assert.equal(recent.previous('read', ids, 66), undefined)
  assert.deepEqual(recent.order('read', [], 72, 'recent'), [])
})

test('Space order is independent, a removed Private session starts empty even for the same IDs', () => {
  const recent = new RecentTabs()
  const ids = [1, 2, 3, 4]
  for (const space of ['read', 'study', 'private']) {
    recent.observe(space, ids, { read: 2, study: 3, private: 4 }[space])
    recent.observe(space, ids, 1)
  }
  assert.equal(recent.previous('private', ids, 1), 4)
  recent.remove('private')
  recent.observe('private', ids, 1)
  assert.equal(recent.previous('private', ids, 1), undefined)
  assert.deepEqual(recent.order('private', ids, 1, 'recent'), ids)
  assert.equal(recent.previous('read', ids, 1), 2)
  assert.equal(recent.previous('study', ids, 1), 3)
})

const cards = (count) => Object.freeze(Array.from({ length: count }, (_, i) => i * 7 + 11))
const state = (ids, selected) => Object.freeze({ id: 'deck', ids, selected, held: true, order: 'recent' })

test('next and previous cycle real IDs in the frozen order without changing activation', () => {
  const ids = cards(9)
  const recent = new RecentTabs()
  for (const active of [ids[4], ids[8], ids[3]]) recent.observe('work', ids, active)
  const order = Object.freeze(recent.order('work', ids, ids[3], 'recent'))
  const start = state(order, ids[3])
  assert.equal(moveSwitch(start, 'next'), ids[8])
  assert.equal(moveSwitch(start, 'previous'), ids[7])
  assert.equal(moveSwitch(state(order, ids[7]), 'next'), ids[3])
  assert.equal(moveSwitch(start, 'last'), ids[7])
  assert.equal(moveSwitch(state(order, ids[7]), 'first'), ids[3])
  assert.equal(recent.previous('work', ids, ids[3]), ids[8])
})

test('column movement wraps without losing position on short rows or partial pages', () => {
  assert.equal(switchColumns, 4)
  for (let count = 1; count <= 35; count++) {
    const ids = cards(count)
    for (let i = 0; i < count; i++) {
      const current = state(ids, ids[i])
      const down = moveSwitch(current, 'down')
      const up = moveSwitch(current, 'up')
      assert.equal(ids.indexOf(down) % switchColumns, i % switchColumns)
      assert.equal(ids.indexOf(up) % switchColumns, i % switchColumns)
      if (i >= switchColumns) assert.equal(up, ids[i - switchColumns])
      if (i + switchColumns < count) assert.equal(down, ids[i + switchColumns])
      assert.equal(moveSwitch(state(ids, up), 'down'), ids[i])
      assert.equal(moveSwitch(state(ids, down), 'up'), ids[i])
    }
  }
})

test('page controls keep the card offset, clamp to a short last page and stop at boundaries', () => {
  assert.equal(switchPageSize, 8)
  const ids = cards(19)
  const next = (index) => moveSwitch(state(ids, ids[index]), 'pageNext')
  const back = (index) => moveSwitch(state(ids, ids[index]), 'pagePrevious')
  assert.equal(back(7), ids[7])
  assert.equal(next(7), ids[15])
  assert.equal(next(8), ids[16])
  assert.equal(next(15), ids[18])
  assert.equal(next(17), ids[17])
  assert.equal(back(18), ids[10])
  assert.equal(back(8), ids[0])
})

test('a stale card, empty deck or single tab never produces an unintended destination', () => {
  for (const ids of [[], [11], [25, 26, 27]]) {
    const current = state(ids, 11)
    for (const step of ['next', 'previous', 'up', 'down', 'first', 'last', 'pageNext', 'pagePrevious'])
      assert.equal(moveSwitch(current, step), 11)
  }
})
