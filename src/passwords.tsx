import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  Dices,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { httpsOrigin, siteURL, type Login, type VaultCommand, type VaultStatus } from './shared.ts'
import { IconButton, send } from './common.tsx'

function generatePassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*'
  const limit = 256 - (256 % alphabet.length)
  let value = ''
  while (value.length < 24) {
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
      if (byte < limit) value += alphabet[byte % alphabet.length]
      if (value.length === 24) break
    }
  }
  return value
}

export function Passwords({ status, url }: { status: VaultStatus; url: string }) {
  const [entries, setEntries] = useState<Login[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState<Login>()
  const [revealed, reveal] = useState<{ id: string; value: string }>()
  const [confirm, setConfirm] = useState('')
  const [filter, setFilter] = useState('')
  const [show, setShow] = useState(false)
  const password = useRef<HTMLInputElement>(null)
  const origin = httpsOrigin(url)
  const creating = status === 'new'

  function reset() {
    setShow(false)
    setEdit(undefined)
    reveal(undefined)
    setConfirm('')
    setError('')
  }

  async function run(cmd: VaultCommand) {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const result = await window.elysium.vault(cmd)
      if (result.error) {
        setError(result.error)
        return
      }
      if (result.entries) setEntries(result.entries)
      if (cmd.type === 'reveal' && result.password) return reveal({ id: cmd.id, value: result.password })
      if (cmd.type !== 'list') reset()
      if (cmd.type === 'save') setFilter('')
    } catch {
      setError('Unable to access the vault.')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (status === 'open') void run({ type: 'list' })
    else {
      reset()
      setEntries([])
      setFilter('')
    }
  }, [status])
  useEffect(() => {
    const hide = () => {
      reveal(undefined)
      setShow(false)
    }
    const timer = setTimeout(hide, 15000)
    window.addEventListener('blur', hide)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('blur', hide)
    }
  }, [revealed, show])

  const problem = error && (
    <p className="warning" role="alert">
      {error}
    </p>
  )
  if (status === 'unavailable')
    return <p>Windows account protection is unavailable. The vault is disabled.</p>
  if (status !== 'open')
    return (
      <form
        className="stack"
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault()
          const form = event.currentTarget
          const values = new FormData(form)
          const passphrase = String(values.get('master'))
          if (creating && passphrase !== values.get('confirm')) {
            setError('Passphrases do not match.')
            return
          }
          form.reset()
          void run({ type: creating ? 'create' : 'unlock', passphrase })
        }}
      >
        <div className="callout">
          <ShieldCheck />
          <div>
            <strong>{creating ? 'Create your local vault' : 'Vault locked'}</strong>
            <p>
              {creating
                ? 'Logins are encrypted with your master passphrase and protected by your Windows account. There is no passphrase recovery.'
                : 'Enter your master passphrase to access logins on this device.'}
            </p>
          </div>
        </div>
        <label>
          Master passphrase
          <input
            autoFocus
            type="password"
            autoComplete="off"
            name="master"
            required
            placeholder={creating ? 'At least 15 characters' : 'Enter your passphrase'}
            minLength={15}
            maxLength={1024}
          />
        </label>
        {creating && (
          <label>
            Confirm passphrase
            <input type="password" autoComplete="off" name="confirm" required maxLength={1024} />
          </label>
        )}
        {problem}
        <button className="primary" disabled={busy}>
          <LockKeyhole />
          {busy ? 'Please wait…' : creating ? 'Create vault' : 'Unlock vault'}
        </button>
        <p className="muted small">
          Early build · Use test logins until the vault has been independently reviewed.
        </p>
      </form>
    )

  if (edit)
    return (
      <form
        className="stack"
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          const url = siteURL(String(data.get('site')))
          if (url?.protocol !== 'https:') return setError('Enter an HTTPS website.')
          void run({
            type: 'save',
            id: edit.id || undefined,
            origin: url.origin,
            username: String(data.get('username')),
            password: password.current!.value,
          })
        }}
      >
        <strong>{edit.id ? 'Edit login' : 'New login'}</strong>
        <label>
          Website
          <input
            autoFocus
            name="site"
            required
            defaultValue={edit.origin}
            readOnly={!!edit.id}
            placeholder="https://example.com"
          />
        </label>
        <label>
          Username or email
          <input name="username" required maxLength={320} defaultValue={edit.username} />
        </label>
        <label>
          Password
          <div className="input-row">
            <input
              ref={password}
              type={show ? 'text' : 'password'}
              required={!edit.id}
              maxLength={4096}
              placeholder={edit.id ? 'Leave blank to keep current password' : 'Enter or generate a password'}
              autoComplete="new-password"
            />
            <IconButton title={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>
              {show ? <EyeOff /> : <Eye />}
            </IconButton>
            <IconButton
              title="Generate password"
              onClick={() => {
                password.current!.value = generatePassword()
                setShow(true)
              }}
            >
              <Dices />
            </IconButton>
          </div>
        </label>
        {problem}
        <div className="actions">
          <button type="button" className="secondary" onClick={reset}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            <Check />
            Save login
          </button>
        </div>
      </form>
    )

  const shown = entries
    .filter((entry) => (entry.origin + ' ' + entry.username).toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => Number(b.origin === origin) - Number(a.origin === origin))
  return (
    <div className="stack">
      <div className="actions">
        <button className="secondary" onClick={() => run({ type: 'lock' })}>
          <LockKeyhole />
          Lock
        </button>
        <button
          className="primary"
          onClick={() => {
            reset()
            setEdit({ id: '', username: '', origin: origin ?? '' })
          }}
        >
          <Plus />
          Add login
        </button>
      </div>
      <input
        className="field"
        placeholder="Search logins"
        aria-label="Search logins"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      {problem}
      <div className="results">
        {!shown.length && (
          <div className="empty">
            <KeyRound />
            {entries.length ? 'No matching logins' : 'Add your first login'}
          </div>
        )}
        {shown.map((entry) => (
          <div key={entry.id} className="entry">
            <div className="line">
              <div className="grow">
                <strong className="origin">{entry.origin}</strong>
                <small>{entry.username}</small>
              </div>
              <IconButton
                title={revealed?.id === entry.id ? 'Hide password' : 'Reveal for 15 seconds'}
                onClick={() =>
                  revealed?.id === entry.id ? reveal(undefined) : run({ type: 'reveal', id: entry.id })
                }
              >
                {revealed?.id === entry.id ? <EyeOff /> : <Eye />}
              </IconButton>
              <IconButton
                title="Edit login"
                onClick={() => {
                  reset()
                  setEdit(entry)
                }}
              >
                <Pencil />
              </IconButton>
              <IconButton title="Delete login" onClick={() => setConfirm(entry.id)}>
                <Trash2 />
              </IconButton>
            </div>
            {revealed?.id === entry.id && <code>{revealed.value}</code>}
            {confirm === entry.id ? (
              <div className="actions">
                <span>Delete this login?</span>
                <button className="secondary" onClick={() => setConfirm('')}>
                  Cancel
                </button>
                <button className="danger" onClick={() => run({ type: 'delete', id: entry.id })}>
                  Delete
                </button>
              </div>
            ) : entry.origin === origin ? (
              <button className="primary" disabled={busy} onClick={() => run({ type: 'fill', id: entry.id })}>
                <KeyRound />
                Fill on {entry.origin}
              </button>
            ) : (
              <button className="secondary" onClick={() => send({ type: 'navigate', value: entry.origin })}>
                <ArrowUpRight />
                Open site
              </button>
            )}
          </div>
        ))}
      </div>
      <p className="muted small">
        Filling shares this login with the site. The vault locks when closed, on focus loss, or after 5
        minutes without vault activity.
      </p>
    </div>
  )
}
