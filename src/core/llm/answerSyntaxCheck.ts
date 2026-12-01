import {
  ANSWER_CHECK_CODES,
  ANSWER_CHECK_LIMITS,
  type AnswerCheckCode,
} from '../../../contracts/agentinterop/answer-check-v1/protocol'
import { L } from '../../i18n/modelText'
import type { AnswerCheckAttempt } from '../../provider/interop/hostCapabilities/answerCheckCall'

import type { AgentLoopDeps } from './agentLoop'
import { answerSyntaxCorrectionNotice } from './agentLoopNotices'
import { answerSyntaxDescription } from './answerSyntaxText'
import type { CoverageFinalNoticeRoute } from './coverageFinalNotice'

type SkipReason =
  | 'a13'
  | 'a15'
  | 'route'
  | 'directive'
  | 'budget'
  | 'text_length'
  | 'no_trigger'
  | 'no_result'
  | 'no_problems'
  | 'already_sent'

export type AnswerSyntaxAudit = {
  sent: boolean
  skipped?: SkipReason
  providerId?: string
  problems: number
  counts: Record<AnswerCheckCode, number>
  ms: number
}

type CheckResult = NonNullable<AnswerCheckAttempt['result']>
type SyntaxDecision = { notice?: string; answer: string }

function problemLines(answer: string, result: CheckResult, limit: number) {
  const lines = answer.replace(/\r\n/g, '\n').split('\n')
  return result.problems.slice(0, limit).map(({ line, code }) => {
    // Bound the span scan: a 20,000-char line with many open backticks is quadratic.
    const source = lines[line - 1].slice(0, 2000)
    const spans = source.match(/(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g) ?? []
    const declarations = spans.filter((span) =>
      result.triggers.some((trigger) => span.includes(trigger)),
    )
    const excerpt =
      declarations.join(' · ') || (spans[0] ?? source.slice(0, 120))
    return L({
      ko: `- ${line}줄 · ${excerpt} · ${answerSyntaxDescription(code)}`,
      en: `- Line ${line} · ${excerpt} · ${answerSyntaxDescription(code)}`,
    })
  })
}

function appendFacts(answer: string, result: CheckResult): string {
  const { providerName, problems } = result
  const shown = problemLines(answer, result, 5)
  const extra = problems.length - shown.length
  return [
    answer,
    '',
    L({
      ko: `※ ${providerName} 문법 검사: 이 답의 선언 ${problems.length}개는 작동하지 않습니다.`,
      en: `※ ${providerName} syntax check: ${problems.length} declarations in this answer do not work.`,
    }),
    ...shown,
    ...(extra ? [L({ ko: `외 ${extra}개`, en: `and ${extra} more` })] : []),
  ].join('\n')
}

export function createAnswerSyntaxCheck(
  deps: Pick<
    AgentLoopDeps,
    'checkAnswerSyntax' | 'onAnswerSyntaxAudit' | 'assertActive'
  >,
) {
  let sent = false
  const audit = (skipped?: SkipReason, attempt?: AnswerCheckAttempt) => {
    if (!deps.checkAnswerSyntax || !deps.onAnswerSyntaxAudit) return
    const problems = attempt?.result?.problems ?? []
    const counts = Object.fromEntries(
      ANSWER_CHECK_CODES.map((code) => [code, 0]),
    ) as AnswerSyntaxAudit['counts']
    for (const { code } of problems) counts[code]++
    deps.onAnswerSyntaxAudit({
      sent: !skipped,
      ...(skipped ? { skipped } : {}),
      ...(attempt ? { providerId: attempt.providerId } : {}),
      problems: problems.length,
      counts,
      ms: attempt?.ms ?? 0,
    })
  }
  return {
    noteA13: () => audit('a13'),
    inspect(
      answer: string,
      context: {
        route: CoverageFinalNoticeRoute
        hasDirective: boolean
        coverageNotice: boolean
        canContinue: boolean
      },
    ): SyntaxDecision {
      if (!deps.checkAnswerSyntax) return { answer }
      // After a correction, recheck even when a second request would be ineligible.
      const skip = sent
        ? undefined
        : context.route !== 'chat'
          ? 'route'
          : context.hasDirective
            ? 'directive'
            : context.coverageNotice
              ? 'a15'
              : !context.canContinue
                ? 'budget'
                : undefined
      if (skip) {
        audit(skip)
        return { answer }
      }
      const length = answer.replace(/\r\n/g, '\n').length
      if (length === 0 || length > ANSWER_CHECK_LIMITS.maxTextChars) {
        audit('text_length')
        return { answer }
      }
      let attempted = false
      for (const attempt of deps.checkAnswerSyntax(answer)) {
        deps.assertActive?.()
        attempted = true
        const result = attempt.result
        if (!result?.problems.length) {
          audit(result ? 'no_problems' : 'no_result', attempt)
          continue
        }
        const answerWithFacts = appendFacts(answer, result)
        if (sent) {
          audit('already_sent', attempt)
          return { answer: answerWithFacts }
        }
        const notice = answerSyntaxCorrectionNotice(
          result.providerName,
          problemLines(answer, result, result.problems.length),
        )
        deps.assertActive?.()
        sent = true
        audit(undefined, attempt)
        return { notice, answer: answerWithFacts }
      }
      if (!attempted) audit('no_trigger')
      return { answer }
    },
  }
}
