import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scrypt } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { writeAtomic } from './store.ts'
import { httpsOrigin, type Login, type VaultCommand, type VaultStatus, type VaultResult } from './shared.ts'

type Secret = Login & { password: string }
type Envelope = { version: 1; salt: string; nonce: string; tag: string; data: string }
export interface Protector {
  protect(data: string): Promise<Buffer>
  unprotect(data: Buffer): Promise<string>
}
const aad = Buffer.from('elysium-vault/v1')
const base64 = (bytes: Buffer) => bytes.toString('base64')
const decode = (text: string) => Buffer.from(text, 'base64')
const derive = (pass: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(pass, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (error, key) =>
      error ? reject(error) : resolve(key),
    )
  })

function seal(entries: Secret[], key: Buffer, salt: string): Envelope {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(aad)
  const data = Buffer.concat([cipher.update(JSON.stringify(entries), 'utf8'), cipher.final()])
  return { version: 1, salt, nonce: base64(nonce), tag: base64(cipher.getAuthTag()), data: base64(data) }
}

function open(box: Envelope, key: Buffer): Secret[] {
  const decipher = createDecipheriv('aes-256-gcm', key, decode(box.nonce), { authTagLength: 16 })
  decipher.setAAD(aad)
  decipher.setAuthTag(decode(box.tag))
  const bytes = Buffer.concat([decipher.update(decode(box.data)), decipher.final()])
  try {
    return JSON.parse(bytes.toString('utf8'))
  } finally {
    bytes.fill(0)
  }
}

export class Vault {
  private file: string
  private os: Protector | null
  private changed: () => void
  private timeout: number
  private timer?: NodeJS.Timeout
  private key?: Buffer
  private box?: Envelope
  private busy = false
  private epoch = 0

  constructor(file: string, os: Protector | null, changed: () => void, timeout = 5 * 60_000) {
    this.file = file
    this.os = os
    this.changed = changed
    this.timeout = timeout
  }
  get status(): VaultStatus {
    if (!this.os) return 'unavailable'
    if (this.key) return 'open'
    return existsSync(this.file) ? 'locked' : 'new'
  }
  lock() {
    this.epoch++
    clearTimeout(this.timer)
    this.key?.fill(0)
    this.key = undefined
    this.box = undefined
    this.changed()
  }
  private arm() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.lock(), this.timeout)
    this.timer.unref()
  }
  private async persist(box: Envelope, epoch: number) {
    const wrapped = await this.os!.protect(JSON.stringify(box))
    if (this.epoch !== epoch) throw new Error('Locked')
    writeAtomic(this.file, wrapped)
    this.box = box
  }
  private async unlock(pass: string, create: boolean, epoch: number) {
    if (typeof pass !== 'string' || pass.trim().length < 15 || pass.length > 1024)
      return { error: 'Use a master passphrase of 15 to 1,024 characters.' }
    if (this.status !== (create ? 'new' : 'locked')) return { error: 'Check the vault status and try again.' }
    const box: Envelope | null = create ? null : JSON.parse(await this.os!.unprotect(readFileSync(this.file)))
    if (!create && (!box || box.version !== 1 || decode(box.salt).length !== 16))
      throw new Error('Invalid vault')
    const salt = box ? decode(box.salt) : randomBytes(16)
    const key = await derive(pass, salt)
    try {
      if (this.epoch !== epoch) throw new Error('Locked')
      if (box) {
        open(box, key) // Authenticate before retaining the derived key.
        this.box = box
      } else {
        await this.persist(seal([], key, base64(salt)), epoch)
      }
      if (this.epoch !== epoch) throw new Error('Locked')
      this.key = key
      this.arm()
      this.changed()
      return {}
    } finally {
      if (this.key !== key) key.fill(0)
    }
  }
  async run(cmd: VaultCommand, fill: (entry: Secret) => Promise<boolean>): Promise<VaultResult> {
    if (cmd.type === 'lock') {
      this.lock()
      return {}
    }
    if (!this.os) return { error: 'Windows protection is unavailable.' }
    if (this.busy) return { error: 'Another vault operation is in progress.' }
    const epoch = this.epoch
    this.busy = true
    try {
      if (cmd.type === 'create' || cmd.type === 'unlock') {
        const result = await this.unlock(cmd.passphrase, cmd.type === 'create', epoch)
        if (result.error) return result
      }
      if (!this.key || !this.box || this.epoch !== epoch) return { error: 'Unlock the vault first.' }
      const entries = open(this.box, this.key)
      const entry = 'id' in cmd ? entries.find((item) => item.id === cmd.id) : undefined
      if ('id' in cmd && cmd.id && !entry) return { error: 'Login no longer exists.' }
      if (cmd.type !== 'list') this.arm()
      switch (cmd.type) {
        case 'reveal':
          return { password: entry!.password }
        case 'fill':
          return (await fill(entry!))
            ? { filled: true }
            : {
                error: 'Use a matching HTTPS page with one visible password field and a same-site POST form.',
              }
        case 'delete':
          if (!entry) throw new Error('Unknown entry')
          entries.splice(entries.indexOf(entry), 1)
          break
        case 'save': {
          const origin = httpsOrigin(cmd.origin)
          const username = cmd.username.trim()
          const password = cmd.password || entry?.password
          if (!origin || !username || !password || username.length > 320 || password.length > 4096)
            return { error: 'Enter an HTTPS website, username, and password.' }
          if (entries.some((item) => item !== entry && item.origin === origin && item.username === username))
            return { error: 'That login already exists. Edit it to update the password.' }
          if (entry && entry.origin !== origin) return { error: 'Create a new login to change sites.' }
          if (entry) Object.assign(entry, { username, password })
          else entries.push({ id: randomUUID(), origin, username, password })
          break
        }
      }
      if (cmd.type === 'delete' || cmd.type === 'save')
        await this.persist(seal(entries, this.key, this.box.salt), epoch)
      return { entries: entries.map(({ id, origin, username }) => ({ id, origin, username })) }
    } catch {
      return {
        error:
          this.epoch !== epoch
            ? 'Vault locked.'
            : cmd.type === 'unlock'
              ? 'Could not unlock. Check your passphrase and Windows account.'
              : 'Vault operation failed. Your saved data was not changed.',
      }
    } finally {
      this.busy = false
    }
  }
}
