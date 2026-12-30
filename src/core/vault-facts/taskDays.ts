import { L } from '../../i18n/modelText'

export function taskDays(due: string | undefined, mark: string, asOf: string) {
  if (mark !== ' ' || due === undefined) return ''
  if (due === 'invalid')
    return L({ ko: '마감일을 읽지 못함', en: 'Unreadable due date' })
  const days = (Date.parse(due) - Date.parse(asOf)) / 86_400_000
  if (days === 0) return L({ ko: '오늘 마감', en: 'Due today' })
  return days < 0
    ? L({
        ko: `${-days}일 지남`,
        en: `${-days} ${days === -1 ? 'day' : 'days'} overdue`,
      })
    : L({
        ko: `${days}일 남음`,
        en: `${days} ${days === 1 ? 'day' : 'days'} left`,
      })
}

export function taskAsOfText(asOf: string) {
  return L({ ko: `기준일: ${asOf}.`, en: `As of: ${asOf}.` })
}
