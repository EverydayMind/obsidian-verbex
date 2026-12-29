import { contextBoundary } from '../../i18n/modelMarkers'
import type {
  ConnectorDisclosure,
  RequestMessage,
} from '../../types/llm/request'

import type { DraftCheckKind } from './draftCheckKinds'

/** What the active Skills want checked in the notes they save. */
export function requestedDraftChecks(
  skills: readonly { checkDraft?: readonly DraftCheckKind[] }[] | undefined,
): DraftCheckKind[] {
  return [...new Set((skills ?? []).flatMap((skill) => skill.checkDraft ?? []))]
}

/** The vault text that was sent along with the request, if there was any. */
export function attachedVaultText(
  messages: readonly RequestMessage[],
): { text: string; disclosure?: ConnectorDisclosure } | undefined {
  const turn = messages.filter((message) => message.role === 'user').at(-1)
  if (turn?.role !== 'user') return undefined
  const text =
    typeof turn.content === 'string'
      ? turn.content
      : turn.content
          .flatMap((part) => (part.type === 'text' ? [part.text] : []))
          .join('\n')
  const start = contextBoundary(text)
  return start < 0
    ? undefined
    : { text: text.slice(start).trim(), disclosure: turn.disclosure }
}
