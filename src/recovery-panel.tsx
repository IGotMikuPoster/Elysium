import { useId } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  BookOpen,
  FileWarning,
  Globe2,
  Pencil,
  RotateCw,
  SearchX,
  ShieldAlert,
  Sparkle,
  Square,
  TimerOff,
  Unplug,
  WifiOff,
} from 'lucide-react'
import { send } from './common.tsx'
import { recoveryMessage, type RecoveryAction } from './recovery-model.ts'
import type { Tab } from './shared.ts'

const icons = {
  offline: WifiOff,
  address: SearchX,
  timeout: TimerOff,
  connection: Unplug,
  secure: ShieldAlert,
  blocked: Ban,
  crash: FileWarning,
  other: Globe2,
}

function Orbit() {
  return (
    <div className="recovery-orbit" aria-hidden="true">
      <i className="recovery-track" />
      <i className="recovery-planet" />
      <Sparkle />
      <Sparkle />
    </div>
  )
}

export function RecoveryPanel({ tab, compact = false }: { tab: Tab; compact?: boolean }) {
  const heading = useId()
  const description = useId()
  const hostname = URL.parse(tab.url)?.hostname
  const { kind, title, detail, code } = recoveryMessage(tab.error ?? '')
  const Icon = icons[kind]
  const { recovery } = tab
  const saved = recovery?.saved
  const recover = (action: RecoveryAction) => {
    if (recovery) send({ type: 'recover', tab: tab.id, id: recovery.id, action })
  }
  return (
    <section className="recovery-panel" aria-labelledby={heading} data-compact={compact} data-kind={kind}>
      <div className="recovery-layout">
        <Orbit />
        <div className="recovery-content">
          <div role="status">
            <div className="recovery-host">
              <Icon aria-hidden="true" />
              <span dir="rtl" title={hostname}>
                <bdi dir="ltr">{hostname || 'Elysium'}</bdi>
              </span>
            </div>
            <h2 id={heading}>{title}</h2>
            <p>{detail}</p>
          </div>
          <div className="recovery-actions">
            <button
              type="button"
              className="primary"
              disabled={!recovery}
              onClick={() => recover(tab.loading ? 'stop' : 'retry')}
            >
              {tab.loading ? <Square aria-hidden="true" /> : <RotateCw aria-hidden="true" />}
              {tab.loading ? 'Stop loading' : 'Try again'}
            </button>
            {recovery?.back && (
              <button
                type="button"
                className="secondary"
                disabled={tab.loading}
                onClick={() => recover('back')}
              >
                <ArrowLeft aria-hidden="true" />
                Go back
              </button>
            )}
            <button
              type="button"
              className="secondary"
              disabled={!recovery || tab.loading}
              onClick={() => recover('edit')}
            >
              <Pencil aria-hidden="true" />
              Edit address
            </button>
          </div>
          {saved && (
            <button
              type="button"
              className="recovery-saved"
              disabled={tab.loading}
              aria-label="Open saved copy"
              aria-describedby={description}
              onClick={() => recover('offline')}
            >
              <BookOpen aria-hidden="true" />
              <span>
                <strong>Open saved copy</strong>
                <small id={description}>
                  <bdi title={saved.title}>{saved.title}</bdi>
                  <time>{new Date(saved.time).toLocaleDateString(undefined, { dateStyle: 'medium' })}</time>
                </small>
              </span>
              <ArrowRight aria-hidden="true" />
            </button>
          )}
          {code && <code>{code}</code>}
        </div>
      </div>
    </section>
  )
}
