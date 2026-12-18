import type { EditorView } from '@codemirror/view'
import type { Editor } from 'obsidian'

export type LinkSuggestViewController = {
  triggerCommand: () => void
  close: () => void
}

/** Maps Obsidian editors to their CodeMirror views for the command callback. */
export const editorToViewMap = new WeakMap<Editor, EditorView>()
/** Per-view handles the key handler and the command use to reach the plugin. */
export const viewToControllerMap = new WeakMap<
  EditorView,
  LinkSuggestViewController
>()

export function getEditorViewForEditor(editor: Editor): EditorView | undefined {
  return editorToViewMap.get(editor)
}

export function triggerLinkSuggestCommandOnView(view: EditorView): boolean {
  const controller = viewToControllerMap.get(view)
  if (!controller) return false
  controller.triggerCommand()
  return true
}
