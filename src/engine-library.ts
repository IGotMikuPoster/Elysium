import { randomUUID } from 'node:crypto'
import { engineFor, validateEngine, type Engine } from './search-engines.ts'
import type { EngineRequest, Preferences } from './shared.ts'

type Settings = Pick<Preferences, 'customEngines' | 'engine'>
type Change = { next: Settings; id: Engine } | { error: string }

// Return an independent candidate so a failed write leaves every entry intact.
export function changeEngines({ engine, customEngines }: Settings, request: EngineRequest): Change {
  if (request?.type === 'save') {
    const result = validateEngine(request.draft, customEngines, request.id)
    if ('error' in result) return result
    const id: Engine = request.id ?? `custom-${randomUUID()}`
    const entry = { ...result.draft, id }
    const updated = request.id
      ? customEngines.map((item) => (item.id === id ? entry : item))
      : [...customEngines, entry]
    return { next: { engine, customEngines: updated }, id }
  }
  const provider = engineFor(request?.id, customEngines)
  if (!provider) return { error: 'Choose an available search engine.' }
  const { id } = provider
  if (request.type === 'default') return { next: { engine: id, customEngines }, id }
  if (request.type === 'remove' && customEngines.includes(provider)) {
    const next = {
      engine: engine === id ? ('Google' as const) : engine,
      customEngines: customEngines.filter((entry) => entry.id !== id),
    }
    return { next, id: next.engine }
  }
  return { error: 'Only custom search engines can be changed.' }
}
