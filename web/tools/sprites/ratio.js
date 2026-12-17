// Watch window.devicePixelRatio (page zoom, moving the window to another display).

/** The current device pixel ratio, 1 when it is unknown. */
export function currentRatio() {
  const r = globalThis.devicePixelRatio
  return Number.isFinite(r) && r > 0 ? r : 1
}

/**
 * Call `fn` whenever the device pixel ratio changes.
 * @param {() => void} fn
 * @returns {() => void} stop watching
 */
export function watchRatio(fn) {
  /** @type {MediaQueryList | null} */
  let query = null
  const onChange = () => {
    arm()
    fn()
  }
  const arm = () => {
    query?.removeEventListener('change', onChange)
    query = typeof matchMedia === 'function' ? matchMedia(`(resolution: ${currentRatio()}dppx)`) : null
    query?.addEventListener('change', onChange)
  }
  arm()
  return () => query?.removeEventListener('change', onChange)
}
