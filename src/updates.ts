import { createHash, verify } from 'node:crypto'
import { mkdtemp, open, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { updateKey } from './update-key.ts'

export const releases = 'https://github.com/IGotMikuPoster/Elysium/releases'
const feed = 'https://raw.githubusercontent.com/IGotMikuPoster/Elysium/main/updates/windows.json'

export type UpdateManifest = {
  version: string
  size: number
  digest: string
  signature: string
}

export type BrowserStatus = {
  version: string
  supported: boolean
  installed: boolean
  http: boolean
  https: boolean
  auto: boolean
  phase: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'installing' | 'error'
  latest?: string
  size?: number
  received?: number
  checked?: number
  error?: string
}

function parts(value: unknown) {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}$/.test(value)) return null
  const numbers = value.split('.').map(Number)
  return numbers.every((n) => n <= 65535) ? numbers : null
}

export function isNewer(version: string, current: string) {
  const a = parts(version),
    b = parts(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}

function encoded(value: unknown, length: number): value is string {
  if (typeof value !== 'string' || value.length !== 4 * Math.ceil(length / 3)) return false
  const bytes = Buffer.from(value, 'base64')
  return bytes.length === length && bytes.toString('base64') === value
}

export function readManifest(value: unknown, key: string = updateKey): UpdateManifest | null {
  if (
    !value ||
    typeof value !== 'object' ||
    Object.keys(value).sort().join(',') !== 'digest,signature,size,version'
  )
    return null
  const { version, size, digest, signature } = value as UpdateManifest
  if (
    !parts(version) ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > 512 * 1024 * 1024 ||
    !encoded(digest, 32) ||
    !encoded(signature, 64)
  )
    return null
  const message = Buffer.from(JSON.stringify({ version, size, digest }))
  try {
    if (!verify('sha256', message, { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64')))
      return null
    return { version, size, digest, signature }
  } catch {
    return null
  }
}

function options(signal: AbortSignal): RequestInit {
  return { signal, redirect: 'manual', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' }
}

export async function checkUpdate(signal: AbortSignal, request = fetch) {
  const response = await request(feed, options(signal))
  const reader = response.body?.getReader()
  if (response.status !== 200 || !reader) throw Error('Update service unavailable')
  const chunks: Buffer[] = []
  let total = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > 4096) {
      await reader.cancel()
      throw Error('Unexpected update information')
    }
    chunks.push(Buffer.from(value))
  }
  const manifest = readManifest(JSON.parse(Buffer.concat(chunks).toString('utf8')))
  if (!manifest) throw Error('Update information could not be verified')
  return manifest
}

// Neither the installer name nor its address comes from the network.
export async function downloadUpdate(
  manifest: UpdateManifest,
  directory: string,
  signal: AbortSignal,
  progress: (bytes: number) => void,
  request = fetch,
) {
  const { version, size, digest } = manifest
  if (!parts(version)) throw Error('Invalid version')
  const name = 'Elysium-' + version + '-Setup-x64.exe'
  const source = releases + '/download/v' + version + '/' + name
  signal.throwIfAborted()
  let response = await request(source, options(signal))
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    await response.body?.cancel()
    const to = new URL(response.headers.get('location') ?? '')
    if (to.origin !== 'https://release-assets.githubusercontent.com' || to.username || to.password)
      throw Error('Unexpected download destination')
    response = await request(to.href, options(signal))
  }
  const length = response.headers.get('content-length')
  if (response.status !== 200 || !response.body || (length !== null && Number(length) !== size)) {
    await response.body?.cancel()
    throw Error('Unexpected installer response')
  }
  const folder = await mkdtemp(join(directory, 'Elysium-Update-'))
  const path = join(folder, name)
  try {
    const file = await open(path, 'wx', 0o600)
    const hash = createHash('sha256')
    let received = 0
    const reader = response.body.getReader()
    try {
      for (;;) {
        signal.throwIfAborted()
        const { value, done } = await reader.read()
        if (done) break
        received += value.byteLength
        if (received > size) throw Error('Installer exceeds advertised size')
        hash.update(value)
        await file.writeFile(value)
        progress(received)
      }
      signal.throwIfAborted()
      if (received !== size || hash.digest('base64') !== digest)
        throw Error('Installer did not match the signed release')
      await file.sync()
    } finally {
      await reader.cancel().catch(() => {})
      await file.close()
    }
    return path
  } catch (error) {
    await rm(folder, { recursive: true, force: true, maxRetries: 3 })
    throw error
  }
}
