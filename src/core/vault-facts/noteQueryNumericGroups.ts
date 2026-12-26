import { L } from '../../i18n/modelText'

import { aggregateNumeric } from './noteQueryNumeric'
import type { Note } from './noteQueryValues'
import { formatNumber } from './numberText'

export function numericGroupFacts(
  notes: Note[],
  groupBy: string,
  groupDate: string | undefined,
  field: string,
  groupAxisKeys: (note: Note, field: string, groupDate?: string) => string[],
) {
  const groups = new Map<string, Note[]>()
  let multi = 0
  for (const note of notes) {
    const keys = groupAxisKeys(note, groupBy, groupDate)
    if (keys.length > 1 && aggregateNumeric([note], field).count) multi++
    for (const key of keys) {
      const members = groups.get(key) ?? []
      members.push(note)
      groups.set(key, members)
    }
  }
  const lines = new Map<string, string>()
  for (const [key, members] of groups) {
    const result = aggregateNumeric(members, field)
    const n = result.count
    lines.set(
      key,
      !n
        ? L({ ko: '\t수 0개', en: '\t0 numbers' })
        : result.overflow
          ? L({
              ko: `\t수 ${n}개, 합계가 수 범위를 넘었다`,
              en: `\t${n} numbers, the sum exceeds the number range`,
            })
          : L({
              ko: `\t수 ${n}개, 합계 ${formatNumber(result.sum)}, 평균 ${formatNumber(result.sum.div(n))}`,
              en: `\t${n} numbers, sum ${formatNumber(result.sum)}, average ${formatNumber(result.sum.div(n))}`,
            }),
    )
  }
  const multiFact = multi
    ? L({
        ko: `수가 든 노트 ${multi}개가 여러 묶음에 들어가 묶음마다 더해졌다. 전체 합계는 묶음 합계를 더하지 말고 위 숫자 필드 문장의 값을 쓴다.`,
        en: `${multi} notes with numbers belong to several groups and were added to each. For the overall sum, use the numeric field sentence above instead of adding group sums.`,
      })
    : ''
  const defaultFact = L({
    ko: '목록 값은 여러 묶음에 셀 수 있습니다.',
    en: 'List values may be counted in multiple groups.',
  })
  return { lines, multiFact, defaultFact }
}
