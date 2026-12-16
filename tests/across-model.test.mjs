import assert from 'node:assert/strict'
import { test } from 'node:test'
import { acrossQuery, acrossQueryLimit, acrossTextLimit, matchAcross } from '../src/across-model.ts'

test('tab searches accept a bounded phrase and reject controls, bidi overrides and malformed input', () => {
  assert.equal(acrossQuery('  quiet\u00a0  harbor\u3000'), 'quiet harbor')
  assert.equal(acrossQuery('👩‍🔬'), '👩‍🔬')
  assert.equal(acrossQuery('a'.repeat(160)).length, acrossQueryLimit)
  for (const raw of [
    null,
    undefined,
    123,
    {},
    ['text'],
    '',
    '   ',
    '\u200B',
    '\ud800',
    'a\u202eb',
    'a\u2066b',
    'a\0b',
    'a\tb',
    'a\nb',
    'x'.repeat(161),
  ]) {
    assert.equal(acrossQuery(raw), '')
    assert.deepEqual(matchAcross('text', raw, false), { count: 0, snippets: [] })
  }
})

test('metacharacters, slashes, markup and repeated patterns remain literal', () => {
  for (const query of ['.*+?^${}()|[]\\', 'a/b', '(a+)+$', '<mark>', '[a-z]', '\\d+', '\\u1234', 'C++']) {
    const text = 'Look for ' + query + ' here'
    assert.deepEqual(matchAcross(text, query, false), {
      count: 1,
      snippets: [{ before: 'Look for ', hit: query, after: ' here' }],
    })
  }
  assert.equal(matchAcross('a'.repeat(acrossTextLimit), '(a+)+$', false).count, 0)
  assert.equal(matchAcross('aaaaa', 'aa', true).count, 2)
})

test('Unicode case matching preserves original hit text and surrounding offsets', () => {
  const text = 'İstanbul · CAFÉ terrace\nCafé\ncafé\ncafe'
  assert.deepEqual(matchAcross(text, 'café', false), {
    count: 3,
    snippets: [
      { before: 'İstanbul · ', hit: 'CAFÉ', after: ' terrace' },
      { before: '', hit: 'Café', after: '' },
      { before: '', hit: 'café', after: '' },
    ],
  })
  assert.equal(matchAcross(text, 'café', true).count, 1)
  assert.equal(matchAcross('οΣ ος οσ', 'σ', false).count, 3)
  assert.equal(matchAcross('東京から京都へ', '京都', false).count, 1)
})

test('phrase matching respects paragraph breaks and previews stay in a single block', () => {
  const text = 'Full text\nDeep sky observations\nDeep\nsky observations'
  assert.deepEqual(matchAcross(text, ' deep   SKY ', false), {
    count: 1,
    snippets: [{ before: '', hit: 'Deep sky', after: ' observations' }],
  })
  assert.equal(matchAcross(text, 'sky', false).count, 2)
})

test('nearby, duplicate and distant hits are counted even after the third distinct preview', () => {
  const text = ['One moon, two moons', 'One moon, two moons', 'Red moon', 'New moon', 'Last moon'].join('\n')
  assert.deepEqual(matchAcross(text, 'moon', false), {
    count: 7,
    snippets: [
      { before: 'One ', hit: 'moon', after: ', two moons' },
      { before: 'Red ', hit: 'moon', after: '' },
      { before: 'New ', hit: 'moon', after: '' },
    ],
  })
})

test('context clipping leaves valid Unicode on both sides and marks omitted text', () => {
  const text = 'early 🌙' + 'a'.repeat(47) + '🇯🇵' + 'b'.repeat(79) + '🌙 late'
  const {
    snippets: [preview],
  } = matchAcross(text, '🇯🇵', false)
  assert.deepEqual(preview, { before: '…' + 'a'.repeat(47), hit: '🇯🇵', after: 'b'.repeat(79) + '…' })
})

test('worst-case single character search respects the page cap and bounds the result size', () => {
  const text = 'a'.repeat(acrossTextLimit) + 'OnlyAfterLimit'
  const hits = matchAcross(text, 'a', false)
  assert.equal(hits.count, 200000)
  assert.ok(hits.snippets.length <= 3)
  assert.ok(JSON.stringify(hits).length < 700)
  assert.deepEqual(matchAcross(text, 'OnlyAfterLimit', false), { count: 0, snippets: [] })
})
