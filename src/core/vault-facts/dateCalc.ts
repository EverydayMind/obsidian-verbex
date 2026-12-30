import { DAY, describe, localDate, parseDate } from './dateCalcHelpers'
import { dateList, weekendText } from './dateCalcList'
import * as dateText from './dateCalcText'

export { localDate, weekdays } from './dateCalcHelpers'

export function dateCalc(
  args: { from?: string; to?: string; add_days?: number; dates?: unknown[] },
  clock: () => Date = () => new Date(),
): string {
  const today = localDate(clock())
  const from = parseDate(args.from ?? today)
  if (args.dates !== undefined)
    return dateList(args.dates, from, args.to, args.add_days)
  if (args.to !== undefined && args.add_days !== undefined)
    throw new Error(dateText.dateConflictError())
  const target =
    args.to !== undefined
      ? parseDate(args.to)
      : args.add_days !== undefined
        ? from + args.add_days * DAY
        : undefined
  let text = dateText.dateHeader(describe(parseDate(today)), describe(from))
  if (target !== undefined) {
    parseDate(new Date(target).toISOString().slice(0, 10))
    const difference = (target - from) / DAY
    const start = Math.min(from, target)
    const end = Math.max(from, target)
    let weekdays = 0
    for (let t = start + DAY; t <= end; t += DAY)
      if (![0, 6].includes(new Date(t).getUTCDay())) weekdays++
    text += dateText.dateDifference(describe(target), difference, weekdays)
    if (args.add_days !== undefined) text += weekendText(target)
  }
  return (
    dateText.dateFooter(text) +
    (Object.keys(args).length === 0 ? '\n' + dateText.emptyArgsHint() : '')
  )
}
