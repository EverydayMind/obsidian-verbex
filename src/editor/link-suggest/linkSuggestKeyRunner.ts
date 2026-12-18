import { EditorState } from '@codemirror/state'
import { type EditorView, keymap, runScopeHandlers } from '@codemirror/view'

/**
 * A keymap kept in its own editor state, so the user's keys are judged by
 * CodeMirror's own key matching but never join the editor's shared keymap
 * (where a multi-stroke prefix from another extension could make the whole
 * keymap throw).
 */
export type PrivateKeymap = { readonly state: EditorState }

export type PrivateKeyBinding = { key: string; run: () => boolean }

const PROBE_EVENT = {
  key: 'Unidentified',
  keyCode: 0,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
} as KeyboardEvent

/** Returns null when CodeMirror rejects a key name; the keys then pass through. */
export function createPrivateKeymap(
  bindings: readonly PrivateKeyBinding[],
): PrivateKeymap | null {
  try {
    const privateKeymap: PrivateKeymap = {
      state: EditorState.create({ extensions: keymap.of([...bindings]) }),
    }
    // The keymap is built lazily on the first key, which is where a bad key
    // name throws. Force it now so a failure is caught here.
    runPrivateKeymap(privateKeymap, PROBE_EVENT)
    return privateKeymap
  } catch {
    return null
  }
}

export function runPrivateKeymap(
  privateKeymap: PrivateKeymap,
  event: KeyboardEvent,
): boolean {
  // The cast is safe because `runScopeHandlers` reads the keymap facet from
  // `view.state` only and otherwise hands `view` to the matched commands and
  // to its multi-stroke prefix bookkeeping. Our commands ignore their
  // argument and no binding here is multi-stroke.
  return runScopeHandlers(
    privateKeymap as unknown as EditorView,
    event,
    'editor',
  )
}

/** True when CodeMirror would run a command bound to `binding` for `event`. */
export function keyEventMatchesBinding(
  binding: string,
  event: KeyboardEvent,
): boolean {
  const privateKeymap = createPrivateKeymap([{ key: binding, run: () => true }])
  return privateKeymap ? runPrivateKeymap(privateKeymap, event) : false
}
