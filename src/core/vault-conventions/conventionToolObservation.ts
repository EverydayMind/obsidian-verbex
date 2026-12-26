import { L } from '../../i18n/modelText'

import type {
  ConventionsAnalysis,
  Count,
  ObservedFolder,
  ObservedProperty,
} from './conventionsObservations'
import { code } from './conventionsText'

const counted = (items: Count[], prefix = '') =>
  items.map(({ name, count }) => `${code(prefix + name)} ${count}`).join(', ')
const notes = (count: number) =>
  L({ ko: `노트 ${count}개`, en: `${count} notes` })
const some = (label: string, items: Count[], prefix = '') =>
  items.length ? [label + counted(items, prefix)] : []
const line = (name: string, ...facts: string[]) =>
  '- ' + [name, ...facts.filter(Boolean)].join(' · ')

export function observedPropertyDetails(
  prop: ObservedProperty,
  folder?: string,
): string[] {
  const name = folder
    ? code(prop.key) +
      L({
        ko: ` (폴더 ${code(folder)})`,
        en: ` (folder ${code(folder)})`,
      })
    : code(prop.key)
  const shape = prop.shape
    ? L({
        ko: `값 모양 ${code(prop.shape)}`,
        en: `value shape ${code(prop.shape)}`,
      })
    : ''
  const links = prop.linkFolders
    .map(({ name, percent }) => `${code(name)} ${percent}%`)
    .join(', ')
  const { values, otherValues, otherNotes } = prop.detail ?? prop
  return [
    line(
      name,
      notes(prop.noteCount),
      shape,
      links,
      prop.dominantValue
        ? L({
            ko: `우세 값 ${code(prop.dominantValue)}`,
            en: `dominant value ${code(prop.dominantValue)}`,
          })
        : '',
    ),
    ...values.map((value) =>
      line(
        `  ${name} = ${code(value.name)}`,
        notes(value.count),
        folder ? '' : counted(value.folders),
      ),
    ),
    ...(otherValues
      ? [
          line(
            name,
            L({
              ko: `그 밖의 값 ${otherValues}개가 노트 ${otherNotes}개에 쓰였습니다.`,
              en: `${otherValues} other values occur in ${otherNotes} notes.`,
            }),
          ),
        ]
      : []),
  ]
}

export function observedFolderDetails(
  folder: ObservedFolder,
  analysis: ConventionsAnalysis,
): string[] {
  const path = code(folder.path + '/')
  const dominant = new Set(folder.dominantKeys)
  return [
    line(
      path,
      notes(folder.noteCount),
      folder.nameFormat
        ? L({
            ko: '이름 형식 ' + code(folder.nameFormat),
            en: 'filename pattern ' + code(folder.nameFormat),
          })
        : '',
    ),
    ...[
      ...some(
        L({
          ko: '속성 `tags`에 흔한 값 ',
          en: 'common values of the property `tags` ',
        }),
        folder.propertyTags,
      ),
      ...some(L({ ko: '흔한 태그 ', en: 'common tags ' }), folder.tags, '#'),
    ].map((fact) => line(path, fact)),
    ...folder.templates.map((template) =>
      line(path, L({ ko: '템플릿 ', en: 'template ' }) + code(template)),
    ),
    ...folder.subfolders.map((subfolder) =>
      line(
        path,
        L({ ko: '하위 폴더 ', en: 'subfolder ' }) + code(subfolder + '/'),
      ),
    ),
    ...analysis.commonProperties.map(({ key, value }) =>
      line(
        path,
        L({ ko: '우세 속성 ', en: 'dominant property ' }) +
          code(key) +
          '=' +
          code(value),
      ),
    ),
    ...folder.properties
      .filter((prop) => dominant.has(prop.key) || prop.enumeration)
      .flatMap((prop) => observedPropertyDetails(prop, folder.path)),
  ]
}

export function observedTagDetails(
  tag: ConventionsAnalysis['tags'][number],
): string {
  return line(
    code('#' + tag.name),
    notes(tag.count),
    tag.folders.length
      ? L({ ko: '폴더 ', en: 'folders ' }) + counted(tag.folders)
      : '',
    tag.cooccurring.length
      ? L({ ko: '함께 쓰인 태그 ', en: 'co-occurring tags ' }) +
          counted(tag.cooccurring, '#')
      : '',
  )
}

export function observedSummary(analysis: ConventionsAnalysis): string[] {
  const { folderKind } = analysis
  return [
    ...(folderKind?.folders.map(({ path, value }) =>
      line(code(path + '/'), code(folderKind.key) + '=' + code(value)),
    ) ?? []),
    ...analysis.commonProperties.map(({ key, value }) =>
      line(
        code(key) + '=' + code(value),
        L({ ko: '모든 노트 공통', en: 'common to all notes' }),
      ),
    ),
    ...analysis.folders.map((folder) =>
      line(code(folder.path + '/'), notes(folder.noteCount)),
    ),
    ...analysis.properties.map(({ key, noteCount }) =>
      line(code(key), notes(noteCount)),
    ),
    ...analysis.tags.map(({ name, count }) =>
      line(code('#' + name), notes(count)),
    ),
  ]
}
