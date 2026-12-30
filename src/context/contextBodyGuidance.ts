import { L } from '../i18n/modelText'
import type { VerbexContextTrace } from '../verbex/types'

import { hasAutomaticContext } from './contextScopeGuidance'

/** What to do with the bodies that are already in the context. */
export function contextBodyGuidance(
  context: VerbexContextTrace,
  tools?: ReadonlySet<string>,
): string {
  // "Do not read again" is about the model's own reading, not about a script that reads the file to calculate.
  const exceptToCalculate = tools?.has('run_script')
    ? L({
        ko: ' 다만 표의 값으로 계산할 때는 본문의 수를 옮겨 적지 말고 표를 읽는 도구나 run_script가 그 파일을 읽게 하세요.',
        en: ' To calculate with the values of a table, however, let a table tool or run_script read the file instead of copying the numbers from the body.',
      })
    : ''
  if (!hasAutomaticContext(context))
    return (
      L({
        ko: '- 아래 본문 포함 항목은 이미 컨텍스트에 있으므로 중복해서 읽지 마세요.',
        en: '- Items with bodies below are already in context; do not read them again.',
      }) + exceptToCalculate
    )
  return [
    L({
      ko: '- 아래 항목은 노트 전체가 아니라 검색에 걸린 일부 발췌입니다([L…] 줄 범위). 답에 필요한 내용이 발췌에 없거나 일부만 보이면, 없다고 답하거나 짐작하기 전에 그 노트를 읽기 도구로 읽으세요. 발췌만으로 충분하면 다시 읽지 않습니다.',
      en: '- The items below are excerpts found by search, not whole notes ([L…] line ranges). If what the answer needs is missing or only partly visible in an excerpt, read that note with a read tool before answering that it does not exist or guessing. If the excerpt is enough, do not read it again.',
    }),
    context.items.some(
      (item) => item.source === 'mentioned' && item.included_in_context,
    ) &&
      L({
        ko: '- 첨부 항목의 본문은 이미 컨텍스트에 있으므로 중복해서 읽지 마세요.',
        en: '- Bodies of attached items are already in context; do not read them again.',
      }) + exceptToCalculate,
  ]
    .filter(Boolean)
    .join('\n')
}
