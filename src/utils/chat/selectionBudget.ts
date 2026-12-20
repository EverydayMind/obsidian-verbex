import { modelMarker } from '../../i18n/modelMarkers'
import { L } from '../../i18n/modelText'
import { tokenCount } from '../llm/token'

import { fitScopedSkills } from './selectionBudgetRanking'

export type SelectionCandidate = {
  id: string
  name: string
  overview: string
  applies_to?: string[]
  pluginUnavailable?: boolean
}

type Count = (text: string) => Promise<number>

/** One Skill's share of the selector request: its overview line and enum entry. */
export const skillOverviewLine = (skill: SelectionCandidate) =>
  `- "${skill.name}": ${skill.overview}`
const enumEntry = (skill: SelectionCandidate) =>
  `${JSON.stringify(skill.name)},`

/** The fact line placed in the selector request when Skills were left out. */
export function selectionOmissionFact(omitted: number): string {
  return L({
    ko: `${modelMarker('hostFact', 'ko')} 요청 예산 때문에 Skill ${omitted}개를 이 목록에서 뺐다. 목록에 없는 Skill은 고를 수 없다.`,
    en: `${modelMarker('hostFact', 'en')} ${omitted} Skills were left out of this list to fit the request budget. Skills not listed cannot be chosen.`,
  })
}

/**
 * Keeps the Skills that fit the selector request budget. Nothing changes while
 * everything fits. Otherwise, plugin-unavailable candidates are dropped first.
 * Among equally available Skills, those whose `applies_to` does not match the
 * active tab go first; the rest are ranked by BM25 overlap of the request with
 * the display name and overview (ties by id) and kept while they fit. `fixed`
 * is every other part of the request (instructions, workflow overviews, size
 * facts, query, schema skeleton) and counts against the same budget.
 */
export async function fitSelectionSkills<T extends SelectionCandidate>(input: {
  skills: readonly T[]
  fixed: string
  budget: number
  query: string
  contextType: string | null
  count?: Count
}): Promise<{ skills: T[]; omitted: number; showOmissionFact?: false }> {
  const count = input.count ?? tokenCount
  const costs = new Map<string, number>()
  for (const skill of input.skills)
    costs.set(
      skill.id,
      (await count(skillOverviewLine(skill))) + (await count(enumEntry(skill))),
    )
  const total = (skills: readonly T[]) =>
    skills.reduce((sum, skill) => sum + (costs.get(skill.id) ?? 0), 0)
  const fixed = await count(input.fixed)
  if (fixed + total(input.skills) <= input.budget)
    return { skills: [...input.skills], omitted: 0 }
  const roomFor = async (length: number) =>
    input.budget - fixed - (await count(selectionOmissionFact(length)))
  const room = await roomFor(input.skills.length)
  const runnable = input.skills.filter((skill) => !skill.pluginUnavailable)
  const fit = (skills: readonly T[], room: number) =>
    fitScopedSkills(skills, room, input, costs, total)
  if (runnable.length === input.skills.length) {
    const skills = fit(runnable, room)
    return { skills, omitted: input.skills.length - skills.length }
  }
  const runnableCost = total(runnable)
  const kept =
    fixed + runnableCost <= input.budget
      ? runnable
      : fit(runnable, await roomFor(runnable.length))
  const remaining = room - total(kept)
  const skills =
    kept.length === runnable.length && remaining > 0
      ? [
          ...kept,
          ...fit(
            input.skills.filter((skill) => skill.pluginUnavailable),
            remaining,
          ),
        ]
      : kept
  return {
    skills,
    omitted: input.skills.length - skills.length,
    ...(remaining < 0 ? { showOmissionFact: false as const } : {}),
  }
}
