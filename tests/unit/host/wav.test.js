import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodeWAV, decodeWAV } from '../../../src/host/wav.js'

const ascii = (bytes, start, n) => String.fromCharCode(...bytes.subarray(start, start + n))

test('the 44-byte header describes 16-bit mono PCM', () => {
  const wav = encodeWAV(new Float32Array(100), 44100)
  assert.ok(wav instanceof Uint8Array)
  assert.equal(wav.length, 44 + 200)
  const v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  assert.equal(ascii(wav, 0, 4), 'RIFF')
  assert.equal(v.getUint32(4, true), wav.length - 8)
  assert.equal(ascii(wav, 8, 4), 'WAVE')
  assert.equal(ascii(wav, 12, 4), 'fmt ')
  assert.equal(v.getUint32(16, true), 16)
  assert.equal(v.getUint16(20, true), 1, 'PCM')
  assert.equal(v.getUint16(22, true), 1, 'mono')
  assert.equal(v.getUint32(24, true), 44100)
  assert.equal(v.getUint32(28, true), 88200, 'byte rate')
  assert.equal(v.getUint16(32, true), 2, 'block align')
  assert.equal(v.getUint16(34, true), 16, 'bits per sample')
  assert.equal(ascii(wav, 36, 4), 'data')
  assert.equal(v.getUint32(40, true), 200)
})

test('samples are scaled to signed 16-bit little-endian, clipped, and NaN is silence', () => {
  const wav = encodeWAV([0, 1, -1, 0.5, -0.5, 2, -2, NaN, Infinity, -Infinity, 1e-9], 8000)
  const v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  const got = []
  for (let i = 0; i < 11; i++) got.push(v.getInt16(44 + i * 2, true))
  assert.deepEqual(got, [0, 32767, -32767, 16384, -16383, 32767, -32767, 0, 32767, -32767, 0])
  // 1.0 is bytes ff 7f
  assert.deepEqual([...wav.subarray(46, 48)], [0xff, 0x7f])
})

test('an empty recording is a valid header with no data', () => {
  const wav = encodeWAV(new Float32Array(0), 22050)
  assert.equal(wav.length, 44)
  const v = new DataView(wav.buffer)
  assert.equal(v.getUint32(4, true), 36)
  assert.equal(v.getUint32(40, true), 0)
  assert.equal(decodeWAV(wav).samples.length, 0)
})

test('round trip keeps the signal to within one 16-bit step', () => {
  const rate = 44100
  const samples = new Float32Array(rate / 10)
  for (let i = 0; i < samples.length; i++) samples[i] = 0.8 * Math.sin((2 * Math.PI * 440 * i) / rate)
  const back = decodeWAV(encodeWAV(samples, rate))
  assert.equal(back.sampleRate, rate)
  assert.equal(back.samples.length, samples.length)
  for (let i = 0; i < samples.length; i++) {
    assert.ok(Math.abs(back.samples[i] - samples[i]) <= 1 / 32767, `sample ${i}`)
  }
})

test('bad arguments are refused', () => {
  assert.throws(() => encodeWAV(new Float32Array(4), 0), /sampleRate/)
  assert.throws(() => encodeWAV(new Float32Array(4), 44100.5), /sampleRate/)
  assert.throws(() => encodeWAV(new Float32Array(4)), /sampleRate/)
  assert.throws(() => encodeWAV(null, 44100), /samples must be/)
})

test('decodeWAV rejects things that are not 16-bit mono WAV files', () => {
  assert.throws(() => decodeWAV(new Uint8Array(10)), /not a RIFF\/WAVE file/)
  const stereo = encodeWAV(new Float32Array(4), 8000)
  stereo[22] = 2
  assert.throws(() => decodeWAV(stereo), /only 16-bit mono PCM/)
})
