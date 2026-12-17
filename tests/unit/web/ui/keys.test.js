import test from 'node:test'
import assert from 'node:assert/strict'
import { parseChord, matchChord, formatChord, formatChordParts, firesWhileTyping, keyFromCode, normalizeKeyName, isMacPlatform } from '../../../../web/lib/ui/keys-core.js'

/** A keyboard event with only the fields matching reads. */
const ev = (key, mods = {}, code) => ({ key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods })

test('parseChord reads modifiers and one key', () => {
  assert.deepEqual({ ...parseChord('mod+z') }, { key: 'z', mod: true, ctrl: false, meta: false, alt: false, shift: false, anyShift: false })
  assert.deepEqual({ ...parseChord('Mod+Shift+Z') }, { key: 'z', mod: true, ctrl: false, meta: false, alt: false, shift: true, anyShift: false })
  assert.deepEqual({ ...parseChord('ctrl+alt+delete') }, { key: 'delete', mod: false, ctrl: true, meta: false, alt: true, shift: false, anyShift: false })
  assert.equal(parseChord('cmd+k').meta, true)
  assert.equal(parseChord('option+left').alt, true)
  assert.equal(parseChord('option+left').key, 'arrowleft')
})

test('key names are normalised', () => {
  assert.equal(parseChord('Esc').key, 'escape')
  assert.equal(parseChord('return').key, 'enter')
  assert.equal(parseChord('space').key, 'space')
  assert.equal(parseChord('up').key, 'arrowup')
  assert.equal(parseChord('F5').key, 'f5')
  assert.equal(parseChord('mod+plus').key, '+')
  assert.equal(parseChord('mod++').key, '+')
  assert.equal(parseChord('+').key, '+')
  assert.equal(parseChord('?').key, '?')
  assert.equal(parseChord('mod+/').key, '/')
  assert.equal(normalizeKeyName(' '), 'space')
  assert.equal(normalizeKeyName('ArrowLeft'), 'arrowleft')
})

test('parseChord explains what is wrong with a bad chord', () => {
  assert.throws(() => parseChord(''), /must be a string such as "mod\+z"/)
  assert.throws(() => parseChord(/** @type {any} */ (null)), /must be a string/)
  assert.throws(() => parseChord('mod+'), /empty part/)
  assert.throws(() => parseChord('mod+shift'), /modifiers but no key/)
  assert.throws(() => parseChord('a+b'), /names two keys \("a" and "b"\)/)
  assert.throws(() => parseChord('mod+banana'), /"banana" is not a key name/)
  assert.throws(() => parseChord('f13'), /not a key name/)
})

test('mod is Control off the Mac and Command on it', () => {
  assert.equal(matchChord('mod+z', ev('z', { ctrlKey: true })), true)
  assert.equal(matchChord('mod+z', ev('z', { metaKey: true })), false)
  assert.equal(matchChord('mod+z', ev('z', { metaKey: true }), { mac: true }), true)
  assert.equal(matchChord('mod+z', ev('z', { ctrlKey: true }), { mac: true }), false)
})

test('modifiers must match exactly', () => {
  assert.equal(matchChord('mod+z', ev('z', { ctrlKey: true, shiftKey: true })), false, 'undo is not redo')
  assert.equal(matchChord('mod+shift+z', ev('Z', { ctrlKey: true, shiftKey: true })), true)
  assert.equal(matchChord('mod+shift+z', ev('z', { ctrlKey: true })), false)
  assert.equal(matchChord('z', ev('z', { ctrlKey: true })), false)
  assert.equal(matchChord('z', ev('z', { altKey: true })), false)
  assert.equal(matchChord('z', ev('z')), true)
  assert.equal(matchChord('z', ev('Z', { shiftKey: true })), false, 'a bare letter does not match its capital')
  assert.equal(matchChord('ctrl+z', ev('z', { ctrlKey: true }), { mac: true }), true, 'ctrl means Control everywhere')
})

test('symbols ignore Shift, which the layout already used', () => {
  assert.equal(matchChord('?', ev('?', { shiftKey: true })), true)
  assert.equal(matchChord('?', ev('?')), true)
  assert.equal(matchChord('mod+/', ev('/', { ctrlKey: true })), true)
  assert.equal(matchChord('shift+?', ev('?')), false, 'an explicit shift is still required')
})

test('named keys', () => {
  assert.equal(matchChord('escape', ev('Escape')), true)
  assert.equal(matchChord('space', ev(' ')), true)
  assert.equal(matchChord('mod+enter', ev('Enter', { ctrlKey: true })), true)
  assert.equal(matchChord('shift+tab', ev('Tab', { shiftKey: true })), true)
  assert.equal(matchChord('alt+left', ev('ArrowLeft', { altKey: true })), true)
  assert.equal(matchChord('f1', ev('F1')), true)
  assert.equal(matchChord('delete', ev('Delete')), true)
  assert.equal(matchChord('enter', ev('Escape')), false)
})

test('the physical key is used when the typed character is not the letter', () => {
  // Option+Z on a Mac types Ω.
  assert.equal(matchChord('alt+z', ev('Ω', { altKey: true }, 'KeyZ')), true)
  assert.equal(matchChord('mod+1', ev('!', { ctrlKey: true }, 'Digit1')), true)
  assert.equal(matchChord('alt+z', ev('Ω', { altKey: true }, 'KeyX')), false)
  assert.equal(keyFromCode('KeyQ'), 'q')
  assert.equal(keyFromCode('Digit7'), '7')
  assert.equal(keyFromCode('Slash'), '')
  assert.equal(keyFromCode(undefined), '')
})

test('events without a usable key never match', () => {
  assert.equal(matchChord('z', /** @type {any} */ ({})), false)
  assert.equal(matchChord('z', ev('Unidentified')), false)
})

test('which chords fire while typing in a text field', () => {
  assert.equal(firesWhileTyping('mod+s'), true)
  assert.equal(firesWhileTyping('ctrl+k'), true)
  assert.equal(firesWhileTyping('escape'), true)
  assert.equal(firesWhileTyping('f1'), true)
  assert.equal(firesWhileTyping('b'), false)
  assert.equal(firesWhileTyping('?'), false)
  assert.equal(firesWhileTyping('space'), false)
  assert.equal(firesWhileTyping('alt+left'), false)
  assert.equal(firesWhileTyping('shift+tab'), false)
})

test('chords are written the way each platform writes them', () => {
  assert.equal(formatChord('mod+z'), 'Ctrl+Z')
  assert.equal(formatChord('mod+shift+z'), 'Ctrl+Shift+Z')
  assert.equal(formatChord('mod+enter'), 'Ctrl+Enter')
  assert.equal(formatChord('mod+z', { mac: true }), '⌘Z')
  assert.equal(formatChord('mod+shift+z', { mac: true }), '⇧⌘Z')
  assert.equal(formatChord('alt+left', { mac: true }), '⌥←')
  assert.equal(formatChord('escape'), 'Esc')
  assert.equal(formatChord('f5'), 'F5')
  assert.equal(formatChord('?'), '?')
  assert.deepEqual(formatChordParts('ctrl+alt+delete'), ['Ctrl', 'Alt', 'Del'])
  assert.deepEqual(formatChordParts('space'), ['Space'])
})

test('isMacPlatform', () => {
  for (const mac of ['MacIntel', 'macOS', 'iPhone', 'iPad']) assert.equal(isMacPlatform(mac), true, mac)
  for (const other of ['Win32', 'Linux x86_64', 'Android', '', undefined, null]) assert.equal(isMacPlatform(other), false, String(other))
})
