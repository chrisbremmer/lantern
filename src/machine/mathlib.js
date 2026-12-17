// Lantern math library: the exact number semantics of docs/spec/01-machine.md §4–5.
//
// Pure functions shared by the CPU and by the compiler's constant folder so the two
// can never disagree. Every argument and result is a 32-bit signed integer ("raw");
// a fix value v has raw = round(v * 65536). Isomorphic: no host APIs.

const TWO_PI = 2 * Math.PI

/**
 * Sine table for one full turn in 4096 steps: SIN_TABLE[i] = round(sin(2π·i/4096)·65536).
 * Only the first quadrant is computed; the rest is mirrored, so the table is exactly
 * symmetric on every host.
 */
const SIN_TABLE = new Int32Array(4096)
for (let i = 0; i <= 1024; i++) {
  const v = i === 1024 ? 65536 : Math.round(Math.sin((TWO_PI * i) / 4096) * 65536)
  SIN_TABLE[i] = v
  SIN_TABLE[2048 - i] = v
  SIN_TABLE[(2048 + i) & 0xfff] = -v
  SIN_TABLE[(4096 - i) & 0xfff] = -v
}

/**
 * 16.16 multiply: floor(a × b / 65536), computed exactly, truncated to 32 bits.
 * @param {number} a raw fix (int32)
 * @param {number} b raw fix (int32)
 * @returns {number} raw fix (int32)
 */
export function mulf(a, b) {
  a |= 0
  b |= 0
  // a = ah·65536 + al with 0 <= al < 65536, so both products stay below 2^53.
  return ((a >> 16) * b + Math.floor(((a & 0xffff) * b) / 65536)) | 0
}

/**
 * 16.16 divide: trunc(a × 65536 / b) (toward zero), truncated to 32 bits.
 * A zero divisor is a DIV_ZERO fault in the CPU and a compile error in the constant
 * folder; callers must check for it first. This function returns 0 for b = 0.
 * @param {number} a raw fix (int32)
 * @param {number} b raw fix (int32)
 * @returns {number} raw fix (int32)
 */
export function divf(a, b) {
  a |= 0
  b |= 0
  if (b === 0) return 0
  return Math.trunc((a * 65536) / b) | 0
}

/**
 * Sine of an angle in turns (raw 65536 = one full circle).
 * @param {number} raw angle, raw fix
 * @returns {number} raw fix in [-65536, 65536]
 */
export function fsin(raw) {
  return SIN_TABLE[(raw >> 4) & 0xfff]
}

/**
 * Cosine of an angle in turns: sin(t + 0.25).
 * @param {number} raw angle, raw fix
 * @returns {number} raw fix in [-65536, 65536]
 */
export function fcos(raw) {
  return SIN_TABLE[((raw + 16384) >> 4) & 0xfff]
}

/**
 * Angle of the vector (dx, dy) in turns, 0 <= result < 1 (raw 0 … 65535).
 * atan2(0, 0) is 0.
 * @param {number} dy raw fix (or any int32; only the ratio matters)
 * @param {number} dx raw fix
 * @returns {number} raw fix
 */
export function fatan2(dy, dx) {
  dy |= 0
  dx |= 0
  if (dy === 0 && dx === 0) return 0
  return Math.round((Math.atan2(dy, dx) / TWO_PI) * 65536) & 0xffff
}

/**
 * Square root of a fix: floor(sqrt(raw × 65536)); 0 for raw <= 0.
 * @param {number} raw raw fix
 * @returns {number} raw fix
 */
export function fsqrt(raw) {
  raw |= 0
  if (raw <= 0) return 0
  const n = raw * 65536 // < 2^47, exact
  let r = Math.floor(Math.sqrt(n))
  // Guard against a host sqrt that is one unit off near a perfect square.
  if (r * r > n) r--
  else if ((r + 1) * (r + 1) <= n) r++
  return r
}

/**
 * Decimal text of a fix with a fixed number of fraction digits (truncated, not
 * rounded): print uses 2 digits, trace uses 4. formatFix(-32768, 4) === '-0.5000'.
 * @param {number} raw raw fix (int32)
 * @param {number} digits number of fraction digits (0 gives just the integer part)
 * @returns {string}
 */
export function formatFix(raw, digits) {
  raw |= 0
  const neg = raw < 0
  const a = (neg ? -raw : raw) >>> 0 // |raw| as unsigned, so -2^31 works
  const ip = a >>> 16
  const sign = neg ? '-' : ''
  if (!(digits > 0)) return sign + ip
  const fp = Math.floor(((a & 0xffff) * Math.pow(10, digits)) / 65536)
  return sign + ip + '.' + String(fp).padStart(digits, '0')
}

/**
 * One step of the xorshift32 generator (13, 17, 5).
 * @param {number} x current state (any 32-bit pattern)
 * @returns {number} next state as an unsigned 32-bit number
 */
export function xorshift32(x) {
  x |= 0
  x ^= x << 13
  x ^= x >>> 17
  x ^= x << 5
  return x >>> 0
}
