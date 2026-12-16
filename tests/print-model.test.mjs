import assert from 'node:assert/strict'
import { win32 } from 'node:path'
import test from 'node:test'
import {
  defaultPrintSettings as defaults,
  pdfOptions,
  printerOptions,
  printFilename,
  printRanges,
  printSettings,
} from '../src/print-model.ts'

test('empty means all pages, explicit ranges are inclusive, sorted, disjoint and zero-based', () => {
  assert.deepEqual(printRanges(''), [])
  assert.deepEqual(printRanges(' \t '), [])
  assert.deepEqual(printRanges('1-3, 5'), [
    { from: 0, to: 2 },
    { from: 4, to: 4 },
  ])
  assert.deepEqual(printRanges(' 9999, 6 - 7, 4-5, 2-4, 3, 9-9, 1, 6, 9 '), [
    { from: 0, to: 6 },
    { from: 8, to: 8 },
    { from: 9998, to: 9998 },
  ])
  assert.deepEqual(printRanges('1-9999'), [{ from: 0, to: 9998 }])
})

test('malformed, incomplete and oversized selections never become all pages', () => {
  for (const range of [
    null,
    undefined,
    {},
    2,
    ['1'],
    '0',
    '00',
    '01',
    '-1',
    '+1',
    '1-',
    '2--3',
    '4-3',
    '1-0',
    '0-1',
    '1,',
    ',1',
    '2,,4',
    '2, ,4',
    '1 2',
    '1.5',
    '1e3',
    '1\n',
    '\n',
    '1\u0000',
    '2,3,garbage',
    '1,2;4',
    '1-2-3',
    '9999-10000',
    '10000',
    '12-13,'.repeat(30) + '1',
    ' '.repeat(161),
    '1,'.repeat(80) + '1',
  ]) {
    assert.equal(printRanges(range), undefined)
    assert.equal(printSettings({ ...defaults, range }), undefined)
  }
  assert.deepEqual(printRanges('1,'.repeat(79) + ' 1'), [{ from: 0, to: 0 }])
})

test('normalized settings round-trip even when a long range list leaves no room for spaces', () => {
  const range = Array.from({ length: 40 }, (_, i) => String(199 - 2 * i)).join(',')
  const normalized = printSettings({ ...defaults, range })
  assert.ok(normalized.range.length <= 160)
  assert.deepEqual(printSettings(normalized), normalized)
  assert.deepEqual(printRanges(normalized.range), printRanges(range))
  const messy = { ...defaults, range: ' 9 , 1 - 2, 2-4, 7,9 ' }
  assert.equal(printSettings(messy).range, '1-4, 7, 9')
  assert.equal(messy.range, ' 9 , 1 - 2, 2-4, 7,9 ')
})

test('print settings use an explicit schema and do not coerce partial or untrusted input', () => {
  assert.deepEqual(defaults, {
    paper: 'A4',
    landscape: false,
    margins: 'default',
    scale: 100,
    range: '',
    background: false,
    numbers: false,
  })
  assert.deepEqual(printSettings(defaults), defaults)
  assert.notEqual(printSettings(defaults), defaults)
  for (const key of Object.keys(defaults)) {
    const copy = { ...defaults }
    delete copy[key]
    assert.equal(printSettings(copy), undefined)
  }
  for (const raw of [null, undefined, false, 5, 'A4', [], {}, Object.create(defaults)]) {
    assert.equal(printSettings(raw), undefined)
  }
  for (const invalid of [
    { scale: 0 },
    { scale: 24 },
    { scale: 201 },
    { scale: Infinity },
    { scale: NaN },
    { scale: 25.5 },
    { scale: '75' },
    { paper: 'letter' },
    { paper: 'A2' },
    { paper: ['A4'] },
    { paper: { height: 10, width: 20 } },
    { margins: 'custom' },
    { margins: { marginType: 'none' } },
    { margins: 'constructor' },
    { landscape: 1 },
    { background: 'false' },
    { numbers: null },
    { range: '3-2' },
    { silent: true },
    { deviceName: 'Printer' },
    { headerTemplate: '<script></script>' },
    { footerTemplate: 'private' },
  ]) {
    const raw = { ...defaults, ...invalid }
    assert.equal(printSettings(raw), undefined)
    assert.throws(() => pdfOptions(raw), TypeError)
    assert.throws(() => printerOptions(raw), TypeError)
  }
})

test('PDF and native options share paper and orientation, use their respective units and request a print dialog', () => {
  for (const paper of ['A4', 'Letter', 'Legal', 'A3', 'A5']) {
    for (const scale of [25, 75, 100, 169, 200]) {
      const settings = { ...defaults, paper, scale, background: true, landscape: true, range: '11, 6-7, 5' }
      const pdf = pdfOptions(settings)
      const native = printerOptions(settings)
      for (const options of [pdf, native]) {
        assert.equal(options.pageSize, paper)
        assert.equal(options.landscape, true)
        assert.equal(options.printBackground, true)
      }
      assert.equal(pdf.scale, scale / 100)
      assert.equal(pdf.pageRanges, '5-7, 11')
      assert.equal(pdf.generateTaggedPDF, true)
      assert.equal(pdf.preferCSSPageSize, false)
      assert.equal(native.scaleFactor, scale)
      assert.equal(native.silent, false)
      assert.deepEqual(native.pageRanges, [
        { from: 4, to: 6 },
        { from: 10, to: 10 },
      ])
    }
  }
  assert.equal(pdfOptions(defaults).pageRanges, '')
  assert.deepEqual(printerOptions(defaults).pageRanges, [])
})

test('margin presets map to PDF inches and native printer margins', () => {
  for (const [margins, inches] of [
    ['default', 1 / 2.54],
    ['narrow', 0.25],
    ['none', 0],
    ['wide', 1],
  ]) {
    const settings = { ...defaults, margins }
    const pdf = pdfOptions(settings)
    const native = printerOptions(settings)
    const custom = margins === 'narrow' || margins === 'wide'
    assert.equal(native.margins.marginType, custom ? 'custom' : margins)
    for (const side of ['top', 'right', 'bottom', 'left']) {
      assert.equal(pdf.margins[side], inches)
      if (custom) assert.equal(native.margins[side], inches * 96)
    }
  }
})

test('only the opt-in PDF footer displays page numbers, leaving title, URL and date out of headers', () => {
  const plain = pdfOptions(defaults)
  assert.equal(plain.displayHeaderFooter, false)
  assert.equal(plain.headerTemplate, undefined)
  assert.equal(plain.footerTemplate, undefined)
  const settings = { ...defaults, numbers: true, margins: 'none' }
  const pdf = pdfOptions(settings)
  assert.equal(pdf.displayHeaderFooter, true)
  assert.equal(pdf.headerTemplate, '<span></span>')
  assert.match(pdf.footerTemplate, /class="pageNumber"/)
  assert.match(pdf.footerTemplate, /class="totalPages"/)
  assert.doesNotMatch(pdf.footerTemplate, /title|url|date/i)
  assert.equal(pdf.margins.top, 0)
  assert.equal(pdf.margins.bottom, 0.4)
  assert.equal(pdfOptions({ ...settings, margins: 'wide' }).margins.bottom, 1)
  const native = printerOptions(settings)
  assert.equal(native.header, undefined)
  assert.equal(native.footer, undefined)
  assert.equal(native.silent, false)
})

test('suggested PDF names stay in one Windows path component with one unambiguous extension', () => {
  assert.equal(printFilename('  A summer   evening.pdf.PDF '), 'A summer evening.pdf')
  assert.equal(printFilename('星空 🪐'), '星空 🪐.pdf')
  for (const title of [
    '..\\..\\report.pdf.exe',
    'C:\\temp\\secret.doc',
    '//server/Shared/receipt.pdf:stream',
    'A <book> *|:"?',
    'receipt\u202efdp.exe',
    'report\u2067.pdf\u2069.lnk',
    '  ..hidden.\r\n',
    'Ｆｏｏ．ｅｘｅ',
    'another\u3002exe',
    'a\u0000b\u200fc',
    'A'.repeat(119) + '🪐'.repeat(250),
    'a'.repeat(10000),
    '\udc00foo\ud800',
  ]) {
    const name = printFilename(title)
    assert.equal(win32.basename(name), name)
    assert.match(name, /^[^.]+\.pdf$/u)
    assert.doesNotMatch(name, /[\p{Cc}\p{Cf}\p{Cs}<>:"/\\|?*]|\s\.pdf$/u)
    assert.ok(name.length <= 124)
  }
})

test('empty titles and Windows device names receive safe defaults including compatibility digits', () => {
  for (const name of [
    '',
    '.',
    '...',
    '.PDF',
    null,
    '\u202e',
    ' \n ',
    '  CON.',
    'NUL.pdf',
    'PRN',
    'AUX',
    'CLOCK$',
    'CONIN$',
    'CONOUT$',
    'COM1',
    'com¹',
    'Com７',
    'LPT9',
    'lpt²',
    'LPT³.PDF',
  ])
    assert.equal(printFilename(name), 'Page.pdf')
  assert.equal(printFilename('Conifers'), 'Conifers.pdf')
})
