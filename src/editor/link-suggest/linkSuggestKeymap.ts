import { type Extension, Prec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

import {
  type LinkSuggestKeyHandlerDeps,
  createLinkSuggestKeyCommands,
} from './linkSuggestKeyCommands'
import { currentLinkSuggestPlatform } from './linkSuggestKeyLabels'
import {
  type PrivateKeymap,
  createPrivateKeymap,
  runPrivateKeymap,
} from './linkSuggestKeyRunner'
import {
  type LinkSuggestKeyAction,
  isValidLinkSuggestBinding,
  resolveLinkSuggestKeys,
} from './linkSuggestKeys'

// Earlier actions win when two actions share a key.
const ACTION_ORDER: readonly LinkSuggestKeyAction[] = [
  'accept',
  'next',
  'previous',
  'trigger',
]

export function createLinkSuggestKeyHandler(
  deps: LinkSuggestKeyHandlerDeps,
): Extension {
  const { commands, escape, withView } = createLinkSuggestKeyCommands(deps)
  let cached: { signature: string; keymap: PrivateKeymap | null } | null = null

  // Rebuilt only when the keys in effect change; read on every key press so a
  // settings change applies from the next key without rebuilding the editor.
  const currentKeymap = (): PrivateKeymap | null => {
    const platform = currentLinkSuggestPlatform()
    const keys = resolveLinkSuggestKeys(
      deps.ports.getSettings().verbex.linkSuggestions.keys,
      platform,
    )
    const signature = [platform, ...ACTION_ORDER.map((a) => keys[a])].join('\n')
    if (cached?.signature !== signature) {
      const bindings = ACTION_ORDER.filter(
        (a) => keys[a] !== '' && isValidLinkSuggestBinding(keys[a], a),
      ).map((a) => ({ key: keys[a], run: commands[a] }))
      const keymap = createPrivateKeymap([
        ...bindings,
        { key: 'Escape', run: escape },
      ])
      cached = { signature, keymap }
    }
    return cached.keymap
  }

  return Prec.highest(
    EditorView.domEventHandlers({
      keydown: (event, view) => {
        if (deps.passThroughWhenInactive(view)) return false
        const composing = view.composing || view.compositionStarted
        if (composing && event.key !== 'Escape') return false
        const keymap = currentKeymap()
        if (!keymap) return false
        return withView(view, () => runPrivateKeymap(keymap, event))
      },
    }),
  )
}
