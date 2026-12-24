/** Shared by the renderer and Node CLI probes; resolve the host at call time. */
export function runtimeGlobal() {
  // Node CLI probes have no window. Preserve their actual global object.
  return typeof window === 'undefined' ? globalThis : window
}

/**
 * Lets the window handle input and paint before a long job goes on. A zero
 * timer does this too, but waits up to a second while the window is hidden.
 */
export function yieldToWindow(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })
}

export type TimerHandle = { cancel: () => void }

export const runtimeTimers = {
  setTimeout(callback: () => void, delay?: number): TimerHandle {
    if (typeof window !== 'undefined') {
      const handle = window.setTimeout(callback, delay)
      return { cancel: () => window.clearTimeout(handle) }
    }
    // CLI/worker fallback retains Node's opaque timer handle inside the closure.
    const handle = setTimeout(callback, delay)
    return { cancel: () => clearTimeout(handle) }
  },
  clearTimeout(handle?: TimerHandle | null): void {
    handle?.cancel()
  },
  setInterval(callback: () => void, delay?: number): TimerHandle {
    if (typeof window !== 'undefined') {
      const handle = window.setInterval(callback, delay)
      return { cancel: () => window.clearInterval(handle) }
    }
    // CLI probes also run the provider diagnostic heartbeat without a window.
    const handle = setInterval(callback, delay)
    return { cancel: () => clearInterval(handle) }
  },
  clearInterval(handle?: TimerHandle | null): void {
    handle?.cancel()
  },
}
