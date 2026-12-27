import {
  ConnectionFailedError,
  HttpRequestError,
  RequestTimeoutError,
} from '../../../utils/llm/httpTransport'
import {
  ContextLengthExceededError,
  isAbortError,
} from '../../../utils/llm/retry'
import { ResponsesProtocolError } from '../responsesErrors'

import type { ChatGptPlanAccess, ChatGptPlanToken } from './chatGptAccess'
import { ChatGptPlanError, type ChatGptPlanErrorKind } from './chatGptErrors'

const ERROR_KINDS = new Map<string, ChatGptPlanErrorKind>([
  ['subscription_sharing_usage_limit_exceeded', 'usage_limit'],
  ['rate_limit_exceeded', 'temporarily_unavailable'],
  ['subscription_sharing_usage_unavailable', 'temporarily_unavailable'],
  ['subscription_sharing_user_unavailable', 'temporarily_unavailable'],
  ['server_error', 'temporarily_unavailable'],
  ['internal_error', 'temporarily_unavailable'],
  ['subscription_sharing_unsupported_capability', 'unsupported'],
  ['subscription_sharing_user_not_eligible', 'not_eligible'],
  ['chatpass_v2_scope_not_authorized', 'request_failed'],
  ['chatpass_v2_invalid_authorization_context', 'request_failed'],
  ['subscription_sharing_route_not_supported', 'request_failed'],
  ['subscription_sharing_invalid_user', 'token_rejected'],
])

const REQUEST_FIELDS = new Set([
  'model',
  'input',
  'store',
  'stream',
  'include',
  'tools',
  'tool_choice',
  'text',
  'reasoning',
])

type Credential = { access: ChatGptPlanAccess; token: ChatGptPlanToken }
type Failure = {
  code?: unknown
  param?: unknown
  status?: number
  retryAfterMs?: number
}

function kindForStatus(status?: number): ChatGptPlanErrorKind {
  if (status === 400 || status === 404) return 'unsupported'
  if (status === 429 || status === 0 || (status !== undefined && status >= 500))
    return 'temporarily_unavailable'
  return 'request_failed'
}

export function mapChatGptFailure(
  failure: Failure,
  credential?: Credential,
): Error {
  const { code, param, status, retryAfterMs } = failure
  if (status !== 401 && code === 'context_length_exceeded')
    return new ContextLengthExceededError('Context length exceeded.')
  const safeCode =
    typeof code === 'string' && ERROR_KINDS.has(code) ? code : undefined
  // "reasoning.effort" and "input[0].tools" name a field below a known one.
  const field =
    typeof param === 'string' ? param.split(/[.[]/, 1)[0] : undefined
  const kind =
    status === 401
      ? 'token_rejected'
      : (safeCode && ERROR_KINDS.get(safeCode)) || kindForStatus(status)
  if (credential && (kind === 'usage_limit' || kind === 'not_eligible'))
    credential.access.hold(credential.token, kind)
  return new ChatGptPlanError(kind, {
    code: safeCode,
    status,
    field:
      kind === 'unsupported' && field && REQUEST_FIELDS.has(field)
        ? field
        : undefined,
    retryable:
      kind === 'token_rejected'
        ? (credential?.access.reject(credential.token) ?? false)
        : undefined,
    retryAfterMs: kind === 'temporarily_unavailable' ? retryAfterMs : undefined,
  })
}

function readErrorFields(body?: string): Pick<Failure, 'code' | 'param'> {
  try {
    const value = JSON.parse(body ?? '') as {
      error?: Pick<Failure, 'code' | 'param'>
    } | null
    return { code: value?.error?.code, param: value?.error?.param }
  } catch {
    return {}
  }
}

export function mapChatGptError(
  error: unknown,
  credential?: Credential,
  transport = false,
): Error {
  if (
    error instanceof ChatGptPlanError ||
    error instanceof ContextLengthExceededError ||
    error instanceof ResponsesProtocolError ||
    error instanceof ConnectionFailedError ||
    error instanceof RequestTimeoutError ||
    (error instanceof Error && isAbortError(error))
  )
    return error
  if (error instanceof HttpRequestError)
    return mapChatGptFailure(
      {
        ...readErrorFields(error.body),
        status: error.status,
        retryAfterMs: error.retryAfterMs,
      },
      credential,
    )
  return new ChatGptPlanError(
    transport ? 'temporarily_unavailable' : 'request_failed',
  )
}
