import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { launch } from './support/launch.mjs'

const profile = await mkdtemp(resolve('.tmp/desktop-probe-'))
let instance
try {
  instance = await launch(profile, { args: ['--desktop-probe'] })
  const probe = await instance.evaluate(({ app, BrowserWindow }) => ({
    verified: app.testDesktopVerified,
    visible: BrowserWindow.getAllWindows()[0].isVisible(),
  }))
  assert.deepEqual(probe, { verified: true, visible: false })
  console.log('Verified a hidden window on a temporary Win32 desktop')
} finally {
  await instance?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
