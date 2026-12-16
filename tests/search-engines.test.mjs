import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  builtins,
  currentSearchTemplate,
  engineFor,
  maxCustomEngines,
  readEngines,
  searchURL,
  validateEngine,
} from '../src/search-engines.ts'

const draft = { name: 'My Docs', alias: '!docs', template: 'https://docs.test/find?q={query}' }
const engine = { id: 'custom-' + randomUUID(), ...draft }

test('built-in IDs and shortcuts keep their original destinations', () => {
  assert.deepEqual(
    builtins.map(({ id, alias }) => [id, alias, searchURL(engineFor(id), 'x y')]),
    [
      ['Google', '!g', 'https://www.google.com/search?q=x%20y'],
      ['DuckDuckGo', '!d', 'https://duckduckgo.com/?q=x%20y'],
      ['Bing', '!b', 'https://www.bing.com/search?q=x%20y'],
      ['Brave', '!br', 'https://search.brave.com/search?q=x%20y'],
      ['YouTube', '!yt', 'https://www.youtube.com/results?search_query=x%20y'],
      ['GitHub', '!gh', 'https://github.com/search?q=x%20y'],
      ['Wikipedia', '!w', 'https://en.wikipedia.org/wiki/Special:Search?search=x%20y'],
    ],
  )
  for (const id of [null, 'toString', '__proto__', 'google', 'custom-foo', engine.id]) {
    assert.equal(engineFor(id), undefined)
  }
  assert.equal(engineFor(engine.id, [engine]), engine)
})

test('drafts normalize display names, shortcuts, origins and %s placeholders', () => {
  assert.deepEqual(
    validateEngine(
      {
        name: '  My   Docs ',
        alias: ' Docs ',
        template: 'HTTPS://DOCS.TEST:443/find?q=%s',
        extra: 'ignored',
      },
      [],
    ),
    { draft },
  )
  const max = { ...draft, name: 'x'.repeat(36), alias: '!a-12345678901234' }
  assert.deepEqual(validateEngine(max, []), { draft: max })
  assert.deepEqual(validateEngine(engine, [engine], engine.id), { draft })
  assert.ok(validateEngine(draft, [], engine.id).error)
  assert.ok(validateEngine(draft, [], 'Google').error)
})

test('names and shortcuts must be printable, distinct and usable in the address bar', () => {
  for (const name of [
    '',
    ' ',
    null,
    'x'.repeat(37),
    'a\nb',
    'a\u202eb',
    '\u200b',
    'gOOgle',
    'Ｇoogle',
    'MY DOCS',
  ]) {
    assert.ok(validateEngine({ ...draft, name, alias: '!other' }, [engine]).error, String(name))
  }
  for (const alias of [
    '',
    null,
    'a'.repeat(17),
    '!1docs',
    '-docs',
    '!!x',
    'a b',
    'a_b',
    'b\n',
    'YT',
    '!Docs',
  ]) {
    assert.ok(validateEngine({ ...draft, name: 'Other', alias }, [engine]).error, String(alias))
  }
})

test('a template requires exactly one placeholder in a path or named parameter value', () => {
  for (const template of [
    null,
    'https://docs.test/find',
    'http://docs.test/find?q={query}',
    'https:///docs.test/find?q={query}',
    'https://@docs.test/?q={query}',
    'https://docs.test:pass@other.test/?q={query}',
    'https://{query}.docs.test/',
    'https://docs.test:%s/',
    'https://docs.test\\other.test/{query}',
    'https://docs.test/path/{query}?s=%s',
    'https://docs.test/path/{unknown}?q={query}',
    'https://docs.test/path?q=x&{query}=1',
    'https://docs.test/path?key{query}=value',
    'https://docs.test/path?={query}',
    'https://docs.test/path?{query}',
    'https://docs.test/path?q={query}#',
    'https://docs.test/path#{query}',
    'https://docs.test/path?q=foo {query}',
    'https://docs.test/\n?q={query}',
    'https://docs.test/%zz?q={query}',
    'https://docs.test/../{query}',
    'https://docs.test/%2e./{query}',
    'https://docs.test/a%2F..%2Fb?q={query}',
    'https://docs.test/' + 'a'.repeat(2048) + '?q={query}',
  ]) {
    assert.ok(validateEngine({ ...draft, template }, []).error, String(template))
    assert.equal(searchURL({ ...engine, template }, 'words'), null, String(template))
  }
})

test('search URLs preserve fixed options and encode user text once', () => {
  const custom = { ...engine, template: 'https://docs.test:8080/?lang=en&q=site%3Aabc+{query}&sort=rank' }
  assert.equal(
    searchURL(custom, '  雪 & ?x=1#%20  '),
    'https://docs.test:8080/?lang=en&q=site%3Aabc+%E9%9B%AA%20%26%20%3Fx%3D1%23%2520&sort=rank',
  )
  assert.equal(searchURL(engine, '\ud800'), 'https://docs.test/find?q=%EF%BF%BD')
  assert.equal(searchURL(engine, '  '), null)
  const fixed = searchURL(custom, 'x').length - 1
  assert.equal(searchURL(custom, 'x'.repeat(16384 - fixed)).length, 16384)
  assert.equal(searchURL(custom, 'x'.repeat(16385 - fixed)), null)
  assert.equal(searchURL(custom, '雪'.repeat(2000)), null)
})

test('path searches preserve the origin and prevent traversal after substitution', () => {
  const custom = { ...engine, template: 'https://café.test/find/%s?lang=en' }
  assert.equal(
    searchURL(custom, '//other.test/a?b#c'),
    'https://xn--caf-dma.test/find/%2F%2Fother.test%2Fa%3Fb%23c?lang=en',
  )
  for (const value of ['.', '..', 'a/../b', '..\\b']) assert.equal(searchURL(custom, value), null)
  assert.equal(searchURL({ ...engine, template: 'https://docs.test/.{query}' }, '.'), null)
  assert.equal(searchURL(engine, '..'), 'https://docs.test/find?q=..')
})

test('damaged entries cannot shadow built-ins or displace valid saved engines', () => {
  assert.deepEqual(readEngines(null), [])
  assert.deepEqual(readEngines({ engine }), [])
  const records = Array.from({ length: 25 }, (_, index) => ({
    ...draft,
    id: 'custom-' + randomUUID(),
    name: 'Example ' + index,
    alias: '!ex' + index,
  }))
  const saved = readEngines([
    null,
    {},
    { ...engine, id: 'Google' },
    { ...engine, id: 'custom-invalid' },
    { ...engine, name: null },
    { ...engine, alias: '!g' },
    { ...engine, template: null },
    { ...records[0], alias: 'EX0', extra: 'ignored' },
    { ...engine, id: records[0].id },
    { ...engine, name: 'example 0' },
    { ...engine, alias: 'EX0' },
    ...records,
  ])
  assert.equal(maxCustomEngines, 24)
  assert.deepEqual(saved, records.slice(0, 24))
  assert.ok(validateEngine(draft, saved).error)
  assert.deepEqual(validateEngine(draft, saved, saved[0].id), { draft })
})

test('results pages offer just their endpoint and a single recognized search key', () => {
  for (const key of ['q', 'query', 'search', 'search_query', 'term', 'SearchTerm', 'keywords', 's']) {
    assert.equal(
      currentSearchTemplate('https://docs.test:8080/find?lang=en&' + key + '=private+words&offset=2#extra'),
      'https://docs.test:8080/find?' + key + '={query}',
    )
  }
  for (const url of [
    'http://docs.test/?q=abc',
    'https://user@docs.test/?q=abc',
    'https://docs.test/?id=abc',
    'https://docs.test/?q=%20',
    'https://docs.test/?q=a&q=b',
    'https://docs.test/?q=a&search=',
    'https://docs.test/?q=a&Q=b',
    'https://docs.test/#q=abc',
  ])
    assert.equal(currentSearchTemplate(url), undefined, url)
})
