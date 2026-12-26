import { ContextBudgetExceededError } from '../../context/requestPreflight'
import { ChatInputBudgetError } from '../../core/llm/budgetGate'
import { ChatModelNotReadyError } from '../../core/llm/ChatModelNotReadyError'
import {
  DEFAULT_CONTEXT_WINDOW,
  contextWindowSource,
} from '../../core/llm/contextWindow'
import { formatChatModelReadinessMessage } from '../../core/llm/modelReadiness'
import { ToolSupportRequiredError } from '../../core/llm/ToolSupportRequiredError'
import { t } from '../../i18n'
import { DisclosureBudgetError } from '../../security/promptInjectionBoundary'
import type { ChatModel } from '../../types/chat-model.types'

function unknownContextWindowNotice(model?: ChatModel): string {
  return model && contextWindowSource(model) === 'unknown'
    ? t('ui.formatAgentErrorForUser.unknownContextWindow', {
        count: DEFAULT_CONTEXT_WINDOW.toLocaleString(),
      })
    : ''
}

export function formatAgentErrorForUser(
  error: unknown,
  model?: ChatModel,
): string {
  if (error instanceof ChatInputBudgetError) {
    return error.kind === 'split_required'
      ? t('ui.formatAgentErrorForUser.theInputDocumentExceedsTheModelS')
      : t(
          'ui.formatAgentErrorForUser.requiredInputExceedsTheModelBudgetAbout',
          { p0: error.estimatedTokens, p1: error.inputBudget },
        ) + unknownContextWindowNotice(model)
  }
  if (error instanceof ContextBudgetExceededError) {
    return (
      t('ui.formatAgentErrorForUser.contextStillExceedsTheLimitAfterSafe', {
        p0: error.estimatedTokens,
        p1: error.budgetTokens,
      }) + unknownContextWindowNotice(model)
    )
  }
  if (error instanceof DisclosureBudgetError) {
    return t('ui.formatAgentErrorForUser.turnUsedUpWhatMayBeSent', {
      calls: error.budget.maxCalls,
      files: error.budget.maxFiles,
      megabytes: Math.floor(error.budget.maxBytes / 1024 ** 2),
    })
  }
  if (error instanceof ToolSupportRequiredError) {
    return t('ui.formatAgentErrorForUser.modelIsNotConfiguredToSupportTool', {
      p0: error.modelId,
    })
  }
  if (error instanceof ChatModelNotReadyError) {
    return formatChatModelReadinessMessage(error.readiness)
  }
  return error instanceof Error
    ? error.message
    : t('ui.formatAgentErrorForUser.anUnknownErrorOccurredWhileGeneratingThe')
}
