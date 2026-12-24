import { repeatedToolCallKey } from '../../context/repeatedToolCalls'
import { modelMarker } from '../../i18n/modelMarkers'
import { L } from '../../i18n/modelText'
import type { ToolCallRequest } from '../../types/tool-call.types'

import type { AgentToolOutcome } from './toolOutcome'
import { type HeldSaves, unreadCheck } from './unreadCheck'

/** Mechanical protocol limit: tool calls one model response may execute. */
export const MAX_TOOL_CALLS_PER_RESPONSE = 32

export type ToolEffectClass = 'read' | 'write' | 'unknown'
export type ToolEffectSource = (name: string) => ToolEffectClass

export type ResponseCallDecision =
  | { execute: true }
  | { execute: false; reason: 'duplicate_in_response'; firstIndex: number }
  | { execute: false; reason: 'per_response_limit' }
  | { execute: false; reason: 'unread_check'; check: string; save: string }

/**
 * Decides, for each call of one model response, whether the harness runs it.
 * A call is skipped when an earlier read call with the same key ran with no
 * non-read call in between, when it would be the 33rd call to run, or when it
 * saves a file whose check came in the same response. Without an effect source
 * every call is `unknown`, so only the limit applies.
 */
export function planResponseCalls(
  calls: readonly ToolCallRequest[],
  effectOf?: ToolEffectSource,
  held: HeldSaves = new Map(),
): ResponseCallDecision[] {
  const firstRead = new Map<string, number>()
  const reads: ToolCallRequest[] = []
  let executing = 0
  return calls.map((call, index): ResponseCallDecision => {
    const effect = effectOf?.(call.name) ?? 'unknown'
    if (effect === 'read') {
      const first = firstRead.get(repeatedToolCallKey(call))
      if (first !== undefined)
        return {
          execute: false,
          reason: 'duplicate_in_response',
          firstIndex: first,
        }
    }
    if (executing >= MAX_TOOL_CALLS_PER_RESPONSE)
      return { execute: false, reason: 'per_response_limit' }
    const unread =
      effect === 'write' ? unreadCheck(call, reads, held) : undefined
    if (unread) return { execute: false, reason: 'unread_check', ...unread }
    executing += 1
    if (effect === 'read') {
      firstRead.set(repeatedToolCallKey(call), index)
      reads.push(call)
    } else firstRead.clear()
    return { execute: true }
  })
}

export type ResponseCallPlanCounts = {
  calls: number
  notExecuted: number
  duplicate_in_response: number
  per_response_limit: number
  unread_check: number
}

export function responseCallPlanCounts(
  decisions: readonly ResponseCallDecision[],
): ResponseCallPlanCounts {
  const counts = {
    calls: decisions.length,
    notExecuted: 0,
    duplicate_in_response: 0,
    per_response_limit: 0,
    unread_check: 0,
  }
  for (const decision of decisions)
    if (!decision.execute) {
      counts.notExecuted += 1
      counts[decision.reason] += 1
    }
  return counts
}

export function notExecutedOutcome(
  decision: Exclude<ResponseCallDecision, { execute: true }>,
  effect: ToolEffectClass,
): AgentToolOutcome {
  const marker = {
    ko: modelMarker('harnessFact', 'ko'),
    en: modelMarker('harnessFact', 'en'),
  }
  const displayText =
    decision.reason === 'duplicate_in_response'
      ? L({
          ko: `${marker.ko} 같은 응답의 #${decision.firstIndex + 1} 호출과 같은 호출이라 실행하지 않았습니다. 다시 필요하면 다음 응답에서 부르세요.`,
          en: `${marker.en} Not executed: same call as #${decision.firstIndex + 1} in this response. Call it again in the next response if needed.`,
        })
      : decision.reason === 'unread_check'
        ? L({
            ko: `${marker.ko} ${decision.save}를 아직 실행하지 않았습니다. 같은 응답에서 부른 ${decision.check}의 결과를 읽기 전입니다. 위 점검 결과가 사용자의 요청(분량 등)에 맞으면 ${decision.save}를 그대로 다시 호출하세요. 맞지 않으면 먼저 고친 뒤 호출하세요.`,
            en: `${marker.en} ${decision.save} has not run yet: it came in the same response as ${decision.check}, before its result could be read. If the check result above does not meet the user's request (length and so on), fix it first and then call ${decision.save}. If it does, call ${decision.save} again as it is.`,
          })
        : L({
            ko: `${marker.ko} 한 응답의 도구 호출 상한 ${MAX_TOOL_CALLS_PER_RESPONSE}개를 넘어 실행하지 않았습니다. 필요하면 다음 응답에서 나눠 부르세요.`,
            en: `${marker.en} Not executed: exceeded the limit of ${MAX_TOOL_CALLS_PER_RESPONSE} tool calls per response. Split the calls across the next responses if needed.`,
          })
  return {
    status: 'failed',
    terminal: false,
    mutation: 'none',
    mutationScope: 'none',
    notExecuted: decision.reason,
    ...(decision.reason !== 'duplicate_in_response' && effect === 'write'
      ? { notApplied: 'not_executed' as const }
      : {}),
    displayText,
  }
}

/**
 * Runs only the calls the plan allows and returns one result per original
 * call, in order, with a not-executed result in each skipped slot.
 */
export async function runPlannedCalls(
  calls: readonly ToolCallRequest[],
  decisions: readonly ResponseCallDecision[],
  effectOf: ToolEffectSource | undefined,
  run: (calls: ToolCallRequest[]) => Promise<AgentToolOutcome[]>,
): Promise<AgentToolOutcome[]> {
  const toRun = calls.filter((_, index) => decisions[index]?.execute)
  const ran = toRun.length ? await run(toRun) : []
  let next = 0
  return calls.map((call, index) => {
    const decision = decisions[index]
    if (!decision || decision.execute) return ran[next++]
    return notExecutedOutcome(decision, effectOf?.(call.name) ?? 'unknown')
  })
}
