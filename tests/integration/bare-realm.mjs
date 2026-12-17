// Run by isomorphic.test.js in a child process. Removes everything Node adds to the
// global object, then loads the isomorphic core and runs a cart on it. Prints one JSON
// line. Nothing is imported statically, so the removal comes first.
const { readFileSync } = await import('node:fs')
const text = readFileSync(new URL('../../examples/hello.lantern', import.meta.url), 'utf8')
const print = console.log.bind(console)
const strip = process.argv[2] === 'strip'

const removed = []
if (strip) {
  for (const name of ['process', 'Buffer', 'global', 'require', 'module', 'exports', 'setImmediate', 'clearImmediate', '__dirname', '__filename']) {
    if (name in globalThis) {
      delete globalThis[name]
      removed.push(name)
    }
  }
}

const { buildCart } = await import('../../src/cart/build.js')
const { parseCart, serializeCart } = await import('../../src/cart/text.js')
const { encodeRom, decodeRom } = await import('../../src/cart/rom.js')
const { Machine } = await import('../../src/machine/machine.js')
const { assemble, disassemble } = await import('../../src/asm/assembler.js')
const { compile } = await import('../../src/wick/compile.js')

const hash = (bytes) => {
  let h = 0x811c9dc5
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0
  return h
}

const built = buildCart(serializeCart(parseCart(text).cart))
const file = encodeRom(built.rom)
const m = new Machine({ seed: 7 })
m.load(decodeRom(file))
const samples = new Float32Array(735)
let energy = 0
for (let tick = 0; tick < 90; tick++) {
  m.tick(tick >= 30 && tick < 40 ? 16 : 0, 0)
  m.apu.render(samples, 44100)
  for (const v of samples) energy += v * v
}
const bad = compile('fn init() { x = 1 }')
const listing = disassemble(assemble('PUSH8 1\nSYS trace_int\nDROP\nPUSH8 0\nRET').code)

print(
  JSON.stringify({
    removed,
    process: typeof globalThis.process,
    buffer: typeof globalThis.Buffer,
    ok: built.ok,
    state: m.state,
    fault: m.fault,
    rom: hash(file),
    front: hash(m.front),
    ram: hash(m.ram),
    sound: energy > 1,
    diagnostic: bad.ok ? null : bad.errors[0].code,
    listing: listing.map((i) => i.text),
  })
)
