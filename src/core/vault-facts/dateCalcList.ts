import { L } from '../../i18n/modelText'

import { DAY, describe, parseDate } from './dateCalcHelpers'

export function weekendText(time: number): string {
  const day = new Date(time).getUTCDay()
  if (day !== 0 && day !== 6) return ''
  const before = describe(time - (day === 6 ? 1 : 2) * DAY)
  const after = describe(time + (day === 6 ? 2 : 1) * DAY)
  return L({
    ko: `\n직전 평일: ${before}, 다음 평일: ${after}`,
    en: `\nPrevious weekday: ${before}, next weekday: ${after}`,
  })
}

const shift = (days: number) =>
  L({
    ko: days < 0 ? `${-days}일 전` : `${days}일 뒤`,
    en: days < 0 ? `${-days} days earlier` : `${days} days later`,
  })

export function dateList(
  dates: unknown[],
  from: number,
  to: unknown,
  add: number | undefined,
): string {
  if (
    !Array.isArray(dates) ||
    dates.length < 1 ||
    dates.length > 50 ||
    to !== undefined
  )
    throw new Error(
      L({
        ko: 'dates는 1~50개이며 to와 함께 쓸 수 없습니다.',
        en: 'dates requires 1 to 50 items and cannot be combined with to.',
      }),
    )
  let successes = 0
  const lines = dates.map((item) => {
    try {
      if (typeof item !== 'string') throw new Error()
      const time = parseDate(item)
      const target = add === undefined ? undefined : time + add * DAY
      if (target !== undefined)
        parseDate(new Date(target).toISOString().slice(0, 10))
      successes++
      const diff = (time - from) / DAY
      const added =
        target === undefined
          ? ''
          : L({
              ko: `; ${shift(add ?? 0)}: ${describe(target)}${weekendText(target).replace('\n', ', ')}`,
              en: `; ${shift(add ?? 0)}: ${describe(target)}${weekendText(target).replace('\n', ', ')}`,
            })
      return L({
        ko: `${describe(time)}; 기준 날짜부터 ${diff}일${added}`,
        en: `${describe(time)}; ${diff} days from base${added}`,
      })
    } catch {
      return L({
        ko: `${String(item)}: 날짜를 읽지 못했습니다.`,
        en: `${String(item)}: could not read date.`,
      })
    }
  })
  const result = lines.join('\n')
  if (!successes) throw new Error(result)
  return L({
    ko: `기준 날짜: ${describe(from)}\n${result}\n공휴일은 반영하지 않습니다.`,
    en: `Base date: ${describe(from)}\n${result}\nPublic holidays are not taken into account.`,
  })
}
