import { L } from '../../i18n/modelText'
import { toolArgsValid } from '../tools/parseToolArgs'

import type { AgentToolOutcome } from './toolOutcome'

export function invalidToolArguments(
  args: string | undefined,
): AgentToolOutcome | undefined {
  if (toolArgsValid(args)) return undefined
  const text = args ?? ''
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    const match =
      error instanceof Error ? /position (\d+)/.exec(error.message) : null
    const position = match ? Number(match[1]) + 1 : text.length + 1
    return notExecuted(
      L({
        ko: `실행하지 않았습니다: 인자가 올바른 JSON 객체가 아닙니다(${text.length}자, ${position}번째 글자에서 읽기 실패).`,
        en: `Not executed: arguments are not a valid JSON object (${text.length} characters, failed at character ${position}).`,
      }),
    )
  }
  // Valid JSON of another kind: name the kind instead of a parse position.
  const kind =
    parsed === null ? 'null' : Array.isArray(parsed) ? 'array' : typeof parsed
  const kindName = L({
    ko:
      (
        {
          array: '배열',
          number: '숫자',
          string: '문자열',
          boolean: '참/거짓 값',
        } as Record<string, string>
      )[kind] ?? kind,
    en: kind,
  })
  return notExecuted(
    L({
      ko: `실행하지 않았습니다: 인자가 JSON 객체가 아니라 ${kindName}입니다(${text.length}자). 인자는 {"키": 값} 모양의 객체여야 합니다.`,
      en: `Not executed: arguments are a JSON ${kind}, not an object (${text.length} characters). Arguments must be an object like {"key": value}.`,
    }),
  )
}

function notExecuted(displayText: string): AgentToolOutcome {
  return {
    status: 'failed',
    terminal: false,
    mutation: 'none',
    mutationScope: 'none',
    notExecuted: 'invalid_arguments',
    displayText,
  }
}

export function withDirectedRecoveryFact(
  outcome: AgentToolOutcome,
): AgentToolOutcome {
  return {
    ...outcome,
    displayText: `${outcome.displayText}\n${L({
      ko: '모델 인자가 깨져 호스트가 정한 인자만으로 실행했습니다.',
      en: 'The model arguments were invalid, so the tool ran using only host-directed arguments.',
    })}`,
  }
}
