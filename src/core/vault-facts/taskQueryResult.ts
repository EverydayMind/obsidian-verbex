import type {
  ToolArgs,
  ToolExecutionContext,
  ToolResult,
} from '../tools/localToolCommon'

import type { Note } from './noteQuery'
import type { QueryArgs } from './noteQueryArgs'
import { taskCounts } from './noteQueryFacts'
import { taskFolderCounts } from './taskFolderCounts'
import { localTaskDate } from './taskGrouping'
import { groupTaskOwners } from './taskOwnerGroups'
import { assertTaskActive, collectTaskEntries } from './taskQueryEntries'
import { taskPageResult } from './taskQueryPage'
import * as modelText from './taskQueryResultText'
import { renderTaskQueryRows } from './taskQueryRows'

export { taskItems } from './taskQueryEntries'

type PageContext = {
  scope: number
  unindexed: number
  warnings: string[]
  prefix: string
  args: ToolArgs
  clock: () => Date
}

export async function taskResult(
  notes: Note[],
  q: QueryArgs,
  ctx: ToolExecutionContext,
  page: PageContext,
): Promise<ToolResult> {
  const check = () => assertTaskActive(ctx)
  const { entries, dueHeader } = await collectTaskEntries(notes, q, check)
  const total = entries.length
  const { args, scope, unindexed, warnings, prefix } = page
  const asOf = q.as_of ?? localTaskDate(page.clock())
  const headings = [
    prefix,
    ...warnings,
    modelText.scope(
      unindexed ? modelText.unindexed(unindexed) : '',
      q.path ?? q.folder ?? modelText.all(),
      scope,
      total,
      new Set(entries.map((entry) => entry.note.path)).size,
    ) + dueHeader,
  ]
  if (!q.offset) {
    const counts = taskFolderCounts(entries, q.folder, unindexed)
    if (counts) headings.push(counts)
    headings[headings.length - 1] += taskCounts(entries)
  }
  const grouped =
    q.group_by === 'owner' && total ? groupTaskOwners(entries) : undefined
  if (grouped) headings.push(grouped.header.trimStart())
  const rows =
    grouped?.rows ??
    entries.map((entry) => ({
      entry,
      heading: entry.note.path,
      label: '',
    }))
  const { text, returned } = await renderTaskQueryRows(
    rows.slice(q.offset, q.offset + q.limit),
    headings.filter(Boolean).join('\n'),
    asOf,
    check,
  )
  return taskPageResult(
    text,
    total,
    returned,
    q.offset,
    unindexed,
    args,
    ctx.exposedToolNames,
  )
}
