import { readFile, realpath, writeFile } from 'node:fs/promises'
import { findPackageJSON } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as icons from 'simple-icons'

// Build tools and runtime libraries share devDependencies. Start with the latter.
const bundled = [
  '@fontsource-variable/manrope',
  '@ghostery/adblocker',
  '@mozilla/readability',
  'htmlparser2',
  'lucide-react',
  'pdfjs-dist',
  'react',
  'react-dom',
  'simple-icons',
]

async function licenses() {
  const seen = new Set()
  const groups = new Map()
  async function visit(name, parent = import.meta.url) {
    const file = await realpath(findPackageJSON(name, parent))
    if (seen.has(file)) return
    seen.add(file)
    const pkg = JSON.parse(await readFile(file, 'utf8'))
    const license = ['simple-icons', '@mozilla/readability'].includes(name) ? 'LICENSE.md' : 'LICENSE'
    const text = (await readFile(join(dirname(file), license), 'utf8')).trim().replaceAll('\r\n', '\n')
    if (!text) throw new Error('Empty license for ' + name)
    const source = pkg.repository?.url?.match(/github\.com\/[\w.-]+\/[\w.-]+/)?.[0].replace(/\.git$/, '')
    const entry = [
      `${name} ${pkg.version} (${pkg.license})`,
      `https://www.npmjs.com/package/${name}/v/${pkg.version}`,
      ...(source ? ['https://' + source] : []),
    ]
    if (!groups.has(text)) groups.set(text, [])
    groups.get(text).push(entry.join('\n'))

    // The parser uses only entities. Ghostery's content script is not bundled.
    const dependencies = name === 'htmlparser2' ? ['entities'] : Object.keys(pkg.dependencies ?? {})
    for (const dep of dependencies.sort()) {
      if (dep !== '@ghostery/adblocker-content') await visit(dep, pathToFileURL(file))
    }
  }
  for (const name of bundled) await visit(name)
  return Array.from(groups, ([text, packages]) => [...packages, text].join('\n\n'))
}

export async function writeNotices(destination) {
  const lists = JSON.parse(await readFile('filters/sources.json', 'utf8'))
  const brands = ['Brave', 'Discord', 'Duckduckgo', 'Github', 'Reddit', 'Spotify', 'Twitch', 'Youtube']
  // PDF.js uses @licstart, which esbuild drops. Preserve it and the embedded
  // credits for code such as parsel that has no separate package in our tree.
  const pdf = await readFile('node_modules/pdfjs-dist/build/pdf.mjs', 'utf8')
  const inline = [pdf.match(/^\/\*\*\s*\* @licstart[\s\S]*?\*\//)?.[0]]
  for (const file of ['dist/main.cjs', 'dist/ui.js']) {
    const bundle = await readFile(file, 'utf8')
    inline.push(bundle.match(/\/\*! Bundled license information:[\s\S]*?\*\//)?.[0])
  }
  if (inline.includes(undefined)) throw new Error('Missing bundled license notice')
  const sections = [
    `Elysium third-party notices

See LICENSE for Electron and LICENSES.chromium.html for Chromium and its dependencies.
Package versions, license texts and source links appear below.`,
    `Filter data

The network and cosmetic rule database is adapted from EasyList and EasyPrivacy
by The EasyList authors (https://easylist.to/). The lists and adapted database
are licensed under Creative Commons Attribution-ShareAlike 3.0 Unported.
https://creativecommons.org/licenses/by-sa/3.0/
https://easylist.to/pages/licence.html

${lists.map(({ name, version, url, sha256 }) => `${name} ${version}\n${url}\nSHA-256 ${sha256}`).join('\n\n')}`,
    `Brand marks

Google, Bing and other brand names and logos belong to their respective owners.
Individual marks may have separate terms from the Simple Icons collection.
https://github.com/simple-icons/simple-icons/blob/develop/DISCLAIMER.md

Icons from Simple Icons
${brands
  .map((name) => icons['si' + name])
  .map(({ title, source }) => title + '  ' + source)
  .join('\n')}`,
    ...(await licenses()),
    ...inline,
  ]
  const text = sections.join('\n\n' + '-'.repeat(72) + '\n\n') + '\n'
  await writeFile(destination, text.replaceAll('\r\n', '\n'), 'utf8')
}
