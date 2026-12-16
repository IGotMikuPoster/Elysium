import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rmdir, unlink } from 'node:fs/promises'
import { dirname, join, win32 } from 'node:path'
import { webURL } from './shared.ts'
import { checkUpdate, downloadUpdate, isNewer, type UpdateManifest, type BrowserStatus } from './updates.ts'

export const windowsDefaults = 'ms-settings:defaultapps?registeredAppUser=Elysium'

export function externalLink(argv: unknown): string | null {
  if (!Array.isArray(argv)) return null
  const separator = argv.indexOf('--')
  const args = argv.slice(separator < 0 ? 1 : separator + 1)
  const value = args.find((arg) => typeof arg === 'string' && /^https?:\/\/[^/]/i.test(arg))
  if (!value || /["\s\x7f]/.test(value)) return null
  return webURL(value)?.href ?? null
}

export function installedBrowser(packaged: boolean, executable: string, local = process.env.LOCALAPPDATA) {
  return !!(
    packaged &&
    local &&
    win32.normalize(executable).toLowerCase() ===
      win32.join(local, 'Programs', 'Elysium', 'Elysium.exe').toLowerCase() &&
    existsSync(join(dirname(executable), 'Uninstall.exe'))
  )
}

export async function protocolStatus(executable: string, lookup: (url: string) => Promise<{ path: string }>) {
  async function matches(protocol: string) {
    try {
      const data = await lookup(protocol + '://example.com/')
      return win32.normalize(data.path).toLowerCase() === win32.normalize(executable).toLowerCase()
    } catch {
      return false
    }
  }
  const [http, https] = await Promise.all([matches('http'), matches('https')])
  return { http, https }
}

export function runSetup(file: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(file, ['/S', '/RELAUNCH'], {
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
      cwd: dirname(file),
    })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

// Leave any unrelated files in place, even in a staging folder.
export async function cleanSetups(root: string) {
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory() || !/^Elysium-Update-[a-zA-Z0-9]{6}$/.test(entry.name)) continue
    const folder = join(root, entry.name)
    for (const file of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      if (file.isFile() && /^Elysium-\d+\.\d+\.\d+-Setup-x64\.exe$/.test(file.name))
        await unlink(join(folder, file.name)).catch(() => {})
    }
    await rmdir(folder).catch(() => {})
  }
}

type Options = {
  version: string
  installed: boolean
  auto: boolean
  folder: string
  changed: () => void
  canRestart: () => boolean
  quit: () => void
  check?: typeof checkUpdate
  download?: typeof downloadUpdate
  run?: typeof runSetup
}

export class BrowserUpdates {
  readonly state: BrowserStatus
  private readonly options: Options
  private readonly stop = new AbortController()
  private available?: UpdateManifest
  private notified = ''
  private nextCheck = 0
  private generation = 0

  constructor(options: Options) {
    this.options = options
    this.state = {
      version: options.version,
      supported: process.platform === 'win32',
      installed: options.installed,
      http: false,
      https: false,
      auto: options.installed && options.auto,
      phase: 'idle',
    }
  }

  async defaults(lookup: (url: string) => Promise<{ path: string }>) {
    if (!this.state.installed) return
    const ticket = ++this.generation
    const status = await protocolStatus(process.execPath, lookup)
    if (ticket !== this.generation || this.stop.signal.aborted) return
    Object.assign(this.state, status)
    this.options.changed()
  }

  dispose() {
    this.stop.abort()
  }

  setAutomatic(enabled: boolean) {
    this.state.auto = this.state.installed && enabled
    if (enabled) this.nextCheck = 0
    this.options.changed()
  }

  // Check on startup and every six hours. Let the caller defer notices until
  // a regular window is focused and no other panel needs the user's attention.
  async poll(now = Date.now()) {
    if (!this.state.auto || this.stop.signal.aborted) return false
    if (now >= this.nextCheck) await this.check(false)
    if (!this.state.auto || this.stop.signal.aborted || this.state.phase !== 'available' || !this.available)
      return false
    return this.notified !== this.available.version
  }

  seen() {
    if (this.available) this.notified = this.available.version
  }

  async check(manual = true) {
    if (this.stop.signal.aborted || ['checking', 'downloading', 'installing'].includes(this.state.phase))
      return
    const previous = { phase: this.state.phase, error: this.state.error }
    this.state.phase = 'checking'
    this.state.error = undefined
    this.options.changed()
    try {
      const signal = AbortSignal.any([this.stop.signal, AbortSignal.timeout(20000)])
      const result = await (this.options.check ?? checkUpdate)(signal)
      if (this.stop.signal.aborted) return
      this.available = isNewer(result.version, this.state.version) ? result : undefined
      this.state.phase = this.available ? 'available' : 'current'
      this.state.latest = this.available?.version
      this.state.size = this.available?.size
      this.state.checked = Date.now()
      this.nextCheck = this.state.checked + 6 * 60 * 60 * 1000
      if (manual) this.seen()
    } catch {
      if (this.stop.signal.aborted) return
      this.nextCheck = Date.now() + 30 * 60 * 1000
      if (!manual) Object.assign(this.state, previous)
      else {
        this.state.phase = 'error'
        this.state.error = 'Couldn’t check for updates. Check your connection and try again.'
      }
    }
    this.options.changed()
  }

  async install() {
    const update = this.available
    if (!this.state.installed || this.stop.signal.aborted || !update || this.state.phase !== 'available')
      return
    this.seen()
    if (!this.options.canRestart()) {
      this.state.phase = 'error'
      this.state.error = 'Finish your downloads and end Private before restarting.'
      this.options.changed()
      return
    }
    this.state.phase = 'downloading'
    this.state.received = 0
    this.options.changed()
    let installer: string | undefined
    try {
      await mkdir(this.options.folder, { recursive: true })
      const signal = AbortSignal.any([this.stop.signal, AbortSignal.timeout(10 * 60 * 1000)])
      let last = 0
      installer = await (this.options.download ?? downloadUpdate)(
        update,
        this.options.folder,
        signal,
        (received) => {
          if (this.stop.signal.aborted) return
          if (Date.now() - last < 150 && received !== update.size) return
          this.state.received = received
          last = Date.now()
          this.options.changed()
        },
      )
      signal.throwIfAborted()
      if (!this.options.canRestart()) throw Error('Restart interrupted')
      this.state.phase = 'installing'
      this.options.changed()
      await (this.options.run ?? runSetup)(installer)
      this.options.quit()
    } catch {
      if (installer) {
        await unlink(installer).catch(() => {})
        await rmdir(dirname(installer)).catch(() => {})
      }
      if (this.stop.signal.aborted) return
      this.state.phase = 'error'
      this.state.error = this.options.canRestart()
        ? 'Couldn’t verify or start the update. Try again or get the installer from GitHub.'
        : 'Finish your downloads and end Private before restarting.'
      this.options.changed()
    }
  }
}
