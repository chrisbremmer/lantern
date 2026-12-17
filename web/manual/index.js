// The manual's table of contents. No DOM.
//
// The manual is data: the pages are text files in a small Markdown dialect
// (web/views/manual/markup.js), the built-in reference text is builtins.md, the tutorial
// steps are real carts, and assets.lantern is the cart every "Try it" example runs in.
// web/views/manual/book.js loads the files listed here and builds the manual from them.
//
// To add a page: write web/manual/pages/<id>.md starting with "# Title", and add it to
// a group below. The id becomes the route #manual-<id>: lower-case letters, digits and
// hyphens, and not the start of another page's id followed by a hyphen.

/**
 * @typedef {{ id: string, label: string, summary: string }} PageInfo
 * @typedef {{ title: string, pages: PageInfo[] }} NavGroup
 */

/** @type {NavGroup[]} */
export const NAV = [
  {
    title: 'Start here',
    pages: [
      { id: 'start', label: 'Quick start', summary: 'What Lantern is, and your first program in five minutes.' },
      { id: 'tutorial', label: 'Tutorial: Firefly Jar', summary: 'Build a small complete game in nine steps.' },
    ],
  },
  {
    title: 'The Wick language',
    pages: [
      { id: 'wick', label: 'Language guide', summary: 'Values, variables, functions, loops, structs and arrays.' },
      { id: 'errors', label: 'When it goes wrong', summary: 'Compiler errors, faults, and how to find a bug.' },
    ],
  },
  {
    title: 'Built-in functions',
    pages: [
      { id: 'reference', label: 'All built-ins', summary: 'Every function, cast and constant on one page.' },
      { id: 'ref-graphics', label: 'Graphics', summary: 'Shapes, sprites, the tile map, text and colours.' },
      { id: 'ref-input', label: 'Input', summary: 'Reading the two pads.' },
      { id: 'ref-sound', label: 'Sound', summary: 'Sound effects and music.' },
      { id: 'ref-math', label: 'Math', summary: 'Angles, rounding, limits and random numbers.' },
      { id: 'ref-memory', label: 'Memory', summary: 'Reading and writing bytes directly.' },
      { id: 'ref-system', label: 'System', summary: 'The frame counter, tracing, strings and save slots.' },
      { id: 'ref-casts', label: 'Casts', summary: 'Converting between int, fix and bool.' },
      { id: 'ref-constants', label: 'Constants', summary: 'Button numbers and the screen size.' },
    ],
  },
  {
    title: 'The machine',
    pages: [
      { id: 'machine', label: 'How it runs', summary: 'The frame loop, the cycle budget and the CPU.' },
      { id: 'memory', label: 'Memory map', summary: 'What lives at every address, and the hardware registers.' },
      { id: 'screen', label: 'Screen and colours', summary: 'Pixels, the palette, sprites, the map and the font.' },
      { id: 'sound', label: 'Sound chip', summary: 'Instruments, patterns, songs and the four channels.' },
      { id: 'cart', label: 'Cart format', summary: 'The text file a game is stored in.' },
    ],
  },
  {
    title: 'At a glance',
    pages: [{ id: 'cheatsheet', label: 'Cheat sheet', summary: 'The whole console on one page.' }],
  },
]

/** How many steps the tutorial has: web/manual/tutorial/step-1.lantern … step-N.lantern. */
export const TUTORIAL_STEPS = 9

/** The example cart: its sprites, map and sound are there for every "Try it" example. */
export const ASSETS_FILE = 'assets.lantern'

/** The hand-written text of the built-in reference. */
export const BUILTINS_FILE = 'builtins.md'

/** Every page, in reading order. */
export const PAGES = NAV.flatMap((group) => group.pages)

/** The file of a page, relative to web/manual/. */
export function pageFile(id) {
  return `pages/${id}.md`
}

/** The file of a tutorial step (1-based), relative to web/manual/. */
export function stepFile(n) {
  return `tutorial/step-${n}.lantern`
}

/** Every file the manual is built from, relative to web/manual/. */
export function manualFiles() {
  const steps = []
  for (let n = 1; n <= TUTORIAL_STEPS; n++) steps.push(stepFile(n))
  return [...PAGES.map((page) => pageFile(page.id)), BUILTINS_FILE, ASSETS_FILE, ...steps]
}
