import assert from 'node:assert/strict'
import { win32 } from 'node:path'
import test from 'node:test'
import { captureFilename, captureSize, dragRect, renderBitmap, validEdits } from '../src/capture-model.ts'

const point = (x, y) => ({ x, y })
const rect = (x, y, width, height) => ({ x, y, width, height })
const noEdits = { redactions: [] }
const black = [0, 0, 0, 255]

test('capture dimensions bound both the longest side and total pixel count', () => {
  for (const [w, h] of [
    [1, 1],
    [800, 540],
    [16384, 1024],
    [1024, 16384],
    [4096, 4096],
  ]) {
    assert.ok(captureSize(w, h))
  }
  for (const side of [0, -1, 1.1, NaN, Infinity, '150', true, null, undefined, {}, 16385, 2 ** 32]) {
    assert.equal(captureSize(1, side), false)
    assert.equal(captureSize(side, 1), false)
  }
  assert.equal(captureSize(1025, 16384), false)
  assert.equal(captureSize(4096, 4097), false)
})

test('drag in any direction clamps to bounds and covers every partially selected pixel', () => {
  const drag = (a, b) => dragRect(a, b, 100, 60)
  for (const [a, b, expected] of [
    [point(2, 3), point(5, 6), rect(2, 3, 3, 3)],
    [point(5.1, 2.4), point(2.8, 3), rect(2, 2, 4, 1)],
    [point(6.6, 6.6), point(6.8, 6.8), rect(6, 6, 1, 1)],
    [point(-120, 65), point(101, -1), rect(0, 0, 100, 60)],
    [point(99.9, 59.9), point(105, 60), rect(99, 59, 1, 1)],
  ]) {
    assert.deepEqual(drag(a, b), expected)
    assert.deepEqual(drag(b, a), expected)
  }
})

test('clicks, lines, out-of-bounds and non-finite drags never become selections', () => {
  const start = point(2.5, 3.8)
  for (const end of [
    start,
    point(2.5, 6),
    point(4, 3.8),
    point(1, Infinity),
    point(NaN, 1),
    point('3', 5),
    null,
  ]) {
    assert.equal(dragRect(start, end, 10, 10), undefined)
  }
  assert.equal(dragRect(point(-4, 1), point(0, 5), 10, 10), undefined)
  assert.equal(dragRect(point(3, 10), point(7, 20), 10, 10), undefined)
  assert.equal(dragRect(point(0, 0), point(1, 1), 0, 1), undefined)
})

test('edits use original coordinates and require a dense list of at most fifty masks', () => {
  const crop = rect(1, 1, 1, 1)
  const other = rect(5, 5, 1, 1)
  for (const edits of [
    noEdits,
    { crop: undefined, redactions: [] },
    { crop, redactions: [other] },
    { redactions: Array(50).fill(crop) },
  ]) {
    assert.ok(validEdits(edits, 6, 6))
  }
  for (const edits of [
    null,
    undefined,
    [],
    'crop',
    {},
    { crop },
    Object.create(noEdits),
    { ...noEdits, extra: 1 },
    { ...noEdits, [Symbol()]: true },
    { crop: null, redactions: [] },
    { redactions: null },
    { redactions: crop },
    { redactions: Array(1) },
    { redactions: Array(51).fill(crop) },
    { redactions: Object.assign([crop], { extra: true }) },
  ])
    assert.equal(validEdits(edits, 6, 6), false)
  assert.equal(validEdits(noEdits, 2, 2.2), false)
})

test('one invalid crop or mask rejects the entire export', () => {
  const full = rect(0, 0, 4, 3)
  const data = Buffer.alloc(4 * 3 * 4)
  for (const invalid of [
    null,
    [],
    {},
    Object.create(full),
    { ...full, angle: 0 },
    { x: 0, y: 0, width: 4 },
    rect(-1, 0, 3, 3),
    rect(0, 1, 4, 3),
    rect(1, 0, 4, 3),
    rect(0, 0, 0, 2),
    rect(2.1, 1, 1, 1),
    rect(0, 0, 1, 0.5),
    rect(0, 0, 1, '2'),
    rect(NaN, 0, 1, 1),
    rect(0, Infinity, 1, 1),
    rect(0, 0, Number.MAX_SAFE_INTEGER, 1),
  ]) {
    for (const edits of [{ crop: invalid, redactions: [full] }, { redactions: [full, invalid] }]) {
      assert.equal(validEdits(edits, 4, 3), false)
      assert.equal(renderBitmap(data, 4, 3, edits), undefined)
    }
  }
})

test('a source needs exactly four bytes per pixel and even unedited output is a separate copy', () => {
  for (const data of [null, undefined, new Uint8Array(8), Buffer.alloc(7), Buffer.alloc(9)]) {
    assert.equal(renderBitmap(data, 2, 1, noEdits), undefined)
  }
  const source = Buffer.from([8, 1, 2, 3, 4, 5, 6, 7, 8, 9]).subarray(1, 9)
  const output = renderBitmap(source, 2, 1, noEdits)
  assert.deepEqual(output, { bitmap: source, width: 2, height: 1 })
  output.bitmap.fill(0)
  assert.deepEqual([...source], [1, 2, 3, 4, 5, 6, 7, 8])
})

test('cropping clips masks against all edges, forces opaque black and preserves unmasked channels', () => {
  const pixel = (x, y) => [x + 1, y + 1, x + y, 170]
  const rows = []
  const boxes = []
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 3; x++) {
      rows.push(...pixel(x, y))
      for (let w = 1; w <= 3 - x; w++) for (let h = 1; h <= 3 - y; h++) boxes.push(rect(x, y, w, h))
    }
  }
  const source = Buffer.from(rows)
  for (const crop of boxes)
    for (const mask of boxes) {
      const expected = []
      for (let y = crop.y; y < crop.y + crop.height; y++)
        for (let x = crop.x; x < crop.x + crop.width; x++) {
          const covered = x >= mask.x && x < mask.x + mask.width && y >= mask.y && y < mask.y + mask.height
          expected.push(...(covered ? black : pixel(x, y)))
        }
      const output = renderBitmap(source, 3, 3, { crop, redactions: [mask] })
      assert.deepEqual(output, { width: crop.width, height: crop.height, bitmap: Buffer.from(expected) })
    }
  assert.deepEqual([...source], rows)
})

test('unsorted, nested and overlapping masks never expose hidden pixels or mutate image edits', () => {
  const source = Buffer.alloc(8 * 2 * 4, 29)
  const masks = Object.freeze([
    rect(4, 0, 3, 1),
    rect(2, 0, 1, 1),
    rect(1, 0, 4, 1),
    rect(7, 1, 1, 1),
    rect(7, 1, 1, 1),
  ])
  const output = renderBitmap(source, 8, 2, { redactions: masks })
  const plain = [29, 29, 29, 29]
  assert.deepEqual(
    [...output.bitmap],
    [plain, ...Array(6).fill(black), ...Array(8).fill(plain), black].flat(),
  )
  assert.deepEqual(source, Buffer.alloc(64, 29))
})

test('default PNG name uses local time and omits page title and address', () => {
  const name = captureFilename(new Date(2026, 1, 7, 9, 0, 4))
  assert.equal(name, 'Elysium 2026-02-07 09-00-04.png')
  assert.equal(win32.basename(name), name)
  assert.equal(captureFilename(new Date(2026, 11, 30, 23, 59, 59)), 'Elysium 2026-12-30 23-59-59.png')
})
