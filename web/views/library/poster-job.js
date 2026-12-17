// One card's background work, as a job for the FrameScheduler: load and build the game,
// boot it with no screen, and run it to its poster tick a few ticks at a time. No DOM.

import { PosterRun } from '../../lib/runtime/poster.js'

/**
 * @typedef {object} PosterReady
 * @property {true} ok
 * @property {object} game   the `library.game()` result
 * @property {PosterRun} run  standing at the poster tick (or where the game stopped)
 *
 * @typedef {object} PosterFailed
 * @property {false} ok
 * @property {object | null} game
 * @property {{ stage: string, message: string, errors?: object[], text?: string }} failure
 */

/**
 * @param {object} o
 * @param {() => Promise<object>} o.load   resolves to a `library.game()` result (never rejects)
 * @param {number} o.tick                  the poster tick
 * @param {string} [o.demo]                the game's demo input script
 * @param {string} [o.title]               for messages
 * @param {(result: PosterReady | PosterFailed) => void} o.done  called exactly once
 * @param {(rom: object, opts: object) => PosterRun} [o.boot]   default: `new PosterRun`
 * @returns {import('./scheduler.js').Job}
 */
export function posterJob({ load, tick, demo = '', title = 'This cart', done, boot = (rom, opts) => new PosterRun(rom, opts) }) {
  let phase = 'load'
  let game = null
  let run = null
  return {
    step(expired) {
      if (phase === 'load') {
        phase = 'loading'
        return Promise.resolve()
          .then(load)
          .then(
            (result) => {
              game = result
              phase = 'boot'
            },
            (error) => {
              game = { ok: false, stage: 'fetch', message: `${title} could not be loaded (${reason(error)}).`, errors: [] }
              phase = 'boot'
            }
          )
      }
      if (phase === 'loading') return 'more'
      if (phase === 'boot') {
        phase = 'finished'
        if (!game || game.ok !== true) {
          done({ ok: false, game, failure: game ?? { stage: 'fetch', message: `${title} could not be loaded.` } })
          return 'done'
        }
        try {
          run = boot(game.rom, { demo })
        } catch (error) {
          done({ ok: false, game, failure: { stage: 'boot', message: `${title} could not be started (${reason(error)}).`, text: game.text } })
          return 'done'
        }
        phase = 'run'
        if (expired()) return 'more'
      }
      if (phase === 'run') {
        while (run.tick < tick && run.alive) {
          run.advance(1)
          if (run.tick < tick && run.alive && expired()) return 'more'
        }
        phase = 'finished'
        done({ ok: true, game, run })
      }
      return 'done'
    },
  }
}

function reason(error) {
  return error instanceof Error ? error.message : String(error)
}
