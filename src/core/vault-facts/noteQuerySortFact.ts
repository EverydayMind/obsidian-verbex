import { L } from '../../i18n/modelText'

import { sortKey } from './noteQuerySortKey'
import { type Note, values } from './noteQueryValues'

const cut = (s: string, max: number) =>
  s.length > max ? `${s.slice(0, max - 1)}…` : s
export function sortFact(notes: Note[], field: string): string {
  if (!field) return ''
  const textNotes = notes
    .filter((n) => sortKey(n, field)?.kind === 'text')
    .sort((a, b) => a.path.localeCompare(b.path, 'ko'))
  const mixed =
    textNotes.length > 0 &&
    notes.some((n) => sortKey(n, field)?.kind === 'number')
  const multi = notes.filter((n) => values(n, field).length > 1).length
  const examples = textNotes
    .slice(0, 2)
    .map((n) => `${cut(n.path, 120)}=${cut(values(n, field)[0].text, 40)}`)
    .join(', ')
  const first = mixed
    ? L({
        ko: `수가 아닌 값 ${textNotes.length}개는 수 뒤에 두었다(예: ${examples}).`,
        en: `${textNotes.length} values that are not numbers were placed after the numbers (e.g. ${examples}).`,
      })
    : ''
  const second = multi
    ? L({
        ko: `값이 여럿인 노트 ${multi}개는 첫 값으로 정렬했다.`,
        en: `${multi} notes with several values were sorted by their first value.`,
      })
    : ''
  return first || second
    ? `\nsort_by ${field}: ${[first, second].filter(Boolean).join(' ')}`
    : ''
}
