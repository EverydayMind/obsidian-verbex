import { type ModelLocale, getModelLocale } from '../../i18n/modelLocale'
import { L } from '../../i18n/modelText'
import { PromptLevel } from '../../types/prompt-level.types'

import { type AgentLoopResult, DEFAULT_MAX_ITERATIONS } from './agentLoop'
import { ITERATION_BUDGET_MESSAGE } from './agentLoopCompletionMessages'
import { simpleIterationCeiling } from './modelSelection'

export function iterationLimitFact(
  promptLevel: PromptLevel | undefined,
  setting: number | undefined,
  applied: number | undefined,
  request: string,
) {
  const actual = applied ?? DEFAULT_MAX_ITERATIONS
  return {
    applied: actual,
    setting: setting ?? DEFAULT_MAX_ITERATIONS,
    cappedBySimple:
      promptLevel === PromptLevel.Simple &&
      actual === simpleIterationCeiling(request),
  }
}

export const SIMPLE_ITERATION_BUDGET_MESSAGE = (
  applied: number,
  locale: ModelLocale = getModelLocale(),
) =>
  L(
    {
      ko: `자동 반복 한도에 도달하여 작업을 완료하지 못했습니다. 이 모델은 시스템 프롬프트 수준이 '간단히'라서 자동 도구 실행이 ${applied}회까지입니다. 모델 설정에서 수준을 '기본값'으로 바꾸거나 대화를 이어서 진행하세요.`,
      en: `The task could not be completed within the automatic iteration limit. This model's system prompt level is 'simple', so automatic tool runs stop at ${applied}. Switch the level to 'default' in the model settings or continue the conversation.`,
    },
    locale,
  )

export function withSimpleIterationNotice<T extends AgentLoopResult>(
  result: T,
  fact: ReturnType<typeof iterationLimitFact>,
): T {
  return result.failureReason === 'iteration_budget' &&
    !result.repeatedTool &&
    fact.cappedBySimple
    ? {
        ...result,
        // The files that this run changed are listed after the message.
        finalText: result.finalText.replace(ITERATION_BUDGET_MESSAGE(), () =>
          SIMPLE_ITERATION_BUDGET_MESSAGE(fact.applied),
        ),
      }
    : result
}
