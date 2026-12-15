import { buildFilters } from './filters.mjs'
import { build } from 'esbuild'
import { Resvg } from '@resvg/resvg-js'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'

await mkdir('dist', { recursive: true })
const mark = await readFile('src/mark.svg', 'utf8')
const icon = mark.replace(
  'fill="white">',
  'fill="white"><rect width="80" height="80" rx="19" fill="#7951df"/>',
)
await writeFile('dist/icon.png', new Resvg(icon, { fitTo: { mode: 'width', value: 256 } }).render().asPng())
await Promise.all([
  buildFilters(),
  ...['index.html', 'mark.svg', 'ui.css', 'reader.css'].map((name) =>
    copyFile('src/' + name, 'dist/' + name),
  ),
  copyFile(
    'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
    'dist/manrope.woff2',
  ),
  copyFile('node_modules/@mozilla/readability/LICENSE.md', 'dist/readability-license.md'),
  copyFile('node_modules/@fontsource-variable/manrope/LICENSE', 'dist/manrope-license.txt'),
  build({
    entryPoints: ['src/main.ts', 'src/preload.ts', 'src/fill.ts'],
    platform: 'node',
    bundle: true,
    external: ['electron'],
    outdir: 'dist',
    outExtension: { '.js': '.cjs' },
    target: 'node24',
  }),
  build({
    entryPoints: ['src/ui.tsx'],
    bundle: true,
    minify: true,
    target: 'chrome140',
    outfile: 'dist/ui.js',
    legalComments: 'eof',
  }),
])
