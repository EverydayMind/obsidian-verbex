import { L } from '../../i18n/modelText'

export function crossTabHeader(
  rowField: string,
  colField: string,
  total: number,
) {
  return L({
    ko: `\n${rowField} × ${colField} 교차표 (전체 ${total}개):`,
    en: `\n${rowField} × ${colField} cross-tab (total ${total}):`,
  })
}

export function crossTabTotalLabel() {
  return L({ ko: '합계', en: 'Total' })
}

export function crossTabOmitted(
  rowField: string,
  colField: string,
  callJson: string,
) {
  return L({
    ko: `\n${rowField} × ${colField} 교차표가 길어 생략했습니다: query_notes(${callJson})`,
    en: `\n${rowField} × ${colField} cross-tab omitted (over 1,500 chars): query_notes(${callJson})`,
  })
}

export function emptyFieldLine(field: string, count: number, shown: string) {
  return L({
    ko: `\n${field} 빈 값 ${count}개: ${shown}`,
    en: `\n${field} empty ${count}: ${shown}`,
  })
}

export function dateFieldLine(
  field: string,
  validCount: number,
  otherCount: number,
  otherShown: string,
  emptyCount: number,
  emptyShown: string,
) {
  return L({
    ko: `\n${field} 형식: YYYY-MM-DD ${validCount}개 · 그 밖 ${otherCount}개${otherShown ? `(${otherShown})` : ''} · 빈 값 ${emptyCount}개${emptyShown ? `(${emptyShown})` : ''}`,
    en: `\n${field} format: YYYY-MM-DD ${validCount} · other ${otherCount}${otherShown ? ` (${otherShown})` : ''} · empty ${emptyCount}${emptyShown ? ` (${emptyShown})` : ''}`,
  })
}

export function andMore(remaining: number) {
  return L({
    ko: ` 외 ${remaining}개`,
    en: ` and ${remaining} more`,
  })
}
