import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'

if (process.platform !== 'win32') throw new Error('Desktop tests require Windows. No windows were opened.')
mkdirSync('.tmp', { recursive: true })
const folder = mkdtempSync(resolve('.tmp/test-desktop-'))
const executablePath = join(folder, 'TestDesktop.exe')
process.once('exit', () => rmSync(folder, { recursive: true, force: true, maxRetries: 3 }))
const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
execFileSync(
  compiler,
  ['/nologo', '/target:winexe', '/out:' + executablePath, resolve('tests/support/TestDesktop.cs')],
  { windowsHide: true, stdio: 'inherit' },
)

export async function launch(profile, { args = [], ...options } = {}) {
  const app = await electron.launch({
    ...options,
    executablePath,
    timeout: 18000,
    env: {
      ...process.env,
      ELYSIUM_TEST_DESKTOP: 'ElysiumTest-' + randomUUID(),
      ELYSIUM_TEST_LAUNCHER: executablePath,
    },
    args: ['tests/support/window.cjs', '--user-data-dir=' + profile, ...args],
  })
  try {
    await app.firstWindow({ timeout: 12000 })
    const verified = await app.evaluate(({ app }) => app.testDesktopVerified === true)
    if (!verified) throw new Error('Test desktop verification did not run.')
    return app
  } catch (error) {
    await app.close().catch(() => {})
    throw error
  }
}
