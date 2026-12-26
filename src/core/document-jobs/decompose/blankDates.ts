import { L } from '../../../i18n/modelText'

import { codePoints } from './markdownFacts'

// Underscores are escaped in the Markdown of a form.
const GAP = '[ \\t_\\\\()（）\\u00a0\\u3000]'
/**
 * A printed date whose month and day are open: 2027년    월    일, (  )년 (  )월 (  )일, 2027.   .   .
 * The first branch takes the label of a birth date away, so that it is no slot.
 */
const OPEN_DATE = new RegExp(
  `생${GAP}*년${GAP}*월${GAP}*일|((?:19|20)[\\d_]{0,2}${GAP}*년${GAP}+월${GAP}+일)(?![가-힣])|(?:^|[^가-힣\\d])(${GAP}*년${GAP}+월${GAP}+일)(?![가-힣])|((?:(?:19|20)\\d{2}|['’‘]\\d{2})\\.${GAP}+\\.(?!${GAP}*\\d)${GAP}*\\.?)`,
  'gm',
)

/** The open date slots of a form, as they are printed in it. */
export function blankDates(markdown: string): string[] {
  const slots = [...markdown.matchAll(OPEN_DATE)]
    .map((match) => (match[1] ?? match[2] ?? match[3] ?? '').trim())
    .filter(Boolean)
  return [...new Set(slots)].slice(0, 3).map((slot) => codePoints(slot, 40))
}

/**
 * A new note is dated today unless the user says otherwise. In a form the open date belongs to the
 * person who signs it, so the rule for its slot is stated together with the slot itself.
 */
export function blankDateRule(markdown: string): string {
  const slots = blankDates(markdown)
    .map((slot) => `'${slot}'`)
    .join(', ')
  return slots
    ? L({
        ko: ` 이 양식의 날짜 칸 ${slots}은 비어 있습니다. 사용자가 날짜를 말하지 않았으면 그대로 둡니다.`,
        en: ` The date slot ${slots} of this form is blank. Leave it as it is unless the user gave a date.`,
      })
    : ''
}
