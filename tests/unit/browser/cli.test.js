// The command line: `shot`, `run`, exit codes, timeouts, signals and clean-up.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from '../../../scripts/browser.js';
import { CLI, REPO_ROOT, FIXTURES, CLEAN, readPng, leftovers, chromePidsFor } from './harness-helpers.js';

const OPTIONS = { timeout: 90000 };
const SCRIPTS = path.join(FIXTURES, 'scripts');
let outDir;

before(() => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-browser-test-cli-'));
});
after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

/**
 * Run the CLI. `onStarted(child, info)` is called once the script has printed its first
 * JSON line (the fixture scripts print their profile directory and Chrome pid first).
 */
function cli(args, { cwd = REPO_ROOT, onStarted } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let started = false;
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (!started && onStarted && stdout.includes('\n')) {
        started = true;
        onStarted(child, JSON.parse(stdout.split('\n')[0]));
      }
    });
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (code, signal) => resolve({ code, signal, stdout, stderr, json: jsonLines(stdout) }));
  });
}

function jsonLines(stdout) {
  return stdout
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line));
}

test('--help prints usage and exits 0; no command exits 2', OPTIONS, async () => {
  const help = await cli(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /node scripts\/browser\.js shot <target> --out <file\.png>/);
  assert.match(help.stdout, /node scripts\/browser\.js run <script\.mjs>/);
  assert.match(help.stdout, /--timeout <seconds>/);
  const bare = await cli([]);
  assert.equal(bare.code, 2);
});

test('bad usage exits 2 with a hint and starts no browser', OPTIONS, async () => {
  for (const [args, message] of [
    [['shot', '#library'], /shot needs --out <file\.png>/],
    [['shot', '#a', '--out', 'x.png', '--size', 'big'], /--size must look like 1280x800, got "big"/],
    [['shot', '#a', '--out', 'x.png', '--frobnicate'], /unknown option --frobnicate/],
    [['shot', '#a', '--out'], /--out needs a value/],
    [['run'], /run needs exactly one script file/],
    [['run', 'x.mjs', '--timeout', 'soon'], /--timeout must be a positive number of seconds/],
    [['dance'], /unknown command "dance"/],
  ]) {
    const result = await cli(args);
    assert.equal(result.code, 2, args.join(' '));
    assert.match(result.stderr, message, args.join(' '));
    assert.match(result.stderr, /--help/);
  }
  const noScript = await cli(['run', 'tests/unit/browser/fixtures/scripts/absent.mjs']);
  assert.equal(noScript.code, 2);
  assert.match(noScript.stderr, /script not found/);
});

test('parseArgs understands flags, = forms and the -- separator', () => {
  assert.deepEqual(parseArgs(['shot', '#library', '--out', 'a.png', '--size=640x360', '--full-page', '--wait', '50']), {
    command: 'shot',
    positional: ['#library'],
    flags: { out: 'a.png', size: '640x360', 'full-page': true, wait: '50' },
    rest: [],
  });
  assert.deepEqual(parseArgs(['run', 's.mjs', '--console', '--', '--not-a-flag', 'x']), {
    command: 'run',
    positional: ['s.mjs'],
    flags: { console: true },
    rest: ['--not-a-flag', 'x'],
  });
  assert.throws(() => parseArgs(['shot', '--nope']), /unknown option --nope/);
});

test('shot saves a PNG of the requested size for a "#route"', OPTIONS, async () => {
  const out = path.join(outDir, 'deep', 'route.png');
  const result = await cli(['shot', '#library', '--root', FIXTURES, '--out', out, '--size', '800x450', '--eval', 'document.getElementById("route").textContent']);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^library\nsaved .*route\.png \(800x450\)\n$/);
  assert.equal(result.stderr, '');
  const png = readPng(out);
  assert.deepEqual([png.width, png.height], [800, 450]);
  assert.deepEqual(png.pixel(5, 5), [0x14, 0x12, 0x1f, 255]);
});

test('shot takes a path, --scale, --wait, --wait-for, and prints console errors', OPTIONS, async () => {
  const out = path.join(outDir, 'errors.png');
  const result = await cli(['shot', 'tests/unit/browser/fixtures/errors.html', '--out', out, '--size=400x300', '--scale', '2', '--wait', '50', '--wait-for', 'window.thrown === true']);
  assert.equal(result.code, 0, result.stderr);
  const png = readPng(out);
  assert.deepEqual([png.width, png.height], [800, 600]);
  assert.match(result.stderr, /the page reported errors \(2\):/);
  assert.match(result.stderr, /\[error\] deliberate console error \(tests\/unit\/browser\/fixtures\/errors\.html:8\)/);
  assert.match(result.stderr, /\[exception\] Uncaught RangeError: deliberate uncaught exception/);
  assert.doesNotMatch(result.stderr, /just a warning/);
});

test('shot --selector and --full-page, with a relative --out', OPTIONS, async () => {
  const element = await cli(['shot', 'tests/unit/browser/fixtures/page.html', '--out', 'pad.png', '--selector', '#pad'], { cwd: outDir });
  assert.equal(element.code, 0, element.stderr);
  assert.match(element.stdout, /saved pad\.png \(302x162\)/);
  assert.deepEqual([readPng(path.join(outDir, 'pad.png')).width, readPng(path.join(outDir, 'pad.png')).height], [302, 162]);
  const full = await cli(['shot', 'tests/unit/browser/fixtures/page.html', '--out', path.join(outDir, 'full.png'), '--full-page']);
  assert.equal(full.code, 0, full.stderr);
  assert.ok(readPng(path.join(outDir, 'full.png')).height > 1500);
});

test('shot exits 1 when the page does not exist', OPTIONS, async () => {
  const result = await cli(['shot', 'tests/unit/browser/fixtures/nope.html', '--out', path.join(outDir, 'nope.png')]);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /the server answered 404/);
  assert.equal(fs.existsSync(path.join(outDir, 'nope.png')), false);
});

test('run exits 0 when the script passes, passes extra args, and cleans up', OPTIONS, async () => {
  const result = await cli(['run', path.join(SCRIPTS, 'pass.mjs'), '--size', '900x600', '--', 'one', 'two']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stderr, '');
  const [info] = result.json;
  assert.equal(info.count, '1');
  assert.equal(info.name, 'lantern');
  assert.deepEqual(info.args, ['one', 'two']);
  assert.ok(info.family.includes(info.pid) && info.family.length > 2, 'the script saw its Chrome, helpers and crash handler');
  assert.deepEqual(await leftovers(info.profile, info.family), CLEAN);
  await assert.rejects(fetch(info.baseUrl + '/package.json'), 'the static server is gone');
});

test('run exits 1 and shows the stack when the script throws', OPTIONS, async () => {
  const result = await cli(['run', path.join(SCRIPTS, 'throws.mjs')]);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /the script .*throws\.mjs threw:/);
  assert.match(result.stderr, /Error: the script gave up on purpose\n\s+at /);
  assert.deepEqual(await leftovers(result.json[0].profile, result.json[0].family), CLEAN);
});

test('run exits 1 when the page logs console.error or throws', OPTIONS, async () => {
  const result = await cli(['run', path.join(SCRIPTS, 'page-errors.mjs'), '--console']);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /the run failed because the page reported errors; call page\.allowErrors\(\) if they are expected \(2\):/);
  assert.match(result.stderr, /\[error\] deliberate console error/);
  assert.match(result.stderr, /\[exception\] Uncaught RangeError: deliberate uncaught exception/);
  assert.match(result.stdout, /page \[warn\] just a warning/, '--console echoes page messages');
  assert.deepEqual(await leftovers(result.json[0].profile, result.json[0].family), CLEAN);
});

test('run exits 0 for the same page errors after page.allowErrors()', OPTIONS, async () => {
  const result = await cli(['run', path.join(SCRIPTS, 'page-errors-allowed.mjs')]);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(result.json[1].seen, ['warn', 'error', 'exception']);
  assert.deepEqual(await leftovers(result.json[0].profile, result.json[0].family), CLEAN);
});

test('run --timeout kills a hung run with exit code 124', OPTIONS, async () => {
  const started = Date.now();
  const result = await cli(['run', path.join(SCRIPTS, 'hangs.mjs'), '--timeout', '2']);
  const elapsed = Date.now() - started;
  assert.equal(result.code, 124);
  assert.match(result.stderr, /timed out after 2 s; Chrome and the server were killed/);
  assert.ok(elapsed >= 2000 && elapsed < 15000, `took ${elapsed} ms`);
  assert.deepEqual(await leftovers(result.json[0].profile, result.json[0].family), CLEAN);
});

for (const [signal, code] of [['SIGTERM', 143], ['SIGINT', 130]]) {
  test(`${signal} ends the run and cleans up`, OPTIONS, async () => {
    let info;
    let before;
    const result = await cli(['run', path.join(SCRIPTS, 'hangs.mjs')], {
      onStarted: (child, first) => {
        info = first;
        before = { pids: chromePidsFor(info.profile), profileExists: fs.existsSync(info.profile) };
        child.kill(signal);
      },
    });
    assert.ok(before.profileExists && before.pids.includes(info.pid), 'Chrome was running when the signal arrived');
    assert.equal(result.code, code);
    assert.deepEqual(await leftovers(info.profile, info.family), CLEAN);
  });
}

test('even SIGKILL leaves nothing behind: the watchdog cleans up', OPTIONS, async () => {
  let info;
  let before;
  const result = await cli(['run', path.join(SCRIPTS, 'hangs.mjs')], {
    onStarted: (child, first) => {
      info = first;
      before = { pids: chromePidsFor(info.profile), profileExists: fs.existsSync(info.profile) };
      child.kill('SIGKILL');
    },
  });
  assert.ok(before.profileExists && before.pids.includes(info.pid), 'Chrome was running when the process was killed');
  assert.equal(result.signal, 'SIGKILL');
  assert.deepEqual(await leftovers(info.profile, info.family, 12000), CLEAN);
});

test('several runs at the same time do not disturb each other', OPTIONS, async () => {
  const results = await Promise.all([
    cli(['run', path.join(SCRIPTS, 'pass.mjs'), '--', 'a']),
    cli(['run', path.join(SCRIPTS, 'pass.mjs'), '--', 'b']),
    cli(['shot', '#one', '--root', FIXTURES, '--out', path.join(outDir, 'one.png'), '--size', '320x200']),
    cli(['shot', '#two', '--root', FIXTURES, '--out', path.join(outDir, 'two.png'), '--size', '330x210']),
  ]);
  for (const result of results) assert.equal(result.code, 0, result.stderr);
  const [a, b] = results.map((result) => result.json[0]);
  assert.deepEqual([a.args, b.args], [['a'], ['b']]);
  assert.notEqual(a.profile, b.profile);
  assert.notEqual(a.baseUrl, b.baseUrl);
  assert.notEqual(a.pid, b.pid);
  assert.deepEqual([a.count, a.name, b.count, b.name], ['1', 'lantern', '1', 'lantern']);
  assert.equal(readPng(path.join(outDir, 'one.png')).width, 320);
  assert.equal(readPng(path.join(outDir, 'two.png')).width, 330);
  assert.deepEqual(await leftovers(a.profile, a.family), CLEAN);
  assert.deepEqual(await leftovers(b.profile, b.family), CLEAN);
});
