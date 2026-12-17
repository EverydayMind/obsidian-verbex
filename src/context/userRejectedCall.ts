import type { AgentToolOutcome } from '../core/llm/toolOutcome'
import { modelMarker } from '../i18n/modelMarkers'
import { L } from '../i18n/modelText'
import type { ToolCallRequest } from '../types/tool-call.types'

import { repeatedToolCallKey } from './repeatedToolCalls'

export function hasDuplicateCalls(calls: ToolCallRequest[]): boolean {
  return new Set(calls.map(repeatedToolCallKey)).size !== calls.length
}

export class UserRejectedCalls {
  private readonly keys = new Map<string, AgentToolOutcome>()

  blocked(call: ToolCallRequest): boolean {
    return this.keys.has(repeatedToolCallKey(call))
  }

  note(call: ToolCallRequest, outcome: AgentToolOutcome): void {
    if (outcome.userRejected) this.keys.set(repeatedToolCallKey(call), outcome)
  }

  outcome(call: ToolCallRequest): AgentToolOutcome {
    return blockedUserRejectedCall(this.keys.get(repeatedToolCallKey(call)))
  }

  batchItem(
    call: ToolCallRequest,
    record: (
      call: ToolCallRequest,
      outcome: AgentToolOutcome,
    ) => AgentToolOutcome,
  ) {
    return {
      call,
      verificationFailure: undefined,
      result: {
        kind: 'outcome' as const,
        outcome: record(call, this.outcome(call)),
      },
    }
  }
}

export function blockedUserRejectedCall(
  previous?: AgentToolOutcome,
): AgentToolOutcome {
  // The blocked result keeps the scope and key of the remembered rejection
  // (none when it had none). Without one it is a Vault change, as before.
  const scope = previous ? previous.mutationScope : 'vault'
  return {
    status: 'rejected',
    terminal: true,
    mutation: 'none',
    ...(scope !== undefined ? { mutationScope: scope } : {}),
    ...(previous?.mutationKey !== undefined
      ? { mutationKey: previous.mutationKey }
      : {}),
    userRejected: true,
    displayText: blockedText(scope),
  }
}

function blockedText(scope: AgentToolOutcome['mutationScope']): string {
  if (scope === 'vault')
    return L({
      ko: `이 턴에서 사용자가 이미 거절한 변경과 같아 다시 묻지 않았습니다. 파일은 바뀌지 않았습니다.\n${modelMarker('harnessFact', 'ko')} 사용자가 이 변경을 거절했습니다. 파일은 바뀌지 않았습니다. 같은 변경이나 표현만 바꾼 변경을 다시 제안하지 마십시오. 다른 변경이 필요한지 모르면 먼저 사용자에게 물으십시오.`,
      en: `This change matches one the user already rejected this turn, so approval was not requested again. The file was not changed.\n${modelMarker('harnessFact', 'en')} The user rejected this change. The file was not changed. Do not propose the same change or a reworded version again. If you do not know whether another change is needed, ask the user first.`,
    })
  if (scope === 'provider_session')
    return L({
      ko: `이 턴에서 사용자가 이미 거절한 작업본 편집과 같아 다시 묻지 않았습니다. 작업본은 바뀌지 않았습니다.\n${modelMarker('harnessFact', 'ko')} 사용자가 이 편집을 거절했습니다. 작업본은 바뀌지 않았습니다. 같은 편집이나 표현만 바꾼 편집을 다시 제안하지 마십시오. 다른 편집이 필요한지 모르면 먼저 사용자에게 물으십시오.`,
      en: `This edit matches one the user already rejected this turn, so approval was not requested again. The working copy was not changed.\n${modelMarker('harnessFact', 'en')} The user rejected this edit. The working copy was not changed. Do not propose the same edit or a reworded version again. If you do not know whether another edit is needed, ask the user first.`,
    })
  return L({
    ko: `이 턴에서 사용자가 이미 거절한 호출과 같아 다시 묻지 않았습니다. 이 호출은 실행하지 않았습니다.\n${modelMarker('harnessFact', 'ko')} 사용자가 이 호출을 거절했습니다. 같은 호출이나 표현만 바꾼 호출을 다시 하지 마십시오. 다른 작업이 필요한지 모르면 먼저 사용자에게 물으십시오.`,
    en: `This call matches one the user already rejected this turn, so approval was not requested again. The call was not executed.\n${modelMarker('harnessFact', 'en')} The user rejected this call. Do not make the same call or a reworded version again. If you do not know whether something else is needed, ask the user first.`,
  })
}
