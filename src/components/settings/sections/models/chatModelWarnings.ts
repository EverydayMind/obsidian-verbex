import {
  DEFAULT_CONTEXT_WINDOW,
  contextWindowSource,
  resolveOutputBudget,
} from '../../../../core/llm/contextWindow'
import { ModelProfile } from '../../../../core/llm/modelProfiles'
import { Locale, getCurrentLocale, t } from '../../../../i18n'
import { VerbexSettings } from '../../../../settings/schema/setting.types'
import { ChatModel } from '../../../../types/chat-model.types'

import { profileCaveatApplies } from './chatModelCaveats'

export type ChatModelWarning = {
  readonly id: string
  readonly message: string
}

export function evaluateChatModelWarnings(
  draft: ChatModel,
  profile: ModelProfile | undefined,
  settings: VerbexSettings,
  locale: Locale = getCurrentLocale(),
): ChatModelWarning[] {
  const warnings: ChatModelWarning[] = []
  const outputBudget = resolveOutputBudget(
    draft,
    settings.verbex.context.reservedOutputTokens,
  )
  if (
    draft.maxOutputTokens !== undefined &&
    outputBudget < draft.maxOutputTokens
  ) {
    warnings.push({
      id: 'max-output-tokens-capped',
      message: t(
        'settings.chatModels.recommendedProfile.warnings.maxOutputTokensCapped',
        { outputBudget: outputBudget.toLocaleString() },
      ),
    })
  }

  if (draft.providerType === 'openrouter') {
    const reasoning = draft.openRouterReasoning
    const hasReasoningObj =
      reasoning !== undefined &&
      (reasoning.maxTokens !== undefined ||
        reasoning.effort !== undefined ||
        reasoning.enabled !== undefined)

    // Rule 1: toolTurnReasoningEffort suppresses openRouterReasoning.
    if (draft.toolTurnReasoningEffort !== undefined && hasReasoningObj) {
      warnings.push({
        id: 'openrouter-reasoning-suppressed',
        message: t(
          'settings.chatModels.recommendedProfile.warnings.reasoningSuppressed',
        ),
      })
    }

    // Rule 2: internal combinations within openRouterReasoning.
    if (reasoning) {
      if (reasoning.maxTokens !== undefined && reasoning.effort !== undefined) {
        warnings.push({
          id: 'openrouter-reasoning-max-and-effort',
          message: t(
            'settings.chatModels.recommendedProfile.warnings.reasoningMaxAndEffort',
          ),
        })
      }
      if (
        reasoning.enabled === false &&
        (reasoning.maxTokens !== undefined || reasoning.effort !== undefined)
      ) {
        warnings.push({
          id: 'openrouter-reasoning-disabled-with-params',
          message: t(
            'settings.chatModels.recommendedProfile.warnings.reasoningDisabledWithParams',
          ),
        })
      }
    }

    // Rule 3: allowFallbacks === false.
    if (draft.openRouterProvider?.allowFallbacks === false) {
      warnings.push({
        id: 'openrouter-allow-fallbacks-false',
        message: t(
          'settings.chatModels.recommendedProfile.warnings.allowFallbacksFalse',
        ),
      })
    }
  }

  // Rule 4: profile-specific caveats.
  if (profile) {
    for (const caveat of profile.caveats) {
      if (profileCaveatApplies(caveat.id, draft)) {
        warnings.push({
          id: `caveat:${caveat.id}`,
          message: caveat.text[locale],
        })
      }
    }
  }

  // Rule 5: fast alias points to a different model.
  const fastAlias = settings.modelAliases?.fast?.trim()
  if (fastAlias && fastAlias !== draft.id) {
    warnings.push({
      id: 'fast-alias-mismatch',
      message: t(
        'settings.chatModels.recommendedProfile.warnings.fastAliasMismatch',
        { modelId: fastAlias },
      ),
    })
  }

  if (contextWindowSource(draft) === 'unknown') {
    warnings.push({
      id: 'unknown-context-window',
      message: t(
        'settings.chatModels.recommendedProfile.warnings.unknownContextWindow',
        { count: DEFAULT_CONTEXT_WINDOW.toLocaleString() },
      ),
    })
  }

  return warnings
}
