import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, mkdir, mkdtemp, readdir, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'

if (process.platform !== 'win32') throw new Error('Installer tests require Windows.')
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const source = resolve('release/Elysium')
await access(resolve(`release/Elysium-${version}-Setup-x64.exe`))
await access(join(source, 'Elysium.exe'))

async function files(folder) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true })
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => {
      assert(entry.isFile(), `Unexpected entry ${entry.name}`)
      return relative(folder, join(entry.parentPath, entry.name))
    })
    .sort()
}

async function sha256(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

await mkdir('.tmp', { recursive: true })
const folder = await mkdtemp(resolve('.tmp/installer-'))
const launcher = join(folder, 'TestDesktop.exe')
const target = join(folder, 'Elysium Browser')
const sentinel = 'existing-user-file.txt'
const content = randomUUID()

function run(action) {
  execFileSync(launcher, [action], {
    windowsHide: true,
    stdio: 'inherit',
    env: { ...process.env, TEMP: folder, TMP: folder, ELYSIUM_TEST_DESKTOP: 'ElysiumTest-' + randomUUID() },
  })
}

try {
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  execFileSync(
    compiler,
    [
      '/nologo',
      '/target:winexe',
      '/define:INSTALLER_TEST',
      '/out:' + launcher,
      resolve('tests/support/TestDesktop.cs'),
    ],
    { windowsHide: true, stdio: 'inherit' },
  )

  const payload = await files(source)
  const hashes = new Map()
  for (const file of payload) hashes.set(file, await sha256(join(source, file)))
  async function checkInstall(extra = []) {
    assert.deepEqual(await files(target), [...payload, 'Uninstall.exe', ...extra].sort())
    for (const [file, hash] of hashes) assert.equal(await sha256(join(target, file)), hash, file)
  }

  run(version)
  await checkInstall()
  await writeFile(join(target, sentinel), content, { flag: 'wx' })
  await unlink(join(target, 'resources', 'app.asar'))
  run(version)
  await checkInstall([sentinel])
  assert.equal(await readFile(join(target, sentinel), 'utf8'), content)

  run('--uninstall')
  // _?= runs the uninstaller in place, so Windows can keep its own executable locked.
  assert.deepEqual(
    (await files(target)).filter((file) => file !== 'Uninstall.exe'),
    [sentinel],
  )
  assert.equal(await readFile(join(target, sentinel), 'utf8'), content)
  console.log(
    `Verified ${payload.length} files, reinstall and uninstall of Elysium ${version} on isolated desktops.`,
  )
} finally {
  await rm(folder, { recursive: true, force: true, maxRetries: 5 })
}
