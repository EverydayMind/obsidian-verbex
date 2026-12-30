import type { ToolExecutionContext } from '../tools/localToolCommon'

import type { Note } from './noteQuery'
import type { QueryArgs } from './noteQueryArgs'
import { taskDueFilter } from './taskDueFilter'
import { aborted } from './taskQueryResultText'

export type TaskEntry = {
  note: Note
  line: number
  mark: string
  text?: string
}

export function assertTaskActive(ctx: ToolExecutionContext) {
  if (ctx.signal?.aborted) throw new Error(aborted())
}

export function taskItems(
  listItems: Note['listItems'],
  status: QueryArgs['status'],
) {
  return listItems
    .filter(
      (item): item is typeof item & { task: string } =>
        item.task !== undefined &&
        (status === 'all' ||
          (status === 'open' ? item.task === ' ' : item.task !== ' ')),
    )
    .sort((a, b) => a.position.start.line - b.position.start.line)
}
export async function collectTaskEntries(
  notes: Note[],
  q: QueryArgs,
  check: () => void,
) {
  const entries: TaskEntry[] = []
  const phrase = q.text?.toLowerCase()
  const due = q.due_from || q.due_before ? taskDueFilter(q) : undefined
  for (const note of notes.sort((a, b) => a.path.localeCompare(b.path, 'ko'))) {
    check()
    const items = taskItems(note.listItems, q.status)
    const lines =
      (phrase || q.group_by === 'owner' || due) && items.length
        ? (await note.read()).split(/\r?\n/)
        : undefined
    for (const item of items) {
      const line = item.position.start.line
      const text = lines?.[line] ?? ''
      if (phrase && !text.toLowerCase().includes(phrase)) continue
      if (due && !due.matches(text)) continue
      entries.push({
        note,
        line,
        mark: item.task,
        text: lines ? text : undefined,
      })
    }
  }
  check()
  return { entries, dueHeader: due?.header() ?? '' }
}

/** Reads each requested note once. Entries without a body filter are lazy. */
export function taskEntryReader(check: () => void) {
  let last: Note | undefined
  let lines: string[] = []
  return async (entry: TaskEntry) => {
    check()
    if (entry.text !== undefined) return entry.text
    if (last !== entry.note) {
      lines = (await entry.note.read()).split(/\r?\n/)
      check()
      last = entry.note
    }
    return lines[entry.line] ?? ''
  }
}
