import type { ToolExecutionContext, ToolResult } from '../tools/localToolCommon'

import type { Note } from './noteQuery'
import type { QueryArgs } from './noteQueryArgs'
import { taskCounts } from './noteQueryFacts'
import { taskDueFilter } from './taskDueFilter'
import { ownerResult } from './taskOwnerGroups'
import * as modelText from './taskQueryResultText'

const cut = (s: string, max: number) =>
  s.length > max ? `${s.slice(0, max - 1)}…` : s
const abort = (ctx: ToolExecutionContext) => {
  if (ctx.signal?.aborted) throw new Error(modelText.aborted())
}
export function taskItems(
  listItems: Note['listItems'],
  status: QueryArgs['status'],
) {
  return listItems
    .filter(
      (item) =>
        item.task !== undefined &&
        (status === 'all' ||
          (status === 'open' ? item.task === ' ' : item.task !== ' ')),
    )
    .sort((a, b) => a.position.start.line - b.position.start.line)
}
export async function taskResult(
  notes: Note[],
  q: QueryArgs,
  ctx: ToolExecutionContext,
  scope: number,
  unindexed: number,
  warnings: string[],
): Promise<ToolResult> {
  const entries: { note: Note; line: number; text?: string }[] = []
  const phrase = q.text?.toLowerCase()
  const due = q.due_from || q.due_before ? taskDueFilter(q) : undefined
  for (const n of notes.sort((a, b) => a.path.localeCompare(b.path, 'ko'))) {
    const items = taskItems(n.listItems, q.status)
    let lines: string[] | undefined
    if ((q.text || q.group_by === 'owner' || due) && items.length) {
      abort(ctx)
      lines = (await n.read()).split(/\r?\n/)
    }
    for (const item of items) {
      const line = item.position.start.line
      const text = lines?.[line] ?? ''
      if (phrase && !text.toLowerCase().includes(phrase)) continue
      if (due && !due.matches(text)) continue
      entries.push({ note: n, line, text: lines ? text : undefined })
    }
  }
  const countNotes = new Set(entries.map((e) => e.note.path)).size
  let text = modelText.scope(
    unindexed ? modelText.unindexed(unindexed) : '',
    q.path ?? q.folder ?? modelText.all(),
    scope,
    entries.length,
    countNotes,
  )
  if (due) text += due.header()
  if (!q.offset) text += taskCounts(entries)
  if (warnings.length) text = `${warnings.join('\n')}\n${text}`
  if (q.group_by === 'owner' && entries.length) {
    abort(ctx)
    return ownerResult(entries, q, text, unindexed)
  }
  let returned = 0,
    last = '',
    lines: string[] = []
  for (const entry of entries.slice(q.offset, q.offset + q.limit)) {
    if (entry.text === undefined && last !== entry.note.path) {
      abort(ctx)
      lines = (await entry.note.read()).split(/\r?\n/)
    }
    const row = `${last === entry.note.path ? '' : `\n${entry.note.path}`}\nL${entry.line + 1} ${cut(entry.text ?? lines[entry.line] ?? '', 300)}`
    if (text.length + row.length > 11950) break
    text += row
    last = entry.note.path
    returned++
  }
  const next =
    q.offset + returned < entries.length ? q.offset + returned : undefined
  if (next !== undefined) text += modelText.nextPage(next)
  abort(ctx)
  return {
    kind: 'read',
    text,
    facts: {
      total: entries.length,
      returned,
      ...(next !== undefined ? { nextOffset: next } : {}),
      completeness: unindexed || next !== undefined ? 'partial' : 'complete',
    },
  }
}
