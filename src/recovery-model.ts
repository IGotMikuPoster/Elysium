const actions = ['retry', 'stop', 'back', 'edit', 'offline'] as const
export type RecoveryAction = (typeof actions)[number]

export function isRecoveryAction(value: unknown): value is RecoveryAction {
  return actions.some((action) => action === value)
}

export type RecoveryMessage = {
  kind: 'offline' | 'address' | 'timeout' | 'connection' | 'secure' | 'blocked' | 'crash' | 'other'
  title: string
  detail: string
  code?: string
}

// Only known Chromium codes belong in the shell. A description may contain
// an address, site text or other details that should never be echoed here.
export function recoveryMessage(error: string): RecoveryMessage {
  const fallback: RecoveryMessage = {
    kind: 'other',
    title: 'Couldn’t load this page',
    detail: 'Check the address or try again in a moment.',
  }
  if (typeof error !== 'string' || error.length > 100) return fallback
  if (error === 'Tab stopped responding' || error === 'RENDERER_GONE')
    return {
      kind: 'crash',
      title: 'This tab stopped working',
      detail: 'Reload the page to start it again. Unsaved changes may be lost.',
    }
  if (error === 'No page was loaded. The request may have stopped or returned a download.')
    return {
      kind: 'other',
      title: 'No page to preview',
      detail: 'The request may have stopped or the link may point to a download.',
    }

  const code = error.startsWith('net::') ? error.slice(5) : error
  switch (code) {
    case 'ERR_INTERNET_DISCONNECTED':
      return {
        kind: 'offline',
        title: 'You appear to be offline',
        detail: 'Check your internet connection and try again when you’re back online.',
        code,
      }
    case 'ERR_NAME_NOT_RESOLVED':
    case 'ERR_NAME_RESOLUTION_FAILED':
    case 'ERR_INVALID_URL':
    case 'ERR_ADDRESS_INVALID':
      return {
        kind: 'address',
        title: 'Can’t find this site',
        detail: 'Check the spelling of the address. If it looks right, try again later.',
        code,
      }
    case 'ERR_TIMED_OUT':
    case 'ERR_CONNECTION_TIMED_OUT':
    case 'ERR_DNS_TIMED_OUT':
      return {
        kind: 'timeout',
        title: 'The request timed out',
        detail: 'The response took too long. Check your connection or try again later.',
        code,
      }
    case 'ERR_NETWORK_CHANGED':
      return {
        kind: 'connection',
        title: 'Your connection changed',
        detail: 'Try again when your network connection is stable.',
        code,
      }
    case 'ERR_CONNECTION_REFUSED':
    case 'ERR_CONNECTION_RESET':
    case 'ERR_CONNECTION_CLOSED':
    case 'ERR_CONNECTION_ABORTED':
    case 'ERR_CONNECTION_FAILED':
    case 'ERR_ADDRESS_UNREACHABLE':
    case 'ERR_EMPTY_RESPONSE':
    case 'ERR_PROXY_CONNECTION_FAILED':
    case 'ERR_TUNNEL_CONNECTION_FAILED':
      return {
        kind: 'connection',
        title: 'Couldn’t reach this site',
        detail: 'Check your connection. If other sites work, try this one again later.',
        code,
      }
    case 'ERR_CERT_COMMON_NAME_INVALID':
    case 'ERR_CERT_DATE_INVALID':
    case 'ERR_CERT_AUTHORITY_INVALID':
    case 'ERR_CERT_CONTAINS_ERRORS':
    case 'ERR_CERT_NO_REVOCATION_MECHANISM':
    case 'ERR_CERT_UNABLE_TO_CHECK_REVOCATION':
    case 'ERR_CERT_REVOKED':
    case 'ERR_CERT_INVALID':
    case 'ERR_CERT_WEAK_SIGNATURE_ALGORITHM':
    case 'ERR_CERT_NON_UNIQUE_NAME':
    case 'ERR_CERT_WEAK_KEY':
    case 'ERR_CERT_NAME_CONSTRAINT_VIOLATION':
    case 'ERR_CERT_VALIDITY_TOO_LONG':
    case 'ERR_CERTIFICATE_TRANSPARENCY_REQUIRED':
    case 'ERR_CERT_KNOWN_INTERCEPTION_BLOCKED':
    case 'ERR_CERT_SELF_SIGNED_LOCAL_NETWORK':
    case 'ERR_SSL_PROTOCOL_ERROR':
    case 'ERR_SSL_VERSION_OR_CIPHER_MISMATCH':
    case 'ERR_SSL_PINNED_KEY_NOT_IN_CERT_CHAIN':
    case 'ERR_SSL_CLIENT_AUTH_CERT_NEEDED':
    case 'ERR_BAD_SSL_CLIENT_AUTH_CERT':
    case 'ERR_PROXY_CERTIFICATE_INVALID':
      return {
        kind: 'secure',
        title: 'Couldn’t connect securely',
        detail: 'Check the site address. If the problem continues, contact the site owner.',
        code,
      }
    case 'ERR_BLOCKED_BY_CLIENT':
    case 'ERR_BLOCKED_BY_ADMINISTRATOR':
    case 'ERR_BLOCKED_BY_RESPONSE':
    case 'ERR_BLOCKED_BY_CSP':
    case 'ERR_BLOCKED_BY_ORB':
    case 'ERR_NETWORK_ACCESS_DENIED':
    case 'ERR_ACCESS_DENIED':
    case 'ERR_CLEARTEXT_NOT_PERMITTED':
    case 'ERR_UNSAFE_REDIRECT':
    case 'ERR_UNSAFE_PORT':
      return {
        kind: 'blocked',
        title: 'This request was blocked',
        detail: 'Check the address or return to the previous page.',
        code,
      }
    case 'ERR_TOO_MANY_REDIRECTS':
      return {
        kind: 'other',
        title: 'Too many redirects',
        detail: 'The site kept sending you to another address. Check the original link.',
        code,
      }
    case 'ERR_FAILED':
    case 'ERR_INVALID_RESPONSE':
    case 'ERR_CACHE_MISS':
    case 'ERR_HTTP_RESPONSE_CODE_FAILURE':
      return { ...fallback, code }
    default:
      return fallback
  }
}
