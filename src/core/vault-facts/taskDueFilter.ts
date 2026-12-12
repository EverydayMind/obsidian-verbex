import { L } from '../../i18n/modelText'

import type { QueryArgs } from './noteQueryArgs'
import { taskDueDate } from './taskDueDate'

export function taskDueFilter(q: QueryArgs) {
  let missing = 0,
    invalid = 0
  return {
    matches(line: string) {
      const date = taskDueDate(line)
      if (date === undefined) {
        missing++
        return false
      }
      if (date === 'invalid') {
        invalid++
        return false
      }
      return (
        !(q.due_from && date < q.due_from) &&
        !(q.due_before && date >= q.due_before)
      )
    },
    header() {
      const condition = [
        q.due_from &&
          L({
            ko: `${q.due_from}부터(그날 포함)`,
            en: `on or after ${q.due_from}`,
          }),
        q.due_before &&
          L({
            ko: `${q.due_before} 전(그날 제외)`,
            en: `before ${q.due_before} (excluding that day)`,
          }),
      ]
        .filter(Boolean)
        .join(', ')
      return L({
        ko: `\n기한 조건: ${condition}.${missing ? ` 기한 표기가 없어 뺀 할 일 ${missing}개.` : ''}${invalid ? ` 날짜가 잘못된 기한 ${invalid}개.` : ''}`,
        en: `\nDue condition: ${condition}.${missing ? ` Tasks excluded without a due date: ${missing}.` : ''}${invalid ? ` Tasks excluded with an invalid due date: ${invalid}.` : ''}`,
      })
    },
  }
}
