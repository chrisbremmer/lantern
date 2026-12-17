// The console runtime in a real page, end to end:
//   node scripts/browser.js run tests/ui/runtime/console.mjs
// Screenshots and a text report go to out/ui/runtime/. Look at the screenshots.
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, OUT, check, equal, note, report, open, cliShot, readPNG, shot, state, quietEval } from './lib.mjs'
import { buildCart } from '../../../src/cart/build.js'
import { runCart } from '../../../src/host/headless.js'
import { frameHash } from '../../../web/lib/runtime/video.js'

export default async (page) => {
  await open(page)

  // --- off: nothing runs, no sound context exists ------------------------------
  equal(await state(page), 'off', 'state before power-on')
  equal(await page.eval('dev.runtime.audio.state'), 'none', 'audio before any click')
  equal(await page.eval('[screen.width, screen.height].length && [dev.runtime.machine.rom.meta.title]'), ['Hello Lantern'], 'hello.lantern was compiled in the page')
  equal(await page.eval('[document.querySelector("#screen").width, document.querySelector("#screen").height]'), [192, 128], 'canvas backing store')
  const css = await page.rect('#screen')
  check(css.width % 192 === 0 && css.height === (css.width / 192) * 128, `the canvas is shown at a whole-number scale (${css.width}×${css.height})`)
  await shot(page, '01-off')

  // --- start() outside a gesture must not create the AudioContext ---------------
  // page.eval counts as a user gesture, and Chrome remembers one for five seconds:
  // sit still until that has passed, then start the console from a plain script.
  await page.wait(5500)
  equal(await quietEval(page, 'navigator.userActivation.isActive'), false, 'no user gesture is active')
  await quietEval(page, 'dev.runtime.start()')
  await page.wait(300)
  equal(await quietEval(page, '[dev.runtime.state, dev.runtime.stats.ticks > 5, dev.runtime.audio.state]'), ['running', true, 'none'], 'a start() that no click caused runs the game but makes no AudioContext')
  await quietEval(page, 'dev.runtime.stop()')
  equal(await quietEval(page, 'dev.runtime.state'), 'off', 'state after stop()')

  // --- power on with a real click ------------------------------------------------
  await page.click('#power-on')
  equal(await state(page), 'running', 'state after the power-on click')
  await page.waitFor('dev.runtime.audio.state === "running"', 3000)
  equal(await page.eval('document.activeElement.id'), 'screen', 'the click gives the screen the keyboard')
  await page.waitFor('dev.runtime.stats.ticks >= 90')

  // --- the canvas shows what the CLI renders at the same tick -------------------
  await page.click('#pause')
  equal(await state(page), 'paused', 'state after Pause')
  const ticks = await page.eval('dev.runtime.stats.ticks')
  const canvasHash = await page.eval('dev.canvasHash()')
  const cli = cliShot('examples/hello.lantern', ticks)
  note(`hello.lantern paused at tick ${ticks}: canvas ${canvasHash}, CLI ${cli.hash} (${path.relative(ROOT, cli.file)})`)
  equal(canvasHash, cli.hash, `canvas pixels at tick ${ticks} against lantern run --shot ${ticks}`)

  // …and so does the screen itself: every game pixel of the scaled, on-screen canvas.
  const scale = css.width / 192
  const onScreen = readPNG(await shot(page, '02-hello-canvas', { selector: '#screen' }))
  equal([onScreen.width, onScreen.height], [192 * scale, 128 * scale], 'size of the canvas screenshot')
  let wrong = 0
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 192; x++) {
      for (const [dx, dy] of [[0, 0], [scale - 1, scale - 1], [scale >> 1, scale >> 1]]) {
        const o = ((y * scale + dy) * onScreen.width + x * scale + dx) * 4
        const e = (y * 192 + x) * 4
        if (onScreen.rgba[o] !== cli.rgba[e] || onScreen.rgba[o + 1] !== cli.rgba[e + 1] || onScreen.rgba[o + 2] !== cli.rgba[e + 2]) wrong++
      }
    }
  }
  equal(wrong, 0, `screen pixels that differ from the CLI's PNG (scale ${scale}, pixelated)`)
  note(`on screen at ${scale}×: all 24,576 game pixels match the CLI's PNG, corners and centre of every block`)
  await shot(page, '03-hello-paused')

  // --- stepping -----------------------------------------------------------------
  await page.click('#step-frame')
  equal(await page.eval('dev.runtime.stats.ticks'), ticks + 1, 'ticks after Step frame')
  equal(await page.eval('dev.canvasHash()'), cliShot('examples/hello.lantern', ticks + 1).hash, 'canvas after Step frame')
  const cyclesBefore = await page.eval('dev.runtime.machine.cpu.cycles')
  await page.click('#step-instr')
  equal(await page.eval('dev.runtime.machine.cpu.cycles'), cyclesBefore + 1, 'cycles after Step instruction')
  equal(await page.eval('[dev.runtime.state, dev.runtime.pauseReason]'), ['paused', 'step'], 'state after stepping')

  // --- breakpoints through machine.breakpoints ----------------------------------
  const update = await page.eval('dev.rom.debug.functions.find((f) => f.name === "update").addr')
  await page.eval((addr) => void dev.runtime.machine.breakpoints.add(addr), update)
  await page.click('#pause') // Resume
  await page.waitFor('dev.runtime.state === "paused" && dev.runtime.pauseReason === "breakpoint"', 3000)
  equal(await page.eval('dev.runtime.machine.cpu.pc'), update, 'pc at the breakpoint')
  const presented = await page.eval('dev.runtime.stats.presented')
  await page.click('#pause') // Resume: one frame, then the breakpoint again
  await page.waitFor('dev.runtime.state === "paused" && dev.runtime.pauseReason === "breakpoint"', 3000)
  equal(await page.eval('dev.runtime.stats.presented'), presented + 1, 'frames between two stops at the breakpoint')
  await shot(page, '04-breakpoint')
  await page.eval('dev.runtime.machine.breakpoints.clear()')
  await page.click('#pause')
  equal(await state(page), 'running', 'state after clearing the breakpoint and resuming')

  // --- sound reaches a running AudioContext ---------------------------------------
  await page.eval(() => {
    const audio = dev.runtime.audio
    const analyser = audio.context.createAnalyser()
    analyser.fftSize = 2048
    audio.output.connect(analyser)
    window.peak = 0
    const data = new Float32Array(analyser.fftSize)
    window.peakTimer = setInterval(() => {
      analyser.getFloatTimeDomainData(data)
      for (const v of data) window.peak = Math.max(window.peak, Math.abs(v))
    }, 30)
  })
  const chunksBefore = await page.eval('dev.runtime.audio.stats.chunks')
  await page.wait(1200)
  const audio = await page.eval(() => {
    clearInterval(window.peakTimer)
    const a = dev.runtime.audio
    return { state: a.context.state, rate: a.sampleRate, peak: window.peak, ...a.stats, now: a.context.currentTime }
  })
  note(`audio: context ${audio.state} at ${audio.rate} Hz, ${audio.chunks} chunks, ${(audio.lead * 1000).toFixed(0)} ms ahead, ${audio.resyncs} resyncs, ${audio.skipped} left out, peak level at the output ${audio.peak.toFixed(3)}`)
  equal(audio.state, 'running', 'AudioContext state after the click')
  check(audio.chunks - chunksBefore >= 30, `chunks keep coming (${audio.chunks - chunksBefore} in 1.2 s)`)
  check(audio.peak > 0.01, `samples reach the context's graph (peak ${audio.peak})`)
  check(audio.lead > 0.02 && audio.lead < 0.3, `the queue is about 80 ms ahead (${audio.lead})`)

  // Mute silences the graph and stops rendering.
  await page.click('#mute')
  equal(await page.eval('[dev.runtime.muted, dev.runtime.audio.output.gain.value]'), [true, 0], 'muted')
  const mutedChunks = await page.eval('dev.runtime.audio.stats.chunks')
  await page.wait(300)
  equal(await page.eval('dev.runtime.audio.stats.chunks'), mutedChunks, 'chunks while muted')
  await page.click('#mute')
  equal(await page.eval('[dev.runtime.muted, dev.runtime.audio.output.gain.value]'), [false, 1], 'unmuted')

  // --- keys -----------------------------------------------------------------------
  await page.click('#cart-btn-pads')
  equal(await state(page), 'off', 'loading a cart switches the console off')
  await page.click('#power-on')
  await page.waitFor('dev.runtime.stats.ticks > 2')
  equal(await page.eval('dev.runtime.buttons'), 0, 'no buttons held')
  const scrollBefore = await page.eval('window.scrollY')
  // `buttons` is live; BTN0 (0x7150) is what the machine latched on its last tick.
  const latched = (bits) => page.waitFor(`dev.runtime.machine.ram[0x7150] === ${bits}`, 3000)
  await page.keyDown('ArrowRight')
  equal(await page.eval('dev.runtime.buttons'), 2, 'RIGHT')
  await latched(2)
  await page.keyDown('z')
  equal(await page.eval('dev.runtime.buttons'), 18, 'RIGHT + A')
  await latched(18)
  await page.keyDown(' ')
  await page.keyDown('ArrowDown')
  equal(await page.eval('dev.runtime.buttons'), 2 | 8 | 16, 'RIGHT + DOWN + A (Z and Space are both A)')
  await latched(2 | 8 | 16)
  await page.frames(2)
  await shot(page, '05-keys-held')
  equal(await page.eval('window.scrollY'), scrollBefore, 'arrow keys and Space must not scroll the page')
  await page.keyUp('z')
  await page.frames(2)
  equal(await page.eval('dev.runtime.buttons'), 2 | 8 | 16, 'Space still holds A after Z is released')
  await page.keyUp(' ')
  await page.keyUp('ArrowRight')
  await page.keyUp('ArrowDown')
  equal(await page.eval('dev.runtime.buttons'), 0, 'everything released')
  await latched(0)
  for (const [key, bit] of [['a', 1], ['d', 2], ['w', 4], ['s', 8], ['k', 16], ['x', 32], ['l', 32], ['Enter', 64], ['ArrowLeft', 1], ['ArrowUp', 4]]) {
    await page.keyDown(key)
    equal(await page.eval('dev.runtime.buttons'), bit, `button bits while ${key} is held`)
    await page.keyUp(key)
    equal(await page.eval('dev.runtime.buttons'), 0, `button bits after ${key} is released`)
  }
  await page.keyDown('Enter')
  await latched(64)
  await page.keyUp('Enter')
  await latched(0)
  const traced = await page.eval('dev.events.filter((e) => e[0] === "trace").map((e) => Number(e[1]))')
  check(traced.includes(2) && traced.includes(18) && traced.includes(26) && traced.includes(64), `the cart saw the buttons change (traces: ${traced.join(' ')})`)
  note(`keys: the pads cart traced BTN0 = ${traced.join(' ')}`)

  // Keys only count while the console has focus, and focus loss releases them.
  await page.keyDown('ArrowLeft')
  equal(await page.eval('dev.runtime.buttons'), 1, 'LEFT held')
  await page.eval('document.querySelector("#mute").focus()')
  equal(await page.eval('dev.runtime.buttons'), 0, 'buttons after the screen lost focus')
  await page.keyUp('ArrowLeft')
  await page.keyDown('x')
  equal(await page.eval('dev.runtime.buttons'), 0, 'a key pressed while a toolbar button has focus')
  await page.keyUp('x')
  await page.click('#screen')
  equal(await page.eval('document.activeElement.id'), 'screen', 'clicking the screen focuses it')
  await shot(page, '06-pads-focused')

  // --- the tab is hidden: the console pauses itself, and comes back ----------------
  await page.eval(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  equal(await page.eval('[dev.runtime.state, dev.runtime.pauseReason]'), ['paused', 'hidden'], 'state while the tab is hidden')
  const hiddenTicks = await page.eval('dev.runtime.stats.ticks')
  await page.wait(400)
  equal(await page.eval('dev.runtime.stats.ticks'), hiddenTicks, 'ticks while hidden')
  await page.eval(() => {
    delete document.visibilityState
    document.dispatchEvent(new Event('visibilitychange'))
  })
  equal(await state(page), 'running', 'state when the tab is visible again')
  await page.waitFor(`dev.runtime.stats.ticks > ${hiddenTicks + 5}`)
  equal(await page.eval('dev.runtime.stats.dropped'), 0, 'no catch-up burst after being hidden')

  // --- a faulting cart raises 'fault' ----------------------------------------------
  await page.click('#cart-btn-fault')
  await page.eval('dev.events.length = 0')
  await page.click('#power-on')
  await page.waitFor('dev.runtime.stats.ticks > 20')
  await shot(page, '07-fault-countdown')
  await page.waitFor('dev.runtime.state === "fault"', 8000)
  const events = await page.eval('dev.events')
  const faults = events.filter((e) => e[0] === 'fault')
  equal(faults.length, 1, 'fault events')
  equal(faults[0][1].name, 'DIV_ZERO', 'fault name')
  check(/division by zero at pc 0x/.test(faults[0][1].message), `fault message: ${faults[0][1].message}`)
  equal(events.at(-2), ['state', { state: 'fault', previous: 'running', reason: null }], 'the state event comes just before the fault event')
  const faultText = await page.text('#fault-screen')
  check(/DIV_ZERO/.test(faultText) && /left = 100 \/ zero/.test(faultText), `the fault screen names the fault and the source line: ${faultText}`)
  note(`fault: ${faults[0][1].name}: ${faults[0][1].message}`)
  const faultTicks = await page.eval('dev.runtime.stats.ticks')
  await page.wait(200)
  equal(await page.eval('dev.runtime.stats.ticks'), faultTicks, 'ticks after the fault')
  await shot(page, '08-fault')
  await page.click('#reset')
  equal(await state(page), 'running', 'Reset after a fault runs the cart again')
  check(await page.eval('document.querySelector("#fault-screen").hidden'), 'the fault screen goes away')

  // --- SAVE bytes persist under lantern.save.<saveKey> -------------------------------
  await page.click('#cart-btn-counter')
  await page.click('#power-on')
  await page.waitFor('dev.runtime.stats.ticks > 2')
  for (let i = 1; i <= 3; i++) {
    await page.keyDown('z')
    await page.waitFor(`dev.runtime.machine.ram[0x7190] === ${i}`, 3000)
    await page.keyUp('z')
    await page.waitFor('dev.runtime.machine.ram[0x7150] === 0', 3000)
  }
  await page.waitFor('localStorage.getItem("lantern.save.dev-counter") !== null && localStorage.getItem("lantern.save.dev-counter").startsWith(\'"03000000\')', 3000)
  note(`save: localStorage["lantern.save.dev-counter"] = ${(await page.eval('localStorage.getItem("lantern.save.dev-counter")')).slice(0, 20)}… after three presses of A`)
  await page.reload()
  await page.waitFor('window.dev && window.dev.ready', 15000)
  await page.click('#cart-btn-counter')
  equal(await page.eval('dev.runtime.machine.ram[0x7190]'), 3, 'SAVE slot 0 restored by load() after a reload')
  await page.click('#power-on')
  await page.waitFor('dev.runtime.stats.presented > 2')
  await page.click('#pause')
  const withSave = new Uint8Array(64)
  withSave[0] = 3
  const counterText = await page.eval('dev.carts.counter')
  const counterTicks = await page.eval('dev.runtime.stats.ticks')
  const expected = runCart(counterText, { ticks: counterTicks, save: withSave, shots: [counterTicks] }).shots.get(counterTicks)
  equal(await page.eval('dev.canvasHash()'), frameHash(expected.front, expected.palette), 'the cart shows the restored count')
  await shot(page, '09-save-restored')

  // A page whose localStorage throws still runs, and still saves for the session.
  await page.eval(() => {
    const boom = () => { throw new DOMException('denied', 'SecurityError') }
    Storage.prototype.setItem = boom
    Storage.prototype.getItem = boom
    Storage.prototype.removeItem = boom
  })
  await page.click('#pause')
  await page.click('#screen')
  await page.key('z') // a tap far shorter than a tick: the console must not lose it
  await page.waitFor('dev.runtime.machine.ram[0x7190] === 4', 3000)
  await page.click('#stop')
  await page.click('#cart-btn-counter')
  equal(await page.eval('dev.runtime.machine.ram[0x7190]'), 4, 'with a throwing localStorage the save is still there for the next load')
  equal(await state(page), 'off', 'state with a throwing localStorage')

  // --- posters ----------------------------------------------------------------------
  await page.reload()
  await page.waitFor('window.dev && window.dev.ready', 15000)
  for (const name of ['hello', 'heavy']) {
    await page.click(`#cart-btn-${name}`)
    const poster = await page.eval('dev.poster(120)')
    const text = await page.eval((n) => dev.carts[n], name)
    const frame = runCart(text, { ticks: 120, shots: [120] }).shots.get(120)
    equal(poster.hash, frameHash(frame.front, frame.palette), `${name}: renderPosterAsync(rom, { tick: 120 }) against the headless host`)
    note(`poster of ${name} at tick 120: ${poster.hash}, ${poster.ms.toFixed(0)} ms in the page`)
  }
  await shot(page, '10-poster')

  // --- the heavy cart at full speed ----------------------------------------------------
  const heavyText = await page.eval('dev.carts.heavy')
  check(buildCart(heavyText).ok, 'the heavy cart builds in Node too')
  await page.click('#power-on')
  await page.wait(4000)
  const heavy = await page.eval('({ ...dev.runtime.stats, audio: { ...dev.runtime.audio.stats }, state: dev.runtime.state })')
  note(`heavy cart, 4 s live: ${heavy.ticks} ticks, ${heavy.presented} frames, ${heavy.fps} fps, ${heavy.lagTicks} lag ticks, ${heavy.dropped} dropped; ` +
    `peak ${heavy.peakCycles} cycles; whole tick (CPU + sound) ${heavy.tickMs.toFixed(2)} ms smoothed, ${heavy.peakTickMs.toFixed(2)} ms peak; ` +
    `audio ${heavy.audio.chunks} chunks, ${heavy.audio.resyncs} resyncs, ${heavy.audio.skipped} left out`)
  equal(heavy.state, 'running', 'the heavy cart keeps running')
  check(heavy.peakCycles > 450000 && heavy.peakCycles <= 500000, `the heavy cart uses most of the budget (${heavy.peakCycles})`)
  check(heavy.lagTicks <= 2, `the heavy cart presents a frame every tick but its first (${heavy.lagTicks} lag ticks)`)
  check(heavy.presented > 60, `frames are presented (${heavy.presented} in 4 s)`)
  await shot(page, '11-heavy')
  await page.click('#stop')

  // --- how long one tick takes ------------------------------------------------------------
  const bench = await page.eval('dev.bench({ ticks: 600, warmup: 120 })')
  const ms = (s) => `mean ${s.mean.toFixed(2)}, median ${s.median.toFixed(2)}, p95 ${s.p95.toFixed(2)}, p99 ${s.p99.toFixed(2)}, max ${s.max.toFixed(2)} ms`
  note(`bench (${bench.ticks} ticks, ${Math.round(bench.cycles.mean)} cycles per tick = ${((bench.cycles.mean / 500000) * 100).toFixed(1)}% of the budget, ${bench.presented} frames):`)
  note(`  back to back — machine.tick: ${ms(bench.cpuMs)}`)
  note(`  back to back — apu.render of 800 samples: ${ms(bench.soundMs)}`)
  note(`  back to back — frame → RGBA → putImageData: ${ms(bench.videoMs)}`)
  note(`  one per animation frame — machine.tick: ${ms(bench.pacedCpuMs)}`)
  note(`  one per animation frame — whole tick (CPU + sound + screen): ${ms(bench.pacedMs)}`)
  note(`  performance.now() steps by ${bench.timerResolutionMs.toFixed(3)} ms here; ${bench.userAgent}`)
  equal(bench.presented, bench.ticks, 'every measured tick presented a frame')
  check(bench.pacedMs.median < 1000 / 60, `a whole tick fits in a frame (median ${bench.pacedMs.median} ms)`)
  fs.writeFileSync(path.join(OUT, 'bench.json'), JSON.stringify(bench, null, 2) + '\n')
  await shot(page, '12-bench', { fullPage: true })

  report('console')
}
