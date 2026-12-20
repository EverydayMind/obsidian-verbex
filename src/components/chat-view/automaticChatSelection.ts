import { partitionSelectedSkillIds } from '../../skills/pluginUnavailableSelection'
import { resolveAutomaticSkills } from '../../skills/standaloneSkills'
import {
  MAX_SELECTED_WORKFLOW_GUIDES,
  type PromptGenerator,
} from '../../utils/chat/promptGenerator'
import type { SelectionSizeFact } from '../../utils/obsidian'

import { workflowAuditText } from './selectionEvidence'
import { markRecommendedContexts } from './selectionUsage'

export async function prepareAutomaticChatSelection(input: {
  generator: Pick<
    PromptGenerator,
    | 'buildSkillContext'
    | 'buildWorkflowContext'
    | 'selectWorkflowBySkillBindings'
  >
  rawKeywordIds: string[]
  llmSelection: { skills: string[]; workflows: string[] } | null
  sizeFact: SelectionSizeFact | null
  isRunning: (id: string) => boolean
  keywordOnly?: boolean
}) {
  const { generator, rawKeywordIds, llmSelection, isRunning } = input
  const [catalog, workflows] = await Promise.all([
    generator.buildSkillContext(null),
    generator.buildWorkflowContext(null),
  ])
  const blockedIds = new Set(
    partitionSelectedSkillIds(
      catalog.map((skill) => skill.id),
      catalog,
      isRunning,
    ).pluginUnavailable,
  )
  const keyword = partitionSelectedSkillIds(rawKeywordIds, catalog, isRunning)
  const rawLlmIds = llmSelection?.skills ?? []
  const llm = partitionSelectedSkillIds(rawLlmIds, catalog, isRunning)
  const pluginUnavailable = [
    ...new Set([...keyword.pluginUnavailable, ...llm.pluginUnavailable]),
  ]
  const allSkills = catalog.filter((skill) => !blockedIds.has(skill.id))
  const skillBoundWorkflowId = await generator.selectWorkflowBySkillBindings(
    keyword.runnable,
  )
  const recommendation = input.keywordOnly
    ? {
        skillIds: keyword.runnable,
        workflowIds: skillBoundWorkflowId ? [skillBoundWorkflowId] : [],
        workflowEvidence: {},
        suggestedSkillIds: [],
        suggestedWorkflowIds: [],
      }
    : resolveAutomaticSkills({
        sizeFact: input.sizeFact,
        skillBoundWorkflowId,
        llmWorkflowIds: llmSelection?.workflows ?? [],
        keywordSkills: keyword.runnable,
        llmSkills: llm.runnable,
        allSkills,
        runnableWorkflowIds: workflows.map((workflow) => workflow.id),
      })
  const recommendedSkillIds = recommendation.skillIds
  const recommendedWorkflowIds = recommendation.workflowIds.slice(
    0,
    MAX_SELECTED_WORKFLOW_GUIDES,
  )
  const unavailableAudit =
    pluginUnavailable.length > 0
      ? `, plugin-unavailable(${pluginUnavailable.join(', ')})`
      : ''
  return {
    keywordSkills: keyword.runnable,
    llmSkills: llm.runnable,
    pluginUnavailable,
    recommendedSkillIds,
    recommendedWorkflowIds,
    workflowEvidence: recommendation.workflowEvidence,
    suggestedSkillIds: recommendation.suggestedSkillIds,
    suggestedWorkflowIds: recommendation.suggestedWorkflowIds,
    auditSummary: `Selection complete: skills(${rawLlmIds.join(', ') || 'none'}), workflow(${workflowAuditText(recommendation.workflowEvidence)}), keyword(${rawKeywordIds.join(', ') || 'none'})${unavailableAudit}`,
    ...markRecommendedContexts(
      allSkills,
      workflows,
      recommendedSkillIds,
      recommendedWorkflowIds,
    ),
  }
}
