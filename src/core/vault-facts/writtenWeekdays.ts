import { localDate } from './dateCalc'

const DAY = 86_400_000
export const KO = '일월화수목금토'
const EN = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const NAMED_DAY =
  '([일월화수목금토])(요일)?|(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)\\.?'
// Spaces are counted, so that no run of them is tried in two ways.
export const S = '[ \\t\\u00a0]{0,2}'
const IN_BRACKETS = `${S}[(（]${S}(?:${NAMED_DAY})${S}[)）]`
const BESIDE = `(?:${IN_BRACKETS}|,?[ \\t]{1,2}([일월화수목금토])요일)`

// 2026-11-10(화), 2026. 11. 10.(화), 2026년 11월 10일 화요일. Not v2026.11.10 and no path.
const WITH_YEAR = new RegExp(
  `(?<![\\dA-Za-z./-])(\\d{4})${S}(?:[-./]|년)${S}(\\d{1,2})${S}(?:[-./]|월)${S}(\\d{1,2})(?:${S}일)?\\.?${BESIDE}`,
  'giu',
)
// 11/10(화), 11-10(화), 11.10.(화), 11월 10일(화), 11월 10일 화요일
const WITHOUT_YEAR = new RegExp(
  `(?<![\\dA-Za-z.,/]|\\d[- ]|년[ ]?)(\\d{1,2})(${S}월${S}|[-/]|\\.[ ]?)(\\d{1,2})(${S}일|\\.)?${BESIDE}`,
  'giu',
)
// The end of a range names the day alone: 11/10(화) ~ 12(목)
const RANGE_END = new RegExp(
  `^${S}[~∼～–—-]${S}(\\d{1,2})(?:${S}일)?${IN_BRACKETS}`,
  'iu',
)
// The year is another one here, and which is for the reader to say.
export const OTHER_YEAR =
  /내년|명년|이듬해|익년|차년|후년|작년|지난해|전년|(?:다음|지난)\s?해|\bFY\s?\d|['’]\d\d(?:[.년\s]|$)|\b(?:next|last|previous) year\b/iu
// Another person's words, the name of a file, and code are not for the model to correct.
const NOT_OWN =
  /^[ \t]*(```|~~~)[^\n]*\n[\s\S]*?(?:^[ \t]*\1[^\n]*$|$(?![\s\S]))|^[ \t]*>[^\n]*|`[^`\n]{1,200}`|\[\[[^\]\n]{1,300}\]\]|\]\([^)\n]{1,300}\)/gmu

export type Written = {
  text: string
  line: string
  year?: number
  month: number
  day: number
  weekday: number
}

export const dayTime = (year: number, month: number, day: number) => {
  const time = Date.UTC(year, month - 1, day)
  return month >= 1 && month <= 12 && new Date(time).getUTCDate() === day
    ? time
    : undefined
}

const weekdayOf = (ko?: string, en?: string) =>
  ko ? KO.indexOf(ko) : en ? EN.indexOf(en.slice(0, 3).toLowerCase()) : -1

// A line is looked at this far to either side, so that a note of one line stays quick.
const REACH = 200

export const lineBefore = (text: string, at: number) => {
  const near = text.slice(Math.max(0, at - REACH), at)
  return near.slice(near.lastIndexOf('\n') + 1)
}

/** Every date with a weekday beside it. */
export function find(text: string): Written[] {
  const found: Written[] = []
  const add = (
    match: RegExpMatchArray,
    year: number | undefined,
    month: number,
    day: number,
    weekday: number,
  ) => {
    const at = match.index ?? 0
    const behind = at + match[0].length
    const line =
      lineBefore(text, at) + text.slice(at, behind + REACH).split('\n')[0]
    found.push({ text: match[0].trim(), line, year, month, day, weekday })
    const end = RANGE_END.exec(text.slice(behind, behind + 40))
    if (!end) return
    const last = Number(end[1])
    // "12/31(목) ~ 2(토)" runs into the next month.
    const next = last <= day ? month + 1 : month
    found.push({
      text: end[0].replace(/^\s*[~∼～–—-]\s*/u, '').trim(),
      line,
      year: year && next > 12 ? year + 1 : year,
      month: next > 12 ? 1 : next,
      day: last,
      weekday: weekdayOf(end[2], end[4]),
    })
  }
  for (const match of text.matchAll(WITH_YEAR))
    add(
      match,
      Number(match[1]),
      Number(match[2]),
      Number(match[3]),
      weekdayOf(match[4] ?? match[7], match[6]),
    )
  // A year in front makes it one of those above.
  const rest = text.replace(WITH_YEAR, (all) => ' '.repeat(all.length))
  const plain = [...rest.matchAll(WITHOUT_YEAR)]
  // "12.5(일)" may be 12.5 days, "3-5(월)" three to five months, "3. 5(금)" the third item of a list.
  const unsure = (match: RegExpMatchArray) =>
    /^[-.]/u.test(match[2]) && !(match[4] || match[6] || match[7] || match[8])
  const dates = new Set(
    plain
      .filter(
        (match) =>
          !unsure(match) || (match[5] && '화수목토'.includes(match[5])),
      )
      .map((match) => match[2]),
  )
  for (const match of plain) {
    // Such a pair is a date only in a text that writes other dates in the same way.
    if (unsure(match) && !dates.has(match[2])) continue
    if (
      match[2] === '. ' &&
      !match[4] &&
      !lineBefore(rest, match.index ?? 0).trim()
    )
      continue
    add(
      match,
      undefined,
      Number(match[1]),
      Number(match[3]),
      weekdayOf(match[5] ?? match[8], match[7]),
    )
  }
  return found
}

/** The years a month can belong to: the one nearest to each date the note gives, and each year it names. */
function yearsOf(note: string, today: Date): (month: number) => Set<number> {
  const [thisYear, thisMonth] = localDate(today).split('-').map(Number)
  const near = new Set([thisYear * 12 + thisMonth])
  const named = new Set([thisYear])
  for (const match of note.matchAll(
    /(?<!\d)((?:19|20)\d\d)(?:[ ]?년|[ ]?[-./][ ]?(?=\d))(?:[ ]?(\d{1,2}))?/gu,
  )) {
    named.add(Number(match[1]))
    const month = Number(match[2])
    if (month >= 1 && month <= 12) near.add(Number(match[1]) * 12 + month)
  }
  return (month) =>
    new Set([
      ...[...near].map((at) => {
        const own = ((at - 1) % 12) + 1
        const year = (at - own) / 12
        return month - own > 6 ? year - 1 : own - month > 6 ? year + 1 : year
      }),
      ...named,
    ])
}

/** `key` is the month, the day and the weekday, in whatever form they stand. */
export type WrongWeekday = { text: string; times: number[]; key: string }

export const keyOf = ({ month, day, weekday }: Written) =>
  `${month}/${day}/${weekday}`

const OWN_DATE =
  /^(?:date|created|날짜|일자|일시|작성일|회의일)[ ]?:[ ]?['"]?(\d{4})[ ]?[-./][ ]?(\d{1,2})[ ]?[-./][ ]?(\d{1,2})/mu

/**
 * Dates with a weekday in the new text of a note where the calendar has another weekday.
 * One without a year is only named when the weekday is wrong in every year it can mean.
 */
export function wrongWeekdays(
  written: string,
  note: string,
  today: Date,
): WrongWeekday[] {
  const found = find(
    written.replace(NOT_OWN, (all) => all.replace(/[^\n]/gu, ' ')),
  )
  if (!found.length) return []
  const years = yearsOf(note, today)
  const own = OWN_DATE.exec(note)
  const about = own
    ? Date.UTC(Number(own[1]), Number(own[2]) - 1, Number(own[3]))
    : today.getTime()
  const wrong = new Map<string, WrongWeekday>()
  for (const pair of found) {
    const { text, line, year, month, day, weekday } = pair
    if (weekday < 0 || (!year && OTHER_YEAR.test(line))) continue
    const times = [...(year ? [year] : years(month))]
      .flatMap((one) => dayTime(one, month, day) ?? [])
      .sort((a, b) => Math.abs(a - about) - Math.abs(b - about))
    if (
      times.length &&
      times.every((time) => new Date(time).getUTCDay() !== weekday)
    )
      wrong.set(text, {
        text,
        // The one nearest to the date of the note, and what else it can well mean.
        times: times.filter((time) => Math.abs(time - times[0]) < 400 * DAY),
        key: keyOf(pair),
      })
  }
  return [...wrong.values()]
}
