import { t } from '../../../i18n'

export type ChatGptPlanErrorKind =
  /** No usable session: never signed in, signed out, or the session ended. */
  | 'not_connected'
  /** Signed in, but the user did not allow use of the ChatGPT plan. */
  | 'plan_not_allowed'
  | 'usage_limit'
  | 'temporarily_unavailable'
  | 'unsupported'
  | 'not_eligible'
  /** The access token was refused even though it is fresh. */
  | 'token_rejected'
  | 'sign_in_failed'
  | 'request_failed'

const RETRYABLE: ReadonlySet<ChatGptPlanErrorKind> = new Set([
  'temporarily_unavailable',
])

/**
 * The only error type that leaves the ChatGPT plan code. It never carries a
 * provider body, header, URL or the original exception, because messages and
 * causes reach logs, Run State and session exports.
 */
export class ChatGptPlanError extends Error {
  readonly retryable: boolean
  /** Read by the shared retry helper. */
  readonly retryAfterMs?: number

  constructor(
    readonly kind: ChatGptPlanErrorKind,
    readonly details: {
      /** A code from the documented list, never free text. */
      code?: string
      status?: number
      /** Top-level request field the service named, from a fixed list. */
      field?: string
      /** Overrides the default of the kind. */
      retryable?: boolean
      retryAfterMs?: number
    } = {},
  ) {
    super(chatGptPlanErrorMessage(kind, details))
    this.name = 'ChatGptPlanError'
    this.retryable = details.retryable ?? RETRYABLE.has(kind)
    this.retryAfterMs = details.retryAfterMs
  }
}

function chatGptPlanErrorMessage(
  kind: ChatGptPlanErrorKind,
  details: { code?: string; status?: number; field?: string },
): string {
  const facts = [details.code, details.field, details.status]
    .filter((value) => value !== undefined)
    .join(', ')
  const message = t(`ui.chatgptPlan.errors.${kind}`)
  return facts ? `${message} (${facts})` : message
}
