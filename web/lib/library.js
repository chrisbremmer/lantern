// The game library: games/index.json and the carts it lists, fetched by relative
// URL, parsed, built and cached. Contract: docs/spec/08-web.md §2, §6, §7.
//
// One game that is missing or does not build never breaks the others: `game()`
// resolves to a result object for every slug and does not reject.
//
//   import { library } from './lib/library.js'
//   const entries = await library.index()              // [{ slug, file, title, author, desc, genre, poster, demo }]
//   const game = await library.game('glow-worm')
//   if (game.ok) runtime.load(game.rom)                // game.text and game.cart are there too
//   else show(game.message)                            // game.stage says what went wrong
//
// The picture on a library card comes from running `game.rom` to `game.entry.poster`
// on `game.entry.demo`: see web/lib/runtime/poster.js.
//
// No DOM. `fetch` is the only platform API used, and tests pass their own.

import { buildCart } from '../../src/cart/build.js'
import { normalizeEntry, isSlug } from './library/entry.js'

export { DEFAULT_POSTER_TICK, isSlug, slugFromFile, normalizeEntry } from './library/entry.js'

/** Where the library lives, relative to the page (index.html is at the repository root). */
export const GAMES_BASE = './games/'

/**
 * @typedef {import('./library/entry.js').LibraryEntry} LibraryEntry
 *
 * @typedef {object} GameLoaded
 * @property {true} ok
 * @property {string} slug
 * @property {LibraryEntry} entry
 * @property {string} text      the cart file as fetched
 * @property {object} cart      the parsed cart object — shared with the cache: do not change it
 *                              (Workspace.load copies it, so loading it there is fine)
 * @property {object} rom       the built ROM — shared with the cache: do not change it
 * @property {object[]} warnings  build diagnostics that are not errors
 *
 * @typedef {object} GameFailed
 * @property {false} ok
 * @property {string} slug
 * @property {LibraryEntry | null} entry  null when the slug is not in the index
 * @property {'index' | 'fetch' | 'cart' | 'compile'} stage
 *   'index': no such game, or the index itself could not be loaded;
 *   'fetch': the cart file could not be fetched;
 *   'cart': the file is not a valid cart; 'compile': its code has errors
 * @property {string} message   one sentence for a person
 * @property {object[]} errors  build diagnostics (stage 'cart' or 'compile'), else empty
 * @property {string} [text]    the cart file, when it was fetched — so the studio can open a broken game
 *
 * @typedef {GameLoaded | GameFailed} GameResult
 */

/** Thrown by `Library.index()` when games/index.json cannot be loaded or is not an index. */
export class LibraryError extends Error {
  constructor(message) {
    super(message)
    this.name = 'LibraryError'
  }
}

export class Library {
  #base
  #fetch
  #build
  /** @type {Promise<LibraryEntry[]> | null} */
  #index = null
  /** @type {string[]} */
  #indexProblems = []
  /** @type {Map<string, Promise<GameResult>>} */
  #games = new Map()
  /** @type {Map<string, GameResult>} */
  #settled = new Map()

  /**
   * @param {object} [opts]
   * @param {string} [opts.base]  URL of the games directory, relative to the page (default "./games/")
   * @param {(url: string) => Promise<{ ok: boolean, status?: number, text(): Promise<string> }>} [opts.fetch]
   *   default: the platform's `fetch`
   * @param {typeof buildCart} [opts.build]  default: buildCart
   */
  constructor(opts = {}) {
    const base = opts.base ?? GAMES_BASE
    this.#base = base.endsWith('/') ? base : base + '/'
    // Called as a plain function: the platform's fetch refuses any other `this`.
    this.#fetch = opts.fetch ?? ((url) => globalThis.fetch(url))
    this.#build = opts.build ?? buildCart
  }

  /** The URL a file in the games directory is fetched from. */
  url(file) {
    return this.#base + file
  }

  /**
   * The library index, in the order of the file (sorted by title). Fetched once and
   * cached; a failed load is not cached, so calling again retries.
   *
   * @returns {Promise<LibraryEntry[]>}
   * @throws {LibraryError} when the index cannot be fetched or is not a JSON list
   */
  index() {
    if (this.#index === null) {
      const loading = this.#loadIndex()
      this.#index = loading
      loading.catch(() => {
        if (this.#index === loading) this.#index = null
      })
    }
    return this.#index
  }

  /**
   * Entries of the index that were skipped because they are malformed, as sentences.
   * Filled in once `index()` has resolved.
   * @returns {string[]}
   */
  get indexProblems() {
    return this.#indexProblems.slice()
  }

  /**
   * The index entry for a slug, or null. Resolves to null (rather than rejecting)
   * when the index cannot be loaded.
   * @param {string} slug
   * @returns {Promise<LibraryEntry | null>}
   */
  async entry(slug) {
    try {
      const entries = await this.index()
      return entries.find((e) => e.slug === slug) ?? null
    } catch {
      return null
    }
  }

  /**
   * Fetch, parse and build one game. Never rejects: look at `ok`. Results are cached
   * (and concurrent calls share one load), except a failed fetch, which is retried on
   * the next call.
   *
   * @param {string} slug
   * @returns {Promise<GameResult>}
   */
  game(slug) {
    let loading = this.#games.get(slug)
    if (!loading) {
      loading = this.#loadGame(slug).then((result) => {
        if (!result.ok && (result.stage === 'fetch' || result.stage === 'index')) {
          this.#games.delete(slug)
        } else {
          this.#settled.set(slug, result)
        }
        return result
      })
      this.#games.set(slug, loading)
    }
    return loading
  }

  /**
   * The cached result for a slug, if `game(slug)` has already finished; else null.
   * @param {string} slug
   * @returns {GameResult | null}
   */
  peek(slug) {
    return this.#settled.get(slug) ?? null
  }

  /**
   * Load every game in the index, one after another. Each result stands alone: a
   * game that fails is reported in its place and the rest still load.
   * @returns {Promise<GameResult[]>}  in index order
   * @throws {LibraryError} only when the index itself cannot be loaded
   */
  async all() {
    const entries = await this.index()
    const results = []
    for (const entry of entries) results.push(await this.game(entry.slug))
    return results
  }

  /**
   * Drop cached games (one slug, or everything including the index), so the next
   * call fetches again.
   * @param {string} [slug]
   */
  forget(slug) {
    if (slug === undefined) {
      this.#index = null
      this.#indexProblems = []
      this.#games.clear()
      this.#settled.clear()
    } else {
      this.#games.delete(slug)
      this.#settled.delete(slug)
    }
  }

  // --- internals -----------------------------------------------------------

  /** @returns {Promise<LibraryEntry[]>} */
  async #loadIndex() {
    const url = this.url('index.json')
    let text
    try {
      text = await this.#fetchText(url)
    } catch (error) {
      throw new LibraryError(`The game library could not be loaded (${reason(error)}).`)
    }
    let rows
    try {
      rows = JSON.parse(text)
    } catch {
      throw new LibraryError(`The game library index (${url}) is not valid JSON; regenerate it with "node scripts/build-library.js".`)
    }
    if (!Array.isArray(rows)) {
      throw new LibraryError(`The game library index (${url}) should be a list of games; regenerate it with "node scripts/build-library.js".`)
    }
    const entries = []
    const problems = []
    const seen = new Set()
    for (const row of rows) {
      const { entry, problem } = normalizeEntry(row)
      if (entry === null) {
        problems.push(problem)
      } else if (seen.has(entry.slug)) {
        problems.push(`the slug "${entry.slug}" is listed twice; the second entry is ignored`)
      } else {
        seen.add(entry.slug)
        entries.push(entry)
      }
    }
    this.#indexProblems = problems
    return entries
  }

  /**
   * @param {string} slug
   * @returns {Promise<GameResult>}
   */
  async #loadGame(slug) {
    /** @returns {GameFailed} */
    const failed = (stage, entry, message, more = {}) => ({ ok: false, slug, entry, stage, message, errors: [], ...more })

    if (!isSlug(slug)) return failed('index', null, `"${String(slug)}" is not the name of a game.`)
    let entry
    try {
      const entries = await this.index()
      entry = entries.find((e) => e.slug === slug) ?? null
    } catch (error) {
      return failed('index', null, reason(error))
    }
    if (entry === null) return failed('index', null, `There is no game called "${slug}" in the library.`)

    let text
    try {
      text = await this.#fetchText(this.url(entry.file))
    } catch (error) {
      return failed('fetch', entry, `${entry.title} could not be loaded (${reason(error)}).`)
    }

    let built
    try {
      built = this.#build(text)
    } catch (error) {
      // buildCart promises not to throw; a broken promise must still not take the library down.
      return failed('cart', entry, `${entry.title} could not be built (${reason(error)}).`, { text })
    }
    if (!built.ok) {
      const errors = built.errors ?? []
      const stage = errors.some((e) => e.stage === 'compile') ? 'compile' : 'cart'
      return failed(stage, entry, `${entry.title} has ${describeErrors(errors, stage)}`, { errors, text })
    }
    return { ok: true, slug, entry, text, cart: built.cart, rom: built.rom, warnings: built.warnings ?? [] }
  }

  /** @param {string} url */
  async #fetchText(url) {
    const response = await this.#fetch(url)
    if (!response || !response.ok) {
      throw new Error(`${url}: ${response && response.status ? `the server answered ${response.status}` : 'the request failed'}`)
    }
    return response.text()
  }
}

/** The app's library: games/ next to index.html. */
export const library = new Library()

function reason(error) {
  return error instanceof Error ? error.message : String(error)
}

/** "an error on line 12: …" / "3 errors; the first is on line 12: …" */
function describeErrors(errors, stage) {
  const first = errors[0]
  if (!first) return 'an error.'
  const line = stage === 'compile' ? first.line : first.cartLine
  const where = line > 0 ? ` on ${stage === 'compile' ? 'code line' : 'line'} ${line}` : ''
  return errors.length === 1
    ? `an error${where}: ${first.message}`
    : `${errors.length} errors; the first is${where}: ${first.message}`
}
