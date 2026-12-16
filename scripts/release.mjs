import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { listPackage, extractFile } from '@electron/asar'
import { Data } from 'resedit'
import electron from 'electron'

if (process.platform !== 'win32' || process.arch !== 'x64')
  throw new Error('Use Windows x64 to build a release.')
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
assert.match(version, /^\d+\.\d+\.\d+$/)
const output = resolve('release')
const app = join(output, 'Elysium')
const installer = 'Elysium-' + version + '-Setup-x64.exe'
const zip = 'Elysium-' + version + '-Windows-x64.zip'
const bundle = 'nsis-bundle-3.13.tar.gz'
const url =
  'https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis%402.0.4/' + bundle
const digest = 'c18e9ad9684cf4c5bbd7b768cbf1b056d40771d7bd9ae1b513346452decf89d2'

function run(program, args, env = process.env) {
  execFileSync(program, args, { windowsHide: true, stdio: 'inherit', env })
}

async function hash(path) {
  const sha = createHash('sha256')
  for await (const chunk of createReadStream(path)) sha.update(chunk)
  return sha.digest('hex')
}

async function compiler(work) {
  const file = resolve('.tmp', bundle)
  let data
  try {
    data = await readFile(file)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    const response = await fetch(url)
    if (!response.ok) throw new Error('NSIS download failed with HTTP ' + response.status)
    data = Buffer.from(await response.arrayBuffer())
  }
  assert.equal(createHash('sha256').update(data).digest('hex'), digest, 'NSIS checksum mismatch')
  const archive = join(work, bundle)
  await writeFile(archive, data)
  await writeFile(file, data)
  run('tar.exe', ['-xzf', archive, '-C', work, 'nsis-bundle/windows'])
  return join(work, 'nsis-bundle/windows/makensis.exe')
}

async function files(dir) {
  const list = []
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    const path = relative(dir, join(entry.parentPath, entry.name))
    assert.match(path, /^[a-zA-Z0-9._\\-]+$/)
    if (entry.isDirectory()) continue
    assert(entry.isFile(), 'Unexpected entry ' + path)
    list.push(path)
  }
  return list.sort()
}

// Fail closed if previous builds or unrelated files remain in the output.
async function verifyPayload() {
  const runtime = dirname(electron)
  const expected = (await files(runtime)).filter(
    (file) => !['electron.exe', 'resources\\default_app.asar'].includes(file),
  )
  const payload = await files(app)
  assert.deepEqual(
    payload,
    [...expected, 'Elysium.exe', 'resources\\app.asar', 'THIRD-PARTY-NOTICES.txt'].sort(),
  )
  for (const file of expected)
    assert.equal(await hash(join(runtime, file)), await hash(join(app, file)), file)
  const asar = join(app, 'resources/app.asar')
  const assets = [
    'entities-license.txt',
    'fill.cjs',
    'filter-info.json',
    'filter-notices.txt',
    'filters.bin',
    'ghostery-license.txt',
    'htmlparser2-license.txt',
    'icon.png',
    'index.html',
    'main.cjs',
    'manrope-license.txt',
    'manrope.woff2',
    'mark.svg',
    'pdfjs-license.txt',
    'preload.cjs',
    'print-frame.html',
    'print-frame.js',
    'readability-license.md',
    'ui.css',
    'ui.js',
  ]
  assert.deepEqual(
    listPackage(asar).sort(),
    ['\\package.json', '\\dist', ...assets.map((file) => '\\dist\\' + file)].sort(),
  )
  assert.equal(JSON.parse(extractFile(asar, 'package.json')).version, version)
  for (const file of assets)
    assert(extractFile(asar, 'dist/' + file).equals(await readFile(join('dist', file))), file)
  return payload
}

async function buildInstaller(work, payload) {
  const nsis = await compiler(work)
  const icon = new Data.IconFile()
  icon.icons = [{ data: new Data.RawIconItem(await readFile('dist/icon.png'), 256, 256, 32) }]
  await writeFile(join(work, 'elysium.ico'), new Uint8Array(icon.generate()))

  // Uninstall only the names we install. Leave unrelated files and profiles alone.
  const install = []
  const remove = []
  const directories = new Set()
  let previous
  for (const file of payload) {
    const dir = dirname(file)
    if (dir !== previous) {
      install.push('SetOutPath "$INSTDIR' + (dir === '.' ? '' : '\\' + dir) + '"')
      previous = dir
    }
    if (dir !== '.') directories.add(dir)
    install.push('File "${INPUT}\\' + file + '"')
    remove.push('Delete "$INSTDIR\\' + file + '"')
  }
  for (const dir of [...directories].sort().reverse()) remove.push('RMDir "$INSTDIR\\' + dir + '"')
  await writeFile(join(work, 'install.nsh'), install.join('\r\n') + '\r\n')
  await writeFile(join(work, 'remove.nsh'), remove.join('\r\n') + '\r\n')
  run(
    nsis,
    [
      '/V2',
      '/WX',
      '/DVERSION=' + version,
      '/DINPUT=' + app,
      '/DOUTPUT=' + join(output, installer),
      '/DWORK=' + work,
      resolve('scripts/installer.nsi'),
    ],
    { ...process.env, NSISDIR: dirname(nsis) },
  )
}

const work = await mkdtemp(resolve('.tmp/release-'))
try {
  const payload = await verifyPayload()
  console.log('Verified Windows payload. Building setup...')
  await buildInstaller(work, payload)
  console.log('Building and checking ZIP...')
  const archive = join(output, zip)
  run('tar.exe', ['-a', '-cf', archive, '-C', output, 'Elysium'])
  run('tar.exe', ['-xf', archive, '-C', work])
  const unpacked = join(work, 'Elysium')
  assert.deepEqual(await files(unpacked), payload)
  for (const file of payload)
    assert.equal(await hash(join(app, file)), await hash(join(unpacked, file)), file)
  const lines = []
  for (const file of [installer, zip]) lines.push((await hash(join(output, file))) + '  ' + file)
  await writeFile(join(output, 'SHA256SUMS.txt'), lines.join('\n') + '\n')
  console.log(lines.join('\n'))
} finally {
  await rm(work, { recursive: true, force: true, maxRetries: 5 })
}
