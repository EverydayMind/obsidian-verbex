import type { CollectedTask } from './taskCollection'
import { compareTaskOwnerGroups } from './taskOwnerGroups'

export type TaskGroup = { key: string; items: CollectedTask[] }

export function localTaskDate(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0'))
    .join('-')
}

const dueOrder = ['overdue', 'today', 'week', 'later', 'none', 'invalid']
function dueGroup(due: string | undefined, today: string, end: string) {
  if (!due) return 'none'
  if (due === 'invalid') return 'invalid'
  if (due < today) return 'overdue'
  if (due === today) return 'today'
  return due <= end ? 'week' : 'later'
}

export function groupTasks(
  items: CollectedTask[],
  group: 'note' | 'owner' | 'due',
  today: string,
  search = '',
  noOwner = '(no owner)',
): TaskGroup[] {
  const query = search.toLowerCase()
  const filtered = items.filter((item) =>
    item.raw.toLowerCase().includes(query),
  )
  const groups = new Map<string, CollectedTask[]>()
  const date = new Date(`${today}T00:00:00`)
  date.setDate(date.getDate() + 7)
  const end = localTaskDate(date)
  for (const item of filtered) {
    const key =
      group === 'note'
        ? item.path
        : group === 'owner'
          ? (item.owner ?? '')
          : dueGroup(item.due, today, end)
    const rows = groups.get(key) ?? []
    rows.push(item)
    groups.set(key, rows)
  }
  const result = [...groups].map(([key, rows]) => ({ key, items: rows }))
  if (group === 'owner')
    result.sort((a, b) =>
      compareTaskOwnerGroups(
        a.key || noOwner,
        a.items.length,
        b.key || noOwner,
        b.items.length,
      ),
    )
  if (group === 'due') {
    // Items arrive in note order and then line order, so a stable sort on the
    // ISO date keeps that order within one date without collating paths.
    const order = new Map(items.map((item, index) => [item, index]))
    const rank = (item: CollectedTask) => order.get(item) ?? 0
    result.sort((a, b) => dueOrder.indexOf(a.key) - dueOrder.indexOf(b.key))
    for (const entry of result)
      entry.items.sort((a, b) => {
        const left = a.due ?? ''
        const right = b.due ?? ''
        return left < right ? -1 : left > right ? 1 : rank(a) - rank(b)
      })
  }
  return result
}
