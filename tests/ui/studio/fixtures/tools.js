// Stand-in tools for the studio's run-scripts. A script puts loaders for them in
// `window.lanternStudioTools` before the studio mounts (see web/views/studio.js).
//
// Every stand-in writes what happens to it to `window.__toolLog`, so a script can
// assert on the exact lifecycle the frame gives a tool.

const log = (entry) => (window.__toolLog ??= []).push(entry)

/** A well-behaved tool: shows its name and the cart's title, follows the workspace. */
export function recorder(name) {
  return {
    mount(el, ctx) {
      const rect = el.getBoundingClientRect()
      log(`mount ${name} ${rect.width > 0 && rect.height > 0 && !el.hidden ? 'visible' : 'HIDDEN'}`)
      ;(window.__toolCtx ??= {})[name] = ctx
      const title = document.createElement('p')
      const place = document.createElement('p')
      place.dataset.role = 'place'
      const input = document.createElement('input')
      input.setAttribute('aria-label', `${name} scratch field`)
      const root = document.createElement('div')
      root.dataset.standin = name
      root.style.padding = '24px'
      root.append(`Stand-in ${name} tool`, title, place, input)
      el.appendChild(root)
      const show = () => (title.textContent = `cart: ${ctx.workspace.cart.meta.title}`)
      const onChange = (event) => {
        log(`change ${name} ${event.detail.section} ${event.detail.kind}`)
        show()
      }
      ctx.workspace.addEventListener('change', onChange)
      ctx.workspace.addEventListener('load', show)
      show()
      return {
        activate: () => log(`activate ${name}`),
        deactivate: () => log(`deactivate ${name}`),
        reveal(target) {
          log(`reveal ${name} ${JSON.stringify(target)}`)
          place.textContent = `revealed ${JSON.stringify(target)}`
          input.focus()
        },
        unmount() {
          log(`unmount ${name}`)
          ctx.workspace.removeEventListener('change', onChange)
          ctx.workspace.removeEventListener('load', show)
          root.remove()
        },
      }
    },
  }
}

/** Throws in mount on the first `failures` attempts, then behaves. */
export function throwsInMount(name, failures = 1) {
  let attempts = 0
  const good = recorder(name)
  return {
    mount(el, ctx) {
      attempts++
      if (attempts <= failures) {
        el.append('half-built before the crash')
        log(`mount ${name} throws`)
        throw new Error(`the ${name} stand-in broke on purpose (attempt ${attempts})`)
      }
      return good.mount(el, ctx)
    },
  }
}

/** Mounts fine, then throws from activate and deactivate. */
export function throwsWhenShown(name) {
  const good = recorder(name)
  return {
    mount(el, ctx) {
      const handle = good.mount(el, ctx)
      return {
        ...handle,
        activate() {
          log(`activate ${name} throws`)
          throw new Error(`${name} cannot be shown`)
        },
        deactivate() {
          log(`deactivate ${name} throws`)
          throw new Error(`${name} cannot be put away`)
        },
      }
    },
  }
}

/** A module that forgot to export mount. */
export const noMount = { render() {} }
