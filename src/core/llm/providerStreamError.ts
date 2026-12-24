import { L } from '../../i18n/modelText'
import { HttpRequestError } from '../../utils/llm/httpTransport'

const MAX_LENGTH = 300

/**
 * A busy or timed-out provider behind a gateway that had already answered 200
 * to keep the connection open: the status comes inside the stream instead. It
 * is the same failure as that status on the response itself, so it takes the
 * same retry, but only while the model has sent nothing yet.
 */
export function lateHttpError(
  chunk: unknown,
  apiKey?: string,
): HttpRequestError | undefined {
  const error =
    typeof chunk === 'object' && chunk !== null && 'error' in chunk
      ? chunk.error
      : undefined
  const status =
    typeof error === 'object' && error !== null && 'code' in error
      ? Number(error.code)
      : NaN
  return status === 429 || (status >= 500 && status < 600)
    ? new HttpRequestError(status, streamErrorReason(chunk, apiKey))
    : undefined
}

/** Why a provider stopped a stream it had begun. The words are the provider's: one line, cut short, never with the key in them. */
export function streamErrorReason(
  chunk: unknown,
  apiKey?: string,
): string | undefined {
  const error =
    typeof chunk === 'object' && chunk !== null && 'error' in chunk
      ? chunk.error
      : undefined
  const message =
    typeof error === 'object' && error !== null && 'message' in error
      ? error.message
      : error
  if (typeof message !== 'string' || !message.trim()) return undefined
  const line = (apiKey ? message.split(apiKey).join('…') : message)
    .replace(/\s+/g, ' ')
    .trim()
  return line.length > MAX_LENGTH ? `${line.slice(0, MAX_LENGTH)}…` : line
}

export function providerStoppedNotice(result: {
  text: string
  providerError?: string
}): string {
  const reason = result.providerError
  return [
    result.text.trim(),
    [
      reason
        ? L({
            ko: `모델 공급자가 응답을 도중에 멈췄습니다. 공급자가 알린 까닭: “${reason}”`,
            en: `The model provider stopped the response partway. The reason it gave: “${reason}”`,
          })
        : L({
            ko: '모델 공급자가 까닭을 알리지 않고 응답을 도중에 멈췄습니다.',
            en: 'The model provider stopped the response partway without giving a reason.',
          }),
      L({
        ko: '이미 적용한 변경은 그대로 있습니다. 대화를 이어서 다시 요청하세요.',
        en: 'Changes already applied are kept. Continue the chat to ask again.',
      }),
    ].join(' '),
  ]
    .filter(Boolean)
    .join('\n\n')
}
