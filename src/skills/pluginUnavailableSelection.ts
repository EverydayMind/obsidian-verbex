import { skillAvailability } from './skillAvailability'
import { isAutomaticallySelectable } from './standaloneSkills'

type AutomaticSkill = Parameters<typeof skillAvailability>[0] &
  Parameters<typeof isAutomaticallySelectable>[0] & {
    id: string
    unusable?: unknown
  }
type IsRunning = (id: string) => boolean

export function isSelectorCandidate(skill: AutomaticSkill): boolean {
  return !skill.unusable && isAutomaticallySelectable(skill)
}

export function partitionSelectedSkillIds(
  ids: readonly string[],
  skills: readonly AutomaticSkill[],
  isRunning: IsRunning,
): { runnable: string[]; pluginUnavailable: string[] } {
  const catalog = new Map(skills.map((skill) => [skill.id, skill]))
  const runnable: string[] = []
  const pluginUnavailable: string[] = []
  for (const id of new Set(ids)) {
    const skill = catalog.get(id)
    if (!skill || !isSelectorCandidate(skill)) continue
    const group = skillAvailability(skill, isRunning).available
      ? runnable
      : pluginUnavailable
    group.push(id)
  }
  return { runnable, pluginUnavailable }
}

export function orderSelectionCandidates<T extends AutomaticSkill>(
  candidates: readonly T[],
  isRunning: IsRunning,
): T[] {
  const runnable: T[] = []
  const unavailable: T[] = []
  for (const candidate of candidates) {
    const group = skillAvailability(candidate, isRunning).available
      ? runnable
      : unavailable
    group.push(candidate)
  }
  return [...runnable, ...unavailable]
}
