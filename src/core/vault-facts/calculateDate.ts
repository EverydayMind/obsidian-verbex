import { L } from '../../i18n/modelText'

import { DAY, describe, parseDate } from './dateCalcHelpers'

const token =
  /(?<![\d.])(?:19\d{2}|20\d{2}|21\d{2}|2200)-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?!\d)/
const form = /^(\d{4}-\d{2}-\d{2})\s*([+-])\s*(\d{4}-\d{2}-\d{2}|\d+)$/

export function calculateDate(expression: string): string | undefined {
  if (!token.test(expression)) return undefined
  const error = () =>
    new Error(
      L({
        ko: '날짜 식은 날짜 - 날짜 또는 날짜 ± 정수(36500 이하)입니다. 예: 2026-12-30 - 2026-08-04, 2026-12-30 + 3.',
        en: 'Use date - date or date ± integer (at most 36500). Examples: 2026-12-30 - 2026-08-04, 2026-12-30 + 3.',
      }),
    )
  let input = expression.trim()
  while (input.startsWith('(') && input.endsWith(')'))
    input = input.slice(1, -1).trim()
  const match = form.exec(input)
  if (!match) throw error()
  try {
    const from = parseDate(match[1])
    if (match[3].includes('-')) {
      if (match[2] !== '-') throw error()
      const days = (from - parseDate(match[3])) / DAY
      return L({
        ko: `${expression} = ${days}일 (날짜로 계산)`,
        en: `${expression} = ${days} days (calculated as dates)`,
      })
    }
    const offset = Number(match[3])
    if (offset > 36500) throw error()
    const target = from + (match[2] === '+' ? offset : -offset) * DAY
    parseDate(new Date(target).toISOString().slice(0, 10))
    return L({
      ko: `${expression} = ${describe(target)} (날짜로 계산)`,
      en: `${expression} = ${describe(target)} (calculated as dates)`,
    })
  } catch {
    throw error()
  }
}
