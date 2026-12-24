import { ownershipErrorText } from '../ownershipTypes'

export const errorText = (error: unknown, fallback: string): string =>
  ownershipErrorText(error, fallback, 300)

/** What a failed preparation says, and whether the provider says a retry can help. */
export const preparationRefusal = (
  error: unknown,
  fallback: string,
): [text: string, retryable: boolean] => [
  errorText(error, fallback),
  (error as { retryable?: unknown } | null | undefined)?.retryable === true,
]
