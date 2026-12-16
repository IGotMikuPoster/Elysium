import assert from 'node:assert/strict'
import test from 'node:test'
import { TabSwitcher } from '../src/tab-switcher.ts'

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const log = []
  const controller = new TabSwitcher({
    reveal: () => log.push('reveal'),
    changed: () => log.push('update'),
    finish: (id) => log.push(id ?? 'cancel'),
  })
  const ids = [1, 2, 3, 4]
  for (const id of [1, 3, 2]) controller.sync('home', ids, id)
  const press = (key, mod = {}) => controller.input({ type: 'keyDown', key, ...mod })
  const release = () => controller.input({ type: 'keyUp', key: 'Control' })
  const tick = () => t.mock.timers.tick(250)
  return { controller, ids, log, press, release, tick }
}

test('quick switches commit once without showing the overlay or activating intermediate tabs', (t) => {
  const { controller, log, press, release, tick } = setup(t)
  controller.cycle('ordered', false)
  assert.equal(controller.pending, true)
  assert.equal(controller.snapshot, undefined)
  assert.equal(press('Tab', { control: true }), true)
  assert.deepEqual(log, [])
  assert.equal(release(), true)
  assert.equal(release(), false)
  tick()
  assert.deepEqual(log, [4])
})

test('reversing a quick switch to the origin and cancelling before reveal leave the page alone', (t) => {
  const { controller, log, press, release, tick } = setup(t)
  controller.cycle('ordered', true)
  press('Tab', { control: true })
  release()
  controller.cycle('recent', false)
  press('Escape')
  release()
  tick()
  assert.deepEqual(log, [])
})

test('a held recent list is stable through repeated keypresses and metadata updates', (t) => {
  const { controller, ids, log, press, release, tick } = setup(t)
  controller.cycle('recent', false)
  tick()
  assert.deepEqual(controller.snapshot.ids, [2, 3, 1, 4])
  assert.equal(controller.snapshot.selected, 3)
  controller.sync('home', [...ids], 2)
  press('Tab', { control: true })
  assert.equal(controller.snapshot.selected, 1)
  assert.equal(press('w', { control: true }), true)
  assert.equal(controller.previous, 3)
  press('Tab', { control: true, shift: true })
  assert.equal(controller.input({ type: 'keyUp', key: 'Shift' }), false)
  release()
  assert.deepEqual(log, ['reveal', 'update', 'update', 3])
  assert.equal(controller.snapshot, undefined)
})

test('a changed tab set, active tab, order or Space invalidates both pending and visible gestures', (t) => {
  const { controller, ids, log, release, tick } = setup(t)
  for (const changed of [
    ['home', ids.slice(0, 3), 2],
    ['home', ids, 3],
    ['home', [2, 1, 3, 4], 2],
    ['other', ids, 2],
  ]) {
    controller.sync('home', ids, 2)
    controller.cycle('ordered', false)
    controller.sync(...changed)
    tick()
    assert.equal(release(), false)
    controller.sync('home', ids, 2)
    controller.open('ordered')
    const { id } = controller.snapshot
    controller.sync(...changed)
    assert.equal(controller.snapshot, undefined)
    controller.action(id, { type: 'open', tab: 1 })
  }
  assert.deepEqual(log, [])
})

test('a manual switch needs explicit confirmation and ignores stale, malformed or missing targets', (t) => {
  const { controller, press, release, log } = setup(t)
  controller.open('instant')
  const { id } = controller.snapshot
  assert.equal(controller.snapshot.order, 'ordered')
  assert.equal(release(), false)
  assert.equal(press('Enter'), false)
  assert.equal(press('Tab'), false)
  controller.action(id, { type: 'open', tab: 100 })
  controller.action(id, { type: 'open', tab: '1' })
  controller.action(id, { type: 'order', value: 'recent' })
  assert.equal(controller.snapshot.selected, 2)
  press('Escape')
  controller.open('ordered')
  controller.action(id, { type: 'open', tab: 1 })
  controller.action(controller.snapshot.id, { type: 'open', tab: 4 })
  assert.deepEqual(log, ['update', 'cancel', 4])
})

test('one tab has no cycling target and an explicit reset cancels any delayed reveal', (t) => {
  const { controller, log, tick, release } = setup(t)
  controller.cycle('ordered', false)
  controller.reset()
  tick()
  assert.equal(release(), false)
  controller.sync('solo', [9], 9)
  controller.cycle('recent', false)
  tick()
  assert.equal(controller.previous, undefined)
  assert.equal(controller.snapshot, undefined)
  assert.deepEqual(log, [])
})
