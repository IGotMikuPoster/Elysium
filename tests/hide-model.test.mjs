import assert from 'node:assert/strict'
import test from 'node:test'
import {
  hideCSS,
  validOptions,
  validSelector,
  readHidden,
  addHidden,
  editHidden,
  maxHidden,
  maxHiddenSite,
} from '../src/hide-model.ts'

const rule = { host: 'guide.test', selector: 'aside#newsletter', enabled: true }
const second = { ...rule, selector: 'section.news.offer' }
const sibling = { ...rule, host: 'www.guide.test' }
const original = [rule, second, sibling].map((entry) => Object.freeze(entry))
const request = (type) => ({ type, host: rule.host, selector: rule.selector })

test('personal cosmetic rules accept short anchored paths only', () => {
  for (const selector of [
    'div#more',
    'aside.news-offer',
    'aside.banner.top:nth-of-type(4)',
    'nav > div#sponsor > a:nth-of-type(12)',
    'section.list > ul > li:nth-of-type(999)',
  ])
    assert.ok(validSelector(selector), selector)
  for (const selector of [
    undefined,
    null,
    3,
    [],
    {},
    '',
    'html.page',
    'body > div.ad',
    'main#page',
    'input.message',
    'form#user',
    'textarea#notes',
    'div',
    'a:nth-of-type(2)',
    'div:nth-of-type(0).promo',
    'a.banner:nth-of-type(1000)',
    'div#1name',
    'div#ad12345',
    'div.class.other.more',
    'div.name > span > a > b > em > i > strong',
    'div.' + 'a'.repeat(49),
    'div#tag[data-key]',
    'div.ad, p.notice',
    'div.active\n',
    'div.ad::before',
    'section *',
    'div#box { color: red }',
    'a#name/*x*/',
    'section.slot > ' + ('div.' + 'x'.repeat(46) + ' > ').repeat(4) + 'section#closing',
  ])
    assert.equal(validSelector(selector), false, JSON.stringify(selector))
  assert.equal(hideCSS(['html.site', 'div']), '')
  const style = hideCSS([rule.selector, second.selector, 'body'])
  assert.ok(style.includes(rule.selector) && style.includes(second.selector) && !style.includes('body'))
  assert.match(style, /display: none !important/)
})

test('candidates must point at distinct, individually matched elements', () => {
  const item = { selector: rule.selector, matches: 1 }
  assert.ok(validOptions([item, { selector: second.selector, matches: 1 }]))
  for (const list of [
    null,
    {},
    [],
    [null],
    [item, item],
    [{ ...item, matches: 2 }],
    [{ ...item, selector: '*' }],
    Array.from({ length: 7 }, (_, i) => ({ selector: 'div#entry' + i, matches: 1 })),
  ])
    assert.equal(validOptions(list), false)
})

test('read preferences preserves exact hosts, drops unknown fields and enforces both limits', () => {
  assert.deepEqual(
    readHidden([
      { ...rule, extra: 3 },
      { ...rule, enabled: false },
      sibling,
      null,
      { ...rule, host: 'HTTPS://bad.test' },
      { ...rule, selector: '*' },
      { ...rule, enabled: 'yes' },
    ]),
    [rule, sibling],
  )
  const entries = Array.from({ length: 300 }, (_, i) => ({ ...rule, selector: 'div#banner' + i }))
  assert.equal(readHidden(entries).length, maxHiddenSite)
  const hosts = entries.map((item, i) => ({ ...item, host: 'sub' + i + '.test' }))
  assert.equal(readHidden(hosts).length, maxHidden)
  assert.ok(addHidden(readHidden(entries), rule.host, 'div#new').error)
  assert.ok(addHidden(readHidden(hosts), rule.host, 'div#new').error)
  assert.ok(addHidden([], rule.host, 'body').error)
  assert.ok(addHidden([], 'invalid host', rule.selector).error)
})

test('undo, toggling, deletion and site-wide removal preserve unrelated rules and ordering', () => {
  assert.ok(addHidden(original, rule.host, rule.selector).error)
  const paused = editHidden(original, undefined, request('toggle')).rules
  assert.deepEqual(paused, [{ ...rule, enabled: false }, second, sibling])
  assert.deepEqual(addHidden(paused, rule.host, rule.selector), original)
  const result = editHidden(paused, original, { type: 'undo' })
  assert.equal(result.undo, true)
  assert.deepEqual(result.rules, original)
  assert.deepEqual(editHidden(original, undefined, { type: 'clear', host: rule.host }).rules, [sibling])
  assert.deepEqual(editHidden(original, undefined, request('remove')).rules, [second, sibling])
  assert.deepEqual(original, [rule, second, sibling])
  for (const input of [
    null,
    {},
    [],
    { type: 'undo' },
    request('clear'),
    request('add'),
    { type: 'clear', host: 'other.test' },
    { ...request('remove'), selector: 'section#missing' },
  ]) {
    assert.ok(editHidden(original, undefined, input).error)
  }
})
