import type { AgentRunResult } from '../../core/census/AgentRunResult'

export function iterationNoticeKey(
  result: Pick<AgentRunResult, 'failureReason' | 'iterationLimit'>,
) {
  return result.failureReason === 'iteration_budget' &&
    result.iterationLimit?.cappedBySimple
    ? ('ui.useChatStreamManager.simplePromptLevelCapsAutoToolRuns' as const)
    : ('ui.useChatStreamManager.increaseMaxAutoToolRequestsInSettings' as const)
}
