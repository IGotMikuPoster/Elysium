const { app, BrowserWindow } = require('electron')
const { execFileSync } = require('node:child_process')

// Verify each native window before it can appear. A failed check exits the test process.
app.on('browser-window-created', (_, win) => {
  try {
    if (win.isVisible()) throw new Error('Expected a window created with show disabled.')
    const handle = win.getNativeWindowHandle().readUInt32LE()
    execFileSync(process.env.ELYSIUM_TEST_LAUNCHER, ['--verify-window', String(handle)], {
      windowsHide: true,
      timeout: 5000,
    })
    app.testDesktopVerified = true
  } catch (error) {
    console.error('Refusing to display a test window outside its test desktop.', error.message)
    app.exit(1)
  }
})
if (process.argv.includes('--desktop-probe')) {
  app.whenReady().then(() => {
    const win = new BrowserWindow({ show: false })
    win.loadURL('about:blank')
  })
} else require('../../dist/main.cjs')
