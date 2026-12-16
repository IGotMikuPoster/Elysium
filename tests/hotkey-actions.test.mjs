import assert from 'node:assert/strict'
import test from 'node:test'
import { matchTool, targetsSource, toolAccelerator, toolCommand } from '../src/hotkey-actions.ts'
import { hotkeyDefaults } from '../src/hotkey-model.ts'

function key(chord, fields = {}) {
  const parts = chord.split(' ')
  const name = parts.pop()
  return {
    key: name === 'Space' ? ' ' : name.toLowerCase(),
    control: parts.includes('Ctrl'),
    shift: parts.includes('Shift'),
    alt: parts.includes('Alt'),
    modifiers: [],
    ...fields,
  }
}

test('every configured default and replacement reaches the tool, including function keys and Space', () => {
  for (const [tool, defaultChord] of Object.entries(hotkeyDefaults)) {
    if (defaultChord) {
      assert.equal(matchTool(key(defaultChord), {}, null), tool)
      assert.equal(matchTool(key(defaultChord), { [tool]: '' }, null), undefined)
      assert.equal(toolAccelerator({}, tool), defaultChord.split(' ').join('+'))
    }
    const map = { [tool]: 'Ctrl Alt Q' }
    assert.equal(matchTool(key('Ctrl Alt Q'), map, null), tool)
    assert.equal(matchTool(key('Ctrl Alt Q'), map, 'hotkeys'), undefined)
    assert.equal(toolAccelerator(map, tool), 'Ctrl+Alt+Q')
    assert.equal(toolAccelerator({ [tool]: '' }, tool), undefined)
    if (defaultChord) assert.equal(matchTool(key(defaultChord), map, null), undefined)
  }
})

test('tool dispatch, toggling, current tab identity and preview restrictions follow the action', () => {
  const direct = {
    split: 'toggleSplit',
    previousTab: 'previousTab',
    verticalTabs: 'verticalTabs',
    compactTabs: 'compactTabs',
    filterTabs: 'filterTabs',
  }
  for (const tool of [...Object.keys(hotkeyDefaults), 'hotkeys']) {
    if (tool === 'duplicate') assert.deepEqual(toolCommand(tool, null, 98), { type: 'duplicate', id: 98 })
    else if (direct[tool]) assert.deepEqual(toolCommand(tool, null, 34), { type: direct[tool] })
    else {
      assert.deepEqual(toolCommand(tool, null, 34), { type: 'panel', panel: tool })
      assert.deepEqual(toolCommand(tool, tool, 34), { type: 'panel', panel: null })
    }
  }
  for (const id of ['capture', 'trail', 'blocker', 'sites', 'split', 'reader', 'print', 'duplicate'])
    assert.ok(targetsSource(id))
  for (const id of ['hotkeys', 'commands', 'cleanup', 'media', 'bookmarks', 'history'])
    assert.ok(!targetsSource(id))
})

test('the editor and Find keys remain available and remapping cannot consume text or AltGraph', () => {
  const changed = { groups: 'F4', memory: 'Ctrl Shift G', duplicate: 'Ctrl Alt Q' }
  assert.equal(matchTool(key('Ctrl Alt K'), changed, null), 'hotkeys')
  assert.equal(matchTool(key('Ctrl Shift G'), changed, null), 'memory')
  assert.equal(matchTool(key('Ctrl Shift G'), changed, 'find'), undefined)
  assert.equal(matchTool(key('F4'), changed, 'find'), 'groups')
  for (const input of [
    key('Ctrl Alt Q', { modifiers: ['altGr'] }),
    key('Ctrl Alt Q', { modifiers: ['AltGraph'] }),
    key('F4', { isComposing: true }),
    key('F4', { meta: true }),
    key('Q'),
    key('Shift Q'),
    key('Alt Q'),
    key('Ctrl W'),
    key('Ctrl Shift Z'),
    key('Ctrl Alt Shift Q'),
    key('Ctrl K'),
    key('Ctrl F'),
  ])
    assert.equal(matchTool(input, changed, null), undefined)
})
