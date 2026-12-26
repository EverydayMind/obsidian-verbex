import {
  type ToolMetadataSource,
  resolveToolMetadata,
} from '../core/tools/toolMetadata'
import { REQUEST_TOOLS } from '../provider/requestTools'
import type { TurnRecord } from '../runstate/turnLedger'

import type { PriorToolResult } from './priorReads'

/** The turn that the user asks to go on with, after it ran out of iterations. */
export type StoppedTurn = {
  /** How many of the newest results belong to it. */
  results: number
  calls: TurnRecord['toolCalls']
}

export type PriorReadCandidate = {
  index: number
  result: PriorToolResult
  external: boolean
  stale: boolean
}

export function stoppedTurn(
  record: TurnRecord | undefined,
  input: { previousSubmittedTurnId?: string; previousTurnToolResults?: number },
): StoppedTurn | undefined {
  return record &&
    input.previousTurnToolResults &&
    record.turnId === input.previousSubmittedTurnId &&
    record.stoppedReason === 'max_iterations'
    ? { results: input.previousTurnToolResults, calls: record.toolCalls }
    : undefined
}

/** Files a finished call changed; undefined when that is not known for sure. */
function changedFiles(
  id: string,
  calls: StoppedTurn['calls'],
): string[] | undefined {
  const files: string[] = []
  const recorded = calls.filter((call) => call.callId === id)
  if (!recorded.length) return undefined
  for (const call of recorded) {
    if (call.mutation === 'none') continue
    if (
      call.mutation !== 'applied' ||
      (call.mutationScope && call.mutationScope !== 'vault')
    )
      return undefined
    if (call.commit?.omittedEntries) return undefined
    const paths = call.commit
      ? call.commit.entries.map((entry) => entry.path)
      : call.target
        ? [call.target]
        : []
    if (!paths.length) return undefined
    files.push(...paths)
  }
  return files
}

const noteName = (path: string) =>
  (path.split('/').pop() ?? path)
    .replace(/\.md$/i, '')
    .normalize('NFC')
    .toLowerCase()

function readsOneOf(result: PriorToolResult, names: Set<string>): boolean {
  const paths = [...(result.disclosure?.canonicalVaultPaths ?? [])]
  try {
    const args = JSON.parse(result.call.arguments ?? '{}') as unknown
    const collect = (value: unknown): void => {
      if (typeof value === 'string') paths.push(value)
      else if (value && typeof value === 'object')
        Object.values(value).forEach(collect)
    }
    collect(args)
  } catch {
    return true
  }
  return paths.some((path) => names.has(noteName(path)))
}

/**
 * Reads that may be replayed, newest first. A call that may have changed
 * something ends the walk. A turn that stopped at its limit is resumed as if it
 * had gone on: its reads pass over its own writes, except reads of the files
 * those writes changed.
 */
export function priorReadCandidates(
  results: readonly PriorToolResult[],
  metadata: ToolMetadataSource | undefined,
  stopped?: StoppedTurn,
): PriorReadCandidate[] {
  const candidates: PriorReadCandidate[] = []
  const firstOfStopped = results.length - (stopped?.results ?? 0)
  const changed = new Set<string>()
  let externalBarrier = false
  let crossed = false
  for (let index = results.length - 1; index >= 0; index--) {
    const result = results[index]
    if (crossed && index < firstOfStopped) break
    if (result.call.name === REQUEST_TOOLS) continue // changes no document
    if (
      (result.call.name.startsWith('evaluation_') ||
        result.call.name.startsWith('rewrite_')) &&
      !result.call.name.endsWith('_status')
    )
      break
    const meta = resolveToolMetadata(result.call.name, metadata)
    if (meta?.privateTranscript) break
    const external = meta?.historicalResult === 'external_observation'
    // An MCP response is a historical observation even when its effects are
    // unknown. Never carry older document reads across that possible mutation.
    if (external) externalBarrier = true
    else if (externalBarrier) break
    else if (meta?.category !== 'read') {
      const files =
        stopped && index >= firstOfStopped
          ? changedFiles(result.call.id, stopped.calls)
          : undefined
      if (!files) break
      crossed = true
      files.forEach((file) => changed.add(noteName(file)))
      continue
    }
    if (result.text === undefined) continue
    if (crossed && readsOneOf(result, changed)) continue
    candidates.push({ index, result, external, stale: false })
  }
  return candidates
}
