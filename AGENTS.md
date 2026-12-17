# Lantern — rules for everyone working in this repo

Lantern is an original fantasy console built from scratch: a made-up CPU, graphics and
sound hardware, the Wick language and compiler, editors, and a library of games.
The specification in `docs/spec/` is the contract. Read `docs/spec/00-overview.md`
first, then the documents for your area, then `docs/spec/07-interfaces.md`.

## Ground rules

1. **The spec wins.** Implement exactly what `docs/spec/` says. If the spec is
   ambiguous, contradictory or looks wrong, do not silently pick your own behaviour
   and do not edit the spec: choose the most reasonable reading, write a short note in
   `notes/issues/<your-area>.md` (what, where, what you assumed) and carry on.
2. **Zero dependencies.** No `npm install`, no CDN scripts, no frameworks. Plain
   JavaScript ES modules, Node standard library in Node-only code, web platform APIs in
   the browser. No build step and no TypeScript; use JSDoc comments for types.
3. **Stay in your lane.** Many agents work in this checkout at the same time. Only
   create or modify files in the paths you were assigned. Never edit `docs/spec/`,
   `src/spec/`, `tests/conformance/`, `tests/helpers.js` or another agent's files. If
   another module has a bug that blocks you, write it up in
   `notes/issues/<your-area>.md` with a minimal reproduction, work around it if you can,
   and report it in your final answer.
4. **Isomorphic core.** `src/spec`, `src/asm`, `src/machine`, `src/wick`, `src/cart`
   must run unchanged in Node and the browser: no `node:*` imports, no `process`,
   `Buffer`, `window`, `document`.
5. **Deterministic.** No `Date.now()`, `Math.random()` or float state inside the
   machine. Same ROM + seed + inputs must give the same pixels everywhere.
6. **Tests are part of the job.** Use `node --test` and `node:assert/strict`. Put your
   tests where your brief says. Run them, and never report something as working unless
   you ran it and saw it pass. If something does not pass, say so plainly.
7. **Commit your own work, often.** Use the helper, which is safe when many agents
   commit at once and only commits the paths you name:

   ```bash
   scripts/commit.sh "machine: implement CPU core" src/machine tests/unit/machine
   ```

   Never run `git add -A`, `git commit -a`, `git stash`, `git reset`, `git checkout`
   of other paths, or anything that touches files you do not own. Never push.
8. **Leave nothing running.** Every process you start must end before you finish: test
   runners, servers, browsers, benchmarks. Give anything that can loop forever (a
   mutant, a fuzz case, a cart under test) a hard time limit that kills it *and its
   children*; run mutation checks with `node --test --test-isolation=none` in one
   process with a kill timer. Before your final answer, check with `ps` that nothing
   of yours is left. Orphaned test processes slowed this machine to a crawl once.
9. **Continue, do not restart.** Work is sometimes cut off by usage limits and then
   resumed. Before you write anything, check `git log` and `git status` for your paths:
   if an earlier attempt at your job left commits or uncommitted files there, read them,
   keep what is good, and carry on from where it stopped.
10. **Originality.** Lantern and every game on it are original. Do not copy the name,
   API, art, music, levels or look of any existing console or game. Genre conventions
   are fine; recreations are not.

## Style

- Small, readable modules; descriptive names; comments only where the code cannot say
  it. Public functions get a JSDoc block.
- Error messages are written for a person: say what is wrong, where, and how to fix it.
- Prefer typed arrays and integer math in the machine; avoid allocation in hot loops.

## Useful commands

```bash
npm test                               # everything
node --test "tests/conformance/*.test.js"         # the golden tests
node --test "tests/unit/<module>/*.test.js"       # one module
node src/cli/lantern.js run <cart> --ticks 120 --shot 60 --out /tmp/shots
```
