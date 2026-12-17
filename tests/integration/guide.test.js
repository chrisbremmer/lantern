// Every code block in docs/gamedev-guide.md must be right:
//   ```wick              compiles (a block with no top-level declaration is compiled
//                        as the body of a function)
//   ```wick fails E_X    does not compile, and fails with E_X
//   ```lantern           parses and builds as a cart (a header is added when the block
//                        starts with a section line)
//   ```input             is a valid input script
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { compile } from '../../src/wick/compile.js'
import { buildCart } from '../../src/cart/build.js'
import { parseInputScript } from '../../src/host/input.js'

const GUIDE = fileURLToPath(new URL('../../docs/gamedev-guide.md', import.meta.url))
const text = readFileSync(GUIDE, 'utf8')

/** The fenced blocks of a Markdown text: { info, body, line }. Fences may be indented. */
export function codeBlocks(markdown) {
  const blocks = []
  const lines = markdown.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const open = /^(\s*)```(\S.*)?$/.exec(lines[i])
    if (!open) continue
    const indent = open[1].length
    const body = []
    let j = i + 1
    while (j < lines.length && !/^\s*```\s*$/.test(lines[j])) {
      body.push(lines[j].slice(Math.min(indent, lines[j].length - lines[j].trimStart().length)))
      j++
    }
    blocks.push({ info: (open[2] ?? '').trim(), body: body.join('\n'), line: i + 1 })
    i = j
  }
  return blocks
}

const TOP_LEVEL = /^(const|var|struct|fn)\s/m
const asProgram = (body) => (TOP_LEVEL.test(body) ? body : `fn snippet() {\n${body}\n}\n`)
const describe = (r) => r.errors.map((e) => `  ${e.line}:${e.col} ${e.code} ${e.message}`).join('\n')

const blocks = codeBlocks(text)

test('the guide has code blocks of every kind', () => {
  const kinds = new Set(blocks.map((b) => b.info.split(/\s+/)[0]))
  for (const k of ['wick', 'lantern', 'input']) assert.ok(kinds.has(k), `no \`\`\`${k} block found`)
  assert.ok(blocks.filter((b) => b.info === 'wick').length >= 15)
  assert.ok(blocks.some((b) => b.info.startsWith('wick fails')))
})

for (const b of blocks) {
  const [kind, verb, code] = b.info.split(/\s+/)
  if (kind === 'wick' && verb === undefined) {
    test(`guide line ${b.line}: wick snippet compiles`, () => {
      const r = compile(asProgram(b.body))
      assert.ok(r.ok, `does not compile:\n${r.ok ? '' : describe(r)}\n---\n${b.body}`)
    })
  } else if (kind === 'wick' && verb === 'fails') {
    test(`guide line ${b.line}: wick snippet fails with ${code}`, () => {
      const r = compile(asProgram(b.body))
      assert.equal(r.ok, false, `expected ${code} but it compiled:\n${b.body}`)
      assert.ok(r.errors.some((e) => e.code === code), `expected ${code}, got:\n${describe(r)}`)
    })
  } else if (kind === 'lantern') {
    test(`guide line ${b.line}: cart text builds`, () => {
      const cart = b.body.startsWith('lantern cart v1') ? b.body : `lantern cart v1\ntitle: snippet\n\n${b.body}\n`
      const r = buildCart(cart)
      assert.ok(r.ok, `does not build:\n${r.ok ? '' : r.errors.map((e) => `  ${e.line}: ${e.code} ${e.message}`).join('\n')}`)
      assert.deepEqual(r.warnings.filter((w) => w.code !== 'W_UNUSED').map((w) => w.message), [])
    })
  } else if (kind === 'input') {
    test(`guide line ${b.line}: input script parses`, () => {
      assert.doesNotThrow(() => parseInputScript(b.body))
    })
  }
}
