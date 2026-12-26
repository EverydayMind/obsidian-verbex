import { L } from '../../i18n/modelText'

import type {
  ConventionsAnalysis,
  Count,
  ObservedFolder,
  ObservedProperty,
  ValueShape,
} from './conventionsObservations'
import { compareConventionNames } from './conventionsSchema'
import { code } from './conventionsText'

export function observationKind(
  key: string,
  folders: { path: string; value: string }[],
): string {
  return (
    L({ ko: '- 폴더별 ', en: '- By folder, ' }) +
    code(key) +
    ': ' +
    folders
      .slice(0, 15)
      .map(({ path, value }) => code(path) + '=' + code(value))
      .join(', ')
  )
}

export const observationCommon = (
  properties: ConventionsAnalysis['commonProperties'],
) =>
  L({ ko: '- 모든 노트 공통: ', en: '- Common to all notes: ' }) +
  properties.map(({ key, value }) => code(key) + '=' + code(value)).join(', ')

function countLabel({ name, count }: Count): string {
  return `${code(name)} ${count}`
}

function distribution(
  property: ObservedProperty,
  showFolders: boolean,
): string {
  const values = property.values.map(
    (value) =>
      countLabel(value) +
      (showFolders && value.folders.length
        ? '(' + value.folders.map(countLabel).join(', ') + ')'
        : ''),
  )
  if (property.otherValues)
    values.push(
      showFolders
        ? L({
            ko: `그 밖 ${property.otherValues}개 값 ${property.otherNotes}개 노트`,
            en: `${property.otherValues} other values in ${property.otherNotes} notes`,
          })
        : L({
            ko: `그 밖 ${property.otherValues}개 값`,
            en: `${property.otherValues} other values`,
          }),
    )
  return values.join(' · ')
}

const shapes: Record<ValueShape, () => string> = {
  link: () => L({ ko: '링크', en: 'links' }),
  date: () => L({ ko: '날짜', en: 'dates' }),
  time: () => L({ ko: '시각', en: 'times' }),
  number: () => L({ ko: '숫자', en: 'numbers' }),
  boolean: () => L({ ko: '참/거짓', en: 'booleans' }),
  list: () => L({ ko: '목록', en: 'lists' }),
}

function folderProperty(prop: ObservedProperty): string {
  const key = code(prop.key)
  if (prop.dominantValue !== undefined)
    return key + '=' + code(prop.dominantValue)
  if (prop.enumeration) return key + '(' + distribution(prop, false) + ')'
  if (!prop.shape) return key
  const targets = prop.linkFolders.map(({ name }) => code(name)).join(' · ')
  return (
    key + '(' + shapes[prop.shape]() + (targets ? ' → ' + targets : '') + ')'
  )
}

export function observationFolder(
  folder: ObservedFolder,
  kindKey?: string,
): string {
  const path = code(folder.path + '/')
  const facts = [
    L({
      ko: `- ${path} 노트 ${folder.noteCount}개`,
      en: `- ${path} (${folder.noteCount} notes)`,
    }),
  ]
  if (folder.nameFormat) {
    const name =
      folder.nameFormat === 'YYYY-MM-DD title'
        ? L({ ko: 'YYYY-MM-DD 제목', en: folder.nameFormat })
        : folder.nameFormat === 'YYYY title'
          ? L({ ko: 'YYYY 제목', en: folder.nameFormat })
          : folder.nameFormat === 'numeric prefix'
            ? L({ ko: '숫자 접두', en: folder.nameFormat })
            : folder.nameFormat
    facts.push(L({ ko: '이름 ', en: 'name ' }) + code(name))
  }
  const keys = new Set(folder.dominantKeys)
  const properties = folder.properties
    .filter(({ key }) => keys.has(key))
    .sort(
      (a, b) =>
        Number(b.key === kindKey) - Number(a.key === kindKey) ||
        compareConventionNames(a.key, b.key),
    )
  if (properties.length)
    facts.push(
      L({ ko: '속성 ', en: 'properties ' }) +
        properties.map(folderProperty).join(', '),
    )
  // Shown with '#', a tag was copied into the property as it stood, where YAML
  // reads the rest of the line as a comment and the note ends up without tags.
  if (folder.propertyTags.length)
    facts.push(
      L({ ko: '속성 `tags`에 ', en: 'property `tags` with ' }) +
        folder.propertyTags.map(({ name }) => code(name)).join(' '),
    )
  if (folder.tags.length)
    facts.push(
      L({ ko: '태그 ', en: 'tags ' }) +
        folder.tags.map(({ name }) => code('#' + name)).join(' '),
    )
  if (folder.templates.length)
    facts.push(
      L({ ko: '템플릿 ', en: 'templates ' }) +
        folder.templates.map(code).join(', '),
    )
  return facts.join(' · ')
}

export const observationProperty = (prop: ObservedProperty) =>
  L({ ko: '- 속성 ', en: '- Property ' }) +
  code(prop.key) +
  ': ' +
  distribution(prop, true)
