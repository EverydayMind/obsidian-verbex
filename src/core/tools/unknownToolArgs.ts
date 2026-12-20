import { L } from '../../i18n/modelText'
import type { RequestTool } from '../../types/llm/request'
import type { ToolCallRequest } from '../../types/tool-call.types'

import { suggestion } from './argumentSuggestion'
import { localArgumentProblem } from './localArgumentValidation'
import { normalizeLinesCursor } from './obsidianQueryLinesSession'
import { obsidianQueryLimitProblem } from './obsidianQueryMode'
import { parseToolArgs } from './parseToolArgs'
import { CANONICAL_TOOL_MAP, getToolCatalog } from './toolDefinitions'

export function normalizeLocalToolCall(
  call: ToolCallRequest,
  providerHasTool: (name: string) => boolean,
): ToolCallRequest {
  const name = CANONICAL_TOOL_MAP[call.name] ?? call.name
  let args = call.arguments
  if (
    name !== call.name ||
    (!providerHasTool(name) &&
      getToolCatalog().registry[name]?.definition?.function.parameters
        .properties.index_folder)
  ) {
    const parsed = parseToolArgs(args)
    if (parsed.wiki_folder !== undefined) {
      if (parsed.index_folder === undefined)
        parsed.index_folder = parsed.wiki_folder
      if (parsed.index_folder === parsed.wiki_folder) delete parsed.wiki_folder
    }
    args = JSON.stringify(parsed)
  }
  return { ...call, name, arguments: args }
}

export { suggestion } from './argumentSuggestion'

export function unknownToolArgs(
  name: string,
  args: Record<string, unknown>,
  definition?: RequestTool,
): string | undefined {
  const argumentProblem = localArgumentProblem(name, args)
  if (argumentProblem) return argumentProblem
  if (name === 'obsidian_query' && args.limit !== undefined) {
    const lines =
      args.lines === true ||
      (args.lines === undefined &&
        typeof args.cursor === 'string' &&
        normalizeLinesCursor(args.cursor).startsWith('ol1:'))
    return obsidianQueryLimitProblem(args, lines)
  }
  const schema = definition?.function.parameters
  if (!schema || schema.additionalProperties === true) return undefined
  if (
    schema.properties.index_folder &&
    args.index_folder !== undefined &&
    args.wiki_folder !== undefined &&
    args.index_folder !== args.wiki_folder
  )
    return L({
      ko: `${name}: index_folder와 wiki_folder 값이 충돌합니다. 같은 값을 쓰거나 index_folder만 지정하세요.`,
      en: `${name}: index_folder and wiki_folder conflict. Use the same value or only index_folder.`,
    })
  const valid = Object.keys(schema.properties)
  const unknown = Object.keys(args).filter(
    (key) => !Object.prototype.hasOwnProperty.call(schema.properties, key),
  )
  if (!unknown.length) return undefined
  const hints = unknown.flatMap((key) => {
    const candidate = suggestion(key, valid)
    return candidate ? [`${JSON.stringify(key)} → ${candidate}`] : []
  })
  const searchHint =
    name === 'search_vault' &&
    unknown.some((key) =>
      [
        'where',
        'group_by',
        'split_by',
        'numeric_field',
        'group_date',
        'sort_by',
        'text',
        'fields',
      ].includes(key),
    )
  const folderHint = name === 'iterative_search' && unknown.includes('folder')
  return L({
    ko: `${name}: 모르는 인자 ${unknown.map((key) => JSON.stringify(key)).join(', ')}. 유효한 인자: ${valid.join(', ') || '(없음)'}.${hints.length ? ` 후보: ${hints.join(', ')}. 해당 이름을 뜻했다면 다시 호출하세요.` : ''}${searchHint ? ' 속성·날짜 조건, 폴더 범위, 개수·묶음 세기, 본문 낱말 수는 query_notes를 호출하세요.' : ''}${folderHint ? ' 폴더 한정은 search_vault를 호출하세요.' : ''}`,
    en: `${name}: unknown arguments ${unknown.map((key) => JSON.stringify(key)).join(', ')}. Valid arguments: ${valid.join(', ') || '(none)'}.${hints.length ? ` Suggestions: ${hints.join(', ')}. Call again if you meant one of these names.` : ''}${searchHint ? ' Use query_notes for property or date filters, folder scope, counts, grouping, or body word counts.' : ''}${folderHint ? ' Use search_vault for folder-scoped search.' : ''}`,
  })
}

export function rebindArtifact(
  call: ToolCallRequest,
  argument: string,
  artifactValue: string,
): ToolCallRequest {
  const args = parseToolArgs(call.arguments)
  if (args[argument] === artifactValue) return call
  return {
    ...call,
    arguments: JSON.stringify({ ...args, [argument]: artifactValue }),
  }
}
