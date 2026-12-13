import { L } from '../../../i18n/modelText'

import type { MarkdownParagraph } from './markdownFacts'

type HeadingObservation = { key: string; count: number; lines: number[] }

export function observeUnavailableHeadings(
  paragraphs: MarkdownParagraph[],
  keys: readonly string[],
): HeadingObservation[] {
  const observed = new Map<string, HeadingObservation>()
  for (const p of paragraphs) {
    if (!p.atxHeading || p.role || keys.includes(p.key)) continue
    const entry = observed.get(p.key) ?? { key: p.key, count: 0, lines: [] }
    entry.count++
    if (entry.lines.length < 10) entry.lines.push(p.line)
    observed.set(p.key, entry)
  }
  return [...observed.values()]
}

export function headingObservationGuidance(
  observed: HeadingObservation[],
): string {
  if (!observed.length) return ''
  return L({
    ko: `템플릿에 없는 제목 단계가 있습니다: ${observed.map(({ key, lines }) => `${key}(${lines.join('·')}행)`).join(', ')}. roles에 있는 단계로 바꾸면 샘플 서식이 적용됩니다.`,
    en: `The template has no styles for these heading levels: ${observed.map(({ key, lines }) => `${key} (lines ${lines.join('·')})`).join(', ')}. Use levels from roles to apply the sample formatting.`,
  })
}
