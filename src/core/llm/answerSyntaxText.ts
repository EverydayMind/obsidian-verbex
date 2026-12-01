import type { AnswerCheckCode } from '../../../contracts/agentinterop/answer-check-v1/protocol'
import { L } from '../../i18n/modelText'

const descriptions: Record<AnswerCheckCode, () => string> = {
  not_closed: () =>
    L({
      ko: '선언 뒤에 다른 글자가 붙어 그려지지 않습니다.',
      en: 'Trailing text prevents the declaration from rendering.',
    }),
  block_only_inline: () =>
    L({
      ko: '코드 블록에서만 쓰는 종류를 인라인 코드에 썼습니다.',
      en: 'This type requires a code block and was used inline.',
    }),
  unknown_type: () =>
    L({
      ko: '플러그인이 모르는 필드 종류입니다.',
      en: 'The plugin does not recognize this field type.',
    }),
  invalid_argument: () =>
    L({
      ko: '모르는 인자이거나 인자 형식이 틀렸습니다.',
      en: 'An argument is unknown or has an invalid format.',
    }),
  parse_error: () =>
    L({
      ko: '선언의 구문을 분석할 수 없습니다.',
      en: 'The declaration could not be parsed.',
    }),
  block_invalid: () =>
    L({
      ko: '플러그인 코드 블록의 검증에 실패했습니다.',
      en: 'The plugin code block did not pass validation.',
    }),
  not_wrapped: () =>
    L({
      ko: '붙여 넣을 샘플 안에서 선언을 백틱으로 감싸지 않아 그려지지 않습니다.',
      en: 'In the sample to paste, the declaration is not wrapped in backticks, so it does not render.',
    }),
}

/** Host-written fixed description of an answer-check-v1 code (no provider text). */
export const answerSyntaxDescription = (code: AnswerCheckCode): string =>
  descriptions[code]()
