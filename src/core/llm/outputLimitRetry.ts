import type { LLMProviderType } from '../../types/provider.types'
import { isAbortError } from '../../utils/llm/retry'
import type { RetryOptions } from '../../utils/llm/retry'

import { ChatInputBudgetError } from './budgetGate'
import type { ChatStepResult } from './chatStep'
import type { CoverageFinalNoticeRoute } from './coverageFinalNotice'
import { raisedOutputBudget, suggestedOutputLimit } from './outputLimitRaise'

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
  /** A larger limit this model's window allows, worth setting for the model. */
  raiseTo?: number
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

/**
 * Each retry has its own allowance per run. Only the original response
 * can trigger one, even if the second would qualify for the other.
 */
export function createCompletionRetry(deps: {
  route: CoverageFinalNoticeRoute
  contextWindow: number
  providerType?: LLMProviderType
  /** A limit the user set for this model is a ceiling, so nothing is resent. */
  modelLimit?: number
  /** Throws when the run is no longer active. */
  assertActive: () => void
  onEmptyFinish: (outcome: OutputLimitOutcome) => void
  onStart: (maxTokens: number) => void
  onFinish: (event: {
    from: number
    to: number
    outcome: OutputLimitOutcome
  }) => void
  clearText: () => void
}) {
  let emptyUsed = deps.route !== 'chat' && deps.route !== 'document_job'
  const canRaise = deps.providerType !== 'chatgpt'
  let limitUsed = !canRaise || emptyUsed || deps.modelLimit !== undefined

  const { contextWindow } = deps
  const withFacts = (
    result: ChatStepResult,
    tokens: number,
    retry: OutputLimitFacts['retry'],
    largerFits = true,
  ): ChatStepResult =>
    canRaise && result.finishReason === 'length'
      ? {
          ...result,
          outputLimit: {
            tokens,
            retry,
            raiseTo: largerFits
              ? suggestedOutputLimit({ contextWindow, outputBudget: tokens })
              : undefined,
          },
        }
      : result

  return async (
    limits: OutputLimits,
    send: (limits: OutputLimits) => Promise<ChatStepResult>,
  ): Promise<ChatStepResult> => {
    const first = await send(limits)
    const from = limits.maxTokens
    const empty =
      !emptyUsed &&
      !!first.finishReason &&
      first.finishReason !== 'length' &&
      first.finishReason !== 'error' &&
      !first.text.trim() &&
      !first.toolCalls.length
    const to = empty
      ? from
      : raisedOutputBudget({ contextWindow, outputBudget: from })
    if (!to || (!empty && (limitUsed || !needsLargerOutput(first))))
      return withFacts(first, from, 'none')
    deps.assertActive()
    if (empty) emptyUsed = true
    else {
      limitUsed = true
      deps.onStart(to)
    }
    const finish = (outcome: OutputLimitOutcome) => {
      if (empty) deps.onEmptyFinish(outcome)
      else deps.onFinish({ from, to, outcome })
    }
    let second: ChatStepResult | undefined
    try {
      second = await send({
        maxTokens: to,
        inputBudget: empty ? limits.inputBudget : contextWindow - to,
        retry: { numOfAttempts: 1 },
      })
    } catch (error) {
      if (isAbortError(error)) throw error
      if (error instanceof ChatInputBudgetError) {
        deps.assertActive()
        finish('not_sent')
        return withFacts(first, from, 'none', false)
      }
    }
    deps.assertActive()
    if (second?.finishReason && second.finishReason !== 'error') {
      finish(second.finishReason === 'length' ? 'truncated' : 'completed')
      return withFacts(second, to, empty ? 'none' : 'truncated')
    }
    deps.clearText()
    finish('failed')
    return withFacts(first, from, 'failed')
  }
}
