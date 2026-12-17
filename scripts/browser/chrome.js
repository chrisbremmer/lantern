// Launching and — above all — reliably getting rid of a private headless Chrome.
//
// Every launch gets its own temporary profile, its own process group and its own stderr
// log file. Three layers make sure nothing is left behind:
//   1. `kill()` on a normal close: SIGKILL to the process group, profile removed;
//   2. process 'exit' / SIGINT / SIGTERM / SIGHUP hooks that do the same for every live Chrome;
//   3. a tiny detached `sh` watchdog per Chrome. It notices when this Node process lets go
//      of it or is gone (even after SIGKILL), then kills the group again, kills whatever
//      else still holds Chrome's stderr log open, and removes profile and log. That last
//      sweep matters: Chrome's crash handler (chrome_crashpad_handler) deliberately leaves
//      the process group, so a group kill alone never reaches it.
//      The same watchdog enforces the hard timeout if the Node event loop is stuck.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

export const PROFILE_PREFIX = 'lantern-browser-';

/**
 * Find the Chrome binary: $LANTERN_CHROME, else the usual install locations.
 * @returns {string}
 */
export function findChrome() {
  const fromEnv = process.env.LANTERN_CHROME;
  if (fromEnv) {
    if (!fs.existsSync(fromEnv)) throw new Error(`LANTERN_CHROME points at "${fromEnv}", which does not exist.`);
    return fromEnv;
  }
  const found = CHROME_CANDIDATES.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    throw new Error(
      'Could not find Google Chrome. Install it, or set LANTERN_CHROME to the path of a Chrome or Chromium binary.\n' +
        `Looked in:\n  ${CHROME_CANDIDATES.join('\n  ')}`,
    );
  }
  return found;
}

/**
 * The command-line flags for a reliable, quiet, parallel-safe headless Chrome.
 * @param {{ profileDir: string, width: number, height: number }} options
 * @returns {string[]}
 */
export function chromeFlags({ profileDir, width, height }) {
  return [
    '--headless=new',
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-port=0',
    `--window-size=${width},${height}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--hide-scrollbars',
    // Audio never blocks and never makes a sound.
    '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
    // Timers and requestAnimationFrame keep their normal rate although no window is visible.
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-ipc-flooding-protection',
    '--disable-hang-monitor',
    // Never touch the macOS keychain or talk to Google services.
    '--use-mock-keychain',
    '--password-store=basic',
    '--disable-background-networking',
    '--disable-component-update',
    // A Chrome that lives longer than a few seconds otherwise wakes the machine's
    // GoogleUpdater (which may then download and install updates).
    '--disable-updater-scheduler',
    '--disable-sync',
    '--disable-default-apps',
    '--disable-client-side-phishing-detection',
    '--disable-search-engine-choice-screen',
    '--disable-breakpad',
    '--disable-crash-reporter',
    '--metrics-recording-only',
    '--no-pings',
    '--disable-features=Translate,MediaRouter,DialMediaRouteProvider,OptimizationHints,AutofillServerCommunication,CalculateNativeWinOcclusion',
    // Canvas colours in screenshots are the colours the page drew, on every display.
    '--force-color-profile=srgb',
    'about:blank',
  ];
}

// $1 = this Node process, $2 = Chrome's process group, $3 = profile dir, $4 = hard limit in
// seconds (0 = none), $5 = Chrome's stderr log. `cat` returns when the pipe from Node
// closes, i.e. when Node has closed this browser or is gone. Every process descended from
// this Chrome inherited the log as its stderr, which is how the ones outside the process
// group are found.
const WATCHDOG_SCRIPT = `
if [ "$4" -gt 0 ]; then ( sleep "$4"; kill -9 "$1" 2>/dev/null ) & fi
cat >/dev/null
kill -9 -- "-$2" 2>/dev/null
for pid in $(lsof -t -- "$5" 2>/dev/null); do kill -9 "$pid" 2>/dev/null; done
sleep 0.2
rm -rf -- "$3" "$5"
kill -9 -- "-$$" 2>/dev/null
`;

/** @type {Set<ChromeProcess>} */
const liveChromes = new Set();
let hooksInstalled = false;

function installExitHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;
  process.on('exit', killAllChromes);
  for (const [signal, number] of [['SIGINT', 2], ['SIGTERM', 15], ['SIGHUP', 1]]) {
    process.on(signal, () => {
      killAllChromes();
      process.exit(128 + number);
    });
  }
}

/** Synchronously kill every Chrome this process launched and delete their profiles. */
export function killAllChromes() {
  for (const chrome of [...liveChromes]) chrome.kill();
}

function killGroup(pid) {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // the group is already gone
  }
}

function removeDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    return true;
  } catch {
    return false;
  }
}

export class ChromeProcess {
  /**
   * @param {import('node:child_process').ChildProcess} child
   * @param {import('node:child_process').ChildProcess} watchdog
   * @param {string} profileDir
   * @param {string} logFile
   */
  constructor(child, watchdog, profileDir, logFile) {
    this.child = child;
    this.watchdog = watchdog;
    this.profileDir = profileDir;
    /** Chrome's stderr; removed together with the profile. */
    this.logFile = logFile;
    this.pid = /** @type {number} */ (child.pid);
    this.killed = false;
    /** @type {string} filled in by launchChrome */
    this.wsUrl = '';
    /** @type {Promise<void>} resolves when the Chrome browser process has exited */
    this.exited = new Promise((resolve) => child.once('exit', () => resolve()));
  }

  /**
   * Kill Chrome and its helpers and delete the profile. Synchronous and idempotent.
   * The watchdog then sweeps up asynchronously (stragglers outside the group, the log).
   */
  kill() {
    if (this.killed) return;
    this.killed = true;
    liveChromes.delete(this);
    killGroup(this.pid);
    removeDir(this.profileDir);
    this.watchdog.stdin?.destroy(); // end of input is the watchdog's cue
  }

  /**
   * Kill, then wait until the browser process is really gone and the profile stays deleted.
   * @returns {Promise<void>}
   */
  async close() {
    this.kill();
    await Promise.race([this.exited, sleep(3000)]);
    // A dying helper can still flush a file into the profile after the first removal.
    for (let attempt = 0; attempt < 20; attempt++) {
      if (!fs.existsSync(this.profileDir)) return;
      removeDir(this.profileDir);
      await sleep(25);
    }
  }
}

/**
 * Launch a private headless Chrome and wait until its DevTools endpoint is up.
 * @param {{ width?: number, height?: number, chromePath?: string, hardTimeoutSeconds?: number }} [options]
 *   `hardTimeoutSeconds`: after this long the watchdog kills this Node process outright
 *   (a backstop for a blocked event loop); 0 disables it.
 * @returns {Promise<ChromeProcess>}
 */
export async function launchChrome({ width = 1280, height = 800, chromePath, hardTimeoutSeconds = 0 } = {}) {
  const binary = chromePath ?? findChrome();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), PROFILE_PREFIX));
  const logFile = profileDir + '.log';
  const discard = () => {
    removeDir(profileDir);
    fs.rmSync(logFile, { force: true });
  };
  installExitHooks();

  // stderr goes to a file, not a pipe: processes that outlive the browser would keep a
  // pipe open and with it this Node process alive.
  const logFd = fs.openSync(logFile, 'a');
  let child;
  try {
    child = spawn(binary, chromeFlags({ profileDir, width, height }), {
      detached: true, // its own process group, so the whole tree can be killed at once
      stdio: ['ignore', 'ignore', logFd],
    });
  } catch (error) {
    discard();
    throw new Error(`Could not start Chrome at "${binary}": ${error.message}`);
  } finally {
    fs.closeSync(logFd);
  }
  const spawnError = new Promise((_, reject) => child.once('error', reject));
  spawnError.catch(() => {});
  if (!child.pid) {
    discard();
    await spawnError.catch((error) => {
      throw new Error(`Could not start Chrome at "${binary}": ${error.message}`);
    });
  }

  const watchdog = spawn(
    '/bin/sh',
    ['-c', WATCHDOG_SCRIPT, 'lantern-browser-watchdog', String(process.pid), String(child.pid), profileDir, String(Math.ceil(hardTimeoutSeconds)), logFile],
    { detached: true, stdio: ['pipe', 'ignore', 'ignore'] },
  );
  watchdog.on('error', () => {});
  watchdog.stdin?.on('error', () => {});
  watchdog.unref();
  watchdog.stdin?.unref?.();

  const chrome = new ChromeProcess(child, watchdog, profileDir, logFile);
  liveChromes.add(chrome);

  let exitedEarly = false;
  child.once('exit', () => {
    exitedEarly = true;
  });
  const portFile = path.join(profileDir, 'DevToolsActivePort');
  const deadline = Date.now() + 30000;
  for (;;) {
    const endpoint = readEndpoint(portFile);
    if (endpoint) {
      chrome.wsUrl = endpoint;
      return chrome;
    }
    if (exitedEarly || Date.now() > deadline) {
      const said = readTail(logFile);
      await chrome.close();
      const why = exitedEarly ? 'Chrome exited before its DevTools endpoint came up' : 'Chrome did not open a DevTools endpoint within 30 s';
      throw new Error(`${why}.\nBinary: ${binary}\nChrome said:\n${said || '(nothing)'}`);
    }
    await sleep(20);
  }
}

function readTail(file) {
  try {
    return fs.readFileSync(file, 'utf8').slice(-4000).trim();
  } catch {
    return '';
  }
}

function readEndpoint(portFile) {
  let text;
  try {
    text = fs.readFileSync(portFile, 'utf8');
  } catch {
    return undefined;
  }
  const [port, wsPath] = text.trim().split('\n');
  if (!/^\d+$/.test(port ?? '') || !wsPath) return undefined;
  return `ws://127.0.0.1:${port}${wsPath}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
