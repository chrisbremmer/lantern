// Lantern instruction set, syscall table and fault table.
// NORMATIVE DATA — see docs/spec/01-machine.md and 05-syscalls.md.
// This file contains data only; it must stay isomorphic (Node + browser).

/** Operand types: 'i8' | 'u8' | 'i16' | 'u16' | 'i32' */
export const OPCODES = [
  { op: 0x00, name: 'HALT', operands: [] },
  { op: 0x01, name: 'NOP', operands: [] },
  { op: 0x02, name: 'PUSH8', operands: ['i8'] },
  { op: 0x03, name: 'PUSH16', operands: ['i16'] },
  { op: 0x04, name: 'PUSH32', operands: ['i32'] },
  { op: 0x05, name: 'DUP', operands: [] },
  { op: 0x06, name: 'DROP', operands: [] },
  { op: 0x07, name: 'SWAP', operands: [] },
  { op: 0x08, name: 'OVER', operands: [] },
  { op: 0x09, name: 'LOAD', operands: ['u8'] },
  { op: 0x0a, name: 'STORE', operands: ['u8'] },
  { op: 0x0b, name: 'LDG8', operands: ['u16'] },
  { op: 0x0c, name: 'LDG32', operands: ['u16'] },
  { op: 0x0d, name: 'STG8', operands: ['u16'] },
  { op: 0x0e, name: 'STG32', operands: ['u16'] },
  { op: 0x0f, name: 'LD8', operands: [] },
  { op: 0x10, name: 'LD32', operands: [] },
  { op: 0x11, name: 'ST8', operands: [] },
  { op: 0x12, name: 'ST32', operands: [] },
  { op: 0x13, name: 'ADD', operands: [] },
  { op: 0x14, name: 'SUB', operands: [] },
  { op: 0x15, name: 'MUL', operands: [] },
  { op: 0x16, name: 'DIV', operands: [] },
  { op: 0x17, name: 'MOD', operands: [] },
  { op: 0x18, name: 'NEG', operands: [] },
  { op: 0x19, name: 'MULF', operands: [] },
  { op: 0x1a, name: 'DIVF', operands: [] },
  { op: 0x1b, name: 'AND', operands: [] },
  { op: 0x1c, name: 'OR', operands: [] },
  { op: 0x1d, name: 'XOR', operands: [] },
  { op: 0x1e, name: 'NOT', operands: [] },
  { op: 0x1f, name: 'SHL', operands: [] },
  { op: 0x20, name: 'SHR', operands: [] },
  { op: 0x21, name: 'SAR', operands: [] },
  { op: 0x22, name: 'EQ', operands: [] },
  { op: 0x23, name: 'NE', operands: [] },
  { op: 0x24, name: 'LT', operands: [] },
  { op: 0x25, name: 'LE', operands: [] },
  { op: 0x26, name: 'GT', operands: [] },
  { op: 0x27, name: 'GE', operands: [] },
  { op: 0x28, name: 'LNOT', operands: [] },
  { op: 0x29, name: 'JMP', operands: ['u16'] },
  { op: 0x2a, name: 'JZ', operands: ['u16'] },
  { op: 0x2b, name: 'JNZ', operands: ['u16'] },
  { op: 0x2c, name: 'CALL', operands: ['u16', 'u8'] },
  { op: 0x2d, name: 'ENTER', operands: ['u8'] },
  { op: 0x2e, name: 'RET', operands: [] },
  { op: 0x2f, name: 'SYS', operands: ['u8'] },
  { op: 0x30, name: 'BOUND', operands: ['u16'] },
]

/** Mnemonic → opcode number, e.g. OP.ADD === 0x13 */
export const OP = Object.freeze(Object.fromEntries(OPCODES.map((o) => [o.name, o.op])))

/** Size in bytes of each operand type */
export const OPERAND_SIZE = Object.freeze({ i8: 1, u8: 1, i16: 2, u16: 2, i32: 4 })

// ---------------------------------------------------------------------------
// Syscalls
//
// params: [name, kind, default?]
//   kinds: 'int' | 'fix' | 'num' | 'coord' | 'bool' | 'str' | 'same'
// returns: 'void' | 'int' | 'fix' | 'bool' | 'same'
// surface/overload: programs call `surface`; the compiler picks the entry whose
//   `overload` matches the static type of the first argument.

const sys = (id, name, params, returns = 'void', extra = {}) => ({
  id,
  name,
  params: params.map(([pname, kind, def]) =>
    def === undefined ? { name: pname, kind } : { name: pname, kind, default: def }
  ),
  returns,
  ...extra,
})

export const SYSCALLS = [
  // graphics
  sys(0, 'clear', [['c', 'int', 0]]),
  sys(1, 'plot', [['x', 'coord'], ['y', 'coord'], ['c', 'int']]),
  sys(2, 'point', [['x', 'coord'], ['y', 'coord']], 'int'),
  sys(3, 'line', [['x0', 'coord'], ['y0', 'coord'], ['x1', 'coord'], ['y1', 'coord'], ['c', 'int']]),
  sys(4, 'rect', [['x', 'coord'], ['y', 'coord'], ['w', 'coord'], ['h', 'coord'], ['c', 'int']]),
  sys(5, 'fill', [['x', 'coord'], ['y', 'coord'], ['w', 'coord'], ['h', 'coord'], ['c', 'int']]),
  sys(6, 'ring', [['x', 'coord'], ['y', 'coord'], ['r', 'coord'], ['c', 'int']]),
  sys(7, 'disc', [['x', 'coord'], ['y', 'coord'], ['r', 'coord'], ['c', 'int']]),
  sys(8, 'sprite', [['n', 'int'], ['x', 'coord'], ['y', 'coord'], ['flip', 'int', 0], ['w', 'int', 1], ['h', 'int', 1]]),
  sys(9, 'tiles', [['mx', 'int'], ['my', 'int'], ['x', 'coord'], ['y', 'coord'], ['w', 'int'], ['h', 'int'], ['mask', 'int', 0]]),
  sys(10, 'tile', [['mx', 'int'], ['my', 'int']], 'int'),
  sys(11, 'tile_set', [['mx', 'int'], ['my', 'int'], ['t', 'int']]),
  sys(12, 'flag', [['n', 'int']], 'int'),
  sys(13, 'flag_set', [['n', 'int'], ['v', 'int']]),
  sys(14, 'print_str', [['v', 'str'], ['x', 'coord'], ['y', 'coord'], ['c', 'int']], 'int', { surface: 'print', overload: 'str' }),
  sys(15, 'print_int', [['v', 'int'], ['x', 'coord'], ['y', 'coord'], ['c', 'int']], 'int', { surface: 'print', overload: 'int' }),
  sys(16, 'print_fix', [['v', 'fix'], ['x', 'coord'], ['y', 'coord'], ['c', 'int']], 'int', { surface: 'print', overload: 'fix' }),
  sys(17, 'camera', [['x', 'coord', 0], ['y', 'coord', 0]]),
  sys(18, 'clip', [['x', 'int', 0], ['y', 'int', 0], ['w', 'int', 192], ['h', 'int', 128]]),
  sys(19, 'remap', [['from', 'int', -1], ['to', 'int', 0]]),
  sys(20, 'key', [['c', 'int', 0]]),
  sys(21, 'palette', [['i', 'int', -1], ['r', 'int', 0], ['g', 'int', 0], ['b', 'int', 0]]),
  // input
  sys(22, 'held', [['b', 'int'], ['p', 'int', 0]], 'bool'),
  sys(23, 'pressed', [['b', 'int'], ['p', 'int', 0]], 'bool'),
  sys(24, 'released', [['b', 'int'], ['p', 'int', 0]], 'bool'),
  // sound
  sys(25, 'play', [['pattern', 'int'], ['channel', 'int', -1]]),
  sys(26, 'music', [['song', 'int', -1]]),
  sys(27, 'silence', [['channel', 'int', -1]]),
  // math
  sys(28, 'sin', [['t', 'num']], 'fix'),
  sys(29, 'cos', [['t', 'num']], 'fix'),
  sys(30, 'atan2', [['dy', 'num'], ['dx', 'num']], 'fix'),
  sys(31, 'sqrt', [['x', 'num']], 'fix'),
  sys(32, 'abs', [['x', 'same']], 'same'),
  sys(33, 'min', [['a', 'same'], ['b', 'same']], 'same'),
  sys(34, 'max', [['a', 'same'], ['b', 'same']], 'same'),
  sys(35, 'clamp', [['x', 'same'], ['lo', 'same'], ['hi', 'same']], 'same'),
  sys(36, 'sgn', [['x', 'same']], 'int'),
  sys(37, 'floor', [['x', 'num']], 'int'),
  sys(38, 'ceil', [['x', 'num']], 'int'),
  sys(39, 'round', [['x', 'num']], 'int'),
  sys(40, 'rnd', [['n', 'int']], 'int'),
  sys(41, 'rndf', [], 'fix'),
  sys(42, 'srand', [['seed', 'int']]),
  sys(43, 'lerp', [['a', 'num'], ['b', 'num'], ['t', 'num']], 'fix'),
  // memory
  sys(44, 'peek', [['addr', 'int']], 'int'),
  sys(45, 'poke', [['addr', 'int'], ['v', 'int']]),
  sys(46, 'peek32', [['addr', 'int']], 'int'),
  sys(47, 'poke32', [['addr', 'int'], ['v', 'int']]),
  sys(48, 'memcpy', [['dst', 'int'], ['src', 'int'], ['n', 'int']]),
  sys(49, 'memset', [['dst', 'int'], ['v', 'int'], ['n', 'int']]),
  // system
  sys(50, 'frame', [], 'int'),
  sys(51, 'trace_int', [['v', 'int']], 'void', { surface: 'trace', overload: 'int' }),
  sys(52, 'trace_fix', [['v', 'fix']], 'void', { surface: 'trace', overload: 'fix' }),
  sys(53, 'trace_str', [['v', 'str']], 'void', { surface: 'trace', overload: 'str' }),
  sys(54, 'len', [['s', 'str']], 'int'),
  sys(55, 'char_at', [['s', 'str'], ['i', 'int']], 'int'),
  sys(56, 'save', [['slot', 'int'], ['v', 'int']]),
  sys(57, 'load', [['slot', 'int']], 'int'),
]

/** Syscall name → id, e.g. SYS.clear === 0, SYS.trace_int === 51 */
export const SYS = Object.freeze(Object.fromEntries(SYSCALLS.map((s) => [s.name, s.id])))

/** Compile-time intrinsics: inline code, no syscall id. */
export const INTRINSICS = [
  { name: 'int', doc: 'fix → floor, bool → 0/1, int → unchanged' },
  { name: 'fix', doc: 'int → fix, fix → unchanged' },
  { name: 'bits', doc: 'raw bits of a fix as an int' },
  { name: 'from_bits', doc: 'int raw bits → fix' },
]

/** Built-in constants available to every Wick program (all int). */
export const BUILTIN_CONSTS = Object.freeze({
  BTN_LEFT: 0,
  BTN_RIGHT: 1,
  BTN_UP: 2,
  BTN_DOWN: 3,
  BTN_A: 4,
  BTN_B: 5,
  BTN_START: 6,
  SCREEN_W: 192,
  SCREEN_H: 128,
})

export const FAULTS = Object.freeze({
  BAD_OPCODE: 1,
  STACK_OVERFLOW: 2,
  STACK_UNDERFLOW: 3,
  CALL_OVERFLOW: 4,
  DIV_ZERO: 5,
  BOUNDS: 6,
  BAD_PC: 7,
  BAD_SYSCALL: 8,
})

/** Fault code → name */
export const FAULT_NAMES = Object.freeze(
  Object.fromEntries(Object.entries(FAULTS).map(([name, code]) => [code, name]))
)

export const CYCLES_PER_TICK = 500_000
export const STACK_CELLS = 4096
export const CALL_DEPTH = 256
export const TRACE_LIMIT = 10_000
export const NO_ENTRY = 0xffff
