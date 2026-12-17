// The contract between the studio frame and a tool (docs/studio-tools.md), checked
// with stand-in tools on the real page: lazy mounting, the ctx, activate/deactivate,
// reveal, unmount on leaving, and tools that throw.
//
//   node scripts/browser.js run tests/ui/studio/tools.mjs
//
// Screenshots go to out/ui/studio/tools-*.png.

import { check, equal, mounted, openStudio, modKey, studioState, dialogOpen, dialogButton, dialogsGone, clearToasts } from './helpers.mjs'

const FIXTURES = './tests/ui/studio/fixtures/tools.js'

/** Put stand-ins in place of tools; `spec` maps a tool id to the name of a fixture export and its arguments. */
async function standIns(page, spec) {
  await page.eval(
    (path, tools) => {
      window.__toolLog = []
      window.__toolCtx = {}
      window.lanternStudioTools = {}
      for (const [id, [factory, ...args]] of Object.entries(tools)) {
        // One module object per page load, as a real tool module would be.
        let made = null
        window.lanternStudioTools[id] = async () => {
          const fixtures = await import(path)
          if (factory === 'missing') throw new TypeError('Failed to fetch dynamically imported module: web/tools/' + id + '.js')
          made ??= typeof fixtures[factory] === 'function' ? fixtures[factory](id, ...args) : fixtures[factory]
          return made
        }
      }
    },
    FIXTURES,
    spec
  )
}

const log = (page) => page.eval(() => window.__toolLog.slice())
const clearLog = (page) => page.eval(() => void (window.__toolLog.length = 0))

export default async (page) => {
  await page.size(1280, 800)
  const shot = (name) => page.screenshot(`out/ui/studio/tools-${name}.png`)

  // ── 1. lifecycle with well-behaved tools ───────────────────────────────────────
  await page.goto('#library')
  await mounted(page, 'library')
  const mod = await modKey(page)
  await standIns(page, { code: ['recorder'], sprites: ['recorder'], map: ['recorder'], sound: ['recorder'], debug: ['recorder'] })
  await openStudio(page, '#studio')
  equal(await log(page), ['mount code visible', 'activate code'], 'only the first tool is mounted, into a visible element, then activated')

  // The ctx of 08-web.md §5, and the extras of docs/studio-tools.md.
  const ctx = await page.eval(() => {
    const c = window.__toolCtx.code
    return {
      keys: Object.keys(c).sort(),
      app: Object.keys(c.app).sort(),
      workspace: c.workspace === window.lantern.workspace,
      ui: c.ui === window.lantern.ui,
      runtime: [typeof c.runtime.machine, c.runtime.state, typeof c.runtime.stepFrame, c.runtime.constructor.name],
      frozen: Object.isFrozen(c) && Object.isFrozen(c.app),
      activeTool: c.app.activeTool,
    }
  })
  equal(ctx.keys, ['app', 'runtime', 'ui', 'workspace'], 'ctx has exactly workspace, runtime, ui and app')
  equal(ctx.app, ['activeTool', 'navigate', 'reset', 'reveal', 'run', 'showTool', 'stop'], 'ctx.app has navigate, run, stop and the documented extras')
  equal([ctx.workspace, ctx.ui, ctx.frozen, ctx.activeTool], [true, true, true, 'code'], 'the workspace and ui are the app\'s own; the ctx cannot be changed by a tool')
  equal(ctx.runtime, ['object', 'off', 'function', 'ConsoleRuntime'], 'ctx.runtime is the preview console')
  equal(await page.eval(() => window.__toolCtx.code.runtime.machine === window.__toolCtx.code.runtime.machine && document.querySelector('.studio-preview__canvas').width), 192, 'whose canvas is the preview screen')

  await clearLog(page)
  await page.click('.lt-tab[data-id=sprites]')
  await page.waitFor(`window.__toolLog.includes('activate sprites')`)
  equal(await log(page), ['deactivate code', 'mount sprites visible', 'activate sprites'], 'a tab change: deactivate the old tool, mount the new one once, activate it')
  await clearLog(page)
  await page.click('.lt-tab[data-id=code]')
  await page.click('.lt-tab[data-id=sprites]')
  await page.frames(2)
  equal(await log(page), ['deactivate sprites', 'activate code', 'deactivate code', 'activate sprites'], 'coming back does not mount again')
  equal(await page.eval(() => [window.__toolCtx.code === window.__toolCtx.sprites]), [true], 'every tool gets the same ctx object')

  // Every tool hears workspace events, also while its tab is hidden.
  await clearLog(page)
  await page.eval(() => window.lantern.workspace.edit('meta', 'Rename cart', (cart) => void (cart.meta.title = 'Heard By All')))
  equal(await log(page), ['change code meta edit', 'change sprites meta edit'], 'mounted tools get workspace events whether shown or not')
  equal(await page.eval(() => document.querySelector('[data-standin=code] p').textContent), 'cart: Heard By All', 'a hidden tool stays in sync')

  // ctx.app.run / stop / reset drive the preview console.
  equal(await page.eval(() => window.__toolCtx.code.app.run()), true, 'app.run() builds and starts the cart and says so')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'running'`)
  equal(await page.eval(() => [window.__toolCtx.code.runtime.state, window.__toolCtx.code.runtime.machine.rom === window.lantern.workspace.lastBuild.rom]), ['running', true], 'the runtime the tool holds is running the build of the workspace cart')
  check(await page.eval(() => document.activeElement !== document.querySelector('.studio-preview__canvas')), 'app.run() leaves the keyboard alone')
  equal(await page.eval(() => window.__toolCtx.code.app.reset()), true, 'app.reset() restarts it')
  await page.eval(() => window.__toolCtx.code.app.run({ focus: true }))
  check(await page.eval(() => document.activeElement === document.querySelector('.studio-preview__canvas')), 'app.run({ focus: true }) gives the screen the keyboard')
  await page.eval(() => window.__toolCtx.code.app.stop())
  equal((await studioState(page)).runtime, 'off', 'app.stop() switches the console off')
  equal(await page.eval(() => window.__toolCtx.code.app.reset()), false, 'app.reset() does nothing while off')

  // A tool pausing the runtime (the debugger) shows in the lamp.
  await page.eval(() => {
    const { app, runtime } = window.__toolCtx.code
    app.run()
    runtime.pause()
  })
  await page.waitFor(`document.querySelector('.studio-lamp__text').textContent === 'Paused'`)
  await page.eval(() => window.__toolCtx.code.runtime.stepFrame())
  await page.eval(() => window.__toolCtx.code.runtime.resume())
  await page.waitFor(`document.querySelector('.studio-lamp__text').textContent.startsWith('Running')`)
  await page.eval(() => window.__toolCtx.code.app.stop())

  // ── 2. reveal: build errors lead to the code line ──────────────────────────────
  await clearLog(page)
  await page.eval(() => window.lantern.workspace.edit('code', 'Type', (cart) => void (cart.code = 'var t = 0\nfn update() {\n  t += speed\n}\nfn draw() {\n  clear(1)\n  wobble(3)\n}')))
  await page.waitFor(`document.querySelector('.studio-preview').dataset.build === 'error'`, 4000)
  let s = await studioState(page)
  equal(s.status, 'Build failed: 2 errors', 'the status line counts the errors of the live rebuild')
  equal(s.problems.length, 2, 'and lists them')
  check(/^3:8/.test(s.problems[0]) && /speed/.test(s.problems[0]), `the first problem has its line and column: "${s.problems[0]}"`)
  check(/^7:3/.test(s.problems[1]) && /wobble/.test(s.problems[1]), `the second too: "${s.problems[1]}"`)
  equal(await page.eval(() => document.querySelector('.lt-tab[data-id=code] .lt-tab__badge').textContent), '2', 'the Code tab carries the error count')
  await shot('1-build-errors')

  // Run with errors: nothing runs, the status flashes, a toast offers to show the error.
  await page.click('.studio-preview [data-action=run]')
  await page.frames(2)
  equal((await studioState(page)).runtime, 'off', 'a cart that does not build is not run')
  check((await page.text('.lt-toast[data-kind=error] .lt-toast__text')).includes('Build failed: 2 errors. The cart was not run.'), 'and Run says why')

  // Click the second problem: the Code tab opens and is asked to reveal the line.
  equal((await studioState(page)).activeTab, 'sprites', 'the Sprites tab is still shown')
  await clearLog(page)
  await page.click('.studio-problems li:nth-child(2) .studio-problem')
  await page.waitFor(`window.__toolLog.some((entry) => entry.startsWith('reveal code'))`)
  const entries = await log(page)
  equal(entries.slice(0, 2), ['deactivate sprites', 'activate code'], 'the click switches to the Code tab')
  const revealed = JSON.parse(entries[2].slice('reveal code '.length))
  equal([revealed.line, revealed.col, typeof revealed.message, revealed.code], [7, 3, 'string', 'E_UNDEFINED'], 'reveal({ line, col, message, code }) is called after activate, with the code line')
  check(!('tool' in revealed), 'the target does not repeat the tool id')
  equal((await studioState(page)).activeTab, 'code', 'the Code tab is selected')
  check(await page.eval(() => document.activeElement?.getAttribute('aria-label') === 'code scratch field'), 'the tool may take focus in reveal')
  await shot('2-revealed')

  // The toast's "Show" does the same for the first error.
  await page.click('.lt-tab[data-id=sprites]')
  await page.click('.studio-preview [data-action=run]')
  await clearLog(page)
  await page.click('.lt-toast[data-kind=error]:last-child .lt-toast__action')
  await page.waitFor(`window.__toolLog.some((entry) => entry.startsWith('reveal code'))`)
  equal(JSON.parse((await log(page)).find((e) => e.startsWith('reveal code')).slice(12)).line, 3, '"Show" reveals the first error')

  // A tool can ask for another tool: ctx.app.reveal(id, target) and ctx.app.showTool(id).
  await clearLog(page)
  equal(await page.eval(() => window.__toolCtx.code.app.reveal('map', { x: 12, y: 3 })), true, 'app.reveal resolves true when the tool revealed it')
  equal(await log(page), ['deactivate code', 'mount map visible', 'activate map', 'reveal map {"x":12,"y":3}'], 'a tool that was never shown is mounted first, then activated, then asked')
  equal(await page.eval(() => window.__toolCtx.code.app.showTool('sound')), true, 'app.showTool switches tabs')
  equal(await page.eval(() => window.__toolCtx.code.app.activeTool), 'sound', 'app.activeTool follows')
  equal(await page.eval(() => window.__toolCtx.code.app.showTool('paint')), false, 'an unknown tool id is refused')

  // Undo of the code edit, from the keyboard while focus is in a tool's text field.
  await page.click('.lt-tab[data-id=code]')
  await page.click('[data-standin=code] input')
  await page.key('z', { mods: [mod] })
  await page.waitFor(`document.querySelector('.studio-preview').dataset.build === 'ok'`, 4000)
  equal(await page.eval(() => document.querySelector('.lt-tab[data-id=code] .lt-tab__badge').hidden), true, 'the badge goes when the errors do')
  check(!(await page.eval(() => [...document.querySelectorAll('.lt-toast')].some((t) => !t.classList.contains('is-leaving') && t.textContent.includes('Undid: Type')))), 'an undo the shown tool can display is not announced')

  // ── 3. a fault is reported with its line, and leads there ──────────────────────
  await page.eval(() => window.lantern.workspace.edit('code', 'Type', (cart) => void (cart.code = 'var zero = 0\nfn update() {\n  let x = 10 / zero\n}\nfn draw() {\n  clear(2)\n}')))
  await page.click('.studio-preview [data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'fault'`, 4000)
  s = await studioState(page)
  equal(s.lamp, 'Fault', 'the lamp says Fault')
  const fault = await page.text('.studio-fault')
  check(/line 3 in update\(\)/.test(fault) && /Go to line 3/.test(fault), `the fault names its line: "${fault}"`)
  await shot('3-fault')
  await page.click('.lt-tab[data-id=map]')
  await clearLog(page)
  await page.click('.studio-fault .lt-btn')
  await page.waitFor(`window.__toolLog.some((entry) => entry.startsWith('reveal code'))`)
  equal(JSON.parse((await log(page)).find((e) => e.startsWith('reveal code')).slice(12)).line, 3, 'the fault button reveals the line')
  await page.click('.studio-preview [data-action=stop]')
  check(await page.eval(() => document.querySelector('.studio-fault').hidden), 'the fault report goes away when the console is switched off')
  await page.key('z', { mods: [mod] })

  // ── 4. leaving the studio: deactivate the shown tool, unmount every tool ───────
  await clearLog(page)
  await page.goto('#library')
  await mounted(page, 'library')
  const closing = await log(page)
  equal(closing[0], 'deactivate code', 'the tool on screen is deactivated first')
  equal(closing.slice(1).sort(), ['unmount code', 'unmount map', 'unmount sound', 'unmount sprites'], 'then every mounted tool is unmounted (debug was never opened)')
  equal(await page.eval(() => [document.querySelectorAll('.studio').length, document.querySelector('#shell-bar-slot').childElementCount]), [0, 0], 'nothing of the studio is left in the page or the top bar')
  // The studio's shortcuts are gone with it.
  await page.eval(() => (window.__undoBefore = window.lantern.workspace.canUndo))
  await page.key('z', { mods: [mod] })
  equal(await page.eval(() => window.lantern.workspace.canUndo === window.__undoBefore), true, 'mod+Z does nothing outside the studio')

  // The tab that was open is remembered.
  await page.eval(() => window.lantern.workspace.markClean())
  await openStudio(page, '#studio')
  equal((await studioState(page)).activeTab, 'code', 'the studio reopens on the tab that was last shown')
  await page.click('.lt-tab[data-id=sound]')
  await page.goto('#library')
  await mounted(page, 'library')
  await openStudio(page, '#studio')
  equal([(await studioState(page)).activeTab, (await log(page)).filter((e) => e.startsWith('mount')).pop()], ['sound', 'mount sound visible'], 'this time on Sound, which is the first tool mounted')
  await page.goto('#library')
  await mounted(page, 'library')

  // ── 5. tools that throw ────────────────────────────────────────────────────────
  // The failures are logged with console.error on purpose; nothing else may be.
  page.allowErrors(/Lantern studio: The \w+ tool /)
  await page.eval(() => localStorage.removeItem('lantern.studio.prefs'))
  await clearToasts(page)
  await standIns(page, { code: ['recorder'], sprites: ['throwsInMount', 1], map: ['missing'], sound: ['throwsWhenShown'], debug: ['noMount'] })
  await openStudio(page, '#studio')

  await page.click('.lt-tab[data-id=sprites]')
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=sprites]').dataset.state === 'failed'`)
  const failure = await page.text('.studio-tool[data-tool=sprites]')
  check(/still works/.test(failure) && /the sprites stand-in broke on purpose \(attempt 1\)/.test(failure), `the tool area shows what the tool said: "${failure}"`)
  check(!/half-built/.test(failure), 'whatever the tool built before it threw is gone')
  equal(await page.eval(() => document.querySelector('.studio-tool[data-tool=sprites] .lt-empty__title').getAttribute('aria-label')), 'The Sprites tool did not start', 'with a heading that names the tool')
  equal(await page.eval(() => document.querySelector('.lt-tab[data-id=sprites] .lt-tab__badge').textContent), '!', 'the tab is marked')
  await shot('5-tool-failed')

  // The rest keeps working: other tabs, the preview, the top bar.
  await page.click('.lt-tab[data-id=code]')
  equal((await studioState(page)).visibleTools, ['code'], 'the Code tab still opens')
  await page.click('.studio-preview [data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'running'`)
  await page.click('.studio-preview [data-action=stop]')
  await page.click('[data-action=details]')
  await dialogOpen(page, 'Cart details')
  await dialogButton(page, 'Cancel')
  await dialogsGone(page)

  // Try again mounts it (this stand-in works the second time).
  await page.click('.lt-tab[data-id=sprites]')
  await page.click('.studio-tool[data-tool=sprites] .lt-empty__actions .lt-btn')
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=sprites]').dataset.state === 'ready'`)
  check(await page.exists('[data-standin=sprites]'), 'after Try again the tool is there')
  equal(await page.eval(() => document.querySelector('.lt-tab[data-id=sprites] .lt-tab__badge').hidden), true, 'and the mark is gone')

  // A module that cannot be fetched, and one without mount().
  await page.click('.lt-tab[data-id=map]')
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=map]').dataset.state === 'failed'`)
  equal(await page.eval(() => document.querySelector('.studio-tool[data-tool=map] .lt-empty__title').getAttribute('aria-label')), 'The Map tool could not be loaded', 'a tool whose file cannot be fetched')
  await page.click('.lt-tab[data-id=debug]')
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=debug]').dataset.state === 'failed'`)
  check((await page.text('.studio-tool[data-tool=debug] .studio-tool__error')).includes('web/tools/debug.js does not export mount(el, ctx)'), 'a module without mount() says what is missing')
  await shot('5-tool-no-mount')

  // A tool that throws when shown or put away stays mounted; a toast reports it.
  await page.click('.lt-tab[data-id=sound]')
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=sound]').dataset.state === 'ready'`)
  check(await page.exists('[data-standin=sound]'), 'the tool is shown although activate threw')
  check((await page.text('.lt-toast[data-kind=error]:last-child .lt-toast__text')).includes('The Sound tool had a problem when it was shown: sound cannot be shown'), 'activate throwing is reported')
  await page.click('.lt-tab[data-id=code]')
  equal((await studioState(page)).visibleTools, ['code'], 'and leaving it still works although deactivate threw')

  // Leaving the studio with failed tools is clean.
  await page.goto('#library')
  await mounted(page, 'library')
  equal(await page.eval(() => document.querySelectorAll('.studio, .studio-tool').length), 0, 'the studio unmounts cleanly after failures')
  const reported = page.console().filter((e) => e.type === 'error').map((e) => e.text)
  check(reported.length >= 5 && reported.every((text) => /Lantern studio: The \w+ tool /.test(text)), `each tool failure was logged for the developer, and nothing else: ${JSON.stringify(reported)}`)
  equal(page.errors().length, 0, 'no other error on the page')
}
