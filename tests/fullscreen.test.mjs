import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { Fullscreen } from '../src/fullscreen.ts'

const url = 'https://studio.test/watch?episode=42#clip'
const main = { requestingUrl: url, isMainFrame: true }
const embed = { requestingUrl: 'https://player.test:8443/video?id=23', isMainFrame: false }

function site(url) {
  return Object.assign(new EventEmitter(), {
    url,
    focused: true,
    closed: false,
    exits: 0,
    getURL() {
      return this.url
    },
    isFocused() {
      return this.focused
    },
    isDestroyed() {
      return this.closed
    },
    async executeJavaScriptInIsolatedWorld() {
      this.exits++
    },
  })
}
function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const page = site(url)
  const host = Object.assign(new EventEmitter(), {
    webContents: site('elysium://shell/index.html'),
    full: false,
    focused: true,
    isFocused() {
      return this.focused
    },
    isFullScreen() {
      return this.full
    },
    setFullScreen(value) {
      this.full = value
      this.emit(value ? 'enter-full-screen' : 'leave-full-screen')
    },
  })
  const window = { active: { id: 1, space: 'personal', url, contents: page }, refreshes: 0, focus: 0 }
  const controller = new Fullscreen(
    host,
    () => window.active,
    () => window.refreshes++,
    () => window.focus++,
  )
  controller.watch(page)
  t.after(() => controller.dispose())
  return {
    page,
    window,
    host,
    controller,
    request: (details = main) => controller.request(page, 'fullscreen', details),
  }
}

test('fullscreen requires the active focused site and accepts no unrelated permissions', (t) => {
  const { controller, request, page, host, window } = setup(t)
  for (const permission of [
    'automatic-fullscreen',
    'media',
    'keyboardLock',
    'pointerLock',
    'notifications',
    'display-capture',
    'unknown',
  ]) {
    assert.equal(controller.canRequest(page, permission, main), false)
    assert.equal(controller.request(page, permission, main), false)
  }
  assert.equal(controller.canRequest(null, 'fullscreen', main), false)
  assert.equal(controller.request(site(url), 'fullscreen', main), false)
  for (const requestingUrl of [
    'about:blank',
    'data:text/plain,video',
    'file:///C:/test',
    '',
    null,
    'https://different.test/',
  ]) {
    assert.equal(request({ ...main, requestingUrl }), false)
  }
  host.focused = false
  assert.equal(request(), false)
  host.focused = true
  page.focused = false
  assert.equal(request(), false)
  page.focused = true
  page.closed = true
  assert.equal(request(), false)
  page.closed = false
  const saved = window.active
  window.active = null
  assert.equal(request(), false)
  window.active = saved
  assert.equal(request(), true)
  assert.equal(controller.snapshot, null)
  assert.equal(host.full, false)
})

test('one request owns entry, with a frame origin, no URL path and no stale permission', (t) => {
  const { controller, request, page, host } = setup(t)
  assert.ok(request(embed))
  assert.equal(request(), false)
  page.emit('enter-html-full-screen')
  assert.deepEqual(controller.snapshot, { kind: 'page', bar: true, origin: 'https://player.test:8443' })
  assert.equal(request(), false)
  assert.equal(host.full, true)
  page.emit('leave-html-full-screen')
  assert.equal(page.exits, 0)
  assert.equal(host.full, false)
  page.emit('enter-html-full-screen')
  assert.equal(controller.snapshot, null)
  assert.equal(page.exits, 1)
  assert.equal(host.full, false)
})

test('cancelled, backgrounded and expired requests cannot activate a window', (t) => {
  const { controller, request, page, host, window } = setup(t)
  const here = window.active
  for (const cancel of [
    () => host.emit('blur'),
    () => {
      window.active = null
      controller.sync()
      window.active = here
    },
    () => page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false }),
    () => t.mock.timers.tick(3100),
  ]) {
    assert.ok(request())
    cancel()
    page.emit('enter-html-full-screen')
    assert.equal(host.full, false)
    assert.equal(controller.snapshot, null)
  }
  assert.equal(page.exits, 4)
})

test('the strip hides, stays while hovered, reappears at the screen edge and cleans up on exit', (t) => {
  const { controller, host, page, window } = setup(t)
  controller.toggle()
  assert.equal(controller.inset, 48)
  assert.equal(controller.snapshot.origin, 'https://studio.test')
  controller.hover(true)
  t.mock.timers.tick(5000)
  assert.equal(controller.inset, 48)
  controller.hover(false)
  t.mock.timers.tick(1500)
  assert.equal(controller.inset, 0)
  page.emit('before-mouse-event', {}, { type: 'mouseMove', y: 100 })
  assert.equal(controller.inset, 0)
  page.emit('before-mouse-event', {}, { type: 'mouseMove', y: 1 })
  assert.equal(controller.inset, 48)
  t.mock.timers.tick(3501)
  assert.equal(controller.inset, 0)
  host.emit('focus')
  assert.equal(controller.inset, 48)
  host.setFullScreen(false)
  assert.equal(controller.inset, undefined)
  assert.equal(page.listenerCount('before-mouse-event'), 0)
  const count = window.refreshes
  t.mock.timers.tick(5000)
  assert.equal(window.refreshes, count)
})

test('F11 follows tab and origin changes but ends on a Space switch or panel', (t) => {
  const { controller, host, window, page } = setup(t)
  controller.toggle()
  t.mock.timers.tick(4000)
  window.active.url = 'https://studio.test/next'
  controller.sync()
  assert.equal(controller.inset, 0)
  window.active.url = 'https://stream.test/'
  controller.sync()
  assert.equal(controller.snapshot.origin, 'https://stream.test')
  assert.equal(controller.inset, 48)
  window.active = { id: 2, space: 'personal', url: '' }
  controller.sync()
  assert.equal(controller.snapshot.origin, '')
  assert.equal(page.listenerCount('before-mouse-event'), 0)
  assert.equal(host.webContents.listenerCount('before-mouse-event'), 1)
  window.active.space = 'private'
  controller.sync()
  assert.equal(host.full, false)
  assert.equal(host.webContents.listenerCount('before-mouse-event'), 0)
  controller.toggle()
  window.active = null
  controller.sync()
  assert.equal(host.full, false)
})

test('a document can return to F11 but a browser exit ends both modes', (t) => {
  const { controller, page, request, host } = setup(t)
  controller.toggle()
  assert.ok(request())
  page.emit('enter-html-full-screen')
  assert.equal(controller.snapshot.kind, 'page')
  page.emit('leave-html-full-screen')
  assert.equal(controller.snapshot.kind, 'browser')
  assert.ok(request())
  page.emit('enter-html-full-screen')
  controller.exit()
  assert.equal(page.exits, 1)
  page.emit('leave-html-full-screen')
  assert.equal(host.full, false)
  assert.equal(controller.snapshot, null)
})

test('same-document navigation keeps playback, while a new document or tab change exits it', (t) => {
  const { controller, request, page, window, host } = setup(t)
  assert.ok(request())
  page.emit('enter-html-full-screen')
  page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
  page.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
  assert.equal(host.full, true)
  page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  assert.equal(host.full, false)
  assert.ok(request())
  page.emit('enter-html-full-screen')
  window.active = { id: 2, space: 'personal', url, contents: site(url) }
  controller.sync()
  assert.equal(host.full, false)
  assert.equal(page.exits, 2)
})

// Destruction can occur before Chromium announces the matching leave event.
test('a destroyed site releases the window without sending commands back to it', (t) => {
  const { controller, request, page, host } = setup(t)
  assert.ok(request())
  page.emit('enter-html-full-screen')
  page.closed = true
  page.emit('destroyed')
  assert.equal(host.full, false)
  assert.equal(controller.snapshot, null)
  assert.equal(page.exits, 0)
})
