import { toolResultMessage } from '../core/llm/privateToolTranscript'
import { protectedResponsesStart } from '../core/llm/responsesReplay'
import type { AgentToolOutcome } from '../core/llm/toolOutcome'
import { readFilesRoomNotice } from '../core/tools/readFilesBudget'
import { canonicalToolName } from '../core/tools/toolDefinitions'
import { assertWorkActive } from '../runtime/PluginRuntimeLifecycle'
import type { RequestMessage } from '../types/llm/request'
import type { ToolCallRequest } from '../types/tool-call.types'
import { tokenCount } from '../utils/llm/token'

import {
  MIN_TOOL_RESULT_TOKENS,
  SAFETY_MARGIN_TOKENS,
  countMessages,
  queryReplayNotice,
  trimTextToBudget,
} from './requestPreflight'

export function createTurnRoom(wrapToolResults: boolean, signal?: AbortSignal) {
  let request: { messages: RequestMessage[]; budget: number } | undefined
  let readLimit: number | undefined
  const count = (messages: readonly RequestMessage[]) =>
    countMessages(messages, tokenCount, wrapToolResults)
  // Sent messages do not change and exact counting blocks the window (about a
  // second for 300,000 tokens), so each text of the run is counted once.
  const sentCounts = new Map<string, number>()
  const countSent = async (text: string) => {
    const known = sentCounts.get(text)
    if (known !== undefined) return known
    const tokens = await tokenCount(text)
    sentCounts.set(text, tokens)
    return tokens
  }
  const share = async () => {
    if (
      !request ||
      protectedResponsesStart(request.messages) >= request.messages.length
    )
      return undefined
    const remaining =
      request.budget -
      SAFETY_MARGIN_TOKENS -
      (await countMessages(request.messages, countSent, wrapToolResults))
    return Math.max(0, Math.floor(0.6 * remaining))
  }
  return {
    remember(messages: RequestMessage[], budget: number) {
      request = { messages, budget }
      readLimit = undefined
    },
    share,
    prepareCalls: async (calls: readonly ToolCallRequest[]) => {
      const reads = calls.filter(isReadFiles).length
      const available = reads ? await share() : undefined
      if (available !== undefined) assertWorkActive(signal)
      readLimit =
        available === undefined ? undefined : Math.floor(available / reads)
    },
    readLimit: (call: ToolCallRequest) =>
      isReadFiles(call) ? readLimit : undefined,
    fit: async (
      calls: readonly ToolCallRequest[],
      results: AgentToolOutcome[],
    ) => {
      const budget = await share()
      if (budget === undefined) return results
      assertWorkActive(signal)
      results = results.map((outcome) => {
        const limit = outcome.readFacts?.turnRoomLimit
        return limit === undefined
          ? outcome
          : {
              ...outcome,
              displayText:
                outcome.displayText + '\n' + readFilesRoomNotice(limit),
            }
      })
      const message = (outcome: AgentToolOutcome, index: number) =>
        toolResultMessage(calls[index], outcome)
      const total = await count(results.map(message))
      assertWorkActive(signal)
      if (total <= budget) return results

      const measured = await Promise.all(
        results.map(async (outcome, index) => {
          const original = message(outcome, index)
          const { repeatOriginalText: _repeat, ...base } = original
          const overhead = await count([{ ...base, content: '' }])
          const tokens = async (content: string) =>
            (await count([{ ...base, content }])) - overhead
          const size = await tokens(original.content)
          return {
            overhead,
            size,
            trim: async (cap: number) => {
              if (size <= cap) return outcome
              const roomLimit = outcome.readFacts?.turnRoomLimit
              const suffix =
                queryReplayNotice(original.queryReplay) +
                (roomLimit === undefined
                  ? ''
                  : '\n' + readFilesRoomNotice(roomLimit))
              return budgetCutOutcome(
                outcome,
                await trimTextToBudget(original.content, cap, tokens, suffix),
              )
            },
          }
        }),
      )

      let low = MIN_TOOL_RESULT_TOKENS
      let high = Math.max(low, budget)
      let best = low
      while (low <= high) {
        const cap = Math.floor((low + high) / 2)
        const estimated = measured.reduce(
          (total, result) =>
            total + result.overhead + Math.min(result.size, cap),
          0,
        )
        if (estimated <= budget) {
          best = cap
          low = cap + 1
        } else {
          high = cap - 1
        }
      }
      assertWorkActive(signal)
      const fitted = await Promise.all(
        measured.map((result) => result.trim(best)),
      )
      assertWorkActive(signal)
      return fitted
    },
  }
}

function isReadFiles(call: ToolCallRequest): boolean {
  return canonicalToolName(call.name) === 'read_files'
}

export type TurnRoom = Pick<
  ReturnType<typeof createTurnRoom>,
  'prepareCalls' | 'fit'
>

function budgetCutOutcome(
  outcome: AgentToolOutcome,
  displayText: string,
): AgentToolOutcome {
  const { readFacts, evidence, repeatOriginalText: _repeat, ...rest } = outcome
  const coverage = readFacts?.coverage
  const documentRead = outcome.documentRead
  return {
    ...rest,
    displayText,
    ...(documentRead?.state === 'page' && {
      documentRead: { ...documentRead, state: 'unavailable' },
    }),
    ...(evidence && {
      evidence:
        evidence.role === 'reading' ? { ...evidence, paths: [] } : evidence,
    }),
    ...(readFacts && {
      readFacts: {
        ...readFacts,
        completeness:
          readFacts.completeness === 'complete'
            ? 'partial'
            : readFacts.completeness,
        errorCode: readFacts.errorCode ?? 'budget',
        transmissionTruncated: true,
        ...(evidence?.role === 'reading' && {
          omittedPaths: [
            ...new Set([...(readFacts.omittedPaths ?? []), ...evidence.paths]),
          ].slice(0, 50),
        }),
        ...(coverage &&
          (coverage.mode === 'lines' || coverage.mode === 'notes') && {
            coverage: {
              ...coverage,
              deliveryComplete: false,
              cursor: coverage.replayCursor,
            },
          }),
      },
    }),
  }
}
