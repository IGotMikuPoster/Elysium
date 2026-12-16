import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { buildFilters } from './filters.mjs'
import { build } from 'esbuild'
import { Resvg } from '@resvg/resvg-js'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'

const parserRequire = createRequire(import.meta.resolve('htmlparser2'))
const entityLicense = join(dirname(parserRequire.resolve('entities/decode')), '..', 'LICENSE')
await mkdir('dist', { recursive: true })
const mark = await readFile('src/mark.svg', 'utf8')
const icon = mark.replace(
  'fill="white">',
  'fill="white"><rect width="80" height="80" rx="19" fill="#7951df"/>',
)
await writeFile('dist/icon.png', new Resvg(icon, { fitTo: { mode: 'width', value: 256 } }).render().asPng())
await Promise.all([
  buildFilters(),
  ...['index.html', 'mark.svg', 'print-frame.html'].map((name) => copyFile('src/' + name, 'dist/' + name)),
  build({
    entryPoints: ['src/shell.css'],
    bundle: true,
    external: ['./mark.svg', './manrope.woff2'],
    outfile: 'dist/ui.css',
    target: 'chrome140',
  }),
  copyFile(
    'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
    'dist/manrope.woff2',
  ),
  copyFile('node_modules/pdfjs-dist/LICENSE', 'dist/pdfjs-license.txt'),
  build({
    entryPoints: ['src/print-frame.ts'],
    bundle: true,
    minify: true,
    target: 'chrome140',
    outfile: 'dist/print-frame.js',
    legalComments: 'eof',
    define: { 'import.meta.url': '"elysium://shell/print-frame.js"' },
  }),
  copyFile('node_modules/htmlparser2/LICENSE', 'dist/htmlparser2-license.txt'),
  copyFile(entityLicense, 'dist/entities-license.txt'),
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
