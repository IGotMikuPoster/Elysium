import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeDownload,
  downloadFilters,
  fileKind,
  filterDownloads,
  formatBytes,
  progressPercent,
  remainingTime,
} from '../src/download-model.ts'

const items = Object.freeze(
  ['completed', 'progressing', 'failed', 'interrupted', 'cancelled', 'paused'].map((state, index) =>
    Object.freeze({
      id: 'hidden-' + index,
      file: index % 2 ? 'Café session.mp3' : 'Notes.pdf',
      host: index < 4 ? 'files.test' : 'média.test',
      state,
      missing: state === 'completed',
    }),
  ),
)

test('active includes paused and temporarily interrupted transfers, stopped contains final failures and cancellations', () => {
  assert.deepEqual(downloadFilters, ['All', 'Active', 'Completed', 'Stopped'])
  const active = [items[1], items[3], items[5]]
  assert.deepEqual(items.filter(activeDownload), active)
  assert.deepEqual(filterDownloads(items, 'Active', ''), active)
  assert.deepEqual(filterDownloads(items, 'Stopped', ''), [items[2], items[4]])
  assert.deepEqual(filterDownloads(items, 'Completed', ''), [items[0]])
})

test('all search words match only file and host, preserving order and duplicate filenames', () => {
  assert.deepEqual(filterDownloads(items, 'All', ' \t\n'), items)
  const hits = filterDownloads(items, 'Active', '  FILES \n cafE\u0301  MP3 ')
  assert.equal(hits.length, 2)
  assert.equal(hits[0], items[1])
  assert.equal(hits[1], items[3])
  assert.deepEqual(filterDownloads(items, 'All', 'media cafe'), [items[5]])
  assert.deepEqual(filterDownloads(items, 'Stopped', 'media cafe'), [])
  for (const word of ['hidden', 'completed', 'cafe pdf']) {
    assert.deepEqual(filterDownloads(items, 'All', word), [])
  }
})

test('icons use only the last filename suffix regardless of case', () => {
  const files = {
    'bundle.tar.GZ': 'Archive',
    'demo.webm': 'Video',
    'tune.opus': 'Audio',
    '壁紙.JPEG': 'Image',
    'notes.docx': 'Document',
    'main.test.ts': 'Code',
    'preview.pdf.EXE': 'App',
    'music.mp3.part': 'Other',
    'readme.constructor': 'Other',
    'notes.': 'Other',
    '.zip': 'Other',
    pdf: 'Other',
  }
  for (const [file, kind] of Object.entries(files)) assert.equal(fileKind(file), kind, file)
})

test('byte labels use powers of 1024 and carry rounded values across units', () => {
  for (const value of [-1, 0, NaN, Infinity]) assert.equal(formatBytes(value), '0 B')
  assert.equal(formatBytes(1023), '1023 B')
  assert.equal(formatBytes(1024), '1 KB')
  assert.equal(formatBytes(1536), '1.5 KB')
  assert.equal(formatBytes(1024 ** 2 - 1), '1 MB')
  assert.equal(formatBytes(2.84 * 1024 ** 3), '2.8 GB')
  assert.equal(formatBytes(2 ** 40), '1 TB')
})

test('progress is bounded, reserves 100% for all bytes received and tolerates unknown sizes', () => {
  for (const value of [-1, 0, NaN, Infinity]) {
    assert.equal(progressPercent(12, value), 0)
    assert.equal(progressPercent(value, 12), 0)
  }
  assert.equal(progressPercent(2, 3), 67)
  assert.equal(progressPercent(999, 1000), 99)
  assert.equal(progressPercent(10, 10), 100)
  assert.equal(progressPercent(20, 10), 100)
})

test('estimates require a running transfer with finite speed and known remaining bytes', () => {
  const transfer = { state: 'progressing', total: 130, received: 10, speed: 8 }
  const eta = (changes) => remainingTime({ ...transfer, ...changes })
  assert.equal(eta({}), '15 sec left')
  assert.equal(eta({ speed: 400 }), '1 sec left')
  assert.equal(eta({ speed: 1 }), '2 min left')
  assert.equal(eta({ total: 28810 }), '1 hr left')
  assert.equal(eta({ total: 38410 }), '1 hr 20 min left')
  for (const state of ['paused', 'interrupted', 'cancelled', 'failed', 'completed']) {
    assert.equal(eta({ state }), '')
  }
  for (const speed of [0, -1, Infinity, NaN, Number.MIN_VALUE]) assert.equal(eta({ speed }), '')
  for (const total of [0, 5, 10, Infinity, NaN]) assert.equal(eta({ total }), '')
  for (const received of [-1, Infinity, NaN]) assert.equal(eta({ received }), '')
})
