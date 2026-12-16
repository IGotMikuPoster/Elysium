import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { readSavedSession } from './saved-model.ts'
import { maxSavedSessions as maxCount, type SavedSession } from './shared.ts'
import { writeAtomic } from './store.ts'
import type { Protector } from './vault.ts'

const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}'
const saved = new RegExp('^' + uuid + '[.]session$')
const temporary = new RegExp('^' + uuid + '[.]session[.]' + uuid + '[.]tmp$')
const maxFile = 8 * 1024 * 1024
const maxLibrary = 32 * 1024 * 1024
const unavailable = 'This session is unavailable. Reopen Saved sessions and try again.'
type Valid = () => boolean
type RecordOnDisk = { session: SavedSession; hash: string; size: number }
type Library = { records: Map<string, RecordOnDisk>; count: number; size: number }

class LibraryError extends Error {
  constructor(message: string) {
    super(message)
    delete this.stack
  }
}

function check(valid: Valid) {
  if (!valid()) throw new LibraryError('Reopen Saved sessions in the original Space and try again.')
}

function digest(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

// Publish only a complete protected file. A hard link creates the destination
// atomically and fails if another file already occupies that name.
function publish(file: string, bytes: Buffer) {
  const pending = file + '.' + randomUUID() + '.tmp'
  const fd = openSync(pending, 'wx', 0o600)
  try {
    try {
      writeFileSync(fd, bytes)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    linkSync(pending, file)
  } finally {
    try {
      unlinkSync(pending)
    } catch {
      // An interrupted save can leave a protected temporary copy for Clear all.
    }
  }
}

// Manual snapshots are independent of the automatically restored tab layout.
// The only persistent index is the set of opaque filenames in this directory.
export class SavedStore {
  private folder: string
  private protector: Protector
  private library?: Library
  private queue: Promise<void> = Promise.resolve()

  constructor(dir: string, protector: Protector) {
    this.folder = join(dir, 'saved-sessions')
    this.protector = protector
  }

  private serial<T>(failure: string, work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work).catch((error) => {
      if (error instanceof LibraryError) throw error
      throw new LibraryError(failure)
    })
    this.queue = result.then(
      () => {},
      () => {},
    )
    return result
  }

  private files() {
    const info = lstatSync(this.folder, { throwIfNoEntry: false })
    if (!info) return []
    if (!info.isDirectory()) throw new LibraryError('Could not open the saved sessions folder.')
    return readdirSync(this.folder, { withFileTypes: true })
      .filter((entry) => entry.isFile() && (saved.test(entry.name) || temporary.test(entry.name)))
      .map((entry) => entry.name)
      .sort()
  }

  private async index(refresh = false) {
    if (this.library && !refresh) return this.library
    const files = this.files().filter((name) => saved.test(name))
    const library: Library = { records: new Map(), count: files.length, size: 0 }
    // Bound the file count and both sides of Windows protection before parsing.
    for (const name of files.slice(0, maxCount)) {
      const id = name.slice(0, -'.session'.length)
      try {
        const path = join(this.folder, name)
        const stat = lstatSync(path)
        const remaining = Math.min(maxFile, maxLibrary - library.size)
        if (!stat.isFile() || !stat.size || stat.size > remaining) continue
        const bytes = readFileSync(path)
        library.size += bytes.length
        if (bytes.length !== stat.size) continue
        const hash = digest(bytes)
        const previous = this.library?.records.get(id)
        if (previous?.hash === hash && previous.size <= remaining) {
          library.size += previous.size - bytes.length
          library.records.set(id, previous)
          continue
        }
        const text = await this.protector.unprotect(bytes)
        const size = Math.max(bytes.length, Buffer.byteLength(text))
        library.size += size - bytes.length
        if (size > remaining) continue
        const data = JSON.parse(text)
        const session = data?.version === 1 && readSavedSession(data.session)
        if (session && session.id === id) library.records.set(id, { session, hash, size })
      } catch {
        // Keep unreadable sessions intact and still show the rest of the library.
      }
    }
    this.library = library
    return library
  }

  list() {
    return this.serial('Could not open saved sessions.', async () => {
      const { records, count } = await this.index(true)
      const sessions = [...records.values()].map(({ session }) => session).sort((a, b) => b.time - a.time)
      return { sessions: structuredClone(sessions), unreadable: count - records.size }
    })
  }

  // Recheck the file the user saw, including after any asynchronous protection.
  private knownFile(entry: RecordOnDisk) {
    const path = join(this.folder, entry.session.id + '.session')
    const folder = lstatSync(this.folder, { throwIfNoEntry: false })
    if (!folder?.isDirectory()) throw new LibraryError(unavailable)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat?.isFile() || stat.size > maxFile || digest(readFileSync(path)) !== entry.hash)
      throw new LibraryError(unavailable)
    return path
  }

  async put(entry: SavedSession, replace: boolean, valid: Valid) {
    const session = readSavedSession(entry)
    if (!session || !saved.test(session.id + '.session') || typeof replace !== 'boolean')
      throw new LibraryError('Review the session name and tabs and try again.')
    return this.serial(
      'Could not save this session. Check Windows protection and available disk space.',
      async () => {
        check(valid)
        const library = await this.index()
        const previous = library.records.get(session.id)
        if (!!previous !== replace) throw new LibraryError(unavailable)
        if (!replace && library.count >= maxCount)
          throw new LibraryError('Remove a session before saving more than 50.')
        const name = session.name.toLowerCase()
        if (
          [...library.records.values()].some(
            ({ session: other }) => other.id !== session.id && other.name.toLowerCase() === name,
          )
        )
          throw new LibraryError('A saved session already uses that name.')
        const text = JSON.stringify({ version: 1, session })
        const length = Buffer.byteLength(text)
        if (length > maxFile) throw new LibraryError('This session is too large. Try saving fewer tabs.')
        check(valid)
        const bytes = await this.protector.protect(text)
        check(valid)
        if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > maxFile)
          throw new LibraryError('Could not protect this session. Try saving fewer tabs.')
        const size = Math.max(bytes.length, length)
        const total = library.size - (previous?.size ?? 0) + size
        if (total > maxLibrary)
          throw new LibraryError(
            'Saved sessions reached the storage limit. Remove a session or save fewer tabs.',
          )
        if (previous) writeAtomic(this.knownFile(previous), bytes)
        else {
          if (!lstatSync(this.folder, { throwIfNoEntry: false })) mkdirSync(this.folder)
          if (!lstatSync(this.folder).isDirectory()) throw new LibraryError(unavailable)
          publish(join(this.folder, session.id + '.session'), bytes)
          library.count++
        }
        library.records.set(session.id, { session, size, hash: digest(bytes) })
        library.size = total
      },
    )
  }

  remove(id: string, valid: Valid) {
    return this.serial('Could not delete the saved session.', async () => {
      check(valid)
      const library = await this.index()
      const entry = library.records.get(id)
      if (!entry) throw new LibraryError(unavailable)
      check(valid)
      unlinkSync(this.knownFile(entry))
      library.records.delete(id)
      library.size -= entry.size
      library.count--
    })
  }

  clear(valid: Valid) {
    return this.serial(
      'Could not delete all saved sessions. Reopen Saved sessions to review the remaining files.',
      async () => {
        check(valid)
        const files = this.files()
        this.library = undefined
        for (const file of files) unlinkSync(join(this.folder, file))
      },
    )
  }

  // Release decoded metadata when the panel closes, including a list still being decoded.
  dismiss() {
    this.queue = this.queue.then(() => {
      this.library = undefined
    })
  }

  flush() {
    return this.queue
  }
}
