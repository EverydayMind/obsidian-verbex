import type { Condition, QueryArgs } from './noteQueryArgs'
import { crossGroupNotes, groupAxisKeys } from './noteQueryCrossGroup'
import { frontmatter } from './noteQueryFacts'
import { compareKeys, numberOf, sortKey } from './noteQuerySortKey'
import { norm, values } from './noteQueryValues'
import type { Note } from './noteQueryValues'
export { values } from './noteQueryValues'
export type { Note } from './noteQueryValues'

export function matches(n: Note, c: Condition): boolean {
  if (n.frontmatterKnown === false && frontmatter(c.field)) return false
  const v = values(n, c.field)
  if (c.op === 'exists') return v.length > 0
  if (c.op === 'missing') return !v.length
  const target = (norm(c.value) ?? '').toLowerCase()
  const hit = v.some((item) => {
    if (item.object) return false
    const a = item.text.trim().toLowerCase()
    const eq =
      c.field.toLowerCase() === 'tag'
        ? a === target || a.startsWith(`${target}/`)
        : a === target
    if (c.op === 'eq' || c.op === 'ne') return eq
    if (c.op === 'contains') return a.includes(target)
    // October 15 is within "up to 2026-10" and "up to 2026", and a time is within its day.
    const left =
      /^\d{4}(?:-\d{2}){0,2}$/.test(target) && /^\d{4}-\d{2}-\d{2}/.test(a)
        ? a.slice(0, target.length)
        : a
    const targetNumber = numberOf(target)
    const leftNumber = numberOf(left)
    // A date value against another bare number target keeps text order.
    if (
      targetNumber !== undefined &&
      leftNumber === undefined &&
      !/^\d{4}-\d{2}-\d{2}/.test(left)
    )
      return false
    const cmp =
      targetNumber !== undefined && leftNumber !== undefined
        ? leftNumber - targetNumber
        : left.localeCompare(target, 'ko')
    return c.op === 'gte' ? cmp >= 0 : cmp <= 0
  })
  return c.op === 'ne' ? !hit : hit
}
export function queryNotes(notes: Note[], q: QueryArgs) {
  const found = notes.filter(
    (n) =>
      q.where.every((c) => matches(n, c)) &&
      (!q.text || (n.textCount ?? 0) > 0),
  )
  const groups = new Map<string, number>()
  if (q.group_by && !q.split_by)
    for (const n of found) {
      for (const key of groupAxisKeys(n, q.group_by, q.group_date))
        groups.set(key, (groups.get(key) ?? 0) + 1)
    }
  const crossGroups =
    q.group_by && q.split_by ? crossGroupNotes(found, q) : undefined
  found.sort(
    (a, b) =>
      compareKeys(
        sortKey(a, q.sort_by),
        sortKey(b, q.sort_by),
        q.order === 'desc',
      ) || a.path.localeCompare(b.path, 'ko'),
  )
  return {
    notes: found,
    groups: [...groups].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'),
    ),
    ...(crossGroups ? { crossGroups } : {}),
    textTotal: found.reduce((sum, n) => sum + (n.textCount ?? 0), 0),
    open: found.reduce(
      (sum, n) => sum + Number(values(n, 'tasks.open')[0]?.text),
      0,
    ),
    done: found.reduce(
      (sum, n) => sum + Number(values(n, 'tasks.done')[0]?.text),
      0,
    ),
  }
}
