import { L } from '../../i18n/modelText'
import type { ToolCallRequest } from '../../types/tool-call.types'

import type { AgentToolOutcome } from './toolOutcome'

export function stopsToolSequence(
  call: ToolCallRequest,
  result: AgentToolOutcome,
): boolean {
  return (
    !result.notExecuted &&
    (result.status === 'paused' ||
      (call.name === 'save_format_decomposition' &&
        result.terminal &&
        (result.mutation === 'partial' || result.mutation === 'unknown')))
  )
}

export function afterPauseOutcome(): AgentToolOutcome {
  return {
    status: 'paused',
    terminal: true,
    mutation: 'none',
    mutationScope: 'none',
    notExecuted: 'after_pause',
    displayText: L({
      ko: '중단 후 이 도구는 실행하지 않았습니다.',
      en: 'This tool was not executed after the run stopped.',
    }),
  }
}
