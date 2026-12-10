import { Prec, type StateEffectType, type StateField } from '@codemirror/state'
import { type EditorView, keymap } from '@codemirror/view'

import type {
  LinkSuggestEditorInfo,
  LinkSuggestExtensionPorts,
  LinkSuggestPopupState,
  LinkSuggestViewController,
} from './linkSuggestExtension'

export function createLinkSuggestKeymap(
  linkSuggestField: StateField<LinkSuggestPopupState | null>,
  moveSelectionEffect: StateEffectType<number>,
  passThroughWhenInactive: (view: EditorView) => boolean,
  applyCandidate: (
    view: EditorView,
    popup: LinkSuggestPopupState,
    index: number,
  ) => 'applied' | 'composing' | 'other_popup' | 'aborted' | 'blocked_chars',
  getInfo: (state: EditorView['state']) => LinkSuggestEditorInfo | null,
  ports: LinkSuggestExtensionPorts,
  viewToControllerMap: WeakMap<EditorView, LinkSuggestViewController>,
) {
  return Prec.highest(
    keymap.of([
      {
        key: 'Tab',
        run: (view) => {
          if (passThroughWhenInactive(view)) return false
          if (view.composing || view.compositionStarted) return false
          const popup = view.state.field(linkSuggestField, false)
          if (!popup || popup.items.length === 0) return false
          const outcome = applyCandidate(view, popup, popup.selectedIndex)
          return outcome !== 'other_popup' && outcome !== 'composing'
        },
      },
      {
        key: 'Alt-ArrowDown',
        run: (view) => {
          if (passThroughWhenInactive(view)) return false
          const popup = view.state.field(linkSuggestField, false)
          if (!popup || popup.items.length === 0) return false
          const nextIndex = (popup.selectedIndex + 1) % popup.items.length
          view.dispatch({ effects: moveSelectionEffect.of(nextIndex) })
          return true
        },
      },
      {
        key: 'Alt-ArrowUp',
        run: (view) => {
          if (passThroughWhenInactive(view)) return false
          const popup = view.state.field(linkSuggestField, false)
          if (!popup || popup.items.length === 0) return false
          const nextIndex =
            (popup.selectedIndex - 1 + popup.items.length) % popup.items.length
          view.dispatch({ effects: moveSelectionEffect.of(nextIndex) })
          return true
        },
      },
      {
        key: 'Escape',
        run: (view) => {
          const popup = view.state.field(linkSuggestField, false)
          if (!popup) return false
          if (
            popup.mode === 'auto' &&
            getInfo(view.state)?.file?.path === popup.sourcePath
          ) {
            for (const path of popup.gatedPaths) {
              ports.service.dismissTarget(popup.sourcePath, path)
            }
          }
          const controller = viewToControllerMap.get(view)
          controller?.close()
          // Return false so Escape still propagates (e.g. Vim insert -> normal mode).
          return false
        },
      },
    ]),
  )
}
