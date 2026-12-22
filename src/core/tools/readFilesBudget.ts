import { L } from '../../i18n/modelText'
import type { ProviderExecutionContext } from '../../provider/providerTurnTypes'

export type LocalExecutionContext = ProviderExecutionContext & {
  readFilesTokenLimit?: number
}

export function localReadLimit(limit: number | undefined) {
  return limit === undefined ? {} : { readFilesTokenLimit: limit }
}

export function readFilesBudget(
  requested: unknown,
  contextBudget: number,
  room: number | undefined,
) {
  const share = Math.floor(contextBudget * 0.6)
  const defaultBudget = Math.min(Math.max(share, 4_000), 48_000)
  const requestedBudget =
    typeof requested === 'number' ? Math.floor(requested) : defaultBudget
  const usualBudget = Math.min(
    Math.max(requestedBudget, 1_000),
    64_000,
    Math.max(1_000, share),
  )
  const roomLimited = room !== undefined && room < usualBudget
  return {
    maxTokens: roomLimited
      ? Math.min(room, Math.max(0, requestedBudget))
      : usualBudget,
    roomLimited,
  }
}

export function readFilesRoomNotice(limit: number): string {
  return L({
    ko: `[이번 답변에 남은 공간에 맞춰 약 ${limit}토큰까지만 읽었습니다. max_tokens를 늘려도 더 실리지 않습니다. 필요한 구간만 note_outline과 read_note_section으로 읽거나, 지금까지 읽은 내용으로 답하세요.]`,
    en: `[Read only up to about ${limit} tokens to fit the room left in this answer. A larger max_tokens will not include more. Read just the parts you need with note_outline and read_note_section, or answer from what has been read so far.]`,
  })
}

export function readFilesRoomOmitted(paths: string): string {
  return L({
    ko: `예산으로 생략: ${paths} — 토큰 예산을 초과해 본문을 싣지 못했습니다.`,
    en: `Omitted due to budget: ${paths} — The body could not be included within the token budget.`,
  })
}
