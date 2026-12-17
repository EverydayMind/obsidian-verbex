import { normalizePath } from 'obsidian'

import { L } from '../../i18n/modelText'
import { TARGET_SPECS } from '../obsidian-core/openInObsidianTool'

import type { ToolResult } from './localToolCommon'
import { MAX_AROUND_CONTEXT } from './noteLocalTools'
import { MAX_GRAPH_DEPTH, MAX_GRAPH_EDGE_LIMIT } from './searchLocalTools'
import { getToolCatalog } from './toolCatalogRegistry'

export function reportArgumentCaps(
  tool: string,
  args: Record<string, unknown>,
  result: ToolResult,
): ToolResult {
  if (result.kind !== 'read') return result
  const caps: Record<string, Record<string, number>> = {
    vault_graph: { depth: MAX_GRAPH_DEPTH, limit: MAX_GRAPH_EDGE_LIMIT },
    read_note_around: { before: MAX_AROUND_CONTEXT, after: MAX_AROUND_CONTEXT },
  }
  const notices = Object.entries(caps[tool] ?? {}).flatMap(([field, cap]) => {
    const value = args[field]
    if (typeof value !== 'number' && typeof value !== 'string') return []
    const n = Number(value)
    if (!Number.isFinite(n) || n <= cap) return []
    return [
      L({
        ko: `${field}: 요청 ${n} → 적용 ${cap}`,
        en: `${field}: requested ${n} → applied ${cap}`,
      }),
    ]
  })
  return notices.length
    ? { ...result, text: `${result.text}\n${notices.join('\n')}` }
    : result
}

export function localArgumentProblem(
  tool: string,
  args: Record<string, unknown>,
): string | undefined {
  const problem = (field: string, shape: string) =>
    L({
      ko: `${tool}: ${field} 인자가 잘못되었습니다. ${shape} 형태로 다시 호출하세요.`,
      en: `${tool}: invalid ${field}. Call again using ${shape}.`,
    })
  const arrays: Record<string, string[]> = {
    find_by_property: ['exclude_values', 'include_values', 'fields'],
    merge_notes: ['extra_drop_block_ids'],
    link_mentions: ['mention_texts'],
    create_entity_note: ['aliases'],
  }
  for (const field of arrays[tool] ?? [])
    if (args[field] !== undefined && !Array.isArray(args[field]))
      return problem(field, `${field}: ["value"]`)
  if (
    tool === 'find_by_property' &&
    args.exhaustive !== true &&
    (args.cursor !== undefined || args.restart === true)
  )
    return problem('cursor/restart', 'exhaustive: true')
  const enums: Record<string, string[]> = {
    vault_graph: ['direction'],
    merge_notes: ['position', 'frontmatter_conflicts'],
    link_mentions: ['mode'],
  }
  for (const field of enums[tool] ?? []) {
    const property = getToolCatalog().local.find(
      (entry) => entry.function.name === tool,
    )?.function.parameters.properties[field] as { enum?: string[] } | undefined
    const values = property?.enum
    if (!values) continue
    const value = args[field]
    const text =
      typeof value === 'string'
        ? value
        : Array.isArray(value)
          ? value.join(',')
          : JSON.stringify(value)
    if (value !== undefined && !values.includes(text))
      return problem(field, `${field}: ${JSON.stringify(values[0])}`)
  }
  const numeric =
    tool === 'read_note_around'
      ? ['before', 'after']
      : tool === 'read_note_section' || tool === 'create_entity_note'
        ? ['occurrence']
        : []
  for (const field of numeric) {
    if (args[field] === undefined) continue
    const value = Number(args[field])
    const minimum = field === 'occurrence' ? 1 : 0
    if (!Number.isInteger(value) || value < minimum)
      return problem(field, `${field}: ${minimum}`)
  }
  if (
    tool === 'create_entity_note' &&
    args.entity_type !== undefined &&
    (typeof args.entity_type !== 'string' || !args.entity_type.trim())
  )
    return problem('entity_type', 'entity_type: "type"')
  if (
    tool === 'tidy_scan' &&
    Array.isArray(args.paths) &&
    typeof args.folder === 'string' &&
    normalizePath(args.folder.trim()).replace(/\/+$/, '') !== '' &&
    args.paths.some(
      (path: unknown) =>
        typeof path === 'string' &&
        !normalizePath(path.trim()).startsWith(
          `${normalizePath(String(args.folder).trim()).replace(/\/+$/, '')}/`,
        ),
    )
  )
    return problem(
      'paths/folder',
      'paths: ["folder/note.md"], folder: "folder"',
    )
  if (
    (tool === 'daily_note' || tool === 'create_from_template') &&
    args.under_heading !== undefined &&
    args.add_lines === undefined
  )
    return problem(
      'under_heading',
      'under_heading: "Heading", add_lines: ["text"]',
    )
  if (
    tool === 'query_notes' &&
    args.group_date !== undefined &&
    args.group_by === undefined
  )
    return problem('group_date', 'group_by: "date", group_date: "month"')
  if (
    tool === 'create_from_template' &&
    !(typeof args.template === 'string' && args.template.trim()) &&
    ['path', 'title', 'folder', 'add_lines'].some(
      (key) => args[key] !== undefined,
    )
  )
    return problem('template', 'template: "template.md"')
  if (
    tool === 'create_from_template' &&
    typeof args.path === 'string' &&
    typeof args.title === 'string' &&
    typeof args.folder === 'string'
  ) {
    const clean = (value: string) =>
      value
        .trim()
        .replace(/\\/g, '/')
        .replace(/^\/+|\/+$/g, '')
        .replace(/\.md$/i, '')
    const combined = [clean(args.folder), clean(args.title)]
      .filter(Boolean)
      .join('/')
    if (clean(args.path) !== combined)
      return problem(
        'path/title/folder',
        'path: "folder/note.md", title: "note", folder: "folder"',
      )
  }
  const target = typeof args.target === 'string' ? args.target.trim() : ''
  if (
    tool === 'open_in_obsidian' &&
    ((args.query !== undefined && target !== 'search') ||
      (args.path !== undefined &&
        !(
          Object.hasOwn(TARGET_SPECS, target) &&
          TARGET_SPECS[target as keyof typeof TARGET_SPECS].needsNote
        )))
  )
    return problem('target/path/query', 'target: "note", path: "note.md"')
  if (
    tool === 'render_base' &&
    typeof args.path === 'string' &&
    /\.md$/i.test(args.path) &&
    (args.view !== undefined || args.context_path !== undefined)
  )
    return problem('view/context_path', 'path: "example.base", view: "View"')
  return undefined
}
