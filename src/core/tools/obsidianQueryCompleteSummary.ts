import { estimateTokens } from '../../utils/llm/estimateTokens'

import type { ToolExecutionContext } from './localToolCommon'
import * as summaryText from './obsidianQueryCompleteSummaryText'
import { validateLinesSession } from './obsidianQueryLinesAccess'
import {
  LinesError,
  type QuerySession,
  pageCursor,
  scanComplete,
} from './obsidianQueryLinesSession'
import { checkLinesAbort } from './obsidianQueryLinesWalk'
import { type MatchedNoteDate, resolveNoteDate } from './obsidianQueryNoteDate'
import { recordReturnedRows } from './obsidianQueryReturnedKeys'

const SKIPPED_SAMPLE_LIMIT = 5

type Skipped = readonly { path: string }[]

/** Counts over the matched notes, kept up to date note by note. */
type Tally = {
  total: number
  frontmatter: number
  filename: number
  none: number
  months: Map<string, number>
}

function count(tally: Tally, { date, source }: MatchedNoteDate): void {
  tally.total++
  tally[source]++
  const month = date.slice(0, 7)
  if (month) tally.months.set(month, (tally.months.get(month) ?? 0) + 1)
}

function tallyOf(matched: ReadonlyMap<string, MatchedNoteDate>): Tally {
  const tally: Tally = {
    total: 0,
    frontmatter: 0,
    filename: 0,
    none: 0,
    months: new Map(),
  }
  for (const note of matched.values()) count(tally, note)
  return tally
}

function summaryHead(tally: Tally, skipped: Skipped, sample: number): string {
  const months = [...tally.months]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, notes]) => `${month} ${notes}`)
  if (tally.none) months.push(`${summaryText.noDateLabel()} ${tally.none}`)
  const shown = skipped.slice(0, sample).map(({ path }) => path)
  return [
    summaryText.summaryHeaderLine(
      tally.total,
      tally.frontmatter,
      tally.filename,
      tally.none,
      skipped.length,
      shown.length
        ? shown.join(', ') +
            (skipped.length > sample
              ? summaryText.skippedMore(skipped.length - sample)
              : '')
        : '',
    ),
    summaryText.monthCountsLine(months.join(' · ')),
  ].join('\n')
}

function buildDateOrderedList(
  matched: ReadonlyMap<string, MatchedNoteDate>,
): string {
  const noDate = summaryText.noDateLabel()
  const sorted = [...matched.values()].sort((a, b) => {
    if (a.date && b.date)
      return a.date.localeCompare(b.date) || a.path.localeCompare(b.path, 'ko')
    if (a.date) return -1
    if (b.date) return 1
    return a.path.localeCompare(b.path, 'ko')
  })
  const lines = sorted.map((item) => `${item.date || noDate} ${item.path}`)
  return `${summaryText.dateOrderListHeader(sorted.length)}\n${lines.join('\n')}`
}

/** Room that every page keeps free, because it can turn out to be the last one. */
function summaryReserveTokens(tally: Tally, skipped: Skipped): number {
  if (!tally.total) return 0
  const head = summaryHead(tally, skipped, SKIPPED_SAMPLE_LIMIT)
  const omitted = summaryText.dateOrderListOmitted(tally.total)
  return estimateTokens(`\n${head}\n${omitted}`) + 8
}

/** The fullest summary that fits the last page; it never costs a row or a page. */
export function appendCompleteSummary(
  text: string,
  matched: ReadonlyMap<string, MatchedNoteDate>,
  skipped: Skipped,
  budget: number,
): string {
  if (!matched.size) return text
  const tally = tallyOf(matched)
  const head = summaryHead(tally, skipped, SKIPPED_SAMPLE_LIMIT)
  for (const summary of [
    `${head}\n${buildDateOrderedList(matched)}`,
    `${head}\n${summaryText.dateOrderListOmitted(matched.size)}`,
    summaryHead(tally, skipped, 0),
    summaryText.summaryOmitted(matched.size),
  ]) {
    const whole = `${text}\n${summary}`
    if (estimateTokens(whole) <= budget) return whole
  }
  return text
}

type PageRenderer<S, R> = (
  session: S,
  rows: R[],
  cursor: string,
  budget: number,
  reserve?: boolean,
) => string

export async function collectQueryPage<
  S extends QuerySession,
  R extends { path: string; date: string; truncated: boolean },
>(input: {
  s: S
  page: number
  ctx: ToolExecutionContext
  budget: number
  maxItems: number
  next: () => Promise<R | undefined>
  renderRow: (row: R) => string
  renderPage: PageRenderer<S, R>
}): Promise<{ rows: R[]; cursor: string; text: string }> {
  const { s, page, ctx, budget, maxItems, next, renderRow, renderPage } = input
  const rows: R[] = []
  const partialReserve =
    estimateTokens(
      renderPage(s, [], pageCursor(s, Number.MAX_SAFE_INTEGER), 0, true),
    ) + 8
  const completeReserve = estimateTokens(renderPage(s, [], '', 0, true)) + 8
  const tally = tallyOf(s.matchedNotes)
  let rowTokens = 0
  if (estimateTokens(renderPage(s, [], pageCursor(s, page + 1), 0)) > budget)
    throw new LinesError('budget')
  while (rows.length < maxItems) {
    checkLinesAbort(s, ctx)
    const hit = (s.pending as R | undefined) ?? (await next())
    if (!hit) break
    s.pending = hit as never
    const cost = estimateTokens(renderRow(hit)) + 1
    const note = s.matchedNotes.has(hit.path)
      ? undefined
      : resolveNoteDate(hit.date, hit.path)
    if (note) count(tally, note)
    const reserve = Math.max(
      partialReserve,
      completeReserve + summaryReserveTokens(tally, s.skippedFiles),
    )
    const fits = reserve + rowTokens + cost <= budget
    if (!fits) {
      if (rows.length) break
      const projected = {
        ...s,
        previewTruncated: s.previewTruncated + Number(hit.truncated),
      }
      const cursor = pageCursor(s, page + 1)
      if (estimateTokens(renderPage(projected, [hit], cursor, budget)) > budget)
        throw new LinesError('budget')
    }
    rows.push(hit)
    if (note) s.matchedNotes.set(hit.path, note)
    rowTokens += cost
    s.pending = undefined
    if (!fits) break
  }
  checkLinesAbort(s, ctx)
  validateLinesSession(s, ctx)
  const cursor = scanComplete(s) && !s.pending ? '' : pageCursor(s, page + 1)
  s.previewTruncated += rows.filter((r) => r.truncated).length
  const text = renderPage(s, rows, cursor, budget)
  if (estimateTokens(text) > budget) throw new LinesError('budget')
  s.delivered += rows.length
  recordReturnedRows(s, page, rows as never)
  return { rows, cursor, text }
}
