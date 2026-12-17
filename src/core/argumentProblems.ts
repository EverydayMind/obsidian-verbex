import { L } from '../i18n/modelText'

/**
 * Problems as a numbered list within 2,000 characters. A single problem keeps
 * its earlier unnumbered text, so the first problem stays a prefix of what
 * this tool reported before problems were collected.
 */
export function formatProblems(problems: string[]): string {
  if (problems.length <= 1) return (problems[0] ?? '').slice(0, 2000)
  const suffix = (shown: number) =>
    L({
      ko: `문제 ${problems.length}개 중 ${shown}개`,
      en: `(${shown} of ${problems.length} problems)`,
    })
  const lines: string[] = []
  for (const [index, problem] of problems.entries()) {
    const line = `${index + 1}. ${problem}`
    const reserve =
      index + 1 < problems.length ? suffix(index + 1).length + 1 : 0
    if ([...lines, line].join('\n').length + reserve > 2000) break
    lines.push(line)
  }
  if (!lines.length)
    lines.push(`1. ${problems[0]}`.slice(0, 2000 - suffix(1).length - 1))
  if (lines.length < problems.length) lines.push(suffix(lines.length))
  return lines.join('\n')
}
