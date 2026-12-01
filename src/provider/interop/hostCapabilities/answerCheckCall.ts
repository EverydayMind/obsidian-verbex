import {
  ANSWER_CHECK_CODES,
  ANSWER_CHECK_LIMITS,
  type AnswerCheckCode,
  type AnswerCheckResult,
  MEMBER_ANSWER_CHECK,
} from '../../../../contracts/agentinterop/answer-check-v1/protocol'
import { copyJson, readDataMember } from '../descriptorReader'
import type { HostContext } from '../editorActions'
import type { Discovered } from '../hostScanTypes'
import type { JsonValue } from '../protocol'

type CheckedAnswer = AnswerCheckResult & {
  providerName: string
  triggers: readonly string[]
}

export type AnswerCheckAttempt = {
  providerId: string
  ms: number
  result: CheckedAnswer | undefined
}

const codes = new Set<string>(ANSWER_CHECK_CODES)
type AnswerCheckHost = Pick<
  HostContext,
  'diagnostics' | 'getActiveDiscovered' | 'isCurrent'
>

function hasKeys(
  value: JsonValue,
  keys: string[],
): value is Record<string, JsonValue> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
  )
}

export function parseAnswerCheckResult(
  raw: unknown,
  text: string,
): AnswerCheckResult | undefined {
  const value = copyJson(raw, {
    maxDepth: 4,
    maxNodes: 200,
    maxBytes: 16 * 1024,
  })
  if (
    !hasKeys(value, ['version', 'checked', 'problems']) ||
    value.version !== 1 ||
    typeof value.checked !== 'number' ||
    !Number.isInteger(value.checked) ||
    value.checked < 0 ||
    !Array.isArray(value.problems) ||
    value.problems.length > ANSWER_CHECK_LIMITS.maxProblems
  )
    return undefined

  const lines = text.split('\n').length
  const problems: AnswerCheckResult['problems'] = []
  let previous = 1
  for (const problem of value.problems) {
    if (
      !hasKeys(problem, ['line', 'code']) ||
      typeof problem.line !== 'number' ||
      !Number.isInteger(problem.line) ||
      problem.line < previous ||
      problem.line > lines ||
      typeof problem.code !== 'string' ||
      !codes.has(problem.code)
    )
      return undefined
    previous = problem.line
    problems.push({ line: problem.line, code: problem.code as AnswerCheckCode })
  }
  return { version: 1, checked: value.checked, problems }
}

function callAnswerCheck(
  host: AnswerCheckHost,
  found: Discovered,
  id: string,
  text: string,
  triggers: readonly string[],
): CheckedAnswer | undefined {
  const span = host.diagnostics.begin('answer_check', { providerId: id })
  const fail = (errorCode: string) => {
    span.finish('rejected', { errorCode })
    return undefined
  }
  const same = () => {
    const latest = host.getActiveDiscovered(id)
    return (
      latest?.handle.provider === found.handle.provider &&
      latest.handle.plugin === found.handle.plugin &&
      latest.generation === found.generation &&
      latest.digest === found.digest &&
      host.isCurrent(id)
    )
  }

  let raw: unknown
  try {
    const member = readDataMember(found.handle.provider, MEMBER_ANSWER_CHECK)
    const check = readDataMember(member as object, 'check')
    if (typeof check !== 'function') return fail('ANSWER_CHECK_MEMBER')
    if (!same()) return fail('ANSWER_CHECK_CHANGED')
    raw = Reflect.apply(check, member, [{ text }])
  } catch {
    return fail(same() ? 'ANSWER_CHECK_THROW' : 'ANSWER_CHECK_CHANGED')
  }
  try {
    // Reject async returns without adopting them or leaving a rejection unhandled.
    if (raw instanceof Promise) {
      void Promise.prototype.then.call(raw, undefined, () => undefined)
      return fail('ANSWER_CHECK_RESULT')
    }
    if (!same()) return fail('ANSWER_CHECK_CHANGED')
    const result = parseAnswerCheckResult(raw, text)
    if (!same()) return fail('ANSWER_CHECK_CHANGED')
    if (!result) return fail('ANSWER_CHECK_RESULT')
    span.finish('succeeded', { count: result.problems.length })
    return { ...result, providerName: found.descriptor.provider.name, triggers }
  } catch {
    return fail('ANSWER_CHECK_RESULT')
  }
}

export function* checkAnswerWithProviders(
  host: AnswerCheckHost,
  providerIds: Iterable<string>,
  answer: string,
): Iterable<AnswerCheckAttempt> {
  const text = answer.replace(/\r\n/g, '\n')
  if (!text.length || text.length > ANSWER_CHECK_LIMITS.maxTextChars) return
  for (const providerId of providerIds) {
    const found = host.getActiveDiscovered(providerId) as Discovered | undefined
    const triggers = found?.answerCheck?.triggers
    if (
      !found ||
      !triggers?.some((trigger) => text.includes(trigger)) ||
      !host.isCurrent(providerId)
    )
      continue
    const start = performance.now()
    const result = callAnswerCheck(host, found, providerId, text, triggers)
    yield { providerId, ms: performance.now() - start, result }
  }
}
