// A minimal WAV writer: RIFF/WAVE, PCM, 16-bit, mono. Node-only by convention (it
// lives with the host tools), though it needs nothing from Node.

const HEADER_SIZE = 44

/**
 * Encode mono samples as a 16-bit PCM .wav file.
 *
 * Samples are expected in −1 … 1; anything outside is clipped and NaN becomes silence.
 *
 * @param {Float32Array | Float64Array | number[]} samples
 * @param {number} sampleRate samples per second, a whole number ≥ 1 (for example 44100)
 * @returns {Uint8Array} the bytes of the .wav file
 */
export function encodeWAV(samples, sampleRate) {
  if (!Number.isInteger(sampleRate) || sampleRate < 1 || sampleRate > 0xffffffff) {
    throw new RangeError(`encodeWAV: sampleRate must be a whole number ≥ 1 (got ${sampleRate})`)
  }
  if (!samples || typeof samples.length !== 'number') {
    throw new TypeError('encodeWAV: samples must be an array of numbers (for example a Float32Array)')
  }
  const dataSize = samples.length * 2
  if (HEADER_SIZE - 8 + dataSize > 0xffffffff) {
    throw new RangeError(`encodeWAV: ${samples.length} samples do not fit in a WAV file`)
  }
  const out = new Uint8Array(HEADER_SIZE + dataSize)
  const view = new DataView(out.buffer)
  const ascii = (offset, text) => {
    for (let i = 0; i < text.length; i++) out[offset + i] = text.charCodeAt(i)
  }
  ascii(0, 'RIFF')
  view.setUint32(4, HEADER_SIZE - 8 + dataSize, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true) // size of the fmt chunk
  view.setUint16(20, 1, true) // format: PCM
  view.setUint16(22, 1, true) // channels
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // bytes per second
  view.setUint16(32, 2, true) // bytes per sample frame
  view.setUint16(34, 16, true) // bits per sample
  ascii(36, 'data')
  view.setUint32(40, dataSize, true)
  for (let i = 0; i < samples.length; i++) {
    let s = samples[i]
    if (!(s >= -1)) s = s < -1 ? -1 : 0 // NaN → 0
    else if (s > 1) s = 1
    view.setInt16(HEADER_SIZE + i * 2, Math.round(s * 32767), true)
  }
  return out
}

/**
 * Read back a 16-bit mono PCM .wav file written by `encodeWAV` (used by tests).
 * @param {Uint8Array} bytes
 * @returns {{ sampleRate: number, samples: Float32Array }}
 */
export function decodeWAV(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (offset) => String.fromCharCode(...bytes.subarray(offset, offset + 4))
  if (bytes.length < HEADER_SIZE || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') {
    throw new Error('decodeWAV: not a RIFF/WAVE file')
  }
  let sampleRate = 0
  let offset = 12
  while (offset + 8 <= bytes.length) {
    const id = tag(offset)
    const size = view.getUint32(offset + 4, true)
    const body = offset + 8
    if (id === 'fmt ') {
      const format = view.getUint16(body, true)
      const channels = view.getUint16(body + 2, true)
      const bits = view.getUint16(body + 14, true)
      if (format !== 1 || channels !== 1 || bits !== 16) {
        throw new Error(`decodeWAV: only 16-bit mono PCM is supported (format ${format}, ${channels} ch, ${bits} bit)`)
      }
      sampleRate = view.getUint32(body + 4, true)
    } else if (id === 'data') {
      if (!sampleRate) throw new Error('decodeWAV: data chunk before fmt chunk')
      if (body + size > bytes.length) throw new Error('decodeWAV: data chunk runs past the end of the file')
      const samples = new Float32Array(size >> 1)
      for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(body + i * 2, true) / 32767
      return { sampleRate, samples }
    }
    offset = body + size + (size & 1)
  }
  throw new Error('decodeWAV: no data chunk')
}
