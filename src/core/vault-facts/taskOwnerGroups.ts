import { taskOwners } from './taskOwner'
import * as modelText from './taskOwnerText'
import type { TaskEntry } from './taskQueryEntries'

const cut = (s: string, max: number) =>
  s.length > max ? `${s.slice(0, max - 1)}…` : s

export function compareTaskOwnerGroups(
  a: string,
  aCount: number,
  b: string,
  bCount: number,
) {
  return bCount - aCount || a.localeCompare(b, 'ko')
}

export function groupTaskOwners(entries: TaskEntry[]) {
  const groups = new Map<string, TaskEntry[]>()
  const { named, owners } = taskOwners(entries.map((entry) => entry.text ?? ''))
  for (const [index, entry] of entries.entries()) {
    const owner = owners[index] ?? modelText.noOwner()
    const group = groups.get(owner) ?? []
    group.push(entry)
    groups.set(owner, group)
  }
  const ordered = [...groups].sort((a, b) =>
    compareTaskOwnerGroups(a[0], a[1].length, b[0], b[1].length),
  )
  const summary = ordered
    .slice(0, 30)
    .map(([name, rows]) => `${cut(name, 80)} ${rows.length}`)
  if (ordered.length > 30)
    summary.push(modelText.moreOwners(ordered.length - 30))
  return {
    header: modelText.ownerGroups(ordered.length, summary.join(' · '), named),
    rows: ordered.flatMap(([name, rows]) =>
      rows.map((entry) => ({
        entry,
        heading: `### ${name} (${rows.length})`,
        label: `${entry.note.path} `,
      })),
    ),
  }
}
