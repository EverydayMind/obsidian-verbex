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
import {
  ConnectionFailedError,
  RequestTimeoutError,
} from '../llm/httpTransport'

function unknownContextWindowNotice(model?: ChatModel): string {
  return model && contextWindowSource(model) === 'unknown'
    ? t('ui.formatAgentErrorForUser.unknownContextWindow', {
        count: DEFAULT_CONTEXT_WINDOW.toLocaleString(),
      })
    : ''
}

const inSeconds = (ms: number): number => Math.round(ms / 1000)

/** An address without a domain name is a server of one's own (Ollama, LM Studio). */
const isOwnServer = (host: string): boolean =>
  /^(\[|[^.]+$|[\d.:]+$)/.test(host)

function connectionErrorText(error: Error): string | undefined {
  if (error instanceof ConnectionFailedError) {
    return t(
      isOwnServer(error.host)
        ? 'ui.formatAgentErrorForUser.ownServerNotReached'
        : 'ui.formatAgentErrorForUser.serverNotReached',
      {
        host: error.host,
        reason:
          error.waitedMs === undefined
            ? error.code
            : t('ui.formatAgentErrorForUser.noConnectionWithin', {
                seconds: inSeconds(error.waitedMs),
              }),
      },
    )
  }
  if (error instanceof RequestTimeoutError) {
    return t('ui.formatAgentErrorForUser.noAnswerWithin', {
      seconds: inSeconds(error.timeoutMs),
    })
  }
  const { code } = error as { code?: unknown }
  return code === 'ECONNRESET' || code === 'EPIPE'
    ? t('ui.formatAgentErrorForUser.connectionCut', { reason: code })
    : undefined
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
    ? (connectionErrorText(error) ?? error.message)
    : t('ui.formatAgentErrorForUser.anUnknownErrorOccurredWhileGeneratingThe')
}
