// Shared helpers for the browser harness tests.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '../../..');
export const FIXTURES = path.join(HERE, 'fixtures');
export const CLI = path.join(REPO_ROOT, 'scripts/browser.js');
/** The fixture page as a goto target relative to the repository root. */
export const FIXTURE_PAGE = 'tests/unit/browser/fixtures/page.html';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Read a PNG file: checks the signature and the IHDR chunk, returns its size and a
 * `pixel(x, y)` function giving [r, g, b, a]. Supports what Chrome writes: 8-bit RGB / RGBA,
 * not interlaced.
 * @param {string} file
 */
export function readPng(file) {
  const data = fs.readFileSync(file);
  if (!data.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error(`${file} does not start with the PNG signature`);
  if (data.readUInt32BE(8) !== 13 || data.toString('latin1', 12, 16) !== 'IHDR') throw new Error(`${file}: first chunk is not IHDR`);
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  const bitDepth = data[24];
  const colorType = data[25];
  const interlace = data[28];
  const idat = [];
  let sawEnd = false;
  for (let offset = 8; offset < data.length; ) {
    const length = data.readUInt32BE(offset);
    const type = data.toString('latin1', offset + 4, offset + 8);
    if (type === 'IDAT') idat.push(data.subarray(offset + 8, offset + 8 + length));
    if (type === 'IEND') sawEnd = true;
    offset += 12 + length;
  }
  if (!sawEnd) throw new Error(`${file}: no IEND chunk, the file is truncated`);
  let rows = null;
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  const decode = () => {
    if (bitDepth !== 8 || channels === 0 || interlace !== 0) {
      throw new Error(`${file}: unsupported PNG flavour (bit depth ${bitDepth}, colour type ${colorType}, interlace ${interlace})`);
    }
    const raw = zlib.inflateSync(Buffer.concat(idat));
    const stride = width * channels;
    const out = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) {
      const filter = raw[y * (stride + 1)];
      const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      for (let i = 0; i < stride; i++) {
        const a = i >= channels ? out[y * stride + i - channels] : 0;
        const b = y > 0 ? out[(y - 1) * stride + i] : 0;
        const c = y > 0 && i >= channels ? out[(y - 1) * stride + i - channels] : 0;
        let predicted = 0;
        if (filter === 1) predicted = a;
        else if (filter === 2) predicted = b;
        else if (filter === 3) predicted = (a + b) >> 1;
        else if (filter === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        out[y * stride + i] = (line[i] + predicted) & 0xff;
      }
    }
    return out;
  };
  return {
    width,
    height,
    pixel(x, y) {
      rows ??= decode();
      const at = (y * width + x) * channels;
      return [rows[at], rows[at + 1], rows[at + 2], channels === 4 ? rows[at + 3] : 255];
    },
  };
}

/**
 * Process ids of every Chrome process (browser and helpers) using this profile directory.
 * @param {string} profileDir
 * @returns {number[]}
 */
export function chromePidsFor(profileDir) {
  const listing = execFileSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return listing
    .split('\n')
    .filter((line) => line.includes(`--user-data-dir=${profileDir}`))
    .map((line) => parseInt(line, 10));
}

/**
 * Process ids of every process descended from this browser, including the ones that left
 * its process group (Chrome's crash handler does): they all inherited the browser's
 * stderr log. Only works while the browser is running.
 * @param {string} profileDir
 * @returns {number[]}
 */
export function browserFamily(profileDir) {
  try {
    return execFileSync('lsof', ['-t', '--', profileDir + '.log'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean).map(Number);
  } catch {
    return [];
  }
}

function aliveChromePids(pids) {
  if (pids.length === 0) return [];
  let listing = '';
  try {
    listing = execFileSync('ps', ['-ww', '-o', 'pid=,command=', '-p', pids.join(',')], { encoding: 'utf8' });
  } catch {
    return []; // ps exits 1 when none of the pids exists
  }
  return listing
    .split('\n')
    .filter((line) => /Chrome|chrome_crashpad/.test(line))
    .map((line) => parseInt(line, 10));
}

/** What `leftovers` reports when nothing is left. */
export const CLEAN = { pids: [], family: [], profileExists: false, logExists: false };

/**
 * Wait (up to `timeoutMs`) until nothing of a browser is left, and report what still is:
 * Chrome processes using the profile, members of `family` (from `browserFamily`, taken
 * while it ran) that are still alive, the profile directory and the stderr log.
 * @param {string} profileDir
 * @param {number[]} [family]
 * @param {number} [timeoutMs]
 */
export async function leftovers(profileDir, family = [], timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const state = {
      pids: chromePidsFor(profileDir),
      family: aliveChromePids(family),
      profileExists: fs.existsSync(profileDir),
      logExists: fs.existsSync(profileDir + '.log'),
    };
    const clean = state.pids.length === 0 && state.family.length === 0 && !state.profileExists && !state.logExists;
    if (clean || Date.now() > deadline) return state;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
