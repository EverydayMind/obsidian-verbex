import { isAbortError } from '../../utils/llm/retry'
import type { RetryOptions } from '../../utils/llm/retry'

import { ChatInputBudgetError } from './budgetGate'
import type { ChatStepResult } from './chatStep'
import { MAX_OUTPUT_WINDOW_RATIO } from './contextWindow'
import type { CoverageFinalNoticeRoute } from './coverageFinalNotice'

const RETRY_OUTPUT_TOKENS = 32_000
/** A smaller raise would only hit the new limit a little later. */
const MIN_RAISE_RATIO = 1.5
/** The setting's own maximum (setting.types.ts). */
const MAX_RESERVE = 64_000

export type OutputLimitOutcome =
  | 'completed'
  | 'truncated'
  | 'failed'
  /** The request does not fit beside a larger output; nothing was sent. */
  | 'not_sent'

/** Facts about an adopted response that ended at the output limit. */
export type OutputLimitFacts = {
  tokens: number
  retry: 'none' | 'truncated' | 'failed'
  /** Raising the global reserve would raise this model's limit. */
  reserveCanGrow: boolean
}

export type OutputLimits = {
  maxTokens: number
  inputBudget: number
  retry?: RetryOptions
}

/** The limit was reached with nothing usable: no text, or a cut tool call. */
export function needsLargerOutput(
  result: Pick<ChatStepResult, 'finishReason' | 'text' | 'toolCalls'>,
): boolean {
  return (
    result.finishReason === 'length' &&
    (!result.text.trim() || result.toolCalls.length > 0)
  )
}

const windowShare = (contextWindow: number) =>
  Math.floor(contextWindow * MAX_OUTPUT_WINDOW_RATIO)

export function raisedOutputBudget(input: {
  contextWindow: number
  outputBudget: number
}): number | undefined {
  const raised = Math.min(RETRY_OUTPUT_TOKENS, windowShare(input.contextWindow))
  return raised >= input.outputBudget * MIN_RAISE_RATIO ? raised : undefined
}

/**
 * One per agent run. When a response hits the output limit with nothing
 * usable, the same request is sent once more with a larger limit; the loop
 * only ever sees the adopted response.
 */
export function createOutputLimitRetry(deps: {
  route: CoverageFinalNoticeRoute
  contextWindow: number
  configuredReserve: number
  /** Throws when the run is no longer active. */
  assertActive: () => void
  onStart: (maxTokens: number) => void
  onFinish: (event: {
    from: number
    to: number
    outcome: OutputLimitOutcome
  }) => void
  clearText: () => void
}) {
  let used = deps.route !== 'chat' && deps.route !== 'document_job'
  const reserveCanGrow =
    deps.configuredReserve <
    Math.min(MAX_RESERVE, windowShare(deps.contextWindow))

  const withFacts = (
    result: ChatStepResult,
    tokens: number,
    retry: OutputLimitFacts['retry'],
    settingHelps = reserveCanGrow,
  ): ChatStepResult =>
    result.finishReason === 'length'
      ? {
          ...result,
          outputLimit: { tokens, retry, reserveCanGrow: settingHelps },
        }
      : result

  return async (
    limits: OutputLimits,
    send: (limits: OutputLimits) => Promise<ChatStepResult>,
  ): Promise<ChatStepResult> => {
    const first = await send(limits)
    const from = limits.maxTokens
    const to = raisedOutputBudget({
      contextWindow: deps.contextWindow,
      outputBudget: from,
    })
    if (used || !to || !needsLargerOutput(first))
      return withFacts(first, from, 'none')
    deps.assertActive()
    used = true
    deps.onStart(to)
    try {
      const second = await send({
        maxTokens: to,
        inputBudget: deps.contextWindow - to,
        retry: { numOfAttempts: 1 },
      })
      // The first response had a finish reason, so one without it was cut off.
      if (second.finishReason && second.finishReason !== 'error') {
        const truncated = second.finishReason === 'length'
        deps.onFinish({
          from,
          to,
          outcome: truncated ? 'truncated' : 'completed',
        })
        return withFacts(second, to, 'truncated')
      }
    } catch (error) {
      if (isAbortError(error)) throw error
      if (error instanceof ChatInputBudgetError) {
        deps.onFinish({ from, to, outcome: 'not_sent' })
        return withFacts(first, from, 'none', false)
      }
    }
    deps.assertActive()
    deps.clearText()
    deps.onFinish({ from, to, outcome: 'failed' })
    return withFacts(first, from, 'failed')
  }
}
