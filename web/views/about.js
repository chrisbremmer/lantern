// About (#about, and the page you land on): what Lantern is and how a swarm of AI
// agents built it. One screen of facts, with ways into the library and the studio.
//
// The figures are written down here, not computed: they describe how the launch build
// was made, which does not change when someone edits a cart.

/** The public repository; the only link that leaves the page. */
export const SOURCE_URL = 'https://github.com/chrisbremmer/lantern'

/** Headline figures for the launch build. */
const FIGURES = [
  ['About 90', 'agents'],
  ['400+', 'commits'],
  ['17 hours', 'from first commit to launch'],
  ['4,800+', 'automated tests'],
  ['0', 'dependencies'],
]

/** What was built, from the bottom of the stack up. Drawn top first. */
const LAYERS = [
  ['16 games', 'Platformer, roguelike, rhythm, racing, tower defence, golf, a board game and more. Each has its own art, sound effects and music.'],
  ['Browser app', 'Library, player, a studio with code, sprite, map and sound editors and a debugger, and a 19-page manual with a tutorial.'],
  ['Wick', 'A small, statically typed language and its compiler, which turns a cart into a ROM for the machine.'],
  ['The machine', 'A made-up 32-bit CPU, a 192 × 128 screen with 16 colours, and a four-voice sound chip.'],
  ['The spec', 'Nine documents that define every part, plus 207 golden tests whose answers were worked out by hand.'],
]

/** The swarms, in the order they ran, with how many agents each used. */
const SWARMS = [
  ['Core', 18, 'Builders and blind testers for the CPU, graphics, sound, compiler and cart tools, plus a browser test harness'],
  ['Browser app', 18, 'Builders for each view and tool, then reviewers who used it in a real browser and fixed what they found'],
  ['Games', 54, 'Spec revisions and a game-maker kit, then a maker, a playtester and a fixer for each game'],
  ['Finishing', 2, 'The last fixes before launch'],
]

/** How the work was kept honest. */
const METHOD = [
  ['Spec first.', 'The lead agent wrote the specification and its golden tests before any code. Where an agent found the spec silent or wrong, it wrote the question down instead of guessing.'],
  ['Builders and blind testers.', 'One agent wrote each part; another wrote tests for it from the spec alone, without reading the code. A third settled every disagreement by quoting the spec.'],
  ['Playtested by someone else.', 'Each game was played by a fresh agent, using bots that press real buttons, then fixed by a third agent from that report.'],
]

/**
 * @param {HTMLElement} el
 * @param {{ ui: typeof import('../lib/ui.js'), app: any }} ctx
 */
export function mount(el, ctx) {
  const { ui, app } = ctx
  const { h } = ui
  app?.setTitle?.('About')

  const most = Math.max(...SWARMS.map((s) => s[1]))
  const root = h(
    'div.about',
    null,
    h(
      'header.about-hero',
      null,
      h('h1.about-hero__mark', { 'aria-label': 'Lantern' }, ui.wordmark({ scale: 4 })),
      h(
        'p.about-hero__lead',
        null,
        'A fantasy console that never existed: its hardware, its programming language, its tools and sixteen games, designed and built from nothing by a swarm of Claude agents.'
      ),
      h(
        'nav.about-hero__links',
        { 'aria-label': 'Start' },
        ui.button({ label: 'Play the games', icon: 'play', kind: 'primary', size: 'lg', href: '#library' }),
        ui.button({ label: 'Open the studio', icon: 'studio', size: 'lg', href: '#studio' })
      )
    ),
    h(
      'ul.about-figures',
      { 'aria-label': 'The build in numbers' },
      FIGURES.map(([value, label]) => h('li.about-figure', null, h('strong.about-figure__value', null, value), h('span.about-figure__label', null, label)))
    ),
    h(
      'div.about-columns',
      null,
      h(
        'section.about-section',
        { 'aria-labelledby': 'about-built' },
        h('h2.about-section__title', { id: 'about-built' }, 'What the agents built'),
        h(
          'ol.about-stack',
          { reversed: true },
          LAYERS.map(([name, text]) => h('li.about-layer', null, h('span.about-layer__name', null, name), h('span.about-layer__text', null, text)))
        ),
        h('p.about-note', null, 'Plain JavaScript with no libraries and no build step. The same cart, seed and button presses give the same pixels in every browser.')
      ),
      h(
        'section.about-section',
        { 'aria-labelledby': 'about-how' },
        h('h2.about-section__title', { id: 'about-how' }, 'How it was built'),
        h(
          'ul.about-swarms',
          { 'aria-label': 'Agents in each swarm' },
          SWARMS.map(([name, count, what]) =>
            h(
              'li.about-swarm',
              null,
              h('span.about-swarm__name', null, name),
              h('span.about-swarm__bar', { style: `--share:${((count / most) * 100).toFixed(1)}%` }, h('span.about-swarm__count', null, `${count} agents`)),
              h('span.about-swarm__what', null, what)
            )
          )
        ),
        h(
          'ul.about-method',
          null,
          METHOD.map(([lead, text]) => h('li', null, h('strong', null, lead), ' ', text))
        ),
        h(
          'p.about-note',
          null,
          'One person asked for a project that would show what agents can do, approved the plan, and chose to make it public. The design, code, art, music, levels and tests came from the agents.'
        )
      )
    ),
    h(
      'footer.about-foot',
      null,
      h('p', null, 'Tested in Chrome. Sound was checked as data rather than by ear, and game difficulty was tuned with bots, not people.'),
      h('p', null, 'Source, spec, playtest reports and every agent’s notes: ', h('a', { href: SOURCE_URL, rel: 'noopener' }, 'github.com/chrisbremmer/lantern'), '. MIT licence.')
    )
  )
  el.appendChild(root)
  return {
    unmount() {
      root.remove()
    },
  }
}
