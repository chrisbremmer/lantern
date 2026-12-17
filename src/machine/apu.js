// STUB — replaced by the APU implementer. Interface: docs/spec/07-interfaces.md §3.
export class Apu {
  constructor(ram) { this.ram = ram; this.voices = [] }
  reset() {} tick() {} play() {} music() {} silence() {}
  render(out) { out.fill(0) }
}
