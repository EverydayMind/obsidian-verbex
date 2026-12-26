import {
  KO,
  OTHER_YEAR,
  S,
  type Written,
  type WrongWeekday,
  dayTime,
  find,
  keyOf,
  lineBefore,
} from './writtenWeekdays'

// "월요일(11/10)"
const DAY_FIRST =
  /([일월화수목금토])요일?[ ]?[(（][ ]?(?:(\d{4})[ ]?[-./년][ ]?)?(\d{1,2})[ ]?[-./월][ ]?(\d{1,2})[ ]?일?[ ]?[)）]?/gu

/** The pairs of date and weekday the user wrote, in whatever form. */
const askedPairs = (request: string): Written[] => [
  ...find(request),
  ...[...request.matchAll(DAY_FIRST)].map((match) => ({
    text: match[0],
    line: lineBefore(request, match.index) + match[0],
    ...(match[2] ? { year: Number(match[2]) } : {}),
    month: Number(match[3]),
    day: Number(match[4]),
    weekday: KO.indexOf(match[1]),
  })),
]

export const weekdayPairs = (request: string): Set<string> =>
  new Set(askedPairs(request).map(keyOf))

// 2027-01-05, 2027. 1. 5., 2027년 1월 5일
const FULL_DATE = new RegExp(
  `(?<![\\dA-Za-z./-])(\\d{4})${S}(?:[-./]|년)${S}(\\d{1,2})${S}(?:[-./]|월)${S}(\\d{1,2})(?!\\d)`,
  'gu',
)

/**
 * Pairs of the user's that do not hold for the date the note now has: the same month and day,
 * with its year, falls on another weekday. Whoever wrote the note may have corrected it unasked.
 */
export function contradictedPairs(
  request: string,
  written: string,
): WrongWeekday[] {
  const pairs = askedPairs(request)
  if (!pairs.length) return []
  const dates = [...written.matchAll(FULL_DATE)].map((match) =>
    match.slice(1, 4).map(Number),
  )
  const found = new Map<string, WrongWeekday>()
  for (const pair of pairs) {
    if (!pair.year && OTHER_YEAR.test(pair.line)) continue
    const times = new Set(
      dates.flatMap(([year, month, day]) =>
        month === pair.month &&
        day === pair.day &&
        (!pair.year || pair.year === year)
          ? (dayTime(year, month, day) ?? [])
          : [],
      ),
    )
    if (
      times.size &&
      [...times].every((time) => new Date(time).getUTCDay() !== pair.weekday)
    )
      found.set(keyOf(pair), {
        text: pair.text,
        times: [...times],
        key: keyOf(pair),
      })
  }
  return [...found.values()]
}
