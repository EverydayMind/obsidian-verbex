import type { ModelLocale } from '../../i18n/modelLocale'
import { L } from '../../i18n/modelText'

import { preparedReportLines } from './commitCallHelpers'
import type { CommitPreparation } from './commitProtocol'

const MAX_LINES = 10
const MIN_SUMMARY_LINES = 4

/**
 * What the plugin reported while preparing the save, for the successful result:
 * a heading and at most ten lines, with the warnings not crowded out.
 */
export function preparedSaveReport(
  report: CommitPreparation['report'],
  receiptWarnings: string[],
  locale?: ModelLocale,
): string[] {
  const seen = new Set<string>()
  const newLines = (items: string[]) =>
    items
      .flatMap((item) => item.split(/\r\n|\r|\n/))
      .map((line) =>
        line
          .replace(/\p{Cc}/gu, ' ')
          .trim()
          .replace(/^[-*•] /, '')
          .trim(),
      )
      .filter((line) => line && !seen.has(line) && seen.add(line))
  // The receipt's own warnings follow in a list of their own.
  newLines(receiptWarnings)
  const summary = newLines(preparedReportLines(report.summary))
  const warnings = newLines(preparedReportLines(report.warnings))
  const total = summary.length + warnings.length
  if (!total) return []
  const room = total > MAX_LINES ? MAX_LINES - 1 : MAX_LINES
  const shownSummary = summary.slice(
    0,
    Math.max(MIN_SUMMARY_LINES, room - warnings.length),
  )
  const shown = [
    ...shownSummary,
    ...warnings.slice(0, room - shownSummary.length),
  ]
  const omitted = total - shown.length
  if (omitted)
    shown.push(
      L({ ko: `외 ${omitted}줄`, en: `${omitted} more line(s)` }, locale),
    )
  return [
    L(
      {
        ko: '저장 준비 때 플러그인이 알린 내용:',
        en: 'Reported by the plugin while preparing this save:',
      },
      locale,
    ),
    ...shown.map((line) => `- ${line}`),
  ]
}
