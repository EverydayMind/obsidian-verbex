import { modelMarker } from '../i18n/modelMarkers'
import { L } from '../i18n/modelText'
import type { TurnRecord } from '../runstate/turnLedger'

/**
 * A model that ran out of iterations otherwise resumes that work when the user
 * asks for something else. A bare continuation has its own reminder.
 */
export function unfinishedPreviousTurn(
  plan: { bareContinuation: boolean; previousSubmittedTurnId?: string },
  last: TurnRecord | undefined,
): string | null {
  if (
    plan.bareContinuation ||
    !last ||
    last.turnId !== plan.previousSubmittedTurnId ||
    last.stoppedReason !== 'max_iterations'
  )
    return null
  return L({
    ko: `${modelMarker('hostFact', 'ko')} 앞 턴의 요청은 완료하지 못하고 끝났습니다. 아래 사용자 요청이 그 일을 이어서 하라는 말이 아니면 아래 요청만 처리합니다.`,
    en: `${modelMarker('hostFact', 'en')} The request of the previous turn ended without being completed. Unless the user request below asks to continue it, handle only the request below.`,
  })
}
