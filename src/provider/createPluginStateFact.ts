import type { VerbexController } from '../VerbexController'
import { normalizeWorkflowRef } from '../workflow/workflowRef'

import { pluginRunState } from './interop/discovery'
import { pluginManifestName } from './interop/pluginRunState'
import {
  type PluginStateQuery,
  relevantPluginPairs,
  renderPluginStateFact,
} from './skillPluginStateFact'

export function createPluginStateFact(host: VerbexController) {
  return async (
    query: PluginStateQuery & { workflowIds?: readonly string[] },
  ): Promise<string> => {
    try {
      const skills = await host.catalogService.loadSkills()
      const workflowIds = query.workflowIds?.map(normalizeWorkflowRef)
      const workflowSkillIds = workflowIds?.length
        ? skills
            .filter(
              (skill) =>
                !skill.workflow ||
                workflowIds.includes(normalizeWorkflowRef(skill.workflow)),
            )
            .map((skill) => skill.id)
        : query.workflowSkillIds
      return renderPluginStateFact(
        relevantPluginPairs({
          ...query,
          workflowSkillIds,
          skills,
          runState: (id) => pluginRunState(host.getApp(), id),
        }),
        (id) => pluginManifestName(host.getApp(), id),
      )
    } catch {
      return ''
    }
  }
}
