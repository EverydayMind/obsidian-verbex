import { L } from '../../i18n/modelText'

import { aggregateNumeric } from './noteQueryNumeric'
import type { Note } from './noteQueryValues'
import { formatNumber } from './numberText'

export function numericText(notes: Note[], field: string): string {
  const r = aggregateNumeric(notes, field, { median: true })
  const displayedField = field.length > 120 ? `${field.slice(0, 119)}…` : field
  const extreme = (x: NonNullable<typeof r.min>) =>
    L({
      ko: `${formatNumber(x.value)}(${x.path}${x.ties > 1 ? `, 같은 값 노트 ${x.ties}개` : ''})`,
      en: `${formatNumber(x.value)} (${x.path}${x.ties > 1 ? `, ${x.ties} notes share this value` : ''})`,
    })
  const totals = r.overflow
    ? L({
        ko: '합계가 수 범위를 넘었다',
        en: 'the sum exceeds the number range',
      })
    : L({
        ko: `합계 ${formatNumber(r.sum)}, 평균 ${formatNumber(r.sum.div(r.count))}`,
        en: `sum ${formatNumber(r.sum)}, average ${formatNumber(r.sum.div(r.count))}`,
      })
  const middle = r.median
  const medianText =
    middle &&
    (middle.middle
      ? L({
          ko: `중앙값 ${formatNumber(middle.value)}(가운데 두 값 ${formatNumber(middle.middle[0])}·${formatNumber(middle.middle[1])}의 평균)`,
          en: `median ${formatNumber(middle.value)} (mean of the two middle values ${formatNumber(middle.middle[0])} and ${formatNumber(middle.middle[1])})`,
        })
      : L({
          ko: `중앙값 ${formatNumber(middle.value)}(수 ${r.count}개 중 ${middle.position ?? 0}번째)`,
          en: `median ${formatNumber(middle.value)} (value ${middle.position ?? 0} of ${r.count} in ascending order)`,
        }))
  const show = { invalid: true, unindexed: true, comma: true, list: true }
  const render = () => {
    const example = (items: string[], enabled: boolean) =>
      enabled && items.length
        ? L({
            ko: `(예: ${items.join(', ')})`,
            en: ` (e.g. ${items.join(', ')})`,
          })
        : ''
    const unknown = r.unindexed
      ? L({
          ko: `, 메타데이터를 읽지 못해 값을 모르는 노트 ${r.unindexed}개`,
          en: `, ${r.unindexed} notes could not be checked because their metadata could not be read`,
        }) + example(r.unindexedExamples, show.unindexed)
      : ''
    const present = r.count + r.lists + r.invalid
    const prefix =
      L({
        ko: `숫자 필드 ${displayedField}(조건에 맞는 노트 ${notes.length}개 전체, 쪽 나눔과 무관): 값이 있는 노트 ${present}개, 값이 없는 노트 ${r.missing}개${unknown}.`,
        en: `Numeric field ${displayedField} (all ${notes.length} matching notes, independent of paging): ${present} notes have a value, ${r.missing} notes have no value${unknown}.`,
      }) +
      (r.count && r.min && r.max && medianText
        ? L({
            ko: ` 수 ${r.count}개 — ${totals}, ${medianText}, 최소 ${extreme(r.min)}, 최대 ${extreme(r.max)}.`,
            en: ` ${r.count} numbers — ${totals}, ${medianText}, minimum ${extreme(r.min)}, maximum ${extreme(r.max)}.`,
          })
        : L({
            ko: ' 수로 읽은 값이 없다.',
            en: ' No value could be read as a number.',
          }))
    const parts = [
      r.lists
        ? L({ ko: `목록 값 ${r.lists}개`, en: `list values ${r.lists}` }) +
          example(r.listExamples, show.list)
        : '',
      r.invalid
        ? L({
            ko: `수가 아님 ${r.invalid}개`,
            en: `not a number ${r.invalid}`,
          }) + example(r.examples, show.invalid)
        : '',
    ].filter(Boolean)
    const excluded = parts.length
      ? L({
          ko: ` 값이 있지만 셈에서 뺀 노트 ${r.lists + r.invalid}개: ${parts.join(', ')}.`,
          en: ` Notes with a value that were not counted (${r.lists + r.invalid}): ${parts.join(', ')}.`,
        })
      : ''
    const comma = r.commas
      ? L({
          ko: ` 쉼표 숫자 ${r.commas}개${example(r.commaExamples, show.comma)}도 수로 읽어 셈에 넣었다.`,
          en: ` ${r.commas} comma-grouped numbers${example(r.commaExamples, show.comma)} were read as numbers and included.`,
        })
      : ''
    const long = r.long
      ? L({
          ko: ` 자릿수가 많은 수 ${r.long}개(${r.longExamples.join(', ')})는 노트에 적힌 끝자리와 다르게 읽혔을 수 있다. 그 노트에서 값을 확인한다.`,
          en: ` ${r.long} numbers with many digits (${r.longExamples.join(', ')}) may have been read with other last digits than the note has. Check the value in the note.`,
        })
      : ''
    return prefix + excluded + comma + long
  }
  let text = render()
  for (const key of ['invalid', 'unindexed', 'comma', 'list'] as const) {
    if (text.length <= 1500) break
    show[key] = false
    text = render()
  }
  return text.slice(0, 1500)
}
