import { L } from '../../i18n/modelText'
import type { ChatStepResult } from '../llm/chatStep'
import { raiseLimitAdvice, suggestedOutputLimit } from '../llm/outputLimitRaise'

/**
 * The text of one transformed chunk. A chunk whose response did not finish is
 * refused here, before either engine stores it: kept, it would go into the file
 * with its end missing and nothing would say so. The request offers no tools,
 * so `stop` is the only named ending; some servers name none.
 *
 * The facts under an answer keep only the start of a tool result, so the cause
 * and the remedy come first.
 */
export function finishedChunkText(
  step: Pick<ChatStepResult, 'text' | 'finishReason'>,
  request: { modelId: string; contextWindow: number; outputBudget: number },
  canRaiseLimit = true,
): string {
  const reason = step.finishReason
  if (!reason || reason === 'stop') return step.text
  const unchanged = L({
    ko: `파일은 그대로입니다(모델: ${request.modelId}).`,
    en: `The file is unchanged (model: ${request.modelId}).`,
  })
  if (reason !== 'length') {
    const stopped = L({
      ko: `응답이 끝나지 않아(${reason}) 멈췄습니다.`,
      en: `A response did not finish (${reason}).`,
    })
    throw new Error(`${stopped} ${unchanged}`)
  }
  const tokens = request.outputBudget.toLocaleString('en-US')
  const cut = L({
    ko: `응답이 출력 한도${canRaiseLimit ? `(${tokens} 토큰)` : ''}에서 잘려 멈췄습니다.`,
    en: `A response hit the output limit${canRaiseLimit ? ` (${tokens} tokens)` : ''}.`,
  })
  const raiseTo = canRaiseLimit ? suggestedOutputLimit(request) : undefined
  const remedy =
    raiseTo === undefined
      ? L({
          ko: '출력 한도가 더 큰 모델을 고르거나 파일을 나눠 주세요.',
          en: 'Choose a model with a larger output limit, or split the file.',
        })
      : `${L({ ko: '', en: 'To finish, ' })}${raiseLimitAdvice(raiseTo)}`
  throw new Error(`${cut} ${remedy} ${unchanged}`)
}
