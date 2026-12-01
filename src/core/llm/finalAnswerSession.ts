import { L } from '../../i18n/modelText'
import type { ToolCallRequest } from '../../types/tool-call.types'
import { isAbortError } from '../../utils/llm/retry'

import type { AgentLoopDeps, AgentLoopResult } from './agentLoop'
import { VERIFICATION_FAILED_MESSAGE } from './agentLoopCompletionMessages'
import { createAnswerSyntaxCheck } from './answerSyntaxCheck'
import {
  coverageFinalRoute,
  createCoverageNoticeSession,
} from './coverageFinalNotice'
import {
  type MutationLogEntry,
  unreportedMutationFailureFacts,
} from './mutationFailureFacts'

type FinalResult = Omit<AgentLoopResult, 'mutations'>
type FinalContext = Pick<
  FinalResult,
  'messages' | 'toolCalls' | 'iterations' | 'evidence'
> & {
  appendNotApplied: (text: string) => string
}

function completed(
  { appendNotApplied, ...ctx }: FinalContext,
  answer: string,
): FinalResult {
  return {
    ...ctx,
    finalText: appendNotApplied(answer),
    stoppedReason: 'completed',
  }
}

export function createFinalAnswerSession(deps: AgentLoopDeps) {
  const coverage = createCoverageNoticeSession(deps)
  const syntax = createAnswerSyntaxCheck(deps)
  let answerBeforeCorrection: string | undefined

  return {
    recordOutcome: coverage.recordOutcome,
    flushAudit: coverage.flushAudit,
    hasFallback: () => answerBeforeCorrection !== undefined,
    noteA13(
      iteration: number,
      maxIterations: number,
      hasDirective: boolean,
      calls: readonly ToolCallRequest[],
    ) {
      const route = coverageFinalRoute(deps, calls)
      coverage.noteA13(iteration, maxIterations, hasDirective, route)
      syntax.noteA13()
    },
    inspect(
      answer: string,
      iteration: number,
      maxIterations: number,
      hasDirective: boolean,
      calls: readonly ToolCallRequest[],
    ) {
      const route = coverageFinalRoute(deps, calls)
      const coverageNotice = coverage.maybeNotice(
        iteration,
        maxIterations,
        hasDirective,
        route,
      )
      const checked = syntax.inspect(answer, {
        route,
        hasDirective: hasDirective || !!deps.initialDirective,
        coverageNotice: !!coverageNotice,
        canContinue: iteration < maxIterations - 1,
      })
      const notice = coverageNotice ?? checked.notice
      if (notice) answerBeforeCorrection = checked.answer
      return { notice, answer: checked.answer }
    },
    async completeOrFallback<T>(
      completeFn: () => Promise<T>,
      makeFallback: () => FinalResult,
    ): Promise<{ ok: true; value: T } | { ok: false; result: FinalResult }> {
      if (answerBeforeCorrection !== undefined) deps.assertActive?.()
      try {
        return { ok: true, value: await completeFn() }
      } catch (error) {
        if (answerBeforeCorrection === undefined) throw error
        deps.assertActive?.()
        if (
          isAbortError(error) ||
          (error instanceof DOMException && error.name === 'AbortError')
        )
          throw error
        return { ok: false, result: makeFallback() }
      }
    },
    fallbackResult(
      ctx: FinalContext,
      mutationProgress: ReadonlyMap<string, { status: string; text: string }>,
      mutationLog: readonly MutationLogEntry[],
    ): FinalResult {
      deps.assertActive?.()
      const a13Facts = unreportedMutationFailureFacts(
        mutationProgress,
        mutationLog,
      )
      const base = answerBeforeCorrection ?? ''
      coverage.flushAudit(true)
      return completed(
        ctx,
        a13Facts
          ? [base.trimEnd(), a13Facts].filter(Boolean).join('\n\n')
          : base,
      )
    },
    async finish(
      ctx: FinalContext,
      rawAnswer: string,
      answer: string,
    ): Promise<FinalResult> {
      const failure = deps.validateFinalOutput?.(rawAnswer)
      if (!failure) return completed(ctx, answer)

      const accepted = await deps.confirmValidationOverride?.({
        failureMessage: failure,
        attempt: 1,
        reason: 'validation_failed',
      })
      if (accepted)
        return {
          ...completed(
            ctx,
            L({
              ko: `[검증 예외 수용]\n${answer}`,
              en: `[Validation exception accepted]\n${answer}`,
            }),
          ),
          validationOverridden: true,
        }
      const { appendNotApplied: _appendNotApplied, ...resultContext } = ctx
      return {
        ...resultContext,
        finalText: [
          VERIFICATION_FAILED_MESSAGE(),
          '',
          failure,
          '',
          L({ ko: '[모델 출력]', en: '[Model output]' }),
          answer,
        ].join('\n'),
        stoppedReason: 'failed',
        failureReason: 'verification_failed',
      }
    },
  }
}
