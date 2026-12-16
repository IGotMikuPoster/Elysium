import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

if (process.platform !== 'win32') throw new Error('Sign updates on the Windows publisher account.')
const args = process.argv.slice(2)
if (args.length && (args.length !== 1 || args[0] !== '--init'))
  throw new Error('Usage: node scripts/sign-update.mjs [--init]')

const root = join(import.meta.dirname, '..')
const pin = join(root, 'src/update-key.ts')
const initialize = args[0] === '--init'

function publisher(expected, message) {
  return execFileSync(
    'pwsh',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', join(import.meta.dirname, 'sign-update.ps1')],
    {
      windowsHide: true,
      encoding: 'utf8',
      input: JSON.stringify({ initialize, expected, message }),
      stdio: ['pipe', 'pipe', 'inherit'],
    },
  ).trim()
}

async function pinnedKey() {
  let source
  try {
    source = await readFile(pin, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT' && initialize) return null
    throw error
  }
  const pem = source.match(
    /^export const updateKey = `(-----BEGIN PUBLIC KEY-----[\s\S]+?-----END PUBLIC KEY-----\s*)`\s*$/,
  )?.[1]
  if (!pem) throw new Error('The pinned update key is missing or malformed.')
  return createPublicKey(pem).export({ type: 'spki', format: 'der' }).toString('base64')
}

const expected = await pinnedKey()
if (initialize) {
  const spki = publisher(expected, null)
  const key = createPublicKey({ key: Buffer.from(spki, 'base64'), type: 'spki', format: 'der' })
  const pem = key.export({ type: 'spki', format: 'pem' })
  if (!expected) await writeFile(pin, 'export const updateKey = `' + pem + '`\n', { flag: 'wx' })
  console.log('Verified the update key for this Windows account.')
} else {
  const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  if (typeof version !== 'string' || !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version))
    throw new Error('Expected a three-part release version in package.json.')
  const installer = join(root, 'release', 'Elysium-' + version + '-Setup-x64.exe')
  const hash = createHash('sha256')
  let size = 0
  for await (const chunk of createReadStream(installer)) {
    hash.update(chunk)
    size += chunk.length
  }
  if (!size) throw new Error('The installer is empty.')
  const digest = hash.digest('base64')
  const message = JSON.stringify({ version, size, digest })
  const signature = publisher(expected, message)
  const key = createPublicKey({ key: Buffer.from(expected, 'base64'), type: 'spki', format: 'der' })
  if (
    !verify(
      'sha256',
      Buffer.from(message),
      { key, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64'),
    )
  )
    throw new Error('The update signature did not verify.')
  const dir = join(root, 'updates')
  await mkdir(dir, { recursive: true })
  await writeFile(
    join(dir, 'windows.json'),
    JSON.stringify({ version, size, digest, signature }, null, 2) + '\n',
  )
  console.log('Signed the Windows update for Elysium ' + version + '.')
}
