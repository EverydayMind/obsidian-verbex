import type { TextGenerationErrorCode } from '../../../contracts/text-generation-v1'
import { ChatInputBudgetError } from '../../core/llm/budgetGate'
import { ChatGptPlanError } from '../../core/llm/chatgpt/chatGptErrors'
import {
  LLMBaseUrlNotSetException,
  LLMModelNotFoundException,
} from '../../core/llm/exception'
import { t } from '../../i18n'
import { DisclosureBudgetError } from '../../security/promptInjectionBoundary'
import { ConnectionFailedError } from '../../utils/llm/httpTransport'
import {
  getErrorStatus,
  isAbortError,
  isAuthError,
  isContextLengthError,
  isRateLimitError,
  isTimeoutError,
} from '../../utils/llm/retry'

export type TextGenerationErrorMapping = {
  code: TextGenerationErrorCode
  message: string
}

function mapChatGptPlanError(
  error: ChatGptPlanError,
): TextGenerationErrorMapping {
  const message = t(`ui.chatgptPlan.errors.${error.kind}`)
  switch (error.kind) {
    case 'not_connected':
    case 'plan_not_allowed':
    case 'token_rejected':
    case 'not_eligible':
    case 'sign_in_failed':
      return { code: 'NOT_CONNECTED', message }
    case 'usage_limit':
      return { code: 'LIMIT_REACHED', message }
    case 'temporarily_unavailable':
      return {
        code: error.details.status === 429 ? 'LIMIT_REACHED' : 'FAILED',
        message,
      }
    case 'unsupported':
      return {
        code:
          error.details.code === 'context_length_exceeded'
            ? 'INPUT_TOO_LONG'
            : 'FAILED',
        message,
      }
    case 'request_failed': {
      const status = error.details.status
      if (status === 401 || status === 403)
        return { code: 'NOT_CONNECTED', message }
      if (status === 402 || status === 429)
        return { code: 'LIMIT_REACHED', message }
      return { code: 'FAILED', message }
    }
  }
}

/** Maps transport/model errors to Verbex-translated messages without provider text. */
export function mapSendError(error: unknown): TextGenerationErrorMapping {
  if (isAbortError(error)) {
    return {
      code: 'CANCELLED',
      message: t('ui.textGeneration.errors.cancelled'),
    }
  }
  if (
    error instanceof ChatInputBudgetError ||
    error instanceof DisclosureBudgetError ||
    isContextLengthError(error)
  ) {
    return {
      code: 'INPUT_TOO_LONG',
      message: t('ui.textGeneration.errors.inputTooLong'),
    }
  }
  if (error instanceof ChatGptPlanError) return mapChatGptPlanError(error)
  if (
    isTimeoutError(error) ||
    (error instanceof ConnectionFailedError && error.waitedMs !== undefined)
  ) {
    return { code: 'TIMEOUT', message: t('ui.textGeneration.errors.timeout') }
  }
  if (
    isAuthError(error) ||
    error instanceof LLMBaseUrlNotSetException ||
    error instanceof LLMModelNotFoundException
  ) {
    return {
      code: 'NOT_CONNECTED',
      message: t('ui.textGeneration.errors.notConnected'),
    }
  }
  if (isRateLimitError(error) || getErrorStatus(error) === 402) {
    return {
      code: 'LIMIT_REACHED',
      message: t('ui.textGeneration.errors.limitReached'),
    }
  }
  return { code: 'FAILED', message: t('ui.textGeneration.errors.failed') }
}
