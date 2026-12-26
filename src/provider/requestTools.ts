import type { Context } from '../agentToolExecution'
import { toolFailed, toolSucceeded } from '../core/llm/toolOutcome'
import { distance } from '../core/tools/argumentSuggestion'
import { parseToolArgs } from '../core/tools/parseToolArgs'
import { L } from '../i18n/modelText'
import type { RequestTool } from '../types/llm/request'

import { classifyToolExposure } from './toolExposureRefusal'

export const REQUEST_TOOLS = 'request_tools'
/** The names are an enum only when they are all there are: with a cut list the
 * enum would forbid tools that can be added, and a provider that decodes under
 * the schema then lets the model run on without an answer. */
export function requestToolsDefinition(
  names: string[],
  complete = true,
): RequestTool {
  return {
    type: 'function',
    function: {
      name: REQUEST_TOOLS,
      description: L({
        ko: '호스트 목록에서 지정한 도구의 승인·준비 상태와 예산을 확인하고 추가된 정의를 다음 요청에 포함한다. 결과를 받은 다음 호출부터 같은 작업 안에서 바로 부를 수 있다.',
        en: 'Checks approval, readiness and budget for tools named from the host list and includes added definitions in the next request. Added tools can be called in the same task from the call after the result.',
      }),
      parameters: {
        type: 'object',
        properties: {
          names: {
            type: 'array',
            minItems: 1,
            items: complete
              ? { type: 'string', enum: names }
              : { type: 'string' },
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
  const parsed = parseToolArgs(args)
  const names = parsed.names
  const keys = Object.keys(parsed)
    .slice(0, 5)
    .map((key) => key.slice(0, 64))
    .join(', ')
  const unknown = Object.keys(parsed).filter((key) => key !== 'names')
  if (
    !Array.isArray(names) ||
    !names.length ||
    !names.every((n) => typeof n === 'string') ||
    unknown.length > 0
  )
    return toolFailed(
      L({
        ko: `인자 형식이 잘못되었습니다. 바른 모양: {"names": ["…"]}. 받은 키: ${keys || '(없음)'}.`,
        en: `Invalid arguments. Correct shape: {"names": ["…"]}. Received keys: ${keys || '(none)'}.`,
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
    else {
      // A name that the list had no room for is as good as a listed one.
      const { reason, result } = await requestExposure(ctx, name)
      results.set(
        name,
        visible.has(name) || reason === 'not_exposed'
          ? result
          : { status: 'not_added', reason: 'outside_request' },
      )
    }
  }
  const rows = names.map((name) => ({ name, ...results.get(name) }))
  const candidates = rows
    .filter((row) => 'reason' in row && row.reason === 'outside_request')
    .map(({ name }) => {
      const nearest = [...visible]
        .sort(
          (a, b) =>
            distance(name.slice(0, 64), a) - distance(name.slice(0, 64), b),
        )
        .slice(0, 3)
      return `${name.slice(0, 64)}: ${nearest.join(', ')}`
    })
  const added = [...results.values()].some((row) => row.status === 'added')
  return toolSucceeded(
    L({
      ko: `도구별 정의 추가 결과다. 이 호출에서 대상 도구는 실행되지 않았다.${added ? ' 추가된 도구는 결과를 받은 다음 호출부터 같은 작업 안에서 바로 부를 수 있다.' : ''}${candidates.length ? ` 후보: ${candidates.join('; ')}.` : ''}`,
      en: `Definition results by tool. No requested tool ran in this call.${added ? ' Added tools can be called in the same task from the call after this result.' : ''}${candidates.length ? ` Candidates: ${candidates.join('; ')}.` : ''}`,
    }) +
      '\n' +
      JSON.stringify({ results: rows }),
    { mutationScope: 'none' },
  )
}
