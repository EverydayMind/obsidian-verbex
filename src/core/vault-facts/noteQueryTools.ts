import type {
  ToolArgs,
  ToolExecutionContext,
  ToolResult,
} from '../tools/localToolCommon'

import { noteMinuteTie } from './minuteTie'
import { queryNotes } from './noteQuery'
import { parseNoteArgs } from './noteQueryArgs'
import { formatNoteQueryGroups } from './noteQueryCrossGroup'
import { displayFields, tieFact } from './noteQueryFacts'
import { fieldSummary } from './noteQueryFieldSummary'
import { numericText } from './noteQueryNumericText'
import { rowValue } from './noteQueryRowValue'
import {
  assertQueryActive,
  collectNoteQueryScope,
  queryConditionPrefix,
} from './noteQueryScope'
import { sortFact } from './noteQuerySortFact'
import { tellingFields } from './noteQueryTellingFields'
import * as modelText from './noteQueryToolsText'
import { taskResult } from './taskQueryResult'

export async function executeNoteQuery(
  tool: string,
  args: ToolArgs,
  ctx: ToolExecutionContext,
  clock: () => Date = () => new Date(),
): Promise<ToolResult> {
  try {
    assertQueryActive(ctx)
    const tasks = tool === 'list_tasks',
      q = parseNoteArgs(args, tasks)
    const prefix = queryConditionPrefix(q)
    const withPrefix = (text: string) => (prefix ? `${prefix}\n${text}` : text)
    const collected = await collectNoteQueryScope(ctx, q, tasks)
    if (!collected.ok)
      return {
        kind: 'read',
        text: withPrefix(collected.text),
        facts: { completeness: 'partial', errorCode: 'budget' },
      }
    const { candidates, fallback, warnings, unindexed, scope } = collected
    const needle = q.text?.toLowerCase()
    if (!tasks && needle)
      for (const n of candidates) {
        assertQueryActive(ctx)
        const body = (await n.read()).slice(n.bodyOffset).toLowerCase()
        let pos = 0,
          count = 0
        while ((pos = body.indexOf(needle, pos)) !== -1) {
          count++
          pos += needle.length
        }
        n.textCount = count
      }
    if (tasks) {
      return await taskResult(candidates, q, ctx, {
        scope,
        unindexed,
        warnings,
        prefix,
        args,
        clock,
      })
    }
    const result = queryNotes(candidates, q)
    let text = modelText.scope(
      fallback.header,
      q.folder ?? modelText.all(),
      scope,
      result.notes.length,
    )
    if (warnings.length) text = `${warnings.join('\n')}\n${text}`
    if (q.numeric_field)
      text += `\n${numericText(result.notes, q.numeric_field)}`
    if (q.text) text += modelText.occurrences(q.text, result.textTotal)
    if (
      [...q.where.map((c) => c.field), q.sort_by, ...q.fields].some((f) =>
        /^tasks\.(open|done)$/i.test(f),
      )
    )
      text += modelText.taskTotals(result.open, result.done)
    const grouped = formatNoteQueryGroups(
      result.notes,
      result.groups,
      q,
      result.crossGroups,
    )
    const groupPartial = grouped.partial
    text += grouped.text
    text += sortFact(result.notes, q.sort_by)
    const fields = [...displayFields(q), ...tellingFields(result.notes, q)]
    text += fieldSummary(result.notes, fields, q)
    if (result.notes.length)
      text += modelText.page(
        q.offset + 1,
        result.notes.length,
        q.sort_by,
        q.order,
      )
    let returned = 0
    for (const n of result.notes.slice(q.offset, q.offset + q.limit)) {
      const line = `\n${n.path}${fields
        .map((f) => `\t${f}=${rowValue(n, f)}`)
        .join('')}`
      if (returned && text.length + line.length > 11700) break
      text += line
      returned++
    }
    const next =
      q.offset + returned < result.notes.length
        ? q.offset + returned
        : undefined
    text += tieFact(result.notes, q, returned)
    if (next !== undefined) text += modelText.nextPage(next)
    text += noteMinuteTie(result.notes, q.sort_by)
    assertQueryActive(ctx)
    return {
      kind: 'read',
      text: withPrefix(text),
      facts: {
        total: result.notes.length,
        returned,
        ...(next !== undefined ? { nextOffset: next } : {}),
        completeness:
          fallback.incomplete || groupPartial || next !== undefined
            ? 'partial'
            : 'complete',
      },
    }
  } catch (e) {
    return {
      kind: 'error',
      message: e instanceof Error ? e.message : modelText.queryError(),
    }
  }
}
