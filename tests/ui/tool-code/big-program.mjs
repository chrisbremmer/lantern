// A valid Wick program of about `lines` lines, for timing the editor (no randomness).

export function bigProgram(lines = 3000) {
  const out = ['// A long program for timing the Code tool', 'var total = 0', '']
  let i = 0
  while (out.length < lines - 6) {
    out.push(`fn step${i}(a: int) -> int {`, `  let b = a * ${(i % 7) + 2} + ${i}  // step ${i}`, '  if b > 1000 { b -= 1000 }', '  return b', '}', '')
    i++
  }
  out.push('fn update() {', '  total = step0(total)', '}', 'fn draw() {', '  clear(1)', '  print(total, 2, 2, 5)', '}')
  return out.join('\n')
}
