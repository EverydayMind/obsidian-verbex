import { L } from '../../i18n/modelText'

export const MAX_COUNTED_PROBLEMS = 100

/**
 * Model-facing argument error. The retry instruction keeps small models from
 * asking the user how to proceed after a copy typo in a hash or path.
 */
export function schemaMismatchMessage(problem: string | string[]): string {
  const problems = typeof problem === 'string' ? [problem] : problem
  const copy = problems.some((item) =>
    /(?:(?:^|[.])[^.:[\]]*(?:hash|sha256|digest|path|plan_id|cursor|ref):|: missing field [^\s]*(?:hash|sha256|digest|path|plan_id|cursor|ref)$)/i.test(
      item,
    ),
  )
  const instruction = L({
    ko: ` 인자를 고쳐 같은 도구를 다시 호출하고 사용자에게 묻지 마십시오.${copy ? ' 해시와 경로는 앞선 도구 결과의 값을 글자 그대로 복사하십시오.' : ''}`,
    en: ` Correct the arguments and call the same tool again without asking the user.${copy ? ' Copy hashes and paths exactly from the preceding tool results.' : ''}`,
  })
  const prefix = L({
    ko: '인자가 입력 스키마와 다릅니다: ',
    en: 'Arguments do not match the input schema: ',
  })
  const rows: string[] = []
  for (const [index, item] of problems.entries()) {
    const row = problems.length > 1 ? `\n${index + 1}. ${item}` : item
    if (
      prefix.length +
        rows.join('').length +
        row.length +
        instruction.length +
        80 >
      2000
    )
      break
    rows.push(row)
  }
  const omitted =
    rows.length < problems.length || problems.length > MAX_COUNTED_PROBLEMS
      ? L({
          ko: ` (문제 ${problems.length > MAX_COUNTED_PROBLEMS ? `${MAX_COUNTED_PROBLEMS}개 이상` : `${problems.length}개`} 중 ${rows.length}개)`,
          en: ` (${rows.length} of ${problems.length > MAX_COUNTED_PROBLEMS ? `${MAX_COUNTED_PROBLEMS}+` : problems.length} problems)`,
        })
      : ''
  return (prefix + rows.join('') + omitted + '.' + instruction).slice(0, 2000)
}
