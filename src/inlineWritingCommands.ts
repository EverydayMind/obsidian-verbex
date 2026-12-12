import {
  type App,
  type Editor,
  type EditorPosition,
  type MarkdownView,
  Notice,
} from 'obsidian'

import { ConfirmModal } from './components/modals/ConfirmModal'
import { promptInline } from './components/modals/InlinePromptModal'
import { t } from './i18n'
import {
  type InlineCompletion,
  type InlineWritingInput,
  MAX_SELECTION_CHARS,
} from './utils/chat/inlineWriting'

// The two editor commands that write into the open note. The person can keep
// typing, or open another note in the same pane, while the model answers; the
// text at the saved position is compared again before anything is written.

export type InlineWritingHost = {
  app: App
  /** Null when the plugin unloaded meanwhile. */
  generate: (input: InlineWritingInput) => Promise<InlineCompletion | null>
  isActive: () => boolean
}

const START: EditorPosition = { line: 0, ch: 0 }
/** Long enough to read two sentences. */
const READ_MS = 10_000
const PREVIEW_CHARS = 1200

/** Additive and natively undoable (Ctrl+Z), so it inserts without approval. */
export async function continueAtCursor(
  host: InlineWritingHost,
  editor: Editor,
  view: MarkdownView,
): Promise<void> {
  const cursor = editor.getCursor()
  const precedingText = editor.getRange(START, cursor)
  if (!precedingText.trim()) {
    new Notice(t('ui.main.noTextBeforeTheCursorToContinue'))
    return
  }
  const instruction = await promptInline(host.app, {
    title: t('ui.main.verbexContinueWriting'),
    placeholder: t('ui.main.optionalDirectionLeaveBlankToContinueAs'),
    ctaText: t('ui.main.continueWriting'),
    allowEmpty: true,
  })
  if (instruction === null) return

  const completion = await generateWithNotice(
    host,
    {
      mode: 'continue',
      precedingText,
      followingText: textFrom(editor, cursor),
      instruction,
      notePath: view.file?.path ?? null,
    },
    t('ui.main.verbexContinuing'),
    (p0) => t('ui.main.verbexContinuationError', { p0 }),
  )
  if (!completion) return
  if (!completion.text) {
    new Notice(t('ui.main.noContentWasGenerated'))
    return
  }
  if (editor.getRange(START, cursor) !== precedingText) {
    new Notice(t('ui.main.inlineNoteChanged'), READ_MS)
    return
  }
  insert(editor, completion.text, cursor)
  if (completion.notice) new Notice(completion.notice, READ_MS)
}

/** Shown as a preview before replacing (the replace is also undoable). */
export async function rewriteSelection(
  host: InlineWritingHost,
  editor: Editor,
  view: MarkdownView,
): Promise<void> {
  // Capture the range up front: opening the modal moves focus off the editor.
  const from = editor.getCursor('from')
  const to = editor.getCursor('to')
  const selection = editor.getRange(from, to)
  if (!selection.trim()) {
    new Notice(t('ui.main.selectTheTextToRewriteFirst'))
    return
  }
  if (selection.length > MAX_SELECTION_CHARS) {
    const limit = t('ui.main.inlineSelectionLimit', {
      p0: MAX_SELECTION_CHARS.toLocaleString('en-US'),
    })
    new Notice(`${limit} ${t('ui.main.inlineSelectShorter')}`, READ_MS)
    return
  }
  const instruction = await promptInline(host.app, {
    title: t('ui.main.verbexRewrite'),
    placeholder: t('ui.main.howShouldItBeRevisedExampleMore'),
    ctaText: t('ui.main.rewrite'),
  })
  if (instruction === null) return

  const completion = await generateWithNotice(
    host,
    {
      mode: 'rewrite',
      precedingText: editor.getRange(START, from),
      followingText: textFrom(editor, to),
      selection,
      instruction,
      notePath: view.file?.path ?? null,
    },
    t('ui.main.verbexRewriting'),
    (p0) => t('ui.main.verbexRewriteError', { p0 }),
  )
  if (!completion) return
  const rewritten = completion.text
  if (!rewritten || rewritten === selection) {
    new Notice(t('ui.main.noChanges'))
    return
  }
  const stillThere = () => {
    if (editor.getRange(from, to) === selection) return true
    new Notice(t('ui.main.inlineNoteChanged'), READ_MS)
    return false
  }
  if (!stillThere()) return

  const preview =
    rewritten.length > PREVIEW_CHARS
      ? `${rewritten.slice(0, PREVIEW_CHARS)}…`
      : rewritten
  new ConfirmModal(host.app, {
    title: t('ui.main.verbexRewritePreview'),
    message: t('ui.main.replaceTheSelectionWithTheFollowingN', { p0: preview }),
    ctaText: t('ui.main.replace'),
    onConfirm: () => {
      if (host.isActive() && stillThere()) insert(editor, rewritten, from, to)
    },
  }).open()
}

/** Null when it failed (already reported) or the plugin unloaded. */
async function generateWithNotice(
  host: InlineWritingHost,
  input: InlineWritingInput,
  progress: string,
  failed: (reason: string) => string,
): Promise<InlineCompletion | null> {
  const notice = new Notice(progress, 0)
  try {
    return await host.generate(input)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    new Notice(failed(reason), READ_MS)
    return null
  } finally {
    notice.hide()
  }
}

function textFrom(editor: Editor, from: EditorPosition): string {
  const line = editor.lastLine()
  return editor.getRange(from, { line, ch: editor.getLine(line).length })
}

function insert(
  editor: Editor,
  text: string,
  from: EditorPosition,
  to?: EditorPosition,
): void {
  editor.replaceRange(text, from, to)
  editor.setCursor(editor.offsetToPos(editor.posToOffset(from) + text.length))
}
