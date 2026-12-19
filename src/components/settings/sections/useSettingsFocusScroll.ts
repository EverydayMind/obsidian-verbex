import { type RefObject, useEffect, useRef } from 'react'

import type VerbexPlugin from '../../../main'

type FocusScrollWindow = Pick<
  Window,
  | 'requestAnimationFrame'
  | 'cancelAnimationFrame'
  | 'setTimeout'
  | 'clearTimeout'
> & { ResizeObserver?: typeof ResizeObserver }

type FocusScrollOptions = {
  /** Brings the jump target to the top of the visible settings area. */
  align: () => void
  /** Element whose size changes mean the layout above the target moved. */
  observed: Element | null
  doc: Document
  win: FocusScrollWindow
  /** Called once, after the first animation-frame alignment. */
  onFinal: () => void
  /** Called when user input (not the caller or the settle timer) stops it. */
  onUserCancel?: () => void
  frames?: number
  settleMs?: number
}

const USER_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const

/**
 * Aligns now, again on the next animation frames, and again whenever the
 * observed element resizes during a short settle window. Any user scroll or
 * input cancels it. Returns the cancel function.
 */
export function startFocusScroll({
  align,
  observed,
  doc,
  win,
  onFinal,
  onUserCancel,
  frames = 3,
  settleMs = 1500,
}: FocusScrollOptions): () => void {
  let stopped = false
  let frame = 0
  let rafId = 0
  let observer: ResizeObserver | undefined
  let timer = 0
  const stop = () => {
    if (stopped) return
    stopped = true
    win.cancelAnimationFrame(rafId)
    win.clearTimeout(timer)
    observer?.disconnect()
    for (const type of USER_EVENTS)
      doc.removeEventListener(type, userCancel, true)
  }
  const userCancel = () => {
    stop()
    onUserCancel?.()
  }
  const tick = () => {
    if (stopped) return
    align()
    frame += 1
    if (frame === 1) onFinal()
    if (frame < frames) rafId = win.requestAnimationFrame(tick)
  }
  for (const type of USER_EVENTS) doc.addEventListener(type, userCancel, true)
  align()
  rafId = win.requestAnimationFrame(tick)
  if (observed && win.ResizeObserver) {
    observer = new win.ResizeObserver(() => {
      if (!stopped) align()
    })
    observer.observe(observed)
  }
  timer = win.setTimeout(stop, settleMs)
  return stop
}

/**
 * Handles a pending "go to tool approval" request. It lands where the work is
 * done: for `approve`, the Tool approval heading with the batch approval
 * button focused; for `save-tools`, the plugin row with its first save-tool
 * checkbox focused (falling back to `approve` when that plugin has none it can
 * change). It never opens a plugin's review block. The position is kept below
 * the sticky tab bar while layout settles; user input consumes the request,
 * also while discovery is still loading.
 */
export function useSettingsFocusScroll({
  plugin,
  ownsFocus,
  loading,
  rootRef,
  statuses,
  focusRevision,
}: {
  plugin: VerbexPlugin
  ownsFocus: boolean
  loading: boolean
  rootRef: RefObject<HTMLElement | null>
  /** Re-run the check when host statuses or focus requests change. */
  statuses: unknown
  focusRevision: number
}) {
  const cancelRef = useRef<(() => void) | null>(null)
  useEffect(() => () => cancelRef.current?.(), [])
  useEffect(() => {
    const focus = plugin.peekSettingsFocus?.()
    const root = rootRef.current
    if (!root || !ownsFocus || focus?.section !== 'tool-approval') return
    const doc = root.ownerDocument
    cancelRef.current?.()
    if (loading) {
      const cancel = () => plugin.clearSettingsFocus()
      for (const type of USER_EVENTS) doc.addEventListener(type, cancel, true)
      return () => {
        for (const type of USER_EVENTS)
          doc.removeEventListener(type, cancel, true)
      }
    }
    const findTargets = () => {
      if (focus.purpose === 'save-tools') {
        const row = Array.from(
          root.querySelectorAll<HTMLElement>('[data-provider-id]'),
        ).find((el) => el.dataset.providerId === focus.providerId)
        const checks = Array.from(
          row?.querySelectorAll<HTMLInputElement>(
            'fieldset[data-verbex-commit-grants] input[type="checkbox"]:not(:disabled)',
          ) ?? [],
        )
        const control = checks.find((check) => !check.checked) ?? checks[0]
        if (row && control) return { destination: row, control }
      }
      const destination =
        root
          .closest('.verbex-tool-management')
          ?.querySelector<HTMLElement>(
            '[data-verbex-section="tool-approval"]',
          ) ?? root
      const button = root.querySelector<HTMLButtonElement>(
        '[data-verbex-batch-approval]',
      )
      return {
        destination,
        control: button && !button.disabled ? button : undefined,
      }
    }
    cancelRef.current = startFocusScroll({
      align: () => {
        const { destination, control } = findTargets()
        const bar = doc.querySelector<HTMLElement>('.verbex-settings-tabs')
        if (bar) destination.style.scrollMarginTop = `${bar.offsetHeight + 8}px`
        destination.scrollIntoView?.({ block: 'start' })
        control?.scrollIntoView?.({ block: 'nearest' })
      },
      observed: root.closest('.verbex-settings-tabpanel') ?? root,
      doc,
      win: doc.defaultView ?? window,
      onFinal: () => {
        findTargets().control?.focus({ preventScroll: true })
        plugin.clearSettingsFocus()
      },
      onUserCancel: () => plugin.clearSettingsFocus(),
    })
    // No cleanup here: a status update after the request is consumed must not
    // end the settle window. A new request restarts it above; unmount stops it.
  }, [plugin, ownsFocus, loading, rootRef, statuses, focusRevision])
}
