#!/usr/bin/env node
// Lantern browser harness: drive a private headless Chrome over the DevTools protocol.
// Zero dependencies, safe to run from many processes at once. See docs/browser-harness.md.
//
//   node scripts/browser.js shot "#library" --out out/ui/library.png
//   node scripts/browser.js run out/ui/script.mjs
//
// As a module:  import { launch } from './scripts/browser.js';  const page = await launch();

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchChrome, killAllChromes } from './browser/chrome.js';
import { startStaticServer } from './browser/server.js';
import { CdpConnection } from './browser/cdp.js';
import { Page } from './browser/page.js';

export { Page } from './browser/page.js';
export { startStaticServer } from './browser/server.js';

/** The repository root: what the static server serves by default. */
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const DEFAULT_TIMEOUT_SECONDS = 120;
const EXIT_TIMEOUT = 124;

const HELP = `Lantern browser harness — headless Chrome for testing and screenshotting the web app.

Usage:
  node scripts/browser.js shot <target> --out <file.png> [options]
  node scripts/browser.js run <script.mjs> [options] [-- args for the script]
  node scripts/browser.js --help

<target> is "#route" (opens /index.html#route) or a path relative to the repository
root, such as "out/ui/test.html". Quote it: # starts a comment in the shell.

shot: open the page, wait, optionally run JavaScript, save a PNG, print console errors.
  --out <file.png>      where to save the screenshot (required)
  --wait <ms>           extra time to wait after the page has loaded (default 200)
  --wait-for <js>       wait until this JavaScript expression is truthy (up to 10 s)
  --eval <js>           run this JavaScript in the page before the screenshot; prints its result
  --selector <css>      screenshot only this element
  --full-page           screenshot the whole scrollable page, not just the viewport

run: import the script and call its default export:  export default async (page, args) => { ... }
  Exits 1 if the script throws, or if the page logged an uncaught exception,
  console.error or failed request and the script did not call page.allowErrors().
  --console             print every console message of the page as it happens

Common options:
  --size <WxH>          viewport in CSS pixels (default 1280x800)
  --scale <1|2>         device pixel ratio; the PNG is size x scale pixels (default 1)
  --mobile              emulate a phone: mobile viewport and touch input
  --timeout <seconds>   hard limit for the whole run; everything is killed after it (default ${DEFAULT_TIMEOUT_SECONDS})
  --root <dir>          serve this directory instead of the repository root

Every run starts its own Chrome (temporary profile, free port) and its own static
server for the repository root on 127.0.0.1, and removes both when it ends.
Exit codes: 0 ok, 1 failure, 2 bad usage, ${EXIT_TIMEOUT} timed out.`;

/**
 * Start a static server and a headless Chrome, and return a `page` for one tab.
 * Always `await page.close()` when done (a process exit or signal also cleans up).
 * @param {object} [options]
 * @param {number} [options.width]   viewport width in CSS pixels, default 1280
 * @param {number} [options.height]  viewport height, default 800
 * @param {number} [options.scale]   device pixel ratio, default 1
 * @param {boolean} [options.mobile] emulate a phone (mobile viewport + touch)
 * @param {number} [options.timeout] seconds until everything is killed, default 120; 0 = no limit
 * @param {string} [options.root]    directory to serve, default the repository root
 * @param {string} [options.chromePath] Chrome binary, default $LANTERN_CHROME or the installed Chrome
 * @returns {Promise<Page>}
 */
export async function launch({
  width = 1280,
  height = 800,
  scale = 1,
  mobile = false,
  timeout = DEFAULT_TIMEOUT_SECONDS,
  root = REPO_ROOT,
  chromePath,
} = {}) {
  let server = null;
  let chrome = null;
  let cdp = null;
  let timer = null;
  let closing = null;
  const close = (reason) => {
    closing ??= (async () => {
      clearTimeout(timer);
      cdp?.close(reason);
      await Promise.all([chrome?.close(), server?.close()]);
    })();
    return closing;
  };

  try {
    server = await startStaticServer(root);
    // The watchdog's own limit is a little later: it only matters if this process is stuck.
    chrome = await launchChrome({ width, height, chromePath, hardTimeoutSeconds: timeout > 0 ? timeout + 5 : 0 });
    cdp = await CdpConnection.connect(chrome.wsUrl);
    const { targetInfos } = await cdp.send('Target.getTargets');
    let target = targetInfos.find((info) => info.type === 'page');
    target ??= await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
    // The real system clipboard is shared with the person at this machine; keep pages off it.
    for (const name of ['clipboard-read', 'clipboard-write']) {
      await cdp.send('Browser.setPermission', { permission: { name }, setting: 'denied' }).catch(() => {});
    }
    const page = new Page({
      cdp,
      sessionId,
      baseUrl: server.url,
      root: server.root,
      chromePid: chrome.pid,
      profileDir: chrome.profileDir,
      close: () => close('the browser was closed'),
    });
    await page.init({ width, height, scale, mobile });
    if (timeout > 0) {
      timer = setTimeout(() => {
        page.timedOut = true;
        close(`the browser harness timed out after ${timeout} s and killed Chrome`);
      }, timeout * 1000);
      timer.unref();
    }
    return page;
  } catch (error) {
    await close('launch failed');
    throw error;
  }
}

// ------------------------------------------------------------------ command line

class UsageError extends Error {}

const VALUE_FLAGS = new Set(['out', 'size', 'wait', 'wait-for', 'scale', 'eval', 'selector', 'timeout', 'root']);
const BOOLEAN_FLAGS = new Set(['full-page', 'mobile', 'console', 'help']);

/**
 * Parse harness command-line arguments.
 * @param {string[]} argv arguments after the script name
 * @returns {{ command: string | undefined, positional: string[], flags: Record<string, string | boolean>, rest: string[] }}
 */
export function parseArgs(argv) {
  const positional = [];
  /** @type {Record<string, string | boolean>} */
  const flags = {};
  let rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      rest = argv.slice(i + 1);
      break;
    }
    if (arg === '-h') {
      flags.help = true;
    } else if (arg.startsWith('--')) {
      const equals = arg.indexOf('=');
      const name = equals < 0 ? arg.slice(2) : arg.slice(2, equals);
      if (BOOLEAN_FLAGS.has(name)) {
        flags[name] = true;
      } else if (VALUE_FLAGS.has(name)) {
        const value = equals < 0 ? argv[++i] : arg.slice(equals + 1);
        if (value === undefined) throw new UsageError(`--${name} needs a value`);
        flags[name] = value;
      } else {
        throw new UsageError(`unknown option --${name}`);
      }
    } else {
      positional.push(arg);
    }
  }
  return { command: positional.shift(), positional, flags, rest };
}

function launchOptions(flags) {
  const options = { width: 1280, height: 800, scale: 1, mobile: flags.mobile === true, timeout: DEFAULT_TIMEOUT_SECONDS, root: REPO_ROOT };
  if (flags.root !== undefined) {
    options.root = path.resolve(String(flags.root));
    if (!fs.statSync(options.root, { throwIfNoEntry: false })?.isDirectory()) throw new UsageError(`--root is not a directory: ${flags.root}`);
  }
  if (flags.size !== undefined) {
    const match = /^(\d+)[xX](\d+)$/.exec(String(flags.size));
    if (!match || +match[1] === 0 || +match[2] === 0) throw new UsageError(`--size must look like 1280x800, got "${flags.size}"`);
    options.width = +match[1];
    options.height = +match[2];
  }
  if (flags.scale !== undefined) {
    options.scale = Number(flags.scale);
    if (!(options.scale >= 0.5 && options.scale <= 4)) throw new UsageError(`--scale must be 1 or 2, got "${flags.scale}"`);
  }
  if (flags.timeout !== undefined) {
    options.timeout = Number(flags.timeout);
    if (!(options.timeout > 0)) throw new UsageError(`--timeout must be a positive number of seconds, got "${flags.timeout}"`);
  }
  return options;
}

function numberFlag(flags, name, fallback) {
  if (flags[name] === undefined) return fallback;
  const value = Number(flags[name]);
  if (!(value >= 0)) throw new UsageError(`--${name} must be a number of milliseconds, got "${flags[name]}"`);
  return value;
}

function printErrors(page, heading) {
  const errors = page.errors();
  if (errors.length === 0) return 0;
  console.error(`browser.js: ${heading} (${errors.length}):`);
  for (const entry of errors) console.error('  ' + page.formatEntry(entry).replace(/\n/g, '\n    '));
  return errors.length;
}

async function shot(page, target, flags) {
  const wait = numberFlag(flags, 'wait', 200);
  await page.goto(target);
  if (flags['wait-for'] !== undefined) await page.waitFor(String(flags['wait-for']), 10000);
  if (wait > 0) await page.wait(wait);
  if (flags.eval !== undefined) {
    const value = await page.eval(String(flags.eval));
    if (value !== undefined) console.log(typeof value === 'string' ? value : JSON.stringify(value));
    await page.frames(2);
  }
  const saved = await page.screenshot(String(flags.out), {
    selector: flags.selector === undefined ? undefined : String(flags.selector),
    fullPage: flags['full-page'] === true,
  });
  const relative = path.relative(process.cwd(), saved.file);
  console.log(`saved ${relative.startsWith('..') ? saved.file : relative} (${saved.width}x${saved.height})`);
  printErrors(page, 'the page reported errors');
  return 0;
}

async function run(page, scriptPath, flags, rest) {
  const file = path.resolve(scriptPath);
  if (!fs.existsSync(file)) throw new UsageError(`script not found: ${scriptPath}`);
  if (flags.console) page.onConsole = (entry) => console.log('  page ' + page.formatEntry(entry));
  const module = await import(pathToFileURL(file).href);
  if (typeof module.default !== 'function') {
    throw new UsageError(`${scriptPath} must have a default export:  export default async (page) => { ... }`);
  }
  let failed = false;
  try {
    await module.default(page, rest);
  } catch (error) {
    if (page.timedOut) throw error;
    failed = true;
    console.error(`browser.js: the script ${scriptPath} threw:`);
    console.error(error?.stack ?? String(error));
  }
  // Give errors that are still on their way from the page a moment to arrive.
  await page.eval('new Promise((resolve) => setTimeout(resolve, 0))').catch(() => {});
  if (printErrors(page, 'the run failed because the page reported errors; call page.allowErrors() if they are expected') > 0) {
    failed = true;
  }
  return failed ? 1 : 0;
}

async function main(argv) {
  let parsed;
  let options;
  try {
    parsed = parseArgs(argv);
    if (parsed.flags.help || parsed.command === 'help' || parsed.command === undefined) {
      console.log(HELP);
      return parsed.command === undefined && !parsed.flags.help ? 2 : 0;
    }
    if (parsed.command !== 'shot' && parsed.command !== 'run') throw new UsageError(`unknown command "${parsed.command}"`);
    if (parsed.positional.length !== 1) {
      throw new UsageError(parsed.command === 'shot' ? 'shot needs exactly one target, e.g. "#library"' : 'run needs exactly one script file');
    }
    if (parsed.command === 'shot' && parsed.flags.out === undefined) throw new UsageError('shot needs --out <file.png>');
    options = launchOptions(parsed.flags);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`browser.js: ${error.message}\nRun "node scripts/browser.js --help" for usage.`);
    return 2;
  }

  const page = await launch(options);
  // If the script is stuck on something that is not a browser call, closing the browser
  // does not wake it up: end the process from here once the limit has passed.
  const hardStop = setTimeout(() => {
    console.error(`browser.js: timed out after ${options.timeout} s; Chrome and the server were killed.`);
    killAllChromes();
    process.exit(EXIT_TIMEOUT);
  }, options.timeout * 1000 + 500);
  hardStop.unref();
  try {
    return parsed.command === 'shot'
      ? await shot(page, parsed.positional[0], parsed.flags)
      : await run(page, parsed.positional[0], parsed.flags, parsed.rest);
  } catch (error) {
    if (page.timedOut) {
      console.error(`browser.js: timed out after ${options.timeout} s; Chrome and the server were killed.`);
      printErrors(page, 'before that, the page reported errors');
      return EXIT_TIMEOUT;
    }
    if (error instanceof UsageError) {
      console.error(`browser.js: ${error.message}`);
      return 2;
    }
    console.error(`browser.js: ${error?.message ?? error}`);
    printErrors(page, 'the page reported errors');
    return 1;
  } finally {
    clearTimeout(hardStop);
    await page.close();
  }
}

const invokedDirectly = (() => {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (invokedDirectly) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(`browser.js: ${error?.stack ?? error}`);
      killAllChromes();
      process.exit(1);
    },
  );
}
