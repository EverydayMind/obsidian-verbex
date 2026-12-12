import { t } from '../../i18n'
import { L } from '../../i18n/modelText'

import type { ChatStepResult } from './chatStep'

/** What a person reads when a response stopped at the output limit. */
export function outputLimitNotice(
  result: Pick<ChatStepResult, 'text' | 'toolCalls' | 'outputLimit'>,
): string {
  const limit = result.outputLimit
  const tokens = limit?.tokens.toLocaleString('en-US')
  const at = L({
    ko: tokens ? `출력 한도(${tokens} 토큰)` : '출력 한도',
    en: tokens ? `the output limit (${tokens} tokens)` : 'the output limit',
  })
  const calling = result.toolCalls.length > 0
  const partial = !calling && !!result.text.trim()
  const sentences = [
    partial
      ? L({
          ko: `${at}에서 응답이 잘렸습니다.`,
          en: `The response was cut off at ${at}.`,
        })
      : calling
        ? L({
            ko: `도구 호출을 적다가 ${at}가 찼습니다. 이 호출은 실행하지 않았습니다.`,
            en: `The model reached ${at} while writing a tool call. That call was not run.`,
          })
        : L({
            ko: `답이 나오기 전에 ${at}가 찼습니다. 추론이 긴 모델에서 생깁니다.`,
            en: `The model reached ${at} before writing an answer. This happens with models that reason at length.`,
          }),
    limit?.retry === 'truncated' &&
      L({
        ko: '한도를 올려 다시 요청했지만 또 찼습니다.',
        en: 'A second request with a higher limit filled up as well.',
      }),
    limit?.retry === 'failed' &&
      L({
        ko: '더 큰 한도로 다시 요청했지만 실패했습니다.',
        en: 'A second request with a higher limit failed.',
      }),
    partial
      ? L({
          ko: '이어서 써 달라고 요청하거나, 요청을 나눠 보내 주세요.',
          en: 'Ask the model to continue, or split the request into smaller ones.',
        })
      : L({
          ko: '기간·폴더·항목 수를 나눠 요청해 주세요.',
          en: 'Split the request by period, folder, or number of items.',
        }),
    // A larger request that failed may have passed the model's own maximum.
    limit?.reserveCanGrow &&
      limit.retry === 'none' &&
      L({
        ko: `자주 생기면 설정 › 고급의 "${t('settings.context.reservedOutputTokens.name')}" 값을 올리세요.`,
        en: `If this happens often, raise "${t('settings.context.reservedOutputTokens.name')}" under Settings › Advanced.`,
      }),
  ]
  return [
    result.text.trim() && result.text,
    sentences.filter(Boolean).join(' '),
  ]
    .filter(Boolean)
    .join('\n\n')
}
