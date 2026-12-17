import errorCodes from '../../../contracts/agentinterop/v2/error-codes.json'
import { L } from '../../i18n/modelText'

import type { JsonValue } from './protocol'

export function browserObservationRequired() {
  return L({
    ko: '매크로 단계에는 실제로 전달된 관측이 필요합니다.',
    en: 'Macro step requires an actually delivered observation.',
  })
}
export function browserPreparationFailed() {
  return L({
    ko: '브라우저 준비에 실패했습니다.',
    en: 'Browser preparation failed.',
  })
}
export function browserDispatchRefused() {
  return L({
    ko: '브라우저 실행이 거절되었습니다.',
    en: 'Browser dispatch refused.',
  })
}
export function changeNotApplied() {
  return L({
    ko: '변경은 적용되지 않았습니다. ',
    en: 'The change was not applied. ',
  })
}
export function browserError(code: JsonValue | undefined): string {
  switch (code) {
    case 'ELEMENT_DISABLED':
      return L({
        ko: ' 요소가 비활성화되어 있습니다.',
        en: ' The element is disabled.',
      })
    case 'ELEMENT_READONLY':
      return L({
        ko: ' 요소가 읽기 전용입니다.',
        en: ' The element is read-only.',
      })
    case 'ELEMENT_NOT_EDITABLE':
      return L({
        ko: ' 요소를 편집할 수 없습니다.',
        en: ' The element is not editable.',
      })
    case 'OBSERVATION_STALE':
      return L({
        ko: ' 관측이 오래되었습니다. 다시 관측하세요.',
        en: ' The observation is stale. Observe again.',
      })
    default:
      if (typeof code === 'string' && errorCodes.errorCodes.includes(code))
        return L({
          ko: ` 입력을 보내기 전에 중단되었습니다. 사유 코드: ${code}.`,
          en: ` Execution stopped before input was dispatched. Reason code: ${code}.`,
        })
      return L({
        ko: ' 입력을 보내기 전에 실행이 중단되었습니다.',
        en: ' Execution stopped before input was dispatched.',
      })
  }
}
