import type { StateEffectType, StateField } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

import type {
  LinkSuggestEditorInfo,
  LinkSuggestExtensionPorts,
  LinkSuggestPopupState,
} from './linkSuggestExtension'
import type { LinkSuggestKeyAction } from './linkSuggestKeys'
import {
  triggerLinkSuggestCommandOnView,
  viewToControllerMap,
} from './linkSuggestViewRegistry'

export type LinkSuggestKeyHandlerDeps = {
  field: StateField<LinkSuggestPopupState | null>
  moveSelectionEffect: StateEffectType<number>
  passThroughWhenInactive: (view: EditorView) => boolean
  applyCandidate: (
    view: EditorView,
    popup: LinkSuggestPopupState,
    index: number,
  ) => 'applied' | 'composing' | 'other_popup' | 'aborted' | 'blocked_chars'
  getInfo: (state: EditorView['state']) => LinkSuggestEditorInfo | null
  hasOtherSuggestion: (doc: Document) => boolean
  ports: LinkSuggestExtensionPorts
}

export type LinkSuggestKeyCommands = {
  commands: Record<LinkSuggestKeyAction, () => boolean>
  escape: () => boolean
  /** Runs `fn` with `view` as the view of the key press being handled. */
  withView: <T>(view: EditorView, fn: () => T) => T
}

/**
 * Commands for the private keymap. They take no argument, so they read the
 * view of the key press that `withView` is handling.
 */
export function createLinkSuggestKeyCommands(
  deps: LinkSuggestKeyHandlerDeps,
): LinkSuggestKeyCommands {
  let activeView: EditorView | null = null

  const openPopup = (view: EditorView) => {
    const popup = view.state.field(deps.field, false)
    return popup && popup.items.length > 0 ? popup : null
  }

  const move = (step: 1 | -1) => (): boolean => {
    const view = activeView
    const popup = view && openPopup(view)
    if (!view || !popup) return false
    if (deps.hasOtherSuggestion(view.dom.ownerDocument)) {
      // Yield to the other suggestion popup.
      viewToControllerMap.get(view)?.close()
      return false
    }
    const count = popup.items.length
    const from = popup.selectedIndex
    const index =
      from < 0 ? (step === 1 ? 0 : count - 1) : (from + step + count) % count
    view.dispatch({ effects: deps.moveSelectionEffect.of(index) })
    return true
  }

  const accept = (): boolean => {
    const view = activeView
    const popup = view && openPopup(view)
    if (!view || !popup || popup.selectedIndex < 0) return false
    const outcome = deps.applyCandidate(view, popup, popup.selectedIndex)
    // When nothing was applied the key keeps its usual meaning (new line).
    return outcome === 'applied' || outcome === 'blocked_chars'
  }

  const trigger = (): boolean => {
    const view = activeView
    if (!view || view.state.readOnly) return false
    if (deps.getInfo(view.state)?.file?.extension !== 'md') return false
    return triggerLinkSuggestCommandOnView(view)
  }

  const escape = (): boolean => {
    const view = activeView
    const popup = view?.state.field(deps.field, false)
    if (!view || !popup) return false
    if (
      popup.mode === 'auto' &&
      deps.getInfo(view.state)?.file?.path === popup.sourcePath
    ) {
      for (const path of popup.gatedPaths) {
        deps.ports.service.dismissTarget(popup.sourcePath, path)
      }
    }
    viewToControllerMap.get(view)?.close()
    // Return false so Escape still propagates (e.g. Vim insert -> normal mode).
    return false
  }

  return {
    commands: { accept, next: move(1), previous: move(-1), trigger },
    escape,
    withView: (view, fn) => {
      activeView = view
      try {
        return fn()
      } finally {
        activeView = null
      }
    },
  }
}
