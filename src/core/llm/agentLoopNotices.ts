import { modelMarker } from '../../i18n/modelMarkers'
import { L } from '../../i18n/modelText'

export const invalidDirectedCallNotice = (
  directedToolName: string,
  invalidNames: readonly string[],
) =>
  L({
    ko: `${modelMarker('systemNotice', 'ko')} 이번 교정 턴에는 ${directedToolName} 도구만 제공되었습니다. 제공되지 않은 ${[...new Set(invalidNames)].join(', ')} 호출은 실행되지 않았습니다. 반드시 ${directedToolName}만 native tool_call로 호출하세요.`,
    en: `${modelMarker('systemNotice', 'en')} Only ${directedToolName} was provided for this corrective turn. Calls to unavailable tools ${[...new Set(invalidNames)].join(', ')} were not executed. Call only ${directedToolName} using a native tool_call.`,
  })

export const invalidReadOnlyCallNotice = (invalidNames: readonly string[]) => {
  const names = [...new Set(invalidNames)].join(', ')
  return L({
    ko: `${modelMarker('systemNotice', 'ko')} 이번 교정 턴에는 읽기 도구만 제공되었습니다. 제공되지 않은 ${names} 호출은 실행되지 않았습니다. 제공된 읽기 도구 중 하나를 native tool_call로 호출하세요.`,
    en: `${modelMarker('systemNotice', 'en')} Only read tools were provided for this correction turn. The calls to ${names}, which were not provided, were not executed. Call one of the provided read tools with a native tool_call.`,
  })
}

export const REQUIRED_TOOL_CALL_NOTICE = () =>
  L({
    ko: `${modelMarker('systemNotice', 'ko')} 이번 턴은 실제 도구 호출이 필수였지만 tool_call이 없었습니다. 제공된 단일 도구를 native tool_call로 호출하세요.`,
    en: `${modelMarker('systemNotice', 'en')} This turn required an actual tool call, but no tool_call was returned. Call the single provided tool using a native tool_call.`,
  })

export const REQUIRED_ANY_TOOL_CALL_NOTICE = () =>
  L({
    ko: `${modelMarker('systemNotice', 'ko')} 이번 턴은 실제 도구 호출이 필수였지만 tool_call이 없었습니다. 제공된 도구 중 이 요청에 맞는 것을 native tool_call로 호출하세요.`,
    en: `${modelMarker('systemNotice', 'en')} This turn required an actual tool call, but no tool_call was returned. Call one of the provided tools that fits this request using a native tool_call.`,
  })

export function answerSyntaxCorrectionNotice(name: string, problems: string[]) {
  return [
    L({
      ko: `${modelMarker('systemNotice', 'ko')} 답에 보인 ${name} 문법을 그 플러그인의 구문 분석기로 검사했습니다. 아래 선언은 작동하지 않습니다.`,
      en: `${modelMarker('systemNotice', 'en')} The ${name} parser checked the syntax in your answer. The declarations below do not work.`,
    }),
    ...problems,
    L({
      ko: '이 선언만 고쳐 답 전체를 다시 쓰십시오. 범위·형식·상세도를 유지하고, 설명용 자리표시자가 필요하면 백틱 밖에 쓰십시오.',
      en: 'Fix only these declarations and rewrite the full answer. Preserve its scope, format, and level of detail. Put any illustrative placeholders outside backticks.',
    }),
  ].join('\n')
}
