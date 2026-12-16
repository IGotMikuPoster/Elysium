import assert from 'node:assert/strict'
import test from 'node:test'
import { linkTarget, previewClick } from '../src/peek-target.ts'

test('only a trusted, single left Alt-click can take over navigation', () => {
  const click = {
    isTrusted: true,
    cancelable: true,
    defaultPrevented: false,
    button: 0,
    detail: 1,
    altKey: true,
    ctrlKey: false,
    shiftKey: false,
    metaKey: false,
  }
  assert.equal(previewClick(click), true)
  for (const change of [
    { isTrusted: false },
    { cancelable: false },
    { defaultPrevented: true },
    { button: 1 },
    { button: 2 },
    { detail: 0 },
    { detail: 2 },
    { altKey: false },
    { ctrlKey: true },
    { shiftKey: true },
    { metaKey: true },
  ]) {
    assert.equal(previewClick({ ...click, ...change }), false)
  }
})

test('hover labels use the parsed host and path and omit the query and fragment', () => {
  assert.deepEqual(linkTarget('https://Sample.test:8080/a%20b/doc?q=words#heading'), {
    host: 'sample.test:8080',
    path: '/a%20b/doc',
  })
  assert.deepEqual(linkTarget('http://[::1]:8020/'), { host: '[::1]:8020', path: '' })
  assert.deepEqual(linkTarget('https://café.test/notes'), { host: 'xn--caf-dma.test', path: '/notes' })
})

test('empty, invalid, non-web and unsupported hover destinations clear the label', () => {
  for (const value of [
    '',
    'not a URL',
    './page',
    'data:text/plain,hello',
    'file:///local',
    'mailto:example@example.test',
    'https://name:password@sample.test/',
    'https://sample.test/' + 'a'.repeat(16384),
  ]) {
    assert.equal(linkTarget(value), undefined)
  }
})
