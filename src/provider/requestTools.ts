import type { Context } from '../agentToolExecution'
import { toolFailed, toolSucceeded } from '../core/llm/toolOutcome'
import { parseToolArgs } from '../core/tools/parseToolArgs'
import { L } from '../i18n/modelText'
import type { RequestTool } from '../types/llm/request'

import { classifyToolExposure } from './toolExposureRefusal'

export const REQUEST_TOOLS = 'request_tools'
export function requestToolsDefinition(names: string[]): RequestTool {
  return {
    type: 'function',
    function: {
      name: REQUEST_TOOLS,
      description: L({
        ko: '호스트 목록에서 지정한 도구의 승인·준비 상태와 예산을 확인하고 추가된 정의를 다음 요청에 포함한다.',
        en: 'Checks approval, readiness and budget for tools named from the host list and includes added definitions in the next request.',
      }),
      parameters: {
        type: 'object',
        properties: {
          names: {
            type: 'array',
            minItems: 1,
            items: { type: 'string', enum: names },
          },
        },
        required: ['names'],
        additionalProperties: false,
      },
    },
  }
}

export async function requestExposure(ctx: Context, name: string) {
  const { ports, input, toolsEnabled } = ctx
  const fixed = [
    ...(input.activeSkills ?? []).flatMap((skill) => skill.tools ?? []),
    ...(input.workflowContext ?? [])
      .filter((workflow) => workflow.included)
      .flatMap(
        (workflow) =>
          workflow.steps?.flatMap((step) => (step.tool ? [step.tool] : [])) ??
          [],
      ),
  ]
  const reason = classifyToolExposure(
    name,
    ports.providerRegistry,
    ctx.providerSnapshot,
    input.excludedToolNames ?? [],
    fixed,
    toolsEnabled,
  )

  const result =
    ctx.reexposeTool &&
    (reason === 'not_exposed' || ctx.visibleNames?.includes(name))
      ? await ctx.reexposeTool(name, reason)
      : { status: 'not_added' as const, reason }
  return { reason, reexposed: result.status !== 'not_added', result }
}

export async function executeRequestTools(ctx: Context, args?: string) {
  const names = parseToolArgs(args).names
  if (
    !Array.isArray(names) ||
    !names.length ||
    !names.every((n) => typeof n === 'string')
  )
    return toolFailed(
      L({
        ko: 'names는 문자열이 하나 이상인 배열이다.',
        en: 'names is an array of one or more strings.',
      }),
      { mutationScope: 'none' },
    )
  const visible = new Set(ctx.visibleNames)
  const results = new Map<
    string,
    | Awaited<ReturnType<typeof requestExposure>>['result']
    | { status: 'not_added'; reason: 'outside_request' }
  >()
  for (const name of names) {
    if (results.has(name)) continue
    if ((ctx.definedNames ?? ctx.callableToolNames).has(name))
      results.set(name, { status: 'already_exposed' })
    else if (!visible.has(name))
      results.set(name, { status: 'not_added', reason: 'outside_request' })
    else results.set(name, (await requestExposure(ctx, name)).result)
  }
  const rows = names.map((name) => ({ name, ...results.get(name) }))
  return toolSucceeded(
    L({
      ko: '도구별 정의 추가 결과다. 이 호출에서 대상 도구는 실행되지 않았다.',
      en: 'Definition results by tool. No requested tool ran in this call.',
    }) +
      '\n' +
      JSON.stringify({ results: rows }),
    { mutationScope: 'none' },
  )
}
