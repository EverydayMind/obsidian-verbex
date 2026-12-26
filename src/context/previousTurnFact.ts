import { modelMarker } from '../i18n/modelMarkers'
import { L } from '../i18n/modelText'
import type { LineRange } from '../runstate/changedLines'
import type { TurnRecord } from '../runstate/turnLedger'

import { oneLine } from './continuationReminder'
import { openNoteChecks, ranOut } from './openNoteChecks'

type Plan = { bareContinuation: boolean; previousSubmittedTurnId?: string }
export type ContinuationPlan = Plan & {
  intentRequest: string
  /** Tools that this request carries: only these may be named for a check. */
  exposedTools?: readonly string[]
}

const SHOWN = 8
const SHOWN_CHECKS = 4

/**
 * The user asks to go on with a turn that ran out of iterations after it had changed something
 * (a note, an open document, a file moved to the trash).
 * Told only that the work was not completed, models began again and put the same chart into
 * the note a second time. Empty when there is nothing of the kind.
 */
export function resumeReminder(
  plan: ContinuationPlan,
  last: TurnRecord | undefined,
): string {
  if (!plan.bareContinuation || !ranOut(plan.previousSubmittedTurnId, last))
    return ''
  const done = last.writes.filter((write) => write.mutation === 'applied')
  // A later change moves the lines of an earlier one.
  const newest = new Map(done.map((write) => [write.path, write]))
  const items = new Map<string, string>()
  for (const write of done) {
    const name = `${write.tool.replace(/^.*__/, '')} ${write.path}`
    const lines = newest.get(write.path) === write ? write.lines : undefined
    items.delete(name)
    items.set(name, `${name}${lines ? place(lines) : ''}`)
  }
  // A turn that went on and stopped again may only have taken over the checks of the one before.
  const checks = pendingChecks(last, plan.exposedTools ?? [])
  if (!items.size && !checks) return ''
  const shown = [...items.values()].slice(-SHOWN)
  const rest = items.size - shown.length
  const list = `${shown.join(', ')}${rest ? L({ ko: ` 외 ${rest}개`, en: ` and ${rest} more` }) : ''}`
  const applied = items.size
    ? L({
        ko: `앞 턴에서 이미 적용한 것: ${list}. `,
        en: `Already applied in the previous turn: ${list}. `,
      })
    : ''
  const task = oneLine(plan.intentRequest).slice(0, 200)
  const end = whenDone(checks)
  return L({
    ko: `(진행 중 과업: "${task}") — ${applied}${end} 남은 단계가 있으면 그것만 이어서 수행하고 새 과업을 시작하지 마세요. 사용자는 이미 진행을 승인했으니 같은 확인을 다시 묻지 마세요(파일 저장은 승인 화면에서 따로 확인됩니다).\n진행 지시는 직전 응답에서 제안한 후속 작업에도 적용됩니다. 이전 도구 결과를 확인하고, 필요한 식별자는 사용 가능한 검색·탐색 도구로 찾으세요.\n\n`,
    en: `(Ongoing task: "${task}") — ${applied}${end} If steps are left, do only those and do not start a new task. The user has already approved proceeding, so do not ask for the same confirmation again (file saves are confirmed separately in the approval screen).\nThe instruction to proceed also applies to follow-up work proposed in the previous response. Check earlier tool results and find required identifiers with available search/discovery tools.\n\n`,
  })
}

/** The checks that the last saves still wait for, as calls that this request can make. */
function pendingChecks(
  last: TurnRecord,
  exposedTools: readonly string[],
): string {
  return openNoteChecks(last)
    .flatMap(({ path, tools }) =>
      tools
        .filter((tool) => exposedTools.includes(tool))
        .map((tool) => `${tool}({"path":${JSON.stringify(path)}})`),
    )
    .slice(0, SHOWN_CHECKS)
    .join(', ')
}

/** What ends the task: an answer at once, or first those checks. */
function whenDone(checks: string): string {
  return checks
    ? L({
        ko: `저장한 뒤 아직 검사하지 않은 노트가 있습니다. 답하기 전에 먼저 검사하세요: ${checks}. 문제가 없고 과업이 끝났으면 한 일을 답하세요.`,
        en: `Notes saved there have not been checked yet. Check them before you answer: ${checks}. If they show no problem and the task is complete, answer with what was done.`,
      })
    : L({
        ko: '이것으로 과업이 끝났으면 도구를 부르지 말고 한 일을 답하세요.',
        en: 'If this completes the task, call no tool and answer with what was done.',
      })
}

function place({ from, to }: LineRange): string {
  const lines = from === to ? `${from}` : `${from}~${to}`
  return L({
    ko: `(새 글은 ${lines}번째 줄)`,
    en:
      from === to
        ? ` (new text at line ${from})`
        : ` (new text at lines ${from} to ${to})`,
  })
}

/**
 * A model that ran out of iterations otherwise resumes that work when the user
 * asks for something else. A bare continuation has its own reminder.
 */
export function unfinishedPreviousTurn(
  plan: Plan,
  last: TurnRecord | undefined,
): string | null {
  if (plan.bareContinuation || !ranOut(plan.previousSubmittedTurnId, last))
    return null
  return L({
    ko: `${modelMarker('hostFact', 'ko')} 앞 턴의 요청은 완료하지 못하고 끝났습니다. 아래 사용자 요청이 그 일을 이어서 하라는 말이 아니면 아래 요청만 처리합니다.`,
    en: `${modelMarker('hostFact', 'en')} The request of the previous turn ended without being completed. Unless the user request below asks to continue it, handle only the request below.`,
  })
}
