/**
 * Answer check v1: an optional host-only member of an agentinterop v1/v2
 * provider object. Not a model tool. See README.md for limits and host
 * behavior. The provider attaches it only when the host advertisement lists
 * ANSWER_CHECK_CONTRACT.
 */

export const ANSWER_CHECK_CONTRACT = 'answer-check-v1'
export const MEMBER_ANSWER_CHECK = 'answerCheck'

export const ANSWER_CHECK_LIMITS = {
  maxTriggers: 8,
  minTriggerChars: 2,
  maxTriggerChars: 32,
  maxTextChars: 20_000,
  maxProblems: 20,
} as const

export const ANSWER_CHECK_CODES = [
  'not_closed',
  'block_only_inline',
  'unknown_type',
  'invalid_argument',
  'parse_error',
  'block_invalid',
  'not_wrapped',
] as const
export type AnswerCheckCode = (typeof ANSWER_CHECK_CODES)[number]

export type AnswerCheckProblem = {
  /** 1-based line of request.text (split on '\n'). */
  line: number
  code: AnswerCheckCode
}

export type AnswerCheckResult = {
  version: 1
  /** Declarations checked, placeholders excluded. Integer >= 0. */
  checked: number
  /** 0..20 entries, ascending by line. No free text. */
  problems: AnswerCheckProblem[]
}

export type AnswerCheckMember = {
  version: 1
  /** Host-internal substring match on the answer; never sent to the model. */
  triggers: string[]
  /**
   * Synchronous; no I/O, note content or settings-file reads, rendering, code
   * execution or state change. May consult the target plugin's in-memory
   * settings and the vault's note path list.
   */
  check(request: { text: string }): AnswerCheckResult
}
