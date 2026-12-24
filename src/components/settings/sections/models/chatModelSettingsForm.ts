import {
  OpenAIApiMode,
  resolveOpenAIApiMode,
} from '../../../../core/llm/openAIRequestPolicy'
import {
  ChatModel,
  MODEL_OUTPUT_TOKENS_MAX,
  MODEL_OUTPUT_TOKENS_MIN,
  OpenRouterReasoningEffort,
  normalizeExtraInstructions,
  normalizeOpenRouterProvider,
  normalizeOpenRouterReasoning,
} from '../../../../types/chat-model.types'
import { PromptLevel } from '../../../../types/prompt-level.types'

export type ToolTurnReasoningEffortSetting =
  | 'unset'
  | 'none'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max'

export type TriStateSetting = 'unset' | 'true' | 'false'

export type OpenRouterReasoningEffortSetting =
  | 'unset'
  | OpenRouterReasoningEffort

export const REASONING_EFFORT_VALUES: readonly ToolTurnReasoningEffortSetting[] =
  ['unset', 'none', 'low', 'medium', 'high', 'xhigh', 'max']

export const OPENROUTER_REASONING_EFFORT_VALUES: readonly OpenRouterReasoningEffortSetting[] =
  ['unset', 'minimal', 'low', 'medium', 'high', 'xhigh']

export type OpenAiCompatibleChatModel = Extract<
  ChatModel,
  {
    providerType:
      | 'openai'
      | 'openrouter'
      | 'ollama'
      | 'lmstudio'
      | 'openai-compatible'
      | 'chatgpt'
  }
>

export type ChatModelSettingsFormState = {
  supportsTools: string
  browserImages: boolean
  apiMode: OpenAIApiMode
  supportsNone: string
  chatTools: string
  toolTurnReasoningEffort: ToolTurnReasoningEffortSetting
  selectionReasoningEffort: ToolTurnReasoningEffortSetting
  openRouterOrder: string
  openRouterIgnore: string
  openRouterAllowFallbacks: TriStateSetting
  openRouterReasoningMaxTokens: string
  openRouterReasoningEffort: OpenRouterReasoningEffortSetting
  openRouterReasoningEnabled: TriStateSetting
  selectionTimeoutSec: string
  maxOutputTokens: string
  temperature: string
  contextWindow: string
  promptLevel: string
  extraInstructions: string
}

export function isOpenAiCompatibleChatModel(
  model: ChatModel,
): model is OpenAiCompatibleChatModel {
  return (
    model.providerType === 'openai' ||
    model.providerType === 'chatgpt' ||
    model.providerType === 'openrouter' ||
    model.providerType === 'ollama' ||
    model.providerType === 'lmstudio' ||
    model.providerType === 'openai-compatible'
  )
}

export function parseCommaList(raw: string): string[] | undefined {
  const items = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
  return items.length > 0 ? items : undefined
}

export function createInitialFormState(
  model: ChatModel,
): ChatModelSettingsFormState {
  const isOpenAiCompatible = isOpenAiCompatibleChatModel(model)
  const isOpenRouter = model.providerType === 'openrouter'
  return {
    supportsTools:
      model.supportsTools === undefined
        ? 'inherit'
        : model.supportsTools
          ? 'true'
          : 'false',
    browserImages: model.supportsBrowserImages === true,
    apiMode: resolveOpenAIApiMode(model),
    supportsNone:
      isOpenAiCompatible &&
      model.openAICompatibility?.supportsNone !== undefined
        ? String(model.openAICompatibility.supportsNone)
        : 'inherit',
    chatTools: isOpenAiCompatible
      ? (model.openAICompatibility?.chatCompletionsTools ?? 'inherit')
      : 'inherit',
    toolTurnReasoningEffort: isOpenAiCompatible
      ? (model.toolTurnReasoningEffort ?? 'unset')
      : 'unset',
    selectionReasoningEffort: isOpenAiCompatible
      ? (model.selectionReasoningEffort ?? 'unset')
      : 'unset',
    openRouterOrder: isOpenRouter
      ? (model.openRouterProvider?.order?.join(', ') ?? '')
      : '',
    openRouterIgnore: isOpenRouter
      ? (model.openRouterProvider?.ignore?.join(', ') ?? '')
      : '',
    openRouterAllowFallbacks:
      isOpenRouter && model.openRouterProvider?.allowFallbacks !== undefined
        ? model.openRouterProvider.allowFallbacks
          ? 'true'
          : 'false'
        : 'unset',
    openRouterReasoningMaxTokens:
      isOpenRouter && model.openRouterReasoning?.maxTokens !== undefined
        ? String(model.openRouterReasoning.maxTokens)
        : '',
    openRouterReasoningEffort: isOpenRouter
      ? (model.openRouterReasoning?.effort ?? 'unset')
      : 'unset',
    openRouterReasoningEnabled:
      isOpenRouter && model.openRouterReasoning?.enabled !== undefined
        ? model.openRouterReasoning.enabled
          ? 'true'
          : 'false'
        : 'unset',
    selectionTimeoutSec:
      model.selectionTimeoutSec !== undefined
        ? String(model.selectionTimeoutSec)
        : '',
    maxOutputTokens:
      model.maxOutputTokens !== undefined ? String(model.maxOutputTokens) : '',
    temperature:
      model.temperature !== undefined ? String(model.temperature) : '',
    contextWindow:
      model.contextWindow !== undefined ? String(model.contextWindow) : '',
    promptLevel: String(model.promptLevel ?? PromptLevel.Default),
    extraInstructions: model.extraInstructions ?? '',
  }
}

export function parseIntInRange(
  raw: string,
  min: number,
  max?: number,
): number | undefined {
  const trimmed = raw.trim()
  if (trimmed === '') return undefined
  const value = Number(trimmed)
  if (!Number.isInteger(value) || value < min) return undefined
  if (max !== undefined && value > max) return undefined
  return value
}

export function parseDecimalInRange(
  raw: string,
  min: number,
  max: number,
): number | undefined {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const value = Number(trimmed)
  return Number.isFinite(value) && value >= min && value <= max
    ? value
    : undefined
}

export function buildDraftChatModel(
  model: ChatModel,
  form: ChatModelSettingsFormState,
): ChatModel {
  const isOpenAiCompatible = isOpenAiCompatibleChatModel(model)
  const isOpenRouter = model.providerType === 'openrouter'
  const parsedSelectionTimeoutSec = parseIntInRange(
    form.selectionTimeoutSec,
    1,
    120,
  )
  const parsedContextWindow = parseIntInRange(form.contextWindow, 1)
  const parsedOpenRouterReasoningMaxTokens = isOpenRouter
    ? parseIntInRange(form.openRouterReasoningMaxTokens, 1)
    : undefined
  const normalizedExtraInstructions = normalizeExtraInstructions(
    form.extraInstructions,
  )

  return {
    ...model,
    supportsBrowserImages: form.browserImages,
    supportsTools:
      form.supportsTools === 'inherit'
        ? undefined
        : form.supportsTools === 'true',
    contextWindow: parsedContextWindow,
    maxOutputTokens:
      model.providerType === 'chatgpt'
        ? undefined
        : parseIntInRange(
            form.maxOutputTokens,
            MODEL_OUTPUT_TOKENS_MIN,
            MODEL_OUTPUT_TOKENS_MAX,
          ),
    temperature:
      model.providerType === 'chatgpt' || model.providerType === 'claude'
        ? undefined
        : parseDecimalInRange(form.temperature, 0, 2),
    selectionTimeoutSec: parsedSelectionTimeoutSec,
    promptLevel: Number(form.promptLevel),
    extraInstructions: normalizedExtraInstructions,
    ...(isOpenAiCompatible
      ? {
          apiMode:
            model.providerType === 'chatgpt' ? 'responses' : form.apiMode,
          openAICompatibility:
            form.supportsNone === 'inherit' && form.chatTools === 'inherit'
              ? undefined
              : {
                  ...(form.supportsNone === 'inherit'
                    ? {}
                    : { supportsNone: form.supportsNone === 'true' }),
                  ...(form.chatTools === 'inherit'
                    ? {}
                    : { chatCompletionsTools: form.chatTools }),
                },
          toolTurnReasoningEffort:
            form.toolTurnReasoningEffort === 'unset'
              ? undefined
              : form.toolTurnReasoningEffort,
          selectionReasoningEffort:
            form.selectionReasoningEffort === 'unset'
              ? undefined
              : form.selectionReasoningEffort,
          ...(isOpenRouter
            ? {
                openRouterProvider: normalizeOpenRouterProvider({
                  order: parseCommaList(form.openRouterOrder),
                  ignore: parseCommaList(form.openRouterIgnore),
                  allowFallbacks:
                    form.openRouterAllowFallbacks === 'unset'
                      ? undefined
                      : form.openRouterAllowFallbacks === 'true',
                }),
                openRouterReasoning: normalizeOpenRouterReasoning({
                  maxTokens: parsedOpenRouterReasoningMaxTokens,
                  effort:
                    form.openRouterReasoningEffort === 'unset'
                      ? undefined
                      : form.openRouterReasoningEffort,
                  enabled:
                    form.openRouterReasoningEnabled === 'unset'
                      ? undefined
                      : form.openRouterReasoningEnabled === 'true',
                }),
              }
            : {}),
        }
      : {}),
  } as ChatModel
}
