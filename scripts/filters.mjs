import { FiltersEngine } from '@ghostery/adblocker'
import { createHash } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const lists = ['EasyList', 'EasyPrivacy']
const digest = (data) => createHash('sha256').update(data).digest('hex')

if (process.argv.includes('--refresh')) {
  const sources = await Promise.all(
    lists.map(async (name) => {
      const url = 'https://easylist.to/easylist/' + name.toLowerCase() + '.txt'
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) })
      if (!response.ok) throw new Error('Failed to download ' + name)
      const source = await response.text()
      const version = /^! Version: (\d{12})/m.exec(source)?.[1]
      if (
        !version ||
        !source.startsWith('[Adblock Plus ') ||
        !source.includes('! Title: ' + name + '\n') ||
        source.length < 100000 ||
        source.length > 12000000
      )
        throw new Error('Unexpected rules from ' + name)
      return { meta: { name, url, version, sha256: digest(source) }, bytes: gzipSync(source, { level: 9 }) }
    }),
  )
  await mkdir('filters', { recursive: true })
  for (const { meta, bytes } of sources) await writeFile('filters/' + meta.name + '.txt.gz', bytes)
  await writeFile(
    'filters/sources.json',
    JSON.stringify(
      sources.map((s) => s.meta),
      null,
      2,
    ) + '\n',
  )
}

export async function buildFilters() {
  const manifest = JSON.parse(await readFile('filters/sources.json', 'utf8'))
  const rules = await Promise.all(
    lists.map(async (name, i) => {
      const text = gunzipSync(await readFile('filters/' + name + '.txt.gz')).toString('utf8')
      if (name !== manifest[i]?.name || digest(text) !== manifest[i].sha256)
        throw new Error('Mismatched snapshot for ' + name)
      return text
    }),
  )
  const engine = FiltersEngine.parse(rules.join('\n'), {
    loadCSPFilters: false,
    loadExtendedSelectors: false,
    enableHtmlFiltering: false,
    integrityCheck: true,
  })
  const { networkFilters, cosmeticFilters } = engine.getFilters()
  const info = {
    network: networkFilters.length,
    cosmetic: cosmeticFilters.length,
    version: manifest[0].version,
  }
  await writeFile('dist/filters.bin', engine.serialize())
  await writeFile('dist/filter-info.json', JSON.stringify(info))
  await writeFile('dist/filter-notices.txt', await readFile('filters/README.md'))
  await writeFile('dist/ghostery-license.txt', await readFile('node_modules/@ghostery/adblocker/LICENSE'))
}
