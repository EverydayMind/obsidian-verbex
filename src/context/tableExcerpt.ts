import { tokenize } from '../core/rag/bm25'
import {
  LineRange,
  rangeText,
  tableLayout,
} from '../core/rag/documentSources/textFileParts'
import { isTablePath } from '../core/rag/documentSources/textFiles'
import { L } from '../i18n/modelText'

import { datePatterns } from './questionPeriods'

const HEADER_CHARS = 400

/** Every hit in a table leads to the same excerpt, so the first one stands for all. */
export function onePerTable<
  T extends { path: string; source: string; included_in_context: boolean },
>(items: T[]): T[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    if (
      !isTablePath(item.path) ||
      !item.included_in_context ||
      !['semantic', 'bm25'].includes(item.source)
    )
      return true
    if (seen.has(item.path)) return false
    seen.add(item.path)
    return true
  })
}

function windows(lines: string[], ranges: LineRange[]): string {
  const merged: LineRange[] = []
  for (const range of ranges) {
    const last = merged.at(-1)
    if (last && last.endLine + 1 === range.startLine)
      last.endLine = range.endLine
    else merged.push({ ...range })
  }
  return merged
    .map(
      (range) =>
        `[L${range.startLine}-${range.endLine}]\n${rangeText(lines, range)}`,
    )
    .join('\n…\n')
}

/**
 * The column names with the rows that fit the request, or the whole table when
 * it is short. A cut table says how many rows are missing: read as if it were
 * complete, it gives wrong totals and wrong maxima.
 */
export function tableExcerpt(
  text: string,
  path: string,
  query: string,
  maxChars: number,
  now = new Date(),
  wholeOnly = false,
): string {
  const lines = text.replace(/\r/g, '').split('\n')
  const { head, rows } = tableLayout(lines, path)
  if (!head.length && !rows.length) return ''
  const whole = windows(lines, [...head, ...rows])
  if (whole.length <= maxChars) return whole
  if (wholeOnly) return ''

  const bodies = rows.map((row) => rangeText(lines, row).toLowerCase())
  const scores = new Array<number>(rows.length).fill(0)
  const count = (weight: number, matches: (body: string) => boolean) => {
    const hits = bodies.flatMap((body, index) => (matches(body) ? [index] : []))
    // A value that every row holds tells no row from another.
    const rarity = Math.log((rows.length + 1) / (hits.length + 0.5))
    for (const index of hits) scores[index] += weight * Math.max(0, rarity)
  }
  for (const term of new Set(tokenize(query)))
    if (term.length > 1) count(1, (body) => body.includes(term))
  for (const pattern of datePatterns(query, now))
    count(4, (body) => pattern.test(body))

  const best = Math.max(0, ...scores)
  const order = rows
    .map((_, index) => index)
    .filter((index) => best === 0 || scores[index] >= best * 0.3)
    .sort((a, b) => scores[b] - scores[a] || a - b)
  const notice = (shown: number) =>
    L({
      ko: `(이 표는 머리글을 뺀 ${rows.length}행 가운데 ${shown}행만 실었음. 합계·개수·최댓값은 이 행들만으로 정할 수 없음)`,
      en: `(Only ${shown} of the ${rows.length} rows below the header are shown. Totals, counts and maxima cannot be settled from these rows alone)`,
    })
  const header = head.map((range) => ({ ...range }))
  while (header.length > 1 && windows(lines, header).length > HEADER_CHARS)
    header.shift()
  let chosen: number[] = []
  let result = ''
  for (const index of order) {
    const next = [...chosen, index].sort((a, b) => a - b)
    const body = `${windows(lines, [
      ...header,
      ...next.map((row) => rows[row]),
    ])}\n${notice(next.length)}`
    if (body.length > maxChars) {
      // A long row must not keep the shorter ones after it out.
      if (chosen.length < 3) continue
      break
    }
    chosen = next
    result = body
  }
  return result
}
