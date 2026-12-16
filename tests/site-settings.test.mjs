import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { setImmediate } from 'node:timers/promises'
import { SiteSettings } from '../src/site-settings.ts'
import { changeSite } from '../src/site-model.ts'

const host = 'garden.test'
const url = 'https://' + host + '/log'
function fixture(rule = {}) {
  const prefs = { defaultZoom: 110, siteRules: [{ host, ...rule }], allowedSites: [] }
  const settings = new SiteSettings(prefs)
  const page = { url: '', muted: false }
  settings.status(page)
  page.url = url
  function attach() {
    const sheets = []
    const removed = []
    const wc = Object.assign(new EventEmitter(), {
      muted: false,
      zoom: 1,
      isAudioMuted() {
        return this.muted
      },
      setAudioMuted(value) {
        this.muted = value
      },
      getZoomFactor() {
        return this.zoom
      },
      setZoomFactor(value) {
        this.zoom = value
      },
      isDestroyed() {
        return false
      },
      insertCSS() {
        const pending = Promise.withResolvers()
        sheets.push(pending)
        return pending.promise
      },
      async removeInsertedCSS(key) {
        removed.push(key)
      },
    })
    page.view = { webContents: wc }
    settings.attach(page, wc, () => {})
    return { wc, sheets, removed }
  }
  function change(request) {
    const next = changeSite(prefs, host, request)
    assert.equal(next.error, undefined)
    Object.assign(prefs, next)
    settings.rebuild()
    settings.refresh(page, request)
  }
  return { ...attach(), page, settings, attach, change }
}

test('initial site mute applies before navigation and remains separate from tab mute', () => {
  const { wc, page, settings, change } = fixture({ muted: true })
  assert.equal(wc.muted, true)
  settings.toggleMute(page)
  assert.equal(wc.muted, false)
  wc.emit('did-navigate', {}, url + '?page=2')
  assert.equal(wc.muted, false)
  wc.emit('did-navigate', {}, 'https://other.test/')
  settings.toggleMute(page)
  assert.equal(page.muted, true)
  wc.emit('did-navigate', {}, url)
  change({ type: 'reset', host })
  assert.equal(wc.muted, true)
  settings.toggleMute(page)
  assert.equal(wc.muted, false)
})

test('temporary zoom follows its tab across sleep and is bounded at both ends', () => {
  const { wc, page, settings, change, attach } = fixture({ zoom: 133 })
  assert.equal(wc.zoom, 1.33)
  for (let i = 0; i < 30; i++) wc.emit('zoom-changed', { preventDefault() {} }, 'in')
  assert.equal(wc.zoom, 2.5)
  delete page.view
  change({ type: 'defaultZoom', value: 125 })
  const next = attach().wc
  assert.equal(next.zoom, 2.5)
  for (let i = 0; i < 30; i++) settings.zoom(page, -1)
  assert.equal(next.zoom, 0.5)
  change({ type: 'zoom', host, value: null })
  assert.equal(next.zoom, 1.25)
  settings.zoom(page, -1)
  change({ type: 'defaultZoom', value: 100 })
  assert.equal(next.zoom, 1)
  assert.equal(settings.status(page).temporaryZoom, false)
})

test('out-of-order responses to rapid motion toggles cannot replace the newest sheet', async () => {
  const { wc, change, sheets, removed } = fixture({ motion: true })
  const toggle = (value) => change({ type: 'set', host, key: 'motion', value })
  wc.emit('dom-ready')
  wc.emit('did-stop-loading')
  assert.equal(sheets.length, 1)
  toggle(false)
  toggle(true)
  sheets[1].resolve('current')
  sheets[0].resolve('old')
  await setImmediate()
  assert.deepEqual(removed, ['old'])
  toggle(false)
  assert.deepEqual(removed, ['old', 'current'])
})

test('late motion styles are discarded across navigation and reapplied only to the matching host', async () => {
  const { wc, sheets, removed } = fixture({ motion: true })
  wc.emit('dom-ready')
  wc.emit('did-navigate', {}, 'https://other.test/')
  wc.emit('dom-ready')
  sheets[0].resolve('old')
  await setImmediate()
  assert.deepEqual(removed, ['old'])
  assert.equal(sheets.length, 1)
  wc.emit('did-navigate', {}, url)
  wc.emit('dom-ready')
  assert.equal(sheets.length, 2)
  sheets[1].resolve('new')
})
