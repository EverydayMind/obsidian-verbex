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
import { requestExposure } from '../requestTools'

import type { NativeToolEntry } from './NativeProviderHost'
import { withRequestedFileFact } from './requestedFileFact'
import { withWrittenNoteFacts } from './writtenNoteFacts'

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
  const read = readOnce(ctx, path)
  return withFacts(
    ctx,
    path,
    read,
    await withWrittenNoteFacts(ctx, call, read, outcome),
    (provider, invocation) =>
      L({
        ko: `${modelMarker('harnessFact', 'ko')} 저장한 노트에 ${provider} 검사 대상 문법이 있습니다. 저장된 노트는 아직 검사되지 않았습니다. 답하기 전에 ${invocation}로 검사하십시오.`,
        en: `${modelMarker('harnessFact', 'en')} The saved note contains syntax that ${provider} checks. The saved note has not been checked yet. Check it with ${invocation} before you answer.`,
      }),
    (tools) => ({ savedNoteChecks: { path, tools } }),
  )
}

type ReadNote = () => Promise<string | undefined>

/** One read for all the facts, and none if no fact needs it. */
function readOnce(ctx: Context, path: string): ReadNote {
  let note: Promise<string | undefined> | undefined
  return () => (note ??= ctx.ports.readNoteText(path).catch(() => undefined))
}

/** One line per plugin whose syntax the note holds: each checks only its own. */
async function withFacts(
  ctx: Context,
  path: string,
  read: ReadNote,
  outcome: AgentToolOutcome,
  fact: (provider: string, invocation: string) => string,
  record: (tools: string[]) => Partial<AgentToolOutcome> = () => ({}),
): Promise<AgentToolOutcome> {
  let checkers: Awaited<ReturnType<typeof findCheckers>>
  try {
    checkers = await findCheckers(ctx, read)
  } catch {
    // The note is saved whatever becomes of this line, for example when the
    // run is stopped while the checker is made ready.
    return outcome
  }
  if (!checkers.length) return outcome
  const lines = checkers.map(({ name, provider }) =>
    fact(provider, `${name}({"path":${JSON.stringify(path)}})`),
  )
  return {
    ...outcome,
    ...record(checkers.map(({ name }) => name)),
    displayText: [outcome.displayText, ...lines].join('\n'),
  }
}

async function findCheckers(ctx: Context, read: ReadNote) {
  const native = ctx.ports.providerRegistry?.native
  const snapshot = ctx.providerSnapshot
  if (!native || !snapshot) return []
  const inRequest = (entry: NativeToolEntry) =>
    ctx.callableToolNames.has(entry.name) &&
    snapshot.toolNames.includes(entry.name) &&
    snapshot.nativeIdentities?.[entry.name] === entry.identity
  const entries = native
    .getEntries()
    .filter((entry) => entry.tool.savedNoteTriggers?.length)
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
  if (!entries.length) return []
  const content = await read()
  if (ctx.input.signal?.aborted || content === undefined) return []
  const matching = entries.filter((entry) =>
    entry.tool.savedNoteTriggers?.some((t) => content.includes(t)),
  )
  // A checker left out of the request joins it, as one the model names does.
  const usable = async (entry: NativeToolEntry): Promise<boolean> =>
    snapshot.toolNames.includes(entry.name)
      ? inRequest(entry)
      : (await requestExposure(ctx, entry.name)).reexposed
  const chosen: NativeToolEntry[] = []
  for (const providerId of new Set(matching.map((entry) => entry.providerId))) {
    const own = matching.filter((entry) => entry.providerId === providerId)
    for (const entry of [
      ...own.filter(inRequest),
      ...own.filter((one) => !inRequest(one)),
    ])
      if (await usable(entry)) {
        chosen.push(entry)
        break
      }
  }
  // Making one ready takes time, in which another may have been turned off.
  const live = native.getEntries()
  return chosen
    .filter((entry) =>
      live.some(
        ({ name, identity }) =>
          name === entry.name && identity === entry.identity,
      ),
    )
    .map((entry) => ({
      name: entry.name,
      provider:
        native
          .getStatuses()
          .find((status) => status.providerId === entry.providerId)?.descriptor
          ?.provider.name ?? entry.providerId,
    }))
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
  const read = readOnce(ctx, path)
  return withFacts(ctx, path, read, outcome, (provider, invocation) =>
    L({
      ko: `${modelMarker('harnessFact', 'ko')} 이 템플릿에는 ${provider} 검사 대상 문법이 있습니다. ${invocation}로 검사할 수 있습니다. 그 결과에 명령이 내는 값이 있으면 직접 셈하지 말고 그 값을 쓰십시오.`,
      en: `${modelMarker('harnessFact', 'en')} The template contains syntax that ${provider} checks. You can check it with ${invocation}. If its result lists the values the commands give, use those values instead of working them out yourself.`,
    }),
  )
}

type ModelToolExecution = Required<
  Pick<AgentLoopDeps, 'executeTool' | 'executeToolBatch'>
>

/** Adds the facts to every model tool result: single calls and both batch paths. */
export function withSavedNoteHints<T extends ModelToolExecution>(
  ctx: Context,
  execution: T,
): T {
  const withAll = async (call: ToolCallRequest, outcome: AgentToolOutcome) => {
    try {
      return await withRequestedFileFact(
        ctx,
        await withSavedNoteHint(ctx, call, outcome),
      )
    } catch {
      // What the call did stands, whatever becomes of these lines.
      return outcome
    }
  }
  return {
    ...execution,
    executeTool: async (call) =>
      withAll(call, await execution.executeTool(call)),
    executeToolBatch: async (calls) => {
      const outcomes = await execution.executeToolBatch(calls)
      return Promise.all(
        outcomes.map((outcome, index) => withAll(calls[index], outcome)),
      )
    },
  }
}
