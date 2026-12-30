import { DEFAULT_EXPORT_FOLDER } from '../../constants'
import { assertNotAiPrivate } from '../../security/aiPrivateRefusal'
import { assertSafeWritePath } from '../obsidian-core/exactVaultFile'
import { parseNoteArgs } from '../vault-facts/noteQueryArgs'
import {
  collectNoteQueryScope,
  queryConditionPrefix,
} from '../vault-facts/noteQueryScope'
import { taskAsOfText } from '../vault-facts/taskDays'
import { taskFolderCounts } from '../vault-facts/taskFolderCounts'
import { localTaskDate } from '../vault-facts/taskGrouping'
import {
  assertTaskActive,
  collectTaskEntries,
  taskEntryReader,
} from '../vault-facts/taskQueryEntries'
import { unindexed as unindexedText } from '../vault-facts/taskQueryResultText'

import { CENSUS_EXPORT_LIMITS } from './censusExport'
import {
  type ToolArgs,
  type ToolExecutionContext,
  type ToolResult,
  changeHelper,
} from './localToolCommon'
import {
  sortTaskExportRows,
  taskExportRow,
  taskText,
} from './taskListExportRows'
import { taskExportText as text } from './taskListExportText'

const TOOL = 'export_task_list'

async function exportPath(
  ctx: ToolExecutionContext,
  requested: unknown,
  now: Date,
) {
  const stamp = now.toISOString().replace(/[:.]/g, '-')
  const raw =
    requested === undefined
      ? `${DEFAULT_EXPORT_FOLDER}/Tasks ${stamp}.md`
      : requested
  if (typeof raw !== 'string' || !raw.toLowerCase().endsWith('.md'))
    throw new Error(text.path())
  const path = assertSafeWritePath(ctx, raw)
  if (path.toLowerCase().startsWith('.verbex/'))
    throw new Error(text.internal())
  assertNotAiPrivate(path)
  if (
    (ctx.app.vault.getAbstractFileByPath?.(path) ??
      ctx.app.vault.getFileByPath?.(path)) ||
    (await ctx.app.vault.adapter?.exists(path))
  )
    throw new Error(text.exists(path))
  return path
}

export async function exportTaskList(
  args: ToolArgs,
  ctx: ToolExecutionContext,
  clock: () => Date = () => new Date(),
): Promise<ToolResult> {
  const limits = CENSUS_EXPORT_LIMITS
  const deadline = Date.now() + limits.ms
  const check = () => {
    assertTaskActive(ctx)
    if (Date.now() >= deadline)
      throw new Error(text.timeLimit(limits.ms / 1000))
  }
  try {
    check()
    const { new_path, sort_by, ...filters } = args
    if (sort_by !== undefined && sort_by !== 'folder' && sort_by !== 'due')
      throw new Error(text.sort())
    if (
      ['limit', 'offset', 'group_by'].some((key) => Object.hasOwn(filters, key))
    )
      throw new Error(text.paged())
    const q = parseNoteArgs(filters, true, TOOL)
    const scope = await collectNoteQueryScope(ctx, q, true)
    if (!scope.ok) throw new Error(scope.text)
    const { entries, dueHeader } = await collectTaskEntries(
      scope.candidates,
      q,
      check,
    )
    const { warnings, unindexed } = scope
    const notice = unindexed ? unindexedText(unindexed).trim() : ''
    if (!entries.length)
      throw new Error(
        [text.empty(), notice, dueHeader.trim(), ...warnings]
          .filter(Boolean)
          .join('\n'),
      )
    if (entries.length > limits.rows) throw new Error(text.rows(limits.rows))
    const now = clock()
    const path = await exportPath(ctx, new_path, now)
    const asOf = q.as_of ?? localTaskDate(now)
    const summary = [
      text.count(entries.length),
      notice,
      taskFolderCounts(entries, q.folder, unindexed, true),
    ]
      .filter(Boolean)
      .join('\n')
    const header = [
      text.title(),
      text.condition(JSON.stringify({ status: q.status, ...filters })),
      taskAsOfText(asOf),
      summary,
      text.time(now.toISOString()),
      queryConditionPrefix(q),
      ...warnings,
      dueHeader.trim(),
    ]
      .filter(Boolean)
      .join('\n')
    const table = `${text.table()}\n| --- | --- | --- | --- | --- | --- |\n`
    const encoder = new TextEncoder()
    let bytes = encoder.encode(`${header}\n\n${table}`).length
    const read = taskEntryReader(check)
    const rows = []
    for (const entry of entries) {
      const row = taskExportRow(
        entry.note.path,
        entry.line,
        taskText(await read(entry), q.status),
        entry.mark,
        asOf,
      )
      bytes += encoder.encode(row.table).length + 1
      if (bytes > limits.bytes) throw new Error(text.bytes(limits.bytes))
      rows.push(row)
    }
    const body = sortTaskExportRows(rows, sort_by)
      .map((row) => row.table)
      .join('\n')
    check()
    return changeHelper(TOOL, {
      op: 'create',
      kind: 'create',
      before: null,
      path,
      after: `${header}\n\n${table}${body}\n`,
      approvalMode: 'whole_change',
      resultSummary: [summary, ...warnings, dueHeader.trim()]
        .filter(Boolean)
        .join('\n'),
    })
  } catch (error) {
    return { kind: 'error', message: (error as Error).message }
  }
}
