import { L } from '../../i18n/modelText'

export const READ_FILES_FACTS_MARKER = '<!-- verbex-read-files-facts -->'
/** Where the facts begin in a result; a note can hold the marker alone. */
export const factsStart = (result: string) =>
  result.lastIndexOf(`\n\n${READ_FILES_FACTS_MARKER}\n===== `)
export const heading = (n: number) =>
  L({
    ko: `===== 요청한 노트 ${n}개의 속성(앱이 읽고 셈) =====`,
    en: `===== Properties of the ${n} requested notes (read and counted by the app) =====`,
  })
export const missing = (n: number) =>
  L({
    ko: `본문을 싣지 못한 노트 ${n}개도 아래 셈에 들어 있습니다.`,
    en: `The ${n} notes whose body is not included are counted here too.`,
  })
export const rows = (n: number) =>
  L({
    ko: `본문을 싣지 못한 노트 ${n}개의 속성입니다. 본문은 이 결과에 없습니다.`,
    en: `Properties of the ${n} notes whose body is not included in this result:`,
  })
export const more = (n: number) =>
  L({ ko: `… 외 ${n}개`, en: `… and ${n} more` })
