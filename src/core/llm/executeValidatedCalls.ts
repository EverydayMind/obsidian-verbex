import { L } from '../../i18n/modelText'
import type { ToolCallRequest } from '../../types/tool-call.types'

import type { AgentLoopDeps } from './agentLoop'
import { executeHumanSeedCalls, sequential } from './agentSeedCalls'
import { withDirectedRecoveryFact } from './invalidToolArguments'
import { missingToolExecutionResult } from './mutationFailureFacts'
import {
  planResponseCalls,
  responseCallPlanCounts,
  runPlannedCalls,
} from './responseCallPlan'
import type { AgentToolOutcome } from './toolOutcome'
import { heldSavesOf } from './unreadCheck'

/** Outcomes of calls that actually ran with host-directed arguments. */
const directedRuns = new WeakSet<AgentToolOutcome>()

export function appendDirectedRecoveryFacts(
  results: AgentToolOutcome[],
  executed: AgentToolOutcome[],
  calls: ToolCallRequest[],
  invalid: Map<ToolCallRequest, AgentToolOutcome | undefined>,
  directed: boolean,
): AgentToolOutcome[] {
  if (!directed) return results
  // The fact says which arguments ran; it holds for a failed run too, but not for a missing result.
  return results.map((outcome, index) =>
    invalid.get(calls[index]) &&
    directedRuns.has(executed[index]) &&
    !outcome.notExecuted
      ? withDirectedRecoveryFact(outcome)
      : outcome,
  )
}

export async function executePreparedCalls(
  calls: ToolCallRequest[],
  invalid: Map<ToolCallRequest, AgentToolOutcome | undefined>,
  directed: boolean,
  seed: boolean,
  deps: AgentLoopDeps,
): Promise<AgentToolOutcome[]> {
  const executed = await executeValidatedCalls(
    calls,
    invalid,
    directed,
    seed,
    deps,
  )
  const prepared = deps.prepareToolResults
    ? await deps.prepareToolResults(executed)
    : executed
  const results = appendDirectedRecoveryFacts(
    prepared,
    executed,
    calls,
    invalid,
    directed,
  )
  return deps.turnRoom ? deps.turnRoom.fit(calls, results) : results
}

export async function executeValidatedCalls(
  calls: ToolCallRequest[],
  invalidArguments: Map<ToolCallRequest, AgentToolOutcome | undefined>,
  directed: boolean,
  seed: boolean,
  deps: AgentLoopDeps,
): Promise<AgentToolOutcome[]> {
  const run = async (selected: ToolCallRequest[]) => {
    if (seed) return executeHumanSeedCalls(selected, deps)
    if (deps.turnRoom) await deps.turnRoom.prepareCalls(selected)
    return selected.length > 1 && deps.executeToolBatch
      ? deps.executeToolBatch(selected)
      : sequential(selected, deps.executeTool)
  }
  const runnable = directed
    ? calls
    : calls.filter((call) => !invalidArguments.get(call))
  const plan = seed
    ? undefined
    : planResponseCalls(runnable, deps.toolEffect, heldSavesOf(deps)).map(
        (decision) =>
          !decision.execute && decision.reason === 'duplicate_in_response'
            ? {
                ...decision,
                firstIndex: calls.indexOf(runnable[decision.firstIndex]),
              }
            : decision,
      )
  if (plan) {
    const counts = responseCallPlanCounts(plan)
    if (counts.notExecuted) deps.onResponseCallPlanAudit?.(counts)
  }
  const ran = plan
    ? await runPlannedCalls(runnable, plan, deps.toolEffect, run)
    : runnable.length
      ? await run(runnable)
      : []
  let index = 0
  return calls.map((call) => {
    const invalid = invalidArguments.get(call)
    if (invalid && !directed)
      return markNotExecuted(invalid, deps.toolEffect?.(call.name))
    const outcome = ran[index++]
    if (!outcome) return missingToolExecutionResult()
    if (invalid && !outcome.notExecuted) directedRuns.add(outcome)
    // markNotExecuted returns the same object for an outcome that ran.
    return markNotExecuted(outcome, deps.toolEffect?.(call.name))
  })
}

function markNotExecuted(
  outcome: AgentToolOutcome,
  effect?: string,
): AgentToolOutcome {
  if (!outcome.notExecuted || outcome.userRejected || effect !== 'write')
    return outcome
  return {
    ...outcome,
    displayText:
      L({
        ko: '변경은 적용되지 않았습니다. ',
        en: 'The change was not applied. ',
      }) + outcome.displayText,
  }
}
