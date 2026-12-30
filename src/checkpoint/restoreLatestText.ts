import { type App, normalizePath } from 'obsidian'

import type { ConfigFolders } from '../security/vaultPathPolicy'

import type { CheckpointItem } from './checkpointListing'
import type { CheckpointManager } from './CheckpointManager'
import {
  checkpointEntryPaths,
  classifyCheckpointEntries,
  isUntouchedRecord,
  textRestoreEntries,
} from './classifyCheckpointEntries'
import {
  isRestorableBinary,
  restorableProviderEntries,
} from './restorableCheckpoint'
import { recordedRollbackPaths } from './rollbackPathKey'
import type { RollbackReport } from './RunCheckpointDispatcher'
import {
  type ApproveTextRollback,
  TextRollbackSkipped,
  restoreTextWithApproval,
} from './TextRollbackGuard'
import { checkpointTime } from './unreadableCheckpoints'

type Result = {
  state: 'none' | 'unsupported' | 'restored' | 'rejected' | 'failed'
  report?: RollbackReport
  omitted?: number
  changed?: string[]
  remainingCount?: number
  remainingPaths?: string[]
}

function summarizeRemainingChanges(earlier: CheckpointItem[]): {
  remainingCount: number
  remainingPaths: string[]
} {
  let remainingCount = 0
  const remainingPaths = new Set<string>()
  for (const item of earlier) {
    if (item.kind === 'text') {
      if (
        item.record.restoredAt ||
        (item.record.applyTracking !== 1 && !item.record.appliedAt)
      )
        continue
      const applied = textRestoreEntries(item.record, 'latest')
      if (!applied.length) continue
      remainingCount += 1
      for (const path of applied.flatMap(checkpointEntryPaths))
        remainingPaths.add(path)
    } else if (item.kind === 'provider') {
      const pending = restorableProviderEntries(item.record)
      if (!pending.length) continue
      remainingCount += 1
      for (const entry of pending) remainingPaths.add(entry.path)
    } else if (isRestorableBinary(item.record)) {
      remainingCount += 1
      for (const entry of item.record.entries) remainingPaths.add(entry.path)
    }
  }
  return { remainingCount, remainingPaths: [...remainingPaths] }
}
export async function restoreLatestText(
  items: CheckpointItem[],
  deps: {
    app: App
    text: CheckpointManager
    locked: (path: string) => boolean
    approve: ApproveTextRollback
    unreadable: number[]
    signal?: AbortSignal
    config?: {
      folders: () => ConfigFolders
      restored: (...paths: string[]) => void
    }
  },
): Promise<Result> {
  // A record that never changed the vault must not shadow the change before it.
  const first = items.findIndex(
    (item) => item.kind !== 'text' || !isUntouchedRecord(item.record),
  )
  const latest = items[first]
  if (
    deps.unreadable.some(
      (time) =>
        // Two ids of the same millisecond do not tell which came first.
        !latest || !(time < checkpointTime(latest.id)),
    )
  )
    return { state: 'unsupported' }
  if (!latest) return { state: 'none' }
  if (latest.kind !== 'text') return { state: 'unsupported' }
  const classified = classifyCheckpointEntries(latest.record)
  if (classified.kind === 'legacy' && !latest.record.appliedAt)
    return { state: 'unsupported' }
  if (
    latest.record.batchId &&
    items.filter(
      (item) =>
        item.kind === 'text' && item.record.batchId === latest.record.batchId,
    ).length > 1
  )
    return { state: 'unsupported' }
  if (latest.record.restoredAt) return { state: 'none' }
  if (
    classified.kind === 'tracked' &&
    (latest.record.composite || classified.unconfirmed.length)
  )
    return { state: 'unsupported' }
  const entries = textRestoreEntries(latest.record, 'latest')
  if (!entries.length) return { state: 'unsupported' }
  const paths = [...new Set(entries.flatMap(recordedRollbackPaths))]
  const report: RollbackReport = {
    runId: latest.record.runId,
    checkpointId: latest.id,
    restored: [],
    skipped: [],
    failed: [],
  }
  let changed: string[] = []
  try {
    const unrecorded = await restoreTextWithApproval(
      deps.app,
      deps.text,
      latest.record,
      deps.locked,
      async (request) => {
        changed = request.paths
          .filter((path) => path.changedAfterApply)
          .map((path) => path.path)
        return deps.approve(request)
      },
      deps.config?.folders(),
      'latest',
      deps.signal,
    )
    deps.config?.restored(...paths.map(normalizePath))
    report.restored.push(...paths)
    if (unrecorded.length) report.unrecorded = unrecorded
    const remaining = summarizeRemainingChanges(items.slice(first + 1))
    return {
      state: 'restored',
      report,
      changed,
      omitted: latest.record.entries.length - entries.length,
      ...(remaining.remainingCount > 0 ? remaining : {}),
    }
  } catch (error) {
    if (error instanceof TextRollbackSkipped) {
      report.skipped.push(
        ...paths.map((path) => ({ path, reason: error.reason })),
      )
      return {
        state: error.reason === 'approval-rejected' ? 'rejected' : 'failed',
        report,
      }
    }
    report.failed.push(
      ...paths.map((path) => ({
        path,
        reason: error instanceof Error ? error.message : String(error),
      })),
    )
    return { state: 'failed', report }
  }
}
