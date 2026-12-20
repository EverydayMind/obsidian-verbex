import { type ModelLocale, getModelLocale } from '../../i18n/modelLocale'
import { modelMarker } from '../../i18n/modelMarkers'
import { L } from '../../i18n/modelText'
export const VERIFICATION_FAILED_MESSAGE = (
  locale: ModelLocale = getModelLocale(),
) =>
  L(
    {
      ko: '같은 워크플로 검증 규칙을 두 번 통과하지 못해 자동 재시도를 중단했습니다. 파일은 적용되지 않았습니다. 검증 오류를 확인하거나 더 큰 tool-calling 모델로 다시 시도하세요.',
      en: `The same workflow validation rule failed twice, so automatic retries stopped. The file was not applied. Check the validation error or retry with a larger tool-calling model.`,
    },
    locale,
  )

export const NO_TOOL_EXECUTION_CLAIM_CORRECTION = (
  locale: ModelLocale = getModelLocale(),
) =>
  [
    L(
      {
        ko: `${modelMarker('systemNotice', 'ko')} 방금 응답에는 실제 tool_call이 없었습니다. 그 응답에서는 어떤 읽기나 파일 변경도 실행되지 않았습니다.`,
        en: `${modelMarker('systemNotice', 'en')} The last response contained no actual tool_call. That response performed no reads or file changes.`,
      },
      locale,
    ),
    L(
      {
        ko: `파일을 바꾸지 않는 필요한 작업(읽기·검색 등)은 제공된 도구가 있으면 JSON 예시나 설명으로 대체하지 말고 실제 도구 호출로 수행하세요.`,
        en: `When a provided tool can do necessary work that does not change files (reads, searches and the like), do it with an actual tool call, not JSON examples or explanations.`,
      },
      locale,
    ),
    L(
      {
        ko: `파일 변경은 사용자가 요청한 작업에 필요한 경우에만 도구로 하세요. 사용자가 요청하지 않은 변경을 제안만 했다면 파일을 바꾸지 말고, 아직 반영되지 않은 제안이라고 밝히세요.`,
        en: `Change files with a tool only when the user's requested task needs it. If you only proposed a change the user did not ask for, do not change the file; say that it is a proposal that has not been applied.`,
      },
      locale,
    ),
  ].join('\n')

export const INVALID_NO_TOOL_RESPONSE_MESSAGE = (
  locale: ModelLocale = getModelLocale(),
) =>
  L(
    {
      ko: '도구 호출을 완료하지 못했습니다. 모델이 실제 tool_call 대신 일반 텍스트를 반복해 자동 실행을 중단했습니다. 도구 호출을 지원하는 모델을 선택하거나 다시 시도하세요.',
      en: `Tool execution could not be completed. The model repeated plain text instead of actual tool_call requests, so automatic execution stopped. Choose a tool-calling model or try again.`,
    },
    locale,
  )

export const ITERATION_BUDGET_MESSAGE = (
  locale: ModelLocale = getModelLocale(),
) =>
  L(
    {
      ko: '자동 반복 한도에 도달하여 작업을 완료하지 못했습니다. 반복 한도를 높이거나 대화를 이어서 진행하세요.',
      en: `The task could not be completed within the automatic iteration limit. Increase the limit or continue the conversation.`,
    },
    locale,
  )
