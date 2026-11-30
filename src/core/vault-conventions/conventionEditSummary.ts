import { L } from '../../i18n/modelText'

import type { ConventionEdit } from './conventionsEdit'
import {
  type ConventionProperty,
  type VaultConventions,
  propertyKey,
  tagKey,
} from './conventionsSchema'
import { code } from './conventionsText'

type Described = { meaning?: string; aliases?: string[] }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function descriptionChanges(
  name: string,
  before: Described | undefined,
  after: Described | undefined,
): string[] {
  if (!after)
    return before ? [L({ ko: `${name} 삭제`, en: `Removed ${name}` })] : []
  const changes: string[] = []
  if (before?.meaning !== after.meaning) {
    changes.push(
      !before?.meaning
        ? L({ ko: `${name} 뜻 추가`, en: `Added meaning for ${name}` })
        : after.meaning
          ? L({ ko: `${name} 뜻 수정`, en: `Updated meaning for ${name}` })
          : L({ ko: `${name} 뜻 삭제`, en: `Removed meaning for ${name}` }),
    )
  }
  if (!same(before?.aliases ?? [], after.aliases ?? []))
    changes.push(
      L({ ko: `${name} 다른 이름 변경`, en: `Changed aliases for ${name}` }),
    )
  return changes
}

function propertyChanges(
  name: string,
  before?: ConventionProperty,
  after?: ConventionProperty,
): string[] {
  const changes = descriptionChanges(name, before, after)
  if (!after) return changes
  const prior = new Map(before?.values?.map((value) => [value.value, value]))
  let added = 0
  let updated = 0
  for (const value of after.values ?? []) {
    const previous = prior.get(value.value)
    if (!previous) added++
    else if (!same(previous, value)) updated++
    prior.delete(value.value)
  }
  if (added)
    changes.push(
      L({
        ko: `${name} 값 ${added}개의 뜻·다른 이름 추가`,
        en: `Added meanings or aliases for ${added} values of ${name}`,
      }),
    )
  if (updated)
    changes.push(
      L({
        ko: `${name} 값 ${updated}개의 뜻·다른 이름 수정`,
        en: `Updated meanings or aliases for ${updated} values of ${name}`,
      }),
    )
  if (prior.size)
    changes.push(
      L({
        ko: `${name} 등록 값 ${prior.size}개 삭제`,
        en: `Removed ${prior.size} registered values of ${name}`,
      }),
    )
  return changes
}

export function conventionEditSummary(
  edits: readonly ConventionEdit[],
  before: VaultConventions | null,
  after: VaultConventions,
): string {
  const changes = new Set<string>()
  for (const edit of edits) {
    switch (edit.kind) {
      case 'folder': {
        const name = L({ ko: '폴더 ', en: 'folder ' }) + code(edit.path)
        for (const text of descriptionChanges(
          name,
          before?.folders.find(({ path }) => path === edit.path),
          after.folders.find(({ path }) => path === edit.path),
        ))
          changes.add(text)
        break
      }
      case 'property': {
        const scoped = (doc: VaultConventions | null) =>
          edit.folder === undefined
            ? doc?.properties
            : doc?.folders.find(({ path }) => path === edit.folder)?.properties
        const matches = ({ key }: ConventionProperty) =>
          propertyKey(key) === propertyKey(edit.key)
        const name =
          code(edit.key) +
          (edit.folder
            ? L({
                ko: ` (폴더 ${code(edit.folder)})`,
                en: ` (folder ${code(edit.folder)})`,
              })
            : '')
        for (const text of propertyChanges(
          name,
          scoped(before)?.find(matches),
          scoped(after)?.find(matches),
        ))
          changes.add(text)
        break
      }
      case 'tag': {
        const name = L({ ko: '태그 ', en: 'tag ' }) + code('#' + edit.tag)
        const matches = ({ tag }: { tag: string }) =>
          tagKey(tag) === tagKey(edit.tag)
        for (const text of descriptionChanges(
          name,
          before?.tags.find(matches),
          after.tags.find(matches),
        ))
          changes.add(text)
        break
      }
      case 'rule': {
        const present = after.rules.includes(edit.text)
        if (present === (before?.rules.includes(edit.text) ?? false)) break
        const name = code(edit.text)
        changes.add(
          present
            ? L({ ko: `규칙 ${name} 추가`, en: `Added rule ${name}` })
            : L({ ko: `규칙 ${name} 삭제`, en: `Removed rule ${name}` }),
        )
        break
      }
    }
  }
  return changes.size
    ? [...changes].map((text) => '- ' + text).join('\n')
    : L({
        ko: '관행 파일 형식을 정리했습니다.',
        en: 'Normalized the conventions file format.',
      })
}
