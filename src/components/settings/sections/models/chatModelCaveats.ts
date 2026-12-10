import { ChatModel } from '../../../../types/chat-model.types'

import { isOpenAiCompatibleChatModel } from './chatModelSettingsForm'

export function profileCaveatApplies(
  caveatId: string,
  draft: ChatModel,
): boolean {
  if (caveatId === 'solar-mini-reasoning-off') {
    if (!isOpenAiCompatibleChatModel(draft)) return false
    if (draft.toolTurnReasoningEffort !== undefined)
      return draft.toolTurnReasoningEffort === 'none'
    const reasoning =
      draft.providerType === 'openrouter'
        ? draft.openRouterReasoning
        : undefined
    return !(
      reasoning &&
      reasoning.enabled !== false &&
      (reasoning.enabled === true ||
        reasoning.effort !== undefined ||
        reasoning.maxTokens !== undefined)
    )
  }
  if (caveatId === 'qwen-low-ignored') {
    return (
      isOpenAiCompatibleChatModel(draft) &&
      (draft.toolTurnReasoningEffort === 'low' ||
        draft.selectionReasoningEffort === 'low')
    )
  }
  if (caveatId === 'qwen-reasoning-disabled') {
    return (
      isOpenAiCompatibleChatModel(draft) &&
      (draft.toolTurnReasoningEffort === 'none' ||
        (draft.providerType === 'openrouter' &&
          draft.openRouterReasoning?.enabled === false))
    )
  }
  if (caveatId === 'inkling-disallow-fallbacks') {
    return (
      draft.providerType === 'openrouter' &&
      draft.openRouterProvider?.allowFallbacks === false
    )
  }
  if (caveatId === 'hydrogen-reasoning-mandatory') {
    return (
      isOpenAiCompatibleChatModel(draft) &&
      (draft.toolTurnReasoningEffort === 'none' ||
        draft.selectionReasoningEffort === 'none' ||
        (draft.providerType === 'openrouter' &&
          draft.openRouterReasoning?.enabled === false))
    )
  }
  if (caveatId === 'haiku-output-truncation') {
    return (
      isOpenAiCompatibleChatModel(draft) &&
      draft.toolTurnReasoningEffort === undefined
    )
  }
  if (caveatId === 'luna-low-omits') {
    if (!isOpenAiCompatibleChatModel(draft)) return false
    if (
      draft.toolTurnReasoningEffort === 'low' ||
      draft.toolTurnReasoningEffort === 'none'
    ) {
      return true
    }
    return (
      draft.providerType === 'openrouter' &&
      draft.toolTurnReasoningEffort === undefined &&
      (draft.openRouterReasoning?.enabled === false ||
        draft.openRouterReasoning?.effort === 'low' ||
        draft.openRouterReasoning?.effort === 'minimal')
    )
  }
  return false
}
