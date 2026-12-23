export type QuestionDate = { year?: number; month: number; day: number }

const months = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]

export function questionDates(query: string): QuestionDate[] {
  const pattern =
    /(?:(\d{4})년\s*)?(\d{1,2})월\s*(\d{1,2})일|(?<![\d.\-/v])(\d{4})([-./])(\d{1,2})\5(\d{1,2})(?![\d\-/v]|\.\d)|\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+(\d{1,2})(?:,?\s+(\d{4}))?\b|(\d{1,2})일/gi
  const result: QuestionDate[] = []
  let last: QuestionDate | undefined
  for (const match of query.matchAll(pattern)) {
    const before = query[match.index - 1] ?? ''
    const after = query.slice(match.index + match[0].length)
    if (
      /[\d.\-/v]/i.test(before) ||
      /^[\d\-/v]/i.test(after) ||
      /^\.\d/.test(after) ||
      (match[0].endsWith('일') && /^(?:간|\s*동안|째)/.test(after))
    )
      continue
    let year: number | undefined
    let month: number
    let day: number
    if (match[2]) {
      year = match[1] ? +match[1] : undefined
      month = +match[2]
      day = +match[3]
    } else if (match[4]) {
      year = +match[4]
      month = +match[6]
      day = +match[7]
    } else if (match[8]) {
      year = match[10] ? +match[10] : undefined
      month =
        months.findIndex((m) =>
          m.startsWith(match[8].toLowerCase().replace(/t$/, '')),
        ) + 1
      day = +match[9]
    } else {
      if (!last) continue
      year = last.year
      month = last.month
      day = +match[11]
    }
    if (
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > new Date(Date.UTC(year ?? 2000, month, 0)).getUTCDate()
    )
      continue
    last = { ...(year === undefined ? {} : { year }), month, day }
    if (
      !result.some(
        (date) =>
          date.year === year && date.month === month && date.day === day,
      )
    )
      result.push(last)
  }
  return result
}

export function fileMatchesDate(path: string, date: QuestionDate): boolean {
  const name = (path.split('/').pop() ?? '').replace(/\.[^.]+$/, '')
  for (const match of name.matchAll(
    /(?<!\d)(\d{4})(?:(-)(\d{2})-|(\.)(\d{2})\.|(\d{2}))(\d{2})(?!\d)/g,
  )) {
    if (
      (!date.year || +match[1] === date.year) &&
      +(match[3] ?? match[5] ?? match[6]) === date.month &&
      +match[7] === date.day
    )
      return true
  }
  return false
}

/** Hits whose file name carries an asked date go first, right after exact
 * file-name hits: per date three files, interleaved over the dates. Files of one
 * day are told apart by the words their names share with the request. */
export function prioritizeNamedDates<T>(
  hits: T[],
  dates: readonly QuestionDate[],
  path: (hit: T) => string,
  nameScore: (path: string) => number,
  exact: (hit: T) => boolean,
  eligible: (hit: T) => boolean,
): { hits: T[]; named: Set<string> } {
  const exactHits = hits.filter(exact)
  const rest = hits.filter((hit) => !exact(hit))
  const lists = dates.map((date) => {
    const found = new Map<string, T>()
    for (const hit of rest) {
      const name = path(hit)
      if (!found.has(name) && fileMatchesDate(name, date) && eligible(hit))
        found.set(name, hit)
    }
    return [...found]
      .sort(([a], [b]) => nameScore(b) - nameScore(a))
      .slice(0, 3)
      .map(([, hit]) => hit)
  })
  const chosen = new Map<string, T>()
  for (let i = 0; i < 3; i++)
    for (const list of lists) {
      const hit = list[i]
      if (hit && !chosen.has(path(hit))) chosen.set(path(hit), hit)
    }
  return {
    hits: [
      ...exactHits,
      ...chosen.values(),
      ...rest.filter((hit) => !chosen.has(path(hit))),
    ],
    named: new Set(chosen.keys()),
  }
}
