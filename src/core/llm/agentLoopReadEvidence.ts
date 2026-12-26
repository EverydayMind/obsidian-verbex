import type { ToolCallRequest } from '../../types/tool-call.types'

import type { AgentLoopResult } from './agentLoop'
import {
  type EvidenceProgress,
  normalizeEvidencePath,
  recordEvidenceProgress,
} from './agentLoopEvidence'
import type { AgentToolOutcome } from './toolOutcome'

export function evidenceLedger(
  progress: EvidenceProgress,
): AgentLoopResult['evidence'] {
  return {
    discoveredPaths: [...progress.discoveredPaths.values()],
    inspectedPaths: [...progress.inspectedPaths]
      .filter(([key]) => !progress.partialPaths.has(key))
      .map(([key, path]) => progress.discoveredPaths.get(key) ?? path),
    ...(progress.partialPaths.size
      ? { partialPaths: [...progress.partialPaths.values()] }
      : {}),
  }
}

function recordPartialEvidence(
  progress: EvidenceProgress,
  partial: readonly string[],
  complete: readonly string[],
): void {
  for (const path of complete) {
    const key = normalizeEvidencePath(path)
    progress.completePaths.add(key)
    progress.partialPaths.delete(key)
  }
  for (const path of partial) {
    const key = normalizeEvidencePath(path)
    if (!progress.completePaths.has(key)) progress.partialPaths.set(key, path)
  }
}

export function recordToolEvidence(
  progress: EvidenceProgress,
  call: ToolCallRequest,
  outcome: AgentToolOutcome,
): void {
  if (
    outcome.status === 'succeeded' &&
    outcome.evidence &&
    !outcome.privateTranscript
  ) {
    const { role, paths } = outcome.evidence
    for (const path of paths) {
      if (role === 'discovery')
        progress.discoveredPaths.set(normalizeEvidencePath(path), path)
      if (role === 'reading')
        progress.inspectedPaths.set(normalizeEvidencePath(path), path)
    }
    if (role === 'discovery')
      progress.latestDiscoveryPaths = new Set(paths.map(normalizeEvidencePath))
  } else if (outcome.status === 'succeeded' && !outcome.privateTranscript)
    recordEvidenceProgress(progress, call, outcome.displayText)
  if (outcome.status === 'succeeded' && !outcome.privateTranscript) {
    const partial = outcome.readFacts?.transmissionTruncated
      ? []
      : (outcome.readFacts?.partialPaths ?? [])
    let complete =
      outcome.evidence?.role === 'reading' ? outcome.evidence.paths : []
    if (
      !outcome.evidence &&
      !outcome.readFacts?.transmissionTruncated &&
      !partial.length &&
      call.name === 'read_file'
    ) {
      try {
        const args = JSON.parse(call.arguments ?? '{}') as {
          path?: unknown
        } | null
        if (typeof args?.path === 'string') complete = [args.path]
      } catch {
        /* Invalid arguments have no path. */
      }
    }
    recordPartialEvidence(progress, partial, complete)
  }
}
