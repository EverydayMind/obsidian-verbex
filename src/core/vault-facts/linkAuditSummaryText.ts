import { L } from '../../i18n/modelText'

export function unresolvedSummary(
  scope: string,
  total: number,
  indexed: number,
  links: number,
  targets: number,
  broken: number,
  sources: number,
  unindexed: number,
): string {
  const header = L({
    ko: `범위: ${scope} — Markdown 노트 ${total}개 중 링크 색인이 있는 노트 ${indexed}개를 검사함(이 노트들에 캐시로 기록된 링크 ${links}회). 없는 대상 ${targets}개, 깨진 링크 ${broken}회, 깨진 링크가 있는 노트 ${sources}개. 링크 색인이 없는 노트 ${unindexed}개.`,
    en: `Scope: ${scope} — examined ${indexed} of ${total} Markdown notes with a link index (${links} cached link occurrences in these notes). ${targets} missing targets, ${broken} broken link occurrences, ${sources} notes with broken links. ${unindexed} notes have no link index.`,
  })
  if (!total)
    return (
      header +
      ' ' +
      L({
        ko: '범위에 Markdown 노트가 없습니다.',
        en: 'There are no Markdown notes in scope.',
      })
    )
  if (!indexed)
    return (
      header +
      ' ' +
      L({
        ko: '링크 색인이 있는 노트가 없어 검사하지 못했습니다.',
        en: 'No notes could be examined because none have a link index.',
      })
    )
  if (!targets && !unindexed)
    return (
      header +
      ' ' +
      L({ ko: '깨진 링크가 없습니다.', en: 'There are no broken links.' })
    )
  if (!targets)
    return (
      header +
      ' ' +
      L({
        ko: `검사한 노트 ${indexed}개에는 깨진 링크가 없습니다. 링크 색인이 없는 노트 ${unindexed}개는 검사하지 못했습니다.`,
        en: `The ${indexed} examined notes have no broken links. ${unindexed} notes without a link index could not be examined.`,
      })
    )
  return header
}
