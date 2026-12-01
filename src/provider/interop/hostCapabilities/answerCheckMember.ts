import {
  ANSWER_CHECK_LIMITS,
  MEMBER_ANSWER_CHECK,
} from '../../../../contracts/agentinterop/answer-check-v1/protocol'
import { copyJson, readDataMember } from '../descriptorReader'
import type { InteropDiagnostics } from '../diagnostics'

export type AnswerCheckFacts = { triggers: readonly string[] }

function readMember(provider: object): {
  facts?: AnswerCheckFacts
  unusable?: true
} {
  try {
    const member = readDataMember(provider, MEMBER_ANSWER_CHECK)
    if (member === undefined) return {}
    if (
      !member ||
      typeof member !== 'object' ||
      readDataMember(member, 'version') !== 1 ||
      typeof readDataMember(member, 'check') !== 'function'
    )
      return { unusable: true }
    const triggers = copyJson(readDataMember(member, 'triggers'), {
      maxDepth: 1,
      maxNodes: 1 + ANSWER_CHECK_LIMITS.maxTriggers,
      maxBytes: 1024,
    })
    if (
      !Array.isArray(triggers) ||
      triggers.length === 0 ||
      !triggers.every(
        (trigger): trigger is string =>
          typeof trigger === 'string' &&
          trigger.length >= ANSWER_CHECK_LIMITS.minTriggerChars &&
          trigger.length <= ANSWER_CHECK_LIMITS.maxTriggerChars &&
          ![...trigger].some((char) => {
            const code = char.charCodeAt(0)
            return code < 32 || (code >= 127 && code <= 159)
          }),
      ) ||
      new Set(triggers).size !== triggers.length
    )
      return { unusable: true }
    return { facts: { triggers } }
  } catch {
    return { unusable: true }
  }
}

export function readAnswerCheck(
  provider: object,
  providerId?: string,
  diagnostics?: InteropDiagnostics,
) {
  const read = readMember(provider)
  if (read.unusable)
    diagnostics
      ?.begin('answer_check', { providerId })
      .finish('rejected', { errorCode: 'ANSWER_CHECK_MEMBER' })
  return read
}
