import { questionDates } from './questionDates'

const MONTHS =
  'january|february|march|april|may|june|july|august|september|october|november|december'

type Period = { year?: number; month?: number; day?: number }

/** Relative years and months become numbers, because tables hold only those. */
function periods(query: string, now: Date): Period[] {
  const year = now.getFullYear()
  const month = now.getMonth() + 1
  const shifted = (offset: number): Period => {
    const date = new Date(year, month - 1 + offset, 1)
    return { year: date.getFullYear(), month: date.getMonth() + 1 }
  }
  const text = query
    .replace(/재작년|지지난해|그러께/g, `${year - 2}년`)
    .replace(/작년|지난해|전년|\blast year\b/gi, `${year - 1}년`)
    .replace(/올해|금년|\bthis year\b/gi, `${year}년`)
    .replace(/내년|\bnext year\b/gi, `${year + 1}년`)
  const result: Period[] = questionDates(text)
  if (/지난\s?달|\blast month\b/i.test(text)) result.push(shifted(-1))
  if (/이번\s?달|\bthis month\b/i.test(text)) result.push(shifted(0))
  let last: number | undefined
  const pattern = new RegExp(
    `(\\d{4})년(?:\\s*(\\d{1,2})월)?|(?<!\\d)(\\d{1,2})월|(?<![\\d.\\-/])(\\d{4})[-./](\\d{1,2})(?![\\d\\-./])|\\b(${MONTHS})\\b(?:,?\\s+(\\d{4}))?|(?<![\\d.\\-/])((?:19|20)\\d{2})(?![\\d.\\-/년])`,
    'gi',
  )
  for (const match of text.matchAll(pattern)) {
    if (/^\s*\d{1,2}일/.test(text.slice(match.index + match[0].length)))
      continue
    const name = match[6]?.toLowerCase()
    const found = match[1] ?? match[4] ?? match[7] ?? match[8]
    const value = match[2] ?? match[3] ?? match[5]
    if (found) last = +found
    const at = name ? MONTHS.split('|').indexOf(name) + 1 : Number(value ?? 0)
    if (at > 12) continue
    const place = found ? +found : last
    result.push({
      ...(place === undefined ? {} : { year: place }),
      ...(at ? { month: at } : {}),
    })
  }
  return result
}

const SEPARATOR = '\\s*[-./년월]\\s*'

/** Patterns for the ways a table writes the dates and periods in a request. */
export function datePatterns(query: string, now: Date): RegExp[] {
  const sources = new Set<string>()
  for (const { year, month, day } of periods(query, now)) {
    const y = year === undefined ? '(?:\\d{4})' : String(year)
    if (month === undefined) {
      if (year !== undefined) sources.add(`(?<!\\d)${year}(?!\\d)`)
      continue
    }
    const two = (value: number) => String(value).padStart(2, '0')
    const m = `0?${month}`
    if (day !== undefined) {
      const written = `${m}${SEPARATOR}0?${day}(?!\\d)`
      sources.add(
        year === undefined
          ? `(?<!\\d)(?:\\d{4}${SEPARATOR})?${written}|(?<!\\d)\\d{4}${two(month)}${two(day)}(?!\\d)`
          : `(?<!\\d)${y}${SEPARATOR}${written}|(?<!\\d)${y}${two(month)}${two(day)}(?!\\d)`,
      )
      continue
    }
    sources.add(
      year === undefined
        ? `(?<!\\d)\\d{4}${SEPARATOR}${m}(?!\\d)|(?<![\\d.])${m}월`
        : `(?<!\\d)${y}${SEPARATOR}${m}(?!\\d)|(?<!\\d)${y}${two(month)}(?!\\d{3})`,
    )
  }
  return [...sources].map((source) => new RegExp(source))
}
