import type { Context } from '../../agentToolExecution'
import type { AgentLoopDeps } from '../../core/llm/agentLoop'
import type { AgentToolOutcome } from '../../core/llm/toolOutcome'
import {
  TOOL_REGISTRY,
  canonicalToolName,
} from '../../core/tools/toolDefinitions'
import { modelMarker } from '../../i18n/modelMarkers'
import { L } from '../../i18n/modelText'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import type { ToolCallRequest } from '../../types/tool-call.types'

export async function withSavedNoteHint(
  ctx: Context,
  call: ToolCallRequest,
  outcome: AgentToolOutcome,
): Promise<AgentToolOutcome> {
  if (outcome.status === 'failed')
    return withRefusedTemplateHint(ctx, call, outcome)
  const name = canonicalToolName(call.name)
  const path = outcome.changedPath
  if (
    ctx.input.signal?.aborted ||
    ctx.ports.providerRegistry?.hasTool(call.name) ||
    name === 'transform_large_file' ||
    name === 'split_file_by_chapters' ||
    TOOL_REGISTRY[name]?.category !== 'write' ||
    outcome.status !== 'succeeded' ||
    outcome.mutation !== 'applied' ||
    typeof path !== 'string' ||
    !/\.md$/i.test(path) ||
    isAiPrivatePath(path)
  )
    return outcome
  const match = await findEligibleProvider(ctx, path)
  if (!match) return outcome
  const { entry, provider } = match
  const invocation = `${entry.name}({"path":${JSON.stringify(path)}})`
  const fact = L({
    ko: `${modelMarker('harnessFact', 'ko')} 저장한 노트에 ${provider} 검사 대상 문법이 있습니다. 저장된 노트는 아직 검사되지 않았습니다. ${invocation}로 검사할 수 있습니다.`,
    en: `${modelMarker('harnessFact', 'en')} The saved note contains syntax that ${provider} checks. The saved note has not been checked yet. You can check it with ${invocation}.`,
  })
  return { ...outcome, displayText: `${outcome.displayText}\n${fact}` }
}

async function findEligibleProvider(ctx: Context, path: string) {
  const native = ctx.ports.providerRegistry?.native
  const snapshot = ctx.providerSnapshot
  if (!native || !snapshot) return undefined
  const entries = native
    .getEntries()
    .filter(
      (entry) =>
        entry.tool.savedNoteTriggers?.length &&
        ctx.callableToolNames.has(entry.name) &&
        snapshot.toolNames.includes(entry.name) &&
        snapshot.nativeIdentities?.[entry.name] === entry.identity,
    )
    .sort((a, b) =>
      a.providerId < b.providerId
        ? -1
        : a.providerId > b.providerId
          ? 1
          : a.name < b.name
            ? -1
            : a.name > b.name
              ? 1
              : 0,
    )
  if (!entries.length) return undefined
  let content: string | undefined
  try {
    content = await ctx.ports.readNoteText(path)
  } catch {
    return undefined
  }
  if (ctx.input.signal?.aborted || content === undefined) return undefined
  const entry = entries.find((item) =>
    item.tool.savedNoteTriggers?.some((trigger) => content.includes(trigger)),
  )
  if (!entry) return undefined
  const provider =
    native
      .getStatuses()
      .find((status) => status.providerId === entry.providerId)?.descriptor
      ?.provider.name ?? entry.providerId
  return { entry, provider }
}

async function withRefusedTemplateHint(
  ctx: Context,
  call: ToolCallRequest,
  outcome: AgentToolOutcome,
): Promise<AgentToolOutcome> {
  const name = canonicalToolName(call.name)
  const path = outcome.refusedTemplatePath
  if (
    ctx.input.signal?.aborted ||
    (name !== 'create_from_template' && name !== 'daily_note') ||
    outcome.status !== 'failed' ||
    typeof path !== 'string' ||
    isAiPrivatePath(path)
  )
    return outcome
  const match = await findEligibleProvider(ctx, path)
  if (!match) return outcome
  const { entry, provider } = match
  const invocation = `${entry.name}({"path":${JSON.stringify(path)}})`
  const fact = L({
    ko: `${modelMarker('harnessFact', 'ko')} 이 템플릿에는 ${provider} 검사 대상 문법이 있습니다. ${invocation}로 검사할 수 있습니다. 그 결과에 명령이 내는 값이 있으면 직접 셈하지 말고 그 값을 쓰십시오.`,
    en: `${modelMarker('harnessFact', 'en')} The template contains syntax that ${provider} checks. You can check it with ${invocation}. If its result lists the values the commands give, use those values instead of working them out yourself.`,
  })
  return { ...outcome, displayText: `${outcome.displayText}\n${fact}` }
}

type ModelToolExecution = Required<
  Pick<AgentLoopDeps, 'executeTool' | 'executeToolBatch'>
>

/** Adds the fact to every model tool result: single calls and both batch paths. */
export function withSavedNoteHints<T extends ModelToolExecution>(
  ctx: Context,
  execution: T,
): T {
  return {
    ...execution,
    executeTool: async (call) =>
      withSavedNoteHint(ctx, call, await execution.executeTool(call)),
    executeToolBatch: async (calls) => {
      const outcomes = await execution.executeToolBatch(calls)
      return Promise.all(
        outcomes.map((outcome, index) =>
          withSavedNoteHint(ctx, calls[index], outcome),
        ),
      )
    },
  }
}
