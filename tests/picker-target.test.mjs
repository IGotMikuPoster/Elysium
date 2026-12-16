import assert from 'node:assert/strict'
import test from 'node:test'
import { validSelector } from '../src/hide-model.ts'
import { pickerTargets, stillMatches } from '../src/picker-target.ts'

// Supply the document's matching nodes explicitly. The desktop suite also
// exercises the selectors against Chromium's DOM and live page mutations.
function fixture() {
  const found = new Map()
  const queries = []
  const doc = {
    querySelectorAll(selector) {
      assert.ok(validSelector(selector))
      queries.push(selector)
      return found.get(selector) ?? []
    },
  }
  const element = (localName, values = {}) => ({
    ownerDocument: doc,
    isConnected: true,
    localName,
    isContentEditable: false,
    id: '',
    classList: [],
    parentElement: null,
    previousElementSibling: null,
    closest: () => null,
    matches: () => false,
    querySelector: () => null,
    get textContent() {
      assert.fail('read page text')
    },
    get value() {
      assert.fail('read field value')
    },
    get href() {
      assert.fail('read link destination')
    },
    ...values,
  })
  return { element, doc, found, queries }
}

test('only unique matches are offered, in order from clicked element to larger containers', () => {
  const { found, element } = fixture()
  const box = element('aside', { id: 'weekend-letter' })
  const link = element('a', { parentElement: box, id: 'join-list', classList: ['red'] })
  found.set('aside#weekend-letter', [box])
  found.set('a#join-list', [link])
  assert.deepEqual(pickerTargets(link), [
    { selector: 'a#join-list', node: link },
    { selector: 'aside#weekend-letter', node: box },
  ])
})

test('require an identifying class or ID and exclude unsafe or long generated names', () => {
  const { found, queries, element } = fixture()
  const box = element('aside', {
    id: 'customer_123456',
    classList: ['id:notice', 'badge12345', 'promo', 'today', 'active'],
  })
  found.set('aside.promo', [box, element('aside')])
  found.set('aside.promo.today', [box])
  assert.deepEqual(pickerTargets(box), [{ selector: 'aside.promo.today', node: box }])
  assert.deepEqual(queries, ['aside.promo', 'aside.promo.today'])
  const anonymous = element('div')
  found.set('div:nth-of-type(1)', [anonymous])
  assert.deepEqual(pickerTargets(anonymous), [])
})

test('a nested anonymous element can use a short path with same-tag sibling positions', () => {
  const { element, found } = fixture()
  const group = element('section', { id: 'news' })
  const previous = element('h2', { previousElementSibling: element('div') })
  const offer = element('div', { parentElement: group, previousElementSibling: previous })
  const selector = 'section#news > div:nth-of-type(2)'
  found.set(selector, [offer])
  found.set('section#news', [group])
  assert.equal(pickerTargets(offer)[0].selector, selector)
  found.set(selector, [offer, element('div')])
  assert.deepEqual(pickerTargets(offer), [{ selector: 'section#news', node: group }])
})

test('verification rejects detached, replaced, ambiguous and newly protected targets', () => {
  const { element, doc, found } = fixture()
  const node = element('section', { id: 'sponsor' })
  const selector = 'section#sponsor'
  found.set(selector, [node])
  const [picked] = pickerTargets(node)
  assert.equal(stillMatches(picked, doc), true)
  assert.equal(stillMatches(picked, fixture().doc), false)
  const replacement = element('section', { id: 'sponsor' })
  for (const matches of [[], [replacement], [node, replacement]]) {
    found.set(selector, matches)
    assert.equal(stillMatches(picked, doc), false)
  }
  found.set(selector, [node])
  node.isConnected = false
  assert.equal(stillMatches(picked, doc), false)
  node.isConnected = true
  node.querySelector = (selector) => (selector.includes('password') ? element('input') : null)
  assert.equal(stillMatches(picked, doc), false)
})

test('protected fields and main containers stop the ancestor walk', () => {
  const { element, found, queries } = fixture()
  const parent = element('div', { id: 'wrapper' })
  found.set('div#wrapper', [parent])
  for (const values of [
    { isContentEditable: true },
    { closest: (selector) => (selector.includes('input') ? parent : null) },
    { matches: (selector) => selector.includes('main') },
    { querySelector: (selector) => (selector.includes('password') ? element('input') : null) },
  ]) {
    const node = element('div', { id: 'blocked', parentElement: parent, ...values })
    assert.deepEqual(pickerTargets(node), [])
  }
  assert.deepEqual(queries, [])
})

test('deep chains stop at six options', () => {
  const { element, found } = fixture()
  let node = null
  for (let i = 0; i < 20; i++) {
    node = element('article', { id: 'item-' + i, parentElement: node })
    found.set('article#item-' + i, [node])
  }
  const targets = pickerTargets(node)
  assert.equal(targets.length, 6)
  assert.equal(targets[5].selector, 'article#item-14')
})
