// The `page` API against a real headless Chrome and the fixture page.

import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from '../../../scripts/browser.js';
import { toExpression } from '../../../scripts/browser/page.js';
import { FIXTURES, FIXTURE_PAGE, CLEAN, readPng, chromePidsFor, browserFamily, leftovers } from './harness-helpers.js';

const AMBER = [240, 160, 48, 255]; // #f0a030, the stroke colour of the fixture canvas
const BLACK = [0, 0, 0, 255];
const OPTIONS = { timeout: 60000 };

/** @type {import('../../../scripts/browser.js').Page} */
let page;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-browser-test-out-'));
  page = await launch();
});
after(async () => {
  await page?.close();
  fs.rmSync(outDir, { recursive: true, force: true });
});

/** Poll a Node-side condition (page events arrive asynchronously). */
async function until(condition, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
}

/** Load the fixture from scratch, at the default size, with an empty console. */
async function fresh(target = FIXTURE_PAGE) {
  await page.size(1280, 800, { scale: 1 });
  await page.goto('about:blank');
  await page.goto(target);
  await page.waitFor('window.fx?.ready === true');
  page.clearConsole();
  page.allowed = null;
}

describe('launch', OPTIONS, () => {
  test('gives a page on a private server and a private Chrome', () => {
    assert.match(page.baseUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.ok(Number.isInteger(page.chromePid) && page.chromePid > 0);
    assert.ok(fs.existsSync(page.profileDir), 'the temporary profile exists while the browser runs');
    assert.match(path.basename(page.profileDir), /^lantern-browser-/);
    const pids = chromePidsFor(page.profileDir);
    assert.ok(pids.includes(page.chromePid), 'the Chrome browser process uses the temporary profile');
  });

  test('the viewport is exactly the requested size and the tab has focus', async () => {
    await fresh();
    assert.deepEqual(await page.eval('[innerWidth, innerHeight, devicePixelRatio]'), [1280, 800, 1]);
    assert.equal(await page.eval('document.hasFocus()'), true);
    assert.equal(await page.eval('document.visibilityState'), 'visible');
  });

  test('requestAnimationFrame ticks at about 60 per second', async (t) => {
    await fresh();
    const count = await page.eval(`new Promise((resolve) => {
      let n = 0;
      const start = performance.now();
      const tick = () => { n++; performance.now() - start < 1000 ? requestAnimationFrame(tick) : resolve(n); };
      requestAnimationFrame(tick);
    })`);
    t.diagnostic(`rAF callbacks in one second: ${count}`);
    assert.ok(count >= 40 && count <= 70, `expected about 60 rAF callbacks per second, counted ${count}`);
  });

  test('audio can start without a click', async () => {
    await fresh();
    const state = await page.eval(async () => {
      const audio = new AudioContext();
      await audio.resume();
      const result = audio.state;
      await audio.close();
      return result;
    });
    assert.equal(state, 'running');
  });

  test('the system clipboard is out of reach of the page', async () => {
    await fresh();
    const states = await page.eval(() =>
      Promise.all(['clipboard-read', 'clipboard-write'].map((name) => navigator.permissions.query({ name }).then((p) => p.state))),
    );
    assert.deepEqual(states, ['denied', 'denied']);
  });
});

describe('eval', OPTIONS, () => {
  before(() => fresh());

  test('returns JSON-serialisable values', async () => {
    assert.equal(await page.eval('1 + 2'), 3);
    assert.equal(await page.eval('document.title'), 'Browser harness fixture');
    assert.deepEqual(await page.eval('[1, "two", null, { three: [3] }]'), [1, 'two', null, { three: [3] }]);
    assert.equal(await page.eval('undefined'), undefined);
    assert.equal(await page.eval('null'), null);
  });

  test('treats a leading brace as an object literal, like a console does', async () => {
    assert.deepEqual(await page.eval('{ a: 1, b: [2] }'), { a: 1, b: [2] });
  });

  test('awaits promises and supports await', async () => {
    assert.equal(await page.eval('new Promise((resolve) => setTimeout(() => resolve("later"), 20))'), 'later');
    assert.equal(await page.eval('await new Promise((resolve) => setTimeout(() => resolve(7), 5))'), 7);
    assert.equal(await page.eval('const res = await fetch("./module.js"); return res.status;'), 200);
  });

  test('runs statement lists and gives the last value; declarations do not leak', async () => {
    assert.equal(await page.eval('const x = 20; x + 1'), 21);
    assert.equal(await page.eval('const x = 5; x;'), 5);
    assert.equal(await page.eval('typeof x'), 'undefined');
    await page.eval('window.kept = 12');
    assert.equal(await page.eval('kept'), 12);
  });

  test('accepts a function with JSON arguments', async () => {
    assert.equal(await page.eval((a, b) => a + b, 2, 3), 5);
    assert.equal(await page.eval(async (sel) => document.querySelector(sel).id, '#btn'), 'btn');
    assert.deepEqual(await page.eval((o, missing) => ({ ...o, missing: missing === undefined }), { k: 'v' }, undefined), { k: 'v', missing: true });
  });

  test('throws a readable error with the page-side message and stack', async () => {
    await assert.rejects(page.eval('(() => { function deep() { throw new TypeError("deep boom"); } deep(); })()'), (error) => {
      assert.match(error.message, /page\.eval threw in the page: TypeError: deep boom/);
      assert.match(error.message, /at deep \(/, 'the page stack is included');
      assert.match(error.message, /while evaluating: \(\(\) => \{ function deep/);
      assert.match(error.pageError, /^TypeError: deep boom/);
      return true;
    });
    await assert.rejects(page.eval('window.nothing.here'), /TypeError: Cannot read properties of undefined \(reading 'here'\)/);
    await assert.rejects(page.eval('Promise.reject(new RangeError("async boom"))'), /RangeError: async boom/);
    await assert.rejects(page.eval('throw "a plain string"'), /threw in the page: a plain string/);
    await assert.rejects(page.eval('let let = 1'), /SyntaxError/);
    await assert.rejects(page.eval(() => { throw new Error('from a function'); }), /Error: from a function/);
  });

  test('an eval error does not count as a page error', async () => {
    page.clearConsole();
    await assert.rejects(page.eval('nope()'));
    assert.deepEqual(page.errors(), []);
  });

  test('toExpression picks the right wrapper', () => {
    assert.equal(toExpression('a.b'), '(a.b\n)');
    assert.equal(toExpression('{ a: 1 }'), '({ a: 1 }\n)');
    assert.equal(toExpression('x // comment'), '(x // comment\n)');
    assert.equal(toExpression('await f()'), '(async () => (await f()\n))()');
    assert.equal(toExpression('const a = 1; a'), '{const a = 1; a\n}');
    assert.equal(toExpression('const a = await f(); return a'), '(async () => {const a = await f(); return a\n})()');
    assert.equal(toExpression('let let = 1'), 'let let = 1');
    assert.equal(toExpression((a) => a, ['q"']), '((a) => a)("q\\"")');
    assert.throws(() => toExpression('1', [2]), /only passed along when the first argument is a function/);
    assert.throws(() => toExpression(42), /expected JavaScript source or a function/);
  });
});

describe('DOM queries', OPTIONS, () => {
  before(() => fresh());

  test('exists, text and rect', async () => {
    assert.equal(await page.exists('#btn'), true);
    assert.equal(await page.exists('#no-such-thing'), false);
    assert.equal(await page.text('#title'), 'Harness fixture');
    assert.equal(await page.text('#module'), 'hello from a module', 'the ES module import worked through the static server');
    const rect = await page.rect('#pad');
    assert.equal(rect.width, 302); // 300 + 1px border each side
    assert.equal(rect.height, 162);
    assert.equal(rect.x, 16);
    assert.ok(rect.y > 0);
    await page.eval('document.querySelector("#name").value = "typed value"');
    assert.equal(await page.text('#name'), 'typed value', 'text() gives the value of a form field');
  });

  test('text and rect say which selector matched nothing', async () => {
    await assert.rejects(page.text('#ghost'), /text: no element matches "#ghost"/);
    await assert.rejects(page.rect('.ghost'), /rect: no element matches "\.ghost"/);
  });
});

describe('click', OPTIONS, () => {
  before(() => fresh());

  test('sends a real, trusted click at the centre of the element', async () => {
    const rect = await page.rect('#btn');
    const where = await page.click('#btn');
    assert.equal(await page.text('#count'), '1');
    const [click] = await page.eval('fx.clicks');
    assert.equal(click.trusted, true, 'the event is trusted, so it came from real input');
    assert.equal(click.button, 0);
    assert.equal(click.detail, 1);
    assert.ok(Math.abs(click.x - (rect.x + rect.width / 2)) <= 1, 'x is the centre');
    assert.ok(Math.abs(click.y - (rect.y + rect.height / 2)) <= 1, 'y is the centre');
    assert.ok(Math.abs(where.x - click.x) <= 1 && Math.abs(where.y - click.y) <= 1);
  });

  test('supports double clicks and modifiers', async () => {
    await page.eval('fx.clicks.length = 0');
    await page.click('#btn', { count: 2, mods: ['Shift'] });
    const clicks = await page.eval('fx.clicks');
    assert.deepEqual(clicks.map((c) => c.detail), [1, 2]);
    assert.deepEqual(clicks.map((c) => c.shift), [true, true]);
  });

  test('scrolls an off-screen element into view first', async () => {
    assert.equal(await page.eval('scrollY'), 0);
    assert.ok((await page.rect('#far')).y > 800, 'the button starts below the viewport');
    await page.click('#far');
    assert.equal(await page.eval('fx.farClicked'), true);
    assert.ok((await page.eval('scrollY')) > 0);
    await page.eval('scrollTo(0, 0)');
  });

  test('fails clearly when nothing matches or something covers the element', async () => {
    await assert.rejects(page.click('#ghost'), /click: no element matches "#ghost"/);
    await assert.rejects(page.click('#covered'), /"#covered" is not what a click at its centre .* would hit; the element there is <div id="cover">/);
    assert.equal(await page.eval('fx.coveredClicked'), undefined);
    await page.click('#covered', { force: true }); // lands on the cover, as a real click would
    assert.equal(await page.eval('fx.coveredClicked'), undefined);
  });
});

describe('type and key', OPTIONS, () => {
  before(() => fresh());

  test('types into an input with real key events', async () => {
    await page.eval('fx.keys.length = 0');
    await page.type('#name', 'Hi, Lantern 7!');
    assert.equal(await page.text('#name'), 'Hi, Lantern 7!');
    assert.equal(await page.eval('document.activeElement.id'), 'name');
    const keys = await page.eval('fx.keys');
    assert.equal(keys.length, 28, 'one keydown and one keyup per character');
    assert.ok(keys.every((k) => k.trusted));
    assert.deepEqual(keys.slice(0, 4).map((k) => `${k.type} ${k.key} ${k.code}`), ['keydown H KeyH', 'keyup H KeyH', 'keydown i KeyI', 'keyup i KeyI']);
  });

  test('editing keys behave natively', async () => {
    await page.type('#name', 'abcd', { clear: true });
    await page.key('Backspace');
    await page.key('ArrowLeft');
    await page.key('ArrowLeft');
    await page.key('X');
    assert.equal(await page.text('#name'), 'aXbc');
    await page.key('a', { mods: ['Meta'] }); // select all …
    await page.key('z'); // … and replace
    assert.equal(await page.text('#name'), 'z');
  });

  test('types newlines, text outside the keyboard, and can clear first', async () => {
    await page.type('#notes', 'line one\nline two — ✓ é');
    assert.equal(await page.text('#notes'), 'line one\nline two — ✓ é');
    await page.type('#notes', 'fresh', { clear: true });
    assert.equal(await page.text('#notes'), 'fresh');
    await page.type(null, '!'); // null: type into whatever has focus
    assert.equal(await page.text('#notes'), 'fresh!');
  });

  test('type fails clearly for missing or unfocusable elements', async () => {
    await assert.rejects(page.type('#ghost', 'x'), /type: no element matches "#ghost"/);
    await assert.rejects(page.type('#plain', 'x'), /type: "#plain" cannot take keyboard focus/);
  });

  test('key sends keydown and keyup with key, code and keyCode', async () => {
    await page.eval('document.activeElement.blur(); fx.keys.length = 0');
    for (const name of ['ArrowLeft', 'Enter', 'z', 'Escape', ' ', 'F2']) await page.key(name);
    const keys = await page.eval('fx.keys');
    assert.deepEqual(
      keys.filter((k) => k.type === 'keydown').map((k) => [k.key, k.code, k.keyCode]),
      [['ArrowLeft', 'ArrowLeft', 37], ['Enter', 'Enter', 13], ['z', 'KeyZ', 90], ['Escape', 'Escape', 27], [' ', 'Space', 32], ['F2', 'F2', 113]],
    );
    assert.deepEqual(keys.map((k) => k.type), Array(6).fill(['keydown', 'keyup']).flat());
    assert.ok(keys.every((k) => k.trusted && !k.repeat));
  });

  test('key holds modifiers around the key', async () => {
    await page.eval('fx.keys.length = 0');
    await page.key('z', { mods: ['Meta'] });
    await page.key('p', { mods: ['Control', 'Shift'] });
    const keys = await page.eval('fx.keys.map((k) => [k.type, k.key, k.code, k.meta, k.ctrl, k.shift].join(" "))');
    assert.deepEqual(keys, [
      'keydown Meta MetaLeft true false false',
      'keydown z KeyZ true false false',
      'keyup z KeyZ true false false',
      'keyup Meta MetaLeft false false false',
      'keydown Control ControlLeft false true false',
      'keydown Shift ShiftLeft false true true',
      'keydown P KeyP false true true',
      'keyup P KeyP false true true',
      'keyup Shift ShiftLeft false true false',
      'keyup Control ControlLeft false false false',
    ]);
    assert.equal(page.modifiers, 0, 'no modifier is left held');
  });

  test('keyDown holds a key across frames until keyUp', async () => {
    await page.eval('fx.keys.length = 0; fx.heldFrames = 0');
    await page.keyDown('ArrowRight');
    assert.deepEqual(await page.eval('[...fx.held]'), ['ArrowRight']);
    await page.frames(30);
    await page.keyUp('ArrowRight');
    const held = await page.eval('fx.heldFrames');
    assert.ok(held >= 29 && held <= 60, `the game loop saw the key down for about 30 frames, counted ${held}`);
    assert.equal(await page.eval('document.getElementById("runner").style.left'), `${held}px`);
    assert.deepEqual(await page.eval('[...fx.held]'), []);
    await page.frames(5);
    assert.equal(await page.eval('fx.heldFrames'), held, 'nothing moves after keyUp');
    assert.deepEqual(await page.eval('fx.keys.map((k) => k.type + " " + k.key)'), ['keydown ArrowRight', 'keyup ArrowRight']);
  });

  test('a second keyDown for a held key is an auto-repeat', async () => {
    await page.eval('fx.keys.length = 0');
    await page.keyDown('x');
    await page.keyDown('x');
    await page.keyUp('x');
    assert.deepEqual(await page.eval('fx.keys.map((k) => [k.type, k.repeat])'), [['keydown', false], ['keydown', true], ['keyup', false]]);
  });

  test('unknown keys and modifiers are rejected with advice', async () => {
    await assert.rejects(page.key('Bogus'), /keyDown: unknown key "Bogus"\. Use letters/);
    await assert.rejects(page.key('a', { mods: ['Hyper'] }), /unknown modifier "Hyper"/);
  });
});

describe('mouse', OPTIONS, () => {
  before(() => fresh());

  test('drag draws on a canvas: events, button state and pixels', async () => {
    const pad = await page.rect('#pad');
    const ox = pad.x + 1; // the canvas bitmap starts inside the 1px border
    const oy = pad.y + 1;
    await page.drag(ox + 20, oy + 20, ox + 220, oy + 120, { steps: 8 });
    const [stroke] = await page.eval('fx.strokes');
    assert.equal(stroke.button, 0);
    assert.equal(stroke.points.length, 9, 'mousedown plus eight moves');
    assert.ok(stroke.buttons.every((b) => b === 1), 'the left button is reported as held during every move');
    const near = (a, b) => Math.abs(a - b) <= 1;
    assert.ok(near(stroke.points[0].x, 21) && near(stroke.points[0].y, 21), JSON.stringify(stroke.points[0]));
    assert.ok(near(stroke.points.at(-1).x, 221) && near(stroke.points.at(-1).y, 121), JSON.stringify(stroke.points.at(-1)));
    const pixel = (x, y) => page.eval((px, py) => [...document.getElementById('pad').getContext('2d').getImageData(px, py, 1, 1).data], x, y);
    assert.deepEqual(await pixel(121, 71), AMBER, 'the middle of the stroke is painted');
    assert.deepEqual(await pixel(280, 20), [0, 0, 0, 0], 'a corner far from the stroke is untouched');
    assert.equal(page.mouseButtons, 0, 'the button was released');
  });

  test('mouse sends move, down, up and click with buttons', async () => {
    await page.eval('fx.strokes.length = 0');
    const pad = await page.rect('#pad');
    const x = Math.round(pad.x) + 50;
    const y = Math.round(pad.y) + 50;
    await page.mouse(x, y, { type: 'move' });
    assert.deepEqual(await page.eval('fx.lastMove'), { x, y, buttons: 0 });
    await page.mouse(x, y, { type: 'down', button: 'right' });
    await page.mouse(x + 10, y, { type: 'move' });
    assert.deepEqual(await page.eval('fx.lastMove'), { x: x + 10, y, buttons: 2 });
    await page.mouse(x + 10, y, { type: 'up', button: 'right' });
    assert.equal((await page.eval('fx.strokes'))[0].button, 2);
    const btn = await page.rect('#btn');
    await page.mouse(btn.x + 5, btn.y + 5, { type: 'click' });
    assert.equal(await page.text('#count'), '1');
    await assert.rejects(page.mouse(1, 1, { type: 'wiggle' }), /unknown type "wiggle"/);
  });

  test('wheel scrolls', async () => {
    await page.wheel(640, 400, 0, 300);
    await page.waitFor('scrollY >= 300');
    assert.deepEqual(await page.eval('fx.wheel'), { dx: 0, dy: 300 });
    await page.eval('scrollTo(0, 0)');
  });
});

describe('waitFor and wait', OPTIONS, () => {
  before(() => fresh());

  test('waitFor resolves with the truthy value once the condition holds', async () => {
    await page.eval('setTimeout(() => { window.answer = { n: 42 }; }, 150); 0');
    const started = Date.now();
    assert.deepEqual(await page.waitFor('window.answer'), { n: 42 });
    assert.ok(Date.now() - started >= 100);
    assert.equal(await page.waitFor(() => document.title.length), 23);
  });

  test('waitFor throws on timeout and quotes the condition', async () => {
    const started = Date.now();
    await assert.rejects(page.waitFor('window.neverSet === 1', 300), (error) => {
      assert.match(error.message, /waitFor timed out after 300 ms/);
      assert.match(error.message, /window\.neverSet === 1/);
      return true;
    });
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 300 && elapsed < 3000, `gave up after about the timeout, took ${elapsed} ms`);
  });

  test('waitFor reports a condition that keeps throwing', async () => {
    await assert.rejects(page.waitFor('window.missing.deep', 200), /condition never became truthy: window\.missing\.deep\nThe last attempt threw: .*TypeError/s);
  });

  test('wait sleeps', async () => {
    const started = Date.now();
    await page.wait(120);
    assert.ok(Date.now() - started >= 115);
  });
});

describe('screenshot', OPTIONS, () => {
  test('saves a valid PNG of exactly the viewport size', async () => {
    await fresh();
    const file = path.join(outDir, 'nested', 'dir', 'viewport.png');
    const saved = await page.screenshot(file);
    assert.deepEqual(saved, { file, width: 1280, height: 800 });
    assert.ok(fs.statSync(file).size > 1000);
    const png = readPng(file);
    assert.deepEqual([png.width, png.height], [1280, 800]);
    assert.deepEqual(png.pixel(2, 2), [0x14, 0x12, 0x1f, 255], 'the page background colour, exactly');
  });

  test('shows what the page drew, in the same colours', async () => {
    await fresh();
    const pad = await page.rect('#pad');
    await page.drag(pad.x + 21, pad.y + 21, pad.x + 221, pad.y + 121, { steps: 8 });
    const file = path.join(outDir, 'drawn.png');
    await page.screenshot(file);
    const png = readPng(file);
    assert.deepEqual(png.pixel(Math.round(pad.x) + 121, Math.round(pad.y) + 71), AMBER, 'the stroke');
    assert.deepEqual(png.pixel(Math.round(pad.x) + 280, Math.round(pad.y) + 20), BLACK, 'the canvas background');
  });

  test('size() and scale change the PNG size', async () => {
    await fresh();
    await page.size(640, 360);
    assert.deepEqual(await page.eval('[innerWidth, innerHeight]'), [640, 360]);
    const small = readPng((await page.screenshot(path.join(outDir, 'small.png'))).file);
    assert.deepEqual([small.width, small.height], [640, 360]);
    await page.size(640, 360, { scale: 2 });
    assert.equal(await page.eval('devicePixelRatio'), 2);
    const sharp = readPng((await page.screenshot(path.join(outDir, 'sharp.png'))).file);
    assert.deepEqual([sharp.width, sharp.height], [1280, 720]);
  });

  test('selector and fullPage', async () => {
    await fresh();
    const pad = readPng((await page.screenshot(path.join(outDir, 'pad.png'), { selector: '#pad' })).file);
    assert.deepEqual([pad.width, pad.height], [302, 162]);
    assert.deepEqual(pad.pixel(0, 0), AMBER, 'the canvas border');
    assert.deepEqual(pad.pixel(150, 80), BLACK, 'the canvas background');
    const far = readPng((await page.screenshot(path.join(outDir, 'far.png'), { selector: '#far' })).file);
    assert.ok(far.width > 40 && far.height > 20, 'an element below the fold can be captured');
    const full = readPng((await page.screenshot(path.join(outDir, 'full.png'), { fullPage: true })).file);
    assert.equal(full.width, 1280);
    assert.ok(full.height > 1500, `the whole document is captured, got ${full.height}px`);
    await assert.rejects(page.screenshot(path.join(outDir, 'ghost.png'), { selector: '#ghost' }), /screenshot: no element matches "#ghost"/);
    assert.deepEqual(await page.eval('[innerWidth, innerHeight]'), [1280, 800], 'the viewport is unchanged afterwards');
  });
});

describe('console and errors', OPTIONS, () => {
  test('collects console messages with type, text, url and line', async () => {
    await fresh();
    assert.deepEqual(page.console(), []);
    await page.click('#log');
    await page.eval('console.warn("careful", null, undefined, 1.5, true); console.info("fyi")');
    const entries = page.console();
    assert.deepEqual(entries.map((e) => e.type), ['log', 'warn', 'info']);
    assert.equal(entries[0].text, 'hello 42 {a: 1, b: "two"} [1, 2, 3]');
    assert.equal(entries[0].url, `${page.baseUrl}/tests/unit/browser/fixtures/page.js`);
    assert.ok(entries[0].line > 1);
    assert.equal(entries[1].text, 'careful null undefined 1.5 true');
    assert.deepEqual(page.errors(), [], 'logs and warnings are not errors');
  });

  test('captures console.error and uncaught exceptions as errors', async () => {
    await fresh();
    await page.click('#fail');
    await page.click('#throw');
    await until(() => page.errors().length >= 2);
    const errors = page.errors();
    assert.deepEqual(errors.map((e) => e.type), ['error', 'exception']);
    assert.match(errors[0].text, /^fixture error Error: inner/);
    assert.match(errors[1].text, /^Uncaught TypeError: fixture exploded/);
    assert.match(errors[1].url, /fixtures\/page\.js$/);
    assert.ok(errors[1].line > 1);
    assert.match(page.formatEntry(errors[1]), /^\[exception\] Uncaught TypeError: fixture exploded\n\s+at tests\/unit\/browser\/fixtures\/page\.js:\d+:\d+ \(tests\/unit\/browser\/fixtures\/page\.js:\d+\)$/);
  });

  test('captures unhandled rejections, failed requests and dialogs', async () => {
    await fresh();
    await page.eval('Promise.reject(new Error("nobody caught this")); 0');
    await page.eval('setTimeout(() => alert("boo"), 0); 0');
    await page.goto('tests/unit/browser/fixtures/missing.html');
    await until(() => page.errors().length >= 3);
    const errors = page.errors();
    assert.ok(errors.some((e) => e.type === 'exception' && /Uncaught \(in promise\) Error: nobody caught this/.test(e.text)), JSON.stringify(errors));
    assert.ok(errors.some((e) => e.type === 'dialog' && /called alert\("boo"\)/.test(e.text)), JSON.stringify(errors));
    const failed = errors.find((e) => e.type === 'error' && /404/.test(e.text));
    assert.ok(failed, JSON.stringify(errors));
    assert.match(failed.url, /no-such-module\.js$/);
  });

  test('allowErrors allows everything, or only what matches', async () => {
    await fresh();
    await page.eval('console.error("known flake"); console.error("real problem")');
    assert.equal(page.errors().length, 2);
    page.allowErrors('known flake');
    assert.deepEqual(page.errors().map((e) => e.text), ['real problem']);
    page.allowErrors(/real/);
    assert.deepEqual(page.errors(), []);
    page.allowed = null;
    page.allowErrors();
    assert.deepEqual(page.errors(), []);
    assert.equal(page.console().length, 2, 'console() still has them');
    page.allowed = null;
  });

  test('goto fails clearly for a page that does not exist', async () => {
    await assert.rejects(page.goto('tests/unit/browser/fixtures/nope.html'), /goto tests\/unit\/browser\/fixtures\/nope\.html: the server answered 404/);
    page.clearConsole();
  });
});

describe('navigation', OPTIONS, () => {
  test('a path is relative to the served root; reload reloads', async () => {
    await fresh();
    assert.equal(await page.eval('location.href'), `${page.baseUrl}/${FIXTURE_PAGE}`);
    const boot = await page.eval('fx.bootId');
    await page.eval('window.marker = 1');
    await page.reload();
    await page.waitFor('window.fx?.ready === true');
    assert.equal(await page.eval('window.marker'), undefined);
    assert.notEqual(await page.eval('fx.bootId'), boot);
  });

  test('changing only the hash keeps the document and fires hashchange', async () => {
    await fresh();
    const boot = await page.eval('fx.bootId');
    await page.goto(`${FIXTURE_PAGE}#editor`);
    assert.equal(await page.eval('location.hash'), '#editor');
    assert.equal(await page.text('#route'), '#editor');
    await page.goto(`${FIXTURE_PAGE}#player`);
    assert.deepEqual(await page.eval('fx.hashes'), ['#editor', '#player']);
    assert.equal(await page.eval('fx.bootId'), boot, 'the document was not reloaded');
  });

  test('resolveUrl maps "#route" to /index.html#route', () => {
    assert.equal(page.resolveUrl('#library'), `${page.baseUrl}/index.html#library`);
    assert.equal(page.resolveUrl(''), `${page.baseUrl}/index.html`);
    assert.equal(page.resolveUrl('out/ui/test.html'), `${page.baseUrl}/out/ui/test.html`);
    assert.equal(page.resolveUrl('/out/ui/test.html?x=1#y'), `${page.baseUrl}/out/ui/test.html?x=1#y`);
    assert.equal(page.resolveUrl('./a b.html'), `${page.baseUrl}/a%20b.html`);
    assert.equal(page.resolveUrl('about:blank'), 'about:blank');
  });
});

describe('mobile and touch', OPTIONS, () => {
  test('size(w, h, { mobile: true }) emulates a touch phone', async () => {
    await page.size(390, 700, { mobile: true });
    await page.goto('about:blank');
    await page.goto('tests/unit/browser/fixtures/index.html');
    assert.deepEqual(await page.eval('[innerWidth, innerHeight]'), [390, 700]);
    assert.equal(await page.eval('navigator.maxTouchPoints'), 5);
    assert.equal(await page.eval('matchMedia("(pointer: coarse)").matches'), true);
    assert.equal(await page.eval('"ontouchstart" in window'), true);
    await page.size(1280, 800);
    await page.reload();
    assert.deepEqual(await page.eval('[innerWidth, innerHeight, matchMedia("(pointer: coarse)").matches]'), [1280, 800, false]);
  });

  test('touch sends real touch events, with several fingers', async () => {
    await page.size(1280, 800, { touch: true });
    await fresh();
    await page.size(1280, 800, { touch: true });
    const area = await page.rect('#touch');
    const x = Math.round(area.x);
    const y = Math.round(area.y);
    await page.touch(x + 10, y + 10, 'tap');
    assert.deepEqual(await page.eval('fx.touches.splice(0)'), [
      { type: 'touchstart', active: 1, changed: [0], x: x + 10, y: y + 10 },
      { type: 'touchend', active: 0, changed: [0], x: x + 10, y: y + 10 },
    ]);
    await page.touch(x + 20, y + 20, 'start', { id: 0 });
    await page.touch(x + 120, y + 120, 'start', { id: 1 });
    await page.touch(x + 130, y + 110, 'move', { id: 1 });
    await page.touch(0, 0, 'end', { id: 0 });
    await page.touch(0, 0, 'end', { id: 1 });
    assert.deepEqual(await page.eval('fx.touches.splice(0)'), [
      { type: 'touchstart', active: 1, changed: [0], x: x + 20, y: y + 20 },
      { type: 'touchstart', active: 2, changed: [1], x: x + 120, y: y + 120 },
      { type: 'touchmove', active: 2, changed: [1], x: x + 130, y: y + 110 },
      { type: 'touchend', active: 1, changed: [0], x: x + 20, y: y + 20 },
      { type: 'touchend', active: 0, changed: [1], x: x + 130, y: y + 110 },
    ]);
    await assert.rejects(page.touch(1, 1, 'move', { id: 3 }), /finger 3 is not down/);
    await page.size(1280, 800);
  });
});

describe('several browsers', OPTIONS, () => {
  test('two instances run at the same time without sharing anything', async () => {
    const [a, b] = await Promise.all([launch({ root: FIXTURES, width: 500, height: 400 }), launch({ root: FIXTURES, width: 700, height: 300 })]);
    let families = [[], []];
    try {
      assert.notEqual(a.baseUrl, b.baseUrl);
      assert.notEqual(a.chromePid, b.chromePid);
      assert.notEqual(a.profileDir, b.profileDir);
      // "#route" opens index.html of the served root.
      await Promise.all([a.goto('#alpha'), b.goto('#beta')]);
      assert.equal(await a.eval('location.pathname + location.hash'), '/index.html#alpha');
      const [routeA, routeB, sizeA, sizeB] = await Promise.all([a.text('#route'), b.text('#route'), a.eval('[innerWidth, innerHeight]'), b.eval('[innerWidth, innerHeight]')]);
      assert.deepEqual([routeA, routeB], ['alpha', 'beta']);
      assert.deepEqual([sizeA, sizeB], [[500, 400], [700, 300]]);
      await a.goto('#gamma');
      assert.deepEqual(await a.eval('[routes, boots]'), [['alpha', 'gamma'], 1], 'hash navigation stays in the same document');
      assert.deepEqual(await b.eval('routes'), ['beta'], 'the other browser saw none of it');
      await a.eval('localStorage.setItem("who", "a")');
      assert.equal(await b.eval('localStorage.getItem("who")'), null, 'profiles are separate');
      const [shotA, shotB] = await Promise.all([a.screenshot(path.join(outDir, 'a.png')), b.screenshot(path.join(outDir, 'b.png'))]);
      assert.deepEqual([shotA.width, shotA.height, shotB.width, shotB.height], [500, 400, 700, 300]);
    } finally {
      families = [browserFamily(a.profileDir), browserFamily(b.profileDir)];
      await Promise.all([a.close(), b.close()]);
    }
    for (const [index, closed] of [a, b].entries()) {
      assert.deepEqual(await leftovers(closed.profileDir, families[index]), CLEAN);
      await assert.rejects(fetch(closed.baseUrl + '/index.html'), 'the static server is gone');
    }
  });

  test('close() leaves no Chrome process and no profile behind, and later calls fail clearly', async () => {
    const extra = await launch({ root: FIXTURES });
    await extra.goto('#home');
    assert.ok(chromePidsFor(extra.profileDir).length > 1, 'browser and helper processes are running');
    assert.ok(fs.existsSync(extra.profileDir));
    const family = browserFamily(extra.profileDir);
    const outsideGroup = family.filter((pid) => !chromePidsFor(extra.profileDir).includes(pid));
    assert.ok(family.includes(extra.chromePid));
    assert.ok(outsideGroup.length >= 1, 'the crash handler, which is not in the process group, is tracked too');
    await extra.close();
    assert.deepEqual(await leftovers(extra.profileDir, family), CLEAN);
    await assert.rejects(extra.eval('1'), /the browser was closed/);
    await extra.close(); // closing twice is fine
  });

  test('the timeout option kills everything and pending calls say so', async () => {
    const doomed = await launch({ root: FIXTURES, timeout: 1.5 });
    await doomed.goto('#home');
    const family = browserFamily(doomed.profileDir);
    await assert.rejects(doomed.eval('new Promise(() => {})'), /timed out after 1\.5 s and killed Chrome/);
    assert.equal(doomed.timedOut, true);
    assert.deepEqual(await leftovers(doomed.profileDir, family), CLEAN);
  });

  test('a missing Chrome binary is reported, not hidden', async () => {
    await assert.rejects(launch({ chromePath: '/nonexistent/chrome' }), /Could not start Chrome at "\/nonexistent\/chrome"/);
  });
});
