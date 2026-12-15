import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { navigateTo, httpsOrigin, defaults, webURL } from '../src/shared.ts'
import { loadPrefs } from '../src/store.ts'
import { Vault } from '../src/vault.ts'

const passphrase = 'a disposable test master passphrase'
const save = {
  type: 'save',
  origin: 'https://test.example/sign-in',
  username: 'test-account',
  password: 'a-dummy-login',
}
// Only use an identity wrapper in unit tests to inspect the inner encrypted envelope.
const wrapper = { protect: async (value) => Buffer.from(value), unprotect: async (bytes) => bytes.toString() }
const setup = (t, duration, protector = wrapper) => {
  const dir = mkdtempSync(join(tmpdir(), 'elysium-test-'))
  const file = join(dir, 'test.vault')
  const vault = new Vault(file, protector, () => {}, duration)
  t.after(() => {
    vault.lock()
    rmSync(dir, { recursive: true, force: true })
  })
  return { file, vault }
}

test('URL and search routing', () => {
  assert.equal(navigateTo(' example.com/path ', 'Google'), 'https://example.com/path')
  assert.equal(navigateTo('localhost:3000', 'Google'), 'http://localhost:3000/')
  assert.equal(navigateTo('[::1]:8000', 'Bing'), 'http://[::1]:8000/')
  assert.equal(
    navigateTo('two words & a question?', 'DuckDuckGo'),
    'https://duckduckgo.com/?q=two%20words%20%26%20a%20question%3F',
  )
  assert.equal(navigateTo('test.site:9000', 'Brave'), 'https://test.site:9000/')
  assert.equal(navigateTo('3.14 pi', 'Google'), 'https://www.google.com/search?q=3.14%20pi')
  assert.equal(httpsOrigin('https://Example.COM:8443/path?q=1#test'), 'https://example.com:8443')
  assert.equal(httpsOrigin('http://example.com/'), null)
})
test('non-web protocols and embedded passwords are rejected', () => {
  for (const raw of [
    'file:///notes',
    'javascript:void(0)',
    'elysium://shell/index.html',
    'data:text/plain,abc',
    'ftp://example.com/',
    'https://name:password@example.org/',
    'name:password@example.org',
    '//example.org',
  ]) {
    assert.equal(navigateTo(raw, 'Google'), null)
    assert.equal(webURL(raw), null)
  }
})
test('invalid saved preferences fall back to safe defaults', (t) => {
  const { file } = setup(t)
  writeFileSync(
    file,
    JSON.stringify({
      engine: 'constructor',
      theme: 'invalid',
      shortcuts: [{ title: 'Bad', url: 'file:///docs' }],
    }),
  )
  assert.deepEqual(loadPrefs(file), { ...defaults, shortcuts: [] })
})
test('vault requires OS protection and a long passphrase', async (t) => {
  const { file, vault } = setup(t, undefined, null)
  assert.equal(vault.status, 'unavailable')
  assert.ok((await vault.run({ type: 'create', passphrase })).error)
  assert.equal(existsSync(file), false)
  const { vault: fresh } = setup(t)
  assert.ok((await fresh.run({ type: 'create', passphrase: 'short' })).error)
  assert.equal(fresh.status, 'new')
})
test('entry metadata is encrypted, edits persist and a modified envelope stays locked', async (t) => {
  const { vault, file } = setup(t)
  assert.deepEqual(await vault.run({ type: 'create', passphrase }), { entries: [] })
  assert.ok((await vault.run({ ...save, origin: 'http://test.example' })).error)
  const { entries } = await vault.run(save)
  const [{ id }] = entries
  assert.deepEqual(entries, [{ id, origin: 'https://test.example', username: save.username }])
  const first = readFileSync(file, 'utf8')
  for (const text of [passphrase, save.username, save.password, 'test.example']) assert(!first.includes(text))
  assert.ok((await vault.run(save)).error)
  assert.ok((await vault.run({ ...save, id, origin: 'https://other.example' })).error)
  await vault.run({ ...save, id, password: 'edited-test-value' })
  const box = JSON.parse(readFileSync(file, 'utf8'))
  assert.notEqual(box.nonce, JSON.parse(first).nonce)
  vault.lock()
  assert.ok((await vault.run({ type: 'reveal', id })).error)
  assert.ok((await vault.run({ type: 'create', passphrase })).error)
  assert.ok((await vault.run({ type: 'unlock', passphrase: passphrase + 'wrong' })).error)
  assert.equal(vault.status, 'locked')
  assert.deepEqual(await vault.run({ type: 'unlock', passphrase }), { entries })
  assert.deepEqual(await vault.run({ type: 'reveal', id }), { password: 'edited-test-value' })
  vault.lock()
  const tag = Buffer.from(box.tag, 'base64')
  tag[0] ^= 1
  writeFileSync(file, JSON.stringify({ ...box, tag: tag.toString('base64') }))
  assert.ok((await vault.run({ type: 'unlock', passphrase })).error)
  assert.equal(vault.status, 'locked')
})
test('the idle timer locks and a late unlock cannot override a lock', async (t) => {
  const { vault } = setup(t, 30)
  await vault.run({ type: 'create', passphrase })
  assert.equal(vault.status, 'open')
  await sleep(70)
  assert.equal(vault.status, 'locked')
  const pending = vault.run({ type: 'unlock', passphrase })
  vault.lock()
  assert.ok((await pending).error)
  assert.equal(vault.status, 'locked')
})
test('OS wrapper failure leaves the previous vault intact', async (t) => {
  const protector = { ...wrapper }
  const { vault, file } = setup(t, undefined, protector)
  await vault.run({ type: 'create', passphrase })
  const before = readFileSync(file)
  protector.protect = async () => {
    throw new Error('test failure')
  }
  assert.ok((await vault.run(save)).error)
  assert.deepEqual(readFileSync(file), before)
  assert.deepEqual(await vault.run({ type: 'list' }), { entries: [] })
})
