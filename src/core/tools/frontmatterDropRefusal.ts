import { isMap, parseDocument } from 'yaml'

import { modelMarker } from '../../i18n/modelMarkers'
import { L } from '../../i18n/modelText'
import { toolFailed } from '../llm/toolOutcome'

import { FRONTMATTER_BLOCK_RE, frontmatter } from './frontmatterRemovalFact'
import type { ToolResult } from './localToolCommon'

const WHOLE_FILE_TOOLS = new Set(['update_file', 'write_file'])

function parseFrontmatterKeys(block: string | undefined): string[] | undefined {
  if (block === undefined) return undefined
  try {
    const doc = parseDocument(block, { uniqueKeys: true })
    if (!doc.errors.length && isMap(doc.contents)) {
      return Object.keys(doc.toJS() as Record<string, unknown>)
    }
  } catch {
    return undefined
  }
  return undefined
}

function bodyLineCount(body: string): number {
  if (body.length === 0) return 0
  return body.replace(/\r?\n$/, '').split(/\r?\n/).length
}

/**
 * Refuses whole-file markdown replacements that drop all existing frontmatter
 * properties before approval, checkpointing, or apply.
 */
export function refuseFrontmatterDrop(result: ToolResult): ToolResult {
  if (result.kind !== 'change') return result
  const { change } = result
  if (
    !WHOLE_FILE_TOOLS.has(change.tool) ||
    typeof change.before !== 'string' ||
    !/\.md$/i.test(change.path)
  ) {
    return result
  }
  const beforeMatch = FRONTMATTER_BLOCK_RE.exec(change.before)
  if (!beforeMatch) return result
  const beforeKeys = parseFrontmatterKeys(beforeMatch[1])
  if (!beforeKeys || beforeKeys.length === 0) return result

  const afterKeys =
    typeof change.after === 'string'
      ? parseFrontmatterKeys(frontmatter(change.after))
      : undefined
  if (afterKeys && afterKeys.length > 0) return result

  const list = beforeKeys.slice(0, 8).join(', ')
  const bodyLines = bodyLineCount(change.before.slice(beforeMatch[0].length))
  const message = L({
    ko: `${modelMarker('toolError', 'ko')} ${change.tool}가 ${change.path}를 바꾸지 않았습니다. ${change.tool}는 파일 전체를 content로 바꿉니다. 이 파일에는 frontmatter(속성 ${beforeKeys.length}개: ${list})와 본문 ${bodyLines}줄이 있는데 content에는 속성이 없습니다. 일부만 바꾸려면 replace_in_file로 바꿀 부분만 바꾸세요. 전체를 바꾸려면 frontmatter를 포함한 전체 내용을 보내세요.)`,
    en: `${modelMarker('toolError', 'en')} ${change.tool} did not change ${change.path}. ${change.tool} replaces the whole file with content. This file has frontmatter (${beforeKeys.length} properties: ${list}) and ${bodyLines} body lines, but content has no properties. To change only part of it, use replace_in_file on just that part. To replace everything, send the whole content including the frontmatter.)`,
  })
  return {
    kind: 'outcome',
    outcome: toolFailed(message, { mutationScope: 'none' }),
  }
}
