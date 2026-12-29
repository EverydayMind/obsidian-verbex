import { L } from '../../i18n/modelText'
import { normalizeVaultPathKey } from '../../security/vaultPathPolicy'
import type { ToolCallRequest } from '../../types/tool-call.types'

import type { toolResultMessage } from './privateToolTranscript'
import type { AgentToolOutcome } from './toolOutcome'
import { replacesWholeFile } from './unappliedEdits'

/** The file and the text that an edit looked for in vain. */
export type MissedEdit = { path: string; oldString: string }

type ToolResultMessage = ReturnType<typeof toolResultMessage>

const SHOWN = 60
const NAMED = 5

function named(edits: readonly MissedEdit[]): string {
  const quotes = edits.slice(0, NAMED).map(({ oldString }) => {
    const line = oldString.trim().split(/\r?\n/)[0]
    const short = line.length > SHOWN || line.length < oldString.trim().length
    return JSON.stringify(line.slice(0, SHOWN) + (short ? '…' : ''))
  })
  if (edits.length > NAMED) quotes.push('…')
  return quotes.join(', ')
}

/**
 * Says at the start of the last message that an edit before it was not applied.
 * A model that sends several edits in one response reads the last result as the
 * outcome of all of them, and goes on with the old text still in the file. Only
 * the message for the model says it; the outcome that the chat shows, the
 * ledgers record and later reads are compared with stays as the tool gave it.
 */
export function tellMissedEdits(
  calls: readonly ToolCallRequest[],
  outcomes: readonly (AgentToolOutcome | undefined)[],
  messages: ToolResultMessage[],
): ToolResultMessage[] {
  const message = messages.at(-1)
  if (typeof message?.content !== 'string') return messages
  const last = calls.findIndex(({ id }) => id === message.tool_call.id)
  const missed = outcomes.slice(0, Math.max(last, 0)).flatMap((outcome, i) => {
    const edit = outcome?.missedEdit
    if (!edit) return []
    const rewritten = outcomes.some(
      (later, j) =>
        j > i &&
        later?.mutation === 'applied' &&
        later.changedPath !== undefined &&
        normalizeVaultPathKey(later.changedPath) ===
          normalizeVaultPathKey(edit.path) &&
        replacesWholeFile(calls[j]),
    )
    return rewritten ? [] : [edit]
  })
  // Structured results are parsed again later, so nothing goes before them.
  if (!missed.length || message.content.trimStart().startsWith('{'))
    return messages
  const count = missed.length
  const lead = L({
    ko: `고치기 ${count}건이 적용되지 않아 그 고침은 파일에 없습니다(old_string ${named(missed)}). 다음 일을 하기 전에 위의 실패 결과대로 바로잡아 다시 보내십시오. `,
    en: `${count} edit(s) were not applied, so the change is not in the file (old_string ${named(missed)}). Before you go on, correct each as its failed result above says and send it again. `,
  })
  // Changed in place: a page version is attached to this very message.
  message.repeatOriginalText ??= message.content
  message.content = `${lead}${message.content}`
  return messages
}
