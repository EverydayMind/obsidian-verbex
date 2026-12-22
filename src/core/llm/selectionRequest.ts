import { ChatModel } from '../../types/chat-model.types'
import {
  LLMOptions,
  LLMRequestNonStreaming,
  RequestMessage,
  ResponseFormat,
} from '../../types/llm/request'

import { resolveOutputBudget } from './contextWindow'
import { isResponsesModel } from './openAIRequestPolicy'

/**
 * `reservedOutputTokens` is the global output reserve: the request then asks
 * for the same output limit as the main agent request. Without any limit
 * OpenRouter checks the balance against the model's full output.
 */
export function buildSelectionLLMRequest(
  model: ChatModel,
  messages: RequestMessage[],
  responseFormat?: ResponseFormat,
  reservedOutputTokens?: number,
): LLMRequestNonStreaming {
  const reasoningEffort = isResponsesModel(model)
    ? model.selectionReasoningEffort
    : undefined
  const maxTokens =
    reservedOutputTokens === undefined
      ? undefined
      : resolveOutputBudget(model, reservedOutputTokens)
  return {
    model: model.model,
    messages,
    response_format: responseFormat,
    ...(maxTokens !== undefined &&
    Number.isSafeInteger(maxTokens) &&
    maxTokens > 0
      ? { max_tokens: maxTokens }
      : {}),
    stream: false,
    ...(reasoningEffort !== undefined
      ? { reasoning_effort: reasoningEffort }
      : {}),
  }
}

export function buildSelectionLLMOptions(
  model: ChatModel,
  signal?: AbortSignal,
): LLMOptions {
  return {
    signal,
    ...(model.selectionTimeoutSec !== undefined
      ? { timeoutMs: model.selectionTimeoutSec * 1000 }
      : {}),
  }
}
