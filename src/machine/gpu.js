// STUB — replaced by the GPU implementer. Interface: docs/spec/07-interfaces.md §2.
export class Gpu {
  constructor(ram) { this.ram = ram }
  reset() {}
  clear() {} plot() {} point() { return 0 } line() {} rect() {} fill() {} ring() {} disc() {}
  sprite() {} tiles() {} tile() { return 0 } tileSet() {} flag() { return 0 } flagSet() {}
  print(text, x) { return x + 6 * String(text).length }
  camera() {} clip() {} remap() {} key() {} palette() {}
}
