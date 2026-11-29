import type { ChatModel } from '../../types/chat-model.types'

/**
 * OpenRouter Gemini keeps only an embedded JSON object of a tool result and
 * drops the surrounding text (2026-11-29 probes). Wrapping the whole result
 * as a JSON string keeps every character.
 * See docs/plans/gemini-tool-result-envelope-2026-11-29.md.
 */
export function wrapsToolResultsAsJson(
  providerType: string,
  modelId: string,
): boolean {
  return (
    providerType === 'openrouter' &&
    modelId.toLowerCase().startsWith('google/gemini-')
  )
}

export function wrapsToolResultsForModel(
  model: Pick<ChatModel, 'providerType' | 'model'>,
): boolean {
  return wrapsToolResultsAsJson(model.providerType, model.model)
}

/** Wire form of one tool result; identity unless `wrap` and not one JSON object. */
export function wireToolContent(content: string, wrap: boolean): string {
  if (!wrap) return content
  try {
    const parsed: unknown = JSON.parse(content)
    if (
      parsed !== null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed)
    ) {
      return content
    }
  } catch {
    // Not JSON: wrap below.
  }
  return JSON.stringify({ content })
}
