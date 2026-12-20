import { Bm25Index } from '../../core/rag/bm25'
import { skillAppliesToContext } from '../../skills/skillScope'

import type { SelectionCandidate } from './selectionBudget'

export function fitScopedSkills<T extends SelectionCandidate>(
  skills: readonly T[],
  room: number,
  input: { query: string; contextType: string | null },
  costs: ReadonlyMap<string, number>,
  total: (skills: readonly T[]) => number,
): T[] {
  const scoped = skills.filter((skill) =>
    skillAppliesToContext(skill.applies_to, input.contextType),
  )
  if (total(scoped) <= room) return scoped
  const scores = new Map<string, number>()
  const index = new Bm25Index(
    scoped.map((skill) => `${skill.name}\n${skill.overview}`),
  )
  for (const hit of index.search(input.query))
    scores.set(scoped[hit.index].id, hit.score)
  const ranked = [...scoped].sort(
    (a, b) =>
      (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0) ||
      a.id.localeCompare(b.id, 'en'),
  )
  const keptIds = new Set<string>()
  let used = 0
  for (const skill of ranked) {
    const cost = costs.get(skill.id) ?? 0
    if (used + cost > room) break
    keptIds.add(skill.id)
    used += cost
  }
  // Keep the original list order for the model.
  return skills.filter((skill) => keptIds.has(skill.id))
}
