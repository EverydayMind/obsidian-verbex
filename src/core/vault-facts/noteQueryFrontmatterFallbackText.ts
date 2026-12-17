import { L } from '../../i18n/modelText'

export const unknownGroup = () =>
  L({ ko: '(메타데이터를 읽지 못함)', en: '(metadata not read)' })
export const recovered = (n: number) =>
  L({
    ko: `메타데이터 캐시가 없는 노트 ${n}개는 frontmatter를 파일에서 직접 읽었다(태그·할 일은 읽지 못함). `,
    en: `Read the frontmatter of ${n} notes without a metadata cache directly from the file (tags and tasks were not read). `,
  })
export const unchecked = () =>
  L({
    ko: '이 노트는 조건을 판단하지 못해 조건에 맞는 노트에 넣지 않았다. ',
    en: 'These notes were not counted as matching because the conditions could not be checked. ',
  })
