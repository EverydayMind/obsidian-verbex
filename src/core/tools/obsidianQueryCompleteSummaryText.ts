import { L } from '../../i18n/modelText'

export function noDateLabel() {
  return L({ ko: '날짜 없음', en: 'no date' })
}

export function skippedMore(remaining: number) {
  return L({
    ko: ` 외 ${remaining}개`,
    en: ` and ${remaining} more`,
  })
}

export function summaryHeaderLine(
  total: number,
  fromFrontmatter: number,
  fromFilename: number,
  noDate: number,
  skippedCount: number,
  skippedShown: string,
) {
  if (skippedCount > 0) {
    return L({
      ko: `일치 노트 요약: 확인된 일치 ${total}개 (날짜: frontmatter date ${fromFrontmatter}개, 파일명 ${fromFilename}개${noDate ? `, 날짜 없음 ${noDate}개` : ''}; 건너뛴 파일 ${skippedCount}개${skippedShown ? `: ${skippedShown}` : ''}).`,
      en: `Matched note summary: ${total} confirmed matches (date: ${fromFrontmatter} from frontmatter date, ${fromFilename} from filename${noDate ? `, ${noDate} no date` : ''}; ${skippedCount} skipped files${skippedShown ? `: ${skippedShown}` : ''}).`,
    })
  }
  return L({
    ko: `일치 노트 요약: 전체 ${total}개 (날짜: frontmatter date ${fromFrontmatter}개, 파일명 ${fromFilename}개${noDate ? `, 날짜 없음 ${noDate}개` : ''}).`,
    en: `Matched note summary: ${total} notes (date: ${fromFrontmatter} from frontmatter date, ${fromFilename} from filename${noDate ? `, ${noDate} no date` : ''}).`,
  })
}

export function monthCountsLine(items: string) {
  return L({
    ko: `월별 노트 수: ${items}`,
    en: `Notes per month: ${items}`,
  })
}

export function dateOrderListHeader(total: number) {
  return L({
    ko: `날짜순 노트 목록 (${total}개):`,
    en: `Matched notes in date order (${total}):`,
  })
}

export function dateOrderListOmitted(total: number) {
  return L({
    ko: `날짜순 노트 목록(${total}개)은 쪽 예산에 다 들어가지 않아 생략했습니다.`,
    en: `Omitted date-ordered note list (${total} notes): does not fit in remaining page budget.`,
  })
}

export function summaryOmitted(total: number) {
  return L({
    ko: `일치 노트 ${total}개의 월별 수는 쪽 예산에 들어가지 않아 싣지 못했습니다.`,
    en: `Notes per month for the ${total} matched notes do not fit in the page budget and are left out.`,
  })
}
