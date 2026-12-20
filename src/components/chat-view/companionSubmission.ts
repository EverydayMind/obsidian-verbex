import type {
  ChatSkillContextItem,
  ChatUserMessage,
  ChatWorkflowContextItem,
} from '../../types/chat'

/**
 * Reattaches the host-authored companion context when a pending skill/workflow
 * selection is confirmed. Keeping this as a pure boundary makes it explicit
 * that Proceed changes only selection metadata, never the one-shot edit scope.
 */
export function buildConfirmedSelectionSubmission(
  rawInputMessage: ChatUserMessage,
  skillContext: ChatSkillContextItem[],
  workflowContext: ChatWorkflowContextItem[],
  unavailableSkillIds?: string[],
): { message: ChatUserMessage; unavailableSkillIds?: string[] } {
  return {
    message: { ...rawInputMessage, skillContext, workflowContext },
    ...(unavailableSkillIds?.length ? { unavailableSkillIds } : {}),
  }
}
