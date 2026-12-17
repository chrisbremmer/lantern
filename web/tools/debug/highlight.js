// A small Wick colouriser for the debugger's read-only source view (04-wick.md §1):
// keywords, numbers, strings and characters, comments (block comments may span lines).
// No DOM.

const KEYWORDS = new Set('const var struct fn let if else while loop for in step break continue return true false nil int fix bool byte str ref'.split(' '))
const TYPES = new Set(['int', 'fix', 'bool', 'byte', 'str', 'ref'])

/**
 * @typedef {{ text: string, kind: '' | 'kw' | 'type' | 'num' | 'str' | 'com' | 'fn' }} Segment
 */

/**
 * Split each line into coloured segments.
 * @param {string[]} lines
 * @returns {Segment[][]}
 */
export function highlightLines(lines) {
  let inBlock = false
  return lines.map((line) => {
    /** @type {Segment[]} */
    const out = []
    const push = (text, kind) => {
      if (text === '') return
      const last = out[out.length - 1]
      if (last && last.kind === kind) last.text += text
      else out.push({ text, kind })
    }
    let i = 0
    while (i < line.length) {
      if (inBlock) {
        const end = line.indexOf('*/', i)
        if (end < 0) {
          push(line.slice(i), 'com')
          i = line.length
        } else {
          push(line.slice(i, end + 2), 'com')
          i = end + 2
          inBlock = false
        }
        continue
      }
      const rest = line.slice(i)
      let m
      if (rest.startsWith('//')) {
        push(rest, 'com')
        break
      }
      if (rest.startsWith('/*')) {
        inBlock = true
        push('/*', 'com')
        i += 2
        continue
      }
      if ((m = /^"(?:[^"\\]|\\.)*"?/.exec(rest)) || (m = /^'(?:[^'\\]|\\.)*'?/.exec(rest))) {
        push(m[0], 'str')
        i += m[0].length
        continue
      }
      if ((m = /^(?:0x[0-9A-Fa-f_]+|0b[01_]+|\d[\d_]*(?:\.\d+)?)/.exec(rest))) {
        push(m[0], 'num')
        i += m[0].length
        continue
      }
      if ((m = /^[A-Za-z_]\w*/.exec(rest))) {
        const word = m[0]
        const after = rest.slice(word.length)
        push(word, TYPES.has(word) ? 'type' : KEYWORDS.has(word) ? 'kw' : /^\s*\(/.test(after) ? 'fn' : '')
        i += word.length
        continue
      }
      push(line[i], '')
      i++
    }
    return out
  })
}
