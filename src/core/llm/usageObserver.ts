import type { ResponseUsage } from '../../types/llm/response'

export type ChatCallUsage = { usage: ResponseUsage; estimated: boolean }

export function emptyAggregateUsage() {
  return {
    prompt_tokens: 0,
    completion_tokens: 0,
    total_tokens: 0,
    completion_calls: 0,
    estimated: false,
  }
}

export function addChatUsage(
  total: ReturnType<typeof emptyAggregateUsage>,
  result: { usage: ResponseUsage; usageEstimated?: boolean },
) {
  total.prompt_tokens += result.usage.prompt_tokens
  total.completion_tokens += result.usage.completion_tokens
  total.total_tokens += result.usage.total_tokens
  total.completion_calls++
  total.estimated ||= !!result.usageEstimated
}

const observers = new WeakMap<AbortSignal, (usage: ChatCallUsage) => void>()

export function observeChatUsage(
  signal: AbortSignal,
  observer: (usage: ChatCallUsage) => void,
): () => void {
  observers.set(signal, observer)
  return () => observers.delete(signal)
}

export function reportChatUsage(
  signal: AbortSignal | undefined,
  usage: ChatCallUsage,
): void {
  if (signal) observers.get(signal)?.(usage)
}
