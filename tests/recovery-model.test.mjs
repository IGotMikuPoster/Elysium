import assert from 'node:assert/strict'
import test from 'node:test'
import { isRecoveryAction, recoveryMessage } from '../src/recovery-model.ts'

test('only the five exact recovery actions are accepted', () => {
  for (const action of ['retry', 'stop', 'back', 'edit', 'offline']) assert.ok(isRecoveryAction(action))
  for (const value of [
    null,
    undefined,
    true,
    1,
    '',
    'RETRY',
    'reload',
    'retry ',
    'proceed',
    'open',
    ['back'],
    { type: 'edit' },
    new String('retry'),
    {
      toString() {
        throw new Error('unexpected coercion')
      },
    },
  ])
    assert.equal(isRecoveryAction(value), false)
})

test('bare and net-prefixed Chromium errors get the same concise recovery message', () => {
  const examples = {
    offline: ['ERR_INTERNET_DISCONNECTED'],
    address: [
      'ERR_NAME_NOT_RESOLVED',
      'ERR_NAME_RESOLUTION_FAILED',
      'ERR_ADDRESS_INVALID',
      'ERR_INVALID_URL',
    ],
    timeout: ['ERR_TIMED_OUT', 'ERR_DNS_TIMED_OUT', 'ERR_CONNECTION_TIMED_OUT'],
    connection: [
      'ERR_CONNECTION_REFUSED',
      'ERR_CONNECTION_RESET',
      'ERR_CONNECTION_CLOSED',
      'ERR_CONNECTION_ABORTED',
      'ERR_NETWORK_CHANGED',
      'ERR_EMPTY_RESPONSE',
      'ERR_PROXY_CONNECTION_FAILED',
      'ERR_ADDRESS_UNREACHABLE',
    ],
    secure: [
      'ERR_CERT_DATE_INVALID',
      'ERR_CERT_AUTHORITY_INVALID',
      'ERR_CERT_COMMON_NAME_INVALID',
      'ERR_CERT_REVOKED',
      'ERR_SSL_PROTOCOL_ERROR',
      'ERR_SSL_VERSION_OR_CIPHER_MISMATCH',
      'ERR_CERTIFICATE_TRANSPARENCY_REQUIRED',
      'ERR_SSL_CLIENT_AUTH_CERT_NEEDED',
    ],
    blocked: [
      'ERR_BLOCKED_BY_CLIENT',
      'ERR_BLOCKED_BY_ADMINISTRATOR',
      'ERR_BLOCKED_BY_RESPONSE',
      'ERR_UNSAFE_PORT',
    ],
    other: ['ERR_TOO_MANY_REDIRECTS', 'ERR_FAILED', 'ERR_INVALID_RESPONSE', 'ERR_CACHE_MISS'],
  }
  for (const [kind, codes] of Object.entries(examples)) {
    for (const code of codes) {
      const message = recoveryMessage(code)
      assert.deepEqual(recoveryMessage('net::' + code), message)
      assert.equal(message.kind, kind, code)
      assert.equal(message.code, code)
      assert.ok(message.title.length > 0 && message.title.length <= 40)
      assert.ok(message.detail.length > 0 && message.detail.length <= 100)
      assert.doesNotMatch(message.title + message.detail, /ERR_|https?:|[;:]/)
    }
  }
})

test('secure and blocked messages offer no bypass or assumptions about a particular blocker', () => {
  for (const code of ['ERR_CERT_AUTHORITY_INVALID', 'ERR_SSL_PROTOCOL_ERROR', 'ERR_BLOCKED_BY_CLIENT']) {
    const { title, detail } = recoveryMessage(code)
    assert.doesNotMatch(title + detail, /ignore|proceed|disable|turn off|ad blocker|bypass/i)
  }
})

test('renderer exits and empty previews have specific messages without fabricated error codes', () => {
  const gone = recoveryMessage('RENDERER_GONE')
  assert.deepEqual(gone, recoveryMessage('Tab stopped responding'))
  assert.equal(gone.kind, 'crash')
  assert.equal(gone.code, undefined)
  assert.match(gone.detail, /unsaved/i)
  const preview = recoveryMessage('No page was loaded. The request may have stopped or returned a download.')
  assert.match(preview.detail, /download/i)
  assert.equal(preview.code, undefined)
})

test('unexpected descriptions and malformed error codes never echo into the browser interface', () => {
  const fallback = recoveryMessage('')
  assert.equal(fallback.kind, 'other')
  assert.equal(fallback.code, undefined)
  for (const input of [
    null,
    undefined,
    false,
    42,
    [],
    ['ERR_FAILED'],
    { code: 'ERR_FAILED' },
    'constructor',
    '__proto__',
    'Page unavailable',
    'https://test.invalid/?q=private',
    'ERR_PERSONAL_PATH',
    'ERR_CERT_UNKNOWN_ID',
    'net::ERR_UNKNOWN',
    'net::net::ERR_FAILED',
    'ERR_FAILED\n',
    'ERR_FAILED\0',
    'err_failed',
    '<b>ERR_FAILED</b>',
    'net::ERR_NAME_NOT_RESOLVED at https://private.test/',
    'ERR_' + 'X'.repeat(10000),
  ])
    assert.deepEqual(recoveryMessage(input), fallback)
})
