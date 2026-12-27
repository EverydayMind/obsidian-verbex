import type { RepeatedToolCalls } from '../context/repeatedToolCalls'
import type { AgentToolExecutor, AgentToolOutcome } from '../core/llm/agentLoop'
import { afterPauseOutcome, stopsToolSequence } from '../core/llm/toolSequence'
import { UnappliedEdits } from '../core/llm/unappliedEdits'
import { isJobTool } from '../core/tools/jobToolDispatch'
import type { ToolCallRequest } from '../types/tool-call.types'

import { refusedTool } from './toolExposureRefusal'

export async function observeSequentialResults(
  calls: readonly ToolCallRequest[],
  results: AgentToolOutcome[],
  repeats: RepeatedToolCalls,
  signal?: AbortSignal,
): Promise<AgentToolOutcome[]> {
  const observed: AgentToolOutcome[] = []
  let stopped = false
  for (let i = 0; i < results.length; i++) {
    const result = results[i]
    observed.push(
      stopped || result.notExecuted
        ? result
        : await repeats.observe(calls[i], result),
    )
    if (
      result.status === 'paused' ||
      signal?.aborted ||
      (calls[i].name === 'save_format_decomposition' &&
        result.terminal &&
        (result.mutation === 'partial' || result.mutation === 'unknown'))
    )
      stopped = true
  }
  return observed
}

export async function executeSelectedCalls(
  calls: readonly ToolCallRequest[],
  execute: AgentToolExecutor,
  allowed: ReadonlySet<string>,
  signal?: AbortSignal,
  refuse: (name: string) => AgentToolOutcome | Promise<AgentToolOutcome> = (
    name,
  ) => refusedTool(name, 'undetermined'),
): Promise<AgentToolOutcome[]> {
  const results: AgentToolOutcome[] = []
  const unapplied = new UnappliedEdits()
  let paused = false
  for (const call of calls) {
    if (paused || signal?.aborted) {
      results.push(afterPauseOutcome())
      continue
    }
    const held = allowed.has(call.name) ? unapplied.hold(call) : undefined
    if (held) {
      results.push(held)
      continue
    }
    const outcome = allowed.has(call.name)
      ? await execute(call)
      : await refuse(call.name)
    unapplied.observe(call, outcome)
    results.push(outcome)
    paused = stopsToolSequence(call, outcome)
  }
  return results
}

/** These tools are owned by the formal executor, not localTools. */
export function requiresSequentialExecutor(
  calls: readonly ToolCallRequest[],
  pathConflict: boolean,
  providerHasTool: (name: string) => boolean,
): boolean {
  return (
    pathConflict ||
    calls.some(
      (call) =>
        call.name === 'restore_last_change' ||
        isJobTool(call.name) ||
        providerHasTool(call.name),
    )
  )
}
