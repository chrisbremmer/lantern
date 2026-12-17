import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  noteName, parseNote, noteNumber, octaveOf, semitoneOf, noteFrequency, transposeNote,
  noteForKey, PIANO_KEYS, NOTE_OFF, NOTE_OFF_CODE, keyLabelFor, codeLabel,
} from '../../../../web/tools/sound/notes.js'
import { noteName as cartNoteName } from '../../../../src/cart/text.js'

test('note numbers follow 03-audio.md §1: 1 = C-1, 13 = C-2, 46 = A-4, 96 = B-8', () => {
  assert.equal(noteName(1), 'C-1')
  assert.equal(noteName(13), 'C-2')
  assert.equal(noteName(46), 'A-4')
  assert.equal(noteName(96), 'B-8')
  assert.equal(noteName(0), '...')
  assert.equal(noteName(NOTE_OFF), 'off')
  assert.equal(noteName(98), '???')
  assert.equal(noteNumber(4, 9), 46)
  assert.equal(noteNumber(8, 11), 96)
  assert.equal(noteNumber(9, 0), 0)
  assert.equal(octaveOf(46), 4)
  assert.equal(semitoneOf(46), 9)
})

test('the cart format formula (octave − 1) × 12 + semitone + 1 for every note, and names agree with the cart serialiser', () => {
  const semis = { 'C-': 0, 'C#': 1, 'D-': 2, 'D#': 3, 'E-': 4, 'F-': 5, 'F#': 6, 'G-': 7, 'G#': 8, 'A-': 9, 'A#': 10, 'B-': 11 }
  for (let n = 1; n <= 96; n++) {
    const name = noteName(n)
    assert.equal(name, cartNoteName(n), `note ${n}`)
    assert.equal((Number(name[2]) - 1) * 12 + semis[name.slice(0, 2)] + 1, n)
    assert.equal(parseNote(name), n, `parse ${name}`)
  }
})

test('parseNote reads loose spellings and refuses what is not a note', () => {
  assert.equal(parseNote('c4'), 37)
  assert.equal(parseNote('C4'), 37)
  assert.equal(parseNote('Db4'), 38)
  assert.equal(parseNote('off'), NOTE_OFF)
  assert.equal(parseNote('...'), 0)
  for (const bad of ['E#4', 'B#3', 'Cb4', 'H-4', 'C-9', 'C-0', 'x']) assert.equal(parseNote(bad), null, bad)
})

test('A-4 is 440 Hz and an octave doubles the frequency', () => {
  assert.ok(Math.abs(noteFrequency(46) - 440) < 0.01, `A-4 = ${noteFrequency(46)}`)
  assert.ok(Math.abs(noteFrequency(1) - 32.7032) < 1e-9)
  assert.ok(Math.abs(noteFrequency(25) / noteFrequency(13) - 2) < 1e-12)
})

test('transposeNote keeps notes inside C-1…B-8 and leaves off and empty alone', () => {
  assert.equal(transposeNote(46, 1), 47)
  assert.equal(transposeNote(46, -12), 34)
  assert.equal(transposeNote(96, 1), 96)
  assert.equal(transposeNote(5, -12), 5)
  assert.equal(transposeNote(0, 5), 0)
  assert.equal(transposeNote(NOTE_OFF, 5), NOTE_OFF)
})

test('the computer keyboard is a two-row piano: Z is C, S is C#, Q is C an octave up', () => {
  assert.equal(noteForKey('KeyZ', 4), 37) // C-4
  assert.equal(noteForKey('KeyS', 4), 38) // C#4
  assert.equal(noteForKey('KeyM', 4), 48) // B-4
  assert.equal(noteForKey('Comma', 4), 49) // C-5
  assert.equal(noteForKey('KeyQ', 4), 49) // C-5
  assert.equal(noteForKey('Digit2', 4), 50) // C#5
  assert.equal(noteForKey('KeyU', 4), 60) // B-5
  assert.equal(noteForKey('KeyP', 4), 65) // E-6
  assert.equal(noteForKey('KeyZ', 1), 1)
  assert.equal(noteForKey('KeyP', 8), 0, 'above B-8 is not a note')
  assert.equal(noteForKey('KeyA', 4), 0, 'A is not a piano key')
  assert.equal(noteForKey(NOTE_OFF_CODE, 4), 0, 'the note-off key is not a piano key')
  // Each row is a chromatic run with no gaps or repeats.
  const bottom = ['KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyV', 'KeyG', 'KeyB', 'KeyH', 'KeyN', 'KeyJ', 'KeyM', 'Comma', 'KeyL', 'Period', 'Semicolon', 'Slash']
  const top = ['KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU', 'KeyI', 'Digit9', 'KeyO', 'Digit0', 'KeyP']
  bottom.forEach((code, i) => assert.equal(PIANO_KEYS[code], i, code))
  top.forEach((code, i) => assert.equal(PIANO_KEYS[code], 12 + i, code))
})

test('key labels for the on-screen piano', () => {
  assert.equal(keyLabelFor(0), 'Z')
  assert.equal(keyLabelFor(1), 'S')
  assert.equal(keyLabelFor(13), 'L')
  assert.equal(keyLabelFor(17), 'R')
  assert.equal(codeLabel('Digit5'), '5')
  assert.equal(codeLabel('Semicolon'), ';')
})
