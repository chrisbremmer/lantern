// Search over the whole manual. No DOM.
//
// Every section of every page is one document: its heading, its words, and the route
// that opens it. A query is split into words; a section matches when it has every
// word (as a whole word or as the start of one), and matches in headings and built-in
// names count for more than matches in running text.

/**
 * @typedef {object} SearchDoc
 * @property {string} route      the argument of #manual-…
 * @property {string} pageTitle
 * @property {string} title      the section's heading (the page's title for its opening)
 * @property {'page' | 'section' | 'entry'} kind
 * @property {string} text
 * @property {string} lowerTitle
 * @property {string} lowerText
 * @property {string[]} titleWords
 * @property {Map<string, number>} words   word → how often it is in the text
 *
 * @typedef {{ text: string, hit: boolean }} SnippetPart
 *
 * @typedef {object} SearchResult
 * @property {string} route
 * @property {string} pageTitle
 * @property {string} title
 * @property {'page' | 'section' | 'entry'} kind
 * @property {number} score
 * @property {SnippetPart[]} snippet  a piece of the section's text around the first match
 */

const WORD = /[a-z0-9_]+/g

/**
 * The words of a text, lower-cased. `tile_set` stays one word and is also split, so
 * that both "tile_set" and "tile" find it.
 * @param {string} text
 * @returns {string[]}
 */
export function wordsOf(text) {
  const words = []
  for (const word of text.toLowerCase().match(WORD) ?? []) {
    words.push(word)
    if (word.includes('_')) words.push(...word.split('_').filter(Boolean))
  }
  return words
}

/**
 * Index a manual built by book.js.
 * @param {{ pages: { id: string, title: string, sections: { route: string, level: number, title: string, text: string, entry?: string }[] }[] }} manual
 * @returns {SearchDoc[]}
 */
export function buildIndex(manual) {
  /** @type {SearchDoc[]} */
  const docs = []
  for (const page of manual.pages) {
    for (const section of page.sections) {
      const words = new Map()
      for (const word of wordsOf(section.text)) words.set(word, (words.get(word) ?? 0) + 1)
      docs.push({
        route: section.route,
        pageTitle: page.title,
        title: section.title,
        kind: section.entry ? 'entry' : section.level === 1 ? 'page' : 'section',
        text: section.text,
        lowerTitle: section.title.toLowerCase(),
        lowerText: section.text.toLowerCase(),
        titleWords: wordsOf(section.title),
        words,
      })
    }
  }
  return docs
}

/** How well one query word matches one document; 0 when it does not. */
function scoreWord(doc, word) {
  let score = 0
  if (doc.titleWords.includes(word)) score += doc.kind === 'entry' && doc.lowerTitle === word ? 40 : 12
  else if (doc.titleWords.some((w) => w.startsWith(word))) score += 7
  else if (word.length >= 3 && doc.lowerTitle.includes(word)) score += 4

  const exact = doc.words.get(word)
  if (exact) score += 2 + Math.min(exact, 6) * 0.5
  else if (word.length >= 2) {
    let prefix = 0
    for (const [w, count] of doc.words) if (w.startsWith(word)) prefix += count
    if (prefix > 0) score += 1 + Math.min(prefix, 6) * 0.25
  }
  return score
}

/**
 * Search the index.
 * @param {SearchDoc[]} index
 * @param {string} query
 * @param {number} [limit] most results to return (default 24)
 * @returns {SearchResult[]} best first; empty for an empty query
 */
export function search(index, query, limit = 24) {
  const words = [...new Set(wordsOf(query))]
  if (words.length === 0) return []
  // "tile_set" also yields "tile" and "set"; only the words as typed must all match.
  const typed = new Set(query.toLowerCase().match(WORD) ?? [])
  const results = []
  for (const doc of index) {
    let total = 0
    let matched = true
    for (const word of words) {
      const score = scoreWord(doc, word)
      if (score === 0 && typed.has(word)) {
        matched = false
        break
      }
      total += score
    }
    if (!matched || total === 0) continue
    if (doc.kind === 'page') total += 1.5
    results.push({ route: doc.route, pageTitle: doc.pageTitle, title: doc.title, kind: doc.kind, score: total, snippet: snippetOf(doc, [...typed]) })
  }
  results.sort((a, b) => b.score - a.score || a.title.length - b.title.length || a.route.localeCompare(b.route))
  return results.slice(0, limit)
}

/**
 * A piece of the document's text around the first place a query word occurs, split
 * into parts so the matches can be marked.
 * @param {{ text: string, lowerText: string }} doc
 * @param {string[]} words lower-case
 * @param {number} [length] about how many characters to show
 * @returns {SnippetPart[]}
 */
export function snippetOf(doc, words, length = 110) {
  const flat = doc.text.replace(/\s+/g, ' ').trim()
  const lower = flat.toLowerCase()
  let first = -1
  for (const word of words) {
    const at = wordStart(lower, word)
    if (at >= 0 && (first < 0 || at < first)) first = at
  }
  let start = Math.max(0, (first < 0 ? 0 : first) - 30)
  if (start > 0) {
    const space = flat.indexOf(' ', start)
    if (space >= 0 && space < start + 16) start = space + 1
  }
  let end = Math.min(flat.length, start + length)
  if (end < flat.length) {
    const space = flat.lastIndexOf(' ', end)
    if (space > start + length / 2) end = space
  }
  const piece = flat.slice(start, end)
  const pieceLower = piece.toLowerCase()

  // Mark every occurrence of a query word that starts a word.
  /** @type {[number, number][]} */
  const hits = []
  for (const word of words) {
    let from = 0
    for (;;) {
      const at = wordStart(pieceLower, word, from)
      if (at < 0) break
      hits.push([at, at + word.length])
      from = at + word.length
    }
  }
  hits.sort((a, b) => a[0] - b[0])
  /** @type {SnippetPart[]} */
  const parts = []
  let at = 0
  if (start > 0) parts.push({ text: '… ', hit: false })
  for (const [from, to] of hits) {
    if (from < at) continue
    if (from > at) parts.push({ text: piece.slice(at, from), hit: false })
    parts.push({ text: piece.slice(from, to), hit: true })
    at = to
  }
  if (at < piece.length) parts.push({ text: piece.slice(at), hit: false })
  if (end < flat.length) parts.push({ text: ' …', hit: false })
  return parts
}

/** Index of `word` in `text` where it begins a word; −1 if nowhere. */
function wordStart(text, word, from = 0) {
  let at = text.indexOf(word, from)
  while (at >= 0) {
    if (at === 0 || !/[a-z0-9]/.test(text[at - 1])) return at
    at = text.indexOf(word, at + 1)
  }
  return -1
}
