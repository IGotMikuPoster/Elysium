import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { ElementPicker } from '../src/element-picker.ts'

function session() {
  const ipc = new EventEmitter()
  const mainFrame = {}
  const sent = [],
    removed = [],
    saved = []
  const pending = Promise.withResolvers()
  let active = true
  const picker = new ElementPicker(
    {
      ipc,
      mainFrame,
      isDestroyed: () => false,
      send: (_, msg) => sent.push(msg),
      insertCSS: () => pending.promise,
      removeInsertedCSS: async (key) => removed.push(key),
    },
    'garden.test',
    () => active,
    () => {},
  )
  const { id } = picker.snapshot
  const use = (type, fields) =>
    picker.run({ type, ...fields }, (host, selector) => {
      saved.push({ host, selector })
      return {}
    })
  const select = (selector = 'aside#notice', frame = mainFrame) =>
    ipc.emit(
      'picked-element',
      { senderFrame: frame },
      {
        id,
        options: [{ selector, matches: 1 }],
      },
    )
  const verify = (ok = true, token = sent.at(-1)?.token, frame = mainFrame) =>
    ipc.emit('picked-confirm', { senderFrame: frame }, { id, token, valid: ok })
  return {
    picker,
    sent,
    removed,
    saved,
    ipc,
    use,
    select,
    verify,
    pending,
    leave: () => {
      active = false
    },
  }
}

test('saving needs a fresh matching response for the selected element of the main frame', async () => {
  const p = session()
  p.picker.begin()
  p.select('div#note', {})
  assert.ok((await p.use('save')).error)
  p.select()
  const save = p.use('save')
  assert.equal(p.sent.at(-1).selector, 'aside#notice')
  assert.ok((await p.use('save')).error)
  p.verify(true, 'old')
  p.verify(true, undefined, {})
  assert.equal(p.picker.snapshot.busy, true)
  assert.deepEqual(p.saved, [])
  p.verify()
  assert.deepEqual(await save, {})
  assert.deepEqual(p.saved, [{ host: 'garden.test', selector: 'aside#notice' }])
  p.picker.dispose()
  assert.equal(p.ipc.listenerCount('picked-element'), 0)
  assert.equal(p.ipc.listenerCount('picked-confirm'), 0)
})

test('replacement, cancellation and rejection revoke a pending save', async () => {
  for (const action of [(p) => p.select('aside#other'), (p) => p.picker.dispose(), (p) => p.verify(false)]) {
    const p = session()
    p.select()
    const save = p.use('save')
    action(p)
    p.verify()
    assert.ok((await save).error)
    assert.deepEqual(p.saved, [])
    assert.equal(p.picker.snapshot.busy, false)
  }
})

test('late preview insertions are removed when the page or selection changes', async () => {
  for (const action of [(p) => p.leave(), (p) => p.select('section#details'), (p) => p.picker.dispose()]) {
    const p = session()
    p.select()
    const preview = p.use('preview', { value: true })
    p.verify()
    await Promise.resolve()
    action(p)
    p.pending.resolve('temporary')
    assert.ok((await preview).error)
    assert.deepEqual(p.removed, ['temporary'])
    assert.equal(p.picker.snapshot.preview, false)
  }
})

test('restarting the picker clears only its preview and selection', async () => {
  const p = session()
  p.select()
  const first = p.use('preview', { value: true })
  p.verify()
  p.pending.resolve('temporary')
  assert.deepEqual(await first, {})
  assert.equal(p.picker.snapshot.preview, true)
  await p.use('retry')
  assert.deepEqual(p.removed, ['temporary'])
  assert.deepEqual(p.picker.snapshot.options, [])
  assert.deepEqual(p.saved, [])
  assert.ok((await p.use('save')).error)
  p.picker.dispose()
  assert.deepEqual(p.removed, ['temporary'])
})
