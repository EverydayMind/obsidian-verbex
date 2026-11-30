import type { ModelLocale } from '../../i18n/modelLocale'
import { L } from '../../i18n/modelText'
import { tool } from '../tools/toolHelper'
import type { ToolRegistryEntry } from '../tools/toolRegistryEntry'

import { CONVENTIONS_LIMITS, VAULT_CONVENTIONS_PATH } from './conventionsSchema'

export const CONVENTION_TOOL_REGISTRY = {
  vault_conventions: {
    category: 'read',
    agentCallable: true,
    workflowCallable: false,
    evictable: true,
    evictionKind: 'search_result',
  },
  register_vault_conventions: {
    category: 'write',
    agentCallable: true,
    workflowCallable: false,
    alwaysExplicitApproval: true,
    explicitApprovalReason:
      'Vault convention file changes always require explicit approval.',
    alwaysCheckpoint: true,
    fixedTargetPath: VAULT_CONVENTIONS_PATH,
  },
} satisfies Record<string, Omit<ToolRegistryEntry, 'definition'>>

export const isConventionTool = (name: string) =>
  Object.hasOwn(CONVENTION_TOOL_REGISTRY, name)

const string = { type: 'string' }
const limits = CONVENTIONS_LIMITS
const object = (properties: Record<string, unknown>, required: string[]) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
export function getConventionToolDefinitions(locale: ModelLocale) {
  const text = L(
    {
      ko: {
        inspectFolder: '살펴볼 폴더의 볼트 상대 경로를 넣습니다.',
        inspectProperty: '뜻과 값 분포를 볼 속성 키를 넣습니다.',
        inspectTag: '뜻과 사용 현황을 볼 태그 이름을 넣습니다.',
        kind: '편집할 항목의 종류를 선택합니다.',
        path: 'kind=folder일 때 폴더 경로를 넣습니다.',
        key: 'kind=property일 때 속성 키를 넣습니다.',
        folder:
          'kind=property의 뜻이 특정 폴더에만 해당할 때 그 경로를 넣습니다.',
        tag: 'kind=tag일 때 태그 이름을 넣습니다.',
        text: 'kind=rule일 때 규칙 문장을 넣습니다.',
        meaning: '폴더·속성·태그 또는 속성 값의 뜻을 바꿀 때 새 뜻을 넣습니다.',
        aliases:
          '폴더·속성·태그 또는 속성 값의 다른 이름을 바꿀 때 새 목록을 넣습니다.',
        values:
          'kind=property에서 속성 값의 뜻이나 다른 이름을 바꾸거나 값을 지울 때 목록을 넣습니다.',
        value: '편집할 속성 값을 넣습니다.',
        remove: '해당 항목을 지울 때 true를 넣습니다.',
      },
      en: {
        inspectFolder: 'Pass the vault-relative path of the folder to inspect.',
        inspectProperty:
          'Pass the property key whose meaning and value distribution you want to inspect.',
        inspectTag: 'Pass the tag whose meaning and usage you want to inspect.',
        kind: 'Choose the kind of entry to edit.',
        path: 'Pass the folder path for kind=folder.',
        key: 'Pass the property key for kind=property.',
        folder:
          'For kind=property, pass the folder path when the meaning is specific to that folder.',
        tag: 'Pass the tag name for kind=tag.',
        text: 'Pass the rule text for kind=rule.',
        meaning:
          'Pass the new meaning for a folder, property, tag or property value.',
        aliases:
          'Pass the replacement alias list for a folder, property, tag or property value.',
        values:
          'For kind=property, pass value edits to change meanings or aliases or to remove values.',
        value: 'Pass the property value to edit.',
        remove: 'Set true to remove this entry.',
      },
    },
    locale,
  )
  const describe = (name: keyof typeof text, schema: object = string) => ({
    ...schema,
    description: text[name],
  })
  const fields = {
    meaning: describe('meaning', { ...string, maxLength: limits.meaning }),
    aliases: describe('aliases', {
      type: 'array',
      maxItems: limits.aliases,
      items: { ...string, maxLength: limits.alias },
    }),
    remove: describe('remove', { type: 'boolean', enum: [true] }),
  }
  return [
    tool(
      'vault_conventions',
      L(
        {
          ko: '볼트의 관행을 봅니다. 폴더별 노트 종류·속성·값 분포·파일 이름 형식·템플릿과 사용자가 등록한 폴더 역할 및 속성·값·태그의 뜻을 확인합니다. 새 노트의 폴더·이름·속성을 정하거나 요청 낱말을 실제 속성 값으로 옮기기 전에 부릅니다. 인자가 없으면 전체 요약을 돌려줍니다.',
          en: 'Inspect vault conventions: note types, properties, value distributions, filename patterns and templates by folder, plus registered folder roles and meanings of properties, values and tags. Call before choosing a folder, name or properties for a new note or mapping request words to actual property values. Omit arguments for a vault-wide summary.',
        },
        locale,
      ),
      {
        folder: describe('inspectFolder'),
        property: describe('inspectProperty'),
        tag: describe('inspectTag'),
      },
    ),
    tool(
      'register_vault_conventions',
      L(
        {
          ko: '사용자가 요청한 볼트 관행을 등록·수정·삭제합니다. 폴더 역할, 속성과 값의 뜻, 폴더별 뜻, 태그 뜻, 다른 이름, 기타 규칙을 한 번에 넘깁니다. 사용자가 승인하면 관행 파일에 저장됩니다. 사용자가 말한 뜻이나 노트에서 확인한 근거로만 뜻을 쓰고, 근거가 없는 항목은 빼고 사용자에게 묻습니다.',
          en: 'Register, update or remove the vault conventions the user requests. Pass folder roles, property and value meanings, folder-specific meanings, tag meanings, aliases and other rules together. The user approves before the changes are saved. Use meanings given by the user or supported by evidence in notes. Leave out unsupported entries and ask the user about them.',
        },
        locale,
      ),
      {
        entries: {
          type: 'array',
          maxItems: limits.edits,
          description: L(
            {
              ko: '편집할 항목을 목록으로 넣습니다. kind=folder에 path를 넣습니다. kind=property에 key를 넣고, 폴더별 뜻이면 folder를 넣습니다. 속성 값은 values에 value별로 넣습니다. kind=tag에 tag를, kind=rule에 text를 넣습니다. 폴더·속성·값·태그의 뜻과 다른 이름을 바꾸려면 meaning과 aliases 중 바꿀 필드를 넣습니다. 항목이나 값을 지우려면 해당 항목에 remove=true를 넣습니다.',
              en: 'Pass the edits as a list. Set path for kind=folder. Set key for kind=property, and set folder to scope a meaning to that folder. Set value for each edit in values. Set tag for kind=tag and text for kind=rule. Supply meaning or aliases to replace that field on a folder, property, value or tag. Set remove=true on the entry or value to delete it.',
            },
            locale,
          ),
          items: object(
            {
              kind: describe('kind', {
                ...string,
                enum: ['folder', 'property', 'tag', 'rule'],
              }),
              path: describe('path'),
              key: describe('key'),
              folder: describe('folder'),
              tag: describe('tag'),
              text: describe('text', { ...string, maxLength: limits.rule }),
              ...fields,
              values: describe('values', {
                type: 'array',
                items: object(
                  {
                    value: describe('value', {
                      ...string,
                      maxLength: limits.value,
                    }),
                    ...fields,
                  },
                  ['value'],
                ),
              }),
            },
            ['kind'],
          ),
        },
      },
      ['entries'],
    ),
  ]
}
