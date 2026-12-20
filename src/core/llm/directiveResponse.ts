import type { ToolCall } from '../../types/llm/response'
import { CANONICAL_TOOL_MAP } from '../tools/toolDefinitions'

import type { AgentCompletionDirective } from './agentLoop'
import {
  invalidDirectedCallNotice,
  invalidReadOnlyCallNotice,
} from './agentLoopNotices'

/** Reject the complete response before any tool dispatch. */
export function invalidDirectiveResponse(
  directive: AgentCompletionDirective | undefined,
  calls: ToolCall[],
  sentNames: readonly string[],
  isRead?: (name: string) => boolean,
) {
  const canonical = (name: string) => CANONICAL_TOOL_MAP[name] ?? name
  if (directive?.readOnlyTools) {
    // Sent names and the read classification both bound the read-only turn.
    const allowed = new Set(
      sentNames.filter((name) => isRead?.(name) ?? true).map(canonical),
    )
    const invalid = calls.filter(
      (call) => !allowed.has(canonical(call.function.name)),
    )
    if (invalid.length)
      return {
        directive,
        notice: invalidReadOnlyCallNotice(
          invalid.map((call) => call.function.name),
        ),
      }
  }
  const selected = directive?.selectedToolName
  if (!selected) return undefined
  const invalid = calls.filter(
    (call) => canonical(call.function.name) !== canonical(selected),
  )
  if (!invalid.length) return undefined
  return {
    directive: {
      selectedToolName: selected,
      requireToolCall: directive?.requireToolCall,
      requiredArguments: directive?.requiredArguments,
    },
    notice: invalidDirectedCallNotice(
      selected,
      invalid.map((call) => call.function.name),
    ),
  }
}
