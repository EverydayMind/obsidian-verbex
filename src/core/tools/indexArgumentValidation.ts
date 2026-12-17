import { L } from '../../i18n/modelText'
import type { ToolCallRequest } from '../../types/tool-call.types'

import { localArgumentProblem } from './localArgumentValidation'
import { parseToolArgs } from './parseToolArgs'

export function indexCallProblem(call: ToolCallRequest): string | undefined {
  return indexArgumentProblem(call.name, parseToolArgs(call.arguments))
}

export function assertIndexArguments(
  tool: string,
  args: Record<string, unknown>,
): void {
  const problem = indexArgumentProblem(tool, args)
  if (problem) throw new Error(problem)
}

export function indexArgumentProblem(
  tool: string,
  args: Record<string, unknown>,
): string | undefined {
  const localProblem = localArgumentProblem(tool, args)
  if (localProblem) return localProblem
  if (
    tool === 'submit_finding' &&
    args.status !== undefined &&
    args.status !== 'done' &&
    args.status !== 'skipped'
  ) {
    return L({
      ko: 'submit_finding: status는 "done" 또는 "skipped"여야 합니다. 허용된 값을 지정해 다시 호출하세요.',
      en: 'submit_finding: status must be "done" or "skipped". Call again with an allowed value.',
    })
  }
  if (
    args.index_folder !== undefined &&
    args.wiki_folder !== undefined &&
    args.index_folder !== args.wiki_folder
  ) {
    return L({
      ko: `${tool}: index_folder와 wiki_folder 값이 충돌합니다. 같은 값을 쓰거나 index_folder만 지정하세요.`,
      en: `${tool}: index_folder and wiki_folder conflict. Use the same value or only index_folder.`,
    })
  }
  const fields =
    tool === 'audit_index'
      ? ['output_path']
      : tool === 'compile_report'
        ? ['output_path', 'summary']
        : []
  const invalid = fields.filter(
    (field) => args[field] !== undefined && typeof args[field] !== 'string',
  )
  if (!invalid.length) return undefined
  return L({
    ko: `${tool}: ${invalid.join(', ')}은 문자열이어야 합니다. 문자열을 지정하거나 해당 인자를 생략하세요.`,
    en: `${tool}: ${invalid.join(', ')} must be strings. Supply strings or omit those arguments.`,
  })
}
