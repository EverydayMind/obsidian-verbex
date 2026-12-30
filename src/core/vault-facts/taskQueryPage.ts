import { L } from '../../i18n/modelText'
import type { ToolArgs, ToolResult } from '../tools/localToolCommon'

export function taskPageResult(
  text: string,
  total: number,
  returned: number,
  offset: number,
  unindexed: number,
  args: ToolArgs,
  exposed?: readonly string[],
): ToolResult {
  const end = offset + returned
  const next = end < total ? end : undefined
  if (offset || next !== undefined) {
    const warning = returned
      ? L({
          ko: `⚠ 할 일 ${total}건 중 ${offset + 1}~${end}번째만 적은 쪽입니다.`,
          en: `⚠ Tasks ${offset + 1}–${end} of ${total} on this page.`,
        })
      : L({
          ko: `⚠ 할 일 ${total}건 중 이 쪽에 표시할 행이 없습니다(offset=${offset}).`,
          en: `⚠ 0 of ${total} tasks on this page (offset=${offset}).`,
        })
    text = `${warning}\n${text}`
    if (next !== undefined) {
      const call = `list_tasks(${JSON.stringify({ ...args, offset: next })})`
      text += L({ ko: `\n다음 쪽: ${call}`, en: `\nNext page: ${call}` })
    }
    if (total && exposed?.includes('export_task_list')) {
      const filters = Object.fromEntries(
        Object.entries(args).filter(
          ([key]) => !['limit', 'offset', 'group_by'].includes(key),
        ),
      )
      const call = `export_task_list(${JSON.stringify(filters)})`
      text += L({
        ko: `\n목록 전체를 노트로 저장하는 요청이면: ${call}`,
        en: `\nIf the request is to save the whole list as a note: ${call}`,
      })
    }
  }
  return {
    kind: 'read',
    text,
    facts: {
      total,
      returned,
      ...(next !== undefined ? { nextOffset: next } : {}),
      completeness: unindexed || next !== undefined ? 'partial' : 'complete',
    },
  }
}
