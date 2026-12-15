import { test } from 'node:test'
import assert from 'node:assert/strict'
import { instantAnswer } from '../src/answers.ts'
import { suggestions } from '../src/suggestions.ts'
import { defaults } from '../src/shared.ts'

const article = { url: 'https://example.test/reader?q=hidden#page', title: 'Résumé reader' }
const old = { url: 'https://notes.test/42', title: 'Review notes' }
const context = {
  space: 'personal',
  active: 1,
  tabs: [
    { id: 1, url: 'https://here.test/', title: 'Now' },
    { id: 2, ...article },
  ],
  prefs: { ...defaults, bookmarks: [article, old] },
}
const index = {
  history: [old, article],
  otherTabs: [{ id: 3, spaceName: 'Work', title: 'Project dashboard', url: 'https://project.test/' }],
}
const find = (query) => suggestions(query, context, index)

test('suggestions prefer live tabs, fold accents and keep query strings out of local captions', () => {
  const results = find('resume')
  assert.deepEqual(
    results.map((item) => item.kind),
    ['web', 'tab'],
  )
  assert.equal(results[1].caption, 'example.test/reader')
  assert.equal(results[1].value, article.url)
  assert.equal(find('@tabs work project')[0].id, 3)
  assert.equal(find('@bookmarks reader')[0].kind, 'bookmark')
  assert.equal(find('@HISTORY notes')[0].value, old.url)
  assert.deepEqual(find('@history no-matches'), [])
  assert.equal(find('https://test.site/')[0].kind, 'open')
  assert.equal(find('!')[0].kind, 'prefix')
  assert.equal(find('@')[1].value, '@bookmarks ')
  assert.deepEqual(find('file:///example'), [])
  assert.deepEqual(find('https://user:pass@test.site/'), [])
})

test('private results exclude regular history and cross-Space tabs even with stale search data', () => {
  const state = { ...context, space: 'private' }
  assert.deepEqual(suggestions('@history', state, index), [])
  assert.deepEqual(suggestions('@tabs project', state, index), [])
})

test('single-use engine shortcuts encode the entire query and do not alter the selected engine', () => {
  assert.equal(
    find('!yt dogs & cats?')[0].value,
    'https://www.youtube.com/results?search_query=dogs%20%26%20cats%3F',
  )
  assert.equal(find('!d two words')[0].value, 'https://duckduckgo.com/?q=two%20words')
  assert.equal(find('!gh site:test')[0].value, 'https://github.com/search?q=site%3Atest')
  assert.equal(find('elephants')[0].engine, 'Google')
})

test('instant answers use precedence, parentheses, powers, percentages and unit conversion', () => {
  for (const [text, expected] of [
    ['2+3*4', '14'],
    ['= 4 × (3 + 2) ÷ 2', '10'],
    ['-2^2', '-4'],
    ['2^3^2', '512'],
    ['.1 + .2', '0.3'],
    ['15% of 80', '12'],
    ['2 * 50%', '1'],
    ['=37.5*8', '300'],
    ['68 °F to °C', '20 C'],
    ['2 days in h', '48 h'],
    ['1 GiB to MiB', '1024 MiB'],
    ['1 mi in km', '1.609344 km'],
    ['1 lb to g', '453.59237 g'],
  ])
    assert.equal(instantAnswer(text)?.label, expected, text)
  for (const text of [
    '=',
    '1/0',
    '1+',
    '2(4)',
    '(2+3',
    'foo()',
    '1 mi to kg',
    'https://example.com/',
    '1+'.repeat(100) + '2',
  ])
    assert.equal(instantAnswer(text), undefined, text)
  assert.deepEqual(find('=invalid'), [])
  assert.equal(find('=3^2').length, 1)
  assert.equal(find('12 km in mi')[0].kind, 'answer')
})

test('copying a clean URL preserves other bytes, duplicate keys and fragments', async () => {
  const { cleanLink } = await import('../src/shared.ts')
  const url = 'https://example.test/a?x=a%20b&x=%2B&utM_medium=ads&%66bclid=abc&empty=&tag=ok#utm_source=keep'
  assert.deepEqual(cleanLink(url), {
    url: 'https://example.test/a?x=a%20b&x=%2B&empty=&tag=ok#utm_source=keep',
    removed: 2,
  })
  assert.equal(cleanLink('https://example.test/?utm_source=x#view').url, 'https://example.test/#view')
  assert.equal(cleanLink('https://example.test/#?utm_source=x').removed, 0)
  assert.equal(cleanLink('https://example.test/?page=1&ref=book').removed, 0)
  assert.equal(cleanLink('file:///test'), null)
})
