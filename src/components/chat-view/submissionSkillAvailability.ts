import { isSelectorCandidate } from '../../skills/pluginUnavailableSelection'
import {
  filterAvailableSkills,
  skillAvailability,
} from '../../skills/skillAvailability'
import type { ChatSkillContextItem } from '../../types/chat'
import type { LoadedSkill } from '../../verbex/types'

export type SubmissionSkillAvailability = {
  isPluginEnabled?: (id: string) => boolean
  unavailableSkillIds?: readonly string[]
  loadedSkills?: readonly Pick<
    LoadedSkill,
    'id' | 'name' | 'requiredPlugins' | 'unusable' | 'disableModelInvocation'
  >[]
}

export function resolveSubmissionSkillAvailability(
  routedSkills: ChatSkillContextItem[],
  {
    isPluginEnabled = () => true,
    unavailableSkillIds,
    loadedSkills,
  }: SubmissionSkillAvailability,
) {
  const { activeSkills, excludedSkills, excludedSkillDetails } =
    filterAvailableSkills(routedSkills, isPluginEnabled)
  const excludedSkillIds = routedSkills
    .filter((skill) => !activeSkills.includes(skill))
    .map((skill) => skill.id)
  if (unavailableSkillIds?.length && loadedSkills) {
    const catalog = new Map(loadedSkills.map((skill) => [skill.id, skill]))
    const seen = new Set(excludedSkillIds)
    for (const id of unavailableSkillIds) {
      if (seen.has(id)) continue
      const skill = catalog.get(id)
      if (!skill || !isSelectorCandidate(skill)) continue
      const availability = skillAvailability(skill, isPluginEnabled)
      if (availability.available) continue
      seen.add(id)
      excludedSkillIds.push(id)
      excludedSkills.push(skill.name)
      excludedSkillDetails.push({
        name: skill.name,
        missingPlugins: availability.missingPlugins,
      })
    }
  }
  return {
    activeSkills,
    excludedSkills,
    excludedSkillDetails,
    excludedSkillIds,
  }
}
