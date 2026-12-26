import { L } from '../../i18n/modelText'

import { weekdayPairs } from './askedWeekdays'
import { weekdays } from './dateCalc'
import { type WrongWeekday } from './writtenWeekdays'

const SHOWN = 6

const listOf = (wrong: WrongWeekday[], locale: 'ko' | 'en') => {
  const shown = wrong.slice(0, SHOWN).map(({ text, times }) => {
    const days = times.map((time) => {
      const date = new Date(time)
      return `${date.toISOString().slice(0, 10)}: ${weekdays(locale)[date.getUTCDay()]}`
    })
    return `'${text}' → ${days.join(' / ')}`
  })
  const more = wrong.length - SHOWN
  const rest = locale === 'ko' ? ` 외 ${more}개` : ` and ${more} more`
  return `${shown.join(', ')}${more > 0 ? rest : ''}`
}

/**
 * What a save result says about them. A pair the user gave is not the model's to correct:
 * the date may be the wrong half. `asked` are those that the text just written has silently put
 * right, or has as a date alone.
 */
export function wrongWeekdayFacts(
  wrong: WrongWeekday[],
  request = '',
  asked: WrongWeekday[] = [],
): string[] {
  const given = wrong.length ? weekdayPairs(request) : new Set<string>()
  const repeated = wrong.filter(({ key }) => given.has(key))
  const theirs = [
    ...repeated,
    ...asked.filter(({ key }) => !repeated.some((one) => one.key === key)),
  ]
  const own = wrong.filter(({ key }) => !given.has(key))
  return [
    ...(own.length
      ? [
          L({
            ko: `요일을 잘못 적었습니다. ${listOf(own, 'ko')}. 답하기 전에 노트를 고치십시오. 날짜가 틀린 것이면 날짜를 고칩니다.`,
            en: `The weekday is wrong: ${listOf(own, 'en')}. Correct the note before you answer. If the date is what is wrong, correct the date.`,
          }),
        ]
      : []),
    ...(theirs.length
      ? [
          L({
            ko: `사용자가 요청에 적은 날짜와 요일이 달력과 다릅니다. ${listOf(theirs, 'ko')}. 노트는 그대로 두고, 날짜와 요일 가운데 어느 쪽이 맞는지 답에서 물으십시오.`,
            en: `The user's request gives a date and a weekday that do not go together: ${listOf(theirs, 'en')}. Leave the note as it is and ask in your answer which of the two is right.`,
          }),
        ]
      : []),
  ]
}
