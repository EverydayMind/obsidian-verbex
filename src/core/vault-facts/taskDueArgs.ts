import { L } from '../../i18n/modelText'
import type { ToolArgs } from '../tools/localToolCommon'

import { validTaskDate } from './taskDueDate'

function dayAfter(date: string): string {
  const next = new Date(`${date}T00:00:00Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  return next.toISOString().slice(0, 10)
}

export function validateTaskDueArgs(args: ToolArgs, tool = 'list_tasks'): void {
  const call = (next: ToolArgs) => `${tool}(${JSON.stringify(next)})`
  for (const key of ['due_from', 'due_before', 'as_of']) {
    if (args[key] !== undefined && !validTaskDate(args[key])) {
      // Dropping the argument here would invite a call without the condition.
      const form = call({ ...args, [key]: 'YYYY-MM-DD' })
      throw new Error(
        L({
          ko: `${key}에는 달력에 있는 날짜를 YYYY-MM-DD 형식으로 넣어야 합니다. 호출 형식: ${form}`,
          en: `${key} must be a real calendar date in YYYY-MM-DD format. Call form: ${form}`,
        }),
      )
    }
  }
  const { due_from: from, due_before: before } = args
  if (typeof from !== 'string' || typeof before !== 'string' || from < before)
    return
  const corrected = call(
    from === before
      ? { ...args, due_before: dayAfter(before) }
      : { ...args, due_from: before, due_before: from },
  )
  throw new Error(
    L({
      ko: `due_before는 그날을 포함하지 않으므로 due_from보다 늦어야 합니다. 고친 호출: ${corrected}`,
      en: `due_before does not include that day, so it must be later than due_from. Corrected call: ${corrected}`,
    }),
  )
}
