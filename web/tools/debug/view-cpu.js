// The register strip (pc, sp, fp, call depth, cycles this frame) and the per-frame CPU
// graph: cycles used out of the 500,000 a tick allows.

import { h } from '../../lib/ui.js'
import { CYCLES_PER_TICK } from '../../../src/spec/isa.js'
import { hex4 } from './types.js'

const BAR = 3 // CSS px per frame (2 px bar, 1 px gap)

/**
 * @param {any} session
 */
export function cpuStrip(session) {
  const reg = (name, title) => {
    const value = h('span.debug-reg__value', null, '–')
    const el = h('span.debug-reg', { title }, h('span.debug-reg__name', null, name), value)
    return { el, value }
  }
  const pc = reg('PC', 'Program counter: the address of the next instruction')
  const sp = reg('SP', 'Stack pointer: cells in use on the data stack')
  const fp = reg('FP', 'Frame pointer: the first cell of the current function')
  const depth = reg('Depth', 'Functions on the call stack, the running entry included')
  const cycles = reg('Cycles', 'Cycles used so far this frame (while running: by the last frame), of 500,000')
  const canvas = h('canvas.debug-cpu__graph', { role: 'img', 'aria-label': 'CPU use per frame' })
  const readout = h('span.debug-cpu__readout')
  const graphBox = h('div.debug-cpu', { title: 'Cycles used per frame (the line is the 500,000 budget)' }, canvas, readout)
  const el = h('div.debug-strip', { role: 'group', 'aria-label': 'CPU registers' }, pc.el, sp.el, fp.el, depth.el, cycles.el, graphBox)
  let colors = null
  let size = { w: 0, h: 0, ratio: 1 }

  const observer = new ResizeObserver(() => {
    size = { w: 0, h: 0, ratio: 1 }
    drawGraph()
  })
  observer.observe(graphBox)

  function set(r, text) {
    if (r.value.textContent !== text) r.value.textContent = text
  }

  function refresh() {
    const m = session.machine
    const live = m.rom !== null && session.runtime.state !== 'off'
    if (!live) {
      for (const r of [pc, sp, fp, depth, cycles]) set(r, '–')
    } else {
      const cpu = m.cpu
      set(pc, hex4(cpu.pc))
      set(sp, String(cpu.sp))
      set(fp, String(cpu.fp))
      set(depth, String(session.inspectable() && session.frames.length ? session.frames.length : cpu.callDepth + 1))
      const used = session.runtime.state === 'running' ? session.cpuHistory.last() : session.frameCycles()
      set(cycles, Math.round(used).toLocaleString('en-US'))
    }
    drawGraph()
  }

  function drawGraph() {
    const ring = session.cpuHistory
    const box = canvas.getBoundingClientRect()
    if (box.width === 0) return
    const ratio = window.devicePixelRatio || 1
    if (size.w !== box.width || size.h !== box.height || size.ratio !== ratio) {
      size = { w: box.width, h: box.height, ratio }
      canvas.width = Math.round(box.width * ratio)
      canvas.height = Math.round(box.height * ratio)
    }
    if (!colors) {
      const style = getComputedStyle(el)
      colors = {
        ok: style.getPropertyValue('--accent').trim(),
        warn: style.getPropertyValue('--warn').trim(),
        danger: style.getPropertyValue('--danger').trim(),
        line: style.getPropertyValue('--line').trim(),
        dim: style.getPropertyValue('--text-faint').trim(),
      }
    }
    const ctx = canvas.getContext('2d')
    const W = canvas.width
    const H = canvas.height
    ctx.clearRect(0, 0, W, H)
    const top = Math.round(2 * ratio)
    const usable = H - top
    ctx.fillStyle = colors.line
    ctx.fillRect(0, top - Math.round(ratio), W, Math.round(ratio))
    const bar = Math.max(1, Math.round((BAR - 1) * ratio))
    const step = Math.round(BAR * ratio)
    const n = Math.min(ring.length, Math.floor(W / step))
    for (let k = 0; k < n; k++) {
      const i = ring.length - n + k
      const v = ring.at(i)
      const f = Math.min(1, v / CYCLES_PER_TICK)
      const hgt = Math.max(Math.round(ratio), Math.round(f * usable))
      ctx.fillStyle = ring.flagAt(i) ? colors.danger : f > 0.9 ? colors.danger : f > 0.75 ? colors.warn : colors.ok
      ctx.fillRect(W - (n - k) * step, H - hgt, bar, hgt)
    }
    const text = cpuReadout(ring.length ? ring.last() : null)
    if (readout.textContent !== text) {
      readout.textContent = text
      canvas.setAttribute('aria-label', `CPU use per frame: ${text}`)
    }
  }

  return {
    el,
    refresh,
    destroy() {
      observer.disconnect()
    },
  }
}

/**
 * The graph's caption: the last frame's cycles out of the budget, with the share.
 * @param {number | null} cycles  null before the first frame
 */
export function cpuReadout(cycles) {
  if (cycles === null) return 'CPU per frame: no frames yet'
  const used = Math.max(0, Math.round(cycles))
  const pct = (used / CYCLES_PER_TICK) * 100
  const share = used > 0 && pct < 1 ? '<1%' : `${Math.round(pct)}%`
  return `${used.toLocaleString('en-US')} of ${CYCLES_PER_TICK.toLocaleString('en-US')} cycles · ${share}`
}
