// The `page` object handed to harness scripts: navigation, evaluation, real input
// events, screenshots and console capture for one headless Chrome tab.

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { lookupKey, modifierName, knownKeyNames, MODIFIER_BITS } from './keys.js';

const BUTTON_BITS = { none: 0, left: 1, right: 2, middle: 4 };
const ERROR_TYPES = new Set(['error', 'assert', 'exception', 'dialog']);
const AsyncFunction = (async () => {}).constructor;

/**
 * @typedef {object} ConsoleEntry
 * @property {string} type  "log" | "info" | "debug" | "warn" | "error" | "assert" | … for console
 *   calls, "exception" for an uncaught error or unhandled rejection, "dialog" for alert/confirm/prompt
 * @property {string} text
 * @property {string} url   where it came from ('' when unknown)
 * @property {number} line  1-based line number (0 when unknown)
 */

export class Page {
  /**
   * @param {object} init
   * @param {import('./cdp.js').CdpConnection} init.cdp
   * @param {string} init.sessionId
   * @param {string} init.baseUrl   e.g. "http://127.0.0.1:51234" (no trailing slash)
   * @param {string} init.root      directory the static server serves
   * @param {number} init.chromePid
   * @param {string} init.profileDir
   * @param {() => Promise<void>} init.close
   */
  constructor({ cdp, sessionId, baseUrl, root, chromePid, profileDir, close }) {
    this.cdp = cdp;
    this.sessionId = sessionId;
    /** Origin of this run's static server; the repository root is served at `${baseUrl}/`. */
    this.baseUrl = baseUrl;
    this.root = root;
    /** Process id of this run's Chrome (its process group has the same id). */
    this.chromePid = chromePid;
    /** This run's temporary Chrome profile directory. */
    this.profileDir = profileDir;
    this.closeBrowser = close;

    /** @type {ConsoleEntry[]} */
    this.entries = [];
    /** @type {((entry: ConsoleEntry) => void) | null} called for every new console entry */
    this.onConsole = null;
    /** @type {true | (string | RegExp)[] | null} */
    this.allowed = null;
    /** Set when the overall time limit expired and the browser was killed. */
    this.timedOut = false;

    this.viewport = { width: 1280, height: 800, scale: 1, mobile: false, touch: false };
    this.mousePosition = { x: 0, y: 0 };
    this.mouseButtons = 0;
    this.modifiers = 0;
    /** @type {Set<string>} codes of the keys currently held down */
    this.heldKeys = new Set();
    /** @type {Map<number, { x: number, y: number }>} */
    this.touchPoints = new Map();
    /** @type {{ url: string, status: number } | null} */
    this.lastDocumentResponse = null;

    cdp.on('Runtime.consoleAPICalled', (params, session) => session === sessionId && this.onConsoleCall(params));
    cdp.on('Runtime.exceptionThrown', (params, session) => session === sessionId && this.onException(params.exceptionDetails));
    cdp.on('Log.entryAdded', (params, session) => session === sessionId && this.onLogEntry(params.entry));
    cdp.on('Page.javascriptDialogOpening', (params, session) => session === sessionId && this.onDialog(params));
    cdp.on('Inspector.targetCrashed', (_params, session) => {
      if (session === sessionId) this.record({ type: 'exception', text: 'The page crashed (renderer process died).', url: '', line: 0 });
    });
    cdp.on('Network.responseReceived', (params, session) => {
      if (session === sessionId && params.type === 'Document') {
        this.lastDocumentResponse = { url: params.response.url, status: params.response.status };
      }
    });
  }

  /** Enable the protocol domains the page needs. Called once by `launch`. */
  async init({ width, height, scale, mobile }) {
    await Promise.all([
      this.send('Page.enable'),
      this.send('Runtime.enable'),
      this.send('Log.enable'),
      this.send('Network.enable'),
      // The tab behaves as the focused, visible tab even though there is no window.
      this.send('Emulation.setFocusEmulationEnabled', { enabled: true }),
    ]);
    this.viewport.scale = scale;
    await this.size(width, height, { mobile });
  }

  send(method, params) {
    return this.cdp.send(method, params, this.sessionId);
  }

  // ---------------------------------------------------------------- navigation

  /**
   * Turn a goto target into a URL: "#route" → /index.html#route, anything else is a path
   * relative to the served root. Full URLs (http:, https:, about:, data:) pass through.
   * @param {string} target
   * @returns {string}
   */
  resolveUrl(target) {
    if (typeof target !== 'string') throw new TypeError(`goto: expected a "#hash" or a path, got ${typeof target}`);
    if (target === '' || target.startsWith('#')) return `${this.baseUrl}/index.html${target}`;
    if (/^(https?|about|data|blob):/i.test(target)) return target;
    return `${this.baseUrl}/${encodeURI(target.replace(/^(\.?\/)+/, '').replace(/\\/g, '/'))}`;
  }

  /**
   * Navigate. `"#editor"` opens /index.html#editor; `"out/ui/test.html"` opens that file.
   * Resolves after the load event (or right after `hashchange` when only the hash changed).
   * @param {string} target
   * @param {{ timeout?: number }} [options] timeout in milliseconds, default 30000
   */
  async goto(target, { timeout = 30000 } = {}) {
    const url = this.resolveUrl(target);
    const loaded = this.waitForEvent('Page.loadEventFired', timeout, `goto ${target}: the page did not finish loading`);
    this.lastDocumentResponse = null;
    let result;
    try {
      result = await this.send('Page.navigate', { url });
    } catch (error) {
      loaded.cancel();
      throw error;
    }
    if (result.errorText) {
      loaded.cancel();
      throw new Error(`goto ${target}: ${result.errorText} (${url})`);
    }
    if (!result.loaderId) {
      // Same document: only the hash changed. Let the hashchange handlers run.
      loaded.cancel();
      await this.eval('new Promise((resolve) => setTimeout(resolve, 0))');
      return;
    }
    await loaded.promise;
    const response = this.lastDocumentResponse;
    if (response && response.status >= 400) {
      throw new Error(`goto ${target}: the server answered ${response.status} for ${this.shortUrl(url)}. Paths are relative to ${this.root}.`);
    }
  }

  /**
   * Reload the current document and wait for its load event.
   * @param {{ timeout?: number }} [options]
   */
  async reload({ timeout = 30000 } = {}) {
    const loaded = this.waitForEvent('Page.loadEventFired', timeout, 'reload: the page did not finish loading');
    try {
      await this.send('Page.reload', { ignoreCache: true });
    } catch (error) {
      loaded.cancel();
      throw error;
    }
    await loaded.promise;
  }

  waitForEvent(event, timeoutMs, message) {
    let cancel = () => {};
    const promise = new Promise((resolve, reject) => {
      const stop = this.cdp.on(event, (params, session) => {
        if (session !== this.sessionId) return;
        cancel();
        resolve(params);
      });
      const timer = setTimeout(() => {
        cancel();
        reject(new Error(`${message} within ${timeoutMs} ms`));
      }, timeoutMs);
      cancel = () => {
        stop();
        clearTimeout(timer);
      };
    });
    promise.catch(() => {}); // the caller may not be awaiting it yet when the timer fires
    return { promise, cancel };
  }

  // ---------------------------------------------------------------- evaluation

  /**
   * Evaluate JavaScript in the page and return its JSON-serialisable result. Promises are
   * awaited. `source` is an expression (`"document.title"`, `"{ a: 1 }"`), a few statements
   * whose last value is the result (`"const c = …; c.width"`), code using `await` /
   * `return`, or a function, which is called in the page with `args` (JSON values).
   * Throws with the page-side message and stack if the code throws.
   * @param {string | Function} source
   * @param {...any} args
   * @returns {Promise<any>}
   */
  async eval(source, ...args) {
    const expression = toExpression(source, args);
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) throw evalError(result.exceptionDetails, source);
    return result.result.value;
  }

  /**
   * Poll a condition until it is truthy and return its value.
   * @param {string | Function} condition JavaScript evaluated in the page, as for `eval`
   * @param {number} [timeoutMs] default 5000
   * @param {{ interval?: number }} [options] polling interval in ms, default 50
   * @returns {Promise<any>}
   */
  async waitFor(condition, timeoutMs = 5000, { interval = 50 } = {}) {
    const deadline = Date.now() + timeoutMs;
    let lastError = null;
    for (;;) {
      try {
        const value = await this.eval(condition);
        if (value) return value;
        lastError = null;
      } catch (error) {
        if (this.cdp.closedReason) throw error;
        lastError = error; // e.g. evaluated in the middle of a navigation; try again
      }
      if (Date.now() >= deadline) break;
      await this.wait(Math.min(interval, Math.max(1, deadline - Date.now())));
    }
    const text = typeof condition === 'function' ? condition.toString() : condition;
    const why = lastError ? `\nThe last attempt threw: ${lastError.message}` : '';
    throw new Error(`waitFor timed out after ${timeoutMs} ms; the condition never became truthy: ${text}${why}`);
  }

  /**
   * Sleep.
   * @param {number} ms
   */
  wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Wait until the page has run `count` requestAnimationFrame callbacks (about 60 per second).
   * @param {number} [count]
   */
  async frames(count = 1) {
    await this.eval(
      `new Promise((resolve) => { let left = ${Math.max(1, Math.floor(count))}; const tick = () => (--left <= 0 ? resolve() : requestAnimationFrame(tick)); requestAnimationFrame(tick); })`,
    );
  }

  // ---------------------------------------------------------------- DOM queries

  /**
   * Whether an element matches the selector.
   * @param {string} selector
   * @returns {Promise<boolean>}
   */
  exists(selector) {
    return this.eval(`document.querySelector(${JSON.stringify(selector)}) !== null`);
  }

  /**
   * The element's text: `value` for form fields, `textContent` otherwise.
   * @param {string} selector
   * @returns {Promise<string>}
   */
  async text(selector) {
    const result = await this.eval((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const isField = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
      return { text: isField ? el.value : el.textContent ?? '' };
    }, selector);
    if (!result) throw new Error(`text: no element matches ${JSON.stringify(selector)}`);
    return result.text;
  }

  /**
   * The element's bounding box in viewport CSS pixels.
   * @param {string} selector
   * @returns {Promise<{ x: number, y: number, width: number, height: number }>}
   */
  async rect(selector) {
    const result = await this.eval((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }, selector);
    if (!result) throw new Error(`rect: no element matches ${JSON.stringify(selector)}`);
    return result;
  }

  // ---------------------------------------------------------------- mouse

  /**
   * Send one real mouse event at viewport coordinates.
   * @param {number} x
   * @param {number} y
   * @param {object} [options]
   * @param {'move' | 'down' | 'up' | 'click'} [options.type] default "move"
   * @param {'left' | 'right' | 'middle'} [options.button] default "left"
   * @param {number} [options.buttons] override the pressed-buttons bit mask (1 left, 2 right, 4 middle)
   * @param {number} [options.count] click count (2 = double click), default 1
   * @param {string[]} [options.mods] modifiers held for this event, e.g. ["Shift"]
   */
  async mouse(x, y, { type = 'move', button = 'left', buttons, count = 1, mods } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new TypeError(`mouse: coordinates must be numbers, got (${x}, ${y})`);
    if (!(button in BUTTON_BITS)) throw new TypeError(`mouse: unknown button "${button}" (use left, right or middle)`);
    const modifiers = this.modifiers | modifierMask(mods);
    const bit = BUTTON_BITS[button];
    const dispatch = (cdpType, extra) =>
      this.send('Input.dispatchMouseEvent', { type: cdpType, x, y, modifiers, ...extra });
    const move = () =>
      dispatch('mouseMoved', {
        button: this.mouseButtons ? buttonForMask(this.mouseButtons) : 'none',
        buttons: buttons ?? this.mouseButtons,
      });
    const down = () => {
      this.mouseButtons |= bit;
      return dispatch('mousePressed', { button, buttons: buttons ?? this.mouseButtons, clickCount: count });
    };
    const up = () => {
      this.mouseButtons &= ~bit;
      return dispatch('mouseReleased', { button, buttons: buttons ?? this.mouseButtons, clickCount: count });
    };
    this.mousePosition = { x, y };
    if (type === 'move') await move();
    else if (type === 'down') await down();
    else if (type === 'up') await up();
    else if (type === 'click') {
      await move();
      for (let n = 1; n <= count; n++) {
        this.mouseButtons |= bit;
        await dispatch('mousePressed', { button, buttons: buttons ?? this.mouseButtons, clickCount: n });
        this.mouseButtons &= ~bit;
        await dispatch('mouseReleased', { button, buttons: buttons ?? this.mouseButtons, clickCount: n });
      }
    } else {
      throw new TypeError(`mouse: unknown type "${type}" (use move, down, up or click)`);
    }
  }

  /**
   * Press at (x1, y1), move to (x2, y2) in `steps` mouse moves, release.
   * @param {number} x1
   * @param {number} y1
   * @param {number} x2
   * @param {number} y2
   * @param {{ steps?: number, button?: 'left' | 'right' | 'middle', mods?: string[] }} [options]
   */
  async drag(x1, y1, x2, y2, { steps = 10, button = 'left', mods } = {}) {
    const count = Math.max(1, Math.floor(steps));
    await this.mouse(x1, y1, { type: 'move', mods });
    await this.mouse(x1, y1, { type: 'down', button, mods });
    for (let i = 1; i <= count; i++) {
      const t = i / count;
      await this.mouse(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, { type: 'move', mods });
    }
    await this.mouse(x2, y2, { type: 'up', button, mods });
  }

  /**
   * Scroll the mouse wheel at a point.
   * @param {number} x
   * @param {number} y
   * @param {number} deltaX
   * @param {number} deltaY positive scrolls down
   */
  async wheel(x, y, deltaX, deltaY) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX, deltaY, modifiers: this.modifiers });
  }

  /**
   * Scroll the element into view and click its centre with real mouse events.
   * Fails if nothing matches, or if another element covers the click point (pass
   * `force: true` to click there anyway).
   * @param {string} selector
   * @param {{ button?: 'left' | 'right' | 'middle', count?: number, mods?: string[], force?: boolean }} [options]
   * @returns {Promise<{ x: number, y: number }>} where the click landed
   */
  async click(selector, { button = 'left', count = 1, mods, force = false } = {}) {
    const point = await this.eval((sel) => {
      const el = document.querySelector(sel);
      if (!el) return { problem: 'missing' };
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      // Aim at the middle of the part of the element that is inside the viewport.
      const left = Math.max(r.left, 0);
      const top = Math.max(r.top, 0);
      const right = Math.min(r.right, innerWidth);
      const bottom = Math.min(r.bottom, innerHeight);
      if (r.width <= 0 || r.height <= 0 || right <= left || bottom <= top) {
        return { problem: 'invisible', box: `${r.width}x${r.height} at (${r.left}, ${r.top})` };
      }
      const x = (left + right) / 2;
      const y = (top + bottom) / 2;
      const hit = document.elementFromPoint(x, y);
      let coveredBy = null;
      if (hit !== el && !(hit && el.contains(hit))) {
        coveredBy = hit
          ? `<${hit.tagName.toLowerCase()}${hit.id ? ` id="${hit.id}"` : ''}${hit.classList.length ? ` class="${hit.className}"` : ''}>`
          : 'nothing (the point is outside the document)';
      }
      return { x, y, coveredBy };
    }, selector);
    const name = JSON.stringify(selector);
    if (point.problem === 'missing') throw new Error(`click: no element matches ${name}`);
    if (point.problem === 'invisible') throw new Error(`click: ${name} has no visible area to click (its box is ${point.box})`);
    if (point.coveredBy && !force) {
      throw new Error(
        `click: ${name} is not what a click at its centre (${Math.round(point.x)}, ${Math.round(point.y)}) would hit; ` +
          `the element there is ${point.coveredBy}. Pass { force: true } to click anyway.`,
      );
    }
    await this.mouse(point.x, point.y, { type: 'click', button, count, mods });
    return { x: point.x, y: point.y };
  }

  // ---------------------------------------------------------------- keyboard

  /**
   * Press a key and keep it held. Calling it again for a held key sends an auto-repeat.
   * @param {string} name "ArrowLeft", "z", "Enter", " ", "Shift", "KeyZ", …
   */
  async keyDown(name) {
    const { physical, shifted } = this.keyFor(name, 'keyDown');
    if (physical.modifier) this.modifiers |= MODIFIER_BITS[physical.modifier];
    const autoRepeat = this.heldKeys.has(physical.code);
    this.heldKeys.add(physical.code);
    const { key, text } = this.keyValue(physical, shifted);
    await this.send('Input.dispatchKeyEvent', {
      type: text ? 'keyDown' : 'rawKeyDown',
      ...this.keyEventBase(physical, key),
      text,
      unmodifiedText: text,
      autoRepeat,
      commands: this.editingCommands(physical),
    });
  }

  /**
   * Release a key held with `keyDown`.
   * @param {string} name
   */
  async keyUp(name) {
    const { physical, shifted } = this.keyFor(name, 'keyUp');
    const { key } = this.keyValue(physical, shifted);
    this.heldKeys.delete(physical.code);
    if (physical.modifier && !this.anyHeld(physical.modifier)) this.modifiers &= ~MODIFIER_BITS[physical.modifier];
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...this.keyEventBase(physical, key) });
  }

  /**
   * Press and release a key, optionally with modifiers held: `key('z', { mods: ['Meta'] })`.
   * @param {string} name
   * @param {{ mods?: string[], hold?: number }} [options] `hold`: milliseconds between down and up
   */
  async key(name, { mods = [], hold = 0 } = {}) {
    const modifierKeys = mods.map((mod) => {
      const normal = modifierName(mod);
      if (!normal) throw new TypeError(`key: unknown modifier "${mod}" (use Shift, Control, Alt or Meta)`);
      return normal;
    });
    for (const mod of modifierKeys) await this.keyDown(mod);
    try {
      await this.keyDown(name);
      if (hold > 0) await this.wait(hold);
      await this.keyUp(name);
    } finally {
      for (const mod of modifierKeys.reverse()) await this.keyUp(mod).catch(() => {});
    }
  }

  /**
   * Focus an element and type text into it with real key events (characters that are not
   * on a US keyboard are inserted as text). "\n" presses Enter and "\t" presses Tab.
   * @param {string | null} selector element to focus first; null types into whatever has focus
   * @param {string} text
   * @param {{ clear?: boolean, delay?: number }} [options] `clear`: empty the field first;
   *   `delay`: milliseconds between keys
   */
  async type(selector, text, { clear = false, delay = 0 } = {}) {
    if (selector) {
      const outcome = await this.eval(
        (sel, selectAll) => {
          const el = document.querySelector(sel);
          if (!el) return 'missing';
          el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
          el.focus();
          if (document.activeElement !== el) return 'unfocusable';
          if (selectAll) {
            if (typeof el.select === 'function') el.select();
            else getSelection()?.selectAllChildren(el);
            return (el.value ?? el.textContent ?? '') === '' ? 'focused' : 'selected';
          }
          return 'focused';
        },
        selector,
        clear,
      );
      const name = JSON.stringify(selector);
      if (outcome === 'missing') throw new Error(`type: no element matches ${name}`);
      if (outcome === 'unfocusable') throw new Error(`type: ${name} cannot take keyboard focus (is it an input, textarea, contenteditable or tabindex element, and enabled?)`);
      if (outcome === 'selected') await this.key('Backspace');
    }
    for (const char of String(text)) {
      if (lookupKey(char)) await this.key(char);
      else await this.send('Input.insertText', { text: char });
      if (delay > 0) await this.wait(delay);
    }
  }

  keyFor(name, method) {
    const found = typeof name === 'string' ? lookupKey(name) : undefined;
    if (!found) throw new TypeError(`${method}: unknown key ${JSON.stringify(name)}. Use ${knownKeyNames()}.`);
    return found;
  }

  /** What `key` and text the key produces under the modifiers held right now. */
  keyValue(physical, shifted) {
    const shift = shifted || (this.modifiers & MODIFIER_BITS.Shift) !== 0;
    const key = shift && physical.shiftKey ? physical.shiftKey : physical.key;
    const chord = (this.modifiers & (MODIFIER_BITS.Control | MODIFIER_BITS.Meta | MODIFIER_BITS.Alt)) !== 0;
    let text = '';
    if (!chord && physical.text) text = shift && physical.shiftKey ? physical.shiftKey : physical.text;
    return { key, text };
  }

  keyEventBase(physical, key) {
    return {
      key,
      code: physical.code,
      windowsVirtualKeyCode: physical.keyCode,
      nativeVirtualKeyCode: physical.keyCode,
      location: physical.location ?? 0,
      modifiers: this.modifiers,
    };
  }

  /**
   * Chrome on macOS only performs native editing shortcuts when told which command a
   * key chord stands for. Clipboard commands are deliberately left out: they would read
   * and overwrite the real system clipboard of the machine.
   */
  editingCommands(physical) {
    if (process.platform !== 'darwin') return undefined;
    const meta = this.modifiers === MODIFIER_BITS.Meta;
    const metaShift = this.modifiers === (MODIFIER_BITS.Meta | MODIFIER_BITS.Shift);
    if (meta && physical.code === 'KeyA') return ['selectAll'];
    if (meta && physical.code === 'KeyZ') return ['undo'];
    if (metaShift && physical.code === 'KeyZ') return ['redo'];
    return undefined;
  }

  anyHeld(modifier) {
    for (const code of this.heldKeys) if (lookupKey(code)?.physical.modifier === modifier) return true;
    return false;
  }

  // ---------------------------------------------------------------- touch

  /**
   * Send a real touch event. With `id`, several fingers can be down at once:
   * `touch(40, 300, 'start', { id: 0 })`, `touch(300, 300, 'start', { id: 1 })`, …
   * Turn touch emulation on first with `size(w, h, { mobile: true })`.
   * @param {number} x
   * @param {number} y
   * @param {'start' | 'move' | 'end' | 'cancel' | 'tap'} [type] default "tap"
   * @param {{ id?: number }} [options] finger id, default 0
   */
  async touch(x, y, type = 'tap', { id = 0 } = {}) {
    const dispatch = (cdpType) =>
      this.send('Input.dispatchTouchEvent', {
        type: cdpType,
        touchPoints: [...this.touchPoints].map(([pointId, p]) => ({ id: pointId, x: p.x, y: p.y })),
        modifiers: this.modifiers,
      });
    if (type === 'tap') {
      await this.touch(x, y, 'start', { id });
      await this.touch(x, y, 'end', { id });
    } else if (type === 'start' || type === 'move') {
      if (type === 'move' && !this.touchPoints.has(id)) throw new Error(`touch: finger ${id} is not down; send "start" first`);
      this.touchPoints.set(id, { x, y });
      await dispatch(type === 'start' ? 'touchStart' : 'touchMove');
    } else if (type === 'end' || type === 'cancel') {
      this.touchPoints.delete(id);
      if (type === 'cancel') {
        this.touchPoints.clear();
        await dispatch('touchCancel');
      } else {
        // Chrome releases the fingers that are missing from the list; with fingers still
        // down that is a touchMove carrying the remaining ones.
        await dispatch(this.touchPoints.size ? 'touchMove' : 'touchEnd');
      }
    } else {
      throw new TypeError(`touch: unknown type "${type}" (use start, move, end, cancel or tap)`);
    }
  }

  // ---------------------------------------------------------------- viewport & screenshots

  /**
   * Set the viewport size in CSS pixels.
   * @param {number} width
   * @param {number} height
   * @param {{ mobile?: boolean, touch?: boolean, scale?: number }} [options] `mobile`: emulate a
   *   phone (mobile viewport rules and touch input); `touch`: touch input without the mobile
   *   viewport; `scale`: device pixel ratio (kept from the previous call when omitted)
   */
  async size(width, height, { mobile = false, touch = mobile, scale = this.viewport.scale } = {}) {
    if (!(width > 0) || !(height > 0)) throw new TypeError(`size: width and height must be positive numbers, got ${width}x${height}`);
    this.viewport = { width: Math.round(width), height: Math.round(height), scale, mobile, touch };
    await this.send('Emulation.setDeviceMetricsOverride', {
      width: this.viewport.width,
      height: this.viewport.height,
      deviceScaleFactor: scale,
      mobile,
    });
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: touch ? 5 : 1 });
  }

  /**
   * Save a PNG screenshot. Without options it is exactly the viewport
   * (`width * scale` by `height * scale` pixels).
   * @param {string} file path of the PNG to write; its directory is created
   * @param {{ selector?: string, fullPage?: boolean }} [options] `selector`: only that element;
   *   `fullPage`: the whole scrollable document
   * @returns {Promise<{ file: string, width: number, height: number }>} absolute path and pixel size
   */
  async screenshot(file, { selector, fullPage = false } = {}) {
    if (typeof file !== 'string' || file === '') throw new TypeError('screenshot: expected the path of the PNG file to write');
    const params = { format: 'png', captureBeyondViewport: false };
    if (selector) {
      const box = await this.eval((sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height };
      }, selector);
      if (!box) throw new Error(`screenshot: no element matches ${JSON.stringify(selector)}`);
      if (box.width <= 0 || box.height <= 0) throw new Error(`screenshot: ${JSON.stringify(selector)} has no size (${box.width}x${box.height})`);
      params.clip = { ...box, scale: 1 };
      params.captureBeyondViewport = true;
    } else if (fullPage) {
      const { cssContentSize } = await this.send('Page.getLayoutMetrics');
      params.clip = { x: 0, y: 0, width: Math.ceil(cssContentSize.width), height: Math.ceil(cssContentSize.height), scale: 1 };
      params.captureBeyondViewport = true;
    }
    const { data } = await this.send('Page.captureScreenshot', params);
    const png = Buffer.from(data, 'base64');
    const absolute = path.resolve(file);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, png);
    return { file: absolute, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
  }

  // ---------------------------------------------------------------- console & errors

  /**
   * Everything the page has logged so far, oldest first: console calls, uncaught
   * exceptions and unhandled rejections (type "exception"), failed requests and other
   * browser-reported errors (type "error"), and dialogs (type "dialog").
   * @returns {ConsoleEntry[]}
   */
  console() {
    return this.entries.map((entry) => ({ ...entry }));
  }

  /**
   * The entries that make a run fail: console.error, failed assertions, uncaught
   * exceptions, failed requests and dialogs — minus anything allowed with `allowErrors`.
   * @returns {ConsoleEntry[]}
   */
  errors() {
    if (this.allowed === true) return [];
    const allowed = this.allowed ?? [];
    return this.console().filter(
      (entry) =>
        ERROR_TYPES.has(entry.type) &&
        !allowed.some((pattern) => (typeof pattern === 'string' ? entry.text.includes(pattern) : pattern.test(entry.text))),
    );
  }

  /**
   * Tell `run` not to fail because of page errors. Without arguments every error is
   * allowed; with strings or regular expressions only the errors whose text matches.
   * @param {...(string | RegExp)} patterns
   */
  allowErrors(...patterns) {
    if (patterns.length === 0 || this.allowed === true) this.allowed = true;
    else this.allowed = [...(this.allowed ?? []), ...patterns];
  }

  /** Forget the console entries collected so far. */
  clearConsole() {
    this.entries.length = 0;
  }

  /**
   * One line for an entry, with the URL shortened to a path under the served root.
   * @param {ConsoleEntry} entry
   * @returns {string}
   */
  formatEntry(entry) {
    const where = entry.url ? ` (${this.shortUrl(entry.url)}${entry.line ? `:${entry.line}` : ''})` : '';
    return `[${entry.type}] ${entry.text.replaceAll(this.baseUrl + '/', '')}${where}`;
  }

  shortUrl(url) {
    return url.startsWith(this.baseUrl + '/') ? url.slice(this.baseUrl.length + 1) : url;
  }

  record(entry) {
    this.entries.push(entry);
    this.onConsole?.(entry);
  }

  onConsoleCall({ type, args, stackTrace }) {
    const frame = stackTrace?.callFrames?.[0];
    this.record({
      type: type === 'warning' ? 'warn' : type,
      text: args.map(formatRemoteObject).join(' '),
      url: frame?.url ?? '',
      line: frame ? frame.lineNumber + 1 : 0,
    });
  }

  onException(details) {
    const frame = details.stackTrace?.callFrames?.[0];
    const description = describeException(details);
    this.record({
      type: 'exception',
      text: [details.text ?? 'Uncaught', description].filter(Boolean).join(' '),
      url: frame?.url || details.url || '',
      line: (frame ? frame.lineNumber : details.lineNumber ?? -1) + 1,
    });
  }

  onLogEntry(entry) {
    const type = entry.level === 'warning' ? 'warn' : entry.level === 'verbose' ? 'debug' : entry.level;
    this.record({ type, text: entry.text, url: entry.url ?? '', line: entry.lineNumber ? entry.lineNumber + 1 : 0 });
  }

  onDialog({ type, message, url }) {
    this.record({
      type: 'dialog',
      text: `The page called ${type}(${JSON.stringify(message)}). Lantern pages must not use alert, confirm or prompt; the dialog was dismissed.`,
      url: url ?? '',
      line: 0,
    });
    this.send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
  }

  /** Kill this run's Chrome and static server and delete the temporary profile. */
  async close() {
    await this.closeBrowser();
  }
}

// ------------------------------------------------------------------ helpers

function modifierMask(mods) {
  let mask = 0;
  for (const mod of mods ?? []) {
    const normal = modifierName(mod);
    if (!normal) throw new TypeError(`unknown modifier "${mod}" (use Shift, Control, Alt or Meta)`);
    mask |= MODIFIER_BITS[normal];
  }
  return mask;
}

function buttonForMask(mask) {
  if (mask & 1) return 'left';
  if (mask & 2) return 'right';
  if (mask & 4) return 'middle';
  return 'none';
}

function parses(compile) {
  try {
    compile();
    return true;
  } catch {
    return false;
  }
}

/**
 * Turn what the caller gave `eval` into one expression for Runtime.evaluate, so that
 * expressions, object literals, statement lists and code with `await`/`return` all work
 * and declarations never leak from one eval into the next.
 * @param {string | Function} source
 * @param {any[]} args
 * @returns {string}
 */
export function toExpression(source, args = []) {
  if (typeof source === 'function') {
    return `(${source.toString()})(${args.map((arg) => (arg === undefined ? 'undefined' : JSON.stringify(arg))).join(', ')})`;
  }
  if (typeof source !== 'string') throw new TypeError(`eval: expected JavaScript source or a function, got ${typeof source}`);
  if (args.length) throw new TypeError('eval: extra arguments are only passed along when the first argument is a function');
  // Nothing is executed here: these only ask V8 whether the text parses in each position.
  if (parses(() => new vm.Script(`(${source}\n)`))) return `(${source}\n)`;
  if (parses(() => new AsyncFunction(`return (${source}\n)`))) return `(async () => (${source}\n))()`;
  if (parses(() => new vm.Script(`{${source}\n}`))) return `{${source}\n}`;
  if (parses(() => new AsyncFunction(source))) return `(async () => {${source}\n})()`;
  return source; // let Chrome report the syntax error
}

function describeException(details) {
  const exception = details.exception;
  if (!exception) return '';
  if (exception.description) return exception.description;
  if ('value' in exception) return typeof exception.value === 'string' ? exception.value : JSON.stringify(exception.value);
  return exception.unserializableValue ?? exception.type ?? '';
}

function evalError(details, source) {
  const what = describeException(details) || details.text || 'unknown error';
  let snippet = (typeof source === 'function' ? source.toString() : String(source)).trim();
  if (snippet.length > 300) snippet = snippet.slice(0, 300) + ' …';
  const error = new Error(`page.eval threw in the page: ${what}\n    while evaluating: ${snippet.replace(/\n/g, '\n      ')}`);
  /** The page-side description (message and stack) on its own. */
  error.pageError = what;
  return error;
}

/** Render a console argument the way a person would expect to read it. */
function formatRemoteObject(object) {
  if (object.type === 'string') return object.value;
  if (object.type === 'undefined') return 'undefined';
  if (object.unserializableValue) return object.unserializableValue;
  if (object.subtype === 'null') return 'null';
  if (object.subtype === 'error') return object.description ?? 'Error';
  if (object.type === 'object' && object.preview) return formatPreview(object.preview);
  if ('value' in object && object.type !== 'object') return String(object.value);
  if ('value' in object) return JSON.stringify(object.value);
  return object.description ?? object.type;
}

function formatPreview(preview) {
  const more = preview.overflow ? ', …' : '';
  const value = (p) => (p.type === 'string' ? JSON.stringify(p.value) : p.value ?? p.type);
  if (preview.subtype === 'array' || preview.subtype === 'typedarray') {
    return `[${preview.properties.map(value).join(', ')}${more}]`;
  }
  if (preview.entries) {
    const entries = preview.entries.map((e) => (e.key ? `${value(e.key)} => ${value(e.value)}` : value(e.value)));
    return `${preview.description} {${entries.join(', ')}${more}}`;
  }
  const body = preview.properties.map((p) => `${p.name}: ${value(p)}`).join(', ');
  const prefix = preview.description && preview.description !== 'Object' ? preview.description + ' ' : '';
  return `${prefix}{${body}${more}}`;
}
