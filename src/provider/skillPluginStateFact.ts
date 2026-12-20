import { L } from '../i18n/modelText'
import { skillAppliesToContext } from '../skills/skillScope'
import { matchSkillsByTriggers } from '../skills/skillTriggerMatching'
import { isAutomaticallySelectable } from '../skills/standaloneSkills'
import type { LoadedSkill } from '../verbex/types'

import type { PluginRunState } from './interop/pluginRunState'

type State = 'off' | 'enabled_not_running' | 'not_installed'
export type PluginStatePair = {
  pluginId: string
  state: State
  excluded: string[]
  matched: string[]
}
type Skill = Pick<
  LoadedSkill,
  | 'id'
  | 'name'
  | 'requiredPlugins'
  | 'trigger_keywords'
  | 'disableModelInvocation'
  | 'applies_to'
  | 'unusable'
>
export type PluginStateQuery = {
  request: string
  contextType: string | null | undefined
  workflowSkillIds?: readonly string[] | null
  excludedSkillIds: readonly string[]
}

export function cleanFactLabel(text: unknown, fallback: string): string {
  const clean = (value: string) => {
    const normalized = value
      .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, '')
      .replace(/\s+/gu, ' ')
      .replace(/"/g, "'")
      .trim()
    let end = Math.min(normalized.length, 60)
    if (end < normalized.length && /[\uD800-\uDBFF]/.test(normalized[end - 1]))
      end--
    return normalized.slice(0, end)
  }
  return (typeof text === 'string' ? clean(text) : '') || clean(fallback)
}

export function relevantPluginPairs(
  input: PluginStateQuery & {
    skills: readonly Skill[]
    runState: (id: string) => PluginRunState
  },
): PluginStatePair[] {
  const excluded = new Set(input.excludedSkillIds)
  const matched = new Set(
    matchSkillsByTriggers(input.request, input.skills, (skill) => skill.id),
  )
  const workflow =
    input.workflowSkillIds == null ? null : new Set(input.workflowSkillIds)
  const pairs = new Map<string, PluginStatePair>()
  const states = new Map<string, PluginRunState>()
  for (const kind of ['excluded', 'matched'] as const) {
    for (const skill of input.skills) {
      if (
        kind === 'excluded'
          ? !excluded.has(skill.id)
          : excluded.has(skill.id) ||
            !matched.has(skill.id) ||
            !!skill.unusable ||
            !isAutomaticallySelectable(skill) ||
            !skillAppliesToContext(skill.applies_to, input.contextType) ||
            (workflow !== null && !workflow.has(skill.id))
      )
        continue
      for (const id of skill.requiredPlugins ?? []) {
        if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) continue
        let pair = pairs.get(id)
        if (!pair) {
          if (pairs.size >= 3) continue
          const state = states.get(id) ?? input.runState(id)
          states.set(id, state)
          if (state === 'running' || state === 'unknown') continue
          pair = { pluginId: id, state, excluded: [], matched: [] }
          pairs.set(id, pair)
        }
        const name = cleanFactLabel(skill.name, skill.id)
        if (pair[kind].length < 3 && !pair[kind].includes(name))
          pair[kind].push(name)
      }
    }
  }
  return [...pairs.values()]
}

export function renderPluginStateFact(
  pairs: readonly PluginStatePair[],
  pluginName: (id: string) => string | undefined,
): string {
  return pairs
    .map((pair) => {
      const name = cleanFactLabel(pluginName(pair.pluginId), pair.pluginId)
      const state =
        pair.state === 'off'
          ? L({
              ko: '이 볼트에 설치되어 있지만 꺼져 있었다',
              en: 'was installed in this vault but turned off',
            })
          : pair.state === 'enabled_not_running'
            ? L({
                ko: '설정에서 켜져 있지만 실행되고 있지 않았다',
                en: 'was turned on in settings but not running',
              })
            : L({
                ko: '이 볼트에 설치되어 있지 않았다',
                en: 'was not installed in this vault',
              })
      const names = (items: string[]) =>
        items
          .map((item) => `"${cleanFactLabel(item, pair.pluginId)}"`)
          .join(', ')
      let line = L({
        ko: `[호스트 기능 상태] 제출 시점에 "${name}" 플러그인(${pair.pluginId})이 ${state}.`,
        en: `[Host capability status] At submission, the "${name}" plugin (${pair.pluginId}) ${state}.`,
      })
      if (pair.excluded.length)
        line += L({
          ko: ` 이 플러그인이 필요해 이번 요청에서 빠진 Skill: ${names(pair.excluded)}.`,
          en: ` Skills left out of this request because they need this plugin: ${names(pair.excluded)}.`,
        })
      if (pair.matched.length)
        line += L({
          ko: ` 이 요청과 맞고 이 플러그인이 필요한 Skill: ${names(pair.matched)}.`,
          en: ` Skills that match this request and need this plugin: ${names(pair.matched)}.`,
        })
      return line
    })
    .join('\n')
}
