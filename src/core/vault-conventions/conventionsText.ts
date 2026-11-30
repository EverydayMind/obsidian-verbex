import { L } from '../../i18n/modelText'

import type {
  ConventionFolder,
  ConventionProperty,
  ConventionTag,
  ConventionValue,
} from './conventionsSchema'

export const code = (text: string) => '`' + text.replaceAll('`', '\\`') + '`'

export function conventionsIntro(example?: {
  key: string
  value: string
  alias: string
}): string {
  const exampleText = example
    ? L({
        ko:
          ' (예: "' +
          example.alias +
          '" → ' +
          code(example.key + ': ' + example.value) +
          ')',
        en:
          ' (e.g., "' +
          example.alias +
          '" → ' +
          code(example.key + ': ' + example.value) +
          ')',
      })
    : ''
  return L({
    ko:
      '노트를 만들거나 고칠 때 폴더·파일 이름·속성·태그는 아래 관행을 따릅니다. 요청의 낱말을 속성 값으로 옮길 때는 그 폴더에서 실제로 쓰는 값을 씁니다' +
      exampleText +
      '. 등록된 관행과 기존 노트에서 센 사실이 다르면 등록된 관행을 따릅니다. 새 노트는 맨 앞에 그 폴더 노트들이 쓰는 속성을 frontmatter(--- 블록)로 넣고, Skill이 정한 본문 양식은 그 아래에 씁니다.',
    en:
      'When creating or editing notes, follow the conventions below for folders, filenames, properties, and tags. When mapping words in a request to a property value, use a value actually used in that folder' +
      exampleText +
      '. If registered conventions differ from observations of existing notes, follow the registered conventions. Put the properties used by that folder’s notes at the top of a new note as frontmatter (a --- block), and write any body format a Skill specifies below it.',
  })
}

export const registeredHeading = () =>
  L({ ko: '## 사용자가 정한 관행', en: '## User-defined conventions' })
export const observedHeading = (notes: number) =>
  L({
    ko: `## 기존 노트에서 센 사실(노트 ${notes}개, 지시가 아님)`,
    en: `## Observations from existing notes (${notes} notes, not instructions)`,
  })
export const ruleLine = (rule: string) =>
  L({ ko: '- 규칙: ', en: '- Rule: ' }) + rule

function aliasesText(aliases?: string[]) {
  return aliases?.length
    ? L({ ko: ' (다른 이름: ', en: ' (aliases: ' }) + aliases.join(', ') + ')'
    : ''
}

function description(entry: { meaning?: string; aliases?: string[] }) {
  return (
    (entry.meaning ? ': ' + entry.meaning : '') + aliasesText(entry.aliases)
  )
}

export function registeredFolderLine(
  folder: ConventionFolder,
  aliases?: string[],
): string {
  return (
    L({ ko: '- 폴더 ', en: '- Folder ' }) +
    code(folder.path + '/') +
    description({ ...folder, aliases })
  )
}

export function registeredFolderProperty(prop: ConventionProperty): string[] {
  const details = description(prop)
  return [
    ...(details
      ? [L({ ko: '  - 속성 ', en: '  - Property ' }) + code(prop.key) + details]
      : []),
    ...(prop.values?.length
      ? [
          '  - ' +
            code(prop.key) +
            L({ ko: ' 값: ', en: ' values: ' }) +
            prop.values
              .map(
                (value) =>
                  code(value.value) +
                  (value.meaning ? ' ' + value.meaning : '') +
                  aliasesText(value.aliases),
              )
              .join('; '),
        ]
      : []),
  ]
}

export const registeredPropertyLine = (prop: ConventionProperty) =>
  L({ ko: '- 속성 ', en: '- Property ' }) + code(prop.key) + description(prop)
export const registeredValueLine = (value: ConventionValue) =>
  L({ ko: '  - 값 ', en: '  - Value ' }) +
  code(value.value) +
  description(value)
export const registeredTagLine = (tag: ConventionTag) =>
  L({ ko: '- 태그 ', en: '- Tag ' }) + code('#' + tag.tag) + description(tag)

export function otherRegistered(
  kind: 'property' | 'tag',
  names: string[],
  countsOnly: boolean,
): string {
  const prefix =
    kind === 'property'
      ? L({
          ko: '- 그 밖에 등록된 속성: ',
          en: '- Other registered properties: ',
        })
      : L({ ko: '- 그 밖에 등록된 태그: ', en: '- Other registered tags: ' })
  return (
    prefix +
    (countsOnly
      ? L({ ko: `${names.length}개`, en: String(names.length) })
      : names
          .map((name) => code(kind === 'tag' ? '#' + name : name))
          .join(', '))
  )
}

export const skippedObservation = () =>
  L({
    ko: '- 노트가 5만 개를 넘어 자동 관찰을 건너뛰었습니다.',
    en: '- Automatic observation was skipped because the vault has more than 50,000 notes.',
  })
export const omittedConventions = (registered: number, observed: number) =>
  L({
    ko: `- 길이 제한으로 등록 항목 ${registered}개·관찰 ${observed}개를 뺐습니다.`,
    en: `- The length limit omitted ${registered} registered items and ${observed} observations.`,
  })
export function conventionFileStatus(
  status: 'invalid' | 'unknown_version' | 'too_large' | 'read_error',
) {
  return L({
    ko: {
      invalid: '형식 오류',
      unknown_version: '지원하지 않는 판',
      too_large: '128KB 초과',
      read_error: '읽기 오류',
    },
    en: {
      invalid: 'invalid format',
      unknown_version: 'unsupported version',
      too_large: 'over 128 KB',
      read_error: 'read error',
    },
  })[status]
}

export function unreadableConventions(
  status: Parameters<typeof conventionFileStatus>[0],
) {
  const reason = conventionFileStatus(status)
  return L({
    ko:
      '- 관행 파일을 읽지 못해 사용자가 정한 관행은 싣지 않았습니다(' +
      reason +
      ').',
    en:
      '- User-defined conventions were omitted because the file could not be read (' +
      reason +
      ').',
  })
}
