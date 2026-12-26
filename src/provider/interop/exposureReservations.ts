import { canonicalToolName } from '../../core/tools/toolDefinitions'
import { L } from '../../i18n/modelText'

import type { AvailableExposureReason } from './exposureReasons'

export type SkillReservation = {
  /** Empty when the host itself keeps the tools: the model gets no note of it. */
  skill: string
  tools: readonly string[]
  owner?: string
}
export type ReservationResult = 'reserved' | 'budget' | 'not_ready' | 'excluded'
export type ReservationOutcome = {
  skill: string
  tools: string[]
  result: ReservationResult
  groups?: { tools: string[]; result: ReservationResult }[]
}

/**
 * `preferred-tools` of the active Skills, in active-Skill order (plan v1.7
 * WP8(a), D6). Names are canonical and de-duplicated; a reservation is never a
 * requirement, so a missing tool never stops the request.
 */
export function skillReservations(
  skills: readonly {
    name?: string
    preferredTools?: readonly string[]
    origin?: { pluginId: string }
  }[] = [],
): SkillReservation[] {
  return skills.flatMap((skill) => {
    const tools = [
      ...new Set((skill.preferredTools ?? []).map(canonicalToolName)),
    ]
    return tools.length
      ? [
          {
            skill: skill.name ?? 'Skill',
            tools,
            ...(skill.origin ? { owner: skill.origin.pluginId } : {}),
          },
        ]
      : []
  })
}

/**
 * Fact lines for the active reserving Skills: which declared tools this
 * request carries and why the others are absent. A fact, not an instruction
 * to call an absent tool (DECISIONS §12).
 */
export function reservationNote(
  outcomes: readonly ReservationOutcome[],
  exposedNames: readonly string[],
  reasons: readonly AvailableExposureReason[],
  addable: ReadonlySet<string> = new Set(),
): string {
  const exposed = new Set(exposedNames)
  return outcomes
    .filter((outcome) => outcome.skill)
    .map((outcome) => {
      const shown = outcome.tools.filter((name) => exposed.has(name))
      const missingNames = outcome.tools.filter((name) => !exposed.has(name))
      const unavailable = missingNames.filter((name) => !addable.has(name))
      const canAdd = missingNames.filter((name) => addable.has(name))
      const missing = unavailable.map((name) => {
        const reason = reasons.find((item) => item.name === name)?.reason
        const group = outcome.groups?.find((item) => item.tools.includes(name))
        const cause =
          reason && reason !== 'not_selected'
            ? reason
            : (group?.result ?? reason ?? 'not_ready')
        return `${name}(${cause})`
      })
      // Providers are reserved separately, so one may succeed without another.
      const result =
        missingNames.length === 0
          ? 'reserved'
          : outcome.result !== 'reserved' &&
              outcome.groups?.some((group) => group.result === 'reserved')
            ? 'partial'
            : outcome.result
      return [
        L({
          ko: `[호스트 사실: Skill 도구 예약] "${outcome.skill}"이 우선 확보를 선언한 도구 중 이번 요청에 노출된 것: ${shown.join(', ') || '없음'}(예약 결과: ${result}).`,
          en: `[Host fact: Skill tool reservation] Tools declared for priority reservation by "${outcome.skill}" that are exposed in this request: ${shown.join(', ') || 'none'} (reservation result: ${result}).`,
        }),
        missing.length &&
          L({
            ko: `노출되지 않은 것: ${missing.join(', ')}.`,
            en: `Not exposed: ${missing.join(', ')}.`,
          }),
        canAdd.length &&
          L({
            ko: `아직 정의에 싣지 않았고 이 작업 안에서 더할 수 있는 것: ${canAdd.join(', ')}.`,
            en: `Not in the definitions yet, and can be added within this task: ${canAdd.join(', ')}.`,
          }),
        unavailable.length &&
          (unavailable.length === missingNames.length
            ? L({
                ko: '이 도구들은 이번 요청에서 호출할 수 없으므로 그 도구가 필요한 단계는 진행할 수 없다.',
                en: 'These tools cannot be called in this request, so steps requiring them cannot proceed.',
              })
            : L({
                ko: `${unavailable.join(', ')}은(는) 이번 요청에서 호출할 수 없으므로 그 도구가 필요한 단계는 진행할 수 없다.`,
                en: `${unavailable.join(', ')} cannot be called in this request, so steps requiring them cannot proceed.`,
              })),
      ]
        .filter(Boolean)
        .join(' ')
    })
    .join('\n')
}
